import Dexie from "dexie";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Baby,
  Plus,
  Search,
  Edit,
  Archive,
  ArchiveRestore,
  ShieldCheck,
  X,
  Save,
  Eye,
  UserRound,
  MapPin,
  CalendarDays,
  RefreshCw,
  Wifi,
  WifiOff,
  FileText,
  Clock3,
  AlertCircle,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

import {
  getPregnancyCache,
  refreshPregnancyCache,
  queuePregnancySave,
  queuePregnancyArchive,
  queuePregnancyRestore,
  syncPregnancyQueue,
} from "../../lib/bhwPregnancyOffline";

import {
  bhwPregnancyDraftKey,
  readBhwPregnancyDraft,
  saveBhwPregnancyDraft,
  deleteBhwPregnancyDraft,
} from "../../lib/bhwPregnancyDrafts";

// Separate durable outbox for the atomic household + pregnancy RPC.
const combinedDB = new Dexie("mchms-bhw-pregnancy-combined-v1");
combinedDB.version(1).stores({ queue: "uuid,userId,createdAt" });
const combinedRows = (id) =>
  combinedDB.queue.where("userId").equals(String(id)).sortBy("createdAt");
async function syncCombined(userId) {
  if (!(await combinedRows(userId)).length) return;
  const token = sessionStorage.getItem("mchms_session_token");
  if (!token) throw new Error("Please sign in again before synchronizing.");
  for (const row of await combinedRows(userId)) {
    if (!navigator.onLine) return;
    if (!row.args.p_head)
      throw new Error(
        "Legacy pending registration lacks head details. Reconcile with IT before syncing.",
      );
    // Claim atomically across tabs. Never blindly replay an uncertain RPC.
    const claimed = await combinedDB.transaction(
      "rw",
      combinedDB.queue,
      async () => {
        const current = await combinedDB.queue.get(row.uuid);
        if (!current) return false;
        if (current.state !== "queued")
          throw new Error(
            "A combined registration needs reconciliation. Check the server household code before retrying.",
          );
        await combinedDB.queue.update(row.uuid, { state: "sending" });
        return true;
      },
    );
    if (!claimed) continue;
    try {
      const { error } = await supabase.rpc("mchms_register_woman_household", {
        p_token: token,
        ...row.args,
      });
      if (error) throw error;
      await combinedDB.queue.delete(row.uuid);
    } catch (error) {
      await combinedDB.queue.update(row.uuid, { state: "review" });
      throw new Error(
        "Combined registration retained locally; verify server household code " +
          row.args.p_household.household_code +
          " before retrying. " +
          (error.message || "Sync failed"),
      );
    }
  }
}

// =========================================================
// HELPERS
// =========================================================

const today = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const HEAD_FIELDS = [
  "first_name",
  "middle_name",
  "last_name",
  "birth_date",
  "sex",
  "civil_status",
  "contact_number",
];
const CIVIL = [
  "Single",
  "Married",
  "Common Law",
  "Widowed",
  "Separated",
  "Divorced",
];
const headPayload = (f) =>
  Object.fromEntries(
    HEAD_FIELDS.map((k) => [k, String(f[`head_${k}`] ?? "").trim() || null]),
  );
const headName = (h) =>
  [h.first_name, h.middle_name, h.last_name].filter(Boolean).join(" ");
function validHead(h) {
  return (
    h.first_name &&
    h.last_name &&
    h.birth_date &&
    h.birth_date >= "1900-01-01" &&
    h.birth_date <= new Date().toISOString().slice(0, 10) &&
    ["Male", "Female"].includes(h.sex) &&
    CIVIL.includes(h.civil_status) &&
    (!h.contact_number || /^09[0-9]{9}$/.test(h.contact_number))
  );
}
function HeadFields({ values, onChange }) {
  return (
    <div className="md:col-span-2 rounded-xl border border-teal-200 p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
      <div className="md:col-span-2">
        <h4 className="font-semibold">Household Head Information</h4>
        <p className="text-xs text-gray-500">
          Automatically registered as the first household resident.
        </p>
      </div>
      {HEAD_FIELDS.map((k) => (
        <label key={k} className="text-sm">
          {k.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())}
          {!["middle_name", "contact_number"].includes(k) && " *"}
          {k === "sex" || k === "civil_status" ? (
            <select
              name={`head_${k}`}
              value={values[`head_${k}`] || ""}
              onChange={onChange}
              required
              className="w-full rounded-lg border p-2"
            >
              <option value="">Select</option>
              {(k === "sex" ? ["Male", "Female"] : CIVIL).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          ) : (
            <input
              name={`head_${k}`}
              value={values[`head_${k}`] || ""}
              onChange={onChange}
              type={k === "birth_date" ? "date" : "text"}
              required={!["middle_name", "contact_number"].includes(k)}
              maxLength={k === "contact_number" ? 11 : undefined}
              pattern={k === "contact_number" ? "09[0-9]{9}" : undefined}
              className="w-full rounded-lg border p-2"
            />
          )}
        </label>
      ))}
    </div>
  );
}

const emptyForm = () => ({
  registration_mode: "existing",
  household_code: "",
  household_head: "",
  woman_is_head: false,
  relationship_to_head: "",
  head_first_name: "",
  head_middle_name: "",
  head_last_name: "",
  head_birth_date: "",
  head_sex: "",
  head_civil_status: "",
  head_contact_number: "",

  local_area_id: "",
  address: "",
  household_contact: "",
  first_name: "",
  middle_name: "",
  last_name: "",
  birth_date: "",
  contact_number: "",
  resident_id: "",
  family_record_no: "",
  mc_book_number: "",
  date_of_registration: today(),

  gravida: "",
  para: "",
  term: "",
  preterm: "",
  abortion: "",
  living: "",

  lmp: "",
  edc: "",

  registration_weight_kg: "",
  registration_systolic_bp: "",
  registration_diastolic_bp: "",
  registration_temperature_c: "",
  civil_status: "",
  husband_name: "",
  philhealth_no: "",
  blood_type: "",
  facility_name: "",
});

const numberFields = [
  "gravida",
  "para",
  "term",
  "preterm",
  "abortion",
  "living",
];

const ongoingStatuses = ["active", "for_review", "high_risk", "referred"];
const completedStatuses = ["delivered", "miscarriage", "stillbirth"];
const recordTab = (r) =>
  r.is_archived
    ? "archived"
    : completedStatuses.includes(r.status)
      ? "completed"
      : "ongoing";
const canArchive = (r) => completedStatuses.includes(r.status) && !r._pending;

const getFullName = (person) => {
  if (!person) return "Unknown";

  return [person.first_name, person.middle_name, person.last_name]
    .filter(Boolean)
    .join(" ");
};

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const calculateAge = (birthDate) => {
  if (!birthDate) return "—";

  const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return "—";

  const current = new Date();

  let age = current.getFullYear() - birth.getFullYear();

  const monthDifference = current.getMonth() - birth.getMonth();

  if (
    monthDifference < 0 ||
    (monthDifference === 0 && current.getDate() < birth.getDate())
  ) {
    age--;
  }

  return age;
};

const calculateEdcFromLmp = (lmp) => {
  if (!lmp) return "";

  const [year, month, day] = lmp.split("-").map(Number);

  if (!year || !month || !day) return "";

  const targetMonthIndex = year * 12 + (month - 1) + 9;
  const targetYear = Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;

  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();

  const targetDay = Math.min(day, lastDay);

  return [
    targetYear,
    String(targetMonth + 1).padStart(2, "0"),
    String(targetDay).padStart(2, "0"),
  ].join("-");
};

const inputClass =
  "w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

const labelClass = "mb-1.5 block text-sm font-medium text-gray-700";

const isContactField = (name) =>
  name === "household_contact" || name === "contact_number";
const cleanContact = (value) =>
  String(value ?? "")
    .replace(/[^0-9]/g, "")
    .slice(0, 11);
