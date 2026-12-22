import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Baby,
  Syringe,
  Apple,
  Pill,
  ShieldCheck,
  ClipboardList,
  Plus,
  Edit,
  Trash2,
  X,
  Save,
  Search,
  Eye,
  Scale,
  CalendarDays,
  FileText,
  RefreshCw,
  Clock3,
  Wifi,
  WifiOff,
  MessageSquare,
  Send,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import {
  monitoringDraftKey,
  readMonitoringDraft,
  saveMonitoringDraft,
  deleteMonitoringDraft,
} from "../../lib/childMonitoringDrafts";
import {
  cachedMonitoringChildren,
  refreshMonitoringChildren,
  cachedMonitoringRecords,
  refreshMonitoringRecords,
  saveMonitoringLocal,
  deleteMonitoringLocal,
  syncMonitoring,
  pendingMonitoringCount,
} from "../../lib/monitoringOffline";

// Offline-capable, best-effort BNS monitoring audit outbox.
// Logs queue acceptance; confirmed server operations belong in monitoringOffline.js.
const monitoringAuditKey = (userId) => `bns-child-monitoring-audit:${userId}`;
const auditFlushes = new Map();

function enqueueMonitoringAudit(userId, event) {
  if (!userId) return;
  try {
    const storageKey = monitoringAuditKey(userId);
    const entries = JSON.parse(localStorage.getItem(storageKey) || "[]");
    entries.push({
      ...event,
      event_id: crypto.randomUUID(),
      occurred_at: new Date().toISOString(),
    });
    localStorage.setItem(storageKey, JSON.stringify(entries));
  } catch (error) {
    console.warn("Could not queue child monitoring audit:", error);
  }
}

async function flushMonitoringAudit(userId) {
  if (!userId || !navigator.onLine) return;
  const storageKey = monitoringAuditKey(userId);
  if (auditFlushes.has(storageKey)) return auditFlushes.get(storageKey);
  const task = (async () => {
    try {
      while (navigator.onLine) {
        const entries = JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (!entries.length) break;
        const entry = entries[0];
        const { error } = await supabase.from("it_audit_logs").insert({
          actor_id: Number(userId),
          action: entry.action,
          entity_type: entry.entity_type,
          entity_id: entry.entity_id == null ? null : String(entry.entity_id),
          status: entry.status || "success",
          details: {
            module: "BNS Child Monitoring",
            section: entry.section || null,
            child_health_record_id:
              entry.child_health_record_id == null
                ? null
                : String(entry.child_health_record_id),
            event_id: entry.event_id,
            occurred_at: entry.occurred_at,
            source: "client_offline_queue",
          },
        });
        if (error) throw error;
        // Remove only the entry just uploaded, preserving newly queued entries.
        const latest = JSON.parse(localStorage.getItem(storageKey) || "[]");
        localStorage.setItem(
          storageKey,
          JSON.stringify(
            latest.filter((item) => item.event_id !== entry.event_id),
          ),
        );
      }
    } catch (error) {
      console.warn("Child monitoring audit upload pending:", error);
    }
  })();
  auditFlushes.set(storageKey, task);
  try {
    await task;
  } finally {
    auditFlushes.delete(storageKey);
  }
}

/* =========================================================
   STANDARD IMMUNIZATION DROPDOWN OPTIONS
========================================================= */

const VACCINE_OPTIONS = [
  "BCG",
  "Hepatitis B",
  "Pentavalent",
  "OPV",
  "IPV",
  "PCV",
  "MCV",
  "Td",
  "MR",
];

const BCG_SCAR_OPTIONS = ["Yes", "No", "Unknown", "Not applicable"];

const HEPB_TIMING_OPTIONS = [
  "Within 24 hours",
  "After 24 hours",
  "Not applicable",
];

const NEXT_VACCINE_OPTIONS = [
  "Hepatitis B",
  "Pentavalent 1",
  "Pentavalent 2",
  "Pentavalent 3",
  "OPV 1",
  "OPV 2",
  "OPV 3",
  "IPV 1",
  "IPV 2",
  "PCV 1",
  "PCV 2",
  "PCV 3",
  "MCV 1",
  "Td",
  "MR",
];

const emptyForms = {
  newborn: {
    mother_name: "",
    mother_resident_id: "",
    place_of_delivery: "",
    delivery_date: "",
    birth_weight_kg: "",
    nbs_referral: "",
    nbs_referral_date: "",
    delivery_abnormality: "",
    birth_length_cm: "",
    walking_age: "",
    standing_age: "",
    sitting_age: "",
    teething_age: "",
    past_disease: "",
    delivery_attendant: "",
    birth_order: "",
    delivery_type: "",

    home_visit_24hrs_date: "",
    home_visit_1week_date: "",
    home_visit_2_3weeks_date: "",
    home_visit_4_6weeks_date: "",

    family_planning_method: "",

    newborn_screening_done: false,
    newborn_screening_date: "",
    newborn_screening_result: "",

    exclusive_breastfeeding: "",

    remarks: "",
  },
  monitoring: {
    monitoring_date: "",
    weight_kg: "",
    height_cm: "",
    muac_cm: "",
    next_visit_date: "",
  },

  immunization: {
    vaccination_date: "",
    vaccine_name: "",
    hepb_timing: "",
    bcg_scar: "",
    dose: "",
    facility: "",
    next_visit_date: "",
    next_vaccine_name: "",
    remarks: "",
  },

  feeding: {
    record_date: "",
    breastfeeding_status: "",
    complementary_feeding_status: "",
    feeding_notes: "",
    feeding_age_month: "",
  },

  micronutrients: {
    supplementation_date: "",
    supplement_name: "",
    dosage: "",
    status: "",
    remarks: "",
  },

  deworming: {
    deworming_date: "",
    medicine: "",
    dosage: "",
    status: "",
    remarks: "",
  },

  sick: {
    consultation_date: "",
    consultation_type: "Sick child consultation",
    diagnosis: "",
    other_diagnosis: "",
    vitamin_a_given: "No",
    vitamin_a_dosage: "",
    ors_given: "No",
    zinc_given: "No",
    referral: "",
    notes: "",
  },
  followup: {
    followup_date: "",
    subjective: "",
    visit_purpose: "",
    objective: "",
    assessment: "",
    plan: "",
    referral: "",
    remarks: "",
  },
};

const sectionConfig = {
  newborn: {
    title: "Newborn Tracking",
    icon: Baby,
    table: "child_newborn_tracking",
  },

  monitoring: {
    title: "Growth Monitoring",
    icon: Activity,
    table: "child_monitoring",
  },

  immunization: {
    title: "Immunization",
    icon: Syringe,
    table: "child_immunization",
  },

  feeding: {
    title: "Breastfeeding & Complementary Feeding",
    icon: Apple,
    table: "child_feeding",
  },

  micronutrients: {
    title: "Micronutrient Supplementation",
    icon: Pill,
    table: "child_micronutrients",
  },

  deworming: {
    title: "Deworming",
    icon: ShieldCheck,
    table: "child_deworming",
  },

  sick: {
    title: "Sick Child Consultation & Management",
    icon: Activity,
    table: "child_sick_consultations",
  },

  followup: {
    title: "SOAP / Follow-up",
    icon: ClipboardList,
    table: "child_followups",
  },
};

function calculateAge(birthDate) {
  if (!birthDate) return "-";

  const birth = new Date(birthDate);
  const today = new Date();

  let years = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth() - birth.getMonth();

  if (today.getDate() < birth.getDate()) {
    months--;
  }

  if (months < 0) {
    years--;
    months += 12;
  }

  if (years > 0) {
    return `${years} yr${years > 1 ? "s" : ""} ${months} mo`;
  }

  return `${months} mo`;
}

function formatDate(date) {
  if (!date) return "-";

  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function visitStatus(date) {
  if (!date)
    return { label: "Not scheduled", style: "bg-slate-100 text-slate-600" };
  const today = localToday();
  if (date < today)
    return { label: "Missed / overdue", style: "bg-red-100 text-red-700" };
  if (date === today)
    return { label: "Due today", style: "bg-amber-100 text-amber-800" };
  const days = Math.round(
    (new Date(`${date}T12:00:00`) - new Date(`${today}T12:00:00`)) / 86400000,
  );
  if (days <= 7)
    return { label: "Upcoming", style: "bg-blue-100 text-blue-700" };
  return { label: "Scheduled", style: "bg-emerald-100 text-emerald-700" };
}

// Read the existing offline mutation queue without changing its database schema.
function readMonitoringPendingQueue(userId) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open("mchms-bns-child-monitoring-v1");
    request.onerror = () =>
      reject(request.error || new Error("Cannot open offline storage."));
    request.onupgradeneeded = () => {
      // Never create a replacement database/store just to view the queue.
      request.transaction.abort();
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("queue")) {
        db.close();
        reject(new Error("The monitoring offline queue was not found."));
        return;
      }
      const tx = db.transaction("queue", "readonly");
      const query = tx.objectStore("queue").getAll();
      query.onsuccess = () => {
        const own = (query.result || []).filter(
          (item) => String(item.userId) === String(userId),
        );
        resolve(
          own.sort((a, b) =>
            String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
          ),
        );
      };
      query.onerror = () =>
        reject(query.error || new Error("Cannot read queued changes."));
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    };
  });
}

function pendingMonitoringSummary(item) {
  const operation = String(
    item.operation || item.action || item.type || item.kind || "change",
  );
  const section = String(item.section || item.data?.section || "");
  const title = sectionConfig[section]?.title || "Child monitoring";
  const action = /delete|remove/i.test(operation)
    ? "Delete"
    : /update|edit/i.test(operation)
      ? "Update"
      : /create|add|insert/i.test(operation)
        ? "Add"
        : "Pending";
  const childId =
    item.childHealthRecordId ??
    item.child_health_record_id ??
    item.childId ??
    item.data?.child_health_record_id;
  return {
    title: `${action} — ${title}`,
    detail:
      childId != null
        ? `Child health record #${childId}`
        : "Waiting for synchronization",
    operation,
  };
}

