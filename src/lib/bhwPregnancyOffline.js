
import Dexie from "dexie";
import { supabase } from "./supabase";

// =========================================================
// OFFLINE DATABASE
// =========================================================

export const pregnancyDB = new Dexie("mchms-bhw-pregnancy-v1");

pregnancyDB.version(1).stores({
  snapshots: "userId",
  queue: "uuid,userId,createdAt",
});

// =========================================================
// HELPERS
// =========================================================

const uid = (v) => String(v);

const local = (v) => String(v).startsWith("local:");

const rel = (v) => (Array.isArray(v) ? v[0] : v);

const newId = () => `local:${crypto.randomUUID()}`;

const ongoingStatuses = [
  "active",
  "for_review",
  "high_risk",
  "referred",
];

const syncLocks = new Set();

const pendingRows = (id) =>
  pregnancyDB.queue
    .where("userId")
    .equals(uid(id))
    .sortBy("createdAt");

export const pendingPregnancyCount = (id) =>
  pregnancyDB.queue
    .where("userId")
    .equals(uid(id))
    .count();

// =========================================================
// REGISTRATION VITAL SIGNS VALIDATION
// =========================================================

function normalizePregnancyData(data) {
  const normalized = { ...data };

  const numericFields = [
    ["registration_weight_kg", "Weight", false],
    ["registration_systolic_bp", "Systolic BP", true],
    ["registration_diastolic_bp", "Diastolic BP", true],
    ["registration_temperature_c", "Temperature", false],
  ];

  for (const [field, label, integer] of numericFields) {
    // Preserve compatibility with older records and queued changes.
    if (!Object.prototype.hasOwnProperty.call(normalized, field)) {
      continue;
    }

    const raw = normalized[field];

    if (
      raw === null ||
      raw === undefined ||
      String(raw).trim() === ""
    ) {
      normalized[field] = null;
      continue;
    }

    const value = Number(raw);

    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`${label} must be a positive number.`);
    }

    if (integer && !Number.isInteger(value)) {
      throw new Error(`${label} must be a whole number.`);
    }

    normalized[field] = value;
  }

  // Validate the blood pressure pair when both fields are supplied.
  const hasSystolic = Object.prototype.hasOwnProperty.call(
    normalized,
    "registration_systolic_bp",
  );

  const hasDiastolic = Object.prototype.hasOwnProperty.call(
    normalized,
    "registration_diastolic_bp",
  );

  if (hasSystolic && hasDiastolic) {
    const systolic = normalized.registration_systolic_bp;
    const diastolic = normalized.registration_diastolic_bp;

    if ((systolic === null) !== (diastolic === null)) {
      throw new Error(
        "Please enter both systolic and diastolic blood pressure.",
      );
    }

    if (
      systolic !== null &&
      diastolic !== null &&
      systolic <= diastolic
    ) {
      throw new Error(
        "Please verify the blood pressure reading. Systolic BP must be greater than diastolic BP.",
      );
    }
  }

  // Supports Common Law and existing civil status values.
  if (
    Object.prototype.hasOwnProperty.call(
      normalized,
      "civil_status",
    )
  ) {
    normalized.civil_status =
      String(normalized.civil_status ?? "").trim() || null;
  }

  if (
    Object.prototype.hasOwnProperty.call(
      normalized,
      "husband_name",
    )
  ) {
    normalized.husband_name =
      String(normalized.husband_name ?? "").trim() || null;
  }

  // MC Book Number is optional and is carried through both online and offline saves.
  // Older queued records without this property remain unchanged.
  if (Object.prototype.hasOwnProperty.call(normalized, "mc_book_number")) {
    normalized.mc_book_number =
      String(normalized.mc_book_number ?? "").trim() || null;
  }

  return normalized;
}

// =========================================================
// GET CACHED PREGNANCY RECORDS
// =========================================================

function legacyArchive(op) {
  return { is_archived: true, archived_at: new Date(op.createdAt).toISOString(), archived_by: op.userId, archive_reason: "Previously queued deletion converted to archive" };
}

