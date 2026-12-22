import { useEffect, useMemo, useRef, useState } from "react";
import {
  Baby,
  UserRound,
  Search,
  Plus,
  Eye,
  Edit,
  Trash2,
  Archive,
  RotateCcw,
  ShieldCheck,
  X,
  Save,
  Activity,
  Wifi,
  WifiOff,
  RefreshCw,
  Clock3,
} from "lucide-react";

import {
  readChildDraft,
  saveChildDraft,
  deleteChildDraft,
  childDraftKey,
} from "../../lib/childRegistrationDrafts";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import {
  getCachedChildren,
  queueRecordChange,
  refreshChildSnapshot,
  syncChildMutations,
  childOfflineDB,
} from "../../lib/childOffline";

// Offline audit events are distinct from server-confirmed database changes.
const CHILD_AUDIT_PREFIX = "mchms_child_registration_audit_v1_";
const auditFlushInProgress = new Set();

function childAuditKey(userId) {
  return `${CHILD_AUDIT_PREFIX}${userId}`;
}

function readChildAuditEvents(userId) {
  try {
    const stored = JSON.parse(
      localStorage.getItem(childAuditKey(userId)) || "[]",
    );
    return Array.isArray(stored) ? stored : [];
  } catch (error) {
    console.warn("Unable to read child registration audit queue", error);
    return [];
  }
}

function queueChildAuditEvent(
  userId,
  action,
  status = "success",
  entityId = null,
  details = {},
) {
  if (!userId) return;
  try {
    const event = {
      event_id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      actor_id: Number(userId),
      action,
      entity_type: "child_health_records",
      entity_id: entityId == null ? null : String(entityId),
      status,
      details: {
        module: "bns_child_registration",
        event_recorded_at: new Date().toISOString(),
        ...details,
      },
    };
    const queued = readChildAuditEvents(userId);
    queued.push(event);
    localStorage.setItem(childAuditKey(userId), JSON.stringify(queued));
  } catch (error) {
    console.error("Unable to queue child registration audit event", error);
  }
}

async function flushChildAuditEvents(userId) {
  if (!userId || !navigator.onLine) return;
  const key = childAuditKey(userId);
  if (auditFlushInProgress.has(key)) return;
  auditFlushInProgress.add(key);
  try {
    const queued = readChildAuditEvents(userId);
    if (!queued.length) return;
    // Send one at a time to retain failed events and avoid losing newly queued events.
    for (const event of queued) {
      const { event_id, ...payload } = event;
      const { error } = await supabase.from("it_audit_logs").insert(payload);
      if (error) {
        console.warn("Child registration audit upload failed", error);
        break;
      }
      const latest = readChildAuditEvents(userId);
      localStorage.setItem(
        key,
        JSON.stringify(latest.filter((item) => item.event_id !== event_id)),
      );
    }
  } catch (error) {
    console.warn("Child registration audit flush failed", error);
  } finally {
    auditFlushInProgress.delete(key);
  }
}

// Unique, non-editable household codes also work when registering offline.
// The database UNIQUE constraint remains the final collision safeguard.
function generateHouseholdCode() {
  const random =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
  return `HH-${random}`;
}

// Unknown archive status is not treated as active.
const activeChild = (child) =>
  child?.is_archived === false && child?.households?.is_archived === false;
async function verifyResident(id) {
  const { data, error } = await supabase
    .from("residents")
    .select("id,is_archived,households!inner(is_archived)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!activeChild(data))
    throw new Error("Resident or household is archived or unavailable.");
  return data;
}
async function visibleChildren(rows) {
  if (!navigator.onLine) return rows.filter(activeChild);
  const ids = rows.map((c) => c.id).filter((id) => /^\d+$/.test(String(id)));
  const verified = new Set();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("residents")
      .select("id,is_archived,households!inner(is_archived)")
      .in("id", ids.slice(i, i + 200));
    if (error) throw error;
    for (const row of data || [])
      if (activeChild(row)) verified.add(String(row.id));
  }
  return rows
    .filter((c) => verified.has(String(c.id)))
    .map((c) => ({
      ...c,
      is_archived: false,
      households: { ...c.households, is_archived: false },
    }));
}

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

