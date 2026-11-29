import Dexie from "dexie";
import { supabase } from "./supabase";

import {
  getPregnancyCache,
  refreshPregnancyCache,
  syncPregnancyQueue,
} from "./bhwPregnancyOffline";

/* =========================================================
   OFFLINE DATABASE
   Retain existing database and pending changes.
========================================================= */

const db = new Dexie("mchms-bhw-monitoring-v1");

db.version(1).stores({
  snapshots: "key",
  queue: "uuid,userId,createdAt",
});

/* =========================================================
   HELPERS
========================================================= */

const id = (value) => String(value);

const local = (value) =>
  id(value).startsWith("local:");

const keyFor = (userId, pregnancyId) =>
  `${id(userId)}:${id(pregnancyId)}`;

const queued = (userId) =>
  db.queue
    .where("userId")
    .equals(id(userId))
    .sortBy("createdAt");

const activeStatuses = new Set([
  "active",
  "for_review",
  "high_risk",
  "referred",
]);

const completedStatuses = new Set([
  "delivered",
  "miscarriage",
  "stillbirth",
]);

const todayPH = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export function isPostpartumEligible(pregnancy) {
  return Boolean(
    pregnancy &&
      completedStatuses.has(
        String(pregnancy.status || "").toLowerCase()
      ) &&
      pregnancy.date_of_delivery
  );
}

export function isActivePregnancy(pregnancy) {
  return activeStatuses.has(
    pregnancy?.status || "active"
  );
}

function requireUser(userId) {
  if (!userId) {
    throw new Error("User session is required.");
  }
}

function requireWritableKind(kind) {
  if (!["homes", "postpartum"].includes(kind)) {
    throw new Error(
      "ANC clinical records are read-only for BHW."
    );
  }
}

/* =========================================================
   POSTPARTUM SERVER AUTHORIZATION

   These RPC functions must be installed in Supabase
   before postpartum synchronization can work.
========================================================= */

async function postpartumRpc(functionName, params = {}) {
  const token = sessionStorage.getItem(
    "mchms_session_token"
  );

  if (!token) {
    throw new Error(
      "Session expired. Please sign in again."
    );
  }

  const { data, error } = await supabase.rpc(
    functionName,
    {
      p_token: token,
      ...params,
    }
  );

  if (error) throw error;

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
}

/* =========================================================
   PENDING CHANGES
========================================================= */

export async function pendingMonitoringCount(userId) {
  if (!userId) return 0;

  return db.queue
    .where("userId")
    .equals(id(userId))
    .count();
}

export async function pendingPostpartumCount(userId) {
  if (!userId) return 0;

  const rows = await queued(userId);

  return rows.filter(
    (row) => row.kind === "postpartum"
  ).length;
}

export async function getPendingMonitoringChanges(userId) {
  if (!userId) return [];

  return queued(userId);
}

/* =========================================================
   GET MONITORING WOMEN

   Display pregnancy episodes individually so previous
   completed pregnancies are not hidden by new pregnancies.
========================================================= */