export async function getPregnancyCache(userId) {
  const snapshot = await pregnancyDB.snapshots.get(uid(userId));

  const residents = (snapshot?.residents || []).map((r) => ({
    ...r,
  }));

  const records = (snapshot?.records || []).map((r) => ({
    ...r,
  }));

  for (const op of await pendingRows(userId)) {
    const index = records.findIndex(
      (r) => uid(r.id) === uid(op.entityId),
    );

    if (op.type === "delete") {
      if (index >= 0) {
        records[index] = { ...records[index], _pending: true };
      }

      continue;
    }

    if (op.type !== "save") continue;

    const resident = residents.find(
      (r) => uid(r.id) === uid(op.data.resident_id),
    );

    const record = {
      ...(index >= 0 ? records[index] : {}),
      ...Object.fromEntries(Object.entries(op.data).filter(([k]) => !["is_archived", "archived_at", "archived_by", "archive_reason"].includes(k))),

      id: op.entityId,

      resident:
        resident ||
        (index >= 0 ? records[index].resident : null),

      _pending: true,
    };

    if (index >= 0) {
      records[index] = record;
    } else {
      records.unshift(record);
    }
  }

  return {
    areas: snapshot?.areas || [],
    residents: residents.filter(r => !r.is_archived && !r.households?.is_archived),
    records,
    pending: await pendingPregnancyCount(userId),
    cachedAt: snapshot?.cachedAt || null,
  };
}

// =========================================================
// REFRESH PREGNANCY CACHE FROM SUPABASE
// =========================================================

export async function refreshPregnancyCache(userId) {
  if (!navigator.onLine) {
    throw new Error("Internet unavailable");
  }

  const { data: assignments, error: ae } = await supabase
    .from("worker_area_assignments")
    .select(
      "local_area_id,local_areas(id,name,type,barangay_id,barangays(id,name))",
    )
    .eq("worker_id", userId)
    .eq("is_active", true);

  if (ae) throw ae;

  const areas = [
    ...new Map(
      (assignments || [])
        .map((x) => rel(x.local_areas))
        .filter(Boolean)
        .map((a) => [
          uid(a.id),
          {
            ...a,
            barangays: rel(a.barangays),
          },
        ]),
    ).values(),
  ];

  let residents = [];
  let records = [];

  if (areas.length) {
    const { data: hs, error: he } = await supabase
      .from("households")
      .select(
        "id,is_archived,household_code,household_head,address,local_area_id,local_areas(id,name,type,barangays(id,name))",
      )
      .in(
        "local_area_id",
        areas.map((a) => a.id),
      );

    if (he) throw he;

    const houses = (hs || []).map((h) => ({
      ...h,
      local_areas: rel(h.local_areas),
    }));

    if (houses.length) {
      const { data: rs, error: re } = await supabase
        .from("residents")
        .select(
          "id,is_archived,household_id,first_name,middle_name,last_name,sex,birth_date,civil_status,contact_number",
        )
        .in(
          "household_id",
          houses.map((h) => h.id),
        )
        .eq("sex", "Female");

      if (re) throw re;

      residents = (rs || []).map((r) => ({
        ...r,

        households:
          houses.find(
            (h) => uid(h.id) === uid(r.household_id),
          ) || null,
      }));

      if (residents.length) {
        // Includes registration vital signs and postpartum fields.
        const { data: ps, error: pe } = await supabase
          .from("pregnant_women")
          .select("*")
          .in(
            "resident_id",
            residents.map((r) => r.id),
          )
          .order("created_at", {
            ascending: false,
          });

        if (pe) throw pe;

        records = (ps || []).map((p) => ({
          ...p,

          resident:
            residents.find(
              (r) => uid(r.id) === uid(p.resident_id),
            ) || null,
        }));
      }
    }
  }

  await pregnancyDB.snapshots.put({
    userId: uid(userId),
    areas,
    residents,
    records,
    cachedAt: new Date().toISOString(),
  });

  return getPregnancyCache(userId);
}

