
import Dexie from 'dexie';
import { supabase } from './supabase';

// Separate from the Child Registration cache; both share Supabase tables.
export const householdDB = new Dexie('mchms-bhw-households-v1');

householdDB.version(1).stores({
  snapshots: 'userId',
  queue: 'uuid,userId,createdAt',
  mappings: 'localId,userId',
});

const key = (id) => String(id);
const relation = (v) => Array.isArray(v) ? v[0] : v;
const freshId = () => `local:${crypto.randomUUID()}`;
const isLocal = (id) => String(id).startsWith('local:');

const fullName = (r) =>
  [r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' ');

const ordered = (rows) =>
  [...rows].sort(
    (a, b) =>
      Number(b.is_household_head) - Number(a.is_household_head) ||
      String(a.last_name || '').localeCompare(String(b.last_name || '')),
  );

async function queueRows(userId) {
  return householdDB.queue
    .where('userId')
    .equals(key(userId))
    .sortBy('createdAt');
}

export async function pendingHouseholdCount(userId) {
  return householdDB.queue
    .where('userId')
    .equals(key(userId))
    .count();
}

export async function getHouseholdCache(userId) {
  const snapshot = await householdDB.snapshots.get(key(userId));

  const houses = (snapshot?.households || []).map((h) => ({ ...h }));

  const residents = Object.fromEntries(
    Object.entries(snapshot?.residents || {}).map(([id, rows]) => [
      id,
      rows.map((r) => ({ ...r })),
    ]),
  );

  for (const m of await queueRows(userId)) {
    const hid = String(m.householdId || m.entityId);

    if (m.type === 'household-save') {
      const index = houses.findIndex(
        (h) => String(h.id) === String(m.entityId),
      );

      const area = (snapshot?.areas || []).find(
        (a) => String(a.id) === String(m.data.local_area_id),
      );

      const item = {
        ...(index >= 0 ? houses[index] : {}),
        ...m.data,
        id: m.entityId,
        _pending: true,
        local_areas:
          area || (index >= 0 ? houses[index].local_areas : null),
      };

      if (index >= 0) {
        houses[index] = item;
      } else {
        houses.unshift(item);
      }
    } else if (m.type === 'resident-save') {
      const arr = residents[hid] || [];

      const index = arr.findIndex(
        (r) => String(r.id) === String(m.entityId),
      );

      const item = {
        ...(index >= 0 ? arr[index] : {}),
        ...m.data,
        id: m.entityId,
        household_id: m.householdId,
        _pending: true,
      };

      if (item.is_household_head) {
        for (const r of arr) r.is_household_head = false;

        const h = houses.find((x) => String(x.id) === hid);
        if (h) h.household_head = fullName(item);
      } else if (index >= 0 && arr[index].is_household_head) {
        const h = houses.find((x) => String(x.id) === hid);
        if (h) h.household_head = null;
      }

      if (index >= 0) {
        arr[index] = item;
      } else {
        arr.push(item);
      }

      residents[hid] = ordered(arr);
    } else if (m.type === 'resident-archive' || m.type === 'household-archive') {
      if (isRejectedArchive(m)) continue;
      const rows = m.type === 'resident-archive' ? (residents[hid] || []) : houses;
      const item = rows.find(r => key(r.id) === key(m.entityId));
      if (item) Object.assign(item, m.data, { _pending: true });
    }

  }

  for (const h of houses) {
    h.resident_count = (residents[String(h.id)] || []).filter(r => !r.is_archived).length;
  }

  return {
    areas: snapshot?.areas || [],
    households: houses,
    residents,
    cachedAt: snapshot?.cachedAt || null,
    pending: await pendingHouseholdCount(userId),
  };
}