const validContact = (value) => /^09[0-9]{9}$/.test(String(value ?? ""));
const contactMessage =
  'Contact number must begin with "09" and contain exactly 11 digits.';

function FormField({
  label,
  name,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder = "",
  disabled = false,
  min,
  step,
}) {
  const contact = isContactField(name);
  const phone = String(value ?? "");
  const invalid = contact && phone !== "" && !validContact(phone);
  return (
    <div>
      <label className={labelClass}>{label}</label>

      <input
        type={contact ? "tel" : type}
        inputMode={contact ? "numeric" : undefined}
        maxLength={contact ? 11 : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={contact ? `${name}-hint` : undefined}
        name={name}
        value={value ?? ""}
        onChange={onChange}
        required={required}
        disabled={disabled}
        placeholder={contact ? "09XXXXXXXXX" : placeholder}
        min={min}
        step={step}
        className={`${inputClass} disabled:bg-gray-100 ${invalid ? "border-red-500" : ""}`}
      />
      {contact && (
        <div
          id={`${name}-hint`}
          className="mt-1 flex items-start justify-between gap-2 text-xs"
        >
          <span className={invalid ? "text-red-600" : "text-gray-500"}>
            {contactMessage}
          </span>
          <span
            className={validContact(phone) ? "text-green-600" : "text-gray-500"}
          >
            {phone.length}/11
          </span>
        </div>
      )}
    </div>
  );
}

function DetailItem({ label, value }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-sm font-medium text-gray-800">
        {value === null || value === undefined || value === "" ? "—" : value}
      </p>
    </div>
  );
}

function FormSection({ title, description, children }) {
  return (
    <section className="overflow-hidden rounded-xl border border-gray-200">
      <div className="border-b bg-gray-50 px-5 py-4">
        <h4 className="font-semibold text-gray-800">{title}</h4>

        {description && (
          <p className="mt-1 text-xs text-gray-500">{description}</p>
        )}
      </div>

      <div className="p-5">{children}</div>
    </section>
  );
}

// =========================================================
// BHW PREGNANCY REGISTRATION AUDIT TRAIL (OFFLINE-AWARE)
// =========================================================
// Only IDs and action metadata are logged. Never include patient names,
// clinical values, dates of pregnancy, PhilHealth numbers, or form payloads.
// Events ending in "_queued" mean LOCAL queue acceptance, not server success.
// This client-side queue is best-effort; use trusted server-side logging for
// authoritative audit trails of completed database operations.
const AUDIT_STORAGE_PREFIX = "mchms_bhw_pregnancy_audit_v1_";
const auditKeyFor = (actorId) => `${AUDIT_STORAGE_PREFIX}${actorId}`;

function readPregnancyAuditQueue(actorId) {
  try {
    const value = JSON.parse(
      localStorage.getItem(auditKeyFor(actorId)) || "[]",
    );
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.warn("Unable to read pregnancy audit queue:", error);
    return [];
  }
}

function queuePregnancyAudit(
  actorId,
  action,
  status = "success",
  entityId = null,
  details = {},
) {
  if (!actorId) return;
  try {
    const queued = readPregnancyAuditQueue(actorId);
    queued.push({
      actor_id: actorId,
      action,
      entity_type: "pregnant_women",
      entity_id: entityId == null ? null : String(entityId),
      status,
      details: {
        module: "BHW Pregnancy Registration",
        actor_role: "bhw",
        event_recorded_at: new Date().toISOString(),
        ...details,
      },
    });
    // Do not silently evict pending audit events.
    localStorage.setItem(auditKeyFor(actorId), JSON.stringify(queued));
  } catch (error) {
    console.warn("Unable to queue pregnancy audit event:", error);
  }
}

const auditFlushLocks = new Set();
async function flushPregnancyAuditQueue(actorId) {
  if (!actorId || !navigator.onLine || auditFlushLocks.has(String(actorId)))
    return;
  auditFlushLocks.add(String(actorId));
  try {
    let queued = readPregnancyAuditQueue(actorId);
    while (queued.length && navigator.onLine) {
      const event = queued[0];
      const { error } = await supabase.from("it_audit_logs").insert(event);
      if (error) throw error;
      // Remove only the event just uploaded, preserving newer queued events.
      const latest = readPregnancyAuditQueue(actorId);
      latest.shift();
      localStorage.setItem(auditKeyFor(actorId), JSON.stringify(latest));
      queued = latest;
    }
  } catch (error) {
    console.warn("Pregnancy audit events will retry on next sync:", error);
  } finally {
    auditFlushLocks.delete(String(actorId));
  }
}

// Inspect the existing offline pregnancy queue without changing its contents.
// IndexedDB database names are discovered rather than creating a new database.
async function readPendingPregnancyChanges(userId) {
  if (!indexedDB?.databases) {
    throw new Error(
      "This browser cannot list offline databases. Please use an updated Chrome or Edge browser.",
    );
  }
  const databases = await indexedDB.databases();
  const candidates = databases.filter(
    (item) =>
      /pregnan/i.test(item.name || "") && /bhw|mchms/i.test(item.name || ""),
  );
  if (!candidates.length) return [];

  const results = [];
  for (const candidate of candidates) {
    const entries = await new Promise((resolve, reject) => {
      const request = indexedDB.open(candidate.name);
      request.onupgradeneeded = () => {
        request.transaction.abort();
        reject(new Error("Offline database changed while opening."));
      };
      request.onerror = () =>
        reject(request.error || new Error("Unable to open offline data."));
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("queue")) {
          db.close();
          resolve([]);
          return;
        }
        const transaction = db.transaction("queue", "readonly");
        const query = transaction.objectStore("queue").getAll();
        query.onsuccess = () => resolve(query.result || []);
        query.onerror = () =>
          reject(query.error || new Error("Unable to read offline queue."));
        transaction.oncomplete = () => db.close();
        transaction.onabort = () => db.close();
      };
    });
    for (const entry of entries) {
      const owner =
        entry.userId ??
        entry.user_id ??
        entry.bhwId ??
        entry.bhw_id ??
        entry.actorId;
      if (owner == null || String(owner) !== String(userId)) continue;
      results.push({ ...entry, _database: candidate.name });
    }
  }
  return results.sort((a, b) =>
    String(a.createdAt ?? a.created_at ?? "").localeCompare(
      String(b.createdAt ?? b.created_at ?? ""),
    ),
  );
}

function pendingPregnancyLabel(entry) {
  const type = String(
    entry.type ?? entry.action ?? entry.operation ?? entry.kind ?? "",
  ).toLowerCase();
  if (/delete|remove/.test(type)) return "Legacy deletion — archive on sync";
  if (entry.data?.is_archived === true) return "Archive pregnancy registration";
  if (entry.data?.is_archived === false)
    return "Restore pregnancy registration";
  if (/create|insert|add/.test(type)) return "Add pregnancy registration";
  if (/update|edit/.test(type)) return "Update pregnancy registration";
  return "Pregnancy registration change";
}

// =========================================================
// MAIN COMPONENT
// =========================================================

