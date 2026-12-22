import Dexie from "dexie";
import { supabase } from "./supabase";

const db = new Dexie("mchms-midwife-child-monitoring-v1");
db.version(1).stores({
  snapshots: "key",
  queue: "++id, owner, createdAt",
  drafts: "key",
});

const assignedBarangayIds = (u) => {
  const values = [
    ...(Array.isArray(u?.barangay_ids) ? u.barangay_ids : []),
    ...(Array.isArray(u?.assigned_barangays)
      ? u.assigned_barangays.map((item) =>
          item && typeof item === "object" ? item.id : item,
        )
      : []),
    ...(u?.barangay_id != null ? [u.barangay_id] : []),
  ];
  return [...new Set(values.filter((value) => value != null).map(String))].sort();
};

const owner = (u) => {
  const base = `${u.id}:${u.role}:${u.district_id}`;
  return u.role === "midwife"
    ? `${base}:${assignedBarangayIds(u).join(",") || "unassigned"}`
    : base;
};
const key = (u, t, id = "all") => `${owner(u)}:${t}:${id}`;

export const monitorableChild = (c) =>
  c?.is_archived === false &&
  c?.household?.is_archived === false &&
  (!c.health_record || c.health_record.is_archived === false);

export async function readChildMonitoringCache(u, t, id) {
  const data = (await db.snapshots.get(key(u, t, id)))?.data ?? null;
  return t === "children" && Array.isArray(data)
    ? data.filter(monitorableChild)
    : data;
}

export async function writeChildMonitoringCache(u, t, id, data) {
  await db.snapshots.put({
    key: key(u, t, id),
    data: t === "children" ? data.filter(monitorableChild) : data,
    savedAt: new Date().toISOString(),
  });
}

export async function readChildMonitoringDraft(u, c, s, r) {
  return (await db.drafts.get(key(u, `draft:${s}:${r}`, c)))?.data ?? null;
}
export async function writeChildMonitoringDraft(u, c, s, r, data) {
  await db.drafts.put({
    key: key(u, `draft:${s}:${r}`, c),
    data,
    savedAt: new Date().toISOString(),
  });
}
export async function deleteChildMonitoringDraft(u, c, s, r) {
  await db.drafts.delete(key(u, `draft:${s}:${r}`, c));
}
export async function pendingChildMonitoringChanges(u) {
  return db.queue.where("owner").equals(owner(u)).sortBy("createdAt");
}

export const TABLES = {
  newborn: "child_newborn_tracking",
  monitoring: "child_monitoring",
  immunization: "child_immunization",
  feeding: "child_feeding",
  micronutrients: "child_micronutrients",
  deworming: "child_deworming",
  followup: "child_followups",
};

function validateUser(u) {
  if (!u?.id || !u?.district_id || !["midwife", "nurse"].includes(u.role)) {
    throw new Error("Valid district-assigned session required.");
  }
  if (u.role === "midwife" && assignedBarangayIds(u).length === 0) {
    throw new Error("No barangay is assigned to this Midwife account.");
  }
}

export async function verifyChildMonitoringActor(u) {
  validateUser(u);
  const { data, error } = await supabase
    .from("users")
    .select("id,role,district_id,barangay_id,is_active,is_retired")
    .eq("id", u.id)
    .single();
  if (error) throw error;

  if (
    data.is_active !== true ||
    data.is_retired !== false ||
    data.role !== u.role ||
    String(data.district_id) !== String(u.district_id)
  ) {
    throw new Error(
      "Account is inactive, retired or outside its assigned district.",
    );
  }

  if (u.role === "midwife") {
    const sessionIds = assignedBarangayIds(u);
    if (!sessionIds.length) {
      throw new Error(
        "Your session has no barangay assignment. Sign out and sign in again after the administrator updates your assignments.",
      );
    }
  }

  if (u.role === "nurse") {
    const { data: access, error: accessError } = await supabase
      .from("child_monitoring_access")
      .select("id")
      .eq("nurse_id", u.id)
      .eq("district_id", u.district_id)
      .eq("is_active", true)
      .limit(1);
    if (accessError) throw accessError;
    if (!access?.length) {
      throw new Error("Nurse monitoring authorization is not active.");
    }
  }
}