export async function refreshHouseholdCache(userId) {
  if (!navigator.onLine) {
    throw new Error('Internet unavailable');
  }

  const { data: assignments, error: ae } = await supabase
    .from('worker_area_assignments')
    .select(
      'local_area_id,local_areas(id,name,type,barangay_id,barangays(id,name))',
    )
    .eq('worker_id', userId)
    .eq('is_active', true);

  if (ae) throw ae;

  const areas = [
    ...new Map(
      (assignments || [])
        .map((x) => relation(x.local_areas))
        .filter(Boolean)
        .map((a) => [
          String(a.id),
          { ...a, barangays: relation(a.barangays) },
        ]),
    ).values(),
  ];

  let households = [];
  let residents = {};

  if (areas.length) {
    const { data: hs, error: he } = await supabase
      .from('households')
      .select('*,local_areas(id,name,type,barangays(id,name))')
      .in(
        'local_area_id',
        areas.map((a) => a.id),
      );

    if (he) throw he;

    households = (hs || []).map((h) => ({
      ...h,
      local_areas: relation(h.local_areas),
    }));

    const ids = households.map((h) => h.id);

    if (ids.length) {
      const { data: rs, error: re } = await supabase
        .from('residents')
        .select('*')
        .in('household_id', ids);

      if (re) throw re;

      for (const h of households) {
        residents[String(h.id)] = ordered(
          (rs || []).filter(
            (r) => String(r.household_id) === String(h.id),
          ),
        );
      }
    }
  }

  await householdDB.snapshots.put({
    userId: key(userId),
    areas,
    households,
    residents,
    cachedAt: new Date().toISOString(),
  });

  return getHouseholdCache(userId);
}

export async function saveHouseholdLocal(userId, entityId, data, headData = null) {
  const id = entityId || freshId();
  if (!entityId && (!headData?.first_name?.trim() || !headData?.last_name?.trim() || !headData.birth_date || !headData.sex || !headData.civil_status)) {
    throw new Error('Complete household head information is required.');
  }
  await householdDB.transaction('rw', householdDB.queue, async () => {
    const existing = await queueRows(userId);
    const createdAt = Math.max(Date.now(), ...existing.map(m => Number(m.createdAt) + 1));
    await householdDB.queue.add({
      uuid: crypto.randomUUID(), userId: key(userId), createdAt,
      type: 'household-save', entityId: id,
      data: entityId ? data : { ...data, household_head: fullName(headData) },
    });
    if (!entityId) {
      await householdDB.queue.add({
        uuid: crypto.randomUUID(), userId: key(userId), createdAt: createdAt + 1,
        type: 'resident-save', householdId: id, entityId: freshId(),
        data: { ...headData, is_household_head: true, relationship_to_head: 'Head' },
      });
    }
  });
  return id;
}

export async function deleteHouseholdLocal() {
  throw new Error('Permanent deletion is disabled. Use archive instead.');
}

export async function saveResidentLocal(userId, householdId, entityId, data) {
  const id = entityId || freshId();
  await householdDB.transaction('rw', householdDB.queue, householdDB.snapshots, async () => {
    const cache = await getHouseholdCache(userId);
    const members = cache.residents[String(householdId)] || [];
    const norm = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (members.some(r => String(r.id) !== String(entityId) &&
      ['first_name', 'middle_name', 'last_name'].every(k => norm(r[k]) === norm(data[k])) && r.birth_date === data.birth_date)) {
      throw new Error('This person may already be registered. Review existing residents first.');
    }
    if (data.is_household_head && members.some(r => r.is_household_head === true && String(r.id) !== String(entityId))) {
      throw new Error('A household head already exists. Update the existing head first.');
    }
    const existing = await queueRows(userId);
    await householdDB.queue.add({
      uuid: crypto.randomUUID(), userId: key(userId),
      createdAt: Math.max(Date.now(), ...existing.map(m => Number(m.createdAt) + 1)),
      type: 'resident-save', householdId, entityId: id,
      data: data.is_household_head ? { ...data, relationship_to_head: 'Head' } : data,
    });
  });
  return id;
}

export async function deleteResidentLocal() {
  throw new Error('Permanent deletion is disabled. Use archive instead.');
}

/* =========================================================
   AUDIT LOGGING
========================================================= */

// Audit entries contain only IDs and field names.
// Personal details are not copied into the audit table.
//
// Completed database mutations remain in the queue until
// their corresponding audit insert succeeds.
//
// This is best-effort client-side auditing.
// Use trusted server-side auditing for production.

const AUDIT_ACTIONS = {
  'household-save': [
    'household_created',
    'household_updated',
  ],
  'household-delete': ['household_deleted'],
  'resident-save': [
    'resident_created',
    'resident_updated',
  ],
  'resident-delete': ['resident_deleted'],
};

async function writeAudit(userId, audit) {
  const { error } = await supabase
    .from('it_audit_logs')
    .insert({
      actor_id: Number(userId),
      action: audit.action,
      entity_type: audit.entity_type,
      entity_id: String(audit.entity_id),
      status: 'success',
      details: audit.details,
    });

  if (error) {
    throw new Error(
      `Database change saved, but audit logging failed: ${error.message}`,
    );
  }
}