function ChildRegistration() {
  const storedUser = localStorage.getItem("user");
  const user = storedUser ? JSON.parse(storedUser) : null;

  const recordAudit = (
    action,
    status = "success",
    entityId = null,
    details = {},
  ) => {
    if (!user?.id) return;
    queueChildAuditEvent(user.id, action, status, entityId, details);
    if (navigator.onLine) void flushChildAuditEvents(user.id);
  };

  const [children, setChildren] = useState([]);
  const [archiveTab, setArchiveTab] = useState(false);
  const [authorized, setAuthorized] = useState([]);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const archiveLock = useRef(false);
  const archiveRpc = async (name, args = {}) => {
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token) throw new Error("Please sign in again.");
    const { data, error } = await supabase.rpc(name, {
      p_token: token,
      ...args,
    });
    if (error) throw error;
    return data;
  };
  const [assignedAreas, setAssignedAreas] = useState([]);
  const [newChildMode, setNewChildMode] = useState(false);
  const [householdMode, setHouseholdMode] = useState("new");
  const [selectedHouseholdId, setSelectedHouseholdId] = useState("");
  const [availableHouseholds, setAvailableHouseholds] = useState([]);
  const [householdLoading, setHouseholdLoading] = useState(false);
  const [newHousehold, setNewHousehold] = useState({
    household_code: generateHouseholdCode(),
    household_head: "",
    local_area_id: "",
    first_name: "",
    middle_name: "",
    last_name: "",
    sex: "",
    birth_date: "",
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const PAGE_SIZE = 8;
  const [childrenPage, setChildrenPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);

  const [showModal, setShowModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [saving, setSaving] = useState(false);

  const [selectedChild, setSelectedChild] = useState(null);
  const [showViewModal, setShowViewModal] = useState(false);

  const [form, setForm] = useState({
    resident_id: "",

    date_of_registration: "",
    document_record_no: "",
    family_serial_no: "",

    child_name: "",
    date_of_birth: "",
    sex: "",

    mother_name: "",
    family_disease_history: "",
    family_cough_history: "",
    allergies: "",
    family_philhealth_no: "",
    father_name: "",
    td5_date: "",
    td4_date: "",
    td3_date: "",
    td2_date: "",
    td1_date: "",
    living_children_count: "",
    brothers_count: "",
    sisters_count: "",
    family_planning_method: "",
    maternal_para: "",
    maternal_gravida: "",
    maternal_lmp: "",
    mother_tt_status: "",

    weight_kg: "",
    height_cm: "",
    muac_cm: "",

    date_nbs_done: "",
    nbs_result: "",

    tt_date_given: "",
    tt_date_assessed: "",

    complete_address: "",
    referred_health_facility: "",
    referral_result: "",
  });

  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [showPendingChanges, setShowPendingChanges] = useState(false);
  const [pendingChanges, setPendingChanges] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [cachedAt, setCachedAt] = useState(null);

  // Drafts are separate from queued offline submissions.
  const [draftKey, setDraftKey] = useState(null);
  const [draftStatus, setDraftStatus] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const draftKeyRef = useRef(null);
  const draftValuesRef = useRef(null);
  const draftTimerRef = useRef(null);
  const draftSequenceRef = useRef(0);
  const draftWriteRef = useRef(Promise.resolve());
  const draftOpeningRef = useRef(false);
  const draftSavingRef = useRef(false);

  const enqueueDraft = (action) => {
    const next = draftWriteRef.current.catch(() => {}).then(action);
    draftWriteRef.current = next.catch(() => {});
    return next;
  };

  const cancelDraftTimer = () => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = null;
  };

  const openWithDraft = async (
    key,
    initialForm,
    initialHousehold,
    newMode,
    record,
  ) => {
    if (!user?.id || draftOpeningRef.current || draftSavingRef.current) return;
    draftOpeningRef.current = true;
    setDraftBusy(true);
    cancelDraftTimer();
    const sequence = ++draftSequenceRef.current;
    try {
      await draftWriteRef.current;
      const existing = await readChildDraft(key);
      let values = {
        form: initialForm,
        newHousehold: initialHousehold,
        newChildMode: newMode,
        householdMode: "new",
        selectedHouseholdId: "",
      };
      if (existing) {
        const restore = window.confirm(
          `An unfinished child registration draft was found.\nLast saved: ${new Date(existing.savedAt).toLocaleString()}\n\nPress OK to restore it, or Cancel to start over.`,
        );
        if (restore) {
          recordAudit(
            "bns_child_registration_draft_restored",
            "success",
            record?.id ?? null,
          );
          values = {
            form: { ...initialForm, ...existing.data?.form },
            newHousehold: {
              ...initialHousehold,
              ...existing.data?.newHousehold,
            },
            newChildMode: newMode,
            householdMode:
              existing.data?.householdMode === "existing" ? "existing" : "new",
            selectedHouseholdId: String(
              existing.data?.selectedHouseholdId || "",
            ),
          };
        } else {
          await enqueueDraft(() => deleteChildDraft(key));
        }
      }
      if (sequence !== draftSequenceRef.current) return;
      draftValuesRef.current = values;
      draftKeyRef.current = key;
      setDraftKey(key);
      setNewChildMode(newMode);
      setHouseholdMode(values.householdMode || "new");
      setSelectedHouseholdId(values.selectedHouseholdId || "");
      setNewHousehold(values.newHousehold);
      setForm(values.form);
      setEditingRecord(record);
      setDraftSavedAt(
        existing && existing.data && values.form !== initialForm
          ? existing.savedAt
          : null,
      );
      setDraftStatus(
        existing && values.form !== initialForm
          ? "Draft restored"
          : "Autosave enabled",
      );
      setShowModal(true);
    } catch (error) {
      alert(`Could not open local draft storage: ${error.message}`);
    } finally {
      draftOpeningRef.current = false;
      setDraftBusy(false);
    }
  };

  useEffect(() => {
    if (!showModal || !draftKey || draftBusy || saving) return;
    const values = {
      form,
      newHousehold,
      newChildMode,
      householdMode,
      selectedHouseholdId,
    };
    draftValuesRef.current = values;
    const sequence = draftSequenceRef.current;
    cancelDraftTimer();
    setDraftStatus("Saving draft...");
    draftTimerRef.current = setTimeout(async () => {
      if (sequence !== draftSequenceRef.current || draftSavingRef.current)
        return;
      try {
        await enqueueDraft(() => saveChildDraft(user.id, draftKey, values));
        if (sequence === draftSequenceRef.current) {
          setDraftSavedAt(new Date().toISOString());
          setDraftStatus("Draft saved on this device");
        }
      } catch (error) {
        if (sequence === draftSequenceRef.current)
          setDraftStatus(`Draft save failed: ${error.message}`);
      }
    }, 600);
    return cancelDraftTimer;
  }, [
    form,
    newHousehold,
    newChildMode,
    householdMode,
    selectedHouseholdId,
    showModal,
    draftKey,
    draftBusy,
    saving,
  ]);

  const closeAndKeepDraft = async () => {
    if (draftOpeningRef.current || draftSavingRef.current || saving) return;
    setDraftBusy(true);
    cancelDraftTimer();
    const key = draftKeyRef.current;
    try {
      if (key) {
        const values = draftValuesRef.current || {
          form,
          newHousehold,
          newChildMode,
          householdMode,
          selectedHouseholdId,
        };
        await enqueueDraft(() => saveChildDraft(user.id, key, values));
      }
      ++draftSequenceRef.current;
      draftKeyRef.current = null;
      draftValuesRef.current = null;
      setDraftKey(null);
      setShowModal(false);
      resetForm();
    } catch (error) {
      alert(`Unable to save draft: ${error.message}`);
    } finally {
      setDraftBusy(false);
    }
  };

  const discardDraft = async () => {
    if (draftSavingRef.current || saving || draftBusy) return;
    if (!window.confirm("Discard this unfinished child registration draft?"))
      return;
    setDraftBusy(true);
    cancelDraftTimer();
    try {
      if (draftKeyRef.current) {
        await enqueueDraft(() => deleteChildDraft(draftKeyRef.current));
      }
      ++draftSequenceRef.current;
      draftKeyRef.current = null;
      draftValuesRef.current = null;
      setDraftKey(null);
      setShowModal(false);
      resetForm();
    } catch (error) {
      alert(`Could not discard draft: ${error.message}`);
    } finally {
      setDraftBusy(false);
    }
  };

  const clearSubmittedDraft = async () => {
    cancelDraftTimer();
    const key = draftKeyRef.current;
    ++draftSequenceRef.current;
    draftKeyRef.current = null;
    draftValuesRef.current = null;
    setDraftKey(null);
    if (key) {
      try {
        await enqueueDraft(() => deleteChildDraft(key));
      } catch (error) {
        console.error("Submitted locally but could not clear draft", error);
      }
    }
  };

  // Show actual queued operations in IndexedDB, not unfinished drafts.
  const loadPendingChanges = async () => {
    if (!user?.id) return;
    setPendingLoading(true);
    try {
      const queued = await childOfflineDB.mutations.toArray();
      const own = queued.filter(
        (item) => String(item.userId) === String(user.id),
      );
      setPendingChanges(
        own.sort(
          (a, b) =>
            new Date(a.createdAt || 0).getTime() -
            new Date(b.createdAt || 0).getTime(),
        ),
      );
    } catch (error) {
      console.error("Unable to load pending child changes:", error);
      setSyncError(`Unable to read pending changes: ${error.message}`);
    } finally {
      setPendingLoading(false);
    }
  };

  useEffect(() => {
    if (showPendingChanges) void loadPendingChanges();
  }, [showPendingChanges, pending]);

  const describePendingChange = (item) => {
    const kind = item.kind || item.type || item.action || "change";
    if (kind === "create-child")
      return {
        title: item.household?.household_code
          ? "New child and household"
          : "New child registration",
        detail:
          [
            item.resident?.first_name,
            item.resident?.middle_name,
            item.resident?.last_name,
          ]
            .filter(Boolean)
            .join(" ") ||
          item.record?.child_name ||
          "New child",
      };
    if (/delet/i.test(kind))
      return {
        title: "Delete child health record",
        detail: `Resident ID: ${item.residentId ?? item.resident_id ?? "—"}`,
      };
    if (/updat|edit/i.test(kind))
      return {
        title: "Update child health record",
        detail:
          item.record?.child_name ||
          `Resident ID: ${item.residentId ?? item.resident_id ?? "—"}`,
      };
    return {
      title: "Child record change awaiting sync",
      detail:
        item.record?.child_name ||
        `Resident ID: ${item.residentId ?? item.resident_id ?? "—"}`,
    };
  };

  const showLocal = async () => {
    const local = await getCachedChildren(user.id);
    const localRows = local.children.filter((c) =>
      String(c.id).startsWith("local:"),
    );
    const queued = await childOfflineDB.mutations.toArray();
    const newIds = new Set(
      queued
        .filter(
          (m) =>
            String(m.userId) === String(user.id) && m.kind === "create-child",
        )
        .map((m) => `local:${m.uuid}`),
    );
    setChildren([]);
    setChildren([
      ...(await visibleChildren(local.children)),
      ...localRows.filter((c) => newIds.has(String(c.id))),
    ]);
    setAssignedAreas(local.areas);
    setPending(local.pending);
    if (showPendingChanges) void loadPendingChanges();
    setCachedAt(local.cachedAt);
    setAuthorized([]);
    if (navigator.onLine)
      setAuthorized(
        (await archiveRpc("bns_child_archive_authorizations")) || [],
      );
  };

  const fetchChildren = async () => {
    setLoading(true);
    try {
      await showLocal();
      if (navigator.onLine) {
        try {
          await refreshChildSnapshot(user.id);
          await showLocal();
          setSyncError("");
        } catch (error) {
          setSyncError(`Could not refresh server data: ${error.message}`);
        }
      }
    } catch (error) {
      console.error(error);
      setSyncError(`Could not read local data: ${error.message}`);
    } finally {
      setLoading(false);
    }
  };

  const synchronize = async () => {
    if (!navigator.onLine || syncing || archiveLock.current) return;
    setSyncing(true);
    try {
      const queued = (await childOfflineDB.mutations.toArray()).filter(
        (m) => String(m.userId) === String(user.id),
      );
      for (const m of queued) {
        if (m.kind === "delete-record")
          throw new Error("Legacy deletion requires IT reconciliation.");
        if (m.kind === "create-child")
          throw new Error(
            "Legacy new household registration needs IT reconciliation before synchronization.",
          );
        const id = m.residentId ?? m.resident_id ?? m.record?.resident_id;
        if (!id)
          throw new Error(
            "Pending registration target cannot be verified. Contact IT.",
          );
        await verifyResident(id);
      }
      const result = await syncChildMutations(user.id);
      if (result?.error) {
        setSyncError(result.error);
        recordAudit("bns_child_registration_sync_failed", "failed", null, {
          error: String(result.error).slice(0, 300),
        });
      } else setSyncError("");
      // Refresh the snapshot while retaining any failed queued operations.
      await refreshChildSnapshot(user.id);
      await showLocal();
      await flushChildAuditEvents(user.id);
    } catch (error) {
      setSyncError(error.message);
      recordAudit("bns_child_registration_sync_failed", "failed", null, {
        error: String(error.message).slice(0, 300),
      });
      await showLocal();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const onOnline = () => {
      if (active) {
        setOnline(true);
        synchronize();
        void flushChildAuditEvents(user.id);
      }
    };
    const onOffline = () => {
      if (active) setOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    fetchChildren().then(() => {
      if (active && navigator.onLine) synchronize();
    });
    if (navigator.onLine) void flushChildAuditEvents(user.id);
    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [user?.id]);

  // =====================================================
  // FORM
  // =====================================================

  const resetForm = () => {
    setNewChildMode(false);
    setHouseholdMode("new");
    setSelectedHouseholdId("");
    setNewHousehold({
      household_code: generateHouseholdCode(),
      household_head: "",
      local_area_id: "",
      first_name: "",
      middle_name: "",
      last_name: "",
      sex: "",
      birth_date: "",
    });
    setForm({
      resident_id: "",

      date_of_registration: "",
      document_record_no: "",
      family_serial_no: "",

      child_name: "",
      date_of_birth: "",
      sex: "",

      mother_name: "",
      family_disease_history: "",
      family_cough_history: "",
      allergies: "",
      family_philhealth_no: "",
      father_name: "",
      td5_date: "",
      td4_date: "",
      td3_date: "",
      td2_date: "",
      td1_date: "",
      living_children_count: "",
      brothers_count: "",
      sisters_count: "",
      family_planning_method: "",
      maternal_para: "",
      maternal_gravida: "",
      maternal_lmp: "",
      mother_tt_status: "",

      weight_kg: "",
      height_cm: "",
      muac_cm: "",

      date_nbs_done: "",
      nbs_result: "",

      tt_date_given: "",
      tt_date_assessed: "",

      complete_address: "",
      referred_health_facility: "",
      referral_result: "",
    });

    setEditingRecord(null);
  };

  const openAddModal = (child) => {
    const fullName = [child.first_name, child.middle_name, child.last_name]
      .filter(Boolean)
      .join(" ");
    const initialForm = {
      resident_id: child.id,

      date_of_registration: new Date().toISOString().split("T")[0],

      document_record_no: "",
      family_serial_no: "",

      child_name: fullName,
      date_of_birth: child.birth_date || "",
      sex: child.sex || "",

      mother_name: "",
      family_disease_history: "",
      family_cough_history: "",
      allergies: "",
      family_philhealth_no: "",
      father_name: "",
      td5_date: "",
      td4_date: "",
      td3_date: "",
      td2_date: "",
      td1_date: "",
      living_children_count: "",
      brothers_count: "",
      sisters_count: "",
      family_planning_method: "",
      maternal_para: "",
      maternal_gravida: "",
      maternal_lmp: "",
      mother_tt_status: "",

      weight_kg: "",
      height_cm: "",
      muac_cm: "",

      date_nbs_done: "",
      nbs_result: "",

      tt_date_given: "",
      tt_date_assessed: "",

      complete_address: "",

      referred_health_facility: "",
      referral_result: "",
    };
    void openWithDraft(
      childDraftKey(user.id, "register", child.id),
      initialForm,
      {
        household_code: "",
        household_head: "",
        local_area_id: "",
        first_name: "",
        middle_name: "",
        last_name: "",
        sex: "",
        birth_date: "",
      },
      false,
      null,
    );
  };

  useEffect(() => {
    if (!showModal || !newChildMode || !user?.id) return;
    let active = true;
    const loadHouseholds = async () => {
      const areaIds = assignedAreas
        .map((area) => Number(area.id))
        .filter(Number.isFinite);
      // Cached children can provide household choices while offline, but
      // creating a resident under an existing household requires internet.
      const cached = Array.from(
        new Map(
          children
            .map((child) => child.households)
            .filter(
              (h) =>
                h?.id &&
                h.is_archived === false &&
                areaIds.includes(Number(h.local_area_id)),
            )
            .map((h) => [String(h.id), h]),
        ).values(),
      );
      if (active) setAvailableHouseholds(cached);
      if (!navigator.onLine || !areaIds.length) return;
      if (active) setHouseholdLoading(true);
      try {
        const { data, error } = await supabase
          .from("households")
          .select("id,household_code,household_head,local_area_id,is_archived")
          .eq("is_archived", false)
          .in("local_area_id", areaIds)
          .order("household_head");
        if (error) throw error;
        if (active) setAvailableHouseholds(data || []);
      } catch (error) {
        console.warn("Unable to load household choices", error);
      } finally {
        if (active) setHouseholdLoading(false);
      }
    };
    void loadHouseholds();
    return () => {
      active = false;
    };
  }, [showModal, newChildMode, user?.id, assignedAreas, children]);

  const openNewChildModal = () => {
    const initialHousehold = {
      household_code: generateHouseholdCode(),
      household_head: "",
      local_area_id: assignedAreas[0] ? String(assignedAreas[0].id) : "",
      first_name: "",
      middle_name: "",
      last_name: "",
      sex: "",
      birth_date: "",
    };
    const initialForm = {
      resident_id: "",
      date_of_registration: new Date().toISOString().split("T")[0],
      document_record_no: "",
      family_serial_no: "",
      child_name: "",
      date_of_birth: "",
      sex: "",
      mother_name: "",
      family_disease_history: "",
      family_cough_history: "",
      allergies: "",
      family_philhealth_no: "",
      father_name: "",
      td5_date: "",
      td4_date: "",
      td3_date: "",
      td2_date: "",
      td1_date: "",
      living_children_count: "",
      brothers_count: "",
      sisters_count: "",
      family_planning_method: "",
      maternal_para: "",
      maternal_gravida: "",
      maternal_lmp: "",
      mother_tt_status: "",
      weight_kg: "",
      height_cm: "",
      muac_cm: "",
      date_nbs_done: "",
      nbs_result: "",
      tt_date_given: "",
      tt_date_assessed: "",
      complete_address: "",
      referred_health_facility: "",
      referral_result: "",
    };
    void openWithDraft(
      childDraftKey(user.id, "new-child", "new"),
      initialForm,
      initialHousehold,
      true,
      null,
    );
  };

  const handleNewHouseholdChange = (e) => {
    const { name, value } = e.target;
    if (name === "household_code") return;
    const next = { ...newHousehold, [name]: value };
    setNewHousehold(next);
    if (draftValuesRef.current)
      draftValuesRef.current = {
        ...draftValuesRef.current,
        newHousehold: next,
      };

    if (["first_name", "middle_name", "last_name"].includes(name)) {
      setForm((current) => ({
        ...current,
        child_name: [next.first_name, next.middle_name, next.last_name]
          .filter(Boolean)
          .join(" "),
      }));
    } else if (name === "birth_date") {
      setForm((current) => ({ ...current, date_of_birth: value }));
    } else if (name === "sex") {
      setForm((current) => ({ ...current, sex: value }));
    }
  };

  const openEditModal = (child) => {
    const record = child.health_record;
    if (!record) return openAddModal(child);
    const initialForm = {
      resident_id: record.resident_id,

      date_of_registration: record.date_of_registration || "",

      document_record_no: record.document_record_no || "",

      family_serial_no: record.family_serial_no || "",

      child_name: record.child_name || "",

      date_of_birth: record.date_of_birth || "",

      sex: record.sex || "",

      mother_name: record.mother_name || "",
      family_disease_history: record.family_disease_history ?? "",
      family_cough_history: record.family_cough_history ?? "",
      allergies: record.allergies ?? "",
      family_philhealth_no: record.family_philhealth_no ?? "",
      father_name: record.father_name ?? "",
      td5_date: record.td5_date ?? "",
      td4_date: record.td4_date ?? "",
      td3_date: record.td3_date ?? "",
      td2_date: record.td2_date ?? "",
      td1_date: record.td1_date ?? "",
      living_children_count: record.living_children_count ?? "",
      brothers_count: record.brothers_count ?? "",
      sisters_count: record.sisters_count ?? "",
      family_planning_method: record.family_planning_method ?? "",
      maternal_para: record.maternal_para ?? "",
      maternal_gravida: record.maternal_gravida ?? "",
      maternal_lmp: record.maternal_lmp ?? "",

      mother_tt_status: record.mother_tt_status || "",

      weight_kg: record.weight_kg ?? "",

      height_cm: record.height_cm ?? "",

      muac_cm: record.muac_cm ?? "",

      date_nbs_done: record.date_nbs_done || "",

      nbs_result: record.nbs_result || "",

      tt_date_given: record.tt_date_given || "",

      tt_date_assessed: record.tt_date_assessed || "",

      complete_address: record.complete_address || "",

      referred_health_facility: record.referred_health_facility || "",

      referral_result: record.referral_result || "",
    };
    void openWithDraft(
      childDraftKey(user.id, "edit", child.id, record.id),
      initialForm,
      {
        household_code: "",
        household_head: "",
        local_area_id: "",
        first_name: "",
        middle_name: "",
        last_name: "",
        sex: "",
        birth_date: "",
      },
      false,
      record,
    );
  };

  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((prev) => {
      const next = { ...prev, [name]: value };
      if (draftValuesRef.current)
        draftValuesRef.current = { ...draftValuesRef.current, form: next };
      return next;
    });
  };

  // =====================================================
  // SAVE
  // =====================================================

  const [motherOptions, setMotherOptions] = useState([]);
  const [motherNotice, setMotherNotice] = useState("");
  const [motherLoading, setMotherLoading] = useState(false);
  const linkScope = `${selectedHouseholdId}:${newHousehold.birth_date}`;
  const canLink =
    showModal &&
    newChildMode &&
    householdMode === "existing" &&
    !!selectedHouseholdId &&
    !!newHousehold.birth_date;
  const chosenMother =
    form.link_scope === linkScope && canLink ? form.link_pregnancy_id : "";
  useEffect(() => {
    let alive = true;
    setMotherOptions([]);
    setMotherNotice("");
    setMotherLoading(false);
    if (!canLink || !online) return;
    setMotherLoading(true);
    const token = sessionStorage.getItem("mchms_session_token");
    supabase
      .rpc("mchms_registration_mothers", {
        p_token: token,
        p_household_id: selectedHouseholdId,
        p_birth_date: newHousehold.birth_date,
      })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) throw error;
        setMotherOptions(Array.isArray(data) ? data : []);
      })
      .catch((e) => {
        if (alive) setMotherNotice(e.message || "Unable to retrieve mothers.");
      })
      .finally(() => {
        if (alive) setMotherLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [canLink, online, selectedHouseholdId, newHousehold.birth_date]);
  const selectMother = (id) => {
    const m = motherOptions.find((x) => String(x.id) === id);
    setForm((prev) => ({
      ...prev,
      link_pregnancy_id: id,
      link_scope: linkScope,
      link_request_id: prev.link_request_id || crypto.randomUUID(),
      ...(m
        ? {
            mother_name: m.mother_name,
            maternal_lmp: m.lmp ?? "",
            maternal_gravida: m.gravida ?? "",
            maternal_para: m.para ?? "",
          }
        : {}),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!newChildMode && !form.resident_id) {
      alert("Please select a child.");
      return;
    }

    if (newChildMode) {
      if (
        !String(newHousehold.relationship_to_head || "").trim() ||
        /^(head|household head)$/i.test(
          newHousehold.relationship_to_head.trim(),
        )
      ) {
        alert("Specify child relationship to head.");
        return;
      }
      if (householdMode === "new" && !navigator.onLine) {
        alert(
          "New household registration requires internet. Your draft is retained.",
        );
        return;
      }
      if (
        householdMode === "new" &&
        !/^09[0-9]{9}$/.test(
          String(newHousehold.household_contact || "").trim(),
        )
      ) {
        alert(
          "Household contact number is required and must begin with 09 and contain exactly 11 digits.",
        );
        return;
      }
      if (
        (householdMode === "new" &&
          (!newHousehold.local_area_id ||
            !newHousehold.household_code.trim() ||
            !validHead(headPayload(newHousehold)))) ||
        (householdMode === "existing" && !selectedHouseholdId) ||
        !newHousehold.first_name.trim() ||
        !newHousehold.last_name.trim() ||
        !newHousehold.birth_date ||
        !newHousehold.sex
      ) {
        alert(
          "Select an existing household or complete the new household details, and enter the child's name, date of birth, and sex.",
        );
        return;
      }
      if (householdMode === "existing" && !navigator.onLine) {
        alert(
          "Adding a child to an existing household currently requires internet. New household registrations also require internet.",
        );
        return;
      }
      if (
        householdMode === "existing" &&
        !availableHouseholds.some((h) => String(h.id) === selectedHouseholdId)
      ) {
        alert("Please select a household from your assigned areas.");
        return;
      }
      if (assignedAreas.length === 0) {
        alert(
          "You do not have an active assigned Purok/Sitio. Please ask your Midwife to assign an area first.",
        );
        return;
      }
    }

    if (
      form.link_pregnancy_id &&
      (!chosenMother ||
        !online ||
        motherLoading ||
        !motherOptions.some((m) => String(m.id) === String(chosenMother)))
    ) {
      alert(
        "Reconfirm the mother for this household and birth date, or clear the selection.",
      );
      return;
    }
    if (draftSavingRef.current || draftBusy) return;
    draftSavingRef.current = true;
    cancelDraftTimer();
    try {
      setSaving(true);
      if (!newChildMode && !String(form.resident_id).startsWith("local:")) {
        if (navigator.onLine) await verifyResident(form.resident_id);
        else if (
          !children.some(
            (c) => String(c.id) === String(form.resident_id) && activeChild(c),
          )
        )
          throw new Error("Resident archive status unavailable.");
      }
      if (newChildMode && householdMode === "existing") {
        const { data, error } = await supabase
          .from("households")
          .select("id,is_archived,local_area_id")
          .eq("id", selectedHouseholdId)
          .maybeSingle();
        if (error) throw error;
        if (
          data?.is_archived !== false ||
          !assignedAreas.some(
            (x) => String(x.id) === String(data.local_area_id),
          )
        )
          throw new Error("Household archived or unavailable.");
      }
      const childData = {
        date_of_registration: form.date_of_registration || null,
        document_record_no: form.document_record_no.trim() || null,
        family_serial_no: form.family_serial_no.trim() || null,
        child_name: form.child_name.trim() || null,
        date_of_birth: form.date_of_birth || null,
        sex: form.sex || null,
        mother_name: form.mother_name.trim() || null,
        family_disease_history:
          String(form.family_disease_history ?? "").trim() || null,
        family_cough_history:
          String(form.family_cough_history ?? "").trim() || null,
        allergies: String(form.allergies ?? "").trim() || null,
        family_philhealth_no:
          String(form.family_philhealth_no ?? "").trim() || null,
        father_name: String(form.father_name ?? "").trim() || null,
        td5_date: String(form.td5_date ?? "").trim() || null,
        td4_date: String(form.td4_date ?? "").trim() || null,
        td3_date: String(form.td3_date ?? "").trim() || null,
        td2_date: String(form.td2_date ?? "").trim() || null,
        td1_date: String(form.td1_date ?? "").trim() || null,
        living_children_count:
          form.living_children_count === "" ||
          form.living_children_count == null
            ? null
            : Number(form.living_children_count),
        brothers_count:
          form.brothers_count === "" || form.brothers_count == null
            ? null
            : Number(form.brothers_count),
        sisters_count:
          form.sisters_count === "" || form.sisters_count == null
            ? null
            : Number(form.sisters_count),
        family_planning_method:
          String(form.family_planning_method ?? "").trim() || null,
        maternal_para:
          form.maternal_para === "" || form.maternal_para == null
            ? null
            : Number(form.maternal_para),
        maternal_gravida:
          form.maternal_gravida === "" || form.maternal_gravida == null
            ? null
            : Number(form.maternal_gravida),
        maternal_lmp: String(form.maternal_lmp ?? "").trim() || null,
        mother_tt_status: form.mother_tt_status.trim() || null,
        weight_kg: form.weight_kg === "" ? null : Number(form.weight_kg),
        height_cm: form.height_cm === "" ? null : Number(form.height_cm),
        muac_cm: form.muac_cm === "" ? null : Number(form.muac_cm),
        date_nbs_done: form.date_nbs_done || null,
        nbs_result: form.nbs_result.trim() || null,
        tt_date_given: form.tt_date_given || null,
        tt_date_assessed: form.tt_date_assessed || null,
        complete_address: form.complete_address.trim() || null,
        referred_health_facility: form.referred_health_facility.trim() || null,
        referral_result: form.referral_result.trim() || null,
        recorded_by: user.id,
        updated_at: new Date().toISOString(),
      };
      const auditAction = newChildMode
        ? householdMode === "new"
          ? "bns_child_registration_new_household_created"
          : "bns_child_registration_new_child_queued"
        : editingRecord
          ? "bns_child_registration_update_queued"
          : "bns_child_registration_create_queued";
      if (chosenMother) {
        // Persist the request ID before sending, so a lost response can be retried safely.
        await enqueueDraft(() =>
          saveChildDraft(user.id, draftKeyRef.current, {
            form,
            newHousehold,
            newChildMode,
            householdMode,
            selectedHouseholdId,
          }),
        );
        const { data, error } = await supabase.rpc(
          "mchms_register_linked_newborn",
          {
            p_token: sessionStorage.getItem("mchms_session_token"),
            p_household_id: selectedHouseholdId,
            p_pregnancy_id: chosenMother,
            p_request_id: form.link_request_id,
            p_resident: newHousehold,
            p_record: childData,
          },
        );
        if (error) throw error;
        if (!data?.success)
          throw new Error("Registration not confirmed. Retry the same draft.");
        await clearSubmittedDraft();
        setShowModal(false);
        resetForm();
        alert("Child registered and mother linked successfully.");
        await fetchChildren();
        return;
      }
      if (newChildMode && householdMode === "existing") {
        // The existing offline helper only supports creating a new household.
        // Create the resident online, then use its existing record queue.
        const household = availableHouseholds.find(
          (h) => String(h.id) === selectedHouseholdId,
        );
        if (
          !household ||
          !assignedAreas.some(
            (a) => String(a.id) === String(household.local_area_id),
          )
        ) {
          throw new Error(
            "The selected household is not within your assigned areas.",
          );
        }
        const { data: resident, error: residentError } = await supabase
          .from("residents")
          .insert({
            household_id: Number(selectedHouseholdId),
            first_name: newHousehold.first_name.trim(),
            middle_name: newHousehold.middle_name.trim() || null,
            last_name: newHousehold.last_name.trim(),
            sex: newHousehold.sex,
            birth_date: newHousehold.birth_date,
            relationship_to_head: newHousehold.relationship_to_head.trim(),
            is_household_head: false,
          })
          .select("id")
          .single();
        if (residentError) throw residentError;
        try {
          await queueRecordChange(
            user.id,
            Number(resident.id),
            null,
            childData,
          );
        } catch (queueError) {
          // Avoid leaving an unregistered child resident after a local queue failure.
          const { error: rollbackError } = await supabase
            .from("residents")
            .delete()
            .eq("id", resident.id);
          if (rollbackError)
            console.error("Resident rollback failed", rollbackError);
          throw queueError;
        }
      } else if (newChildMode) {
        const { error } = await supabase.rpc("mchms_register_child_household", {
          p_token: sessionStorage.getItem("mchms_session_token"),
          p_household: {
            household_code: newHousehold.household_code,
            local_area_id: Number(newHousehold.local_area_id),
            address: newHousehold.address || null,
            contact_number: newHousehold.household_contact || null,
          },
          p_head: headPayload(newHousehold),
          p_child: {
            first_name: newHousehold.first_name.trim(),
            middle_name: newHousehold.middle_name.trim() || null,
            last_name: newHousehold.last_name.trim(),
            sex: newHousehold.sex,
            birth_date: newHousehold.birth_date,
            relationship_to_head: newHousehold.relationship_to_head.trim(),
          },
          p_record: childData,
        });
        if (error) throw error;
      } else if (String(form.resident_id).startsWith("local:")) {
        const uuid = String(form.resident_id).slice(6);
        const mutation = await childOfflineDB.mutations.get(uuid);
        if (!mutation || mutation.userId !== String(user.id))
          throw new Error("Local registration not found");
        await childOfflineDB.mutations.update(uuid, { record: childData });
      } else {
        await queueRecordChange(
          user.id,
          Number(form.resident_id),
          editingRecord?.id || null,
          childData,
        );
      }
      recordAudit(
        auditAction,
        "success",
        editingRecord?.id ?? (form.resident_id || null),
        {
          operation: newChildMode
            ? householdMode === "existing"
              ? "create_child_in_existing_household"
              : "create_child_and_household"
            : editingRecord
              ? "update"
              : "create",
          resident_id: newChildMode ? null : String(form.resident_id),
        },
      );
      await clearSubmittedDraft();
      setShowModal(false);
      resetForm();
      await showLocal();
      if (navigator.onLine) await synchronize();
      alert(
        "Saved on this device. Check the synchronization status for server upload.",
      );
    } catch (error) {
      console.error(error);
      recordAudit(
        "bns_child_registration_save_queue_failed",
        "failed",
        editingRecord?.id ?? (form.resident_id || null),
        {
          operation: newChildMode
            ? householdMode === "existing"
              ? "create_child_in_existing_household"
              : "create_child_and_household"
            : editingRecord
              ? "update"
              : "create",
          error: String(error.message || error).slice(0, 300),
        },
      );
      alert(error.message || "Could not save child health record locally.");
    } finally {
      draftSavingRef.current = false;
      setSaving(false);
    }
  };

  // =====================================================
  // DELETE
  // =====================================================

  const changeArchive = async (child, action) => {
    if (archiveLock.current || syncing || !navigator.onLine) return;
    const record = child.health_record;
    if (!record || record._pending || !/^\d+$/.test(String(record.id))) return;
    archiveLock.current = true;
    setArchiveBusy(true);
    try {
      const jobs = await childOfflineDB.mutations
        .where("userId")
        .equals(String(user.id))
        .count();
      if (jobs)
        throw new Error("Synchronize pending registration changes first.");
      const reason =
        action === "restore"
          ? null
          : window.prompt(
              action === "authorize"
                ? "Reason for IT deletion (at least 10 characters)"
                : "Reason for archiving (at least 10 characters)",
            );
      if (action !== "restore" && (!reason || reason.trim().length < 10))
        return;
      if (
        !window.confirm(
          action === "authorize"
            ? "Authorize IT to review permanent deletion of this child health record? The resident and household remain."
            : action === "restore"
              ? "Restore this child health record?"
              : "Archive this child health record?",
        )
      )
        return;
      await archiveRpc(
        action === "authorize"
          ? "authorize_archived_deletion"
          : "bns_set_child_archive",
        action === "authorize"
          ? { p_kind: "child", p_id: record.id, p_reason: reason.trim() }
          : {
              p_id: record.id,
              p_archive: action === "archive",
              p_reason: reason,
            },
      );
      await refreshChildSnapshot(user.id);
      await showLocal();
    } catch (error) {
      alert(error.message);
    } finally {
      archiveLock.current = false;
      setArchiveBusy(false);
    }
  };

  // =====================================================
  // VIEW
  // =====================================================

  const openViewModal = (child) => {
    recordAudit(
      "bns_child_registration_viewed",
      "success",
      child.health_record?.id ?? null,
      {
        resident_id: String(child.id),
      },
    );
    setSelectedChild(child);
    setShowViewModal(true);
  };

  // =====================================================
  // SEARCH
  // =====================================================

  const filteredChildren = useMemo(() => {
    const searchText = search.toLowerCase();

    return children.filter((child) => {
      if ((child.health_record?.is_archived === true) !== archiveTab)
        return false;
      const fullName = [child.first_name, child.middle_name, child.last_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const household = child.households?.household_code?.toLowerCase() || "";

      const barangay =
        child.households?.local_areas?.barangays?.name?.toLowerCase() || "";

      return (
        fullName.includes(searchText) ||
        household.includes(searchText) ||
        barangay.includes(searchText)
      );
    });
  }, [children, search, archiveTab]);

  const childrenPageCount = Math.max(
    1,
    Math.ceil(filteredChildren.length / PAGE_SIZE),
  );
  const paginatedChildren = filteredChildren.slice(
    (childrenPage - 1) * PAGE_SIZE,
    childrenPage * PAGE_SIZE,
  );
  useEffect(() => {
    setChildrenPage(1);
  }, [search, archiveTab]);
  useEffect(() => {
    setChildrenPage((page) => Math.min(page, childrenPageCount));
  }, [childrenPageCount]);

  const pendingPageCount = Math.max(
    1,
    Math.ceil(pendingChanges.length / PAGE_SIZE),
  );
  const paginatedPendingChanges = pendingChanges.slice(
    (pendingPage - 1) * PAGE_SIZE,
    pendingPage * PAGE_SIZE,
  );
  useEffect(() => {
    setPendingPage((page) => Math.min(page, pendingPageCount));
  }, [pendingPageCount]);
  useEffect(() => {
    if (showPendingChanges) setPendingPage(1);
  }, [showPendingChanges]);

  // =====================================================
  // AGE
  // =====================================================

  const calculateAge = (birthDate) => {
    if (!birthDate) return "-";

    const birth = new Date(birthDate);
    const today = new Date();

    let years = today.getFullYear() - birth.getFullYear();

    let months = today.getMonth() - birth.getMonth();

    if (months < 0) {
      years--;
      months += 12;
    }

    if (today.getDate() < birth.getDate()) {
      months--;
      if (months < 0) {
        years--;
        months = 11;
      }
    }

    if (years > 0) {
      return `${years}y ${months}m`;
    }

    return `${Math.max(months, 0)}m`;
  };

  if (!user) return null;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* HEADER */}
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-gray-800">
            Child Registration
          </h2>

          <p className="text-gray-500 mt-1">
            Register and Manage child health records in your assigned areas.
          </p>
        </div>

        <div className="rounded-xl border bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            {online ? (
              <Wifi size={19} className="text-green-600" />
            ) : (
              <WifiOff size={19} className="text-amber-600" />
            )}
            <div>
              <p className="font-semibold text-gray-800">
                {online ? "Online" : "Offline — local records available"}
              </p>
              <p className="text-gray-500">
                {pending} pending change(s) · Last downloaded:{" "}
                {cachedAt ? new Date(cachedAt).toLocaleString() : "Never"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPendingChanges(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Clock3 size={16} />
              View pending changes ({pending})
            </button>
            <button
              type="button"
              onClick={synchronize}
              disabled={!online || syncing}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white text-sm disabled:opacity-50"
            >
              <RefreshCw size={16} className={syncing ? "animate-spin" : ""} />
              {syncing ? "Synchronizing..." : "Sync now"}
            </button>
          </div>
        </div>
        {syncError && (
          <p
            role="alert"
            className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800"
          >
            Sync notice: {syncError}. Unsynced changes stay on this device.
            {syncError.includes(
              "pregnancy_child_links_child_health_record_id_fkey",
            ) &&
              " The pregnancy-link database constraint must be updated before retrying Sync now."}
          </p>
        )}
        {!cachedAt && !online && (
          <p className="text-sm text-red-700">
            This account has not downloaded its assigned areas on this device.
            Connect to the internet once before using offline registration.
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={openNewChildModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm"
          >
            <Plus size={17} />
            Register New Child
          </button>
        </div>

        <div className="flex gap-2">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              onClick={() => setArchiveTab(v)}
              className={`rounded-lg border px-4 py-2 ${archiveTab === v ? "bg-teal-600 text-white" : "bg-white"}`}
            >
              {v ? "Archived" : "Active records"} (
              {
                children.filter(
                  (c) => (c.health_record?.is_archived === true) === v,
                ).length
              }
              )
            </button>
          ))}
        </div>
        {/* SEARCH */}
        <div className="relative">
          <Search
            size={19}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />

          <input
            type="text"
            placeholder="Search child, household, or barangay..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="
              w-full
              pl-10 pr-4 py-3
              bg-white
              border border-gray-200
              rounded-xl
              outline-none
              focus:ring-2
              focus:ring-teal-500
            "
          />
        </div>

        {/* TABLE */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-gray-500">
              Loading children...
            </div>
          ) : filteredChildren.length === 0 ? (
            <div className="p-10 text-center">
              <Baby size={45} className="mx-auto text-gray-300" />

              <p className="text-gray-500 mt-3">No children found.</p>

              <p className="text-sm text-gray-400 mt-1">
                Children under 5 years old from your assigned households will
                appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Child
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Age
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Sex
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Household
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Barangay
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Record
                    </th>

                    <th className="text-right px-6 py-4 font-semibold text-gray-600">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {paginatedChildren.map((child) => {
                    const fullName = [
                      child.first_name,
                      child.middle_name,
                      child.last_name,
                    ]
                      .filter(Boolean)
                      .join(" ");

                    const recordExists = !!child.health_record;

                    return (
                      <tr key={child.id} className="hover:bg-gray-50">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-teal-50 flex items-center justify-center">
                              <Baby size={19} className="text-teal-600" />
                            </div>

                            <div>
                              <p className="font-medium text-gray-800">
                                {fullName}
                              </p>

                              <p className="text-xs text-gray-400">
                                {child.birth_date || "-"}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {calculateAge(child.birth_date)}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {child.sex || "-"}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {child.households?.household_code || "-"}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {child.households?.local_areas?.barangays?.name ||
                            "-"}
                        </td>

                        <td className="px-6 py-4">
                          {recordExists ? (
                            <span className="inline-flex px-2.5 py-1 rounded-full bg-green-100 text-green-700 text-xs font-medium">
                              {archiveTab
                                ? authorized.some(
                                    (id) =>
                                      String(id) ===
                                      String(child.health_record.id),
                                  )
                                  ? "IT deletion authorized"
                                  : "Archived"
                                : "Registered"}
                            </span>
                          ) : (
                            <span className="inline-flex px-2.5 py-1 rounded-full bg-yellow-100 text-yellow-700 text-xs font-medium">
                              Not Registered
                            </span>
                          )}
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => openViewModal(child)}
                              title="View"
                              className="p-2 rounded-lg text-teal-600 hover:bg-teal-50"
                            >
                              <Eye size={17} />
                            </button>

                            {archiveTab ? (
                              <>
                                <button
                                  disabled={!online || archiveBusy || syncing}
                                  onClick={() =>
                                    changeArchive(child, "restore")
                                  }
                                  className="text-green-700 disabled:opacity-50"
                                >
                                  <RotateCcw size={17} />
                                  Restore
                                </button>
                                <button
                                  disabled={
                                    !online ||
                                    archiveBusy ||
                                    syncing ||
                                    authorized.some(
                                      (id) =>
                                        String(id) ===
                                        String(child.health_record.id),
                                    )
                                  }
                                  onClick={() =>
                                    changeArchive(child, "authorize")
                                  }
                                  className="text-red-700 disabled:opacity-50"
                                >
                                  <ShieldCheck size={17} />
                                  Authorize IT for Deletion
                                </button>
                              </>
                            ) : recordExists ? (
                              <>
                                <button
                                  onClick={() => openEditModal(child)}
                                  title="Edit"
                                  className="p-2 rounded-lg text-blue-600 hover:bg-blue-50"
                                >
                                  <Edit size={17} />
                                </button>

                                <button
                                  onClick={() =>
                                    changeArchive(child, "archive")
                                  }
                                  disabled={
                                    !online ||
                                    archiveBusy ||
                                    syncing ||
                                    child.health_record._pending
                                  }
                                  title="Archive"
                                  className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                                >
                                  <Archive size={17} />
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => openAddModal(child)}
                                title="Register Child"
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium"
                              >
                                <Plus size={15} />
                                Register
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
        {!loading && filteredChildren.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
            <p className="text-sm text-gray-600">
              Showing {(childrenPage - 1) * PAGE_SIZE + 1}–
              {Math.min(childrenPage * PAGE_SIZE, filteredChildren.length)} of{" "}
              {filteredChildren.length} children
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setChildrenPage((page) => Math.max(1, page - 1))}
                disabled={childrenPage === 1}
                className="rounded-lg border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <span className="min-w-[5rem] text-center text-sm text-gray-600">
                Page {childrenPage} of {childrenPageCount}
              </span>
              <button
                type="button"
                onClick={() =>
                  setChildrenPage((page) =>
                    Math.min(childrenPageCount, page + 1),
                  )
                }
                disabled={childrenPage === childrenPageCount}
                className="rounded-lg border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}

        {showPendingChanges && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-3 sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pending-title"
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between border-b p-5">
                <div>
                  <h3
                    id="pending-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    Pending changes for synchronization
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    These changes are stored on this device and have not yet
                    been confirmed by the server. Unfinished form drafts are
                    separate.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPendingChanges(false)}
                  aria-label="Close pending changes"
                  className="rounded-lg p-2 hover:bg-slate-100"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto p-5">
                {pendingLoading ? (
                  <p className="text-sm text-slate-500">
                    Reading local queue...
                  </p>
                ) : pendingChanges.length === 0 ? (
                  <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
                    No queued child registration changes on this device.
                  </p>
                ) : (
                  paginatedPendingChanges.map((item, index) => {
                    const description = describePendingChange(item);
                    return (
                      <div
                        key={item.uuid ?? item.id ?? index}
                        className="rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-800">
                              {description.title}
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              {description.detail}
                            </p>
                          </div>
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                            Awaiting sync
                          </span>
                        </div>
                        {item.createdAt && (
                          <p className="mt-2 text-xs text-slate-500">
                            Queued: {new Date(item.createdAt).toLocaleString()}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              {pendingChanges.length > PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
                  <p className="text-xs text-slate-500">
                    Showing {(pendingPage - 1) * PAGE_SIZE + 1}–
                    {Math.min(pendingPage * PAGE_SIZE, pendingChanges.length)}{" "}
                    of {pendingChanges.length} pending changes
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingPage((page) => Math.max(1, page - 1))
                      }
                      disabled={pendingPage === 1}
                      className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="text-xs text-slate-600">
                      Page {pendingPage} of {pendingPageCount}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingPage((page) =>
                          Math.min(pendingPageCount, page + 1),
                        )
                      }
                      disabled={pendingPage === pendingPageCount}
                      className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2 border-t p-4">
                <button
                  type="button"
                  onClick={() => void loadPendingChanges()}
                  className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-50"
                >
                  Refresh list
                </button>
                <button
                  type="button"
                  onClick={() => setShowPendingChanges(false)}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================
            ADD / EDIT CHILD HEALTH RECORD
        ===================================================== */}

        {showModal && (
          <div className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-5 overflow-y-auto">
            <div className="mx-auto w-full max-w-5xl bg-white rounded-2xl shadow-2xl my-4">
              {/* HEADER */}
              <div className="flex items-center justify-between px-6 py-5 border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-teal-50 flex items-center justify-center">
                    <Baby size={22} className="text-teal-600" />
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold text-gray-800">
                      {editingRecord
                        ? "Edit Child Health Record"
                        : newChildMode
                          ? "Register Child and Create Household"
                          : "Child Registration"}
                    </h3>

                    <p className="text-sm text-gray-500">
                      Based on the local Child Health Record form.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => void closeAndKeepDraft()}
                  className="p-2 rounded-lg hover:bg-gray-100"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col">
                <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm">
                  <div className="flex items-center gap-2 text-teal-800">
                    <Clock3 size={17} />
                    <span>{draftStatus || "Automatic local draft saving"}</span>
                    {draftSavedAt && (
                      <span className="text-xs text-teal-700">
                        ({new Date(draftSavedAt).toLocaleString()})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={saving || draftBusy}
                    onClick={() => void discardDraft()}
                    className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 disabled:opacity-50"
                  >
                    Discard Draft
                  </button>
                </div>
                {/* =========================================================
      FORM CONTENT
  ========================================================= */}

                <div className="p-5 sm:p-7 space-y-6 bg-gray-50/70">
                  {/* =========================================================
        CHILD PROFILE
    ========================================================= */}

                  <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    {/* Section Header */}
                    <div className="px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-teal-50 to-white">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-100 flex items-center justify-center">
                          <Baby size={20} className="text-teal-600" />
                        </div>

                        <div>
                          <h4 className="font-semibold text-gray-800">
                            Child Registration
                          </h4>

                          <p className="text-xs text-gray-500 mt-0.5">
                            Basic information and initial child assessment
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-5 space-y-5">
                      {newChildMode && (
                        <section className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 space-y-4">
                          <div>
                            <h4 className="font-semibold text-gray-800">
                              Household Selection and Child Resident
                            </h4>
                            <p className="text-sm text-gray-600 mt-1">
                              Choose an existing household or create a new one.
                              New household codes are generated automatically.
                            </p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="flex items-center gap-2 rounded-lg border bg-white p-3 text-sm">
                              <input
                                type="radio"
                                name="household_mode"
                                checked={householdMode === "existing"}
                                onChange={() => {
                                  setHouseholdMode("existing");
                                  setSelectedHouseholdId("");
                                }}
                              />
                              Select Existing Household
                            </label>
                            <label className="flex items-center gap-2 rounded-lg border bg-white p-3 text-sm">
                              <input
                                type="radio"
                                name="household_mode"
                                checked={householdMode === "new"}
                                onChange={() => setHouseholdMode("new")}
                              />
                              Create New Household
                            </label>
                          </div>
                          {householdMode === "existing" ? (
                            <div>
                              <label className="mb-1.5 block text-sm font-medium">
                                Existing Household *
                              </label>
                              <select
                                required
                                value={selectedHouseholdId}
                                onChange={(e) =>
                                  setSelectedHouseholdId(e.target.value)
                                }
                                className="h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm"
                              >
                                <option value="">Select household</option>
                                {availableHouseholds.map((h) => (
                                  <option key={h.id} value={String(h.id)}>
                                    {h.household_code} — {h.household_head}
                                  </option>
                                ))}
                              </select>
                              {householdLoading && (
                                <p className="mt-1 text-xs text-gray-500">
                                  Loading households...
                                </p>
                              )}
                              {!online && (
                                <p className="mt-1 text-xs text-amber-700">
                                  Existing household registration requires
                                  internet.
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Assigned Purok / Sitio *
                                </label>
                                <select
                                  name="local_area_id"
                                  value={newHousehold.local_area_id}
                                  onChange={handleNewHouseholdChange}
                                  required
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                >
                                  <option value="">Select assigned area</option>
                                  {assignedAreas.map((area) => (
                                    <option key={area.id} value={area.id}>
                                      {area.name} ({area.type || "Area"})
                                      {area.barangay_name
                                        ? ` — ${area.barangay_name}`
                                        : ""}
                                    </option>
                                  ))}
                                </select>
                                {assignedAreas.length === 0 && (
                                  <p className="text-xs text-red-600 mt-1">
                                    No active assigned areas found.
                                  </p>
                                )}
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Household Code *
                                </label>
                                <input
                                  name="household_code"
                                  value={newHousehold.household_code}
                                  readOnly
                                  required
                                  placeholder="Generated automatically"
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                />
                              </div>
                              <HeadFields
                                values={newHousehold}
                                onChange={handleNewHouseholdChange}
                              />
                              {[
                                ["address", "Household Address"],
                                ["household_contact", "Household Contact"],
                              ].map(([name, label]) => (
                                <label key={name}>
                                  {label}
                                  <input
                                    name={name}
                                    value={newHousehold[name] || ""}
                                    onChange={handleNewHouseholdChange}
                                    required={name === "household_contact"}
                                    type={
                                      name === "household_contact"
                                        ? "tel"
                                        : "text"
                                    }
                                    inputMode={
                                      name === "household_contact"
                                        ? "numeric"
                                        : undefined
                                    }
                                    maxLength={
                                      name === "household_contact"
                                        ? 11
                                        : undefined
                                    }
                                    placeholder={
                                      name === "household_contact"
                                        ? "09XXXXXXXXX"
                                        : ""
                                    }
                                    className="w-full rounded-lg border p-2"
                                    pattern={
                                      name === "household_contact"
                                        ? "09[0-9]{9}"
                                        : undefined
                                    }
                                  />
                                  {name === "household_contact" && (
                                    <span className="mt-1 block text-xs text-gray-500">
                                      Required for new households. Enter 11
                                      digits starting with 09.
                                    </span>
                                  )}
                                </label>
                              ))}
                            </div>
                          )}
                          <div className="border-t border-teal-100 pt-4">
                            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-3">
                              Child Resident Details
                            </p>
                            <label className="block mb-3">
                              Relationship to household head *
                              <input
                                required
                                name="relationship_to_head"
                                value={newHousehold.relationship_to_head || ""}
                                onChange={handleNewHouseholdChange}
                                className="w-full rounded-lg border p-2"
                              />
                            </label>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  First Name *
                                </label>
                                <input
                                  name="first_name"
                                  value={newHousehold.first_name}
                                  onChange={handleNewHouseholdChange}
                                  required
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Middle Name
                                </label>
                                <input
                                  name="middle_name"
                                  value={newHousehold.middle_name}
                                  onChange={handleNewHouseholdChange}
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Last Name *
                                </label>
                                <input
                                  name="last_name"
                                  value={newHousehold.last_name}
                                  onChange={handleNewHouseholdChange}
                                  required
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Date of Birth *
                                </label>
                                <input
                                  type="date"
                                  name="birth_date"
                                  value={newHousehold.birth_date}
                                  onChange={handleNewHouseholdChange}
                                  required
                                  max={new Date().toISOString().split("T")[0]}
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                                  Sex *
                                </label>
                                <select
                                  name="sex"
                                  value={newHousehold.sex}
                                  onChange={handleNewHouseholdChange}
                                  required
                                  className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm"
                                >
                                  <option value="">Select sex</option>
                                  <option value="Male">Male</option>
                                  <option value="Female">Female</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        </section>
                      )}
                      {/* Registration Details */}

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">
                          Registration Details
                        </p>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {/* Date */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Date of Registration
                            </label>

                            <input
                              type="date"
                              name="date_of_registration"
                              value={form.date_of_registration}
                              onChange={handleChange}
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                            />
                          </div>

                          {/* Document */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Document Record No.
                            </label>

                            <input
                              type="text"
                              name="document_record_no"
                              value={form.document_record_no}
                              onChange={handleChange}
                              placeholder="CHDSPHC-OD-ITR..."
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 placeholder:text-gray-400 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                            />
                          </div>

                          {/* Family Serial */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Family Serial No.
                            </label>

                            <input
                              type="text"
                              name="family_serial_no"
                              value={form.family_serial_no}
                              onChange={handleChange}
                              placeholder="Enter family serial number"
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 placeholder:text-gray-400 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Child Profile */}

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">
                          Child Information
                        </p>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {/* Child Name */}
                          <div className="md:col-span-2">
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Name of Child
                            </label>

                            <div className="relative">
                              <Baby
                                size={17}
                                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-teal-500"
                              />

                              <input
                                type="text"
                                value={form.child_name}
                                readOnly={!newChildMode}
                                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-teal-100 bg-teal-50/50 text-sm font-medium text-gray-800 outline-none"
                              />
                            </div>

                            <p className="text-[11px] text-gray-400 mt-1.5">
                              {newChildMode
                                ? "Automatically filled from the new child resident details above."
                                : "Automatically retrieved from the household resident record."}
                            </p>
                          </div>

                          {/* Sex */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Sex
                            </label>

                            <input
                              type="text"
                              value={form.sex}
                              readOnly={!newChildMode}
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-gray-50 text-sm font-medium text-gray-700 outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Initial Assessment */}

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">
                          Initial Assessment
                        </p>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {/* DOB */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Date of Birth
                            </label>

                            <input
                              type="date"
                              value={form.date_of_birth}
                              readOnly={!newChildMode}
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-600 outline-none"
                            />
                          </div>

                          {/* Weight */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Weight
                              <span className="text-gray-400 font-normal ml-1">
                                (kg)
                              </span>
                            </label>

                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                name="weight_kg"
                                value={form.weight_kg}
                                onChange={handleChange}
                                placeholder="0.00"
                                className="w-full h-11 px-3.5 pr-14 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                              />

                              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-400">
                                kg
                              </span>
                            </div>
                          </div>

                          {/* Height */}
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Height / Length
                              <span className="text-gray-400 font-normal ml-1">
                                (cm)
                              </span>
                            </label>

                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                name="height_cm"
                                value={form.height_cm}
                                onChange={handleChange}
                                placeholder="0.00"
                                className="w-full h-11 px-3.5 pr-14 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                              />

                              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-400">
                                cm
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* MUAC / NBS */}

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                          {/* MUAC */}

                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              MUAC
                              <span className="text-gray-400 font-normal ml-1">
                                (cm)
                              </span>
                            </label>

                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                name="muac_cm"
                                value={form.muac_cm}
                                onChange={handleChange}
                                placeholder="0.00"
                                className="w-full h-11 px-3.5 pr-14 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                              />

                              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-400">
                                cm
                              </span>
                            </div>
                          </div>

                          {/* NBS Date */}

                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              Date NBS Done
                            </label>

                            <input
                              type="date"
                              name="date_nbs_done"
                              value={form.date_nbs_done}
                              onChange={handleChange}
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                            />
                          </div>

                          {/* Result */}

                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1.5">
                              NBS Result
                            </label>

                            <input
                              type="text"
                              name="nbs_result"
                              value={form.nbs_result}
                              onChange={handleChange}
                              placeholder="Enter screening result"
                              className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* =========================================================
        MOTHER / FAMILY
    ========================================================= */}

                  <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-pink-50 to-white">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-pink-100 flex items-center justify-center">
                          <UserRound size={20} className="text-pink-600" />
                        </div>

                        <div>
                          <h4 className="font-semibold text-gray-800">
                            Mother / Family Information
                          </h4>

                          <p className="text-xs text-gray-500 mt-0.5">
                            Maternal information and assessment details
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-5 space-y-5">
                      {(canLink || form.link_pregnancy_id) && (
                        <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 space-y-2">
                          <h4 className="font-semibold text-teal-900">
                            Link mother during registration
                          </h4>
                          <p className="text-sm text-gray-600">
                            Select the completed delivery matching this
                            household and birth date. Confirm the actual mother
                            before saving.
                          </p>
                          {!online && (
                            <p>Connect to the internet to link a mother.</p>
                          )}
                          {motherLoading && <p>Loading eligible mothers...</p>}
                          {motherNotice && (
                            <p role="alert" className="text-red-700">
                              {motherNotice}
                            </p>
                          )}
                          {canLink &&
                            online &&
                            !motherLoading &&
                            !motherNotice &&
                            !motherOptions.length && (
                              <p>
                                No matching completed delivery. Check the
                                household and delivery date.
                              </p>
                            )}
                          <select
                            className="w-full rounded-lg border p-2"
                            value={chosenMother || ""}
                            disabled={
                              !canLink || !online || motherLoading || saving
                            }
                            onChange={(e) => selectMother(e.target.value)}
                          >
                            <option value="">Register without linking</option>
                            {motherOptions.map((m) => (
                              <option key={m.id} value={String(m.id)}>
                                {m.mother_name} — {m.delivery_date}
                              </option>
                            ))}
                          </select>
                          {form.link_pregnancy_id && (
                            <button
                              type="button"
                              disabled={saving}
                              className="text-sm underline"
                              onClick={() => selectMother("")}
                            >
                              Clear mother selection
                            </button>
                          )}
                          {chosenMother && (
                            <p className="text-sm text-teal-800">
                              The mother and child will be linked when you save.
                              Maternal details are verified on the server.
                            </p>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Mother */}

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Name of Mother
                          </label>

                          <input
                            type="text"
                            name="mother_name"
                            value={form.mother_name}
                            onChange={handleChange}
                            placeholder="Enter mother's full name"
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Mother’s LMP
                          </label>
                          <input
                            type="date"
                            name="maternal_lmp"
                            value={form.maternal_lmp ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Gravida (G)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            name="maternal_gravida"
                            value={form.maternal_gravida ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Para (P)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            name="maternal_para"
                            value={form.maternal_para ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Family planning method
                          </label>
                          <input
                            type="text"
                            name="family_planning_method"
                            value={form.family_planning_method ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Number of sisters
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            name="sisters_count"
                            value={form.sisters_count ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Number of brothers
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            name="brothers_count"
                            value={form.brothers_count ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Number of living children
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            name="living_children_count"
                            value={form.living_children_count ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Td1 date
                          </label>
                          <input
                            type="date"
                            name="td1_date"
                            value={form.td1_date ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Td2 date
                          </label>
                          <input
                            type="date"
                            name="td2_date"
                            value={form.td2_date ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Td3 date
                          </label>
                          <input
                            type="date"
                            name="td3_date"
                            value={form.td3_date ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Td4 date
                          </label>
                          <input
                            type="date"
                            name="td4_date"
                            value={form.td4_date ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Td5 date
                          </label>
                          <input
                            type="date"
                            name="td5_date"
                            value={form.td5_date ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Father’s name
                          </label>
                          <input
                            name="father_name"
                            value={form.father_name ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Family PhilHealth number
                          </label>
                          <input
                            name="family_philhealth_no"
                            value={form.family_philhealth_no ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Known allergies
                          </label>
                          <input
                            name="allergies"
                            value={form.allergies ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Family members with cough for two weeks
                          </label>
                          <input
                            name="family_cough_history"
                            value={form.family_cough_history ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Special disease / family history
                          </label>
                          <input
                            name="family_disease_history"
                            value={form.family_disease_history ?? ""}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 text-sm"
                          />
                        </div>
                        {/* TT */}

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            TT Status of Mother
                          </label>

                          <input
                            type="text"
                            name="mother_tt_status"
                            value={form.mother_tt_status}
                            onChange={handleChange}
                            placeholder="Enter TT status"
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            TT Date Given
                          </label>

                          <input
                            type="date"
                            name="tt_date_given"
                            value={form.tt_date_given}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Date Assessed
                          </label>

                          <input
                            type="date"
                            name="tt_date_assessed"
                            value={form.tt_date_assessed}
                            onChange={handleChange}
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          Complete Address
                        </label>

                        <textarea
                          name="complete_address"
                          value={form.complete_address}
                          onChange={handleChange}
                          rows={3}
                          placeholder="Enter complete address"
                          className="w-full px-3.5 py-3 rounded-xl border border-gray-200 bg-white text-sm resize-none outline-none transition focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10"
                        />
                      </div>
                    </div>
                  </section>

                  {/* =========================================================
        REFERRAL
    ========================================================= */}

                  <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-orange-50 to-white">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center">
                          <Activity size={20} className="text-orange-600" />
                        </div>

                        <div>
                          <h4 className="font-semibold text-gray-800">
                            Referral Information
                          </h4>

                          <p className="text-xs text-gray-500 mt-0.5">
                            Record referrals made to other health facilities
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Referred / Done at Other Health Facility
                          </label>

                          <input
                            type="text"
                            name="referred_health_facility"
                            value={form.referred_health_facility}
                            onChange={handleChange}
                            placeholder="Enter health facility"
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-500/10"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">
                            Result
                          </label>

                          <input
                            type="text"
                            name="referral_result"
                            value={form.referral_result}
                            onChange={handleChange}
                            placeholder="Enter referral result"
                            className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-white text-sm outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-500/10"
                          />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* =========================================================
        NEXT STEPS
    ========================================================= */}

                  <div className="rounded-2xl border border-teal-100 bg-gradient-to-r from-teal-50 to-cyan-50 p-5">
                    <div className="flex items-start gap-4">
                      <div className="w-10 h-10 shrink-0 rounded-xl bg-white shadow-sm flex items-center justify-center">
                        <Activity size={19} className="text-teal-600" />
                      </div>

                      <div>
                        <p className="font-semibold text-gray-800">
                          Child Health Record
                        </p>

                        <p className="text-sm text-gray-600 mt-1 leading-relaxed">
                          After registration, you can manage the child's
                          immunization, breastfeeding, complementary feeding,
                          micronutrient supplementation, deworming, and SOAP
                          follow-up records.
                        </p>

                        <div className="flex flex-wrap gap-2 mt-3">
                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            Immunization
                          </span>

                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            Breastfeeding
                          </span>

                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            Complementary Feeding
                          </span>

                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            Micronutrients
                          </span>

                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            Deworming
                          </span>

                          <span className="px-2.5 py-1 rounded-full bg-white text-xs text-gray-600 border border-teal-100">
                            SOAP
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* =========================================================
      STICKY FOOTER
  ========================================================= */}

                <div className="sticky bottom-0 z-10 px-5 sm:px-7 py-4 bg-white/95 backdrop-blur border-t border-gray-200">
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs text-gray-400">
                      Fields marked as required should be completed before
                      saving.
                    </p>

                    <div className="flex justify-end gap-3">
                      <button
                        type="submit"
                        disabled={saving || draftBusy}
                        className="
            inline-flex items-center justify-center gap-2
            px-5 py-2.5
            rounded-xl
            bg-teal-600
            hover:bg-teal-700
            text-white
            text-sm font-semibold
            shadow-sm
            hover:shadow
            transition
            disabled:opacity-50
            disabled:cursor-not-allowed
          "
                      >
                        <Save size={17} />

                        {saving
                          ? "Saving..."
                          : editingRecord
                            ? "Update Record"
                            : "Register Child"}
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================
            VIEW CHILD RECORD
        ===================================================== */}

        {showViewModal && selectedChild && (
          <div className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-5 md:p-8">
            <div className="bg-white w-full h-full max-w-6xl mx-auto rounded-2xl shadow-2xl flex flex-col overflow-hidden">
              {/* HEADER */}

              <div className="flex items-center justify-between px-6 py-5 border-b border-gray-200">
                <div>
                  <h2 className="text-xl font-bold text-gray-800">
                    Child Health Record
                  </h2>

                  <p className="text-sm text-gray-500 mt-1">
                    {[
                      selectedChild.first_name,
                      selectedChild.middle_name,
                      selectedChild.last_name,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </p>
                </div>

                <button
                  onClick={() => setShowViewModal(false)}
                  className="p-2.5 rounded-lg hover:bg-gray-100"
                >
                  <X size={22} />
                </button>
              </div>

              {/* CONTENT */}

              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {!selectedChild.health_record ? (
                  <div className="text-center py-20">
                    <Baby size={50} className="mx-auto text-gray-300" />

                    <p className="text-gray-500 mt-4">
                      This child has not been registered yet.
                    </p>

                    <button
                      onClick={() => {
                        setShowViewModal(false);
                        openAddModal(selectedChild);
                      }}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 text-white rounded-lg"
                    >
                      <Plus size={17} />
                      Register Child
                    </button>
                  </div>
                ) : (
                  <>
                    {/* CHILD */}

                    <div className="border border-gray-200 rounded-xl overflow-hidden">
                      <div className="bg-gray-50 px-5 py-4 border-b border-gray-200">
                        <h3 className="font-semibold text-gray-800">
                          Child Information
                        </h3>
                      </div>

                      <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        <Info
                          label="Child"
                          value={selectedChild.health_record.child_name}
                        />

                        <Info
                          label="Date of Birth"
                          value={selectedChild.health_record.date_of_birth}
                        />

                        <Info
                          label="Sex"
                          value={selectedChild.health_record.sex}
                        />

                        <Info
                          label="Age"
                          value={calculateAge(
                            selectedChild.health_record.date_of_birth,
                          )}
                        />

                        <Info
                          label="Weight"
                          value={
                            selectedChild.health_record.weight_kg
                              ? `${selectedChild.health_record.weight_kg} kg`
                              : "—"
                          }
                        />

                        <Info
                          label="Height / Length"
                          value={
                            selectedChild.health_record.height_cm
                              ? `${selectedChild.health_record.height_cm} cm`
                              : "—"
                          }
                        />

                        <Info
                          label="MUAC"
                          value={
                            selectedChild.health_record.muac_cm
                              ? `${selectedChild.health_record.muac_cm} cm`
                              : "—"
                          }
                        />

                        <Info
                          label="NBS Result"
                          value={selectedChild.health_record.nbs_result || "—"}
                        />
                      </div>
                    </div>

                    {/* MOTHER */}

                    <div className="border border-gray-200 rounded-xl overflow-hidden">
                      <div className="bg-gray-50 px-5 py-4 border-b border-gray-200">
                        <h3 className="font-semibold text-gray-800">
                          Mother / Family Information
                        </h3>
                      </div>

                      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                        <Info
                          label="Mother"
                          value={selectedChild.health_record.mother_name}
                        />

                        <Info
                          label="Mother’s LMP"
                          value={
                            selectedChild.health_record.maternal_lmp ?? "—"
                          }
                        />
                        <Info
                          label="Gravida (G)"
                          value={
                            selectedChild.health_record.maternal_gravida ?? "—"
                          }
                        />
                        <Info
                          label="Para (P)"
                          value={
                            selectedChild.health_record.maternal_para ?? "—"
                          }
                        />
                        <Info
                          label="Family planning method"
                          value={
                            selectedChild.health_record
                              .family_planning_method ?? "—"
                          }
                        />
                        <Info
                          label="Number of sisters"
                          value={
                            selectedChild.health_record.sisters_count ?? "—"
                          }
                        />
                        <Info
                          label="Number of brothers"
                          value={
                            selectedChild.health_record.brothers_count ?? "—"
                          }
                        />
                        <Info
                          label="Number of living children"
                          value={
                            selectedChild.health_record.living_children_count ??
                            "—"
                          }
                        />
                        <Info
                          label="Td1 date"
                          value={selectedChild.health_record.td1_date ?? "—"}
                        />
                        <Info
                          label="Td2 date"
                          value={selectedChild.health_record.td2_date ?? "—"}
                        />
                        <Info
                          label="Td3 date"
                          value={selectedChild.health_record.td3_date ?? "—"}
                        />
                        <Info
                          label="Td4 date"
                          value={selectedChild.health_record.td4_date ?? "—"}
                        />
                        <Info
                          label="Td5 date"
                          value={selectedChild.health_record.td5_date ?? "—"}
                        />
                        {!selectedChild.health_record.is_archived && (
                          <PregnancyLink
                            key={selectedChild.health_record.id}
                            childId={selectedChild.health_record.id}
                            online={online}
                          />
                        )}
                        <Info
                          label="Father’s name"
                          value={selectedChild.health_record.father_name}
                        />
                        <Info
                          label="Family PhilHealth number"
                          value={
                            selectedChild.health_record.family_philhealth_no
                          }
                        />
                        <Info
                          label="Known allergies"
                          value={selectedChild.health_record.allergies}
                        />
                        <Info
                          label="Family members with cough for two weeks"
                          value={
                            selectedChild.health_record.family_cough_history
                          }
                        />
                        <Info
                          label="Special disease / family history"
                          value={
                            selectedChild.health_record.family_disease_history
                          }
                        />
                        <Info
                          label="Mother TT Status"
                          value={selectedChild.health_record.mother_tt_status}
                        />

                        <Info
                          label="TT Date Given"
                          value={selectedChild.health_record.tt_date_given}
                        />

                        <Info
                          label="Date Assessed"
                          value={selectedChild.health_record.tt_date_assessed}
                        />

                        <Info
                          label="Address"
                          value={selectedChild.health_record.complete_address}
                        />
                      </div>
                    </div>

                    {/* REFERRAL */}

                    <div className="border border-gray-200 rounded-xl overflow-hidden">
                      <div className="bg-gray-50 px-5 py-4 border-b border-gray-200">
                        <h3 className="font-semibold text-gray-800">
                          Referral Information
                        </h3>
                      </div>

                      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                        <Info
                          label="Health Facility"
                          value={
                            selectedChild.health_record.referred_health_facility
                          }
                        />

                        <Info
                          label="Result"
                          value={selectedChild.health_record.referral_result}
                        />
                      </div>
                    </div>

                    {/* FORM SECTIONS */}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <RecordSection
                        title="Immunization"
                        value={selectedChild.health_record.immunization}
                      />

                      <RecordSection
                        title="Breastfeeding"
                        value={selectedChild.health_record.breastfeeding}
                      />

                      <RecordSection
                        title="Complementary Feeding"
                        value={
                          selectedChild.health_record.complementary_feeding
                        }
                      />

                      <RecordSection
                        title="Micronutrient Supplementation"
                        value={
                          selectedChild.health_record
                            .micronutrient_supplementation
                        }
                      />

                      <RecordSection
                        title="Deworming"
                        value={selectedChild.health_record.deworming}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

// =====================================================
// SMALL COMPONENTS
// =====================================================

function Info({ label, value }) {
  return (
    <div>
      <p className="text-xs text-gray-500 mb-1">{label}</p>

      <p className="font-medium text-gray-800">{value || "—"}</p>
    </div>
  );
}

function RecordSection({ title, value }) {
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden">
      <div className="bg-gray-50 px-5 py-4 border-b border-gray-200">
        <h3 className="font-semibold text-gray-800">{title}</h3>
      </div>

      <div className="p-5">
        {value && Object.keys(value).length > 0 ? (
          <pre className="text-xs text-gray-600 whitespace-pre-wrap">
            {JSON.stringify(value, null, 2)}
          </pre>
        ) : (
          <p className="text-sm text-gray-400">No records yet.</p>
        )}
      </div>
    </div>
  );
}

export default ChildRegistration;

function PregnancyLink({ childId, online }) {
  const [data, setData] = useState(null),
    [choice, setChoice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function rpc(name, args = {}) {
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token) throw new Error("Sign in again.");
    const result = await supabase.rpc(name, {
      p_token: token,
      p_child_id: childId,
      ...args,
    });
    if (result.error) throw result.error;
    return result.data;
  }
  useEffect(() => {
    let alive = true;
    setData(null);
    setChoice("");
    setError("");
    if (online && !String(childId).startsWith("local:"))
      rpc("mchms_child_pregnancy_options")
        .then((d) => {
          if (alive) {
            setData(d);
            setChoice(String(d.linked_id ?? ""));
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    return () => {
      alive = false;
    };
  }, [childId, online]);
  async function save() {
    if (!choice || busy || !online) return;
    if (
      !window.confirm("Confirm the mother and delivery date match this child?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      await rpc("mchms_link_child_pregnancy", { p_pregnancy_id: choice });
      const d = await rpc("mchms_child_pregnancy_options");
      setData(d);
      setChoice(String(d.linked_id ?? ""));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="md:col-span-2 rounded-xl border p-4 space-y-2">
      <h4 className="font-semibold">Mother-to-newborn relationship</h4>
      <p className="text-xs text-gray-500">
        Match a completed delivery in the same household and on the child's
        birth date. Linking requires internet and a synchronized child record.
      </p>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      {data && (
        <>
          <p className="text-sm">
            {data.linked_id
              ? `Linked pregnancy #${data.linked_id}`
              : "Not linked"}
          </p>
          <select
            className="w-full border rounded-lg p-2"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            disabled={busy}
          >
            <option value="">Select completed pregnancy</option>
            {data.options.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.mother_name} — {p.delivery_date} (#{p.id})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={
              !choice ||
              busy ||
              !online ||
              choice === String(data.linked_id ?? "")
            }
            onClick={save}
            className="bg-emerald-700 text-white rounded-lg px-3 py-2 disabled:opacity-50"
          >
            {busy ? "Saving..." : "Confirm link"}
          </button>
        </>
      )}
      {!online && <p>Connect to the internet to view or change the link.</p>}
    </div>
  );
}