export async function verifyChildMonitoringScope(u, id) {
  await verifyChildMonitoringActor(u);

  const { data: child, error: childError } = await supabase
    .from("child_health_records")
    .select("id,resident_id,is_archived")
    .eq("id", id)
    .single();
  if (childError) throw childError;
  if (child.is_archived !== false) {
    throw new Error("Child health record is archived.");
  }

  const { data: resident, error: residentError } = await supabase
    .from("residents")
    .select(
      "is_archived,households(is_archived,local_areas(barangay_id,barangays(id,district_id)))",
    )
    .eq("id", child.resident_id)
    .single();
  if (residentError) throw residentError;

  const household = resident?.households;
  const barangay = household?.local_areas?.barangays;
  if (String(barangay?.district_id ?? "") !== String(u.district_id)) {
    throw new Error("Child is outside your district.");
  }
  if (
    resident?.is_archived !== false ||
    household?.is_archived !== false
  ) {
    throw new Error(
      "Child or household is archived or archive status is unavailable.",
    );
  }

  if (u.role === "midwife") {
    const sessionIds = assignedBarangayIds(u);
    if (
      barangay?.id == null ||
      !sessionIds.includes(String(barangay.id))
    ) {
      throw new Error("Child is outside your assigned barangays.");
    }
  }
}

function validateOperation(o) {
  if (
    !["insert", "update", "delete"].includes(o.method) ||
    !Object.values(TABLES).includes(o.table) ||
    !o.childHealthRecordId ||
    (o.method !== "insert" && o.rowId == null)
  ) {
    throw new Error("Invalid monitoring operation.");
  }
  if (
    o.method !== "delete" &&
    String(o.payload?.child_health_record_id) !==
      String(o.childHealthRecordId)
  ) {
    throw new Error("Child record mismatch.");
  }
}

async function findCachedChild(u, childHealthRecordId) {
  const prefix = `${owner(u)}:children:`;
  const snapshots = await db.snapshots.toArray();
  for (const snapshot of snapshots) {
    if (!String(snapshot.key).startsWith(prefix)) continue;
    const match = (snapshot.data || []).find(
      (child) =>
        String(child.health_record?.id) === String(childHealthRecordId),
    );
    if (match) return match;
  }
  return null;
}

export async function queueChildMonitoringChange(u, operation) {
  validateUser(u);
  validateOperation(operation);
  if (operation.method === "delete") {
    throw new Error(
      "Permanent deletion requires the online deletion dialog.",
    );
  }

  if (navigator.onLine) {
    await verifyChildMonitoringScope(u, operation.childHealthRecordId);
  } else {
    const cachedChild = await findCachedChild(
      u,
      operation.childHealthRecordId,
    );
    if (!cachedChild || !monitorableChild(cachedChild)) {
      throw new Error(
        "Child is not in the current assigned-area cache or archive status is unavailable offline. Refresh online first.",
      );
    }
    if (u.role === "midwife") {
      if (!assignedBarangayIds(u).includes(String(cachedChild.barangay?.id ?? ""))) {
        throw new Error("Child is outside your assigned barangays.");
      }
    } else if (
      String(cachedChild.barangay?.district_id ?? u.district_id) !==
      String(u.district_id)
    ) {
      throw new Error("Child is outside your district.");
    }
  }

  return db.queue.add({
    ...operation,
    owner: owner(u),
    createdAt: new Date().toISOString(),
  });
}

const locks = new Set();

export async function syncChildMonitoringChanges(u) {
  validateUser(u);
  if (!navigator.onLine) {
    throw new Error("Connect to the internet to synchronize.");
  }

  const lockKey = owner(u);
  if (locks.has(lockKey)) {
    throw new Error("Synchronization already running.");
  }
  locks.add(lockKey);

  try {
    const entries = await pendingChildMonitoringChanges(u);
    let completed = 0;

    for (const item of entries) {
      validateOperation(item);
      if (item.method === "delete") {
        throw new Error(
          "Legacy queued deletion requires IT review; retained locally.",
        );
      }

      await verifyChildMonitoringScope(u, item.childHealthRecordId);

      let request = supabase.from(item.table);
      if (item.method === "insert") {
        request = request.insert(item.payload);
      } else {
        request =
          item.method === "update"
            ? request.update(item.payload)
            : request.delete();
        request = request
          .eq("id", item.rowId)
          .eq("child_health_record_id", item.childHealthRecordId);
      }

      const { data, error } = await request.select("id");
      if (error) throw error;
      if (!data?.length) {
        throw new Error(
          "Server did not confirm the change; synchronization stopped.",
        );
      }

      await db.queue.delete(item.id);
      completed++;
    }
    return completed;
  } finally {
    locks.delete(lockKey);
  }
}