function auditFor(m, entityId, householdId, created) {
  const isHousehold = m.type.startsWith('household');
  const names = AUDIT_ACTIONS[m.type];

  if (!names) {
    throw new Error(`Unsupported queued action: ${m.type}`);
  }

  return {
    action:
      names.length === 1
        ? names[0]
        : names[created ? 0 : 1],

    entity_type: isHousehold ? 'households' : 'residents',
    entity_id: entityId,

    details: {
      module: 'BHW Household Management',
      source: 'offline_sync',
      queue_uuid: m.uuid,

      ...(isHousehold
        ? {}
        : { household_id: householdId }),

      ...(m.type.endsWith('save')
        ? { changed_fields: Object.keys(m.data || {}) }
        : {}),
    },
  };
}

/* =========================================================
   OFFLINE SYNC HELPERS
========================================================= */

let syncRunning = false;

async function resolveId(userId, id) {
  if (!isLocal(id)) return id;

  const mapped = await householdDB.mappings.get(String(id));

  if (!mapped || mapped.userId !== key(userId)) {
    throw new Error(`Missing server ID for ${id}`);
  }

  return mapped.serverId;
}

async function storeMap(userId, local, server) {
  await householdDB.mappings.put({
    localId: String(local),
    userId: key(userId),
    serverId: server,
  });
}

/* =========================================================
   APPLY REMOTE DATABASE CHANGES
========================================================= */

async function applyRemoteMutation(userId, m) {
  if (m.type.endsWith('-archive')) {
    const id = await resolveId(userId, m.entityId);
    const table = m.type === 'resident-archive' ? 'residents' : 'households';
    const { data, error } = await supabase.from(table).update(m.data).eq('id', id).select('id').single();
    if (error) throw error;
    if (!data?.id) throw new Error('Archive change not confirmed');
    return { action: `${table === 'residents' ? 'resident' : 'household'}_${m.data.is_archived ? 'archived' : 'restored'}`, entity_type: table, entity_id: id, details: { queue_uuid: m.uuid, module: 'BHW Household Management' } };
  }
  /* -------------------------------
     HOUSEHOLD SAVE
  -------------------------------- */

  if (m.type === 'household-save') {
    if (isLocal(m.entityId)) {
      const prior = await householdDB.mappings.get(
        String(m.entityId),
      );

      if (prior) {
        const { data, error } = await supabase
          .from('households')
          .update(m.data)
          .eq('id', prior.serverId)
          .select('id');

        if (error) throw error;

        if (!data?.length) {
          throw new Error(
            'Household update not authorized or record missing',
          );
        }

        return auditFor(
          m,
          prior.serverId,
          null,
          false,
        );
      }

      const { data, error } = await supabase
        .from('households')
        .upsert(
          {
            ...m.data,
            created_by: Number(userId),
            sync_uuid: m.entityId.slice(6),
          },
          { onConflict: 'sync_uuid' },
        )
        .select('id')
        .single();

      if (error) throw error;

      await storeMap(userId, m.entityId, data.id);

      return auditFor(m, data.id, null, true);
    }

    const { data, error } = await supabase
      .from('households')
      .update(m.data)
      .eq('id', m.entityId)
      .select('id');

    if (error) throw error;

    if (!data?.length) {
      throw new Error(
        'Household update not authorized or record missing',
      );
    }

    return auditFor(m, m.entityId, null, false);
  }

  /* -------------------------------
     HOUSEHOLD DELETE
  -------------------------------- */

  if (m.type === 'household-delete') {
    throw new Error('Legacy deletion blocked. Ask IT to review the pending change.');
  }

  /* -------------------------------
     RESIDENT SAVE
  -------------------------------- */

  if (m.type === 'resident-save') {
    const hid = await resolveId(
      userId,
      m.householdId,
    );

    if (m.data.is_household_head) {
      const { error } = await supabase
        .from('residents')
        .update({ is_household_head: false })
        .eq('household_id', hid);

      if (error) throw error;
    }

    let id;
    let created = false;

    if (isLocal(m.entityId)) {
      const prior = await householdDB.mappings.get(
        String(m.entityId),
      );

      if (prior) {
        id = prior.serverId;

        const { data, error } = await supabase
          .from('residents')
          .update(m.data)
          .eq('id', id)
          .select('id');

        if (error) throw error;

        if (!data?.length) {
          throw new Error(
            'Resident update not authorized or record missing',
          );
        }
      } else {
        const { data, error } = await supabase
          .from('residents')
          .upsert(
            {
              ...m.data,
              household_id: hid,
              sync_uuid: m.entityId.slice(6),
            },
            { onConflict: 'sync_uuid' },
          )
          .select('id')
          .single();

        if (error) throw error;

        id = data.id;
        created = true;

        await storeMap(userId, m.entityId, id);
      }
    } else {
      id = m.entityId;

      const { data, error } = await supabase
        .from('residents')
        .update(m.data)
        .eq('id', id)
        .select('id');

      if (error) throw error;

      if (!data?.length) {
        throw new Error(
          'Resident update not authorized or record missing',
        );
      }
    }

    if (m.data.is_household_head) {
      const { error } = await supabase
        .from('households')
        .update({
          household_head: fullName(m.data),
        })
        .eq('id', hid);

      if (error) throw error;
    }

    return auditFor(m, id, hid, created);
  }

  /* -------------------------------
     RESIDENT DELETE
  -------------------------------- */

  if (m.type === 'resident-delete') {
    throw new Error('Legacy deletion blocked. Ask IT to review the pending change.');
  }

  throw new Error(`Unknown queue action: ${m.type}`);
}