// =========================================================
// QUEUE PREGNANCY REGISTRATION / UPDATE
// =========================================================

export async function queuePregnancySave(
  userId,
  record,
  data,
) {
  const owner = uid(userId);

  if (syncLocks.has(owner)) {
    throw new Error(
      "Synchronization is in progress. Please try again shortly.",
    );
  }

  return pregnancyDB.transaction(
    "rw",
    pregnancyDB.snapshots,
    pregnancyDB.queue,
    async () => {
      if (!record) {
        const cache = await getPregnancyCache(userId);

        const duplicate = cache.records.some(
          (r) =>
            uid(r.resident_id) === uid(data.resident_id) &&
            ongoingStatuses.includes(r.status || "active"),
        );

        if (duplicate) {
          throw new Error(
            "This woman already has an ongoing pregnancy. Complete that episode before registering another.",
          );
        }
      }

      const entityId = record?.id ?? newId();

      const operations = await pendingRows(userId);

      const existingOperations = operations.filter(
        (op) => uid(op.entityId) === uid(entityId),
      );

      if (
        existingOperations.some((op) => op.type === "delete")
      ) {
        throw new Error(
          "This pregnancy record is already queued for deletion.",
        );
      }

      const existingSaves = existingOperations.filter(
        (op) => op.type === "save",
      );

      const previousData = existingSaves.reduce(
        (merged, op) => ({
          ...merged,
          ...op.data,
        }),
        {},
      );

      // Preserve the original sync UUID for offline registrations.
      const syncUuid =
        previousData.sync_uuid ||
        record?.sync_uuid ||
        crypto.randomUUID();

      const payload = normalizePregnancyData({
        ...previousData,
        ...data,

        ...(!record
          ? {
              status: "active",
            }
          : {}),

        sync_uuid: syncUuid,
      });

      // Replace older pending saves with the latest form values.
      if (existingSaves.length) {
        await pregnancyDB.queue.bulkDelete(
          existingSaves.map((op) => op.uuid),
        );
      }

      await pregnancyDB.queue.put({
        uuid: crypto.randomUUID(),

        userId: owner,

        type: "save",

        entityId,

        data: payload,

        createdAt:
          existingSaves[0]?.createdAt ?? Date.now(),
      });

      return entityId;
    },
  );
}

// =========================================================
// QUEUE PREGNANCY DELETION
// =========================================================

// Archive and restore are online-only; no new archive outbox entries.
async function changeArchive(userId, record, archive, reason) {
  if (!navigator.onLine) throw new Error("Internet required.");
  if (!record?.id || local(record.id)) throw new Error("Sync registration first.");
  if (syncLocks.has(uid(userId))) throw new Error("Synchronization in progress.");
  if ((await pendingRows(userId)).some(op => uid(op.entityId) === uid(record.id))) throw new Error("Resolve pending changes first.");
  const token = sessionStorage.getItem("mchms_session_token");
  if (!token) throw new Error("Sign in again.");
  const { error } = await supabase.rpc("bhw_set_pregnancy_archive", {p_token: token, p_id: record.id, p_archive: archive, p_reason: reason || null});
  if (error) throw error;
}
export async function queuePregnancyArchive(userId, record, reason) {
  if (!String(reason || "").trim()) throw new Error("Archive reason required.");
  return changeArchive(userId, record, true, reason.trim());
}
export async function queuePregnancyRestore(userId, record) {
  return changeArchive(userId, record, false, null);
}

// Compatibility for older callers: never permanently delete.
export async function queuePregnancyDelete(userId, record) {
  return queuePregnancyArchive(userId, record, "Archive requested through legacy delete action");
}

// =========================================================
// UPDATE SNAPSHOT AFTER SUCCESSFUL SYNCHRONIZATION
// =========================================================

