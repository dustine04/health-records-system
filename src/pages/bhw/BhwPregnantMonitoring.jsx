import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Baby,
  CalendarDays,
  ClipboardList,
  Edit,
  Eye,
  HeartPulse,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
  Save,
  Stethoscope,
  Home,
  FileText,
  MapPin,
  Truck,
  CheckCircle2,
  MessageSquare,
  Send,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import {
  getPregnancyCache,
  queuePregnancySave,
} from "../../lib/bhwPregnancyOffline";
import {
  bhwMonitoringDraftKey,
  readBhwMonitoringDraft,
  saveBhwMonitoringDraft,
  deleteBhwMonitoringDraft,
} from "../../lib/bhwMonitoringDrafts";
import {
  cachedPostpartumVisits,
  refreshPostpartumVisits,
  queuePostpartumSave,
  queuePostpartumDelete,
  cachedAncVisits,
  cachedHomeVisits,
  refreshMonitoringVisits,
  getMonitoringWomen,
  refreshMonitoringWomen,
  queueMonitoringSave,
  queueMonitoringDelete,
  syncMonitoringQueue,
  pendingMonitoringCount,
} from "../../lib/bhwMonitoringOffline";
import { Wifi, WifiOff, RefreshCw } from "lucide-react";

const safeText = (value) => (value == null ? "" : String(value));

// Decode the Midwife's labeled BEmONC assessment stored in
// pregnant_woman_visits.overall_assessment. This is strictly read-only in BHW.
const BEM_ONC_TEXT_LABELS = [
  "Repeat Blood Pressure After Rest",
  "Rest Duration Before Repeat BP (minutes)",
  "Special Needs Assessment (H1-H4)",
  "Assessment and Management Notes",
  "Emergency Signs",
  "Age at Menarche",
  "Date of Last Delivery",
  "Previous Stillbirths / Neonatal Deaths (specify)",
  "Past Medical Conditions (DM, HPN, TB, asthma, heart conditions; write NONE if none)",
  "Birth Plan",
  "Concerns",
  "Current Medical Condition",
  "Physical Examination Findings",
  "Other Laboratory Findings",
  "Other Problems",
  "Self-Care Advice",
  "Nutrition Advice",
  "Routine Follow-up Advice",
  "Labor Danger Signs Advice",
  "Breastfeeding Advice",
  "Newborn Screening Advice",
  "Birth Emergency Plan",
  "Overall Assessment",
  "Management / Management Advice",
];

const BEM_ONC_CHECK_LABELS = [
  "Previous cesarean section",
  "Blood pressure repeated after rest",
  "Respiratory rate more than 30/minute",
  "Special needs identified",
  "Previous instrumental delivery",
  "Previous third-degree tear",
  "Heavy bleeding during/after previous delivery",
  "Convulsions during previous pregnancy/delivery",
  "Convulsing",
  "Looking very ill",
  "Unconscious",
  "Severe pallor",
  "Very difficult breathing / central cyanosis",
  "Cold, moist skin / weak or fast pulse",
  "In labor",
  "Delivery is imminent",
  "Severe epigastric pain",
  "Severe headache (pre-eclampsia check)",
  "Blurred vision (pre-eclampsia check)",
  "Epigastric pain (pre-eclampsia check)",
];

function parseBEmONCAssessment(savedValue) {
  const raw = String(savedValue ?? "").trim();
  const sections = new Map();
  if (!raw) return { sections, legacy: "" };

  const chunks = raw.split(/\n\n(?=\[[^\]]+\]\n)/);
  for (const chunk of chunks) {
    const match = chunk.match(/^\[([^\]]+)\]\n([\s\S]*)$/);
    if (match) sections.set(match[1], match[2].trim());
  }

  const recognized = [...BEM_ONC_TEXT_LABELS, ...BEM_ONC_CHECK_LABELS].some(
    (label) => sections.has(label),
  );

  return { sections, legacy: recognized ? "" : raw };
}

// Offline audit outbox stores only IDs and action metadata, never clinical values.
const auditOutboxKey = (actorId) => `bhw-monitoring-audit:${actorId}`;

function getAuditOutbox(actorId) {
  try {
    return JSON.parse(localStorage.getItem(auditOutboxKey(actorId)) || "[]");
  } catch {
    return [];
  }
}

async function flushBhwMonitoringAudit(actorId) {
  if (!actorId || !navigator.onLine) return;
  const key = auditOutboxKey(actorId);
  const entries = getAuditOutbox(actorId);
  for (const entry of entries) {
    const { error } = await supabase.from("it_audit_logs").insert(entry);
    if (error) {
      console.error("BHW monitoring audit upload failed:", error);
      return;
    }
    // Remove each confirmed item immediately; failed items remain queued.
    const remaining = getAuditOutbox(actorId);
    const index = remaining.findIndex(
      (item) =>
        item.details?.client_event_id === entry.details?.client_event_id,
    );
    if (index >= 0) remaining.splice(index, 1);
    localStorage.setItem(key, JSON.stringify(remaining));
  }
}

// Read the existing monitoring outbox without creating or modifying a database.
async function readPendingMonitoringChanges(userId) {
  if (typeof indexedDB === "undefined" || !indexedDB.databases) {
    throw new Error(
      "This browser cannot list offline databases. Use a recent Chrome or Edge browser.",
    );
  }
  const databases = await indexedDB.databases();
  const matches = databases.filter(
    ({ name }) => /monitor/i.test(name || "") && /bhw|mchms/i.test(name || ""),
  );
  const changes = [];
  for (const { name } of matches) {
    const rows = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => {
        request.transaction?.abort();
        reject(new Error("Offline database was modified while opening."));
      };
      request.onerror = () =>
        reject(request.error || new Error("Cannot open offline database."));
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("queue")) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction("queue", "readonly");
        const query = tx.objectStore("queue").getAll();
        query.onsuccess = () => resolve(query.result || []);
        query.onerror = () =>
          reject(query.error || new Error("Cannot read offline queue."));
        tx.oncomplete = () => db.close();
        tx.onabort = () => db.close();
      };
    });
    for (const entry of rows) {
      const owner =
        entry.userId ??
        entry.user_id ??
        entry.bhwId ??
        entry.bhw_id ??
        entry.actorId;
      if (owner == null || String(owner) !== String(userId)) continue;
      changes.push({ ...entry, _database: name });
    }
  }
  return changes.sort((a, b) =>
    String(a.createdAt ?? a.created_at ?? "").localeCompare(
      String(b.createdAt ?? b.created_at ?? ""),
    ),
  );
}

function monitoringChangeLabel(entry) {
  const kind = String(
    entry.kind ?? entry.section ?? entry.table ?? entry.recordType ?? "",
  ).toLowerCase();
  const action = String(
    entry.action ?? entry.operation ?? entry.type ?? "",
  ).toLowerCase();
  const subject = /home/.test(kind)
    ? "Home visit"
    : /anc/.test(kind)
      ? "ANC visit"
      : "Monitoring record";
  return `${/delete|remove/.test(action) ? "Delete" : /create|insert|add/.test(action) ? "Add" : "Update"} ${subject.toLowerCase()}`;
}

// Only explicitly unarchived episodes may appear in monitoring.
const monitorable = (p) => Boolean(p?.id) && p.is_archived === false;

async function filterMonitoringWomen(userId, women, verifyOnline) {
  const cache = await getPregnancyCache(userId);
  const localRecords = new Map(cache.records.map((p) => [String(p.id), p]));
  const rows = women || [];
  const verified = new Map();
  if (verifyOnline) {
    const ids = [
      ...new Set(
        rows
          .map((w) => String(w.pregnancy?.id))
          .filter((id) => /^[1-9]\d*$/.test(id)),
      ),
    ];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from("pregnant_women")
        .select("id,is_archived")
        .in("id", ids.slice(i, i + 200));
      if (error) throw error;
      for (const p of data || []) verified.set(String(p.id), p.is_archived);
    }
  }
  return rows.flatMap((w) => {
    const p = w.pregnancy;
    if (!p?.id) return [];
    const id = String(p.id);
    const cached = localRecords.get(id);
    const archived = verifyOnline
      ? verified.get(id)
      : p.is_archived === true || cached?.is_archived === true
        ? true
        : (p.is_archived ?? cached?.is_archived);
    if (archived !== false || (cached?._pending && cached.is_archived === true))
      return [];
    return [{ ...w, pregnancy: { ...p, is_archived: false } }];
  });
}