export async function getMonitoringWomen(userId) {
  requireUser(userId);

  const cache = await getPregnancyCache(userId);

  const snapshot = await db.snapshots.get(
    `list:${id(userId)}`
  );

  const residents = cache.residents || [];

  const residentMap = new Map(
    residents.map((resident) => [
      id(resident.id),
      resident,
    ])
  );

  const women = [];

  for (const pregnancy of cache.records || []) {
    const resident = residentMap.get(
      id(pregnancy.resident_id)
    );

    if (!resident) continue;

    const anc = (snapshot?.anc || []).filter(
      (visit) =>
        id(visit.pregnant_woman_id) ===
        id(pregnancy.id)
    );

    const detailSnapshot = await db.snapshots.get(
      keyFor(userId, pregnancy.id)
    );

    const homeVisits = await overlay(
      userId,
      pregnancy.id,
      "homes",
      (snapshot?.homes || []).filter(
        (visit) =>
          id(visit.pregnant_woman_id) ===
          id(pregnancy.id)
      )
    );

    const postpartumVisits = await overlay(
      userId,
      pregnancy.id,
      "postpartum"
    );

    const postpartumEligible =
      isPostpartumEligible(pregnancy);

    const monitoringPhase = postpartumEligible
      ? "postpartum"
      : isActivePregnancy(pregnancy)
        ? "prenatal"
        : "history";

    const latestPostpartum =
      postpartumVisits[0] || null;

    const nextHomeVisit = homeVisits
      .map((visit) => visit.next_visit_date)
      .filter(
        (date) => date && date >= todayPH()
      )
      .sort()[0] || null;

    const nextVisitDate = postpartumEligible
      ? latestPostpartum?.next_visit_date || null
      : nextHomeVisit;

    women.push({
      ...resident,

      monitoring_key: id(pregnancy.id),

      pregnancy,

      monitoring_phase: monitoringPhase,

      postpartum_eligible: postpartumEligible,

      visit_count:
        detailSnapshot?.anc?.length ??
        anc.length,

      home_visit_count: homeVisits.length,

      postpartum_visit_count:
        postpartumVisits.length,

      latest_postpartum_visit:
        latestPostpartum,

      postpartum_cached:
        Array.isArray(detailSnapshot?.postpartum),

      next_postpartum_visit_date:
        latestPostpartum?.next_visit_date || null,

      next_visit_date: nextVisitDate,
    });
  }

  women.sort((a, b) => {
    const activeDifference =
      Number(isActivePregnancy(b.pregnancy)) -
      Number(isActivePregnancy(a.pregnancy));

    if (activeDifference !== 0) {
      return activeDifference;
    }

    return String(
      b.pregnancy.created_at || ""
    ).localeCompare(
      String(a.pregnancy.created_at || "")
    );
  });

  return {
    areas: cache.areas || [],
    women,
    cachedAt: cache.cachedAt,
  };
}

/* =========================================================
   REFRESH MONITORING WOMEN
========================================================= */

export async function refreshMonitoringWomen(userId) {
  requireUser(userId);

  if (!navigator.onLine) {
    return getMonitoringWomen(userId);
  }

  await refreshPregnancyCache(userId);

  const cache = await getPregnancyCache(userId);

  const ids = [
    ...new Set(
      (cache.records || [])
        .filter((record) => !local(record.id))
        .map((record) => record.id)
    ),
  ];

  const anc = [];
  const homes = [];

  // Batch requests to avoid excessively large URLs.
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);

    const [a, h] = await Promise.all([
      supabase
        .from("pregnant_woman_visits")
        .select(
          "id,pregnant_woman_id,visit_number,visit_date"
        )
        .in("pregnant_woman_id", batch),

      supabase
        .from("pregnant_woman_home_visits")
        .select(
          "id,pregnant_woman_id,visit_number,visit_date,next_visit_date"
        )
        .in("pregnant_woman_id", batch),
    ]);

    if (a.error) throw a.error;
    if (h.error) throw h.error;

    anc.push(...(a.data || []));
    homes.push(...(h.data || []));
  }

  await db.snapshots.put({
    key: `list:${id(userId)}`,
    anc,
    homes,
    cachedAt: new Date().toISOString(),
  });

  return getMonitoringWomen(userId);
}

/* =========================================================
   OVERLAY OFFLINE CHANGES
========================================================= */

async function overlay(
  userId,
  pregnancyId,
  kind,
  fallback = []
) {
  const snap = await db.snapshots.get(
    keyFor(userId, pregnancyId)
  );

  const rows = [
    ...(snap?.[kind] || fallback),
  ];

  for (const op of await queued(userId)) {
    if (
      op.kind !== kind ||
      id(op.pregnancyId) !== id(pregnancyId)
    ) {
      continue;
    }

    const index = rows.findIndex(
      (record) =>
        id(record.id) === id(op.entityId)
    );

    if (op.type === "delete") {
      if (index >= 0) {
        rows.splice(index, 1);
      }

      continue;
    }

    const row = {
      ...(index >= 0 ? rows[index] : {}),
      ...op.data,
      id: op.entityId,
      pregnant_woman_id: pregnancyId,
      _pending: true,
    };

    if (index >= 0) {
      rows[index] = row;
    } else {
      rows.push(row);
    }
  }

  if (kind === "postpartum") {
    return rows.sort(
      (a, b) =>
        String(b.visit_date || "").localeCompare(
          String(a.visit_date || "")
        ) ||
        String(b.created_at || "").localeCompare(
          String(a.created_at || "")
        )
    );
  }

  return rows.sort(
    (a, b) =>
      Number(a.visit_number || 0) -
      Number(b.visit_number || 0)
  );
}