export default function BhwPregnantWomen() {
  const [user] = useState(() => {
    try {
      const stored = localStorage.getItem("user");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [pregnantWomen, setPregnantWomen] = useState([]);
  const [eligibleResidents, setEligibleResidents] = useState([]);
  const [localAreas, setLocalAreas] = useState([]);

  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [showPendingChanges, setShowPendingChanges] = useState(false);
  const [pendingChanges, setPendingChanges] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [offlineError, setOfflineError] = useState("");
  const [search, setSearch] = useState("");
  const [archiveTab, setArchiveTab] = useState("ongoing");
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveReason, setArchiveReason] = useState("");
  const archiveLock = useRef(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [authorizedIds, setAuthorizedIds] = useState(null);
  const refreshAuthorizations = useCallback(async () => {
    setAuthorizedIds(null);
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token || !navigator.onLine) return;
    const { data, error } = await supabase.rpc(
      "bhw_list_archived_pregnancies",
      { p_token: token },
    );
    if (error) throw error;
    setAuthorizedIds(
      new Set(
        (data || [])
          .filter((r) => r.deletion_authorized)
          .map((r) => String(r.id)),
      ),
    );
  }, []);
  useEffect(() => {
    if (archiveTab === "archived" && online) {
      refreshAuthorizations().catch((e) => setOfflineError(e.message));
    } else setAuthorizedIds(null);
  }, [archiveTab, online, refreshAuthorizations]);

  const [showModal, setShowModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const [showViewModal, setShowViewModal] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);

  const recordAudit = useCallback(
    (action, status = "success", entityId = null, details = {}) => {
      if (!user?.id) return;
      queuePregnancyAudit(user.id, action, status, entityId, details);
      if (navigator.onLine) void flushPregnancyAuditQueue(user.id);
    },
    [user?.id],
  );

  // =========================================================
  // AUTO-SAVE STATES
  // =========================================================

  const [draftKey, setDraftKey] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [draftLoading, setDraftLoading] = useState(false);

  const draftRef = useRef(null);
  const draftTimer = useRef(null);
  const draftRequest = useRef(0);
  const savingRef = useRef(false);

  // =========================================================
  // CACHE
  // =========================================================

  const applyCache = useCallback(
    async (cache) => {
      setLocalAreas(cache?.areas || []);
      setEligibleResidents(cache?.residents || []);
      setPregnantWomen(cache?.records || []);
      setPending(
        (cache?.pending || 0) +
          (user?.id ? (await combinedRows(user.id)).length : 0),
      );
    },
    [user?.id],
  );

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    try {
      await applyCache(await getPregnancyCache(user.id));

      if (navigator.onLine) {
        try {
          const updated = await refreshPregnancyCache(user.id);
          await applyCache(updated);
          setOfflineError("");
        } catch (error) {
          setOfflineError(`Using locally cached data: ${error.message}`);
        }
      }
    } catch (error) {
      console.error("Error loading pregnancy cache:", error);
      setOfflineError(error.message || "Unable to load records.");
    } finally {
      setLoading(false);
    }
  }, [user?.id, applyCache]);

  const syncNow = useCallback(async () => {
    if (!user?.id || !navigator.onLine || syncing) return;

    setSyncing(true);
    setOfflineError("");

    try {
      await syncPregnancyQueue(user.id);
      await syncCombined(user.id);
      await flushPregnancyAuditQueue(user.id);

      const updated = await refreshPregnancyCache(user.id);
      await applyCache(updated);
    } catch (error) {
      recordAudit("bhw_pregnancy_sync_failed", "failed", null, {
        error_code: error?.code || "sync_error",
      });
      console.error("Pregnancy synchronization failed:", error);

      setOfflineError(`Synchronization stopped: ${error.message}`);

      try {
        await applyCache(await getPregnancyCache(user.id));
      } catch (cacheError) {
        console.error(cacheError);
      }
    } finally {
      setSyncing(false);
    }
  }, [user?.id, syncing, applyCache, recordAudit]);

  useEffect(() => {
    if (!user?.id) return;

    loadData();
    if (navigator.onLine) void flushPregnancyAuditQueue(user.id);

    const handleOnline = () => {
      void flushPregnancyAuditQueue(user.id);
      setOnline(true);
    };

    const handleOffline = () => {
      setOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [user?.id, loadData]);

  const loadPendingChanges = useCallback(async () => {
    if (!user?.id) return;
    setPendingLoading(true);
    setPendingError("");
    try {
      setPendingChanges(await readPendingPregnancyChanges(user.id));
    } catch (error) {
      setPendingError(error.message || "Unable to inspect pending changes.");
    } finally {
      setPendingLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (showPendingChanges) void loadPendingChanges();
  }, [showPendingChanges, pending, loadPendingChanges]);

  // =========================================================
  // AVAILABLE WOMEN
  // =========================================================

  const availableWomen = useMemo(() => {
    if (editingRecord) {
      return eligibleResidents.filter(
        (resident) => String(resident.id) === String(editingRecord.resident_id),
      );
    }

    const registeredIds = new Set(
      pregnantWomen
        .filter((record) => ongoingStatuses.includes(record.status || "active"))
        .map((record) => String(record.resident_id)),
    );

    return eligibleResidents.filter(
      (resident) => !registeredIds.has(String(resident.id)),
    );
  }, [eligibleResidents, pregnantWomen, editingRecord]);

  // =========================================================
  // DRAFT HELPERS
  // =========================================================

  const clearDraftTimer = () => {
    if (draftTimer.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
  };

  const restoreDraft = async (recordId, initialData) => {
    if (!user?.id) return;

    const requestId = ++draftRequest.current;

    clearDraftTimer();

    setDraftReady(false);
    setDraftLoading(true);
    setDraftStatus("Checking saved draft...");

    const key = bhwPregnancyDraftKey(user, recordId);

    try {
      const savedDraft = await readBhwPregnancyDraft(key);

      if (requestId !== draftRequest.current) return;

      let values = initialData;

      if (savedDraft?.data) {
        const savedTime = savedDraft.savedAt
          ? new Date(savedDraft.savedAt).toLocaleString()
          : "previously";

        const shouldRestore = window.confirm(
          `An unfinished pregnancy registration draft was found.\n\nLast saved: ${savedTime}\n\nWould you like to restore it?`,
        );

        if (shouldRestore) {
          values = {
            ...initialData,
            ...savedDraft.data,
          };

          setDraftStatus("Previous draft restored");
          setDraftSavedAt(savedDraft.savedAt);
        } else {
          await deleteBhwPregnancyDraft(key);
          setDraftStatus("New draft ready");
          setDraftSavedAt(null);
        }
      } else {
        setDraftStatus("Auto-save enabled");
        setDraftSavedAt(null);
      }

      if (requestId !== draftRequest.current) return;

      draftRef.current = { key, data: values };

      setDraftKey(key);
      setForm(values);
      setDraftReady(true);
    } catch (error) {
      console.error("Draft restore error:", error);

      if (requestId !== draftRequest.current) return;

      draftRef.current = {
        key,
        data: initialData,
      };

      setDraftKey(key);
      setForm(initialData);
      setDraftReady(true);
      setDraftStatus("Draft storage unavailable");
    } finally {
      if (requestId === draftRequest.current) {
        setDraftLoading(false);
      }
    }
  };

  // =========================================================
  // AUTOMATIC SAVE WHEN FORM CHANGES
  // =========================================================

  useEffect(() => {
    if (
      !showModal ||
      !draftReady ||
      !draftKey ||
      !user?.id ||
      savingRef.current
    ) {
      return;
    }

    clearDraftTimer();

    draftRef.current = {
      key: draftKey,
      data: form,
    };

    setDraftStatus("Saving draft...");

    draftTimer.current = setTimeout(async () => {
      const snapshot = draftRef.current;

      if (!snapshot || snapshot.key !== draftKey) return;

      try {
        await saveBhwPregnancyDraft(user, snapshot.key, snapshot.data);

        if (draftRef.current?.key === snapshot.key) {
          const savedAt = new Date().toISOString();

          setDraftSavedAt(savedAt);
          setDraftStatus("Draft saved on this device");
        }
      } catch (error) {
        console.error("Auto-save failed:", error);
        setDraftStatus("Unable to save draft");
      }
    }, 500);

    return clearDraftTimer;
  }, [form, showModal, draftReady, draftKey, user]);

  // =========================================================
  // SAVE IMMEDIATELY WHEN FORM CLOSES
  // =========================================================

  const closeForm = async () => {
    if (saving || draftLoading) return;

    clearDraftTimer();

    if (draftKey && user?.id && draftReady) {
      try {
        await saveBhwPregnancyDraft(user, draftKey, form);
      } catch (error) {
        console.error("Unable to preserve unfinished form:", error);

        alert(
          "Your unfinished form could not be saved. Please try again before closing.",
        );

        return;
      }
    }

    ++draftRequest.current;

    draftRef.current = null;

    setDraftKey(null);
    setDraftReady(false);
    setDraftStatus("");
    setDraftSavedAt(null);

    setShowModal(false);
    setEditingRecord(null);
  };

  // =========================================================
  // DISCARD UNFINISHED DRAFT
  // =========================================================

  const discardDraft = async () => {
    if (!draftKey || !user?.id) return;

    if (
      !window.confirm(
        "Discard this unfinished registration draft? All unsaved changes will be lost.",
      )
    ) {
      return;
    }

    clearDraftTimer();

    try {
      await deleteBhwPregnancyDraft(draftKey);

      ++draftRequest.current;

      draftRef.current = null;

      setDraftKey(null);
      setDraftReady(false);
      setDraftStatus("");
      setDraftSavedAt(null);

      setShowModal(false);
      setEditingRecord(null);
    } catch (error) {
      console.error("Unable to discard draft:", error);
      alert(error.message || "Unable to discard draft.");
    }
  };

  // =========================================================
  // OPEN ADD MODAL
  // =========================================================

  const openAddModal = async () => {
    setEditingRecord(null);
    setShowModal(true);

    await restoreDraft("new", emptyForm());
  };

  // =========================================================
  // OPEN EDIT MODAL
  // =========================================================

  const openEditModal = async (record) => {
    setEditingRecord(record);
    setShowModal(true);

    const initialData = {
      resident_id: String(record.resident_id ?? ""),
      family_record_no: record.family_record_no || "",
      mc_book_number: record.mc_book_number || "",
      date_of_registration: record.date_of_registration || "",

      gravida: record.gravida != null ? String(record.gravida) : "",

      para: record.para != null ? String(record.para) : "",

      term: record.term != null ? String(record.term) : "",

      preterm: record.preterm != null ? String(record.preterm) : "",

      abortion: record.abortion != null ? String(record.abortion) : "",

      living: record.living != null ? String(record.living) : "",

      lmp: record.lmp || "",
      edc: record.edc || "",

      registration_weight_kg:
        record.registration_weight_kg == null
          ? ""
          : String(record.registration_weight_kg),
      registration_systolic_bp:
        record.registration_systolic_bp == null
          ? ""
          : String(record.registration_systolic_bp),
      registration_diastolic_bp:
        record.registration_diastolic_bp == null
          ? ""
          : String(record.registration_diastolic_bp),
      registration_temperature_c:
        record.registration_temperature_c == null
          ? ""
          : String(record.registration_temperature_c),
      civil_status: record.civil_status || "",
      husband_name: record.husband_name || "",
      philhealth_no: record.philhealth_no || "",
      blood_type: record.blood_type || "",
      facility_name: record.facility_name || "",
    };

    await restoreDraft(record.id, initialData);
  };

  // =========================================================
  // HANDLE FORM CHANGES
  // =========================================================

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => {
      const updated = {
        ...previous,
        [name]: isContactField(name) ? cleanContact(value) : value,
      };

      if (name === "lmp") {
        updated.edc = calculateEdcFromLmp(value);
      }

      draftRef.current = draftKey ? { key: draftKey, data: updated } : null;

      return updated;
    });
  };

  // =========================================================
  // SAVE REGISTRATION TO OFFLINE QUEUE
  // =========================================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!user?.id || saving || savingRef.current) return;
    const combined = !editingRecord && form.registration_mode === "new";
    if (combined) {
      const errors = [];
      for (const [field, label] of [
        ["household_contact", "Household Contact"],
        ["contact_number", "Woman's Contact Number"],
      ]) {
        const phone = String(form[field] ?? "");
        if (phone !== "" && !validContact(phone)) {
          errors.push(`${label}: ${contactMessage}`);
        }
      }
      const selectedAreaId = String(form.local_area_id ?? "").trim();
      const validArea = localAreas.some(
        (area) => String(area.id).trim() === selectedAreaId,
      );
      if (!selectedAreaId) errors.push("Please select a Purok / Sitio.");
      else if (!validArea)
        errors.push(
          "The selected Purok / Sitio is not assigned to your account.",
        );
      if (!String(form.household_code ?? "").trim())
        errors.push("Household code is required.");
      if (!form.woman_is_head && !validHead(headPayload(form)))
        errors.push("Complete valid household head details.");
      if (!CIVIL.includes(form.civil_status))
        errors.push("Select woman civil status.");
      if (
        !form.woman_is_head &&
        (!String(form.relationship_to_head || "").trim() ||
          /^(head|household head)$/i.test(form.relationship_to_head.trim()))
      )
        errors.push("Specify relationship to household head.");
      if (!String(form.first_name ?? "").trim())
        errors.push("First name is required.");
      if (!String(form.last_name ?? "").trim())
        errors.push("Last name is required.");
      if (!form.birth_date) errors.push("Date of birth is required.");
      else if (form.birth_date > today())
        errors.push("Date of birth cannot be in the future.");
      if (errors.length) {
        alert(
          "Please correct the following information:\n\n" +
            errors.map((error, index) => `${index + 1}. ${error}`).join("\n"),
        );
        return;
      }
    }

    if (!combined && !form.resident_id) {
      alert("Please select a woman.");
      return;
    }

    if (!form.date_of_registration) {
      alert("Please enter the registration date.");
      return;
    }

    if (
      !combined &&
      !editingRecord &&
      pregnantWomen.some(
        (record) =>
          String(record.resident_id) === String(form.resident_id) &&
          ongoingStatuses.includes(record.status || "active"),
      )
    ) {
      alert(
        "This woman already has an ongoing pregnancy. Complete that episode before registering another.",
      );
      return;
    }

    const vitalValues = {};
    for (const [key, label, integer] of [
      ["registration_weight_kg", "Weight (kg)", false],
      ["registration_systolic_bp", "Systolic BP (mmHg)", true],
      ["registration_diastolic_bp", "Diastolic BP (mmHg)", true],
      ["registration_temperature_c", "Temperature (°C)", false],
    ]) {
      const raw = String(form[key] ?? "").trim();
      const value = raw === "" ? null : Number(raw);
      if (
        value !== null &&
        (!Number.isFinite(value) ||
          value <= 0 ||
          (integer && !Number.isInteger(value)))
      ) {
        alert(`Please enter a valid ${label}.`);
        return;
      }
      vitalValues[key] = value;
    }
    if (
      (vitalValues.registration_systolic_bp === null) !==
      (vitalValues.registration_diastolic_bp === null)
    ) {
      alert("Please enter both blood pressure readings or leave both blank.");
      return;
    }
    const payload = {
      ...vitalValues,
      resident_id: combined ? null : Number(form.resident_id),
      family_record_no: form.family_record_no.trim() || null,
      mc_book_number: form.mc_book_number.trim() || null,
      date_of_registration: form.date_of_registration,

      gravida: form.gravida !== "" ? Number(form.gravida) : null,

      para: form.para !== "" ? Number(form.para) : null,

      term: form.term !== "" ? Number(form.term) : null,

      preterm: form.preterm !== "" ? Number(form.preterm) : null,

      abortion: form.abortion !== "" ? Number(form.abortion) : null,

      living: form.living !== "" ? Number(form.living) : null,

      lmp: form.lmp || null,
      edc: form.edc || null,

      civil_status: form.civil_status || null,
      husband_name: form.husband_name.trim() || null,
      philhealth_no: form.philhealth_no.trim() || null,
      blood_type: form.blood_type || null,
      facility_name: form.facility_name.trim() || null,

      ...(!editingRecord
        ? {
            status: "active",
            created_by: user.id,
          }
        : {}),

      updated_at: new Date().toISOString(),
    };

    try {
      setSaving(true);
      savingRef.current = true;
      clearDraftTimer();

      // Queueing is the submission point.
      // The queue itself persists the submitted record locally.
      if (combined) {
        const args = {
          p_household: {
            household_code: form.household_code.trim(),
            household_head: headName(
              form.woman_is_head ? form : headPayload(form),
            ),
            local_area_id: Number(form.local_area_id),
            address: form.address.trim() || null,
            contact_number: form.household_contact.trim() || null,
          },
          p_head: headPayload(form),
          p_woman_is_head: Boolean(form.woman_is_head),
          p_woman: {
            sex: "Female",
            civil_status: form.civil_status,
            relationship_to_head: form.woman_is_head
              ? "Household Head"
              : form.relationship_to_head.trim(),
            first_name: form.first_name.trim(),
            middle_name: form.middle_name.trim() || null,
            last_name: form.last_name.trim(),
            birth_date: form.birth_date,
            contact_number: form.contact_number.trim() || null,
          },
          p_pregnancy: payload,
        };
        await combinedDB.transaction("rw", combinedDB.queue, async () => {
          const rows = await combinedRows(user.id);
          if (
            rows.some(
              (row) =>
                row.args.p_household.household_code ===
                args.p_household.household_code,
            )
          ) {
            throw new Error(
              "This household code is already pending synchronization.",
            );
          }
          await combinedDB.queue.add({
            uuid: crypto.randomUUID(),
            userId: String(user.id),
            createdAt: Date.now(),
            type: "combined-create",
            state: "queued",
            args,
          });
        });
        recordAudit("bhw_household_pregnancy_create_queued", "success");
      } else {
        await queuePregnancySave(user.id, editingRecord, payload);
        recordAudit(
          editingRecord
            ? "bhw_pregnancy_registration_update_queued"
            : "bhw_pregnancy_registration_create_queued",
          "success",
          editingRecord?.id ?? null,
          {
            operation: editingRecord ? "update" : "create",
            resident_id: payload.resident_id,
          },
        );
      }
      // Delete the unfinished draft only after submission succeeds.
      if (draftKey) {
        try {
          await deleteBhwPregnancyDraft(draftKey);
        } catch (error) {
          console.error(
            "Registration queued, but draft cleanup failed:",
            error,
          );
        }
      }

      ++draftRequest.current;

      draftRef.current = null;

      setDraftKey(null);
      setDraftReady(false);
      setDraftStatus("");
      setDraftSavedAt(null);

      setShowModal(false);
      setEditingRecord(null);

      await applyCache(await getPregnancyCache(user.id));

      alert(
        "Pregnancy registration saved locally. Pending changes will synchronize when online.",
      );

      if (navigator.onLine) {
        await syncNow();
      }
    } catch (error) {
      recordAudit(
        editingRecord
          ? "bhw_pregnancy_registration_update_queue_failed"
          : "bhw_pregnancy_registration_create_queue_failed",
        "failed",
        editingRecord?.id ?? null,
        {
          operation: editingRecord ? "update" : "create",
          error_code: error?.code || "queue_error",
        },
      );
      console.error("Error saving pregnancy:", error);

      alert(error.message || "Failed to save pregnancy registration.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // =========================================================
  // DELETE RECORD
  // =========================================================

  const authorizeIT = async (record) => {
    if (
      user?.role !== "bhw" ||
      !record.is_archived ||
      record._pending ||
      archiveLock.current ||
      syncing ||
      !navigator.onLine
    )
      return;
    archiveLock.current = true;
    setArchiveBusy(true);
    try {
      if (pending || (await readPendingPregnancyChanges(user.id)).length)
        throw new Error("Synchronize pending pregnancy changes first.");
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("Please sign in again.");
      const reason = window.prompt(
        "Reason for authorizing IT deletion (at least 10 characters):",
      );
      if (reason === null) return;
      if (reason.trim().length < 10)
        throw new Error("Enter a reason of at least 10 characters.");
      if (
        !window.confirm(
          "Authorize IT to review permanent deletion of this pregnancy episode and its related monitoring records? The mother and household are not included.",
        )
      )
        return;
      const { error } = await supabase.rpc("authorize_archived_deletion", {
        p_token: token,
        p_kind: "pregnancy",
        p_id: record.id,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      alert("IT deletion authorized. The pregnancy remains archived.");
      await refreshAuthorizations();
    } catch (error) {
      alert(error.message || "Unable to authorize deletion.");
    } finally {
      archiveLock.current = false;
      setArchiveBusy(false);
    }
  };

  const handleArchive = async (record, restore = false) => {
    if (!user?.id || user.role !== "bhw" || archiveLock.current || syncing)
      return;
    if (!navigator.onLine)
      return alert("Connect to the internet before archiving or restoring.");
    if (!restore && !canArchive(record))
      return alert("Only completed, synchronized pregnancies can be archived.");
    if (record._pending) return alert("Synchronize this record first.");
    if (restore && !window.confirm("Restore this pregnancy record?")) return;
    if (!restore && !archiveReason.trim()) return;
    archiveLock.current = true;
    setArchiveBusy(true);
    try {
      if (restore) await queuePregnancyRestore(user.id, record);
      else await queuePregnancyArchive(user.id, record, archiveReason);
      recordAudit(
        restore ? "bhw_pregnancy_restore" : "bhw_pregnancy_archive",
        "success",
        record.id,
      );
      setArchiveTarget(null);
      setArchiveReason("");
      await applyCache(await refreshPregnancyCache(user.id));
      if (archiveTab === "archived") await refreshAuthorizations();
    } catch (error) {
      alert(error.message || "Unable to process archive change.");
    } finally {
      archiveLock.current = false;
      setArchiveBusy(false);
    }
  };

  // =========================================================
  // FILTER
  // =========================================================

  const filteredRecords = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const scoped = pregnantWomen.filter(
      (record) => recordTab(record) === archiveTab,
    );
    if (!keyword) return scoped;

    return scoped.filter((record) => {
      const resident = record.resident;

      return [
        getFullName(resident),
        record.family_record_no,
        record.mc_book_number,
        resident?.households?.household_code,
        resident?.households?.local_areas?.name,
      ].some((value) =>
        String(value || "")
          .toLowerCase()
          .includes(keyword),
      );
    });
  }, [pregnantWomen, search, archiveTab]);

  if (!user) {
    return (
      <DashboardLayout>
        <div className="rounded-xl border bg-white p-6">
          Please log in to access pregnancy registration.
        </div>
      </DashboardLayout>
    );
  }

  // =========================================================
  // RENDER
  // =========================================================

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* HEADER */}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-bold text-gray-800 sm:text-3xl">
              Pregnancy Registration and Records
            </h2>

            <p className="mt-1 text-gray-500">
              Register and manage pregnant women in your assigned areas.
            </p>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-700"
          >
            <Plus size={18} />
            Register Pregnancy
          </button>
        </div>

        {/* OFFLINE STATUS */}

        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-4 text-sm">
          <span
            className={`inline-flex items-center gap-2 font-semibold ${
              online ? "text-green-700" : "text-amber-700"
            }`}
          >
            {online ? <Wifi size={18} /> : <WifiOff size={18} />}
            {online ? "Online" : "Offline"}
          </span>

          <span className="text-gray-600">
            Pending changes: <strong>{pending}</strong>
          </span>

          <button
            type="button"
            onClick={() => setShowPendingChanges(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 font-medium text-gray-700 hover:bg-gray-50"
          >
            <FileText size={16} />
            View Pending Changes
          </button>

          <button
            type="button"
            onClick={syncNow}
            disabled={!online || syncing}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3 py-2 font-medium text-white disabled:opacity-50"
          >
            <RefreshCw size={16} className={syncing ? "animate-spin" : ""} />

            {syncing ? "Syncing..." : "Sync Now"}
          </button>

          {offlineError && (
            <p className="w-full text-amber-700">{offlineError}</p>
          )}
        </div>

        {showPendingChanges && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-3">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pregnancy-pending-title"
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b p-5">
                <div>
                  <h3
                    id="pregnancy-pending-title"
                    className="text-lg font-semibold text-gray-800"
                  >
                    Pending pregnancy changes
                  </h3>
                  <p className="mt-1 text-sm text-gray-500">
                    Locally queued changes awaiting synchronization. Unfinished
                    form drafts are separate.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPendingChanges(false)}
                  aria-label="Close pending changes"
                  className="rounded-lg p-2 hover:bg-gray-100"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
                {pendingLoading ? (
                  <p className="text-sm text-gray-500">
                    Reading offline changes...
                  </p>
                ) : pendingError ? (
                  <p
                    role="alert"
                    className="rounded-lg bg-red-50 p-4 text-sm text-red-700"
                  >
                    {pendingError}
                  </p>
                ) : pendingChanges.length === 0 ? (
                  <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
                    No readable pending pregnancy changes found for this account
                    on this device.
                    {pending > 0 &&
                      " The offline helper may use a different database or queue format; check bhwPregnancyOffline.js."}
                  </p>
                ) : (
                  pendingChanges.map((entry, index) => (
                    <div
                      key={`${entry._database}-${entry.id ?? entry.uuid ?? index}`}
                      className="rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-gray-800">
                          {pendingPregnancyLabel(entry)}
                        </p>
                        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                          {entry.state === "review" || entry.state === "sending"
                            ? "Needs verification"
                            : "Awaiting sync"}
                        </span>
                      </div>
                      {entry._database === combinedDB.name &&
                        entry.state !== "queued" && (
                          <div className="mt-2 space-y-2 text-sm">
                            <p>
                              Verify household code{" "}
                              {entry.args?.p_household?.household_code} on the
                              server before choosing an action. Do not retry
                              while another device is syncing.
                            </p>
                            <button
                              type="button"
                              className="mr-3 underline"
                              disabled={!online || syncing}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    "Have you verified that the household and pregnancy were NOT created on the server and no sync is running?",
                                  )
                                )
                                  return;
                                await combinedDB.queue.update(entry.uuid, {
                                  state: "queued",
                                });
                                await loadPendingChanges();
                              }}
                            >
                              Mark ready to retry
                            </button>
                            <button
                              type="button"
                              className="underline"
                              disabled={!online || syncing}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    "Have you verified that ALL three records already exist correctly on the server? This removes the local pending copy.",
                                  )
                                )
                                  return;
                                await combinedDB.queue.delete(entry.uuid);
                                await applyCache(
                                  await getPregnancyCache(user.id),
                                );
                                await loadPendingChanges();
                              }}
                            >
                              Mark verified on server
                            </button>
                          </div>
                        )}
                      <p className="mt-1 text-xs text-gray-500">
                        Queued:{" "}
                        {entry.createdAt || entry.created_at
                          ? new Date(
                              entry.createdAt ?? entry.created_at,
                            ).toLocaleString("en-PH")
                          : "Time unavailable"}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="flex justify-end gap-2 border-t p-4">
                <button
                  type="button"
                  onClick={() => void loadPendingChanges()}
                  className="rounded-lg border px-4 py-2 text-sm hover:bg-gray-50"
                >
                  Refresh list
                </button>
                <button
                  type="button"
                  onClick={() => setShowPendingChanges(false)}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ASSIGNED AREAS */}

        <div className="rounded-xl border bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50">
              <MapPin size={20} className="text-teal-600" />
            </div>

            <div>
              <p className="text-sm text-gray-500">Assigned Purok / Sitio</p>

              <div className="mt-2 flex flex-wrap gap-2">
                {localAreas.length > 0 ? (
                  localAreas.map((area) => (
                    <span
                      key={area.id}
                      className="rounded-md bg-gray-100 px-2.5 py-1 text-sm font-medium text-gray-700"
                    >
                      {area.name}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-gray-400">
                    No assigned areas
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {["ongoing", "completed", "archived"].map((value) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setArchiveTab(value)}
              className={`rounded-lg border px-4 py-2 ${archiveTab === value ? "bg-teal-600 text-white" : "bg-white"}`}
            >
              {
                {
                  ongoing: "Ongoing / Other",
                  completed: "Completed",
                  archived: "Archived",
                }[value]
              }{" "}
              ({pregnantWomen.filter((r) => recordTab(r) === value).length})
            </button>
          ))}
        </div>
        {archiveTarget && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Archive pregnancy"
              className="w-full max-w-md space-y-4 rounded-xl bg-white p-6"
            >
              <h3 className="text-lg font-semibold">
                Archive pregnancy record
              </h3>
              <p>All related medical records will be preserved.</p>
              <label className="block">
                Reason for archiving
                <textarea
                  className={inputClass}
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  rows={3}
                  disabled={archiveBusy}
                />
              </label>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  disabled={archiveBusy}
                  onClick={() => setArchiveTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    archiveBusy || syncing || !online || !archiveReason.trim()
                  }
                  onClick={() => handleArchive(archiveTarget)}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-white disabled:opacity-50"
                >
                  Confirm Archive
                </button>
              </div>
            </div>
          </div>
        )}
        {/* SEARCH */}

        <div className="relative">
          <Search
            size={19}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />

          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search pregnant women..."
            className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-10 pr-4 outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {/* RECORD TABLE */}

        <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
          {loading ? (
            <div className="p-10 text-center text-gray-500">
              Loading pregnant women...
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="p-10 text-center">
              <Baby size={42} className="mx-auto text-gray-300" />

              <p className="mt-3 text-gray-500">No pregnancy records found.</p>

              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-teal-600"
              >
                <Plus size={16} />
                Register a pregnant woman
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[1000px] w-full text-sm">
                <thead className="border-b bg-gray-50 text-left">
                  <tr>
                    {[
                      "Name",
                      "Age",
                      "Household",
                      "Purok / Sitio",
                      "EDC",
                      "Record No.",
                      "Status",
                      "Actions",
                    ].map((heading) => (
                      <th
                        key={heading}
                        className="px-5 py-4 font-semibold text-gray-600"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody className="divide-y">
                  {filteredRecords.map((record) => {
                    const resident = record.resident;

                    return (
                      <tr key={record.id} className="hover:bg-gray-50">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50">
                              <UserRound size={17} className="text-pink-600" />
                            </div>

                            <div>
                              <p className="font-medium text-gray-800">
                                {getFullName(resident)}
                              </p>

                              <p className="text-xs text-gray-500">
                                {resident?.contact_number || "No contact"}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4 text-gray-600">
                          {calculateAge(resident?.birth_date)}
                        </td>

                        <td className="px-5 py-4 text-gray-600">
                          {resident?.households?.household_code || "—"}
                        </td>

                        <td className="px-5 py-4 text-gray-600">
                          {resident?.households?.local_areas?.name || "—"}
                        </td>

                        <td className="px-5 py-4 text-gray-600">
                          {formatDate(record.edc)}
                        </td>

                        <td className="px-5 py-4 text-gray-600">
                          {record.family_record_no || "—"}
                          {record.is_archived && (
                            <p className="text-xs text-gray-500">
                              {record.archive_reason || "Archived"}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4 text-gray-700">
                          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">
                            {String(record.status || "unknown").replaceAll(
                              "_",
                              " ",
                            )}
                          </span>
                          {record.is_archived && (
                            <p className="mt-1 text-xs text-slate-600">
                              {authorizedIds === null
                                ? "Authorization status unavailable"
                                : authorizedIds.has(String(record.id))
                                  ? "IT deletion authorized"
                                  : "Not authorized for deletion"}
                            </p>
                          )}
                          {!record.is_archived &&
                            completedStatuses.includes(record.status) &&
                            !canArchive(record) && (
                              <p className="mt-1 text-xs text-amber-700">
                                Awaiting synchronization
                              </p>
                            )}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRecord(record);
                                setShowViewModal(true);
                              }}
                              title="View"
                              className="rounded-lg p-2 text-teal-600 hover:bg-teal-50"
                            >
                              <Eye size={18} />
                            </button>

                            {!record.is_archived && (
                              <button
                                type="button"
                                onClick={() => openEditModal(record)}
                                title="Edit"
                                className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                              >
                                <Edit size={18} />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={
                                archiveBusy ||
                                syncing ||
                                !online ||
                                record._pending ||
                                (!record.is_archived && !canArchive(record))
                              }
                              onClick={() =>
                                record.is_archived
                                  ? handleArchive(record, true)
                                  : (setArchiveReason(""),
                                    setArchiveTarget(record))
                              }
                              className="rounded-lg p-2 text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                              title={
                                record.is_archived
                                  ? "Restore"
                                  : canArchive(record)
                                    ? "Archive"
                                    : "Requires a completed, synchronized pregnancy"
                              }
                            >
                              {record.is_archived ? (
                                <ArchiveRestore size={18} />
                              ) : (
                                <Archive size={18} />
                              )}
                            </button>
                            {record.is_archived && (
                              <button
                                type="button"
                                disabled={
                                  archiveBusy ||
                                  syncing ||
                                  !online ||
                                  record._pending ||
                                  pending > 0 ||
                                  authorizedIds === null ||
                                  authorizedIds.has(String(record.id))
                                }
                                onClick={() => authorizeIT(record)}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                <ShieldCheck size={16} /> Authorize IT for
                                Deletion
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* =====================================================
            ADD / EDIT REGISTRATION MODAL
        ===================================================== */}

        {showModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
              {/* MODAL HEADER */}

              <div className="flex items-center justify-between border-b px-6 py-5">
                <div>
                  <h3 className="text-lg font-semibold text-gray-800">
                    {editingRecord
                      ? "Edit Pregnancy Registration"
                      : "Pregnant Woman Registration"}
                  </h3>

                  <p className="mt-1 text-sm text-gray-500">
                    Enter the information from the antenatal care record.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeForm}
                  disabled={saving || draftLoading}
                  className="rounded-lg p-2 hover:bg-gray-100 disabled:opacity-50"
                >
                  <X size={20} />
                </button>
              </div>

              {/* AUTOSAVE INDICATOR */}

              <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-teal-50 px-6 py-3">
                <div className="flex items-center gap-2 text-sm text-teal-800">
                  <Clock3 size={17} />

                  <span>{draftStatus || "Auto-save enabled"}</span>

                  {draftSavedAt && (
                    <span className="text-xs text-teal-700">
                      ({new Date(draftSavedAt).toLocaleTimeString()})
                    </span>
                  )}
                </div>

                {draftKey && (
                  <button
                    type="button"
                    onClick={discardDraft}
                    disabled={saving || draftLoading}
                    className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
                  >
                    Discard draft
                  </button>
                )}
              </div>

              {draftLoading ? (
                <div className="p-10 text-center text-gray-500">
                  Loading registration draft...
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-6 p-6">
                  {/* WOMAN INFORMATION */}

                  <FormSection
                    title="Woman Information"
                    description="Select a female resident from your assigned area."
                  >
                    {!editingRecord && (
                      <div className="mb-4 grid gap-2 sm:grid-cols-2">
                        {[
                          ["existing", "Select Existing Woman"],
                          ["new", "Register New Woman and Household"],
                        ].map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                registration_mode: mode,
                                resident_id: "",
                                household_code:
                                  prev.household_code ||
                                  "HH-" + crypto.randomUUID(),
                              }))
                            }
                            className={`rounded-lg border p-3 text-sm font-medium ${(form.registration_mode || "existing") === mode ? "border-teal-500 bg-teal-50 text-teal-800" : "bg-white"}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    {!editingRecord && form.registration_mode === "new" ? (
                      <div className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className={labelClass}>
                              Assigned Purok / Sitio *
                            </label>
                            <select
                              required
                              name="local_area_id"
                              value={String(form.local_area_id ?? "")}
                              onChange={handleChange}
                              className={inputClass}
                            >
                              <option value="">Select area</option>
                              {localAreas.map((a) => (
                                <option key={a.id} value={String(a.id)}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <label className="md:col-span-2 flex gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(form.woman_is_head)}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  woman_is_head: e.target.checked,
                                }))
                              }
                            />{" "}
                            Woman is the household head
                          </label>
                          {!form.woman_is_head && (
                            <>
                              <HeadFields
                                values={form}
                                onChange={handleChange}
                              />
                              <FormField
                                name="relationship_to_head"
                                label="Woman relationship to head"
                                value={form.relationship_to_head}
                                onChange={handleChange}
                                required
                              />
                            </>
                          )}
                          {[
                            ["household_code", "Household Code", true],

                            ["address", "Address", false],
                            ["household_contact", "Household Contact", false],
                            ["first_name", "First Name", true],
                            ["middle_name", "Middle Name", false],
                            ["last_name", "Last Name", true],
                            ["birth_date", "Date of Birth", true],
                            ["contact_number", "Woman's Contact Number", false],
                          ].map(([name, label, required]) => (
                            <FormField
                              key={name}
                              name={name}
                              label={label}
                              required={required}
                              type={name === "birth_date" ? "date" : "text"}
                              value={form[name]}
                              onChange={handleChange}
                            />
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <label className={labelClass}>Woman *</label>

                        <select
                          name="resident_id"
                          value={form.resident_id}
                          onChange={handleChange}
                          disabled={!!editingRecord}
                          required
                          className={`${inputClass} disabled:bg-gray-100`}
                        >
                          <option value="">Select woman</option>

                          {availableWomen.map((resident) => (
                            <option key={resident.id} value={resident.id}>
                              {getFullName(resident)}
                              {" — "}
                              {resident.birth_date || "No birth date"}
                              {" — "}
                              {resident.households?.household_code || ""}
                            </option>
                          ))}
                        </select>

                        {form.resident_id &&
                          (() => {
                            const resident = eligibleResidents.find(
                              (item) =>
                                String(item.id) === String(form.resident_id),
                            );

                            if (!resident) return null;

                            return (
                              <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-teal-100 bg-teal-50 p-4 sm:grid-cols-3">
                                <DetailItem
                                  label="Date of Birth"
                                  value={formatDate(resident.birth_date)}
                                />

                                <DetailItem
                                  label="Age"
                                  value={calculateAge(resident.birth_date)}
                                />

                                <DetailItem
                                  label="Household"
                                  value={resident.households?.household_code}
                                />

                                <DetailItem
                                  label="Address"
                                  value={resident.households?.address}
                                />

                                <DetailItem
                                  label="Purok / Sitio"
                                  value={resident.households?.local_areas?.name}
                                />
                              </div>
                            );
                          })()}
                      </>
                    )}
                  </FormSection>

                  {/* REGISTRATION INFORMATION */}

                  <FormSection title="Registration Information">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <FormField
                        label="Family Record No."
                        name="family_record_no"
                        value={form.family_record_no}
                        onChange={handleChange}
                        placeholder="Family record number"
                      />

                      <FormField
                        label="MC Book Number"
                        name="mc_book_number"
                        value={form.mc_book_number}
                        onChange={handleChange}
                        placeholder="Maternal Care book number"
                      />

                      <FormField
                        label="Date of Registration *"
                        name="date_of_registration"
                        type="date"
                        value={form.date_of_registration}
                        onChange={handleChange}
                        required
                      />

                      <div>
                        <label className={labelClass}>Civil Status</label>

                        <select
                          name="civil_status"
                          value={form.civil_status}
                          onChange={handleChange}
                          className={inputClass}
                        >
                          <option value="">Select status</option>
                          <option value="Single">Single</option>
                          <option value="Married">Married</option>
                          <option value="Common Law">Common Law</option>
                          <option value="Widowed">Widowed</option>
                          <option value="Separated">Separated</option>
                          <option value="Divorced">Divorced</option>
                        </select>
                      </div>

                      <FormField
                        label="Name of Husband / Partner"
                        name="husband_name"
                        value={form.husband_name}
                        onChange={handleChange}
                        placeholder="Name of husband / partner"
                      />

                      <FormField
                        label="PhilHealth No."
                        name="philhealth_no"
                        value={form.philhealth_no}
                        onChange={handleChange}
                        placeholder="PhilHealth number"
                      />

                      <div>
                        <label className={labelClass}>Blood Type</label>

                        <select
                          name="blood_type"
                          value={form.blood_type}
                          onChange={handleChange}
                          className={inputClass}
                        >
                          <option value="">Select blood type</option>

                          {[
                            "A+",
                            "A-",
                            "B+",
                            "B-",
                            "AB+",
                            "AB-",
                            "O+",
                            "O-",
                            "Unknown",
                          ].map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <FormField
                          label="Name of Facility"
                          name="facility_name"
                          value={form.facility_name}
                          onChange={handleChange}
                          placeholder="Health facility"
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection
                    title="Initial Vital Signs"
                    description="Optional measurements taken at registration."
                  >
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        label="Weight (kg)"
                        name="registration_weight_kg"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={form.registration_weight_kg}
                        onChange={handleChange}
                      />
                      <FormField
                        label="Systolic BP (mmHg)"
                        name="registration_systolic_bp"
                        type="number"
                        min="1"
                        step="1"
                        value={form.registration_systolic_bp}
                        onChange={handleChange}
                      />
                      <FormField
                        label="Diastolic BP (mmHg)"
                        name="registration_diastolic_bp"
                        type="number"
                        min="1"
                        step="1"
                        value={form.registration_diastolic_bp}
                        onChange={handleChange}
                      />
                      <FormField
                        label="Temperature (°C)"
                        name="registration_temperature_c"
                        type="number"
                        min="0.1"
                        step="0.1"
                        value={form.registration_temperature_c}
                        onChange={handleChange}
                      />
                    </div>
                  </FormSection>

                  {/* OBSTETRIC HISTORY */}

                  <FormSection
                    title="Obstetric History"
                    description="Based on the G / P (F / P / A / L) section of the antenatal form."
                  >
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        ["gravida", "Gravida (G)"],
                        ["para", "Para (P)"],
                        ["term", "Full Term (F)"],
                        ["preterm", "Preterm (P)"],
                        ["abortion", "Abortion (A)"],
                        ["living", "Living (L)"],
                      ].map(([name, label]) => (
                        <FormField
                          key={name}
                          label={label}
                          name={name}
                          type="number"
                          min="0"
                          value={form[name]}
                          onChange={handleChange}
                        />
                      ))}
                    </div>
                  </FormSection>

                  {/* PREGNANCY DATES */}

                  <FormSection title="Pregnancy Information">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <FormField
                          label="LMP"
                          name="lmp"
                          type="date"
                          value={form.lmp}
                          onChange={handleChange}
                        />

                        <p className="mt-1 text-xs text-gray-500">
                          Last Menstrual Period. Selecting this date
                          automatically calculates EDC.
                        </p>
                      </div>

                      <div>
                        <FormField
                          label="EDC"
                          name="edc"
                          type="date"
                          value={form.edc}
                          onChange={handleChange}
                        />

                        <p className="mt-1 text-xs text-gray-500">
                          Expected Date of Confinement. Calculated as nine
                          calendar months after LMP; adjust if clinically
                          confirmed otherwise.
                        </p>
                      </div>
                    </div>
                  </FormSection>

                  {/* ACTIONS */}

                  <div className="flex flex-wrap justify-end gap-3 border-t pt-4">
                    <button
                      type="submit"
                      disabled={saving || !draftReady}
                      className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                    >
                      <Save size={17} />

                      {saving
                        ? "Saving..."
                        : editingRecord
                          ? "Update Registration"
                          : form.registration_mode === "new"
                            ? online
                              ? "Register Household and Pregnancy"
                              : "Save Household and Pregnancy Offline"
                            : "Register Pregnancy"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* =====================================================
            VIEW MODAL
        ===================================================== */}

        {showViewModal && selectedRecord && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b px-6 py-5">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-pink-50 p-3">
                    <Baby size={22} className="text-pink-600" />
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold">Pregnancy Record</h3>

                    <p className="text-sm text-gray-500">
                      {getFullName(selectedRecord.resident)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowViewModal(false);
                    setSelectedRecord(null);
                  }}
                  className="rounded-lg p-2 hover:bg-gray-100"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-6 p-6">
                <FormSection title="Woman Information">
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                    <DetailItem
                      label="Name"
                      value={getFullName(selectedRecord.resident)}
                    />

                    <DetailItem
                      label="Date of Birth"
                      value={formatDate(selectedRecord.resident?.birth_date)}
                    />

                    <DetailItem
                      label="Age"
                      value={calculateAge(selectedRecord.resident?.birth_date)}
                    />

                    <DetailItem
                      label="Civil Status"
                      value={selectedRecord.civil_status}
                    />

                    <DetailItem
                      label="Husband / Partner"
                      value={selectedRecord.husband_name}
                    />

                    <DetailItem
                      label="Contact"
                      value={selectedRecord.resident?.contact_number}
                    />

                    <DetailItem
                      label="Household"
                      value={
                        selectedRecord.resident?.households?.household_code
                      }
                    />

                    <DetailItem
                      label="Address"
                      value={selectedRecord.resident?.households?.address}
                    />

                    <DetailItem
                      label="Purok / Sitio"
                      value={
                        selectedRecord.resident?.households?.local_areas?.name
                      }
                    />
                  </div>
                </FormSection>

                <FormSection title="Pregnancy Information">
                  <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
                    {numberFields.map((field) => (
                      <DetailItem
                        key={field}
                        label={field.charAt(0).toUpperCase() + field.slice(1)}
                        value={selectedRecord[field]}
                      />
                    ))}
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-5 border-t pt-5 sm:grid-cols-2 lg:grid-cols-4">
                    <DetailItem
                      label="LMP"
                      value={formatDate(selectedRecord.lmp)}
                    />

                    <DetailItem
                      label="EDC"
                      value={formatDate(selectedRecord.edc)}
                    />

                    <DetailItem
                      label="Blood Type"
                      value={selectedRecord.blood_type}
                    />

                    <DetailItem
                      label="PhilHealth No."
                      value={selectedRecord.philhealth_no}
                    />
                  </div>
                </FormSection>

                <FormSection title="Initial Vital Signs">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <DetailItem
                      label="Weight (kg)"
                      value={selectedRecord.registration_weight_kg}
                    />
                    <DetailItem
                      label="Systolic BP (mmHg)"
                      value={selectedRecord.registration_systolic_bp}
                    />
                    <DetailItem
                      label="Diastolic BP (mmHg)"
                      value={selectedRecord.registration_diastolic_bp}
                    />
                    <DetailItem
                      label="Temperature (°C)"
                      value={selectedRecord.registration_temperature_c}
                    />
                  </div>
                </FormSection>

                <FormSection title="Facility">
                  <DetailItem
                    label="Name of Facility"
                    value={selectedRecord.facility_name}
                  />
                </FormSection>

                <div className="flex items-center gap-3 rounded-xl border border-teal-100 bg-teal-50 p-4">
                  <CalendarDays size={20} className="text-teal-600" />

                  <DetailItem
                    label="Date of Registration"
                    value={formatDate(selectedRecord.date_of_registration)}
                  />
                </div>
              </div>

              <div className="flex justify-end border-t px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowViewModal(false);
                    setSelectedRecord(null);
                  }}
                  className="rounded-lg bg-gray-100 px-4 py-2.5 font-medium text-gray-700 hover:bg-gray-200"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