function BhwPregnantMonitoring() {
  const storedUser = localStorage.getItem("user");
  const user = storedUser ? JSON.parse(storedUser) : null;

  const auditMonitoring = async (
    action,
    entityType,
    entityId,
    details = {},
    auditStatus = "success",
  ) => {
    if (!user?.id) return;
    const entry = {
      actor_id: Number(user.id),
      action,
      entity_type: entityType,
      entity_id: entityId == null ? null : String(entityId),
      status: auditStatus,
      details: {
        module: "BHW Pregnancy Monitoring",
        actor_role: "bhw",
        pregnancy_id: selectedWoman?.pregnancy?.id ?? null,
        client_event_id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        ...details,
      },
    };
    try {
      const key = auditOutboxKey(user.id);
      localStorage.setItem(
        key,
        JSON.stringify([...getAuditOutbox(user.id), entry]),
      );
      if (navigator.onLine) await flushBhwMonitoringAudit(user.id);
    } catch (error) {
      console.error("Unable to queue monitoring audit:", error);
    }
  };

  const [phase, setPhase] = useState("all");
  const [pregnantWomen, setPregnantWomen] = useState([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(0);
  const [showPendingChanges, setShowPendingChanges] = useState(false);
  const [pendingChanges, setPendingChanges] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [offlineError, setOfflineError] = useState("");
  const [localAreas, setLocalAreas] = useState([]);

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [selectedWoman, setSelectedWoman] = useState(null);

  const [visits, setVisits] = useState([]);
  const [homeVisits, setHomeVisits] = useState([]);

  const [loadingVisits, setLoadingVisits] = useState(false);
  const [loadingHomeVisits, setLoadingHomeVisits] = useState(false);

  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showVisitModal, setShowVisitModal] = useState(false);
  const [showHomeVisitModal, setShowHomeVisitModal] = useState(false);
  const [showPregnancyInfoModal, setShowPregnancyInfoModal] = useState(false);

  const [editingVisit, setEditingVisit] = useState(null);
  const [editingHomeVisit, setEditingHomeVisit] = useState(null);

  const [saving, setSaving] = useState(false);
  const [savingHomeVisit, setSavingHomeVisit] = useState(false);
  const [savingPregnancyInfo, setSavingPregnancyInfo] = useState(false);

  const [selectedAncVisit, setSelectedAncVisit] = useState(null);

  // Shared SMS history with the BHW and Midwife dashboards.
  const [smsLogs, setSmsLogs] = useState([]);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState("");
  const [smsSuccess, setSmsSuccess] = useState("");
  const [smsTarget, setSmsTarget] = useState(null);
  const [smsSending, setSmsSending] = useState(false);

  const [smsConsent, setSmsConsent] = useState(false);
  const [ancByPregnancy, setAncByPregnancy] = useState({});
  const [ancReady, setAncReady] = useState(false);
  const [ancError, setAncError] = useState("");
  const smsLock = useRef(false);
  const historyEpoch = useRef(0);
  const phToday = () => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .formatToParts(new Date())
        .map((p) => [p.type, p.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const dateOnly = (value) => String(value || "").slice(0, 10);
  const eligible = (p) =>
    monitorable(p) &&
    !pregnancyClosed(p) &&
    ["active", "for_review", "high_risk", "referred"].includes(
      String(p?.status || "active").toLowerCase(),
    );
  const ancStatus = (p, v) => {
    if (!eligible(p))
      return p?.date_of_delivery &&
        ["active", "for_review", "high_risk", "referred"].includes(
          String(p.status).toLowerCase(),
        )
        ? "Review pregnancy outcome"
        : "Not applicable";
    if (!v?.next_visit_date) return "No schedule";
    const start = dateOnly(v.visit_date),
      due = dateOnly(v.next_visit_date);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      due <= start
    )
      return "Invalid schedule";
    const days = (Date.parse(due) - Date.parse(phToday())) / 86400000;
    return days < 0
      ? "Missed ANC"
      : days === 0
        ? "Due today"
        : days <= 7
          ? "Upcoming"
          : "Scheduled";
  };
  const missedAnc = (visit) =>
    ancStatus(
      { id: "preview", is_archived: false, status: "active" },
      visit,
    ) === "Missed ANC";
  const openSms = (woman, visit) => {
    if (!monitorable(woman?.pregnancy)) return;
    setSmsConsent(false);
    setSmsError("");
    setSmsSuccess("");
    setSmsTarget({
      pregnancyId: woman.pregnancy.id,
      visitId: visit.id,
      scheduledDate: dateOnly(visit.next_visit_date),
      name: getFullName(woman),
    });
  };

  const smsLogFor = (pregnancyId, scheduledDate, visitId) => {
    const matches = smsLogs.filter(
      (log) =>
        String(log.pregnant_woman_id) === String(pregnancyId) &&
        String(log.anc_visit_id) === String(visitId) &&
        String(log.scheduled_date || "").slice(0, 10) ===
          String(scheduledDate || "").slice(0, 10),
    );
    return (
      matches.find((log) => log.status === "sent") ||
      matches.find((log) => log.status === "pending") ||
      matches[0] ||
      null
    );
  };

  const loadSmsHistory = async (ids) => {
    if (!navigator.onLine) {
      setSmsError("Connect to the internet to verify SMS status.");
      return;
    }
    const epoch = ++historyEpoch.current;
    setSmsLoading(true);
    setSmsError("");
    try {
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("SMS session missing. Please log in again.");
      const uniqueIds = [
        ...new Set(
          ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0),
        ),
      ];
      const logs = [];
      for (let i = 0; i < uniqueIds.length; i += 500) {
        const { data, error } = await supabase.functions.invoke(
          "mchms-sms-history",
          {
            headers: { "x-mchms-session": token },
            body: { pregnancy_ids: uniqueIds.slice(i, i + 500) },
          },
        );
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        logs.push(...(data?.logs || []));
      }
      if (epoch === historyEpoch.current) setSmsLogs(logs);
    } catch (error) {
      console.error("BHW monitoring SMS history:", error);
      if (epoch === historyEpoch.current)
        setSmsError(error?.message || "SMS status unavailable.");
    } finally {
      if (epoch === historyEpoch.current) setSmsLoading(false);
    }
  };

  const sendManualSms = async () => {
    if (
      !smsTarget ||
      !pregnantWomen.some(
        (w) =>
          monitorable(w.pregnancy) &&
          String(w.pregnancy.id) === String(smsTarget.pregnancyId),
      ) ||
      smsLock.current ||
      !smsConsent ||
      !navigator.onLine ||
      user?.role !== "bhw" ||
      !ancReady ||
      smsLoading ||
      smsError
    )
      return;
    smsLock.current = true;
    setSmsSending(true);
    setSmsError("");
    try {
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("SMS session missing. Please log in again.");
      const { data, error } = await supabase.functions.invoke(
        "send-missed-anc-sms-manual",
        {
          headers: { "x-mchms-session": token },
          body: {
            pregnancy_id: smsTarget.pregnancyId,
            anc_visit_id: smsTarget.visitId,
            scheduled_date: smsTarget.scheduledDate,
          },
        },
      );
      if (error) {
        const details = await error.context?.json?.().catch(() => null);
        throw new Error(details?.message || details?.error || error.message);
      }
      if (!data?.success || data.sent !== 1)
        throw new Error(data?.message || "SMS was not accepted.");
      setSmsLogs((previous) => [
        {
          pregnant_woman_id: smsTarget.pregnancyId,
          anc_visit_id: smsTarget.visitId,
          scheduled_date: smsTarget.scheduledDate,
          status: "sent",
          sent_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        },
        ...previous,
      ]);
      setSmsSuccess(
        `SMS reminder successfully submitted for ${smsTarget.name}.`,
      );
      setSmsTarget(null);
      // Keep optimistic status even if history refresh fails.
      await loadSmsHistory(pregnantWomen.map((w) => w.pregnancy?.id));
    } catch (error) {
      setSmsError(error?.message || "Unable to send SMS reminder.");
    } finally {
      smsLock.current = false;
      setSmsSending(false);
    }
  };

  // =====================================================
  // ANC FORM
  // =====================================================

  const emptyForm = {
    visit_number: "",
    visit_date: "",

    emergency_signs: "",

    respiratory_rate: "",
    systolic_bp: "",
    diastolic_bp: "",
    pulse_rate: "",
    temperature: "",

    gestational_age_weeks: "",
    birth_plan: "",

    vaginal_bleeding: false,
    severe_headache: false,
    blurred_vision: false,
    severe_abdominal_pain: false,
    fetal_movement: true,

    fundal_height_cm: "",
    weight_kg: "",
    edema: false,
    concerns: "",

    multiple_pregnancy: false,
    presentation: "",
    fetal_heart_rate: "",
    transverse_or_breech: false,
    family_planning_counseled: false,

    preeclampsia_check: "",
    urine_protein: "",

    hemoglobin: "",
    anemia_tiredness: false,
    anemia_shortness_of_breath: false,
    anemia_pallor: false,

    no_fetal_movement: false,
    ruptured_membranes: false,
    fever_or_burning_urination: false,
    vaginal_discharge: false,
    coughing_or_breathing_difficulty: false,
    taking_anti_tb_drugs: false,
    smoking_alcohol_drug_use: false,
    history_of_violence: false,
    signs_of_sti_hiv: false,
    current_medical_condition: "",

    physical_exam_findings: "",
    other_laboratory_findings: "",
    other_problems: "",

    hiv_counseling: false,
    hiv_test_result: "",
    infant_feeding_counseling: false,

    tetanus_toxoid: "",
    iron_folate_given: false,
    oral_care_done: false,

    self_care_advice: false,
    nutrition_advice: false,
    routine_followup_advice: false,
    labor_danger_signs_advice: false,
    breastfeeding_advice: false,
    newborn_screening_advice: false,

    birth_emergency_plan: "",

    overall_assessment: "",
    management_advice: "",

    next_visit_date: "",
  };

  const [form, setForm] = useState(emptyForm);

  // =====================================================
  // HOME VISIT FORM
  // =====================================================

  const emptyHomeVisitForm = {
    visit_number: "",
    trimester: "",
    visit_date: "",
    findings: "",
    danger_signs: "",
    action_taken: "",
    next_visit_date: "",
  };

  const [homeVisitForm, setHomeVisitForm] = useState(emptyHomeVisitForm);

  // =====================================================
  // PREGNANCY INFORMATION FORM
  // =====================================================

  const emptyPregnancyInfoForm = {
    family_record_no: "",
    date_of_registration: "",

    gravida: "",
    para: "",
    term: "",
    preterm: "",
    abortion: "",
    living: "",

    lmp: "",
    edc: "",

    civil_status: "",
    husband_name: "",
    philhealth_no: "",
    blood_type: "",
    facility_name: "",
  };

  const [pregnancyInfoForm, setPregnancyInfoForm] = useState(
    emptyPregnancyInfoForm,
  );

  // =====================================================
  // LOCAL FORM AUTOSAVE
  // =====================================================
  const [draft, setDraft] = useState(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const draftTimer = useRef(null);
  const draftEpoch = useRef(0);
  const draftValues = useRef(null);
  const activeDraftKey = useRef(null);

  const cancelDraftTimer = () => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = null;
  };

  const resetDraft = () => {
    cancelDraftTimer();
    draftEpoch.current++;
    activeDraftKey.current = null;
    draftValues.current = null;
    setDraft(null);
    setDraftLoading(false);
    setDraftStatus("");
  };

  const restoreDraft = async (kind, pregnancyId, recordId, initial) => {
    cancelDraftTimer();
    const epoch = ++draftEpoch.current;
    setDraftLoading(true);
    setDraft(null);
    setDraftStatus("Checking saved draft...");
    const key = bhwMonitoringDraftKey(user, pregnancyId, kind, recordId);
    try {
      const saved = await readBhwMonitoringDraft(key);
      if (epoch !== draftEpoch.current) return;
      let values = initial;
      if (saved?.data) {
        const restore = window.confirm(
          `An unfinished ${kind === "home" ? "home visit" : "pregnancy information"} draft was found.\nLast saved: ${saved.savedAt ? new Date(saved.savedAt).toLocaleString() : "Previously"}\n\nRestore it?`,
        );
        if (restore) {
          values = { ...initial, ...saved.data };
          setDraftStatus("Previous draft restored");
        } else {
          await deleteBhwMonitoringDraft(key);
          setDraftStatus("Auto-save enabled");
        }
      } else {
        setDraftStatus("Auto-save enabled");
      }
      if (epoch !== draftEpoch.current) return;
      draftValues.current = values;
      activeDraftKey.current = key;
      if (kind === "home") setHomeVisitForm(values);
      else setPregnancyInfoForm(values);
      setDraft({ key, kind });
    } catch (error) {
      console.error("Draft restore failed", error);
      if (epoch !== draftEpoch.current) return;
      draftValues.current = initial;
      activeDraftKey.current = key;
      if (kind === "home") setHomeVisitForm(initial);
      else setPregnancyInfoForm(initial);
      setDraft({ key, kind });
      setDraftStatus("Draft storage unavailable");
    } finally {
      if (epoch === draftEpoch.current) setDraftLoading(false);
    }
  };

  useEffect(() => {
    if (!draft || draftLoading) return;
    const visible =
      draft.kind === "home" ? showHomeVisitModal : showPregnancyInfoModal;
    if (!visible) return;
    const values = draft.kind === "home" ? homeVisitForm : pregnancyInfoForm;
    draftValues.current = values;
    cancelDraftTimer();
    setDraftStatus("Saving draft...");
    const key = draft.key;
    const snapshot = { ...values };
    draftTimer.current = setTimeout(async () => {
      try {
        await saveBhwMonitoringDraft(user, key, snapshot);
        if (activeDraftKey.current === key)
          setDraftStatus("Draft saved on this device");
      } catch (error) {
        console.error("Draft autosave failed", error);
        if (activeDraftKey.current === key) setDraftStatus("Draft save failed");
      }
    }, 700);
    return cancelDraftTimer;
  }, [
    draft,
    draftLoading,
    homeVisitForm,
    pregnancyInfoForm,
    showHomeVisitModal,
    showPregnancyInfoModal,
  ]);

  const closeDraftModal = async (kind) => {
    if (draftLoading || savingHomeVisit || savingPregnancyInfo) return;
    cancelDraftTimer();
    try {
      if (draft && draft.kind === kind) {
        await saveBhwMonitoringDraft(user, draft.key, draftValues.current);
      }
    } catch (error) {
      alert("Unable to save unfinished draft. Please retry before closing.");
      return;
    }
    resetDraft();
    if (kind === "home") {
      setShowHomeVisitModal(false);
      setEditingHomeVisit(null);
    } else setShowPregnancyInfoModal(false);
  };

  const discardDraft = async () => {
    if (!draft || !window.confirm("Discard unfinished changes?")) return;
    cancelDraftTimer();
    try {
      await deleteBhwMonitoringDraft(draft.key);
      const kind = draft.kind;
      resetDraft();
      if (kind === "home") {
        setShowHomeVisitModal(false);
        setEditingHomeVisit(null);
      } else setShowPregnancyInfoModal(false);
    } catch (error) {
      alert(error.message);
    }
  };

  const DraftNotice = ({ kind }) => (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-green-50 border border-green-100 px-4 py-3 text-sm text-green-800">
      <span>
        {draftLoading
          ? "Restoring saved draft..."
          : draftStatus || "Auto-save enabled"}
      </span>
      {draft?.kind === kind && (
        <button
          type="button"
          onClick={discardDraft}
          className="text-red-600 font-medium hover:underline"
        >
          Discard draft
        </button>
      )}
    </div>
  );

  // =====================================================
  // INITIAL LOAD
  // =====================================================

  useEffect(() => {
    const connected = () => setOnline(true);
    const disconnected = () => setOnline(false);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    return () => {
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
    };
  }, []);
  useEffect(() => {
    if (user?.id) fetchPregnantWomen();
  }, [user?.id]);
  useEffect(() => {
    if (online && user?.id) runSync();
  }, [online, user?.id]);
  useEffect(() => {
    let cancelled = false;
    setAncReady(false);
    setAncError("");
    if (!online || user?.role !== "bhw" || loading) return;
    const ids = [
      ...new Set(
        pregnantWomen
          .map((w) => Number(w.pregnancy?.id))
          .filter((id) => Number.isSafeInteger(id) && id > 0),
      ),
    ];
    (async () => {
      try {
        const map = {};
        for (const id of ids) {
          const { data, error } = await supabase
            .from("pregnant_woman_visits")
            .select(
              "id,pregnant_woman_id,visit_number,visit_date,next_visit_date",
            )
            .eq("pregnant_woman_id", id)
            .order("visit_date", { ascending: false, nullsFirst: false })
            .order("visit_number", { ascending: false, nullsFirst: false })
            .order("id", { ascending: false })
            .limit(1);
          if (error) throw error;
          if (cancelled) return;
          map[id] = data?.[0] || null;
        }
        if (cancelled) return;
        setAncByPregnancy(map);
        await loadSmsHistory(ids);
        if (!cancelled) setAncReady(true);
      } catch (error) {
        if (!cancelled)
          setAncError(error.message || "Unable to verify ANC appointments.");
      }
    })();
    return () => {
      cancelled = true;
      historyEpoch.current++;
    };
  }, [online, user?.id, pregnantWomen, loading]);

  const runSync = async () => {
    if (!user?.id || !navigator.onLine || syncing) return;
    setSyncing(true);
    try {
      await syncMonitoringQueue(user.id);
      await flushBhwMonitoringAudit(user.id);
      await fetchPregnantWomen();
      if (selectedWoman?.pregnancy?.id) {
        const data = await refreshMonitoringVisits(
          user.id,
          selectedWoman.pregnancy.id,
        );
        setVisits(await attachMaternalAssessments(data.anc));
        setHomeVisits(data.homes);
      }
      setOfflineError("");
    } catch (error) {
      setOfflineError(
        error.message ||
          "Synchronization failed. Pending changes were retained.",
      );
    } finally {
      setPending(await pendingMonitoringCount(user.id));
      setSyncing(false);
    }
  };

  const loadPendingChanges = async () => {
    if (!user?.id) return;
    setPendingLoading(true);
    setPendingError("");
    try {
      setPendingChanges(await readPendingMonitoringChanges(user.id));
      setPending(await pendingMonitoringCount(user.id));
    } catch (error) {
      setPendingError(error.message || "Unable to read pending changes.");
    } finally {
      setPendingLoading(false);
    }
  };

  useEffect(() => {
    if (showPendingChanges) void loadPendingChanges();
  }, [showPendingChanges, pending]);

  // =====================================================
  // GET PREGNANT WOMEN
  // =====================================================

  const fetchPregnantWomen = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const cached = await getMonitoringWomen(user.id);
      setLocalAreas(cached.areas);
      setPregnantWomen(
        await filterMonitoringWomen(user.id, cached.women, false),
      );
      if (navigator.onLine) {
        try {
          const fresh = await refreshMonitoringWomen(user.id);
          setLocalAreas(fresh.areas);
          setPregnantWomen(
            await filterMonitoringWomen(user.id, fresh.women, true),
          );
          setOfflineError("");
        } catch (error) {
          setPregnantWomen([]);
          setOfflineError(`Unable to verify archive status: ${error.message}`);
        }
      }
      setPending(await pendingMonitoringCount(user.id));
    } catch (error) {
      setPregnantWomen([]);
      setOfflineError(error.message || "Unable to load offline data");
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // OPEN WOMAN
  // =====================================================

  useEffect(() => {
    if (loading) return;
    if (
      selectedWoman &&
      !pregnantWomen.some(
        (w) => String(w.pregnancy.id) === String(selectedWoman.pregnancy.id),
      )
    ) {
      if (draft?.key && draftValues.current) {
        void saveBhwMonitoringDraft(user, draft.key, draftValues.current).catch(
          console.error,
        );
      }
      resetDraft();
      setSelectedWoman(null);
      setShowDetailsModal(false);
      setShowVisitModal(false);
      setShowHomeVisitModal(false);
      setShowPregnancyInfoModal(false);
    }
    if (
      smsTarget &&
      !pregnantWomen.some(
        (w) => String(w.pregnancy.id) === String(smsTarget.pregnancyId),
      )
    )
      setSmsTarget(null);
  }, [loading, pregnantWomen, selectedWoman, smsTarget]);

  const openWoman = async (woman) => {
    if (!monitorable(woman?.pregnancy)) return;
    setSelectedWoman(woman);
    setShowDetailsModal(true);
    setVisits([]);
    setHomeVisits([]);
    setSmsSuccess("");
    void auditMonitoring(
      "bhw_pregnancy_monitoring_viewed",
      "pregnant_women",
      woman.pregnancy.id,
      { pregnancy_id: woman.pregnancy.id },
    );

    await Promise.all([
      fetchVisits(woman.pregnancy.id),
      fetchHomeVisits(woman.pregnancy.id),
    ]);
  };

  // =====================================================
  // GET ANC VISITS + LINKED FHSIS 2026 B1 MATERNAL ASSESSMENTS
  // BHW access is read-only; clinical records remain Midwife-managed.
  // =====================================================

  const attachMaternalAssessments = async (ancRows = []) => {
    const rows = Array.isArray(ancRows) ? ancRows : [];
    const ids = rows.map((visit) => visit?.id).filter(Boolean);
    if (!ids.length || !navigator.onLine) return rows;

    try {
      const assessments = [];
      for (let index = 0; index < ids.length; index += 200) {
        const { data, error } = await supabase
          .from("maternal_assessments")
          .select("*")
          .in("pregnant_woman_visit_id", ids.slice(index, index + 200));
        if (error) throw error;
        assessments.push(...(data || []));
      }

      const byVisitId = new Map(
        assessments.map((assessment) => [
          String(assessment.pregnant_woman_visit_id),
          assessment,
        ]),
      );
      return rows.map((visit) => ({
        ...visit,
        maternal_assessment:
          byVisitId.get(String(visit.id)) || visit.maternal_assessment || null,
      }));
    } catch (error) {
      console.error("BHW: unable to load linked maternal assessments:", error);
      // Keep ANC visit history available even if B1 read permission is unavailable.
      return rows.map((visit) => ({
        ...visit,
        maternal_assessment: visit.maternal_assessment || null,
        maternal_assessment_load_error: true,
      }));
    }
  };

  const fetchVisits = async (pregnantWomanId) => {
    setLoadingVisits(true);
    try {
      setVisits(await cachedAncVisits(user.id, pregnantWomanId));
      if (navigator.onLine) {
        try {
          const data = await refreshMonitoringVisits(user.id, pregnantWomanId);
          setVisits(await attachMaternalAssessments(data.anc));
          setHomeVisits(data.homes);
        } catch (error) {
          setOfflineError(`Using cached visits: ${error.message}`);
        }
      }
    } catch (error) {
      setOfflineError(error.message);
    } finally {
      setLoadingVisits(false);
    }
  };

  // =====================================================
  // GET HOME VISITS
  // =====================================================

  const fetchHomeVisits = async (pregnantWomanId) => {
    setLoadingHomeVisits(true);
    try {
      setHomeVisits(await cachedHomeVisits(user.id, pregnantWomanId));
      if (navigator.onLine) {
        try {
          const data = await refreshMonitoringVisits(user.id, pregnantWomanId);
          setHomeVisits(data.homes);
          setVisits(await attachMaternalAssessments(data.anc));
        } catch (error) {
          setOfflineError(`Using cached visits: ${error.message}`);
        }
      }
    } catch (error) {
      setOfflineError(error.message);
    } finally {
      setLoadingHomeVisits(false);
    }
  };

  // =====================================================
  // PREGNANCY INFORMATION
  // =====================================================

  const openPregnancyInfo = async () => {
    if (!monitorable(selectedWoman?.pregnancy)) return;
    if (!selectedWoman?.pregnancy?.id) return;
    const pregnancy = selectedWoman.pregnancy;
    const initial = {
      family_record_no: safeText(pregnancy.family_record_no),
      date_of_registration: safeText(pregnancy.date_of_registration),
      gravida: pregnancy.gravida ?? "",
      para: pregnancy.para ?? "",
      term: pregnancy.term ?? "",
      preterm: pregnancy.preterm ?? "",
      abortion: pregnancy.abortion ?? "",
      living: pregnancy.living ?? "",
      lmp: safeText(pregnancy.lmp),
      edc: safeText(pregnancy.edc),
      civil_status: safeText(pregnancy.civil_status),
      husband_name: safeText(pregnancy.husband_name),
      philhealth_no: safeText(pregnancy.philhealth_no),
      blood_type: safeText(pregnancy.blood_type),
      facility_name: safeText(pregnancy.facility_name),
    };
    setShowPregnancyInfoModal(true);
    await restoreDraft("pregnancy", pregnancy.id, pregnancy.id, initial);
  };

  const handlePregnancyInfoChange = (e) => {
    const { name, value } = e.target;

    setPregnancyInfoForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const savePregnancyInfo = async (e) => {
    if (!monitorable(selectedWoman?.pregnancy)) {
      e.preventDefault();
      return;
    }
    e.preventDefault();

    if (!selectedWoman || draftLoading || draft?.kind !== "pregnancy") return;

    try {
      setSavingPregnancyInfo(true);

      const data = {
        family_record_no: pregnancyInfoForm.family_record_no.trim() || null,

        date_of_registration: pregnancyInfoForm.date_of_registration || null,

        gravida: pregnancyInfoForm.gravida
          ? Number(pregnancyInfoForm.gravida)
          : null,

        para: pregnancyInfoForm.para ? Number(pregnancyInfoForm.para) : null,

        term: pregnancyInfoForm.term ? Number(pregnancyInfoForm.term) : null,

        preterm: pregnancyInfoForm.preterm
          ? Number(pregnancyInfoForm.preterm)
          : null,

        abortion: pregnancyInfoForm.abortion
          ? Number(pregnancyInfoForm.abortion)
          : null,

        living: pregnancyInfoForm.living
          ? Number(pregnancyInfoForm.living)
          : null,

        lmp: pregnancyInfoForm.lmp || null,
        edc: pregnancyInfoForm.edc || null,

        civil_status: pregnancyInfoForm.civil_status.trim() || null,

        husband_name: pregnancyInfoForm.husband_name.trim() || null,

        philhealth_no: pregnancyInfoForm.philhealth_no.trim() || null,

        blood_type: pregnancyInfoForm.blood_type.trim() || null,

        facility_name: pregnancyInfoForm.facility_name.trim() || null,
      };

      cancelDraftTimer();
      await queuePregnancySave(user.id, selectedWoman.pregnancy, data);
      await auditMonitoring(
        "bhw_pregnancy_info_queued",
        "pregnant_women",
        selectedWoman.pregnancy.id,
        { changed_fields: Object.keys(data), queue_state: "local_pending" },
      );
      try {
        await deleteBhwMonitoringDraft(draft.key);
      } catch (error) {
        console.error("Draft cleanup failed", error);
      }
      resetDraft();
      const updated = { ...selectedWoman.pregnancy, ...data, _pending: true };
      setSelectedWoman((prev) => ({ ...prev, pregnancy: updated }));
      setPregnantWomen((prev) =>
        prev.map((w) =>
          String(w.pregnancy.id) === String(updated.id)
            ? { ...w, pregnancy: updated }
            : w,
        ),
      );
      setPending(await pendingMonitoringCount(user.id));
      setShowPregnancyInfoModal(false);

      alert(
        "Pregnancy information saved locally. It will synchronize when online.",
      );
    } catch (error) {
      console.error("Error updating pregnancy information:", error);
      await auditMonitoring(
        "bhw_pregnancy_info_queue_failed",
        "pregnant_women",
        selectedWoman?.pregnancy?.id,
        { error_code: error.code || "queue_failed" },
        "failed",
      );
      alert(error.message || "Failed to update pregnancy information.");
    } finally {
      setSavingPregnancyInfo(false);
    }
  };

  // =====================================================
  // ADD ANC VISIT
  // =====================================================

  const openAddVisit = () => {
    const usedVisits = visits.map((visit) => Number(visit.visit_number));

    let nextVisit = "";

    for (let i = 1; i <= 8; i++) {
      if (!usedVisits.includes(i)) {
        nextVisit = String(i);
        break;
      }
    }

    if (!nextVisit) {
      alert("All 8 ANC visits have already been recorded.");
      return;
    }

    setEditingVisit(null);

    setForm({
      ...emptyForm,
      visit_number: nextVisit,
      visit_date: new Date().toISOString().split("T")[0],
    });

    setShowVisitModal(true);
  };

  // =====================================================
  // EDIT ANC VISIT
  // =====================================================

  const openEditVisit = (visit) => {
    setEditingVisit(visit);

    setForm({
      ...emptyForm,

      ...visit,

      visit_number: safeText(visit.visit_number),
      visit_date: safeText(visit.visit_date),

      emergency_signs: safeText(visit.emergency_signs),
      birth_plan: safeText(visit.birth_plan),
      concerns: safeText(visit.concerns),
      presentation: safeText(visit.presentation),
      preeclampsia_check: safeText(visit.preeclampsia_check),
      urine_protein: safeText(visit.urine_protein),

      current_medical_condition: safeText(visit.current_medical_condition),

      physical_exam_findings: safeText(visit.physical_exam_findings),

      other_laboratory_findings: safeText(visit.other_laboratory_findings),

      other_problems: safeText(visit.other_problems),

      hiv_test_result: safeText(visit.hiv_test_result),
      tetanus_toxoid: safeText(visit.tetanus_toxoid),

      birth_emergency_plan: safeText(visit.birth_emergency_plan),

      overall_assessment: safeText(visit.overall_assessment),

      management_advice: safeText(visit.management_advice),

      next_visit_date: safeText(visit.next_visit_date),

      respiratory_rate: visit.respiratory_rate ?? "",
      systolic_bp: visit.systolic_bp ?? "",
      diastolic_bp: visit.diastolic_bp ?? "",
      pulse_rate: visit.pulse_rate ?? "",
      temperature: visit.temperature ?? "",

      gestational_age_weeks: visit.gestational_age_weeks ?? "",

      fundal_height_cm: visit.fundal_height_cm ?? "",

      weight_kg: visit.weight_kg ?? "",

      fetal_heart_rate: visit.fetal_heart_rate ?? "",

      hemoglobin: visit.hemoglobin ?? "",

      vaginal_bleeding: !!visit.vaginal_bleeding,
      severe_headache: !!visit.severe_headache,
      blurred_vision: !!visit.blurred_vision,
      severe_abdominal_pain: !!visit.severe_abdominal_pain,

      fetal_movement:
        visit.fetal_movement == null ? true : !!visit.fetal_movement,

      edema: !!visit.edema,

      multiple_pregnancy: !!visit.multiple_pregnancy,

      transverse_or_breech: !!visit.transverse_or_breech,

      family_planning_counseled: !!visit.family_planning_counseled,

      anemia_tiredness: !!visit.anemia_tiredness,

      anemia_shortness_of_breath: !!visit.anemia_shortness_of_breath,

      anemia_pallor: !!visit.anemia_pallor,

      no_fetal_movement: !!visit.no_fetal_movement,

      ruptured_membranes: !!visit.ruptured_membranes,

      fever_or_burning_urination: !!visit.fever_or_burning_urination,

      vaginal_discharge: !!visit.vaginal_discharge,

      coughing_or_breathing_difficulty:
        !!visit.coughing_or_breathing_difficulty,

      taking_anti_tb_drugs: !!visit.taking_anti_tb_drugs,

      smoking_alcohol_drug_use: !!visit.smoking_alcohol_drug_use,

      history_of_violence: !!visit.history_of_violence,

      signs_of_sti_hiv: !!visit.signs_of_sti_hiv,

      hiv_counseling: !!visit.hiv_counseling,

      infant_feeding_counseling: !!visit.infant_feeding_counseling,

      iron_folate_given: !!visit.iron_folate_given,

      oral_care_done: !!visit.oral_care_done,

      self_care_advice: !!visit.self_care_advice,

      nutrition_advice: !!visit.nutrition_advice,

      routine_followup_advice: !!visit.routine_followup_advice,

      labor_danger_signs_advice: !!visit.labor_danger_signs_advice,

      breastfeeding_advice: !!visit.breastfeeding_advice,

      newborn_screening_advice: !!visit.newborn_screening_advice,
    });

    setShowVisitModal(true);
  };

  // =====================================================
  // ANC FORM CHANGE
  // =====================================================

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  // =====================================================
  // SAVE ANC VISIT
  // =====================================================

  const handleSubmit = async (event) => {
    event?.preventDefault?.();
    alert(
      "ANC clinical records are read-only for BHW. They are managed by the Midwife.",
    );
  };

  // =====================================================
  // DELETE ANC VISIT
  // =====================================================

  const handleDeleteVisit = async (event) => {
    event?.preventDefault?.();
    alert(
      "ANC clinical records are read-only for BHW. They are managed by the Midwife.",
    );
  };

  // =====================================================
  // HOME VISIT
  // =====================================================

  const openAddHomeVisit = async () => {
    if (!monitorable(selectedWoman?.pregnancy)) return;
    if (pregnancyClosed(selectedWoman?.pregnancy))
      return alert("Prenatal visits are closed for this pregnancy.");
    if (!selectedWoman?.pregnancy?.id) return;
    const used = homeVisits.map((v) => Number(v.visit_number));
    const next = [1, 2, 3, 4].find((n) => !used.includes(n));
    if (!next) return alert("All 4 home visits have already been recorded.");
    setEditingHomeVisit(null);
    setShowHomeVisitModal(true);
    const local = new Date();
    const date = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
    await restoreDraft("home", selectedWoman.pregnancy.id, "new", {
      ...emptyHomeVisitForm,
      visit_number: String(next),
      visit_date: date,
    });
  };

  const openEditHomeVisit = async (visit) => {
    if (!monitorable(selectedWoman?.pregnancy)) return;
    if (!selectedWoman?.pregnancy?.id) return;
    setEditingHomeVisit(visit);
    setShowHomeVisitModal(true);
    await restoreDraft("home", selectedWoman.pregnancy.id, visit.id, {
      visit_number: safeText(visit.visit_number),
      trimester: safeText(visit.trimester),
      visit_date: safeText(visit.visit_date),
      findings: safeText(visit.findings),
      danger_signs: safeText(visit.danger_signs),
      action_taken: safeText(visit.action_taken),
      next_visit_date: safeText(visit.next_visit_date),
    });
  };

  const handleHomeVisitChange = (e) => {
    const { name, value } = e.target;

    setHomeVisitForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const saveHomeVisit = async (e) => {
    if (!monitorable(selectedWoman?.pregnancy)) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    if (!selectedWoman || draftLoading || draft?.kind !== "home") return;
    if (!homeVisitForm.visit_number || !homeVisitForm.visit_date) {
      alert("Visit number and date are required.");
      return;
    }
    setSavingHomeVisit(true);
    try {
      const data = {
        pregnant_woman_id: selectedWoman.pregnancy.id,
        visit_number: Number(homeVisitForm.visit_number),
        trimester: homeVisitForm.trimester.trim() || null,
        visit_date: homeVisitForm.visit_date,
        findings: homeVisitForm.findings.trim() || null,
        danger_signs: homeVisitForm.danger_signs.trim() || null,
        action_taken: homeVisitForm.action_taken.trim() || null,
        next_visit_date: homeVisitForm.next_visit_date || null,
        recorded_by: user.id,
        updated_at: new Date().toISOString(),
      };
      await queueMonitoringSave(
        user.id,
        selectedWoman.pregnancy.id,
        "homes",
        editingHomeVisit,
        data,
      );
      await auditMonitoring(
        editingHomeVisit
          ? "bhw_home_visit_update_queued"
          : "bhw_home_visit_create_queued",
        "pregnant_woman_home_visits",
        editingHomeVisit?.id,
        { visit_number: data.visit_number, queue_state: "local_pending" },
      );
      cancelDraftTimer();
      try {
        await deleteBhwMonitoringDraft(draft.key);
      } catch (error) {
        console.error("Draft cleanup failed", error);
      }
      resetDraft();
      setHomeVisits(
        await cachedHomeVisits(user.id, selectedWoman.pregnancy.id),
      );
      setPending(await pendingMonitoringCount(user.id));
      setShowHomeVisitModal(false);
      alert("Home visit saved offline-first. Use Sync Now when connected.");
    } catch (error) {
      await auditMonitoring(
        "bhw_home_visit_save_queue_failed",
        "pregnant_woman_home_visits",
        editingHomeVisit?.id,
        { error_code: error.code || "queue_failed" },
        "failed",
      );
      alert(error.message || "Could not save home visit");
    } finally {
      setSavingHomeVisit(false);
    }
  };

  const handleDeleteHomeVisit = async (visit) => {
    if (!monitorable(selectedWoman?.pregnancy)) return;
    if (!window.confirm(`Delete Home Visit ${visit.visit_number}?`)) return;
    try {
      await queueMonitoringDelete(
        user.id,
        selectedWoman.pregnancy.id,
        "homes",
        visit,
      );
      await auditMonitoring(
        "bhw_home_visit_delete_queued",
        "pregnant_woman_home_visits",
        visit.id,
        { visit_number: visit.visit_number, queue_state: "local_pending" },
      );
      setHomeVisits(
        await cachedHomeVisits(user.id, selectedWoman.pregnancy.id),
      );
      setPending(await pendingMonitoringCount(user.id));
    } catch (error) {
      await auditMonitoring(
        "bhw_home_visit_delete_queue_failed",
        "pregnant_woman_home_visits",
        visit.id,
        { error_code: error.code || "queue_failed" },
        "failed",
      );
      alert(error.message || "Could not delete home visit");
    }
  };

  // =====================================================
  // CLOSE MODALS
  // =====================================================

  const closeDetailsModal = () => {
    setShowDetailsModal(false);
    setSelectedWoman(null);
    setVisits([]);
    setHomeVisits([]);
  };

  const closeVisitModal = () => {
    if (saving) return;

    setShowVisitModal(false);
    setEditingVisit(null);
    setForm(emptyForm);
  };

  const closeHomeVisitModal = () => closeDraftModal("home");
  const closePregnancyInfoModal = () => closeDraftModal("pregnancy");

  // =====================================================
  // FILTER
  // =====================================================

  const filteredWomen = useMemo(() => {
    const text = search.toLowerCase().trim();

    const scoped = pregnantWomen.filter(
      (w) =>
        monitorable(w.pregnancy) &&
        (phase === "all" ||
          (phase === "postpartum"
            ? postpartumEligible(w.pregnancy)
            : !pregnancyClosed(w.pregnancy))),
    );
    if (!text) return scoped;

    return scoped.filter((woman) => {
      const fullName = [woman.first_name, woman.middle_name, woman.last_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return (
        fullName.includes(text) ||
        woman.households?.household_code?.toLowerCase().includes(text) ||
        woman.households?.local_areas?.name?.toLowerCase().includes(text) ||
        woman.households?.local_areas?.barangays?.name
          ?.toLowerCase()
          .includes(text)
      );
    });
  }, [pregnantWomen, search, phase]);

  const getFullName = (woman) =>
    [woman.first_name, woman.middle_name, woman.last_name]
      .filter(Boolean)
      .join(" ");

  const getVisitLabel = (number) => {
    const labels = {
      1: "1st",
      2: "2nd",
      3: "3rd",
      4: "4th",
      5: "5th",
      6: "6th",
      7: "7th",
      8: "8th",
    };

    return labels[number] || `${number}th`;
  };

  if (!user) return null;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* =====================================================
            HEADER
        ===================================================== */}

        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-gray-800">
            Pregnancy Monitoring
          </h2>

          <p className="text-gray-500 mt-1">
            Monitor pregnancy registration, home visits, antenatal care, and
            pregnancy outcomes and postpartum follow-up.
          </p>
        </div>

        {smsSuccess && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
          >
            <span className="flex items-start gap-2">
              <CheckCircle2 size={18} className="shrink-0" />
              {smsSuccess}
            </span>
            <button
              type="button"
              onClick={() => setSmsSuccess("")}
              aria-label="Dismiss SMS success"
            >
              <X size={18} />
            </button>
          </div>
        )}
        {smsError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <span>{smsError}</span>
            <button
              type="button"
              onClick={() => setSmsError("")}
              aria-label="Dismiss SMS error"
            >
              <X size={18} />
            </button>
          </div>
        )}
        {smsTarget && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Confirm SMS reminder"
              className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            >
              <h3 className="text-lg font-semibold text-gray-900">
                Send ANC SMS reminder?
              </h3>
              <p className="mt-3 text-sm text-gray-600">
                Send a reminder to <strong>{smsTarget.name}</strong> for the
                missed ANC appointment on{" "}
                <strong>{smsTarget.scheduledDate}</strong>?
              </p>
              <p className="mt-2 text-xs text-gray-500">
                The message is sent through Semaphore. Acceptance does not
                confirm delivery.
              </p>
              <label className="mt-4 flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={smsConsent}
                  onChange={(e) => setSmsConsent(e.target.checked)}
                  disabled={smsSending}
                />
                I confirm the resident authorized reminders to their registered
                mobile number.
              </label>
              {smsError && (
                <p className="mt-3 text-sm text-red-600">{smsError}</p>
              )}
              <div className="mt-5 flex justify-end gap-3">
                <button
                  type="button"
                  disabled={smsSending}
                  onClick={() => setSmsTarget(null)}
                  className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    smsSending ||
                    !online ||
                    !smsConsent ||
                    !ancReady ||
                    smsLoading ||
                    Boolean(smsError)
                  }
                  onClick={sendManualSms}
                  className="rounded-lg bg-pink-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {smsSending ? "Sending..." : "Confirm Send"}
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          {online ? (
            <Wifi size={18} className="text-green-600" />
          ) : (
            <WifiOff size={18} className="text-amber-600" />
          )}
          <span className="text-sm font-medium">
            {online ? "Online" : "Offline — cached records"}
          </span>
          <span className="text-sm text-gray-500">
            Pending monitoring changes: {pending}
          </span>
          <button
            type="button"
            onClick={() => setShowPendingChanges(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
          >
            <FileText size={15} /> View Pending Changes
          </button>
          <button
            type="button"
            onClick={runSync}
            disabled={!online || syncing}
            className="ml-auto inline-flex items-center gap-2 rounded-lg bg-pink-600 px-3 py-2 text-sm text-white disabled:opacity-50"
          >
            <RefreshCw size={15} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing..." : "Sync Now"}
          </button>
          {offlineError && (
            <p className="w-full text-xs text-amber-700" role="alert">
              {offlineError}
            </p>
          )}
        </div>

        {showPendingChanges && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-3">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="monitoring-pending-title"
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
            >
              <div className="flex items-start justify-between gap-3 border-b p-5">
                <div>
                  <h3
                    id="monitoring-pending-title"
                    className="text-lg font-semibold"
                  >
                    Pending monitoring changes
                  </h3>
                  <p className="mt-1 text-sm text-gray-500">
                    Changes queued on this device awaiting synchronization.
                    Unfinished drafts are separate.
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
                    Reading offline queue...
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
                    No readable pending monitoring changes found for this
                    account on this device.
                    {pending > 0 &&
                      " Your offline helper may use a different database name or queue structure; verify bhwMonitoringOffline.js."}
                  </p>
                ) : (
                  pendingChanges.map((entry, index) => (
                    <div
                      key={`${entry._database}-${entry.id ?? entry.uuid ?? index}`}
                      className="rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium text-gray-800">
                          {monitoringChangeLabel(entry)}
                        </p>
                        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
                          Awaiting sync
                        </span>
                      </div>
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
                  className="rounded-lg bg-pink-600 px-4 py-2 text-sm font-medium text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================
            ASSIGNED AREAS
        ===================================================== */}

        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-pink-50 flex items-center justify-center">
              <HeartPulse size={20} className="text-pink-600" />
            </div>

            <div>
              <p className="text-sm text-gray-500">Assigned Purok/Sitio</p>

              <div className="flex flex-wrap gap-2 mt-1">
                {localAreas.length > 0 ? (
                  localAreas.map((area) => (
                    <span
                      key={area.id}
                      className="text-sm font-medium text-gray-700 bg-gray-100 px-2.5 py-1 rounded-md"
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

        {/* =====================================================
            SEARCH
        ===================================================== */}

        <div className="flex flex-wrap gap-2">
          {[
            ["all", "All records"],
            ["prenatal", "Prenatal"],
            ["postpartum", "Postpartum"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setPhase(value)}
              className={`rounded-lg border px-4 py-2 text-sm ${phase === value ? "bg-pink-600 text-white" : "bg-white text-gray-700"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search
            size={19}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />

          <input
            type="text"
            placeholder="Search pregnant women..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-3 bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-pink-500"
          />
        </div>

        {ancError && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {ancError}
          </p>
        )}
        {/* =====================================================
            TABLE
        ===================================================== */}

        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-gray-500">
              Loading pregnant women...
            </div>
          ) : filteredWomen.length === 0 ? (
            <div className="p-10 text-center">
              <Baby size={40} className="mx-auto text-gray-300" />

              <p className="text-gray-500 mt-3">No pregnant women found.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Pregnant Woman
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Household
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Purok/Sitio
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      LMP
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      EDC
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      ANC
                    </th>

                    <th className="text-left px-6 py-4 font-semibold text-gray-600">
                      Status
                    </th>
                    <th className="text-right px-6 py-4 font-semibold text-gray-600">
                      Action
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {filteredWomen.map((woman) => {
                    const pregnancy = woman.pregnancy || {};
                    const latest = ancByPregnancy[pregnancy.id];
                    const status = ancStatus(pregnancy, latest);
                    const log = smsLogFor(
                      pregnancy.id,
                      latest?.next_visit_date,
                      latest?.id,
                    );
                    const canSend =
                      online &&
                      ancReady &&
                      !smsLoading &&
                      !smsError &&
                      !log &&
                      status === "Missed ANC";

                    return (
                      <tr key={pregnancy.id} className="hover:bg-gray-50">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-pink-50 flex items-center justify-center">
                              <UserRound size={18} className="text-pink-600" />
                            </div>

                            <div>
                              <p className="font-medium text-gray-800">
                                {getFullName(woman)}
                              </p>

                              <p className="text-xs text-gray-500">
                                {woman.contact_number || "No contact"}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {woman.households?.household_code || "—"}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {woman.households?.local_areas?.name || "—"}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {pregnancy.lmp || "—"}
                        </td>

                        <td className="px-6 py-4 text-gray-600">
                          {pregnancy.edc || "—"}
                        </td>

                        <td className="px-6 py-4">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pink-50 text-pink-700 text-xs font-medium">
                            <ClipboardList size={14} />
                            {woman.visit_count || 0}/8
                          </span>
                          <div className="mt-1 text-xs font-medium text-gray-700">
                            {!online
                              ? "Offline — unverified"
                              : ancError
                                ? "ANC unavailable"
                                : !ancReady
                                  ? "Checking ANC..."
                                  : status}
                          </div>
                          {ancReady && latest?.next_visit_date && (
                            <div className="text-xs text-gray-500">
                              Next: {latest.next_visit_date}
                            </div>
                          )}
                          {ancReady && status === "Missed ANC" && (
                            <div className="text-xs text-gray-600">
                              {smsError
                                ? "SMS status unavailable"
                                : log?.status === "sent"
                                  ? "SMS accepted"
                                  : log
                                    ? `SMS ${log.status}`
                                    : "Not sent"}
                            </div>
                          )}
                        </td>

                        <td className="px-6 py-4">
                          <StatusBadge status={pregnancy.status} />
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap justify-end gap-2">
                            {canSend && (
                              <button
                                type="button"
                                onClick={() => openSms(woman, latest)}
                                className="inline-flex items-center gap-1 rounded-lg bg-pink-600 px-3 py-2 text-xs font-semibold text-white"
                              >
                                <Send size={13} /> Send SMS
                              </button>
                            )}
                            <button
                              onClick={() => openWoman(woman)}
                              title="View Pregnancy Monitoring"
                              className="p-2 rounded-lg text-pink-600 hover:bg-pink-50"
                            >
                              <Eye size={18} />
                            </button>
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
            MAIN DETAILS MODAL
        ===================================================== */}

        {showDetailsModal && selectedWoman && (
          <div className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-5 md:p-8">
            <div className="bg-white w-full h-full max-w-7xl mx-auto rounded-2xl shadow-2xl flex flex-col overflow-hidden">
              {/* HEADER */}

              <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-pink-50 flex items-center justify-center">
                    <HeartPulse size={22} className="text-pink-600" />
                  </div>

                  <div>
                    <h2 className="text-xl font-bold text-gray-800">
                      Pregnancy Monitoring
                    </h2>

                    <p className="text-sm text-gray-500">
                      {getFullName(selectedWoman)}
                    </p>
                  </div>
                </div>

                <button
                  onClick={closeDetailsModal}
                  className="p-2.5 rounded-lg hover:bg-gray-100"
                >
                  <X size={22} />
                </button>
              </div>

              {/* CONTENT */}

              <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
                {/* =================================================
                      BASIC PREGNANCY INFORMATION
                  ================================================= */}

                <section className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-pink-50 flex items-center justify-center">
                        <FileText size={20} className="text-pink-600" />
                      </div>

                      <div>
                        <h3 className="font-semibold text-gray-800">
                          Pregnancy Registration
                        </h3>

                        <p className="text-sm text-gray-500">
                          Information from the pregnancy tracking form
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={openPregnancyInfo}
                      className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 text-sm font-medium"
                    >
                      <Edit size={16} />
                      Edit
                    </button>
                  </div>

                  <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    <InfoItem label="Name" value={getFullName(selectedWoman)} />

                    <InfoItem
                      label="Household"
                      value={selectedWoman.households?.household_code}
                    />

                    <InfoItem
                      label="Purok/Sitio"
                      value={selectedWoman.households?.local_areas?.name}
                    />

                    <InfoItem
                      label="Barangay"
                      value={
                        selectedWoman.households?.local_areas?.barangays?.name
                      }
                    />

                    <InfoItem
                      label="Family Record No."
                      value={selectedWoman.pregnancy?.family_record_no}
                    />

                    <InfoItem
                      label="LMP"
                      value={selectedWoman.pregnancy?.lmp}
                    />

                    <InfoItem
                      label="EDC"
                      value={selectedWoman.pregnancy?.edc}
                    />

                    <InfoItem
                      label="Civil Status"
                      value={selectedWoman.pregnancy?.civil_status}
                    />

                    <InfoItem
                      label="Gravida"
                      value={selectedWoman.pregnancy?.gravida}
                    />

                    <InfoItem
                      label="Para"
                      value={selectedWoman.pregnancy?.para}
                    />

                    <InfoItem
                      label="Term"
                      value={selectedWoman.pregnancy?.term}
                    />

                    <InfoItem
                      label="Preterm"
                      value={selectedWoman.pregnancy?.preterm}
                    />

                    <InfoItem
                      label="Abortion"
                      value={selectedWoman.pregnancy?.abortion}
                    />

                    <InfoItem
                      label="Living"
                      value={selectedWoman.pregnancy?.living}
                    />

                    <InfoItem
                      label="Husband / Partner"
                      value={selectedWoman.pregnancy?.husband_name}
                    />

                    <InfoItem
                      label="PhilHealth No."
                      value={selectedWoman.pregnancy?.philhealth_no}
                    />

                    <InfoItem
                      label="Blood Type"
                      value={selectedWoman.pregnancy?.blood_type}
                    />

                    <InfoItem
                      label="Health Facility"
                      value={selectedWoman.pregnancy?.facility_name}
                    />
                  </div>
                </section>

                {/* =================================================
                      HOME VISITS
                  ================================================= */}

                <section className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
                        <Home size={20} className="text-green-600" />
                      </div>

                      <div>
                        <h3 className="font-semibold text-gray-800">
                          Home Visits by BHW / CHT
                        </h3>

                        <p className="text-sm text-gray-500">
                          {homeVisits.length} of 4 home visits recorded
                        </p>
                      </div>
                    </div>

                    {!pregnancyClosed(selectedWoman.pregnancy) &&
                      homeVisits.length < 4 && (
                        <button
                          onClick={openAddHomeVisit}
                          className="inline-flex items-center gap-2 px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium"
                        >
                          <Plus size={16} />
                          Add Home Visit
                        </button>
                      )}
                  </div>

                  {loadingHomeVisits ? (
                    <div className="p-10 text-center text-gray-500">
                      Loading home visits...
                    </div>
                  ) : homeVisits.length === 0 ? (
                    <div className="p-10 text-center">
                      <Home size={42} className="mx-auto text-gray-300" />

                      <p className="text-gray-500 mt-3">
                        No home visits recorded yet.
                      </p>

                      <button
                        disabled={pregnancyClosed(selectedWoman.pregnancy)}
                        onClick={openAddHomeVisit}
                        className="disabled:opacity-40 mt-4 inline-flex items-center gap-2 text-sm text-green-600 font-medium"
                      >
                        <Plus size={16} />
                        Record First Home Visit
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-white border-b border-gray-200">
                          <tr>
                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Visit
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Trimester
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Date
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Next Visit Date
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Findings
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Danger Signs
                            </th>

                            <th className="text-right px-5 py-4 font-semibold text-gray-600">
                              Actions
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-gray-100">
                          {homeVisits.map((visit) => (
                            <tr key={visit.id} className="hover:bg-gray-50">
                              <td className="px-5 py-4">
                                <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-green-50 text-green-700 font-medium text-xs">
                                  Home Visit {visit.visit_number}
                                </span>
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.trimester || "—"}
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.visit_date || "—"}
                              </td>
                              <td className="px-5 py-4">
                                {visit.next_visit_date ? (
                                  <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-green-50 text-green-700 text-xs font-medium">
                                    <CalendarDays size={14} />

                                    {new Date(
                                      `${visit.next_visit_date}T00:00:00`,
                                    ).toLocaleDateString("en-PH", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })}
                                  </span>
                                ) : (
                                  <span className="text-gray-400">
                                    Not scheduled
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-4 text-gray-600 max-w-xs">
                                <p className="truncate">
                                  {visit.findings || "—"}
                                </p>
                              </td>

                              <td className="px-5 py-4 text-gray-600 max-w-xs">
                                <p className="truncate">
                                  {visit.danger_signs || "None"}
                                </p>
                              </td>

                              <td className="px-5 py-4">
                                <div className="flex justify-end gap-2">
                                  <button
                                    onClick={() => openEditHomeVisit(visit)}
                                    className="p-2 rounded-lg text-blue-600 hover:bg-blue-50"
                                    title="Edit"
                                  >
                                    <Edit size={17} />
                                  </button>

                                  <button
                                    onClick={() => handleDeleteHomeVisit(visit)}
                                    className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                                    title="Delete"
                                  >
                                    <Trash2 size={17} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* =================================================
      ANC VISITS - READ ONLY FOR BHW
  ================================================= */}

                <section className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-pink-50 flex items-center justify-center">
                        <CalendarDays size={20} className="text-pink-600" />
                      </div>

                      <div>
                        <h3 className="font-semibold text-gray-800">
                          Antenatal Care Visits
                        </h3>

                        <p className="text-sm text-gray-500">
                          Clinical ANC records entered by the Midwife
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 px-3 py-2 bg-pink-50 text-pink-700 rounded-lg text-xs font-medium">
                      <Stethoscope size={15} />
                      Midwife Record
                    </div>
                  </div>

                  {selectedWoman?.pregnancy?.id && (
                    <div className="border-b border-gray-200 bg-white px-5 py-4">
                      {(() => {
                        const latest =
                          ancByPregnancy[selectedWoman.pregnancy.id];
                        const overdue = missedAnc(latest);
                        const closed = !eligible(selectedWoman.pregnancy);
                        const log = smsLogFor(
                          selectedWoman.pregnancy.id,
                          latest?.next_visit_date,
                          latest?.id,
                        );
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-sm">
                              <MessageSquare
                                size={17}
                                className="text-pink-600"
                              />
                              <span className="font-semibold text-gray-700">
                                ANC SMS Reminder:
                              </span>
                              <span
                                className={
                                  log?.status === "sent"
                                    ? "font-medium text-green-700"
                                    : "text-gray-600"
                                }
                              >
                                {!online
                                  ? "Offline — status unverified"
                                  : smsLoading || !ancReady
                                    ? ancError || "Checking..."
                                    : smsError
                                      ? "Status unavailable"
                                      : !latest
                                        ? "No ANC appointment"
                                        : !overdue || closed
                                          ? "No missed appointment"
                                          : log?.status === "sent"
                                            ? "SMS Sent"
                                            : log?.status === "pending"
                                              ? "Sending pending"
                                              : log?.status === "failed"
                                                ? "Previous attempt failed"
                                                : "Not sent"}
                              </span>
                              {overdue &&
                                !closed &&
                                latest?.next_visit_date && (
                                  <span className="text-xs text-gray-500">
                                    ({latest.next_visit_date})
                                  </span>
                                )}
                            </div>
                            {online &&
                              ancReady &&
                              !smsLoading &&
                              !smsError &&
                              overdue &&
                              !closed &&
                              !log && (
                                <button
                                  type="button"
                                  onClick={() => openSms(selectedWoman, latest)}
                                  className="inline-flex items-center gap-2 rounded-lg bg-pink-600 px-3 py-2 text-sm font-medium text-white hover:bg-pink-700"
                                >
                                  <Send size={15} /> Send SMS
                                </button>
                              )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  <AncIntake
                    key={selectedWoman.pregnancy.id}
                    pregnancy={selectedWoman.pregnancy}
                    user={user}
                    online={online}
                  />
                  {loadingVisits ? (
                    <div className="p-10 text-center text-gray-500">
                      Loading ANC visits...
                    </div>
                  ) : visits.length === 0 ? (
                    <div className="p-10 text-center">
                      <ClipboardList
                        size={42}
                        className="mx-auto text-gray-300"
                      />

                      <p className="text-gray-500 mt-3">
                        No ANC visits recorded yet.
                      </p>

                      <p className="text-sm text-gray-400 mt-1">
                        The Midwife will record the clinical ANC assessment.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-white border-b border-gray-200">
                          <tr>
                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Visit
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Date
                            </th>
                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Next Visit Date
                            </th>
                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Gestational Age
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Weight
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              BP
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              FHR
                            </th>

                            <th className="text-left px-5 py-4 font-semibold text-gray-600">
                              Assessment
                            </th>

                            <th className="text-right px-5 py-4 font-semibold text-gray-600">
                              Action
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-gray-100">
                          {visits.map((visit) => (
                            <tr key={visit.id} className="hover:bg-gray-50">
                              <td className="px-5 py-4">
                                <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-pink-50 text-pink-700 font-medium text-xs">
                                  <CalendarDays size={14} />
                                  Visit {visit.visit_number}
                                </span>
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.visit_date || "—"}
                              </td>
                              <td className="px-5 py-4">
                                {visit.next_visit_date ? (
                                  <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                                    <CalendarDays size={14} />

                                    {new Date(
                                      `${visit.next_visit_date}T00:00:00`,
                                    ).toLocaleDateString("en-PH", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })}
                                  </span>
                                ) : (
                                  <span className="text-gray-400">
                                    Not scheduled
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-4 text-gray-600">
                                {visit.gestational_age_weeks
                                  ? `${visit.gestational_age_weeks} weeks`
                                  : "—"}
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.weight_kg
                                  ? `${visit.weight_kg} kg`
                                  : "—"}
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.systolic_bp && visit.diastolic_bp
                                  ? `${visit.systolic_bp}/${visit.diastolic_bp}`
                                  : "—"}
                              </td>

                              <td className="px-5 py-4 text-gray-600">
                                {visit.fetal_heart_rate
                                  ? `${visit.fetal_heart_rate} bpm`
                                  : "—"}
                              </td>

                              <td className="px-5 py-3 min-w-[220px]">
                                <button
                                  type="button"
                                  onClick={() => setSelectedAncVisit(visit)}
                                  className="w-full flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-left text-xs font-medium text-blue-700 hover:bg-blue-50 hover:border-blue-200"
                                  title="View complete ANC assessment"
                                >
                                  <span className="truncate">
                                    View assessment
                                    {visit.maternal_assessment
                                      ? " + FHSIS B1"
                                      : visit.overall_assessment
                                        ? ""
                                        : " (no notes)"}
                                  </span>
                                  <span className="shrink-0 text-gray-500">
                                    View
                                  </span>
                                </button>
                              </td>

                              <td className="px-5 py-4">
                                <div className="flex justify-end">
                                  <button
                                    onClick={() => setSelectedAncVisit(visit)}
                                    className="p-2 rounded-lg text-pink-600 hover:bg-pink-50"
                                    title="View ANC Visit"
                                  >
                                    <Eye size={17} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
                <section className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
                        <CheckCircle2 size={20} className="text-blue-600" />
                      </div>

                      <div>
                        <h3 className="font-semibold text-gray-800">
                          Delivery & Pregnancy Outcome
                        </h3>

                        <p className="text-sm text-gray-500">
                          Final pregnancy outcome recorded by the Midwife.
                        </p>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-2 px-3 py-2 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium">
                      <Stethoscope size={15} />
                      Midwife Record
                    </div>
                  </div>

                  <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
                    <InfoItem
                      label="Date of Delivery"
                      value={selectedWoman.pregnancy?.date_of_delivery}
                    />

                    <InfoItem
                      label="Place of Delivery"
                      value={selectedWoman.pregnancy?.place_of_delivery}
                    />

                    <InfoItem
                      label="Pregnancy Outcome"
                      value={selectedWoman.pregnancy?.pregnancy_outcome}
                    />

                    <InfoItem
                      label="Birth Status"
                      value={selectedWoman.pregnancy?.birth_status}
                    />

                    <InfoItem
                      label="Attended By"
                      value={selectedWoman.pregnancy?.attended_by}
                    />
                  </div>
                </section>
                {postpartumEligible(selectedWoman.pregnancy) && (
                  <PostpartumVisits
                    key={selectedWoman.pregnancy.id}
                    pregnancy={selectedWoman.pregnancy}
                    user={user}
                    online={online}
                    onPending={async () =>
                      setPending(await pendingMonitoringCount(user.id))
                    }
                    syncing={syncing}
                  />
                )}
                <MaternalDeathRecords
                  key={`maternal-death-${selectedWoman.pregnancy.id}`}
                  pregnancy={selectedWoman.pregnancy}
                  online={online}
                />
              </div>
            </div>
          </div>
        )}

        {/* =====================================================
            PREGNANCY INFORMATION MODAL
        ===================================================== */}

        {showPregnancyInfoModal && selectedWoman && (
          <ModalShell
            title="Pregnancy Registration Information"
            subtitle={getFullName(selectedWoman)}
            onClose={closePregnancyInfoModal}
          >
            <form onSubmit={savePregnancyInfo} className="p-6 space-y-6">
              <DraftNotice kind="pregnancy" />
              {draftLoading ? (
                <p>Restoring saved form...</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <TextField
                      label="Family Record No."
                      name="family_record_no"
                      value={pregnancyInfoForm.family_record_no}
                      onChange={handlePregnancyInfoChange}
                    />

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Date of Registration
                      </label>

                      <input
                        type="date"
                        name="date_of_registration"
                        value={pregnancyInfoForm.date_of_registration}
                        onChange={handlePregnancyInfoChange}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        LMP
                      </label>

                      <input
                        type="date"
                        name="lmp"
                        value={pregnancyInfoForm.lmp}
                        onChange={handlePregnancyInfoChange}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        EDC / EDD
                      </label>

                      <input
                        type="date"
                        name="edc"
                        value={pregnancyInfoForm.edc}
                        onChange={handlePregnancyInfoChange}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>

                    <NumberField
                      label="Gravida"
                      name="gravida"
                      value={pregnancyInfoForm.gravida}
                      onChange={handlePregnancyInfoChange}
                    />

                    <NumberField
                      label="Para"
                      name="para"
                      value={pregnancyInfoForm.para}
                      onChange={handlePregnancyInfoChange}
                    />

                    <NumberField
                      label="Term"
                      name="term"
                      value={pregnancyInfoForm.term}
                      onChange={handlePregnancyInfoChange}
                    />

                    <NumberField
                      label="Preterm"
                      name="preterm"
                      value={pregnancyInfoForm.preterm}
                      onChange={handlePregnancyInfoChange}
                    />

                    <NumberField
                      label="Abortion"
                      name="abortion"
                      value={pregnancyInfoForm.abortion}
                      onChange={handlePregnancyInfoChange}
                    />

                    <NumberField
                      label="Living"
                      name="living"
                      value={pregnancyInfoForm.living}
                      onChange={handlePregnancyInfoChange}
                    />

                    <TextField
                      label="Civil Status"
                      name="civil_status"
                      value={pregnancyInfoForm.civil_status}
                      onChange={handlePregnancyInfoChange}
                    />

                    <TextField
                      label="Husband / Partner"
                      name="husband_name"
                      value={pregnancyInfoForm.husband_name}
                      onChange={handlePregnancyInfoChange}
                    />

                    <TextField
                      label="PhilHealth No."
                      name="philhealth_no"
                      value={pregnancyInfoForm.philhealth_no}
                      onChange={handlePregnancyInfoChange}
                    />

                    <TextField
                      label="Blood Type"
                      name="blood_type"
                      value={pregnancyInfoForm.blood_type}
                      onChange={handlePregnancyInfoChange}
                    />

                    <TextField
                      label="Health Facility"
                      name="facility_name"
                      value={pregnancyInfoForm.facility_name}
                      onChange={handlePregnancyInfoChange}
                    />
                  </div>

                  <ModalButtons
                    saving={savingPregnancyInfo}
                    saveText="Save Pregnancy Information"
                  />
                </>
              )}
            </form>
          </ModalShell>
        )}
        {/* =====================================================
    ANC VISIT VIEW MODAL - BHW READ ONLY
===================================================== */}

        {selectedAncVisit && (
          <ModalShell
            title={`ANC Visit ${selectedAncVisit.visit_number}`}
            subtitle={`Clinical record for ${selectedWoman ? getFullName(selectedWoman) : ""}`}
            onClose={() => setSelectedAncVisit(null)}
          >
            <div className="p-6 space-y-8">
              {/* ANC Visit Information */}

              <section>
                <SectionTitle
                  icon={<CalendarDays size={17} />}
                  title="ANC Visit Information"
                />

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <InfoItem
                    label="Visit Number"
                    value={`Visit ${selectedAncVisit.visit_number}`}
                  />

                  <InfoItem
                    label="Visit Date"
                    value={selectedAncVisit.visit_date}
                  />

                  <InfoItem
                    label="Gestational Age"
                    value={
                      selectedAncVisit.gestational_age_weeks
                        ? `${selectedAncVisit.gestational_age_weeks} weeks`
                        : null
                    }
                  />
                </div>
              </section>

              {/* Patient Identification Details */}
              <section>
                <SectionTitle
                  icon={<UserRound size={17} />}
                  title="Patient Identification Details"
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <InfoItem
                    label="Patient Name"
                    value={selectedWoman ? getFullName(selectedWoman) : null}
                  />
                  <InfoItem
                    label="Civil Status"
                    value={selectedWoman?.pregnancy?.civil_status}
                  />
                  <InfoItem
                    label="Husband / Partner"
                    value={selectedWoman?.pregnancy?.husband_name}
                  />
                </div>
              </section>

              {/* 1. QUICK CHECK (B2) / RAM (B3 TO B7) */}
              <section>
                <SectionTitle
                  icon={<Activity size={17} />}
                  title="1. QUICK CHECK (B2) / RAM (B3 TO B7) – ASK, LOOK, LISTEN AND FEEL"
                />
                <ReadOnlyText
                  label="Emergency Signs / Quick Check"
                  value={selectedAncVisit.emergency_signs}
                />
              </section>
              {/* CHECK VITAL SIGNS — READ ONLY */}

              <section>
                <SectionTitle
                  icon={<Activity size={17} />}
                  title="CHECK VITAL SIGNS — READ ONLY"
                />

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-5">
                  <InfoItem
                    label="Respiratory Rate"
                    value={
                      selectedAncVisit.respiratory_rate
                        ? `${selectedAncVisit.respiratory_rate} /min`
                        : null
                    }
                  />

                  <InfoItem
                    label="Blood Pressure"
                    value={
                      selectedAncVisit.systolic_bp &&
                      selectedAncVisit.diastolic_bp
                        ? `${selectedAncVisit.systolic_bp}/${selectedAncVisit.diastolic_bp} mmHg`
                        : null
                    }
                  />

                  <InfoItem
                    label="Pulse Rate"
                    value={
                      selectedAncVisit.pulse_rate
                        ? `${selectedAncVisit.pulse_rate} /min`
                        : null
                    }
                  />

                  <InfoItem
                    label="Temperature"
                    value={
                      selectedAncVisit.temperature
                        ? `${selectedAncVisit.temperature} °C`
                        : null
                    }
                  />

                  <InfoItem
                    label="Weight"
                    value={
                      selectedAncVisit.weight_kg
                        ? `${selectedAncVisit.weight_kg} kg`
                        : null
                    }
                  />
                </div>

                <ReadOnlyText
                  label="Emergency Signs / Quick Check"
                  value={selectedAncVisit.emergency_signs}
                />
              </section>

              {/* 2. FIRST VISIT: PAST OBSTETRICAL HISTORY */}
              <section>
                <SectionTitle title="2. ASK CHECK RECORD (C2) – FIRST VISIT: PAST OBSTETRICAL HISTORY" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <InfoItem
                    label="Gravida"
                    value={selectedWoman?.pregnancy?.gravida}
                  />
                  <InfoItem
                    label="Para"
                    value={selectedWoman?.pregnancy?.para}
                  />
                  <InfoItem
                    label="Term"
                    value={selectedWoman?.pregnancy?.term}
                  />
                  <InfoItem
                    label="Preterm"
                    value={selectedWoman?.pregnancy?.preterm}
                  />
                  <InfoItem
                    label="Abortion"
                    value={selectedWoman?.pregnancy?.abortion}
                  />
                  <InfoItem
                    label="Living Children"
                    value={selectedWoman?.pregnancy?.living}
                  />
                </div>
              </section>

              {/* 3 and 4. ALL VISITS / THIRD TRIMESTER */}
              {/* ALL VISITS (C2) / THIRD TRIMESTER (C2) */}

              <section>
                <SectionTitle
                  icon={<HeartPulse size={17} />}
                  title="ALL VISITS (C2) / THIRD TRIMESTER (C2)"
                />

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                  <InfoItem
                    label="Fundal Height"
                    value={
                      selectedAncVisit.fundal_height_cm
                        ? `${selectedAncVisit.fundal_height_cm} cm`
                        : null
                    }
                  />

                  <InfoItem
                    label="Fetal Heart Rate"
                    value={
                      selectedAncVisit.fetal_heart_rate
                        ? `${selectedAncVisit.fetal_heart_rate} bpm`
                        : null
                    }
                  />

                  <InfoItem
                    label="Presentation"
                    value={selectedAncVisit.presentation}
                  />

                  <InfoItem
                    label="Urine Protein"
                    value={selectedAncVisit.urine_protein}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-5">
                  <ReadOnlyCheck
                    label="Vaginal Bleeding"
                    value={selectedAncVisit.vaginal_bleeding}
                  />

                  <ReadOnlyCheck
                    label="Severe Headache"
                    value={selectedAncVisit.severe_headache}
                  />

                  <ReadOnlyCheck
                    label="Blurred Vision"
                    value={selectedAncVisit.blurred_vision}
                  />

                  <ReadOnlyCheck
                    label="Severe Abdominal Pain"
                    value={selectedAncVisit.severe_abdominal_pain}
                  />

                  <ReadOnlyCheck
                    label="Fetal Movement Present"
                    value={selectedAncVisit.fetal_movement}
                  />

                  <ReadOnlyCheck label="Edema" value={selectedAncVisit.edema} />

                  <ReadOnlyCheck
                    label="Multiple Pregnancy"
                    value={selectedAncVisit.multiple_pregnancy}
                  />

                  <ReadOnlyCheck
                    label="Transverse / Breech"
                    value={selectedAncVisit.transverse_or_breech}
                  />
                </div>

                <ReadOnlyText
                  label="Birth Plan"
                  value={selectedAncVisit.birth_plan}
                />

                <ReadOnlyText
                  label="Specific Concerns"
                  value={selectedAncVisit.concerns}
                />

                <ReadOnlyText
                  label="Preeclampsia Assessment"
                  value={selectedAncVisit.preeclampsia_check}
                />
              </section>

              {/* 5. PRE-ECLAMPSIA */}
              <section>
                <SectionTitle title="5. CHECK FOR PRE-ECLAMPSIA (C3)" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <ReadOnlyCheck
                    label="Severe Headache"
                    value={selectedAncVisit.severe_headache}
                  />
                  <ReadOnlyCheck
                    label="Blurred Vision"
                    value={selectedAncVisit.blurred_vision}
                  />
                  <ReadOnlyCheck
                    label="Epigastric / Severe Abdominal Pain"
                    value={selectedAncVisit.severe_abdominal_pain}
                  />
                  <ReadOnlyCheck label="Edema" value={selectedAncVisit.edema} />
                </div>
                <ReadOnlyText
                  label="Pre-eclampsia Assessment"
                  value={selectedAncVisit.preeclampsia_check}
                />
              </section>

              {/* Anemia */}

              <section>
                <SectionTitle title="CHECK FOR ANEMIA (C4)" />

                <InfoItem
                  label="Hemoglobin"
                  value={
                    selectedAncVisit.hemoglobin
                      ? `${selectedAncVisit.hemoglobin} g/dL`
                      : null
                  }
                />

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                  <ReadOnlyCheck
                    label="Feels Tired Easily"
                    value={selectedAncVisit.anemia_tiredness}
                  />

                  <ReadOnlyCheck
                    label="Shortness of Breath"
                    value={selectedAncVisit.anemia_shortness_of_breath}
                  />

                  <ReadOnlyCheck
                    label="Pallor Observed"
                    value={selectedAncVisit.anemia_pallor}
                  />
                </div>
              </section>

              {/* Problems */}

              <section>
                <SectionTitle title="DOES THE PATIENT HAVE ONE OF THE FOLLOWING OBSERVED SIGNS OR VOLUNTEERED PROBLEMS?" />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <ReadOnlyCheck
                    label="No Fetal Movement"
                    value={selectedAncVisit.no_fetal_movement}
                  />

                  <ReadOnlyCheck
                    label="Ruptured Membranes"
                    value={selectedAncVisit.ruptured_membranes}
                  />

                  <ReadOnlyCheck
                    label="Fever / Burning in Urination"
                    value={selectedAncVisit.fever_or_burning_urination}
                  />

                  <ReadOnlyCheck
                    label="Vaginal Discharge"
                    value={selectedAncVisit.vaginal_discharge}
                  />

                  <ReadOnlyCheck
                    label="Cough / Difficulty Breathing"
                    value={selectedAncVisit.coughing_or_breathing_difficulty}
                  />

                  <ReadOnlyCheck
                    label="Smoking / Alcohol / Drug Use"
                    value={selectedAncVisit.smoking_alcohol_drug_use}
                  />

                  <ReadOnlyCheck
                    label="History of Violence"
                    value={selectedAncVisit.history_of_violence}
                  />

                  <ReadOnlyCheck
                    label="Signs of STI / HIV"
                    value={selectedAncVisit.signs_of_sti_hiv}
                  />
                </div>

                <ReadOnlyText
                  label="Current Medical Condition"
                  value={selectedAncVisit.current_medical_condition}
                />
              </section>

              {/* Physical / Laboratory */}

              <section>
                <SectionTitle title="PHYSICAL EXAMINATION FINDING" />

                <ReadOnlyText
                  label="Physical Examination Findings"
                  value={selectedAncVisit.physical_exam_findings}
                />

                <ReadOnlyText
                  label="Laboratory Findings"
                  value={selectedAncVisit.other_laboratory_findings}
                />

                <ReadOnlyText
                  label="Other Problems"
                  value={selectedAncVisit.other_problems}
                />
              </section>

              {/* FHSIS 2026 B1 - structured maternal assessment linked to this ANC visit */}
              <section>
                <SectionTitle
                  icon={<HeartPulse size={17} />}
                  title="Maternal Assessment & Services (FHSIS 2026 B1)"
                />
                {selectedAncVisit.maternal_assessment ? (
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-3">
                        Nutritional Assessment
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <InfoItem
                          label="Height"
                          value={
                            selectedAncVisit.maternal_assessment.height_cm !=
                            null
                              ? `${selectedAncVisit.maternal_assessment.height_cm} cm`
                              : null
                          }
                        />
                        <InfoItem
                          label="Weight"
                          value={
                            selectedAncVisit.maternal_assessment.weight_kg !=
                            null
                              ? `${selectedAncVisit.maternal_assessment.weight_kg} kg`
                              : selectedAncVisit.weight_kg
                                ? `${selectedAncVisit.weight_kg} kg`
                                : null
                          }
                        />
                        <InfoItem
                          label="BMI"
                          value={selectedAncVisit.maternal_assessment.bmi}
                        />
                        <InfoItem
                          label="BMI Classification"
                          value={
                            selectedAncVisit.maternal_assessment.bmi_category
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-3">
                        Maternal Services & Supplementation
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <InfoItem
                          label="Td Dose Number"
                          value={
                            selectedAncVisit.maternal_assessment.td_dose_number
                          }
                        />
                        <InfoItem
                          label="Td Dose Date"
                          value={
                            selectedAncVisit.maternal_assessment.td_dose_date
                          }
                        />
                        <InfoItem
                          label="Iron / Folic Acid Tablets"
                          value={
                            selectedAncVisit.maternal_assessment
                              .iron_folic_acid_tablets
                          }
                        />
                        <ReadOnlyCheck
                          label="Iron / Folic Acid Given"
                          value={
                            selectedAncVisit.maternal_assessment
                              .iron_folic_acid_given
                          }
                        />
                        <ReadOnlyCheck
                          label="Calcium Given"
                          value={
                            selectedAncVisit.maternal_assessment.calcium_given
                          }
                        />
                        <InfoItem
                          label="Calcium Tablets"
                          value={
                            selectedAncVisit.maternal_assessment.calcium_tablets
                          }
                        />
                        <ReadOnlyCheck
                          label="Iodine Supplement Given"
                          value={
                            selectedAncVisit.maternal_assessment
                              .iodine_supplement_given
                          }
                        />
                        <ReadOnlyCheck
                          label="Deworming Given"
                          value={
                            selectedAncVisit.maternal_assessment.deworming_given
                          }
                        />
                        <InfoItem
                          label="Deworming Date"
                          value={
                            selectedAncVisit.maternal_assessment.deworming_date
                          }
                        />
                        <InfoItem
                          label="Deworming Medicine"
                          value={
                            selectedAncVisit.maternal_assessment
                              .deworming_medicine
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-3">
                        Maternal Infection Screening
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <InfoItem
                          label="Syphilis Screening"
                          value={
                            selectedAncVisit.maternal_assessment
                              .syphilis_screening_status
                          }
                        />
                        <InfoItem
                          label="Syphilis Screening Date"
                          value={
                            selectedAncVisit.maternal_assessment
                              .syphilis_screening_date
                          }
                        />
                        <InfoItem
                          label="Hepatitis B Screening"
                          value={
                            selectedAncVisit.maternal_assessment
                              .hepatitis_b_screening_status
                          }
                        />
                        <InfoItem
                          label="Hepatitis B Screening Date"
                          value={
                            selectedAncVisit.maternal_assessment
                              .hepatitis_b_screening_date
                          }
                        />
                        <InfoItem
                          label="HIV Screening"
                          value={
                            selectedAncVisit.maternal_assessment
                              .hiv_screening_status
                          }
                        />
                        <InfoItem
                          label="HIV Screening Date"
                          value={
                            selectedAncVisit.maternal_assessment
                              .hiv_screening_date
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-3">
                        CBC, Hemoglobin & Gestational Diabetes
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <ReadOnlyCheck
                          label="CBC Done"
                          value={selectedAncVisit.maternal_assessment.cbc_done}
                        />
                        <InfoItem
                          label="CBC Date"
                          value={selectedAncVisit.maternal_assessment.cbc_date}
                        />
                        <InfoItem
                          label="Hemoglobin"
                          value={
                            selectedAncVisit.maternal_assessment
                              .hemoglobin_g_dl != null
                              ? `${selectedAncVisit.maternal_assessment.hemoglobin_g_dl} g/dL`
                              : selectedAncVisit.hemoglobin
                                ? `${selectedAncVisit.hemoglobin} g/dL`
                                : null
                          }
                        />
                        <InfoItem
                          label="Anemia Classification"
                          value={
                            selectedAncVisit.maternal_assessment.anemia_status
                          }
                        />
                        <ReadOnlyCheck
                          label="Gestational Diabetes Screening Done"
                          value={
                            selectedAncVisit.maternal_assessment
                              .gestational_diabetes_screened
                          }
                        />
                        <InfoItem
                          label="GDM Screening Date"
                          value={
                            selectedAncVisit.maternal_assessment
                              .gestational_diabetes_screening_date
                          }
                        />
                        <InfoItem
                          label="GDM Screening Result"
                          value={
                            selectedAncVisit.maternal_assessment
                              .gestational_diabetes_result
                          }
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    {selectedAncVisit.maternal_assessment_load_error
                      ? "The linked FHSIS B1 assessment could not be loaded. Check that the BHW role has SELECT permission on maternal_assessments."
                      : "No separate FHSIS B1 maternal assessment is linked to this ANC visit. Older ANC records may not have this assessment."}
                  </div>
                )}
              </section>

              {/* 10. OTHER PROBLEMS */}
              <section>
                <SectionTitle title="10. ASSESS FOR OTHER PROBLEMS (H1-H4)" />
                <ReadOnlyText
                  label="Current Medical Condition"
                  value={selectedAncVisit.current_medical_condition}
                />
                <ReadOnlyText
                  label="Other Problems"
                  value={selectedAncVisit.other_problems}
                />
              </section>

              {/* Counseling */}

              <section>
                <SectionTitle title="INFORM AND COUNSEL ON HIV (G2-G3) / PREVENTIVE MEASURE (C12)" />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <ReadOnlyCheck
                    label="HIV Counseling"
                    value={selectedAncVisit.hiv_counseling}
                  />

                  <ReadOnlyCheck
                    label="Infant Feeding Counseling"
                    value={selectedAncVisit.infant_feeding_counseling}
                  />

                  <ReadOnlyCheck
                    label="Iron / Folate Given"
                    value={selectedAncVisit.iron_folate_given}
                  />

                  <ReadOnlyCheck
                    label="Oral Care Done"
                    value={selectedAncVisit.oral_care_done}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-4">
                  <InfoItem
                    label="HIV Test Result"
                    value={selectedAncVisit.hiv_test_result}
                  />

                  <InfoItem
                    label="Tetanus Toxoid / Td"
                    value={selectedAncVisit.tetanus_toxoid}
                  />
                </div>
              </section>

              {/* Advice */}

              <section>
                <SectionTitle title="ADVICE / COUNSELLING" />

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <ReadOnlyCheck
                    label="Self-Care"
                    value={selectedAncVisit.self_care_advice}
                  />

                  <ReadOnlyCheck
                    label="Nutrition"
                    value={selectedAncVisit.nutrition_advice}
                  />

                  <ReadOnlyCheck
                    label="Routine Follow-Up"
                    value={selectedAncVisit.routine_followup_advice}
                  />

                  <ReadOnlyCheck
                    label="Labor / Danger Signs"
                    value={selectedAncVisit.labor_danger_signs_advice}
                  />

                  <ReadOnlyCheck
                    label="Breastfeeding"
                    value={selectedAncVisit.breastfeeding_advice}
                  />

                  <ReadOnlyCheck
                    label="Newborn Screening"
                    value={selectedAncVisit.newborn_screening_advice}
                  />
                </div>
              </section>

              {/* 14. BIRTH AND EMERGENCY PLAN */}
              <section>
                <SectionTitle title="14. DEVELOP AND ATTACH BIRTH AND EMERGENCY PLAN (C14) (M3)" />
                <ReadOnlyText
                  label="Birth Plan"
                  value={selectedAncVisit.birth_plan}
                />
                <ReadOnlyText
                  label="Birth & Emergency Plan"
                  value={selectedAncVisit.birth_emergency_plan}
                />
              </section>

              {/* Assessment */}

              <section>
                <SectionTitle
                  icon={<Stethoscope size={17} />}
                  title="OVERALL ASSESSMENT AND MANAGEMENT (Treatment/Advice)"
                />

                <ReadOnlyText
                  label="Overall Assessment"
                  value={selectedAncVisit.overall_assessment}
                />

                <ReadOnlyText
                  label="Management / Treatment / Advice"
                  value={selectedAncVisit.management_advice}
                />

                <ReadOnlyText
                  label="Birth & Emergency Plan"
                  value={selectedAncVisit.birth_emergency_plan}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-4">
                  <InfoItem
                    label="Next Visit"
                    value={selectedAncVisit.next_visit_date}
                  />

                  <InfoItem
                    label="Assessed By"
                    value={
                      selectedAncVisit.assessed_by
                        ? `User ID: ${selectedAncVisit.assessed_by}`
                        : "—"
                    }
                  />
                </div>
              </section>

              {/* BEmONC form completed by the Midwife; BHW can view only. */}
              {(() => {
                const assessment = parseBEmONCAssessment(
                  selectedAncVisit.overall_assessment,
                );
                const textEntries = BEM_ONC_TEXT_LABELS.map((label) => ({
                  label,
                  value: assessment.sections.get(label),
                })).filter((item) => item.value);
                const checkedItems = BEM_ONC_CHECK_LABELS.filter(
                  (label) =>
                    assessment.sections.get(label)?.toLowerCase() === "yes",
                );
                return (
                  <section className="rounded-xl border border-blue-200 overflow-hidden">
                    <div className="px-5 py-4 bg-blue-50 border-b border-blue-100">
                      <SectionTitle
                        icon={<ClipboardList size={17} />}
                        title="Additional Midwife Assessment Details (Read Only)"
                      />
                      <p className="text-xs text-blue-800">
                        Read-only copy of the assessment recorded by the
                        Midwife.
                      </p>
                    </div>
                    <div className="p-5 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <InfoItem
                          label="Civil Status"
                          value={selectedWoman?.pregnancy?.civil_status}
                        />
                        <InfoItem
                          label="Husband / Partner"
                          value={selectedWoman?.pregnancy?.husband_name}
                        />
                        <InfoItem
                          label="Assessment Provider User ID"
                          value={selectedAncVisit.assessed_by}
                        />
                      </div>
                      {assessment.legacy ? (
                        <ReadOnlyText
                          label="Overall Assessment (legacy record)"
                          value={assessment.legacy}
                        />
                      ) : textEntries.length || checkedItems.length ? (
                        <>
                          {textEntries.length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {textEntries.map(({ label, value }) => (
                                <ReadOnlyText
                                  key={label}
                                  label={label}
                                  value={value}
                                />
                              ))}
                            </div>
                          )}
                          <div>
                            <h4 className="text-sm font-semibold text-gray-700 mb-3">
                              Marked BEmONC Findings / Checklist
                            </h4>
                            {checkedItems.length ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {checkedItems.map((label) => (
                                  <div
                                    key={label}
                                    className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                                  >
                                    <CheckCircle2
                                      size={16}
                                      className="mt-0.5 shrink-0"
                                    />
                                    <span>{label}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-sm text-gray-500">
                                No positive checklist items were recorded in
                                this assessment.
                              </p>
                            )}
                            <p className="mt-2 text-xs text-gray-500">
                              Only affirmative selections are stored in this
                              assessment text. An unlisted item means not
                              recorded here, not necessarily a confirmed
                              negative finding.
                            </p>
                          </div>
                        </>
                      ) : (
                        <p className="text-sm text-gray-500">
                          No BEmONC assessment details are available for this
                          ANC visit. Older visits may not contain the updated
                          form.
                        </p>
                      )}
                    </div>
                  </section>
                );
              })()}

              {/* Notice */}

              <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl flex gap-3">
                <Stethoscope
                  size={20}
                  className="text-blue-600 shrink-0 mt-0.5"
                />

                <div>
                  <p className="font-medium text-blue-800">
                    Clinical record — read only
                  </p>

                  <p className="text-sm text-blue-700 mt-1">
                    This ANC information was recorded by the Midwife. The BHW
                    can view the record for community follow-up but cannot
                    modify the clinical assessment.
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-5 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setSelectedAncVisit(null)}
                  className="px-5 py-2.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 font-medium"
                >
                  Close
                </button>
              </div>
            </div>
          </ModalShell>
        )}
        {/* =====================================================
            HOME VISIT MODAL
        ===================================================== */}

        {showHomeVisitModal && (
          <ModalShell
            title={
              editingHomeVisit
                ? `Edit Home Visit ${homeVisitForm.visit_number}`
                : `Record Home Visit ${homeVisitForm.visit_number}`
            }
            subtitle="BHW / CHT Home Visit"
            onClose={closeHomeVisitModal}
          >
            <form onSubmit={saveHomeVisit} className="p-6 space-y-6">
              <DraftNotice kind="home" />
              {draftLoading ? (
                <p>Restoring saved form...</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <SelectField
                      label="Home Visit Number"
                      name="visit_number"
                      value={homeVisitForm.visit_number}
                      onChange={handleHomeVisitChange}
                      options={["1", "2", "3", "4"]}
                    />

                    <SelectField
                      label="Trimester"
                      name="trimester"
                      value={homeVisitForm.trimester}
                      onChange={handleHomeVisitChange}
                      options={[
                        "1st Trimester",
                        "2nd Trimester",
                        "3rd Trimester",
                        "4th / 9 Months",
                      ]}
                    />

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Visit Date *
                      </label>

                      <input
                        type="date"
                        name="visit_date"
                        value={homeVisitForm.visit_date}
                        onChange={handleHomeVisitChange}
                        required
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-green-500"
                      />
                    </div>
                  </div>

                  <TextAreaField
                    label="Findings / Home Visit Notes"
                    name="findings"
                    value={homeVisitForm.findings}
                    onChange={handleHomeVisitChange}
                    placeholder="Record observations, condition of mother, follow-up information, etc."
                  />

                  <TextAreaField
                    label="Danger Signs"
                    name="danger_signs"
                    value={homeVisitForm.danger_signs}
                    onChange={handleHomeVisitChange}
                    placeholder="Record any danger signs observed or reported."
                  />

                  <TextAreaField
                    label="Action Taken"
                    name="action_taken"
                    value={homeVisitForm.action_taken}
                    onChange={handleHomeVisitChange}
                    placeholder="Referral, counseling, coordination with midwife, etc."
                  />

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Next Home Visit
                    </label>

                    <input
                      type="date"
                      name="next_visit_date"
                      value={homeVisitForm.next_visit_date}
                      onChange={handleHomeVisitChange}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>

                  <ModalButtons
                    saving={savingHomeVisit}
                    saveText={
                      editingHomeVisit ? "Update Home Visit" : "Save Home Visit"
                    }
                  />
                </>
              )}
            </form>
          </ModalShell>
        )}

        {/* =====================================================
            ANC VISIT FORM
        ===================================================== */}

        {showVisitModal && (
          <div className="fixed inset-0 z-[60] bg-black/50 p-3 sm:p-5 overflow-y-auto">
            <div className="bg-white w-full max-w-5xl mx-auto rounded-2xl shadow-2xl my-5">
              <div className="flex items-center justify-between px-6 py-5 border-b border-gray-200 sticky top-0 bg-white z-10 rounded-t-2xl">
                <div>
                  <h3 className="text-lg font-semibold text-gray-800">
                    {editingVisit
                      ? `Edit ANC Visit ${form.visit_number}`
                      : `Record ANC Visit ${form.visit_number}`}
                  </h3>

                  <p className="text-sm text-gray-500 mt-1">
                    Detailed antenatal care assessment.
                  </p>
                </div>

                <button
                  onClick={closeVisitModal}
                  className="p-2 rounded-lg hover:bg-gray-100"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="p-6 space-y-8">
                {/* VISIT */}

                <section>
                  <SectionTitle
                    icon={<CalendarDays size={17} />}
                    title="Visit Information"
                  />

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <SelectField
                      label="Visit Number"
                      name="visit_number"
                      value={form.visit_number}
                      onChange={handleChange}
                      options={["1", "2", "3", "4", "5", "6", "7", "8"]}
                    />

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Visit Date *
                      </label>

                      <input
                        type="date"
                        name="visit_date"
                        value={form.visit_date}
                        onChange={handleChange}
                        required
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
                      />
                    </div>
                  </div>
                </section>

                {/* VITALS */}

                <section>
                  <SectionTitle
                    icon={<Activity size={17} />}
                    title="Vital Signs"
                  />

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                    <NumberField
                      label="Respiratory Rate"
                      name="respiratory_rate"
                      value={form.respiratory_rate}
                      onChange={handleChange}
                      placeholder="per minute"
                    />

                    <NumberField
                      label="Systolic BP"
                      name="systolic_bp"
                      value={form.systolic_bp}
                      onChange={handleChange}
                      placeholder="mmHg"
                    />

                    <NumberField
                      label="Diastolic BP"
                      name="diastolic_bp"
                      value={form.diastolic_bp}
                      onChange={handleChange}
                      placeholder="mmHg"
                    />

                    <NumberField
                      label="Pulse Rate"
                      name="pulse_rate"
                      value={form.pulse_rate}
                      onChange={handleChange}
                      placeholder="per minute"
                    />

                    <NumberField
                      label="Temperature"
                      name="temperature"
                      value={form.temperature}
                      onChange={handleChange}
                      placeholder="°C"
                      step="0.1"
                    />
                  </div>

                  <TextAreaField
                    label="Emergency Signs / Quick Check Notes"
                    name="emergency_signs"
                    value={form.emergency_signs}
                    onChange={handleChange}
                  />
                </section>

                {/* ANTENATAL */}

                <section>
                  <SectionTitle title="Antenatal Assessment" />

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <NumberField
                      label="Gestational Age (weeks)"
                      name="gestational_age_weeks"
                      value={form.gestational_age_weeks}
                      onChange={handleChange}
                    />

                    <NumberField
                      label="Fundal Height (cm)"
                      name="fundal_height_cm"
                      value={form.fundal_height_cm}
                      onChange={handleChange}
                    />

                    <NumberField
                      label="Weight (kg)"
                      name="weight_kg"
                      value={form.weight_kg}
                      onChange={handleChange}
                      step="0.1"
                    />

                    <NumberField
                      label="Fetal Heart Rate"
                      name="fetal_heart_rate"
                      value={form.fetal_heart_rate}
                      onChange={handleChange}
                      placeholder="bpm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
                    <CheckField
                      label="Vaginal Bleeding"
                      name="vaginal_bleeding"
                      checked={form.vaginal_bleeding}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Severe Headache"
                      name="severe_headache"
                      checked={form.severe_headache}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Blurred Vision"
                      name="blurred_vision"
                      checked={form.blurred_vision}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Severe Abdominal Pain"
                      name="severe_abdominal_pain"
                      checked={form.severe_abdominal_pain}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Fetal Movement Present"
                      name="fetal_movement"
                      checked={form.fetal_movement}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Edema"
                      name="edema"
                      checked={form.edema}
                      onChange={handleChange}
                    />
                  </div>

                  <TextAreaField
                    label="Birth Plan / Planned Place of Delivery"
                    name="birth_plan"
                    value={form.birth_plan}
                    onChange={handleChange}
                  />

                  <TextAreaField
                    label="Specific Concerns"
                    name="concerns"
                    value={form.concerns}
                    onChange={handleChange}
                  />
                </section>

                {/* THIRD TRIMESTER */}

                <section>
                  <SectionTitle title="Third Trimester Assessment" />

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <SelectField
                      label="Presentation"
                      name="presentation"
                      value={form.presentation}
                      onChange={handleChange}
                      options={["Cephalic", "Breech", "Transverse", "Other"]}
                    />

                    <TextField
                      label="Preeclampsia Assessment"
                      name="preeclampsia_check"
                      value={form.preeclampsia_check}
                      onChange={handleChange}
                    />

                    <TextField
                      label="Urine Protein"
                      name="urine_protein"
                      value={form.urine_protein}
                      onChange={handleChange}
                      placeholder="Negative / + / ++ / +++"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
                    <CheckField
                      label="Multiple Pregnancy"
                      name="multiple_pregnancy"
                      checked={form.multiple_pregnancy}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Transverse / Breech"
                      name="transverse_or_breech"
                      checked={form.transverse_or_breech}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Family Planning Counseling"
                      name="family_planning_counseled"
                      checked={form.family_planning_counseled}
                      onChange={handleChange}
                    />
                  </div>
                </section>

                {/* ANEMIA */}

                <section>
                  <SectionTitle title="Anemia Assessment" />

                  <NumberField
                    label="Hemoglobin (g/dL)"
                    name="hemoglobin"
                    value={form.hemoglobin}
                    onChange={handleChange}
                    step="0.1"
                  />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                    <CheckField
                      label="Feels Tired Easily"
                      name="anemia_tiredness"
                      checked={form.anemia_tiredness}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Shortness of Breath"
                      name="anemia_shortness_of_breath"
                      checked={form.anemia_shortness_of_breath}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Pallor Observed"
                      name="anemia_pallor"
                      checked={form.anemia_pallor}
                      onChange={handleChange}
                    />
                  </div>
                </section>

                {/* PROBLEMS */}

                <section>
                  <SectionTitle title="Observed / Volunteered Problems" />

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      ["No Fetal Movement", "no_fetal_movement"],
                      ["Ruptured Membranes", "ruptured_membranes"],
                      [
                        "Fever / Burning in Urination",
                        "fever_or_burning_urination",
                      ],
                      ["Vaginal Discharge", "vaginal_discharge"],
                      [
                        "Cough / Difficulty Breathing",
                        "coughing_or_breathing_difficulty",
                      ],
                      ["Taking Anti-TB Drugs", "taking_anti_tb_drugs"],
                      [
                        "Smoking / Alcohol / Drug Use",
                        "smoking_alcohol_drug_use",
                      ],
                      ["History of Violence", "history_of_violence"],
                      ["Signs of STI / HIV", "signs_of_sti_hiv"],
                    ].map(([label, name]) => (
                      <CheckField
                        key={name}
                        label={label}
                        name={name}
                        checked={form[name]}
                        onChange={handleChange}
                      />
                    ))}
                  </div>

                  <TextAreaField
                    label="Current Medical Condition"
                    name="current_medical_condition"
                    value={form.current_medical_condition}
                    onChange={handleChange}
                  />
                </section>

                {/* PHYSICAL */}

                <section>
                  <SectionTitle title="Physical Examination & Laboratory" />

                  <TextAreaField
                    label="Physical Examination Findings"
                    name="physical_exam_findings"
                    value={form.physical_exam_findings}
                    onChange={handleChange}
                  />

                  <TextAreaField
                    label="Other Laboratory Findings"
                    name="other_laboratory_findings"
                    value={form.other_laboratory_findings}
                    onChange={handleChange}
                  />

                  <TextAreaField
                    label="Other Problems"
                    name="other_problems"
                    value={form.other_problems}
                    onChange={handleChange}
                  />
                </section>

                {/* COUNSELING */}

                <section>
                  <SectionTitle title="Counseling & Preventive Measures" />

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CheckField
                      label="HIV Counseling Provided"
                      name="hiv_counseling"
                      checked={form.hiv_counseling}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Infant Feeding Counseling"
                      name="infant_feeding_counseling"
                      checked={form.infant_feeding_counseling}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Iron / Folate Given"
                      name="iron_folate_given"
                      checked={form.iron_folate_given}
                      onChange={handleChange}
                    />

                    <CheckField
                      label="Oral Care Done"
                      name="oral_care_done"
                      checked={form.oral_care_done}
                      onChange={handleChange}
                    />
                  </div>

                  <div className="mt-4">
                    <TextField
                      label="HIV Test Result"
                      name="hiv_test_result"
                      value={form.hiv_test_result}
                      onChange={handleChange}
                    />

                    <TextField
                      label="Tetanus Toxoid / Td"
                      name="tetanus_toxoid"
                      value={form.tetanus_toxoid}
                      onChange={handleChange}
                      placeholder="Specify dose / date"
                    />
                  </div>
                </section>

                {/* ADVICE */}

                <section>
                  <SectionTitle title="Advice / Counseling" />

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      ["Self-Care", "self_care_advice"],
                      ["Nutrition", "nutrition_advice"],
                      ["Routine Follow-Up", "routine_followup_advice"],
                      ["Labor / Danger Signs", "labor_danger_signs_advice"],
                      ["Breastfeeding", "breastfeeding_advice"],
                      ["Newborn Screening", "newborn_screening_advice"],
                    ].map(([label, name]) => (
                      <CheckField
                        key={name}
                        label={label}
                        name={name}
                        checked={form[name]}
                        onChange={handleChange}
                      />
                    ))}
                  </div>
                </section>

                {/* BIRTH PLAN */}

                <section>
                  <SectionTitle title="Birth & Emergency Plan" />

                  <TextAreaField
                    label="Birth and Emergency Plan"
                    name="birth_emergency_plan"
                    value={form.birth_emergency_plan}
                    onChange={handleChange}
                    placeholder="Facility, transportation, companion, emergency contact, etc."
                  />
                </section>

                {/* ASSESSMENT */}

                <section>
                  <SectionTitle
                    icon={<Stethoscope size={17} />}
                    title="Overall Assessment & Management"
                  />

                  <TextAreaField
                    label="Overall Assessment"
                    name="overall_assessment"
                    value={form.overall_assessment}
                    onChange={handleChange}
                  />

                  <TextAreaField
                    label="Management / Treatment / Advice"
                    name="management_advice"
                    value={form.management_advice}
                    onChange={handleChange}
                  />
                </section>

                {/* FOLLOW UP */}

                <section>
                  <SectionTitle title="Follow-Up" />

                  <div className="max-w-md">
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Date of Next Visit
                    </label>

                    <input
                      type="date"
                      name="next_visit_date"
                      value={form.next_visit_date}
                      onChange={handleChange}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
                    />
                  </div>
                </section>

                <ModalButtons
                  saving={saving}
                  onCancel={closeVisitModal}
                  saveText={
                    editingVisit ? "Update ANC Visit" : "Save ANC Visit"
                  }
                />
              </form>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

/* =========================================================
   INFO ITEM
========================================================= */

function InfoItem({ label, value }) {
  return (
    <div>
      <p className="text-xs text-gray-500 mb-1">{label}</p>

      <p className="font-medium text-gray-800">{value || "—"}</p>
    </div>
  );
}

/* =========================================================
   SECTION TITLE
========================================================= */

function SectionTitle({ icon, title }) {
  return (
    <h4 className="text-sm font-bold text-gray-800 mb-4 flex items-center gap-2">
      {icon || <ClipboardList size={17} className="text-pink-600" />}

      {title}
    </h4>
  );
}

/* =========================================================
   MODAL SHELL
========================================================= */

function ModalShell({ title, subtitle, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[70] bg-black/50 p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white w-full max-w-4xl mx-auto rounded-2xl shadow-2xl my-5 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-200 sticky top-0 bg-white z-10">
          <div>
            <h3 className="text-lg font-semibold text-gray-800">{title}</h3>

            {subtitle && (
              <p className="text-sm text-gray-500 mt-1">{subtitle}</p>
            )}
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-gray-100"
          >
            <X size={20} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

/* =========================================================
   MODAL BUTTONS
========================================================= */

function ModalButtons({ saving, saveText }) {
  return (
    <div className="flex justify-end gap-3 pt-5 border-t border-gray-200">
      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white font-medium disabled:opacity-50"
      >
        <Save size={17} />

        {saving ? "Saving..." : saveText}
      </button>
    </div>
  );
}

/* =========================================================
   TEXT FIELD
========================================================= */

function TextField({ label, name, value, onChange, placeholder = "" }) {
  return (
    <div className="mb-4">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>

      <input
        type="text"
        name={name}
        value={value ?? ""}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
      />
    </div>
  );
}

/* =========================================================
   NUMBER FIELD
========================================================= */

function NumberField({
  label,
  name,
  value,
  onChange,
  placeholder = "",
  step = "1",
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>

      <input
        type="number"
        step={step}
        name={name}
        value={value ?? ""}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
      />
    </div>
  );
}

/* =========================================================
   TEXT AREA
========================================================= */

function TextAreaField({ label, name, value, onChange, placeholder = "" }) {
  return (
    <div className="mt-4">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>

      <textarea
        name={name}
        value={value ?? ""}
        onChange={onChange}
        placeholder={placeholder}
        rows={3}
        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none resize-none focus:ring-2 focus:ring-pink-500"
      />
    </div>
  );
}

/* =========================================================
   SELECT FIELD
========================================================= */

function SelectField({ label, name, value, onChange, options }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>

      <select
        name={name}
        value={value ?? ""}
        onChange={onChange}
        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-pink-500"
      >
        <option value="">Select</option>

        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

/* =========================================================
   CHECK FIELD
========================================================= */
function ReadOnlyText({ label, value }) {
  return (
    <div className="mt-4">
      <p className="text-xs text-gray-500 mb-1">{label}</p>

      <div className="bg-gray-50 border border-gray-200 rounded-lg px-4 py-3">
        <p className="text-sm text-gray-700 whitespace-pre-wrap">
          {value || "—"}
        </p>
      </div>
    </div>
  );
}
function StatusBadge({ status }) {
  const styles = {
    active: "bg-green-50 text-green-700",
    for_review: "bg-yellow-50 text-yellow-700",
    high_risk: "bg-red-50 text-red-700",
    referred: "bg-orange-50 text-orange-700",
    delivered: "bg-blue-50 text-blue-700",
    miscarriage: "bg-gray-100 text-gray-700",
    stillbirth: "bg-gray-100 text-gray-700",
    inactive: "bg-gray-100 text-gray-500",
  };

  const labels = {
    active: "Active",
    for_review: "For Review",
    high_risk: "High Risk",
    referred: "Referred",
    delivered: "Delivered",
    miscarriage: "Miscarriage",
    stillbirth: "Stillbirth",
    inactive: "Inactive",
  };

  const currentStatus = status || "active";

  return (
    <span
      className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
        styles[currentStatus] || "bg-gray-100 text-gray-600"
      }`}
    >
      {labels[currentStatus] || currentStatus}
    </span>
  );
}
function ReadOnlyCheck({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg">
      <span className="text-sm text-gray-700">{label}</span>

      {value ? (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 text-green-700 text-xs font-medium">
          <CheckCircle2 size={14} />
          Yes
        </span>
      ) : (
        <span className="text-xs text-gray-400">No</span>
      )}
    </div>
  );
}
function CheckField({ label, name, checked, onChange }) {
  return (
    <label className="flex items-center gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg cursor-pointer hover:bg-gray-100">
      <input
        type="checkbox"
        name={name}
        checked={!!checked}
        onChange={onChange}
        className="w-4 h-4 text-pink-600 rounded"
      />

      <span className="text-sm text-gray-700">{label}</span>
    </label>
  );
}

function pregnancyClosed(p) {
  return (
    !monitorable(p) ||
    ["delivered", "miscarriage", "stillbirth", "inactive"].includes(
      String(p?.status || "").toLowerCase(),
    ) ||
    Boolean(p?.date_of_delivery)
  );
}
function postpartumEligible(p) {
  return (
    monitorable(p) &&
    ["delivered", "miscarriage", "stillbirth"].includes(
      String(p?.status || "").toLowerCase(),
    ) &&
    Boolean(p?.date_of_delivery)
  );
}

// =====================================================
// MATERNAL DEATH RECORDS
// BHW access is view-only. Actual maternal death recording
// and verification are managed by the Midwife.
// =====================================================
function MaternalDeathRecords({ pregnancy, online }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (!online || !pregnancy?.id) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("mortality_records")
        .select(
          "id,deceased_name,date_of_death,age_at_death_years,maternal_death_classification,cause_of_death,place_of_death,source_of_information,remarks,verification_status,recorded_at,verified_at",
        )
        .eq("pregnant_woman_id", pregnancy.id)
        .eq("death_category", "maternal")
        .order("date_of_death", { ascending: false });
      if (queryError) throw queryError;
      setRows(data || []);
    } catch (loadError) {
      console.error("BHW maternal death records:", loadError);
      setError(loadError?.message || "Unable to load maternal death records.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [online, pregnancy?.id]);

  const displayDate = (value) => {
    if (!value) return "—";
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleDateString();
  };

  const titleCase = (value) =>
    String(value || "unspecified")
      .replaceAll("_", " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());

  return (
    <section className="rounded-xl border border-rose-200 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 p-5">
        <div>
          <h3 className="font-semibold text-gray-800">Maternal Death Record</h3>
          <p className="text-sm text-gray-600">
            Read-only record linked to this pregnancy. Recording and
            verification are handled by the Midwife.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={!online || loading}
          className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm text-rose-700 disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="space-y-3 p-5">
        {!online && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Connect to the internet to view the latest maternal death record.
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {online && !loading && !error && rows.length === 0 && (
          <p className="text-sm text-gray-500">
            No maternal death record is linked to this pregnancy.
          </p>
        )}
        {rows.map((record) => (
          <article
            key={record.id}
            className="rounded-lg border border-gray-200 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-semibold text-gray-800">
                  {record.deceased_name || "Maternal death record"}
                </h4>
                <p className="text-sm text-gray-600">
                  Date of death: {displayDate(record.date_of_death)}
                  {record.age_at_death_years != null
                    ? ` · Age: ${record.age_at_death_years} years`
                    : ""}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  record.verification_status === "verified"
                    ? "bg-green-100 text-green-800"
                    : record.verification_status === "rejected"
                      ? "bg-red-100 text-red-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {titleCase(record.verification_status || "pending")}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-gray-500">Classification</p>
                <p className="font-medium text-gray-800">
                  {titleCase(record.maternal_death_classification)}
                </p>
              </div>
              <div>
                <p className="text-gray-500">Place of death</p>
                <p className="font-medium text-gray-800">
                  {record.place_of_death || "—"}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-gray-500">Cause of death</p>
                <p className="font-medium text-gray-800">
                  {record.cause_of_death || "—"}
                </p>
              </div>
              {record.source_of_information && (
                <div className="sm:col-span-2">
                  <p className="text-gray-500">Source of information</p>
                  <p className="text-gray-800">
                    {record.source_of_information}
                  </p>
                </div>
              )}
              {record.remarks && (
                <div className="sm:col-span-2">
                  <p className="text-gray-500">Remarks</p>
                  <p className="text-gray-800">{record.remarks}</p>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function PostpartumVisits({ pregnancy, user, online, onPending, syncing }) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const blank = () => ({
    visit_date: today,
    findings: "",
    danger_signs: "",
    action_taken: "",
    next_visit_date: "",
  });
  const [form, setForm] = useState(blank);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [visible, setVisible] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      setError("");
      setRows(await cachedPostpartumVisits(user.id, pregnancy.id));
      if (online) setRows(await refreshPostpartumVisits(user.id, pregnancy.id));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!syncing) void load();
  }, [online, pregnancy.id, syncing]);
  const save = async (e) => {
    e.preventDefault();
    if (busy || syncing || !monitorable(pregnancy)) return;
    if (
      form.visit_date < pregnancy.date_of_delivery ||
      form.visit_date > today ||
      (form.next_visit_date && form.next_visit_date <= form.visit_date)
    )
      return setError("Check the visit and follow-up dates.");
    setBusy(true);
    setError("");
    try {
      await queuePostpartumSave(user.id, pregnancy.id, editing, form);
      setVisible(false);
      setEditing(null);
      setForm(blank());
      setRows(await cachedPostpartumVisits(user.id, pregnancy.id));
      await onPending();
      if (navigator.onLine) {
        try {
          await syncMonitoringQueue(user.id);
          await load();
        } finally {
          await onPending();
        }
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-xl border border-pink-200 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-pink-50 p-5">
        <div>
          <h3 className="font-semibold text-gray-800">
            Maternal Postpartum Monitoring
          </h3>
          <p className="text-sm text-gray-600">
            BHW observations for Midwife review
          </p>
        </div>
        <button
          type="button"
          disabled={busy || syncing}
          onClick={() => {
            setForm(blank());
            setEditing(null);
            setVisible(true);
          }}
          className="rounded-lg bg-pink-600 px-4 py-2 text-white disabled:opacity-50"
        >
          Add postpartum visit
        </button>
      </div>
      <div className="space-y-4 p-5">
        {!online && (
          <p className="text-sm text-amber-700">
            Offline mode: saved visits remain on this device until
            synchronization.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {visible && (
          <form onSubmit={save} className="space-y-3 rounded-lg border p-4">
            {[
              ["visit_date", "Visit date"],
              ["next_visit_date", "Next follow-up date"],
            ].map(([name, label]) => (
              <label key={name} className="block text-sm">
                {label}
                <input
                  type="date"
                  required={name === "visit_date"}
                  value={form[name]}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, [name]: e.target.value }))
                  }
                  className="block w-full rounded-lg border p-2"
                />
              </label>
            ))}
            {[
              ["findings", "Maternal observations"],
              ["danger_signs", "Reported or observed danger signs"],
              ["action_taken", "Action taken / referral"],
            ].map(([name, label]) => (
              <label key={name} className="block text-sm">
                {label}
                <textarea
                  required={name === "findings"}
                  value={form[name]}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, [name]: e.target.value }))
                  }
                  className="block w-full rounded-lg border p-2"
                  rows={3}
                />
              </label>
            ))}
            <p className="text-xs text-gray-600">
              Document observations only. Urgent danger signs require immediate
              referral; do not wait for electronic review.
            </p>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy || syncing}
                className="rounded-lg bg-pink-600 px-4 py-2 text-white disabled:opacity-50"
              >
                {busy ? "Saving..." : "Save for review"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setVisible(false)}
                className="rounded-lg border px-4 py-2"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {loading ? (
          <p>Loading postpartum visits...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-gray-500">
            {online
              ? "No postpartum visits loaded."
              : "No cached postpartum visits. Connect to refresh."}
          </p>
        ) : (
          rows.map((row) => (
            <article
              key={row.id}
              className="rounded-lg border p-4 text-sm space-y-2"
            >
              <div className="flex justify-between">
                <strong>{row.visit_date}</strong>
                <span>{row._pending ? "Pending sync" : row.review_status}</span>
              </div>
              <p>Observations: {row.findings || "—"}</p>
              <p>Danger signs: {row.danger_signs || "Not documented"}</p>
              <p>Action: {row.action_taken || "—"}</p>
              <p>Next follow-up: {row.next_visit_date || "—"}</p>
              {row.review_notes && <p>Midwife notes: {row.review_notes}</p>}
              {String(row.recorded_by) === String(user.id) &&
                ["pending", "returned"].includes(row.review_status) && (
                  <button
                    type="button"
                    disabled={busy || syncing}
                    className="text-pink-700 underline"
                    onClick={() => {
                      setEditing(row);
                      setForm(
                        Object.fromEntries(
                          Object.keys(blank()).map((k) => [k, row[k] ?? ""]),
                        ),
                      );
                      setVisible(true);
                    }}
                  >
                    Edit visit
                  </button>
                )}
            </article>
          ))
        )}
      </div>
    </section>
  );
}

export default BhwPregnantMonitoring;

const ancVitalFields = [
  ["respiratory_rate", "Respiratory Rate"],
  ["systolic_bp", "Systolic BP"],
  ["diastolic_bp", "Diastolic BP"],
  ["pulse_rate", "Pulse Rate"],
  ["temperature", "Temperature (°C)"],
  ["fundal_height_cm", "Fundal Height (cm)"],
  ["weight_kg", "Weight (kg)"],
  ["fetal_heart_rate", "Fetal Heart Rate"],
  ["hemoglobin", "Hemoglobin"],
  ["urine_protein", "Urine Protein"],
  ["edema", "Edema"],
];
function AncIntake({ pregnancy, user, online, onAssess }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ visit_date: "", edema: "" });
  const requestId = useRef(null);
  const lock = useRef(false);
  const rpc = async (name, args = {}) => {
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token) throw new Error("Please sign in again.");
    const { data, error } = await supabase.rpc(name, {
      p_token: token,
      p_pregnancy_id: pregnancy.id,
      ...args,
    });
    if (error) throw error;
    return data;
  };
  const refresh = async () => {
    setError("");
    try {
      setRows((await rpc("mchms_anc_intake_list")) || []);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    setRows([]);
    setForm({ visit_date: "", edema: "" });
    requestId.current = null;
    if (online) void refresh();
  }, [pregnancy.id, online]);
  const submit = async (e) => {
    e.preventDefault();
    if (lock.current || !online || !monitorable(pregnancy)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      await rpc("mchms_anc_intake_submit", {
        p_request_id: requestId.current,
        p_data: form,
      });
      requestId.current = null;
      setForm({ visit_date: "", edema: "" });
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const active =
    monitorable(pregnancy) &&
    ["active", "for_review", "high_risk", "referred"].includes(
      pregnancy.status || "active",
    ) &&
    !pregnancy.date_of_delivery;
  return (
    <section className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="font-semibold">ANC vital signs — BHW handoff</h3>
        <button
          type="button"
          disabled={!online || busy}
          onClick={refresh}
          className="text-blue-700 text-sm"
        >
          Refresh submissions
        </button>
      </div>
      {!online && (
        <p className="text-amber-700 text-sm">
          Internet connection required for ANC handoff.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-700 text-sm">
          {error}
        </p>
      )}
      {user?.role === "bhw" &&
        active &&
        online &&
        !rows.some((r) => r.status === "pending") && (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm">
              Visit date
              <input
                required
                type="date"
                value={form.visit_date}
                onChange={(e) =>
                  setForm((f) => ({ ...f, visit_date: e.target.value }))
                }
                className="block border rounded p-2"
              />
            </label>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {ancVitalFields.map(([key, label]) => (
                <label key={key} className="text-sm">
                  {label}
                  {key === "edema" ? (
                    <select
                      className="block w-full border rounded p-2"
                      value={form[key] ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, [key]: e.target.value }))
                      }
                    >
                      <option value="">Not assessed</option>
                      <option value="true">Present</option>
                      <option value="false">Absent</option>
                    </select>
                  ) : (
                    <input
                      className="block w-full border rounded p-2"
                      type={key === "urine_protein" ? "text" : "number"}
                      step={
                        [
                          "temperature",
                          "fundal_height_cm",
                          "weight_kg",
                          "hemoglobin",
                        ].includes(key)
                          ? "any"
                          : "1"
                      }
                      value={form[key] ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, [key]: e.target.value }))
                      }
                    />
                  )}
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500">
              Leave unavailable measurements blank. Record only measurements or
              results obtained under health center protocols.
            </p>
            <button
              disabled={busy}
              className="rounded-lg bg-blue-600 text-white px-4 py-2"
            >
              {busy ? "Submitting..." : "Submit vital signs to Midwife"}
            </button>
          </form>
        )}
      {rows.map((r) => (
        <div key={r.id} className="border rounded-lg p-3 space-y-2">
          <div className="flex justify-between">
            <strong>{r.visit_date}</strong>
            <span className="text-sm">
              {r.status === "pending" ? "Pending assessment" : "Completed"}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
            {ancVitalFields.map(([k, l]) => (
              <div key={k}>
                {l}:{" "}
                {r.vitals[k] == null
                  ? "Not recorded"
                  : k === "edema"
                    ? r.vitals[k]
                      ? "Present"
                      : "Absent"
                    : String(r.vitals[k])}
              </div>
            ))}
          </div>
          {user?.role === "midwife" &&
            active &&
            online &&
            r.status === "pending" && (
              <button
                type="button"
                onClick={() => onAssess(r)}
                className="bg-teal-700 text-white rounded px-3 py-2"
              >
                Continue ANC assessment
              </button>
            )}
        </div>
      ))}
    </section>
  );
}