async function commitSyncedOperation(
  userId,
  operation,
  serverRecord = null,
) {
  await pregnancyDB.transaction(
    "rw",
    pregnancyDB.snapshots,
    pregnancyDB.queue,
    async () => {
      const snapshot = await pregnancyDB.snapshots.get(
        uid(userId),
      );

      if (snapshot) {
        let records = [...(snapshot.records || [])];

        if (operation.type === "delete" && !serverRecord) {
          records = records.filter(
            (record) =>
              uid(record.id) !== uid(operation.entityId) &&
              !(
                operation.sync_uuid &&
                record.sync_uuid === operation.sync_uuid
              ),
          );
        }

        if (serverRecord) {
          const resident =
            (snapshot.residents || []).find(
              (r) =>
                uid(r.id) === uid(serverRecord.resident_id),
            ) || null;

          const updatedRecord = {
            ...serverRecord,
            resident,
            _pending: false,
          };

          records = records.filter(
            (record) =>
              uid(record.id) !== uid(operation.entityId) &&
              uid(record.id) !== uid(serverRecord.id),
          );

          records.unshift(updatedRecord);
        }

        await pregnancyDB.snapshots.put({
          ...snapshot,
          records,
        });
      }

      // Remove the queue entry only after successful processing.
      await pregnancyDB.queue.delete(operation.uuid);
    },
  );
}

// =========================================================
// SYNCHRONIZE PENDING PREGNANCY RECORDS
// =========================================================

export async function syncPregnancyQueue(userId) {
  if (!navigator.onLine) {
    throw new Error("Internet unavailable");
  }

  const owner = uid(userId);

  if (syncLocks.has(owner)) {
    throw new Error(
      "Pregnancy synchronization is already in progress.",
    );
  }

  syncLocks.add(owner);

  let completed = 0;

  const idMap = new Map();

  try {
    const operations = await pendingRows(userId);

    for (const op of operations) {
      if (!navigator.onLine) {
        throw new Error(
          "Internet connection lost. Remaining changes are still pending.",
        );
      }

      const current = await pregnancyDB.queue.get(op.uuid);

      if (!current) continue;

      // ===================================================
      // SAVE / UPDATE
      // ===================================================

      if (op.type === "save") {
        const data = normalizePregnancyData(op.data);
        if (Object.hasOwn(data, "is_archived")) throw new Error("Legacy archive request requires IT reconciliation. No medical record was removed.");

        const residentId = data.resident_id;

        if (local(residentId)) {
          throw new Error(
            "This resident was created offline. Sync BHW Household first, then refresh this page.",
          );
        }

        if (
          residentId === null ||
          residentId === undefined ||
          !/^[1-9]\d*$/.test(String(residentId))
        ) {
          throw new Error("Invalid resident ID.");
        }

        data.resident_id = String(residentId);

        let serverRecord;

        if (local(op.entityId)) {
          if (!data.sync_uuid) {
            throw new Error(
              "Missing synchronization UUID.",
            );
          }

          const result = await supabase
            .from("pregnant_women")
            .upsert(data, {
              onConflict: "sync_uuid",
            })
            .select("*")
            .single();

          if (result.error) throw result.error;

          serverRecord = result.data;

          idMap.set(
            uid(op.entityId),
            serverRecord.id,
          );
        } else {
          const result = await supabase
            .from("pregnant_women")
            .update(data)
            .eq("id", op.entityId)
            .eq("resident_id", data.resident_id)
            .select("*")
            .single();

          if (result.error) throw result.error;

          serverRecord = result.data;
        }

        if (!serverRecord?.id) {
          throw new Error(
            "Pregnancy record could not be confirmed on the server.",
          );
        }

        await commitSyncedOperation(
          userId,
          op,
          serverRecord,
        );

        completed++;
        continue;
      }

      // ===================================================
      // DELETE
      // ===================================================

      if (op.type === "delete") {
        throw new Error("Legacy deletion requires IT reconciliation. No record was deleted.");
      }

      throw new Error(
        `Unsupported pregnancy operation: ${op.type}`,
      );
    }

    return completed;
  } finally {
    syncLocks.delete(owner);
  }
}