/* =========================================================
   SYNCHRONIZE OFFLINE CHANGES
========================================================= */

// A successful remote mutation is marked audit_pending
// before attempting the audit insert.
//
// Retrying an audit_pending action will not intentionally
// repeat the remote database mutation.

export async function syncHouseholds(userId) {
  if (syncRunning) {
    return { busy: true, uploaded: 0 };
  }

  if (!navigator.onLine) {
    return {
      uploaded: 0,
      error:
        'Offline: changes are still saved on this device.',
    };
  }

  syncRunning = true;
  let uploaded = 0;
  let blocked = 0;
  let rejected = 0;

  try {
    for (const m of await queueRows(userId)) {
      if (isBlockedLegacy(m)) { blocked++; continue; }
      if (isRejectedArchive(m)) { rejected++; continue; }
      try {
        let audit = m.audit;

        if (m.syncStatus !== 'audit_pending') {
          audit = await applyRemoteMutation(userId, m);

          await householdDB.queue.update(m.uuid, {
            syncStatus: 'audit_pending',
            audit,
          });
        }

        if (!audit) {
          throw new Error(
            'Missing audit metadata for synchronized change',
          );
        }

        await writeAudit(userId, audit);

        await householdDB.queue.delete(m.uuid);

        uploaded++;
      } catch (error) {
        if (m.syncStatus !== "audit_pending" && m.type.endsWith("-archive") && m.data?.is_archived === true && /^(Resident|Household) has an ongoing pregnancy[.!]?$/i.test(error.message || "")) {
          await householdDB.queue.update(m.uuid, { syncStatus: "archive_rejected", rejectionReason: error.message });
          rejected++;
          continue;
        }
        return {
          rejected,
          uploaded,
          blocked,
          error:
            error.message || 'Synchronization failed',
        };
      }
    }

    return {
      uploaded,
      blocked,
      rejected,
      error: null,
    };
  } finally {
    syncRunning = false;
  }
}


const ongoingPregnancyStatuses = ['active', 'for_review', 'high_risk', 'referred'];