/* =========================================================
   CACHED MONITORING RECORDS
========================================================= */

export const cachedAncVisits = (
  userId,
  pregnancyId
) => overlay(userId, pregnancyId, "anc");

export const cachedHomeVisits = (
  userId,
  pregnancyId
) => overlay(userId, pregnancyId, "homes");

export const cachedPostpartumVisits = (
  userId,
  pregnancyId
) => overlay(userId, pregnancyId, "postpartum");

/* =========================================================
   REFRESH PRENATAL VISITS
========================================================= */

export async function refreshMonitoringVisits(
  userId,
  pregnancyId
) {
  requireUser(userId);

  if (!navigator.onLine || local(pregnancyId)) {
    return {
      anc: await cachedAncVisits(
        userId,
        pregnancyId
      ),

      homes: await cachedHomeVisits(
        userId,
        pregnancyId
      ),

      postpartum: await cachedPostpartumVisits(
        userId,
        pregnancyId
      ),
    };
  }

  const [a, h] = await Promise.all([
    supabase
      .from("pregnant_woman_visits")
      .select("*")
      .eq("pregnant_woman_id", pregnancyId)
      .order("visit_number", {
        ascending: true,
      }),

    supabase
      .from("pregnant_woman_home_visits")
      .select("*")
      .eq("pregnant_woman_id", pregnancyId)
      .order("visit_number", {
        ascending: true,
      }),
  ]);

  if (a.error) throw a.error;
  if (h.error) throw h.error;

  const key = keyFor(userId, pregnancyId);

  await db.transaction(
    "rw",
    db.snapshots,
    async () => {
      const previous =
        (await db.snapshots.get(key)) || {};

      await db.snapshots.put({
        ...previous,
        key,
        anc: a.data || [],
        homes: h.data || [],
        cachedAt: new Date().toISOString(),
      });
    }
  );

  return {
    anc: await cachedAncVisits(
      userId,
      pregnancyId
    ),

    homes: await cachedHomeVisits(
      userId,
      pregnancyId
    ),

    postpartum: await cachedPostpartumVisits(
      userId,
      pregnancyId
    ),
  };
}

/* =========================================================
   REFRESH POSTPARTUM VISITS

   Separate from prenatal refresh so postpartum server
   errors do not prevent existing prenatal monitoring.
========================================================= */

export async function refreshPostpartumVisits(
  userId,
  pregnancyId
) {
  requireUser(userId);

  if (!navigator.onLine || local(pregnancyId)) {
    return cachedPostpartumVisits(
      userId,
      pregnancyId
    );
  }

  const result = await postpartumRpc(
    "mchms_list_postpartum_visits",
    {
      p_pregnancy_id: pregnancyId,
    }
  );

  const rows = Array.isArray(result)
    ? result
    : result?.visits;

  if (!Array.isArray(rows)) {
    throw new Error(
      "Invalid postpartum records response."
    );
  }

  const key = keyFor(userId, pregnancyId);

  await db.transaction(
    "rw",
    db.snapshots,
    async () => {
      const previous =
        (await db.snapshots.get(key)) || {};

      await db.snapshots.put({
        ...previous,
        key,
        postpartum: rows,
        postpartumCachedAt:
          new Date().toISOString(),
      });
    }
  );

  return cachedPostpartumVisits(
    userId,
    pregnancyId
  );
}

/* =========================================================
   POSTPARTUM VALIDATION
========================================================= */