function getFullName(resident) {
  return [resident?.first_name, resident?.middle_name, resident?.last_name]
    .filter(Boolean)
    .join(" ");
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
async function verifyVisibleChildren(rows) {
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

async function verifyHealthRecord(id) {
  const { data, error } = await supabase
    .from("child_health_records")
    .select("resident_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Child record unavailable.");
  await verifyResident(data.resident_id);
}

const PAGE_SIZE = 8;

function PaginationControls({ page, setPage, total, pageSize = PAGE_SIZE }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pageCount);
  if (total <= pageSize) return null;
  const start = (current - 1) * pageSize + 1;
  const end = Math.min(current * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-4 py-3">
      <p className="text-xs text-gray-500">
        Showing {start}-{end} of {total} records · Page {current} of {pageCount}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPage((value) => Math.max(1, value - 1))}
          disabled={current <= 1}
          className="rounded-lg border px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
          disabled={current >= pageCount}
          className="rounded-lg border px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

export default function ChildMonitoring() {
  const [user, setUser] = useState(null);

  function audit(
    action,
    section,
    recordId = null,
    status = "success",
    childId = null,
  ) {
    if (!user?.id) return;
    enqueueMonitoringAudit(user.id, {
      action,
      entity_type: section
        ? sectionConfig[section]?.table || "child_health_records"
        : "child_health_records",
      entity_id:
        recordId ?? childId ?? selectedChild?.health_record?.id ?? null,
      child_health_record_id:
        childId ?? selectedChild?.health_record?.id ?? null,
      section,
      status,
    });
    if (navigator.onLine) void flushMonitoringAudit(user.id);
  }

  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [childrenPage, setChildrenPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);

  const [selectedChild, setSelectedChild] = useState(null);
  const [gradeLevel, setGradeLevel] = useState("");
  const [gradeSaving, setGradeSaving] = useState(false);
  const [gradeLoading, setGradeLoading] = useState(false);
  const [gradeError, setGradeError] = useState("");
  const [gradeNotice, setGradeNotice] = useState("");
  const [motherCandidates, setMotherCandidates] = useState([]);
  const [showChildModal, setShowChildModal] = useState(false);

  const [activeSection, setActiveSection] = useState("monitoring");

  const [records, setRecords] = useState({
    newborn: [],
    monitoring: [],
    immunization: [],
    feeding: [],
    micronutrients: [],
    deworming: [],
    followup: [],
    sick: [],
  });

  const [loadingRecords, setLoadingRecords] = useState(false);
  // Read-only child mortality records entered through the Midwife workflow.
  const [childDeathRecords, setChildDeathRecords] = useState([]);
  const [childDeathLoading, setChildDeathLoading] = useState(false);
  const [childDeathError, setChildDeathError] = useState("");
  // Manual child SMS: server validates BNS assignment and latest synced appointment.
  const [childSmsLogs, setChildSmsLogs] = useState([]);
  const [childSmsLoading, setChildSmsLoading] = useState(false);
  const [childSmsError, setChildSmsError] = useState("");
  const [childSmsSuccess, setChildSmsSuccess] = useState("");
  const [childSmsMobile, setChildSmsMobile] = useState(false);
  const [childSmsVerified, setChildSmsVerified] = useState(false);
  const [childSmsTarget, setChildSmsTarget] = useState(null);
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [childSmsSending, setChildSmsSending] = useState(false);
  const smsRequestRef = useRef(0);

  async function invokeChildSms(body) {
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token) throw new Error("Please log in again to use SMS reminders.");
    const { data, error } = await supabase.functions.invoke("mchms-child-sms", {
      headers: { "x-mchms-session": token },
      body,
    });
    if (error) {
      let message = error.message || "SMS request failed";
      try {
        const details = await error.context?.json?.();
        message = details?.error || details?.message || message;
      } catch (_) {
        /* Response may not contain JSON. */
      }
      throw new Error(message);
    }
    if (!data?.success) throw new Error(data?.error || "SMS request failed");
    return data;
  }

  async function fetchChildSmsHistory(child) {
    const id = child?.health_record?.id;
    if (!id || !navigator.onLine) return;
    const requestId = ++smsRequestRef.current;
    setChildSmsLoading(true);
    setChildSmsError("");
    setChildSmsVerified(false);
    try {
      await verifyHealthRecord(id);
      const data = await invokeChildSms({
        action: "history",
        child_health_record_id: id,
      });
      if (requestId !== smsRequestRef.current) return;
      setChildSmsLogs(data.logs || []);
      setChildSmsMobile(Boolean(data.has_household_mobile));
      setChildSmsVerified(true);
    } catch (err) {
      if (requestId === smsRequestRef.current)
        setChildSmsError(err.message || "SMS history unavailable");
    } finally {
      if (requestId === smsRequestRef.current) setChildSmsLoading(false);
    }
  }

  function latestChildAppointment(section) {
    const visitField =
      section === "growth" ? "monitoring_date" : "vaccination_date";
    const list =
      records[section === "growth" ? "monitoring" : "immunization"] || [];
    const latest = [...list]
      .filter((r) => r[visitField] && !String(r.id).startsWith("local"))
      .sort(
        (a, b) =>
          String(b[visitField]).localeCompare(String(a[visitField])) ||
          Number(b.id) - Number(a.id),
      )[0];
    if (!latest?.next_visit_date) return null;
    return {
      ...latest,
      type: section,
      dueDate: String(latest.next_visit_date).slice(0, 10),
    };
  }

  function smsStatusFor(appointment) {
    if (!appointment) return "No appointment scheduled";
    const log = childSmsLogs.find(
      (l) =>
        l.reminder_type === appointment.type &&
        String(l.source_record_id) === String(appointment.id) &&
        String(l.scheduled_date).slice(0, 10) === appointment.dueDate,
    );
    if (log?.status === "sent") return "SMS sent";
    if (log?.status === "pending") return "SMS pending";
    if (log?.status === "failed") return "Previous SMS attempt failed";
    if (!online || !childSmsVerified) return "SMS status unavailable";
    return "Not sent";
  }

  async function sendChildSms() {
    if (
      !childSmsTarget ||
      !selectedChild?.health_record?.id ||
      !guardianConfirmed ||
      childSmsSending
    )
      return;
    setChildSmsSending(true);
    setChildSmsError("");
    setChildSmsSuccess("");
    try {
      await verifyHealthRecord(selectedChild.health_record.id);
      const data = await invokeChildSms({
        action: "send",
        child_health_record_id: selectedChild.health_record.id,
        reminder_type: childSmsTarget.type,
        source_record_id: Number(childSmsTarget.id),
        guardian_confirmed: true,
      });
      setChildSmsTarget(null);
      setGuardianConfirmed(false);
      setChildSmsSuccess(data.message || "SMS sent.");
      await fetchChildSmsHistory(selectedChild);
    } catch (err) {
      await fetchChildSmsHistory(selectedChild);
      setChildSmsError(err.message || "Unable to send SMS");
    } finally {
      setChildSmsSending(false);
    }
  }

  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);

  const [form, setForm] = useState(emptyForms.monitoring);
  const [saving, setSaving] = useState(false);
  const [draftKey, setDraftKey] = useState(null);
  const [draftStatus, setDraftStatus] = useState("");
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const draftTimer = useRef(null);
  const draftEpoch = useRef(0);
  const draftQueue = useRef(Promise.resolve());
  const draftFormRef = useRef(form);
  const draftKeyRef = useRef(null);
  const draftSavingRef = useRef(false);

  function enqueueDraft(operation) {
    const next = draftQueue.current.catch(() => {}).then(operation);
    draftQueue.current = next.catch(() => {});
    return next;
  }

  function stopDraftTimer() {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = null;
  }

  function resetDraftState() {
    stopDraftTimer();
    draftEpoch.current += 1;
    draftKeyRef.current = null;
    setDraftKey(null);
    setDraftStatus("");
    setDraftSavedAt(null);
  }

  async function prepareMonitoringDraft(section, record, initialForm) {
    if (
      !user?.id ||
      !selectedChild?.health_record?.id ||
      draftSavingRef.current
    )
      return false;
    draftSavingRef.current = true;
    setDraftBusy(true);
    stopDraftTimer();
    const epoch = ++draftEpoch.current;
    const key = monitoringDraftKey(
      user.id,
      selectedChild.health_record.id,
      section,
      record?.id ?? "new",
    );
    try {
      await draftQueue.current;
      const existing = await readMonitoringDraft(key);
      let values = { ...initialForm };
      if (existing?.data) {
        const restore = window.confirm(
          `An unfinished ${sectionConfig[section].title} draft was found (saved ${new Date(existing.savedAt).toLocaleString()}).\n\nOK: Restore draft\nCancel: Start fresh`,
        );
        if (restore) {
          values = { ...values, ...existing.data };
          setDraftSavedAt(existing.savedAt);
          setDraftStatus("Previous draft restored");
        } else {
          await enqueueDraft(() => deleteMonitoringDraft(key));
          setDraftSavedAt(null);
          setDraftStatus("Automatic draft saving enabled");
        }
      } else {
        setDraftSavedAt(null);
        setDraftStatus("Automatic draft saving enabled");
      }
      if (epoch !== draftEpoch.current) return false;
      draftFormRef.current = values;
      draftKeyRef.current = key;
      setDraftKey(key);
      setForm(values);
      setActiveSection(section);
      setEditingRecord(record);
      setShowForm(true);
      return true;
    } catch (error) {
      alert(`Unable to access local draft storage: ${error.message}`);
      return false;
    } finally {
      draftSavingRef.current = false;
      setDraftBusy(false);
    }
  }

  useEffect(() => {
    if (!showForm || !draftKey || !user?.id || draftSavingRef.current) return;
    const epoch = draftEpoch.current;
    const values = { ...form };
    stopDraftTimer();
    setDraftStatus("Saving draft...");
    draftTimer.current = setTimeout(async () => {
      if (
        epoch !== draftEpoch.current ||
        draftKeyRef.current !== draftKey ||
        draftSavingRef.current
      )
        return;
      try {
        const savedAt = await enqueueDraft(() =>
          saveMonitoringDraft(user.id, draftKey, values),
        );
        if (epoch === draftEpoch.current && draftKeyRef.current === draftKey) {
          setDraftSavedAt(savedAt);
          setDraftStatus("Draft saved on this device");
        }
      } catch (error) {
        if (epoch === draftEpoch.current)
          setDraftStatus(`Draft save failed: ${error.message}`);
      }
    }, 600);
    return stopDraftTimer;
  }, [form, showForm, draftKey, user?.id]);

  async function saveDraftAndClose() {
    if (draftSavingRef.current || saving) return;
    draftSavingRef.current = true;
    setDraftBusy(true);
    stopDraftTimer();
    try {
      if (draftKeyRef.current) {
        const savedAt = await enqueueDraft(() =>
          saveMonitoringDraft(
            user.id,
            draftKeyRef.current,
            draftFormRef.current,
          ),
        );
        setDraftSavedAt(savedAt);
      }
      audit(
        "bns_child_monitoring_draft_saved",
        activeSection,
        editingRecord?.id,
      );
      resetDraftState();
      setShowForm(false);
      setEditingRecord(null);
    } catch (error) {
      alert(`Could not save draft: ${error.message}`);
    } finally {
      draftSavingRef.current = false;
      setDraftBusy(false);
    }
  }

  async function discardDraft() {
    if (
      draftSavingRef.current ||
      saving ||
      !window.confirm("Discard this unfinished monitoring form?")
    )
      return;
    draftSavingRef.current = true;
    setDraftBusy(true);
    stopDraftTimer();
    try {
      await enqueueDraft(() => deleteMonitoringDraft(draftKeyRef.current));
      audit(
        "bns_child_monitoring_draft_discarded",
        activeSection,
        editingRecord?.id,
      );
      resetDraftState();
      setShowForm(false);
      setEditingRecord(null);
    } catch (error) {
      alert(`Could not discard draft: ${error.message}`);
    } finally {
      draftSavingRef.current = false;
      setDraftBusy(false);
    }
  }

  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [showPendingChanges, setShowPendingChanges] = useState(false);
  const [pendingChanges, setPendingChanges] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");
  async function updatePending() {
    if (user?.id) setPending(await pendingMonitoringCount(user.id));
  }
  async function loadPendingChanges() {
    if (!user?.id) return;
    setPendingLoading(true);
    setPendingError("");
    try {
      setPendingChanges(await readMonitoringPendingQueue(user.id));
    } catch (error) {
      setPendingError(error.message || "Could not read pending changes.");
    } finally {
      setPendingLoading(false);
    }
  }
  useEffect(() => {
    if (showPendingChanges) void loadPendingChanges();
  }, [showPendingChanges, pending, user?.id]);

  async function runSync() {
    if (!user?.id || !navigator.onLine) return;
    setSyncing(true);
    setSyncError("");
    try {
      if (await pendingMonitoringCount(user.id)) {
        for (const item of await readMonitoringPendingQueue(user.id)) {
          const id =
            item.childHealthRecordId ??
            item.child_health_record_id ??
            item.childId ??
            item.data?.child_health_record_id;
          if (!id)
            throw new Error(
              "Pending monitoring target cannot be verified. Contact IT.",
            );
          await verifyHealthRecord(id);
        }
      }
      const result = await syncMonitoring(user.id);
      await flushMonitoringAudit(user.id);
      if (result.error) setSyncError(result.error);
      if (!result.error) {
        await fetchChildren();
      }
    } catch (e) {
      setSyncError(e.message);
      audit("bns_child_monitoring_sync_failed", null, null, "failed");
    } finally {
      await updatePending();
      setSyncing(false);
    }
  }
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  useEffect(() => {
    if (online && user?.id) runSync();
    if (online && showChildModal && selectedChild) {
      void fetchChildDeathRecords(selectedChild);
    }
  }, [
    online,
    user?.id,
    showChildModal,
    selectedChild?.id,
    selectedChild?.health_record?.id,
  ]);

  useEffect(() => {
    const storedUser = localStorage.getItem("user");

    if (storedUser) {
      const parsedUser = JSON.parse(storedUser);
      setUser(parsedUser);
    }
  }, []);

  useEffect(() => {
    if (user?.id) {
      fetchChildren();
    }
  }, [user]);

  async function fetchChildren() {
    if (!user?.id) return;
    try {
      setLoading(true);
      setChildren([]);
      if (!navigator.onLine)
        setChildren(
          await verifyVisibleChildren(await cachedMonitoringChildren(user.id)),
        );
      if (navigator.onLine) {
        try {
          setChildren(
            await verifyVisibleChildren(
              await refreshMonitoringChildren(user.id),
            ),
          );
        } catch (error) {
          setChildren([]);
          setSyncError(error.message);
        }
      }
      await updatePending();
    } catch (error) {
      console.error("Child cache error:", error);
      setSyncError(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function fetchChildDeathRecords(child) {
    const residentId = child?.id;
    const childHealthRecordId = child?.health_record?.id;
    setChildDeathRecords([]);
    setChildDeathError("");
    if (!residentId || !childHealthRecordId) return;
    if (!navigator.onLine) {
      setChildDeathError(
        "Connect to the internet to view the child's death record.",
      );
      return;
    }
    setChildDeathLoading(true);
    try {
      await verifyHealthRecord(childHealthRecordId);
      const { data, error } = await supabase
        .from("mortality_records")
        .select(
          "id,resident_id,child_health_record_id,deceased_name,sex,date_of_birth,date_of_death,age_at_death_years,death_category,cause_of_death,place_of_death,source_of_information,remarks,verification_status,recorded_at,verified_at",
        )
        .eq("resident_id", residentId)
        .eq("child_health_record_id", childHealthRecordId)
        .eq("death_category", "child")
        .order("date_of_death", { ascending: false });
      if (error) throw error;
      setChildDeathRecords(data || []);
    } catch (error) {
      setChildDeathError(
        error.message || "Unable to load the child's death record.",
      );
    } finally {
      setChildDeathLoading(false);
    }
  }

  async function fetchChildRecords(child) {
    if (!child?.health_record?.id || !user?.id) return;
    try {
      setLoadingRecords(true);
      const id = child.health_record.id;
      if (navigator.onLine) await verifyHealthRecord(id);
      else if (!activeChild(child))
        throw new Error("Archive status unavailable.");
      setRecords(await cachedMonitoringRecords(user.id, id));
      if (navigator.onLine) {
        try {
          setRecords(await refreshMonitoringRecords(user.id, id));
        } catch (error) {
          console.warn("Using cached monitoring records:", error);
        }
        // C4 sick-child consultations are stored in their own clinical table.
        const { data: sickRows, error: sickError } = await supabase
          .from("child_sick_consultations")
          .select("*")
          .eq("child_health_record_id", id)
          .order("consultation_date", { ascending: false });
        if (sickError) throw sickError;
        setRecords((current) => ({ ...current, sick: sickRows || [] }));
      } else {
        setRecords((current) => ({ ...current, sick: [] }));
      }
    } catch (error) {
      console.error("Monitoring cache error:", error);
      setSyncError(error.message);
    } finally {
      setLoadingRecords(false);
    }
  }

  async function loadChildGrade(child) {
    const healthRecordId = child?.health_record?.id;
    setGradeError("");
    setGradeNotice("");
    setGradeLevel(child?.health_record?.grade_level || "");
    if (!healthRecordId || !navigator.onLine) return;
    setGradeLoading(true);
    try {
      const { data, error } = await supabase
        .from("child_health_records")
        .select("id,grade_level")
        .eq("id", healthRecordId)
        .maybeSingle();
      if (error) throw error;
      const savedGrade = data?.grade_level || "";
      setGradeLevel(savedGrade);
      setSelectedChild((current) =>
        current && String(current.health_record?.id) === String(healthRecordId)
          ? {
              ...current,
              health_record: {
                ...current.health_record,
                grade_level: savedGrade,
              },
            }
          : current,
      );
    } catch (error) {
      setGradeError(error.message || "Could not load the child's grade level.");
    } finally {
      setGradeLoading(false);
    }
  }

  async function saveChildGrade() {
    const healthRecordId = selectedChild?.health_record?.id;
    if (!healthRecordId || gradeSaving) return;
    if (!navigator.onLine) {
      setGradeError(
        "An internet connection is required to save the child's grade level.",
      );
      return;
    }
    setGradeSaving(true);
    setGradeError("");
    setGradeNotice("");
    try {
      const { data, error } = await supabase
        .from("child_health_records")
        .update({
          grade_level: gradeLevel || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", healthRecordId)
        .select("id,grade_level")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error(
          "The child profile was not updated. Check your access permissions.",
        );
      const savedGrade = data.grade_level || "";
      setGradeLevel(savedGrade);
      setSelectedChild((current) =>
        current && String(current.health_record?.id) === String(healthRecordId)
          ? {
              ...current,
              health_record: {
                ...current.health_record,
                grade_level: savedGrade,
              },
            }
          : current,
      );
      setChildren((current) =>
        current.map((child) =>
          String(child.health_record?.id) === String(healthRecordId)
            ? {
                ...child,
                health_record: {
                  ...child.health_record,
                  grade_level: savedGrade,
                },
              }
            : child,
        ),
      );
      setGradeNotice("Grade level saved to the child's profile.");
      audit(
        "bns_child_grade_level_updated",
        null,
        healthRecordId,
        "success",
        healthRecordId,
      );
    } catch (error) {
      setGradeError(error.message || "Unable to save the child's grade level.");
      audit(
        "bns_child_grade_level_update_failed",
        null,
        healthRecordId,
        "failed",
        healthRecordId,
      );
    } finally {
      setGradeSaving(false);
    }
  }

  function openChild(child) {
    if (!activeChild(child)) return;
    if (!child.health_record) {
      alert(
        "This child has not been registered yet. Please register the child first.",
      );
      return;
    }

    audit(
      "bns_child_monitoring_viewed",
      null,
      child.health_record.id,
      "success",
      child.health_record.id,
    );
    setSelectedChild(child);
    setGradeLevel(child.health_record?.grade_level || "");
    setGradeError("");
    setGradeNotice("");
    if (navigator.onLine) void loadChildGrade(child);
    ++smsRequestRef.current;
    setChildSmsLogs([]);
    setChildSmsError("");
    setChildSmsSuccess("");
    setChildSmsVerified(false);
    setChildSmsTarget(null);
    if (navigator.onLine) void fetchChildSmsHistory(child);
    setActiveSection("monitoring");
    setShowChildModal(true);

    fetchChildRecords(child);
    void fetchChildDeathRecords(child);
  }

  function closeChildModal() {
    if (showForm) {
      void saveDraftAndClose();
      return;
    }
    ++smsRequestRef.current;
    setShowChildModal(false);
    setSelectedChild(null);
    setGradeLevel("");
    setGradeError("");
    setGradeNotice("");
    setEditingRecord(null);
  }

  async function loadMotherCandidates(child) {
    setMotherCandidates([]);
    if (!navigator.onLine || !child?.id) return [];
    const { data: childResident, error: childResidentError } = await supabase
      .from("residents")
      .select("household_id")
      .eq("id", child.id)
      .maybeSingle();
    if (childResidentError) throw childResidentError;
    if (!childResident?.household_id) return [];
    const { data: mothers, error: mothersError } = await supabase
      .from("residents")
      .select("id, first_name, middle_name, last_name, birth_date")
      .eq("household_id", childResident.household_id)
      .eq("sex", "Female")
      .eq("is_archived", false)
      .order("last_name", { ascending: true });
    if (mothersError) throw mothersError;
    const rows = mothers || [];
    setMotherCandidates(rows);
    return rows;
  }

  async function openAddForm(section) {
    const record = section === "newborn" ? records.newborn?.[0] || null : null;
    const initial = { ...emptyForms[section] };
    if (section === "newborn") {
      initial.mother_name = selectedChild?.health_record?.mother_name || "";
      initial.mother_resident_id =
        records.newborn?.[0]?.mother_resident_id || "";
      if (navigator.onLine) await loadMotherCandidates(selectedChild);
      if (navigator.onLine && selectedChild?.health_record?.id) {
        const { data: healthRecord, error } = await supabase
          .from("child_health_records")
          .select("mother_name")
          .eq("id", selectedChild.health_record.id)
          .maybeSingle();
        if (error) throw error;
        initial.mother_name = healthRecord?.mother_name || initial.mother_name;
      }
    }
    if (record)
      Object.keys(initial).forEach((field) => {
        initial[field] =
          field === "exclusive_breastfeeding"
            ? record[field] == null
              ? ""
              : record[field] === true
                ? "Yes"
                : record[field] === false
                  ? "No"
                  : record[field]
            : (record[field] ?? initial[field]);
      });
    await prepareMonitoringDraft(section, record, initial);
  }

  async function openEditForm(section, record) {
    const initial = { ...emptyForms[section] };
    if (section === "newborn") {
      initial.mother_name = selectedChild?.health_record?.mother_name || "";
      initial.mother_resident_id = record?.mother_resident_id || "";
      if (navigator.onLine) await loadMotherCandidates(selectedChild);
      if (navigator.onLine && selectedChild?.health_record?.id) {
        const { data: healthRecord, error } = await supabase
          .from("child_health_records")
          .select("mother_name")
          .eq("id", selectedChild.health_record.id)
          .maybeSingle();
        if (error) throw error;
        initial.mother_name = healthRecord?.mother_name || initial.mother_name;
      }
    }
    Object.keys(initial).forEach((field) => {
      initial[field] =
        field === "exclusive_breastfeeding"
          ? record[field] == null
            ? ""
            : record[field] === true
              ? "Yes"
              : record[field] === false
                ? "No"
                : record[field]
          : (record[field] ?? initial[field]);
    });
    await prepareMonitoringDraft(section, record, initial);
  }

  function closeForm() {
    void saveDraftAndClose();
  }

  function handleInputChange(e) {
    const { name, value } = e.target;

    const next = {
      ...draftFormRef.current,
      [name]: value,
    };

    // Automatically reset dose when vaccine changes.
    if (name === "vaccine_name") {
      next.dose = "";
    }

    // Preserve existing mother selection functionality.
    if (name === "mother_resident_id") {
      const mother = motherCandidates.find(
        (row) => String(row.id) === String(value),
      );

      if (mother) {
        next.mother_name = [
          mother.first_name,
          mother.middle_name,
          mother.last_name,
        ]
          .filter(Boolean)
          .join(" ");
      }
    }

    draftFormRef.current = next;
    setForm(next);
  }

  async function handleSave() {
    if (!selectedChild?.health_record?.id) {
      alert("Child registration record not found.");
      return;
    }

    if (draftSavingRef.current || saving) return;
    draftSavingRef.current = true;
    stopDraftTimer();
    try {
      setSaving(true);

      const childHealthRecordId = selectedChild.health_record.id;
      if (
        !children.some(
          (c) => String(c.id) === String(selectedChild.id) && activeChild(c),
        )
      )
        throw new Error("Child no longer available for monitoring.");
      if (navigator.onLine) await verifyHealthRecord(childHealthRecordId);

      let table = sectionConfig[activeSection].table;
      let data = {};
      // =========================================================
      // NEWBORN TRACKING
      // =========================================================
      if (activeSection === "newborn") {
        data = {
          child_health_record_id: childHealthRecordId,
          mother_resident_id: form.mother_resident_id || null,

          place_of_delivery: form.place_of_delivery.trim() || null,
          nbs_referral: String(form.nbs_referral ?? "").trim() || null,
          nbs_referral_date:
            String(form.nbs_referral_date ?? "").trim() || null,
          delivery_abnormality:
            String(form.delivery_abnormality ?? "").trim() || null,
          birth_length_cm:
            form.birth_length_cm === "" || form.birth_length_cm == null
              ? null
              : Number(form.birth_length_cm),
          walking_age: String(form.walking_age ?? "").trim() || null,
          standing_age: String(form.standing_age ?? "").trim() || null,
          sitting_age: String(form.sitting_age ?? "").trim() || null,
          teething_age: String(form.teething_age ?? "").trim() || null,
          past_disease: String(form.past_disease ?? "").trim() || null,
          delivery_attendant:
            String(form.delivery_attendant ?? "").trim() || null,
          birth_order: String(form.birth_order ?? "").trim() || null,
          delivery_type: String(form.delivery_type ?? "").trim() || null,

          delivery_date: form.delivery_date || null,

          birth_weight_kg: form.birth_weight_kg
            ? Number(form.birth_weight_kg)
            : null,

          home_visit_24hrs_date: form.home_visit_24hrs_date || null,

          home_visit_1week_date: form.home_visit_1week_date || null,

          home_visit_2_3weeks_date: form.home_visit_2_3weeks_date || null,

          home_visit_4_6weeks_date: form.home_visit_4_6weeks_date || null,

          family_planning_method: form.family_planning_method.trim() || null,

          newborn_screening_done: Boolean(form.newborn_screening_done),

          newborn_screening_date: form.newborn_screening_date || null,

          newborn_screening_result:
            form.newborn_screening_result.trim() || null,

          exclusive_breastfeeding:
            form.exclusive_breastfeeding === ""
              ? null
              : form.exclusive_breastfeeding === "Yes",

          remarks: form.remarks.trim() || null,

          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }
      // =========================================================
      // GROWTH MONITORING
      // =========================================================
      if (activeSection === "monitoring") {
        if (!form.monitoring_date) {
          alert("Please enter the monitoring date.");
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          monitoring_date: form.monitoring_date,
          weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
          height_cm: form.height_cm ? Number(form.height_cm) : null,
          muac_cm: form.muac_cm ? Number(form.muac_cm) : null,
          next_visit_date: form.next_visit_date || null,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // =========================================================
      // IMMUNIZATION
      // =========================================================
      if (activeSection === "immunization") {
        if (!form.vaccination_date) {
          alert("Please enter the vaccination date.");
          return;
        }

        if (!form.vaccine_name) {
          alert("Please select a vaccine name.");
          return;
        }

        if (!String(form.dose ?? "").trim()) {
          alert("Please enter the vaccine dose.");
          return;
        }

        if (
          form.next_visit_date &&
          form.next_visit_date < form.vaccination_date
        ) {
          alert(
            "The next immunization visit cannot be before the recorded vaccination date.",
          );
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          vaccination_date: form.vaccination_date,
          vaccine_name: form.vaccine_name.trim() || null,
          hepb_timing: String(form.hepb_timing ?? "").trim() || null,
          bcg_scar: String(form.bcg_scar ?? "").trim() || null,
          dose: form.dose.trim() || null,
          facility: form.facility.trim() || null,
          next_visit_date: form.next_visit_date || null,
          next_vaccine_name: form.next_vaccine_name.trim() || null,
          remarks: form.remarks.trim() || null,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // =========================================================
      // FEEDING
      // =========================================================
      if (activeSection === "feeding") {
        if (!form.record_date) {
          alert("Please enter the record date.");
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          record_date: form.record_date,
          breastfeeding_status: form.breastfeeding_status.trim() || null,
          complementary_feeding_status:
            form.complementary_feeding_status.trim() || null,
          feeding_notes: form.feeding_notes.trim() || null,
          feeding_age_month:
            form.feeding_age_month === "" || form.feeding_age_month == null
              ? null
              : Number(form.feeding_age_month),
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // =========================================================
      // MICRONUTRIENTS
      // =========================================================
      if (activeSection === "micronutrients") {
        if (!form.supplementation_date) {
          alert("Please enter the supplementation date.");
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          supplementation_date: form.supplementation_date,
          supplement_name: form.supplement_name.trim() || null,
          dosage: form.dosage.trim() || null,
          status: form.status.trim() || null,
          remarks: form.remarks.trim() || null,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // =========================================================
      // DEWORMING
      // =========================================================
      if (activeSection === "deworming") {
        if (!form.deworming_date) {
          alert("Please enter the deworming date.");
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          deworming_date: form.deworming_date,
          medicine: form.medicine.trim() || null,
          dosage: form.dosage.trim() || null,
          status: form.status.trim() || null,
          remarks: form.remarks.trim() || null,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // =========================================================
      // SOAP / FOLLOW-UP
      // =========================================================
      if (activeSection === "sick") {
        if (!navigator.onLine) {
          throw new Error(
            "Sick-child consultation records require an internet connection. Other monitoring sections remain available offline.",
          );
        }
        if (!form.consultation_date || !form.diagnosis) {
          throw new Error("Please enter the consultation date and diagnosis.");
        }
        data = {
          child_health_record_id: childHealthRecordId,
          consultation_date: form.consultation_date,
          consultation_type: "Sick child consultation",
          diagnosis: form.diagnosis,
          other_diagnosis:
            form.diagnosis === "Other"
              ? form.other_diagnosis.trim() || null
              : null,
          vitamin_a_given: form.vitamin_a_given === "Yes",
          vitamin_a_dosage: form.vitamin_a_dosage.trim() || null,
          ors_given: form.ors_given === "Yes",
          zinc_given: form.zinc_given === "Yes",
          referral: form.referral.trim() || null,
          notes: form.notes.trim() || null,
          created_by: Number(user.id),
          updated_at: new Date().toISOString(),
        };
      }

      if (activeSection === "followup") {
        if (!form.followup_date) {
          alert("Please enter the follow-up date.");
          return;
        }

        data = {
          child_health_record_id: childHealthRecordId,
          followup_date: form.followup_date,
          subjective: form.subjective.trim() || null,
          visit_purpose: String(form.visit_purpose ?? "").trim() || null,
          objective: form.objective.trim() || null,
          assessment: form.assessment.trim() || null,
          plan: form.plan.trim() || null,
          referral: form.referral.trim() || null,
          remarks: form.remarks.trim() || null,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        };
      }

      // Mother name belongs to the child registration record, not the newborn
      // tracking table. Keep the update separate so no unsupported column is
      // sent to child_newborn_tracking.
      if (activeSection === "newborn") {
        const motherName = String(form.mother_name ?? "").trim();
        const existingMotherName = String(
          selectedChild?.health_record?.mother_name ?? "",
        ).trim();
        if (!navigator.onLine) {
          if (motherName !== existingMotherName) {
            throw new Error(
              "An internet connection is required to save a new or changed mother's name. Please reconnect and save the Newborn Tracking record again.",
            );
          }
        } else {
          const { error: motherNameError } = await supabase
            .from("child_health_records")
            .update({
              mother_name: motherName || null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", childHealthRecordId);
          if (motherNameError) throw motherNameError;
          setSelectedChild((current) =>
            current
              ? {
                  ...current,
                  health_record: {
                    ...current.health_record,
                    mother_name: motherName || null,
                  },
                }
              : current,
          );
        }
      }

      const wasEditing = Boolean(editingRecord?.id);
      if (activeSection === "sick") {
        const query = editingRecord?.id
          ? supabase
              .from("child_sick_consultations")
              .update(data)
              .eq("id", editingRecord.id)
              .eq("child_health_record_id", childHealthRecordId)
          : supabase.from("child_sick_consultations").insert(data);
        const { data: savedRows, error: sickSaveError } =
          await query.select("*");
        if (sickSaveError) throw sickSaveError;
        setRecords((current) => ({
          ...current,
          sick: wasEditing
            ? (current.sick || []).map((row) =>
                String(row.id) === String(editingRecord.id)
                  ? savedRows?.[0] || { ...row, ...data }
                  : row,
              )
            : [savedRows?.[0] || data, ...(current.sick || [])],
        }));
        audit(
          wasEditing
            ? "bns_child_sick_consultation_updated"
            : "bns_child_sick_consultation_created",
          "sick",
          savedRows?.[0]?.id ?? editingRecord?.id,
          "success",
          childHealthRecordId,
        );
        try {
          await enqueueDraft(() => deleteMonitoringDraft(draftKeyRef.current));
        } catch (cleanupError) {
          console.warn(
            "Saved sick-child record, but draft cleanup failed:",
            cleanupError,
          );
        }
        resetDraftState();
        setShowForm(false);
        setEditingRecord(null);
        return;
      }
      const queuedId = await saveMonitoringLocal(
        user.id,
        childHealthRecordId,
        activeSection,
        editingRecord?.id,
        data,
      );
      audit(
        wasEditing
          ? "bns_child_monitoring_update_queued"
          : "bns_child_monitoring_create_queued",
        activeSection,
        queuedId ?? editingRecord?.id,
      );
      // Local submission succeeded. Remove the unfinished draft even when offline.
      try {
        await enqueueDraft(() => deleteMonitoringDraft(draftKeyRef.current));
      } catch (cleanupError) {
        console.warn("Saved record, but draft cleanup failed:", cleanupError);
      }
      resetDraftState();
      setShowForm(false);
      setEditingRecord(null);
      setRecords(await cachedMonitoringRecords(user.id, childHealthRecordId));
      await updatePending();
      if (navigator.onLine) await runSync();
      else setSyncError("");
    } catch (error) {
      console.error("Error saving record:", error);
      audit(
        "bns_child_monitoring_save_queue_failed",
        activeSection,
        editingRecord?.id,
        "failed",
      );
      alert(error.message || "Failed to save record.");
    } finally {
      draftSavingRef.current = false;
      setSaving(false);
    }
  }

  async function handleDelete(section, record) {
    if (!window.confirm("Are you sure you want to delete this record?")) return;
    try {
      if (
        !children.some(
          (c) => String(c.id) === String(selectedChild?.id) && activeChild(c),
        )
      )
        throw new Error("Child unavailable.");
      if (navigator.onLine)
        await verifyHealthRecord(selectedChild.health_record.id);
      if (section === "sick") {
        if (!navigator.onLine)
          throw new Error(
            "Internet connection is required to delete this sick-child record.",
          );
        const { error: deleteSickError } = await supabase
          .from("child_sick_consultations")
          .delete()
          .eq("id", record.id)
          .eq("child_health_record_id", selectedChild.health_record.id);
        if (deleteSickError) throw deleteSickError;
        setRecords((current) => ({
          ...current,
          sick: (current.sick || []).filter(
            (row) => String(row.id) !== String(record.id),
          ),
        }));
        audit(
          "bns_child_sick_consultation_deleted",
          "sick",
          record.id,
          "success",
          selectedChild.health_record.id,
        );
        return;
      }
      await deleteMonitoringLocal(
        user.id,
        selectedChild.health_record.id,
        section,
        record.id,
      );
      audit("bns_child_monitoring_delete_queued", section, record.id);
      setRecords(
        await cachedMonitoringRecords(user.id, selectedChild.health_record.id),
      );
      await updatePending();
      if (navigator.onLine) await runSync();
    } catch (error) {
      console.error(error);
      audit(
        "bns_child_monitoring_delete_queue_failed",
        section,
        record.id,
        "failed",
      );
      alert(error.message || "Could not queue deletion.");
    }
  }

  useEffect(() => {
    if (
      !loading &&
      selectedChild &&
      !children.some((c) => String(c.id) === String(selectedChild.id))
    ) {
      if (showForm) return; // Keep unfinished draft available; saving is blocked.
      ++smsRequestRef.current;
      setShowChildModal(false);
      setSelectedChild(null);
      setChildSmsTarget(null);
    }
  }, [children, loading, selectedChild, showForm]);
  const filteredChildren = useMemo(() => {
    const keyword = search.toLowerCase().trim();

    if (!keyword) return children;

    return children.filter((child) => {
      const name = getFullName(child).toLowerCase();

      const household = child.households?.household_code?.toLowerCase() || "";

      const barangay =
        child.households?.local_areas?.barangays?.name?.toLowerCase() || "";

      const area = child.households?.local_areas?.name?.toLowerCase() || "";

      return (
        name.includes(keyword) ||
        household.includes(keyword) ||
        barangay.includes(keyword) ||
        area.includes(keyword)
      );
    });
  }, [children, search]);

  useEffect(() => {
    setChildrenPage(1);
  }, [search]);

  const childrenPageCount = Math.max(
    1,
    Math.ceil(filteredChildren.length / PAGE_SIZE),
  );
  const visibleChildren = filteredChildren.slice(
    (Math.min(childrenPage, childrenPageCount) - 1) * PAGE_SIZE,
    Math.min(childrenPage, childrenPageCount) * PAGE_SIZE,
  );

  const pendingPageCount = Math.max(
    1,
    Math.ceil(pendingChanges.length / PAGE_SIZE),
  );
  const visiblePendingChanges = pendingChanges.slice(
    (Math.min(pendingPage, pendingPageCount) - 1) * PAGE_SIZE,
    Math.min(pendingPage, pendingPageCount) * PAGE_SIZE,
  );

  useEffect(() => {
    setPendingPage((page) => Math.min(page, pendingPageCount));
  }, [pendingPageCount]);

  return (
    <DashboardLayout>
      <div className="p-4 md:p-6">
        {/* =====================================================
            PAGE HEADER
        ====================================================== */}
        <div className="mb-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-blue-100 p-3 text-blue-600">
                  <Baby size={24} />
                </div>

                <div>
                  <h1 className="text-2xl font-bold text-gray-800">
                    Child Monitoring
                  </h1>

                  <p className="text-sm text-gray-500">
                    Monitor registered children and their health records.
                  </p>
                </div>
              </div>
            </div>

            <div className="relative w-full md:w-80">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />

              <input
                type="text"
                placeholder="Search child, household..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 text-sm">
          <span className={online ? "text-green-700" : "text-amber-700"}>
            {online ? (
              <Wifi className="mr-1 inline" size={16} />
            ) : (
              <WifiOff className="mr-1 inline" size={16} />
            )}
            {online ? "Online" : "Offline"}
          </span>
          <span className="text-gray-600">
            Pending changes: <strong>{pending}</strong>
          </span>
          <button
            type="button"
            onClick={() => setShowPendingChanges(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 font-medium text-blue-700 hover:bg-blue-100"
          >
            <Clock3 size={15} />
            View pending changes ({pending})
          </button>
          <button
            onClick={runSync}
            disabled={!online || syncing}
            className="ml-auto inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-white disabled:opacity-50"
          >
            <RefreshCw size={15} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing..." : "Sync Now"}
          </button>
          {syncError && (
            <p className="w-full text-xs text-red-600">{syncError}</p>
          )}
        </div>
        {/* =====================================================
            CHILDREN TABLE
        ====================================================== */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-5 py-4">
            <h2 className="font-semibold text-gray-800">Registered Children</h2>

            <p className="mt-1 text-xs text-gray-500">
              Registered children within your assigned areas.
            </p>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600" />
            </div>
          ) : filteredChildren.length === 0 ? (
            <div className="py-16 text-center">
              <Baby size={42} className="mx-auto mb-3 text-gray-300" />

              <p className="font-medium text-gray-500">No children found.</p>

              <p className="mt-1 text-sm text-gray-400">
                Children from your assigned areas will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead className="bg-gray-50">
                  <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="px-5 py-3">Child</th>
                    <th className="px-5 py-3">Age</th>
                    <th className="px-5 py-3">Sex</th>
                    <th className="px-5 py-3">Household</th>
                    <th className="px-5 py-3">Barangay</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {visibleChildren.map((child) => {
                    const household = child.households;
                    const area = household?.local_areas;
                    const barangay = area?.barangays;

                    return (
                      <tr key={child.id} className="hover:bg-gray-50">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="rounded-full bg-blue-50 p-2 text-blue-600">
                              <Baby size={18} />
                            </div>

                            <div>
                              <p className="font-medium text-gray-800">
                                {getFullName(child)}
                              </p>

                              <p className="text-xs text-gray-400">
                                DOB: {formatDate(child.birth_date)}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4 text-sm text-gray-600">
                          {calculateAge(child.birth_date)}
                        </td>

                        <td className="px-5 py-4 text-sm text-gray-600">
                          {child.sex || "-"}
                        </td>

                        <td className="px-5 py-4 text-sm text-gray-600">
                          {household?.household_code || "-"}
                        </td>

                        <td className="px-5 py-4 text-sm text-gray-600">
                          {barangay?.name || "-"}
                        </td>

                        <td className="px-5 py-4">
                          {child.health_record ? (
                            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">
                              Registered
                            </span>
                          ) : (
                            <span className="rounded-full bg-yellow-100 px-3 py-1 text-xs font-medium text-yellow-700">
                              Not Registered
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 text-right">
                          <button
                            onClick={() => openChild(child)}
                            disabled={!child.health_record}
                            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                              child.health_record
                                ? "bg-blue-50 text-blue-600 hover:bg-blue-100"
                                : "cursor-not-allowed bg-gray-100 text-gray-400"
                            }`}
                          >
                            <Eye size={16} />
                            Monitor
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <PaginationControls
            page={childrenPage}
            setPage={setChildrenPage}
            total={filteredChildren.length}
          />
        </div>
      </div>

      {showPendingChanges && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-3">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pending-monitoring-title"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b p-5">
              <div>
                <h2
                  id="pending-monitoring-title"
                  className="text-lg font-bold text-gray-800"
                >
                  Pending monitoring changes
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Changes saved for synchronization on this device. Unfinished
                  form drafts are separate.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close pending changes"
                onClick={() => setShowPendingChanges(false)}
                className="rounded-lg p-2 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              {pendingLoading ? (
                <p className="text-sm text-gray-500">
                  Reading local changes...
                </p>
              ) : pendingError ? (
                <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
                  {pendingError}
                </p>
              ) : pendingChanges.length === 0 ? (
                <p className="rounded-xl bg-green-50 p-4 text-sm text-green-700">
                  No pending monitoring changes on this device.
                </p>
              ) : (
                visiblePendingChanges.map((item, index) => {
                  const summary = pendingMonitoringSummary(item);
                  return (
                    <div
                      key={item.uuid ?? item.id ?? index}
                      className="rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-gray-800">
                            {summary.title}
                          </p>
                          <p className="mt-1 text-sm text-gray-600">
                            {summary.detail}
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
                          Awaiting sync
                        </span>
                      </div>
                      {item.createdAt && (
                        <p className="mt-2 text-xs text-gray-500">
                          Queued: {new Date(item.createdAt).toLocaleString()}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <PaginationControls
              page={pendingPage}
              setPage={setPendingPage}
              total={pendingChanges.length}
            />
            <div className="flex justify-end gap-2 border-t p-4">
              <button
                type="button"
                onClick={() => void loadPendingChanges()}
                className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Refresh list
              </button>
              <button
                type="button"
                onClick={() => setShowPendingChanges(false)}
                className="rounded-lg bg-gray-800 px-4 py-2 text-sm font-medium text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =======================================================
          CHILD MONITORING MODAL
      ======================================================== */}
      {showChildModal && selectedChild && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <div className="flex max-h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-gray-200 p-5">
              <div className="flex items-center gap-4">
                <div className="rounded-xl bg-blue-100 p-3 text-blue-600">
                  <Baby size={28} />
                </div>

                <div>
                  <h2 className="text-xl font-bold text-gray-800">
                    {getFullName(selectedChild)}
                  </h2>

                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
                    <span>DOB: {formatDate(selectedChild.birth_date)}</span>

                    <span>Age: {calculateAge(selectedChild.birth_date)}</span>

                    <span>Sex: {selectedChild.sex || "-"}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={closeChildModal}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X size={22} />
              </button>
            </div>

            {/* Body */}
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              {/* Sidebar */}
              <div className="w-full shrink-0 overflow-x-auto border-b border-gray-200 bg-gray-50 p-3 md:w-64 md:overflow-y-auto md:border-b-0 md:border-r">
                <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
                  Monitoring Sections
                </p>

                <div className="space-y-1">
                  {Object.entries(sectionConfig).map(([key, config]) => {
                    const Icon = config.icon;

                    const count = records[key]?.length || 0;

                    return (
                      <button
                        key={key}
                        onClick={() => {
                          if (!showForm) setActiveSection(key);
                        }}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition ${
                          activeSection === key
                            ? "bg-blue-600 font-medium text-white shadow-sm"
                            : "text-gray-600 hover:bg-white"
                        }`}
                      >
                        <Icon size={18} />

                        <span className="flex-1">{config.title}</span>

                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${
                            activeSection === key
                              ? "bg-white/20 text-white"
                              : "bg-gray-200 text-gray-500"
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      if (!showForm) {
                        setActiveSection("death");
                        void fetchChildDeathRecords(selectedChild);
                      }
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition ${
                      activeSection === "death"
                        ? "bg-rose-600 font-medium text-white shadow-sm"
                        : "text-gray-600 hover:bg-white"
                    }`}
                  >
                    <Eye size={18} />
                    <span className="flex-1">Child Death Record</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        activeSection === "death"
                          ? "bg-white/20 text-white"
                          : "bg-gray-200 text-gray-500"
                      }`}
                    >
                      {childDeathRecords.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                <div className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-indigo-950">
                        Child Educational Information
                      </h3>
                      <p className="mt-1 text-xs text-indigo-800">
                        Record the grade level once. Update it when the child
                        advances.
                      </p>
                    </div>
                    {selectedChild.health_record?.grade_level ? (
                      <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-800">
                        Saved in child profile
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label
                        className="mb-1.5 block text-sm font-medium text-gray-700"
                        htmlFor="child-grade-level"
                      >
                        Grade Level
                      </label>
                      <select
                        id="child-grade-level"
                        value={gradeLevel}
                        onChange={(event) => setGradeLevel(event.target.value)}
                        disabled={gradeLoading || gradeSaving || !online}
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-gray-100"
                      >
                        <option value="">Select grade level...</option>
                        {[
                          "Kindergarten",
                          "Grade 1",
                          "Grade 2",
                          "Grade 3",
                          "Grade 4",
                          "Grade 5",
                          "Grade 6",
                          "Grade 7",
                          "Grade 8",
                          "Grade 9",
                          "Grade 10",
                          "Grade 11",
                          "Grade 12",
                          "Not currently enrolled",
                          "Not applicable",
                        ].map((grade) => (
                          <option key={grade} value={grade}>
                            {grade}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void saveChildGrade()}
                      disabled={
                        !online ||
                        gradeLoading ||
                        gradeSaving ||
                        gradeLevel ===
                          (selectedChild.health_record?.grade_level || "")
                      }
                      className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {gradeSaving ? "Saving..." : "Save Grade Level"}
                    </button>
                  </div>
                  {gradeLoading && (
                    <p className="mt-2 text-xs text-gray-500">
                      Loading saved grade level...
                    </p>
                  )}
                  {!online && (
                    <p className="mt-2 text-xs text-amber-700">
                      Connect to the internet to view or update the saved grade
                      level.
                    </p>
                  )}
                  {gradeError && (
                    <p role="alert" className="mt-2 text-xs text-red-700">
                      {gradeError}
                    </p>
                  )}
                  {gradeNotice && (
                    <p role="status" className="mt-2 text-xs text-green-700">
                      {gradeNotice}
                    </p>
                  )}
                </div>
                {activeSection === "immunization" &&
                  !loadingRecords &&
                  (() => {
                    const scheduled = (records.immunization || [])
                      .filter((r) => r.next_visit_date)
                      .sort((a, b) =>
                        (b.vaccination_date || "").localeCompare(
                          a.vaccination_date || "",
                        ),
                      )[0];
                    if (!scheduled) return null;
                    const status = visitStatus(scheduled.next_visit_date);
                    return (
                      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
                        <div>
                          <p className="text-xs font-semibold uppercase text-blue-700">
                            Next immunization appointment
                          </p>
                          <p className="mt-1 font-bold text-slate-800">
                            {formatDate(scheduled.next_visit_date)}
                          </p>
                          <p className="text-xs text-slate-600">
                            {scheduled.next_vaccine_name ||
                              "Vaccine not specified"}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${status.style}`}
                        >
                          {status.label}
                        </span>
                      </div>
                    );
                  })()}
                {(activeSection === "monitoring" ||
                  activeSection === "immunization") &&
                  (() => {
                    const kind =
                      activeSection === "monitoring"
                        ? "growth"
                        : "immunization";
                    const appt = latestChildAppointment(kind);
                    const overdue =
                      appt &&
                      appt.dueDate < localToday() &&
                      String(
                        appt[
                          kind === "growth"
                            ? "monitoring_date"
                            : "vaccination_date"
                        ],
                      ).slice(0, 10) < appt.dueDate;
                    const smsStatus = smsStatusFor(appt);
                    const canSend =
                      online &&
                      !loadingRecords &&
                      !childSmsLoading &&
                      childSmsVerified &&
                      pending === 0 &&
                      !childSmsError &&
                      childSmsMobile &&
                      overdue &&
                      smsStatus === "Not sent";
                    return (
                      <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="flex items-center gap-2 font-semibold text-blue-900">
                              <MessageSquare size={17} /> Manual{" "}
                              {kind === "growth"
                                ? "Growth Monitoring"
                                : "Immunization"}{" "}
                              SMS
                            </p>
                            <p className="mt-1 text-slate-700">
                              {appt
                                ? `Scheduled: ${formatDate(appt.dueDate)}`
                                : "No next appointment in the latest recorded visit"}
                            </p>
                            <p className="mt-1 text-slate-600">
                              SMS: {childSmsLoading ? "Loading..." : smsStatus}
                            </p>
                            {!childSmsMobile && childSmsVerified && (
                              <p className="mt-1 text-amber-800">
                                A valid household mobile number is required.
                              </p>
                            )}
                            <p className="mt-1 text-xs text-slate-500">
                              Manual reminders are for missed visits only. Sync
                              all pending changes first.
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void fetchChildSmsHistory(selectedChild)
                              }
                              disabled={!online || childSmsLoading}
                              className="rounded-lg border border-blue-300 bg-white px-3 py-2 text-blue-800 disabled:opacity-50"
                            >
                              Refresh SMS
                            </button>
                            <button
                              type="button"
                              disabled={!canSend}
                              onClick={() => {
                                setChildSmsTarget(appt);
                                setGuardianConfirmed(false);
                              }}
                              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-40"
                            >
                              <Send size={15} /> Send SMS
                            </button>
                          </div>
                        </div>
                        {childSmsError && (
                          <p role="alert" className="mt-2 text-red-700">
                            {childSmsError}
                          </p>
                        )}
                        {childSmsSuccess && (
                          <p role="status" className="mt-2 text-green-800">
                            {childSmsSuccess}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                {activeSection === "death" ? (
                  <ChildDeathReadOnlyPanel
                    records={childDeathRecords}
                    loading={childDeathLoading}
                    error={childDeathError}
                    online={online}
                    onRefresh={() => void fetchChildDeathRecords(selectedChild)}
                  />
                ) : loadingRecords ? (
                  <div className="flex items-center justify-center py-20">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600" />
                  </div>
                ) : (
                  <SectionContent
                    section={activeSection}
                    records={records[activeSection] || []}
                    onAdd={() => openAddForm(activeSection)}
                    onEdit={(record) => openEditForm(activeSection, record)}
                    onDelete={(record) => handleDelete(activeSection, record)}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {childSmsTarget && selectedChild && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm child SMS"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">
              Confirm manual SMS reminder
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Send a missed{" "}
              {childSmsTarget.type === "growth"
                ? "growth monitoring"
                : "immunization"}{" "}
              appointment reminder for {formatDate(childSmsTarget.dueDate)} to
              the household contact number?
            </p>
            <p className="mt-2 text-xs text-slate-500">
              The message does not include the child's name or clinical details.
              Semaphore acceptance does not confirm delivery.
            </p>
            <label className="mt-4 flex items-start gap-3 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                checked={guardianConfirmed}
                onChange={(e) => setGuardianConfirmed(e.target.checked)}
                className="mt-1"
              />
              <span>
                I have verified that the household contact number belongs to the
                child's parent or authorized guardian and they agree to receive
                this reminder.
              </span>
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={childSmsSending}
                onClick={() => {
                  setChildSmsTarget(null);
                  setGuardianConfirmed(false);
                }}
                className="rounded-lg border px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!guardianConfirmed || childSmsSending}
                onClick={() => void sendChildSms()}
                className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
              >
                {childSmsSending ? "Sending..." : "Confirm and Send"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =======================================================
          ADD / EDIT RECORD MODAL
      ======================================================== */}
      {showForm && selectedChild && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-white p-5">
              <div>
                <h2 className="text-lg font-bold text-gray-800">
                  {editingRecord ? "Edit" : "Add"}{" "}
                  {sectionConfig[activeSection].title}
                </h2>

                <p className="mt-1 text-xs text-gray-500">
                  {getFullName(selectedChild)}
                </p>
              </div>

              <button
                onClick={closeForm}
                disabled={draftBusy || saving}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-5">
              {draftKey && (
                <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-blue-800">
                        {draftStatus}
                      </p>
                      {draftSavedAt && (
                        <p className="text-xs text-blue-700">
                          Last saved: {new Date(draftSavedAt).toLocaleString()}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-gray-600">
                        Unsubmitted changes are stored on this device.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={discardDraft}
                      disabled={draftBusy || saving}
                      className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 disabled:opacity-50"
                    >
                      Discard Draft
                    </button>
                  </div>
                </div>
              )}
              <RecordForm
                section={activeSection}
                form={form}
                onChange={handleInputChange}
                motherCandidates={motherCandidates}
              />

              <div className="mt-6 flex justify-end gap-3 border-t border-gray-100 pt-5">
                <button
                  onClick={handleSave}
                  disabled={saving || draftBusy}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save size={17} />
                      Save Record
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

/* =============================================================
   CHILD DEATH RECORD — BNS READ-ONLY VIEW
   Records are created and verified by the Midwife workflow.
============================================================= */

function ChildDeathReadOnlyPanel({
  records,
  loading,
  error,
  online,
  onRefresh,
}) {
  const formatAgeAtDeath = (birthDate, deathDate, yearsValue) => {
    if (!birthDate || !deathDate)
      return yearsValue == null ? "Not available" : `${yearsValue} year(s)`;
    const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
    const death = new Date(`${String(deathDate).slice(0, 10)}T00:00:00Z`);
    if (
      Number.isNaN(birth.getTime()) ||
      Number.isNaN(death.getTime()) ||
      death < birth
    ) {
      return yearsValue == null ? "Not available" : `${yearsValue} year(s)`;
    }
    let years = death.getUTCFullYear() - birth.getUTCFullYear();
    let months = death.getUTCMonth() - birth.getUTCMonth();
    let days = death.getUTCDate() - birth.getUTCDate();
    if (days < 0) {
      months -= 1;
      const previousMonth = new Date(
        Date.UTC(death.getUTCFullYear(), death.getUTCMonth(), 0),
      );
      days += previousMonth.getUTCDate();
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }
    if (years > 0) return `${years} year(s), ${months} month(s)`;
    if (months > 0) return `${months} month(s), ${days} day(s)`;
    return `${Math.max(0, Math.floor((death - birth) / 86400000))} day(s)`;
  };

  const classifications = (record) => {
    if (!record.date_of_birth || !record.date_of_death) return [];
    const birth = new Date(
      `${String(record.date_of_birth).slice(0, 10)}T00:00:00Z`,
    );
    const death = new Date(
      `${String(record.date_of_death).slice(0, 10)}T00:00:00Z`,
    );
    if (
      Number.isNaN(birth.getTime()) ||
      Number.isNaN(death.getTime()) ||
      death < birth
    )
      return [];
    const days = Math.floor((death - birth) / 86400000);
    const firstBirthday = new Date(birth);
    firstBirthday.setUTCFullYear(firstBirthday.getUTCFullYear() + 1);
    const fifthBirthday = new Date(birth);
    fifthBirthday.setUTCFullYear(fifthBirthday.getUTCFullYear() + 5);
    const result = [];
    if (days <= 27) result.push("Neonatal (0–27 days)");
    if (days <= 6) result.push("Early neonatal (0–6 days)");
    if (death < firstBirthday) result.push("Infant (under 1 year)");
    if (death < fifthBirthday) result.push("Under-five");
    return result;
  };

  return (
    <section className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-rose-950">Child Death Record</h3>
          <p className="mt-1 text-xs text-slate-600">
            View-only record linked to the child's resident and child health
            records. Death records are entered and verified by the Midwife.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={!online || loading}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-800 disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {!online && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Connect to the internet to view death records. Mortality records are
          not stored in the BNS offline monitoring cache.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <div className="mt-4 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-700">
          {loading ? "Loading death records..." : `${records.length} record(s)`}
        </p>
        <span className="rounded-full bg-white px-3 py-1 text-xs text-slate-600">
          BNS view-only access
        </span>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500">
          Loading...
        </div>
      ) : records.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-rose-200 bg-white p-8 text-center">
          <p className="font-medium text-slate-600">
            No child death records linked to this child.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            If a death has been recorded by the Midwife, refresh this section.
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {records.map((record) => {
            const status = String(
              record.verification_status || "pending",
            ).toLowerCase();
            const statusStyle =
              status === "verified"
                ? "bg-emerald-100 text-emerald-800"
                : status === "rejected"
                  ? "bg-red-100 text-red-800"
                  : "bg-amber-100 text-amber-800";
            const ageText = formatAgeAtDeath(
              record.date_of_birth,
              record.date_of_death,
              record.age_at_death_years,
            );
            const groups = classifications(record);
            return (
              <article
                key={record.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {record.deceased_name || "Child death record"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Date of death: {formatDate(record.date_of_death)} · Sex:{" "}
                      {record.sex || "-"}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusStyle}`}
                  >
                    {status} verification
                  </span>
                </div>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-slate-500">Age at death</p>
                    <p className="font-medium text-slate-800">{ageText}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Cause of death</p>
                    <p className="font-medium text-slate-800">
                      {record.cause_of_death || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Place of death</p>
                    <p className="text-slate-800">
                      {record.place_of_death || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">
                      Source of information
                    </p>
                    <p className="text-slate-800">
                      {record.source_of_information || "-"}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-semibold text-slate-500">
                    Applicable age classifications
                  </p>
                  {groups.length ? (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {groups.map((label) => (
                        <span
                          key={label}
                          className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-800"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-slate-500">
                      No age classification available.
                    </p>
                  )}
                </div>
                {record.remarks && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Remarks</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                      {record.remarks}
                    </p>
                  </div>
                )}
                <p className="mt-3 text-right text-[11px] text-slate-400">
                  Recorded:{" "}
                  {record.recorded_at
                    ? new Date(record.recorded_at).toLocaleString()
                    : "Not available"}
                  {record.verified_at
                    ? ` · Verified: ${new Date(record.verified_at).toLocaleString()}`
                    : ""}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* =============================================================
   SECTION CONTENT
============================================================= */

function SectionContent({ section, records, onAdd, onEdit, onDelete }) {
  const config = sectionConfig[section];
  const Icon = config.icon;
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visibleRecords = records.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [section]);

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-blue-50 p-3 text-blue-600">
            <Icon size={22} />
          </div>

          <div>
            <h3 className="font-bold text-gray-800">{config.title}</h3>

            <p className="text-xs text-gray-500">
              {records.length} record
              {records.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <button
          onClick={onAdd}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus size={17} />
          Add Record
        </button>
      </div>

      {records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 py-14 text-center">
          <Icon size={38} className="mx-auto mb-3 text-gray-300" />

          <p className="font-medium text-gray-500">No records yet</p>

          <p className="mt-1 text-sm text-gray-400">
            Add a record using the button above.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200">
          {section === "newborn" && (
            <NewbornTrackingTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "monitoring" && (
            <MonitoringTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "immunization" && (
            <ImmunizationTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "feeding" && (
            <FeedingTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "micronutrients" && (
            <MicronutrientTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "deworming" && (
            <DewormingTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "sick" && (
            <SickConsultationTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}

          {section === "followup" && (
            <FollowupTable
              records={visibleRecords}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )}
        </div>
      )}
      <PaginationControls
        page={safePage}
        setPage={setPage}
        total={records.length}
      />
    </div>
  );
}

/* =============================================================
   TABLE ACTIONS
============================================================= */

function SickConsultationTable({ records, onEdit, onDelete }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
          <tr>
            <th className="px-4 py-3">Date</th>
            <th className="px-4 py-3">Diagnosis</th>
            <th className="px-4 py-3">Vitamin A</th>
            <th className="px-4 py-3">ORS</th>
            <th className="px-4 py-3">Zinc</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {records.map((record) => (
            <tr key={record.id}>
              <td className="px-4 py-3">
                {formatDate(record.consultation_date)}
              </td>
              <td className="px-4 py-3">
                {record.diagnosis === "Other"
                  ? record.other_diagnosis || "Other"
                  : record.diagnosis}
              </td>
              <td className="px-4 py-3">
                {record.vitamin_a_given
                  ? `Yes${record.vitamin_a_dosage ? ` (${record.vitamin_a_dosage})` : ""}`
                  : "No"}
              </td>
              <td className="px-4 py-3">{record.ors_given ? "Yes" : "No"}</td>
              <td className="px-4 py-3">{record.zinc_given ? "Yes" : "No"}</td>
              <td className="px-4 py-3">
                <TableActions
                  record={record}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableActions({ record, onEdit, onDelete }) {
  return (
    <div className="flex justify-end gap-1">
      <button
        onClick={() => onEdit(record)}
        className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
        title="Edit"
      >
        <Edit size={16} />
      </button>

      <button
        onClick={() => onDelete(record)}
        className="rounded-lg p-2 text-red-600 hover:bg-red-50"
        title="Delete"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}
function NewbornTrackingTable({ records, onEdit, onDelete }) {
  const record = records[0];

  if (!record) {
    return null;
  }

  const visits = [
    {
      label: ">24 hrs",
      date: record.home_visit_24hrs_date,
    },
    {
      label: "1st week",
      date: record.home_visit_1week_date,
    },
    {
      label: "2–3 weeks",
      date: record.home_visit_2_3weeks_date,
    },
    {
      label: "4–6 weeks",
      date: record.home_visit_4_6weeks_date,
    },
  ];

  return (
    <div className="p-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visits.map((visit) => (
          <div
            key={visit.label}
            className="rounded-xl border border-gray-200 bg-gray-50 p-4"
          >
            <p className="text-xs font-semibold uppercase text-gray-400">
              {visit.label}
            </p>

            <p className="mt-2 font-medium text-gray-800">
              {visit.date ? formatDate(visit.date) : "Not recorded"}
            </p>

            <span
              className={`mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-medium ${
                visit.date
                  ? "bg-green-100 text-green-700"
                  : "bg-yellow-100 text-yellow-700"
              }`}
            >
              {visit.date ? "Completed" : "Pending"}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">
            Delivery type (normal / operative / other)
          </p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.delivery_type ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">
            Birth order (single / multiple)
          </p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.birth_order ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Delivery attendant</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.delivery_attendant ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Past disease of child</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.past_disease ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Age when teething started</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.teething_age ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Age sitting without support</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.sitting_age ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Age standing without support</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.standing_age ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Age at first steps</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.walking_age ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Birth length (cm)</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.birth_length_cm ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-xs text-gray-400">
            Delivery abnormality / details
          </p>
          <p>{record.delivery_abnormality ?? "-"}</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-xs text-gray-400">NBS referral date</p>
          <p>{record.nbs_referral_date ?? "-"}</p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Newborn screening referral</p>
          <p className="mt-1 font-semibold text-gray-800">
            {record.nbs_referral ?? "-"}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Birth Weight</p>

          <p className="mt-1 font-semibold text-gray-800">
            {record.birth_weight_kg != null
              ? `${record.birth_weight_kg} kg`
              : "-"}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Newborn Screening</p>

          <p className="mt-1 font-semibold text-gray-800">
            {record.newborn_screening_done ? "Completed" : "Not completed"}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Exclusive Breastfeeding</p>

          <p className="mt-1 font-semibold text-gray-800">
            {record.exclusive_breastfeeding === true
              ? "Yes"
              : record.exclusive_breastfeeding === false
                ? "No"
                : "-"}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-400">Family Planning</p>

          <p className="mt-1 font-semibold text-gray-800">
            {record.family_planning_method || "-"}
          </p>
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <TableActions record={record} onEdit={onEdit} onDelete={onDelete} />
      </div>
    </div>
  );
}
/* =============================================================
   GROWTH MONITORING TABLE
============================================================= */

function MonitoringTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[650px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Weight</th>
          <th className="px-4 py-3">Height</th>
          <th className="px-4 py-3">MUAC</th>
          <th className="px-4 py-3">Next Check-up</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.monitoring_date)}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.weight_kg != null ? `${record.weight_kg} kg` : "-"}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.height_cm != null ? `${record.height_cm} cm` : "-"}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.muac_cm != null ? `${record.muac_cm} cm` : "-"}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.next_visit_date ? (
                <div>
                  <div>{formatDate(record.next_visit_date)}</div>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${visitStatus(record.next_visit_date).style}`}
                  >
                    {visitStatus(record.next_visit_date).label}
                  </span>
                </div>
              ) : (
                "-"
              )}
            </td>
            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   IMMUNIZATION TABLE
============================================================= */

function ImmunizationTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[750px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Vaccine</th>
          <th className="px-4 py-3">Dose</th>
          <th className="px-4 py-3">Facility</th>
          <th className="px-4 py-3">Next Visit</th>
          <th className="px-4 py-3">Next Vaccine</th>
          <th className="px-4 py-3">Remarks</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.vaccination_date)}
            </td>

            <td className="px-4 py-3 text-sm font-medium">
              {record.vaccine_name || "-"}
              <div className="text-xs text-gray-500">
                Hepatitis B timing (within / after 24 hours):{" "}
                {record.hepb_timing ?? "-"}
              </div>
              <div className="text-xs text-gray-500">
                BCG scar (Yes / No / Unknown): {record.bcg_scar ?? "-"}
              </div>
            </td>

            <td className="px-4 py-3 text-sm">{record.dose || "-"}</td>

            <td className="px-4 py-3 text-sm">{record.facility || "-"}</td>

            <td className="px-4 py-3 text-sm">
              {record.next_visit_date ? (
                <div>
                  {formatDate(record.next_visit_date)}
                  <div
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${visitStatus(record.next_visit_date).style}`}
                  >
                    {visitStatus(record.next_visit_date).label}
                  </div>
                </div>
              ) : (
                "-"
              )}
            </td>
            <td className="px-4 py-3 text-sm">
              {record.next_vaccine_name || "-"}
            </td>
            <td className="px-4 py-3 text-sm text-gray-500">
              {record.remarks || "-"}
            </td>

            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   FEEDING TABLE
============================================================= */

function FeedingTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[800px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Breastfeeding</th>
          <th className="px-4 py-3">Complementary Feeding</th>
          <th className="px-4 py-3">Notes</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.record_date)}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.breastfeeding_status || "-"}
            </td>

            <td className="px-4 py-3 text-sm">
              {record.complementary_feeding_status || "-"}
            </td>

            <td className="px-4 py-3 text-sm text-gray-500">
              {record.feeding_notes || "-"}
              <div className="text-xs text-gray-500">
                Age at feeding observation (months):{" "}
                {record.feeding_age_month ?? "-"}
              </div>
            </td>

            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   MICRONUTRIENT TABLE
============================================================= */

function MicronutrientTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[750px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Supplement</th>
          <th className="px-4 py-3">Dosage</th>
          <th className="px-4 py-3">Status</th>
          <th className="px-4 py-3">Remarks</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.supplementation_date)}
            </td>

            <td className="px-4 py-3 text-sm font-medium">
              {record.supplement_name || "-"}
            </td>

            <td className="px-4 py-3 text-sm">{record.dosage || "-"}</td>

            <td className="px-4 py-3 text-sm">{record.status || "-"}</td>

            <td className="px-4 py-3 text-sm text-gray-500">
              {record.remarks || "-"}
            </td>

            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   DEWORMING TABLE
============================================================= */

function DewormingTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[750px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Medicine</th>
          <th className="px-4 py-3">Dosage</th>
          <th className="px-4 py-3">Status</th>
          <th className="px-4 py-3">Remarks</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.deworming_date)}
            </td>

            <td className="px-4 py-3 text-sm font-medium">
              {record.medicine || "-"}
            </td>

            <td className="px-4 py-3 text-sm">{record.dosage || "-"}</td>

            <td className="px-4 py-3 text-sm">{record.status || "-"}</td>

            <td className="px-4 py-3 text-sm text-gray-500">
              {record.remarks || "-"}
            </td>

            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   SOAP / FOLLOW-UP TABLE
============================================================= */

function FollowupTable({ records, onEdit, onDelete }) {
  return (
    <table className="w-full min-w-[1000px]">
      <thead className="bg-gray-50">
        <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
          <th className="px-4 py-3">Date</th>
          <th className="px-4 py-3">Subjective</th>
          <th className="px-4 py-3">Objective</th>
          <th className="px-4 py-3">Assessment</th>
          <th className="px-4 py-3">Plan</th>
          <th className="px-4 py-3">Referral</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody className="divide-y divide-gray-100">
        {records.map((record) => (
          <tr key={record.id}>
            <td className="px-4 py-3 text-sm">
              {formatDate(record.followup_date)}
            </td>

            <td className="max-w-[180px] px-4 py-3 text-sm">
              {record.subjective || "-"}
              <div className="text-xs text-gray-500">
                Purpose of visit: {record.visit_purpose ?? "-"}
              </div>
            </td>

            <td className="max-w-[180px] px-4 py-3 text-sm">
              {record.objective || "-"}
            </td>

            <td className="max-w-[180px] px-4 py-3 text-sm">
              {record.assessment || "-"}
            </td>

            <td className="max-w-[180px] px-4 py-3 text-sm">
              {record.plan || "-"}
            </td>

            <td className="max-w-[180px] px-4 py-3 text-sm">
              {record.referral || "-"}
            </td>

            <td className="px-4 py-3">
              <TableActions
                record={record}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* =============================================================
   RECORD FORM
============================================================= */

function RecordForm({ section, form, onChange, motherCandidates = [] }) {
  if (section === "newborn") {
    return (
      <div className="space-y-6">
        {/* =========================================
          DELIVERY INFORMATION
      ========================================== */}
        <div>
          <h3 className="mb-3 text-sm font-bold text-gray-800">
            Delivery Information
          </h3>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">
                Link Mother (same household)
              </label>
              <select
                name="mother_resident_id"
                value={form.mother_resident_id ?? ""}
                onChange={onChange}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              >
                <option value="">Select mother, if registered</option>
                {motherCandidates.map((mother) => (
                  <option key={mother.id} value={mother.id}>
                    {[mother.first_name, mother.middle_name, mother.last_name]
                      .filter(Boolean)
                      .join(" ")}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Selecting a registered mother allows the report to calculate her
                age from her birth date.
              </p>
            </div>

            <InputField
              label="Mother's Full Name"
              name="mother_name"
              value={form.mother_name ?? ""}
              onChange={onChange}
              placeholder="Enter the mother's full name"
            />

            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">
                Mother's Age at Delivery
              </label>
              <input
                type="text"
                readOnly
                value={(() => {
                  const mother = motherCandidates.find(
                    (row) => String(row.id) === String(form.mother_resident_id),
                  );
                  if (!mother?.birth_date || !form.delivery_date)
                    return "Link mother and enter delivery date";
                  const birth = new Date(
                    `${String(mother.birth_date).slice(0, 10)}T00:00:00`,
                  );
                  const delivery = new Date(
                    `${String(form.delivery_date).slice(0, 10)}T00:00:00`,
                  );
                  if (
                    Number.isNaN(birth.getTime()) ||
                    Number.isNaN(delivery.getTime()) ||
                    delivery < birth
                  )
                    return "";
                  let age = delivery.getFullYear() - birth.getFullYear();
                  if (
                    delivery.getMonth() < birth.getMonth() ||
                    (delivery.getMonth() === birth.getMonth() &&
                      delivery.getDate() < birth.getDate())
                  )
                    age--;
                  return `${age} years old`;
                })()}
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-700"
              />
            </div>

            <InputField
              label="Place of Delivery"
              name="place_of_delivery"
              value={form.place_of_delivery}
              onChange={onChange}
              placeholder="e.g. Ormoc District Hospital"
            />

            <InputField
              label="Date of Delivery"
              name="delivery_date"
              type="date"
              value={form.delivery_date}
              onChange={onChange}
            />

            <InputField
              label="Delivery type (normal / operative / other)"
              name="delivery_type"
              value={form.delivery_type ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Birth order (single / multiple)"
              name="birth_order"
              value={form.birth_order ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Delivery attendant"
              name="delivery_attendant"
              value={form.delivery_attendant ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Past disease of child"
              name="past_disease"
              value={form.past_disease ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Age when teething started"
              name="teething_age"
              value={form.teething_age ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Age sitting without support"
              name="sitting_age"
              value={form.sitting_age ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Age standing without support"
              name="standing_age"
              value={form.standing_age ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Age at first steps"
              name="walking_age"
              value={form.walking_age ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Birth length (cm)"
              name="birth_length_cm"
              value={form.birth_length_cm ?? ""}
              onChange={onChange}
              type="number"
              step="0.01"
            />
            <InputField
              label="Delivery abnormality / details"
              name="delivery_abnormality"
              type="text"
              value={form.delivery_abnormality ?? ""}
              onChange={onChange}
            />
            <InputField
              label="NBS referral date"
              name="nbs_referral_date"
              type="date"
              value={form.nbs_referral_date ?? ""}
              onChange={onChange}
            />
            <InputField
              label="Newborn screening referral"
              name="nbs_referral"
              value={form.nbs_referral ?? ""}
              onChange={onChange}
              type="text"
            />
            <InputField
              label="Birth Weight (kg)"
              name="birth_weight_kg"
              type="number"
              step="0.01"
              value={form.birth_weight_kg}
              onChange={onChange}
              placeholder="e.g. 2.90"
            />
          </div>
        </div>

        {/* =========================================
          HOME VISITS
      ========================================== */}
        <div>
          <h3 className="mb-3 text-sm font-bold text-gray-800">
            Postpartum & Newborn Home Visits
          </h3>

          <div className="grid gap-5 sm:grid-cols-2">
            <InputField
              label=">24 Hours"
              name="home_visit_24hrs_date"
              type="date"
              value={form.home_visit_24hrs_date}
              onChange={onChange}
            />

            <InputField
              label="1st Week"
              name="home_visit_1week_date"
              type="date"
              value={form.home_visit_1week_date}
              onChange={onChange}
            />

            <InputField
              label="2–3 Weeks"
              name="home_visit_2_3weeks_date"
              type="date"
              value={form.home_visit_2_3weeks_date}
              onChange={onChange}
            />

            <InputField
              label="4–6 Weeks"
              name="home_visit_4_6weeks_date"
              type="date"
              value={form.home_visit_4_6weeks_date}
              onChange={onChange}
            />
          </div>
        </div>

        {/* =========================================
          NEWBORN SCREENING
      ========================================== */}
        <div>
          <h3 className="mb-3 text-sm font-bold text-gray-800">
            Newborn Screening
          </h3>

          <div className="space-y-5">
            <SelectField
              label="Newborn Screening"
              name="newborn_screening_done"
              value={form.newborn_screening_done ? "Yes" : "No"}
              onChange={(e) => {
                const value = e.target.value;

                onChange({
                  target: {
                    name: "newborn_screening_done",
                    value: value === "Yes",
                  },
                });
              }}
              options={["Yes", "No"]}
            />

            <InputField
              label="Screening Date"
              name="newborn_screening_date"
              type="date"
              value={form.newborn_screening_date}
              onChange={onChange}
            />

            <TextAreaField
              label="Screening Result / Remarks"
              name="newborn_screening_result"
              value={form.newborn_screening_result}
              onChange={onChange}
              placeholder="Enter screening result or relevant notes..."
            />
          </div>
        </div>

        {/* =========================================
          BREASTFEEDING
      ========================================== */}
        <div>
          <h3 className="mb-3 text-sm font-bold text-gray-800">
            Exclusive Breastfeeding
          </h3>

          <SelectField
            label="EBF"
            name="exclusive_breastfeeding"
            value={form.exclusive_breastfeeding}
            onChange={onChange}
            options={["Yes", "No"]}
          />
        </div>

        {/* =========================================
          FAMILY PLANNING
      ========================================== */}
        <div>
          <h3 className="mb-3 text-sm font-bold text-gray-800">
            Family Planning
          </h3>

          <InputField
            label="Family Planning Method"
            name="family_planning_method"
            value={form.family_planning_method}
            onChange={onChange}
            placeholder="e.g. None, Condom, Pills, Implant..."
          />
        </div>

        {/* =========================================
          REMARKS
      ========================================== */}
        <TextAreaField
          label="Remarks"
          name="remarks"
          value={form.remarks}
          onChange={onChange}
          placeholder="Additional notes..."
        />
      </div>
    );
  }
  if (section === "monitoring") {
    return (
      <div className="grid gap-5 sm:grid-cols-2">
        <InputField
          label="Monitoring Date"
          name="monitoring_date"
          type="date"
          value={form.monitoring_date}
          onChange={onChange}
          required
        />

        <InputField
          label="Weight (kg)"
          name="weight_kg"
          type="number"
          step="0.01"
          value={form.weight_kg}
          onChange={onChange}
          placeholder="e.g. 12.50"
        />

        <InputField
          label="Height (cm)"
          name="height_cm"
          type="number"
          step="0.01"
          value={form.height_cm}
          onChange={onChange}
          placeholder="e.g. 85.50"
        />

        <InputField
          label="MUAC (cm)"
          name="muac_cm"
          type="number"
          step="0.01"
          value={form.muac_cm}
          onChange={onChange}
          placeholder="e.g. 14.50"
        />

        <InputField
          label="Next Growth Check-up"
          name="next_visit_date"
          type="date"
          value={form.next_visit_date || ""}
          onChange={onChange}
        />
      </div>
    );
  }

  if (section === "immunization") {
    return (
      <div className="grid gap-5 sm:grid-cols-2">
        {/* VACCINATION DATE */}
        <InputField
          label="Vaccination Date"
          name="vaccination_date"
          type="date"
          value={form.vaccination_date}
          onChange={onChange}
          required
        />

        {/* VACCINE NAME */}
        <SelectField
          label="Vaccine Name"
          name="vaccine_name"
          value={form.vaccine_name || ""}
          onChange={onChange}
          options={VACCINE_OPTIONS}
        />

        {/* DOSE — free-text input */}
        <InputField
          label="Dose"
          name="dose"
          type="text"
          value={form.dose || ""}
          onChange={onChange}
          placeholder="e.g. Birth Dose, 1st Dose, 2nd Dose"
          required
        />

        {/* BCG SCAR */}
        <SelectField
          label="BCG Scar"
          name="bcg_scar"
          value={form.bcg_scar || ""}
          onChange={onChange}
          options={BCG_SCAR_OPTIONS}
        />

        {/* HEPATITIS B TIMING */}
        <SelectField
          label="Hepatitis B Timing"
          name="hepb_timing"
          value={form.hepb_timing || ""}
          onChange={onChange}
          options={HEPB_TIMING_OPTIONS}
        />

        {/* FACILITY */}
        <InputField
          label="Facility"
          name="facility"
          value={form.facility}
          onChange={onChange}
          placeholder="e.g. Barangay Health Station"
        />

        {/* NEXT IMMUNIZATION VISIT */}
        <InputField
          label="Next Immunization Visit"
          name="next_visit_date"
          type="date"
          value={form.next_visit_date || ""}
          onChange={onChange}
        />

        {/* NEXT VACCINE */}
        <SelectField
          label="Vaccine Planned for Next Visit"
          name="next_vaccine_name"
          value={form.next_vaccine_name || ""}
          onChange={onChange}
          options={NEXT_VACCINE_OPTIONS}
        />

        {/* REMARKS */}
        <div className="sm:col-span-2">
          <TextAreaField
            label="Remarks"
            name="remarks"
            value={form.remarks}
            onChange={onChange}
            placeholder="Additional notes..."
          />
        </div>
      </div>
    );
  }

  if (section === "feeding") {
    return (
      <div className="space-y-5">
        <InputField
          label="Record Date"
          name="record_date"
          type="date"
          value={form.record_date}
          onChange={onChange}
          required
        />

        <SelectField
          label="Breastfeeding Status"
          name="breastfeeding_status"
          value={form.breastfeeding_status}
          onChange={onChange}
          options={[
            "Exclusive breastfeeding",
            "Mixed breastfeeding and formula",
            "Breastfeeding continued",
            "Breastfeeding stopped",
            "Not breastfeeding",
            "Not applicable",
          ]}
        />

        <SelectField
          label="Complementary Feeding Status"
          name="complementary_feeding_status"
          value={form.complementary_feeding_status}
          onChange={onChange}
          options={[
            "Not yet started",
            "Started",
            "Age-appropriate",
            "Needs improvement",
            "Not applicable",
          ]}
        />

        <InputField
          label="Age at feeding observation (months)"
          name="feeding_age_month"
          type="number"
          value={form.feeding_age_month ?? ""}
          onChange={onChange}
        />
        <TextAreaField
          label="Feeding Notes"
          name="feeding_notes"
          value={form.feeding_notes}
          onChange={onChange}
          placeholder="Describe feeding practices, concerns, or observations..."
        />
      </div>
    );
  }

  if (section === "micronutrients") {
    return (
      <div className="grid gap-5 sm:grid-cols-2">
        <InputField
          label="Supplementation Date"
          name="supplementation_date"
          type="date"
          value={form.supplementation_date}
          onChange={onChange}
          required
        />

        <InputField
          label="Supplement Name"
          name="supplement_name"
          value={form.supplement_name}
          onChange={onChange}
          placeholder="e.g. Vitamin A"
        />

        <InputField
          label="Dosage"
          name="dosage"
          value={form.dosage}
          onChange={onChange}
          placeholder="e.g. 100,000 IU"
        />

        <SelectField
          label="Status"
          name="status"
          value={form.status}
          onChange={onChange}
          options={["Given", "Completed", "Missed", "Deferred", "Referred"]}
        />

        <div className="sm:col-span-2">
          <TextAreaField
            label="Remarks"
            name="remarks"
            value={form.remarks}
            onChange={onChange}
            placeholder="Additional notes..."
          />
        </div>
      </div>
    );
  }

  if (section === "deworming") {
    return (
      <div className="grid gap-5 sm:grid-cols-2">
        <InputField
          label="Deworming Date"
          name="deworming_date"
          type="date"
          value={form.deworming_date}
          onChange={onChange}
          required
        />

        <InputField
          label="Medicine"
          name="medicine"
          value={form.medicine}
          onChange={onChange}
          placeholder="e.g. Albendazole"
        />

        <InputField
          label="Dosage"
          name="dosage"
          value={form.dosage}
          onChange={onChange}
          placeholder="e.g. 400 mg"
        />

        <SelectField
          label="Status"
          name="status"
          value={form.status}
          onChange={onChange}
          options={["Given", "Completed", "Missed", "Deferred", "Referred"]}
        />

        <div className="sm:col-span-2">
          <TextAreaField
            label="Remarks"
            name="remarks"
            value={form.remarks}
            onChange={onChange}
            placeholder="Additional notes..."
          />
        </div>
      </div>
    );
  }

  if (section === "sick") {
    return (
      <div className="space-y-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Record only an actual sick-child consultation. Routine growth
          monitoring and immunization visits must not be entered here.
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <InputField
            label="Consultation Date"
            name="consultation_date"
            type="date"
            value={form.consultation_date}
            onChange={onChange}
            required
          />
          <SelectField
            label="Diagnosis"
            name="diagnosis"
            value={form.diagnosis}
            onChange={onChange}
            options={["Diarrhea", "Pneumonia", "Other"]}
          />
          {form.diagnosis === "Other" && (
            <InputField
              label="Specify Other Diagnosis"
              name="other_diagnosis"
              value={form.other_diagnosis}
              onChange={onChange}
            />
          )}
          <SelectField
            label="Vitamin A Given?"
            name="vitamin_a_given"
            value={form.vitamin_a_given}
            onChange={onChange}
            options={["Yes", "No"]}
          />
          <InputField
            label="Vitamin A Dosage"
            name="vitamin_a_dosage"
            value={form.vitamin_a_dosage}
            onChange={onChange}
            placeholder="e.g. 100,000 IU or 200,000 IU"
          />
          {form.diagnosis === "Diarrhea" && (
            <>
              <SelectField
                label="ORS Given?"
                name="ors_given"
                value={form.ors_given}
                onChange={onChange}
                options={["Yes", "No"]}
              />
              <SelectField
                label="Zinc Given?"
                name="zinc_given"
                value={form.zinc_given}
                onChange={onChange}
                options={["Yes", "No"]}
              />
              <div className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                ORS with zinc is counted only when both ORS and zinc are
                recorded as Yes.
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <TextAreaField
              label="Referral / Facility"
              name="referral"
              value={form.referral}
              onChange={onChange}
            />
          </div>
          <div className="sm:col-span-2">
            <TextAreaField
              label="Clinical Notes"
              name="notes"
              value={form.notes}
              onChange={onChange}
              placeholder="Relevant findings and management notes..."
            />
          </div>
        </div>
      </div>
    );
  }

  if (section === "followup") {
    return (
      <div className="space-y-5">
        <InputField
          label="Follow-up Date"
          name="followup_date"
          type="date"
          value={form.followup_date}
          onChange={onChange}
          required
        />

        <InputField
          label="Purpose of visit"
          name="visit_purpose"
          type="text"
          value={form.visit_purpose ?? ""}
          onChange={onChange}
        />
        <TextAreaField
          label="Subjective"
          name="subjective"
          value={form.subjective}
          onChange={onChange}
          placeholder="What the child or caregiver reports..."
        />

        <TextAreaField
          label="Objective"
          name="objective"
          value={form.objective}
          onChange={onChange}
          placeholder="Observed findings, measurements, etc..."
        />

        <TextAreaField
          label="Assessment"
          name="assessment"
          value={form.assessment}
          onChange={onChange}
          placeholder="Assessment or impression..."
        />

        <TextAreaField
          label="Plan"
          name="plan"
          value={form.plan}
          onChange={onChange}
          placeholder="Recommended actions or follow-up plan..."
        />

        <TextAreaField
          label="Referral"
          name="referral"
          value={form.referral}
          onChange={onChange}
          placeholder="Referral information, if applicable..."
        />

        <TextAreaField
          label="Remarks"
          name="remarks"
          value={form.remarks}
          onChange={onChange}
          placeholder="Additional notes..."
        />
      </div>
    );
  }

  return null;
}

/* =============================================================
   INPUT COMPONENTS
============================================================= */

function InputField({
  label,
  name,
  type = "text",
  value,
  onChange,
  placeholder,
  required = false,
  step,
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>

      <input
        type={type}
        name={name}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        step={step}
        className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function TextAreaField({ label, name, value, onChange, placeholder }) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
      </label>

      <textarea
        name={name}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={4}
        className="w-full resize-y rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function SelectField({ label, name, value, onChange, options }) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
      </label>

      <select
        name={name}
        value={value}
        onChange={onChange}
        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      >
        <option value="">Select...</option>

        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}