export async function verifyArchivePregnancy(householdId, residentId = null) {
  if (!navigator.onLine) throw new Error('Connect to the internet to verify pregnancy status before archiving.');
  if (isLocal(householdId) || (residentId != null && isLocal(residentId)))
    throw new Error('Synchronize the record before archiving.');
  let query = supabase.from('pregnant_women')
    .select('id,residents!inner(household_id)')
    .in('status', ongoingPregnancyStatuses);
  query = residentId == null
    ? query.eq('residents.household_id', householdId)
    : query.eq('resident_id', residentId).eq('residents.household_id', householdId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error('Unable to verify pregnancy status: ' + error.message);
  if (data?.length) throw new Error(residentId == null
    ? 'Household has an ongoing pregnancy' : 'Resident has an ongoing pregnancy');
}

export function isRejectedArchive(m) {
  return ['resident-archive', 'household-archive'].includes(m.type) && m.syncStatus === 'archive_rejected';
}
export async function discardRejectedArchive(userId, uuid) {
  if (syncRunning) throw new Error('Wait for synchronization to finish.');
  await householdDB.transaction('rw', householdDB.queue, async () => {
    const m = await householdDB.queue.get(uuid);
    if (!m || key(m.userId) !== key(userId) || !isRejectedArchive(m))
      throw new Error('Rejected request is no longer available.');
    await householdDB.queue.delete(uuid);
  });
}

export async function queueHouseholdArchive(userId, householdId, residentId, archived, reason) {
  if (syncRunning) throw new Error('Wait for synchronization to finish.');
  if (archived && !String(reason || '').trim()) throw new Error('Archive reason required.');
  const cache = await getHouseholdCache(userId);
  const house = cache.households.find(h => key(h.id) === key(householdId));
  const member = residentId == null ? null : (cache.residents[key(householdId)] || []).find(r => key(r.id) === key(residentId));
  if (!house || (residentId != null && !member)) throw new Error('Record unavailable.');
  if (member && house.is_archived) throw new Error('Restore the household first.');
  if (archived && member?.is_household_head) throw new Error('Assign another household head first.');
  if (archived) await verifyArchivePregnancy(householdId, residentId);
  if (syncRunning) throw new Error('Wait for synchronization to finish.');
  const rows = await queueRows(userId);
  await householdDB.queue.add({ uuid: crypto.randomUUID(), userId: key(userId), createdAt: Math.max(Date.now(), ...rows.map(m => Number(m.createdAt)+1)), type: member ? 'resident-archive' : 'household-archive', householdId, entityId: member?.id ?? householdId, data: { is_archived: archived, archived_at: archived ? new Date().toISOString() : null, archived_by: archived ? userId : null, archive_reason: archived ? reason.trim() : null } });
}


// Only unresolved legacy delete requests may be changed here.
export function isBlockedLegacy(m) {
  return ['household-delete', 'resident-delete'].includes(m.type) && m.syncStatus !== 'audit_pending';
}

export async function resolveLegacyHouseholdDeletes(userId, uuid = null, reason = null) {
  if (syncRunning) throw new Error('Wait for synchronization to finish.');
  if (reason !== null && (!uuid || !String(reason).trim())) throw new Error('Select one request and enter an archive reason.');
  syncRunning = true;
  try {
    if (reason !== null) {
      const m = await householdDB.queue.get(uuid);
      if (!m || key(m.userId) !== key(userId) || !isBlockedLegacy(m)) throw new Error('Request unavailable.');
      await verifyArchivePregnancy(m.type === 'resident-delete' ? m.householdId : m.entityId, m.type === 'resident-delete' ? m.entityId : null);
    }
    return await householdDB.transaction('rw', householdDB.queue, householdDB.snapshots, async () => {
      const rows = await queueRows(userId);
      const targets = rows.filter(m => isBlockedLegacy(m) && (uuid === null || m.uuid === uuid));
      if (uuid !== null && !targets.length) throw new Error('Request is no longer available. Refresh the list.');
      if (reason !== null) {
        const m = targets[0];
        const cache = await getHouseholdCache(userId);
        const resident = m.type === 'resident-delete';
        const hid = resident ? m.householdId : m.entityId;
        const house = cache.households.find(h => key(h.id) === key(hid));
        const member = resident ? (cache.residents[key(hid)] || []).find(r => key(r.id) === key(m.entityId)) : null;
        if (!house || (resident && !member)) throw new Error('Record unavailable in cache. Refresh online or ask IT to verify.');
        if (resident && (house.is_archived || member.is_household_head)) throw new Error('Restore the household or assign another household head first.');
        if (rows.some(r => r.type === m.type.replace('-delete','-archive') && key(r.entityId) === key(m.entityId))) throw new Error('An archive or restore is already queued. Discard the legacy request instead.');
        await householdDB.queue.add({uuid: crypto.randomUUID(), userId: key(userId), createdAt: Math.max(Date.now(), ...rows.map(r => Number(r.createdAt)+1)), type: m.type.replace('-delete','-archive'), entityId: m.entityId, householdId: hid, data: {is_archived: true, archived_at: new Date().toISOString(), archived_by: userId, archive_reason: String(reason).trim()}});
      }
      await householdDB.queue.bulkDelete(targets.map(m => m.uuid));
      return targets.length;
    });
  } finally { syncRunning = false; }
}