async function validatePostpartumSave(
  userId,
  pregnancyId,
  record,
  data
) {
  const cache = await getPregnancyCache(userId);

  const pregnancy = (cache.records || []).find(
    (item) =>
      id(item.id) === id(pregnancyId)
  );

  if (!isPostpartumEligible(pregnancy)) {
    throw new Error(
      "A completed pregnancy outcome and delivery date are required."
    );
  }

  if (record) {
    if (
      id(record.recorded_by) !== id(userId)
    ) {
      throw new Error(
        "You can only edit your own postpartum visits."
      );
    }

    if (
      !["pending", "returned"].includes(
        record.review_status
      )
    ) {
      throw new Error(
        "Reviewed postpartum visits cannot be edited."
      );
    }
  }

  const visitDate = String(
    data.visit_date || ""
  );

  const nextDate = String(
    data.next_visit_date || ""
  );

  const deliveryDate = String(
    pregnancy.date_of_delivery || ""
  ).slice(0, 10);

  if (!visitDate) {
    throw new Error("Visit date is required.");
  }

  if (visitDate < deliveryDate) {
    throw new Error(
      "Postpartum visit cannot be before delivery."
    );
  }

  if (visitDate > todayPH()) {
    throw new Error(
      "Visit date cannot be in the future."
    );
  }

  if (nextDate && nextDate <= visitDate) {
    throw new Error(
      "Next visit must be after the current visit."
    );
  }

  return {
    visit_date: visitDate,

    findings:
      String(data.findings || "").trim() ||
      null,

    danger_signs:
      String(data.danger_signs || "").trim() ||
      null,

    action_taken:
      String(data.action_taken || "").trim() ||
      null,

    next_visit_date: nextDate || null,

    recorded_by: userId,

    review_status: "pending",

    updated_at: new Date().toISOString(),
  };
}

/* =========================================================
   SAVE MONITORING RECORD OFFLINE
========================================================= */

export async function queueMonitoringSave(
  userId,
  pregnancyId,
  kind,
  record,
  data
) {
  requireUser(userId);
  requireWritableKind(kind);

  let normalized = { ...data };

  if (kind === "postpartum") {
    normalized = await validatePostpartumSave(
      userId,
      pregnancyId,
      record,
      data
    );
  }

  const entityId =
    record?.id ??
    `local:${crypto.randomUUID()}`;

  await db.transaction(
    "rw",
    db.queue,
    async () => {
      const previous = (
        await queued(userId)
      ).filter(
        (op) =>
          op.kind === kind &&
          id(op.pregnancyId) ===
            id(pregnancyId) &&
          id(op.entityId) === id(entityId)
      );

      const syncUuid =
        record?.sync_uuid ||
        previous.find(
          (op) => op.data?.sync_uuid
        )?.data.sync_uuid ||
        crypto.randomUUID();

      await db.queue.bulkDelete(
        previous.map((op) => op.uuid)
      );

      await db.queue.put({
        uuid: crypto.randomUUID(),
        userId: id(userId),
        pregnancyId,
        kind,
        type: "save",
        entityId,

        data: {
          ...normalized,
          pregnant_woman_id: pregnancyId,
          sync_uuid: syncUuid,
        },

        createdAt:
          previous[0]?.createdAt ||
          Date.now(),
      });
    }
  );

  return entityId;
}

/* =========================================================
   SAVE POSTPARTUM VISIT
========================================================= */

export async function queuePostpartumSave(
  userId,
  pregnancyId,
  record,
  data
) {
  return queueMonitoringSave(
    userId,
    pregnancyId,
    "postpartum",
    record,
    data
  );
}

/* =========================================================
   DELETE MONITORING RECORD

   Synced postpartum records are retained for clinical
   history. Only unsynchronized postpartum drafts can
   be removed by BHW.
========================================================= */

export async function queueMonitoringDelete(
  userId,
  pregnancyId,
  kind,
  record
) {
  requireUser(userId);
  requireWritableKind(kind);

  if (!record?.id) {
    throw new Error("Record ID is required.");
  }

  if (kind === "postpartum") {
    if (
      id(record.recorded_by) !== id(userId)
    ) {
      throw new Error(
        "You cannot delete another worker's record."
      );
    }

    if (!local(record.id)) {
      throw new Error(
        "Submitted postpartum records cannot be deleted by BHW."
      );
    }
  }

  await db.transaction(
    "rw",
    db.queue,
    async () => {
      const previous = (
        await queued(userId)
      ).filter(
        (op) =>
          op.kind === kind &&
          id(op.pregnancyId) ===
            id(pregnancyId) &&
          id(op.entityId) === id(record.id)
      );

      await db.queue.bulkDelete(
        previous.map((op) => op.uuid)
      );

      if (!local(record.id)) {
        await db.queue.put({
          uuid: crypto.randomUUID(),
          userId: id(userId),
          pregnancyId,
          kind,
          type: "delete",
          entityId: record.id,
          createdAt: Date.now(),
        });
      }
    }
  );
}

export async function queuePostpartumDelete(
  userId,
  pregnancyId,
  record
) {
  return queueMonitoringDelete(
    userId,
    pregnancyId,
    "postpartum",
    record
  );
}

/* =========================================================
   RESOLVE PREGNANCY SERVER ID
========================================================= */

async function resolvePregnancyId(
  userId,
  pregnancyId,
  localPregnancyUuids
) {
  if (!local(pregnancyId)) {
    return pregnancyId;
  }

  const cache = await getPregnancyCache(userId);

  const uuid =
    localPregnancyUuids.get(id(pregnancyId)) ||
    (cache.records || []).find(
      (record) =>
        id(record.id) === id(pregnancyId)
    )?.sync_uuid ||
    String(pregnancyId).slice(6);

  if (!uuid) {
    throw new Error(
      "Sync the pregnancy registration first."
    );
  }

  const { data, error } = await supabase
    .from("pregnant_women")
    .select("id")
    .eq("sync_uuid", uuid)
    .maybeSingle();

  if (error) throw error;

  if (!data) {
    throw new Error(
      "Pregnancy registration has not synchronized yet."
    );
  }

  return data.id;
}

/* =========================================================
   SYNC PRENATAL HOME VISIT
========================================================= */

async function syncHomeVisit(op, pregnancyId) {
  const table = "pregnant_woman_home_visits";

  if (op.type === "save") {
    const data = {
      ...op.data,
      pregnant_woman_id: pregnancyId,
    };

    if (local(op.entityId)) {
      const result = await supabase
        .from(table)
        .upsert(data, {
          onConflict: "sync_uuid",
        })
        .select("*")
        .single();

      if (result.error) throw result.error;

      return result.data;
    }

    const result = await supabase
      .from(table)
      .update(data)
      .eq("id", op.entityId)
      .eq("pregnant_woman_id", pregnancyId)
      .select("*")
      .single();

    if (result.error) throw result.error;

    return result.data;
  }

  if (op.type === "delete") {
    const { data, error } = await supabase
      .from(table)
      .delete()
      .eq("id", op.entityId)
      .eq("pregnant_woman_id", pregnancyId)
      .select("id");

    if (error) throw error;

    if (!data?.length) {
      throw new Error(
        "Home visit not found or deletion not permitted."
      );
    }

    return null;
  }

  throw new Error("Unknown home visit operation.");
}

/* =========================================================
   SYNC POSTPARTUM VISIT

   Server must verify session, assigned area, pregnancy
   outcome, record ownership and current review status.
========================================================= */

async function syncPostpartumVisit(
  op,
  pregnancyId
) {
  if (op.type !== "save") {
    throw new Error(
      "Submitted postpartum records cannot be deleted."
    );
  }

  const result = await postpartumRpc(
    "mchms_save_postpartum_visit",
    {
      p_pregnancy_id: pregnancyId,

      p_visit_id: local(op.entityId)
        ? null
        : op.entityId,

      p_sync_uuid: op.data.sync_uuid,

      p_data: {
        visit_date: op.data.visit_date,
        findings: op.data.findings,
        danger_signs: op.data.danger_signs,
        action_taken: op.data.action_taken,
        next_visit_date:
          op.data.next_visit_date,
      },
    }
  );

  const record = result?.visit || result;

  if (!record?.id) {
    throw new Error(
      "Server did not confirm postpartum save."
    );
  }

  return record;
}

/* =========================================================
   UPDATE CACHE AFTER SUCCESSFUL SYNCHRONIZATION
========================================================= */

async function commitSyncedOperation(
  userId,
  pregnancyId,
  op,
  serverRecord
) {
  const key = keyFor(userId, pregnancyId);

  await db.transaction(
    "rw",
    db.snapshots,
    db.queue,
    async () => {
      const snapshot =
        (await db.snapshots.get(key)) || {
          key,
        };

      const rows = [
        ...(snapshot[op.kind] || []),
      ].filter(
        (record) =>
          id(record.id) !== id(op.entityId) &&
          (
            !serverRecord ||
            id(record.id) !==
              id(serverRecord.id)
          )
      );

      if (serverRecord) {
        rows.push(serverRecord);
      }

      await db.snapshots.put({
        ...snapshot,
        key,
        [op.kind]: rows,
      });

      // Remove only the confirmed mutation.
      await db.queue.delete(op.uuid);
    }
  );
}

/* =========================================================
   SYNCHRONIZATION
========================================================= */

let syncing = false;

export async function syncMonitoringQueue(userId) {
  requireUser(userId);

  if (!navigator.onLine) {
    throw new Error(
      "Internet unavailable. Changes remain on this device."
    );
  }

  if (syncing) return 0;

  syncing = true;

  let count = 0;

  const errors = [];

  try {
    const pregnancyBeforeSync =
      await getPregnancyCache(userId);

    const localPregnancyUuids = new Map(
      (pregnancyBeforeSync.records || [])
        .filter(
          (record) =>
            local(record.id) &&
            record.sync_uuid
        )
        .map((record) => [
          id(record.id),
          record.sync_uuid,
        ])
    );

    const parentResult =
      await syncPregnancyQueue(userId);

    if (parentResult?.error) {
      throw new Error(
        parentResult.error
      );
    }

    for (const op of await queued(userId)) {
      try {
        // Skip an operation replaced before upload.
        if (!(await db.queue.get(op.uuid))) {
          continue;
        }

        const pregnancyId =
          await resolvePregnancyId(
            userId,
            op.pregnancyId,
            localPregnancyUuids
          );

        let serverRecord;

        if (op.kind === "homes") {
          serverRecord = await syncHomeVisit(
            op,
            pregnancyId
          );
        } else if (
          op.kind === "postpartum"
        ) {
          serverRecord =
            await syncPostpartumVisit(
              op,
              pregnancyId
            );
        } else {
          throw new Error(
            "Unknown monitoring section."
          );
        }

        await commitSyncedOperation(
          userId,
          pregnancyId,
          op,
          serverRecord
        );

        count++;
      } catch (error) {
        // Failed operations remain in IndexedDB.
        // Other records can still synchronize.
        errors.push(
          `${op.kind}: ${
            error.message ||
            "Synchronization failed."
          }`
        );
      }
    }

    if (errors.length) {
      throw new Error(
        `${count} change(s) synchronized. ` +
        `${errors.length} change(s) remain pending. ` +
        errors[0]
      );
    }

    return count;
  } finally {
    syncing = false;
  }
}

/* =========================================================
   POSTPARTUM SCHEDULE STATUS
========================================================= */

export function getPostpartumScheduleStatus(
  nextVisitDate
) {
  if (!nextVisitDate) {
    return {
      status: "not_scheduled",
      label: "Not Scheduled",
      daysDifference: null,
    };
  }

  const date = String(nextVisitDate).slice(
    0,
    10
  );

  const today = todayPH();

  const targetTime = Date.parse(
    `${date}T00:00:00Z`
  );

  const todayTime = Date.parse(
    `${today}T00:00:00Z`
  );

  if (
    !Number.isFinite(targetTime) ||
    !Number.isFinite(todayTime)
  ) {
    return {
      status: "not_scheduled",
      label: "Invalid Schedule",
      daysDifference: null,
    };
  }

  const daysDifference = Math.round(
    (targetTime - todayTime) / 86400000
  );

  if (daysDifference < 0) {
    return {
      status: "missed",
      label: "Missed Postpartum Visit",
      daysDifference,
    };
  }

  if (daysDifference === 0) {
    return {
      status: "due_today",
      label: "Due Today",
      daysDifference,
    };
  }

  if (daysDifference <= 7) {
    return {
      status: "upcoming",
      label: "Upcoming",
      daysDifference,
    };
  }

  return {
    status: "scheduled",
    label: "Scheduled",
    daysDifference,
  };
}