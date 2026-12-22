import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Baby,
  Syringe,
  Apple,
  Pill,
  ShieldCheck,
  ClipboardList,
  Search,
  Eye,
  X,
  Plus,
  Pencil,
  Trash2,
  Save,
  RefreshCw,
  UserCheck,
  ShieldOff,
  Wifi,
  WifiOff,
  Clock3,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import {
  monitorableChild,
  verifyChildMonitoringScope,
  verifyChildMonitoringActor,
  readChildMonitoringCache,
  writeChildMonitoringCache,
  readChildMonitoringDraft,
  writeChildMonitoringDraft,
  deleteChildMonitoringDraft,
  pendingChildMonitoringChanges,
  queueChildMonitoringChange,
  syncChildMonitoringChanges,
} from "../../lib/midwifeChildMonitoringOffline";

/*
  Midwife Child Monitoring
  - Midwife: all active assigned-barangay scopes, independent of BNS worker_area_assignments
  - Authorized Nurse: district-wide scope
  - Shares BNS child_health_records and seven monitoring tables
  - Separate offline cache and queue; BNS offline queues are not reused
  - Enforce district/role permissions in Supabase, not just this UI
*/

const SECTIONS = {
  newborn: {
    label: "Newborn Tracking",
    icon: Baby,
    table: "child_newborn_tracking",
    fields: {
      mother_name: "text",
      mother_resident_id: "text",
      place_of_delivery: "text",
      delivery_date: "date",
      delivery_type: "text",
      birth_order: "text",
      delivery_attendant: "text",
      past_disease: "text",
      teething_age: "text",
      sitting_age: "text",
      standing_age: "text",
      walking_age: "text",
      birth_length_cm: "number",
      delivery_abnormality: "text",
      nbs_referral_date: "date",
      nbs_referral: "text",
      birth_weight_kg: "number",
      home_visit_24hrs_date: "date",
      home_visit_1week_date: "date",
      home_visit_2_3weeks_date: "date",
      home_visit_4_6weeks_date: "date",
      newborn_screening_done: "boolean",
      newborn_screening_date: "date",
      newborn_screening_result: "text",
      exclusive_breastfeeding: "text",
      family_planning_method: "text",
      remarks: "textarea",
    },
    date: "delivery_date",
  },
  monitoring: {
    label: "Growth Monitoring",
    icon: Activity,
    table: "child_monitoring",
    fields: {
      monitoring_date: "date",
      weight_kg: "number",
      height_cm: "number",
      muac_cm: "number",
      next_visit_date: "date",
    },
    date: "monitoring_date",
  },
  immunization: {
    label: "Immunization",
    icon: Syringe,
    table: "child_immunization",
    fields: {
      vaccination_date: "date",
      vaccine_name: "text",
      hepb_timing: "text",
      bcg_scar: "text",
      dose: "text",
      facility: "text",
      next_visit_date: "date",
      next_vaccine_name: "text",
      remarks: "textarea",
    },
    date: "vaccination_date",
  },
  feeding: {
    label: "Breastfeeding & Complementary Feeding",
    icon: Apple,
    table: "child_feeding",
    fields: {
      record_date: "date",
      breastfeeding_status: "text",
      complementary_feeding_status: "text",
      feeding_age_month: "number",
      feeding_notes: "textarea",
    },
    date: "record_date",
  },
  micronutrients: {
    label: "Micronutrient Supplementation",
    icon: Pill,
    table: "child_micronutrients",
    fields: {
      supplementation_date: "date",
      supplement_name: "text",
      dosage: "text",
      status: "text",
      remarks: "textarea",
    },
    date: "supplementation_date",
  },
  deworming: {
    label: "Deworming",
    icon: ShieldCheck,
    table: "child_deworming",
    fields: {
      deworming_date: "date",
      medicine: "text",
      dosage: "text",
      status: "text",
      remarks: "textarea",
    },
    date: "deworming_date",
  },
  sick: {
    label: "Sick Child Consultation & Management",
    icon: Activity,
    table: "child_sick_consultations",
    fields: {
      consultation_date: "date",
      consultation_type: "text",
      diagnosis: "text",
      other_diagnosis: "text",
      vitamin_a_given: "text",
      vitamin_a_dosage: "text",
      ors_given: "text",
      zinc_given: "text",
      referral: "textarea",
      notes: "textarea",
    },
    defaults: {
      consultation_type: "Sick child consultation",
      vitamin_a_given: "No",
      ors_given: "No",
      zinc_given: "No",
    },
    date: "consultation_date",
  },
  followup: {
    label: "SOAP / Follow-up",
    icon: ClipboardList,
    table: "child_followups",
    fields: {
      followup_date: "date",
      subjective: "textarea",
      visit_purpose: "text",
      objective: "textarea",
      assessment: "textarea",
      plan: "textarea",
      referral: "textarea",
      remarks: "textarea",
    },
    date: "followup_date",
  },
};

const SCHOOL_GRADE_OPTIONS = [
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
];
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

const TRACKER_VACCINES = [
  {
    key: "bcg",
    label: "BCG",
    match: (name) => /\bbcg\b|bacillus calmette/.test(name),
  },
  {
    key: "hepb",
    label: "Hep B",
    match: (name) => /hepatitis\s*b|\bhep\s*b\b|\bhepb\b/.test(name),
  },
  {
    key: "penta1",
    label: "Penta 1",
    match: (name) => /pentavalent|\bpenta\b/.test(name),
    dose: 1,
  },
  {
    key: "penta2",
    label: "Penta 2",
    match: (name) => /pentavalent|\bpenta\b/.test(name),
    dose: 2,
  },
  {
    key: "penta3",
    label: "Penta 3",
    match: (name) => /pentavalent|\bpenta\b/.test(name),
    dose: 3,
  },
  {
    key: "opv1",
    label: "OPV 1",
    match: (name) => /\bopv\b|oral polio/.test(name),
    dose: 1,
  },
  {
    key: "opv2",
    label: "OPV 2",
    match: (name) => /\bopv\b|oral polio/.test(name),
    dose: 2,
  },
  {
    key: "opv3",
    label: "OPV 3",
    match: (name) => /\bopv\b|oral polio/.test(name),
    dose: 3,
  },
  {
    key: "ipv1",
    label: "IPV 1",
    match: (name) => /\bipv\b|inactivated polio/.test(name),
    dose: 1,
  },
  {
    key: "ipv2",
    label: "IPV 2",
    match: (name) => /\bipv\b|inactivated polio/.test(name),
    dose: 2,
  },
  {
    key: "pcv1",
    label: "PCV 1",
    match: (name) => /\bpcv\b|pneumococcal/.test(name),
    dose: 1,
  },
  {
    key: "pcv2",
    label: "PCV 2",
    match: (name) => /\bpcv\b|pneumococcal/.test(name),
    dose: 2,
  },
  {
    key: "mcv1",
    label: "MCV1 (9 mos)",
    match: (name) => /\bmcv\b|measles|\bmmr\b/.test(name),
    dose: 1,
  },
  {
    key: "mcv2",
    label: "MCV2 (12 mos)",
    match: (name) => /\bmcv\b|measles|\bmmr\b/.test(name),
    dose: 2,
  },
];

function getTrackerDoseNumber(value) {
  const text = String(value || "")
    .toLowerCase()
    .replace(/[_./()-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(
    /\b(1st|first|dose\s*1|1|2nd|second|dose\s*2|2|3rd|third|dose\s*3|3)\b/,
  );
  if (!match) return null;
  const token = match[1];
  if (/^(1st|first|dose\s*1|1)$/.test(token)) return 1;
  if (/^(2nd|second|dose\s*2|2)$/.test(token)) return 2;
  if (/^(3rd|third|dose\s*3|3)$/.test(token)) return 3;
  return null;
}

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

const EMPTY = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, []]));
const label = (key) =>
  key.replace(/_/g, " ").replace(/\b\w/g, (s) => s.toUpperCase());
const dateOnly = (v) => (v ? String(v).slice(0, 10) : "");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const formatDate = (v) => {
  if (!v) return "—";
  const d = new Date(`${dateOnly(v)}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? String(v)
    : d.toLocaleDateString("en-PH", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
};
const nameOf = (c) =>
  [c.first_name, c.middle_name, c.last_name].filter(Boolean).join(" ");
const ageMonths = (v) => {
  if (!v) return null;
  const b = new Date(`${dateOnly(v)}T12:00:00`),
    n = new Date();
  let months =
    (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth();
  if (n.getDate() < b.getDate()) months--;
  return months;
};
const statusOf = (d) => {
  if (!d) return null;
  const x = dateOnly(d),
    now = today();
  if (x < now)
    return {
      text: "Missed / overdue",
      style: "bg-red-100 text-red-700",
      key: "missed",
    };
  if (x === now)
    return {
      text: "Due today",
      style: "bg-amber-100 text-amber-800",
      key: "today",
    };
  const days = Math.round(
    (new Date(`${x}T12:00:00`) - new Date(`${now}T12:00:00`)) / 86400000,
  );
  return days <= 7
    ? { text: "Upcoming", style: "bg-blue-100 text-blue-700", key: "upcoming" }
    : {
        text: "Scheduled",
        style: "bg-emerald-100 text-emerald-700",
        key: "scheduled",
      };
};
const getAssignedBarangayIds = (user) => {
  const ids = [];
  if (Array.isArray(user?.barangay_ids)) ids.push(...user.barangay_ids);
  if (Array.isArray(user?.assigned_barangays)) {
    ids.push(
      ...user.assigned_barangays.map((item) =>
        item && typeof item === "object" ? item.id : item,
      ),
    );
  }
  if (user?.barangay_id != null) ids.push(user.barangay_id);
  return [
    ...new Set(
      ids.filter((id) => id != null && String(id).trim() !== "").map(String),
    ),
  ];
};

const chunks = (arr, size = 100) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};
const baseInput =
  "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

const PAGE_SIZE = 8;

function Pagination({ page, total, pageSize = PAGE_SIZE, onPageChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <span className="text-slate-500">
        Showing {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-lg border px-3 py-2 font-medium disabled:opacity-40"
        >
          Previous
        </button>
        <span className="tabular-nums text-slate-600">
          Page {page} of {pages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(pages, page + 1))}
          disabled={page >= pages}
          className="rounded-lg border px-3 py-2 font-medium disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

export default function MidwifeChildMonitoring() {
  const [user] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  });
  const isMidwife = user?.role === "midwife";
  const isNurse = user?.role === "nurse";
  const assignedBarangayIds = getAssignedBarangayIds(user);
  const [authorizationChecked, setAuthorizationChecked] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [nurses, setNurses] = useState([]);
  const [accessBusy, setAccessBusy] = useState(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [children, setChildren] = useState([]);
  const [motherCandidates, setMotherCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [barangay, setBarangay] = useState("all");
  const [selected, setSelected] = useState(null);
  // A child's school grade is stored once on child_health_records, never on
  // individual child_immunization rows.
  const [gradeLevel, setGradeLevel] = useState("");
  const [gradeLoading, setGradeLoading] = useState(false);
  const [gradeSaving, setGradeSaving] = useState(false);
  const [gradeError, setGradeError] = useState("");
  const [gradeNotice, setGradeNotice] = useState("");
  const [activeView, setActiveView] = useState("children");
  const initialTrackerEnd = today();
  const initialTrackerStart = `${initialTrackerEnd.slice(0, 7)}-01`;
  const [trackerFromDate, setTrackerFromDate] = useState(initialTrackerStart);
  const [trackerToDate, setTrackerToDate] = useState(initialTrackerEnd);
  const [trackerBarangay, setTrackerBarangay] = useState("all");
  const [trackerCounts, setTrackerCounts] = useState({});
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [trackerError, setTrackerError] = useState("");
  const [section, setSection] = useState("monitoring");
  const [records, setRecords] = useState(EMPTY);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [pending, setPending] = useState([]);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const draftRef = useRef(null);
  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const deleteLock = useRef(false);
  const [childrenPage, setChildrenPage] = useState(1);
  const [nursesPage, setNursesPage] = useState(1);
  const [recordsPage, setRecordsPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);

  const refreshPending = useCallback(async () => {
    if (!user?.id || !user?.district_id) return;
    try {
      setPending(await pendingChildMonitoringChanges(user));
    } catch (e) {
      setError(`Unable to read pending changes: ${e.message}`);
    }
  }, [user?.id, user?.role, user?.district_id]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void refreshPending();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void refreshPending();
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refreshPending]);

  const syncFlightRef = useRef(false);
  const syncNow = useCallback(async () => {
    if (
      !user?.id ||
      !navigator.onLine ||
      syncing ||
      syncFlightRef.current ||
      (isNurse && !authorized)
    )
      return;
    syncFlightRef.current = true;
    setSyncing(true);
    try {
      const count = await syncChildMonitoringChanges(user);
      await refreshPending();
      setError(
        count
          ? `${count} pending change(s) synchronized.`
          : "Synchronization complete.",
      );
      // Refresh current child after synchronization; otherwise cached values may be stale.
      await loadChildren();
      if (selected) {
        await loadRecords(selected);
      }
    } catch (e) {
      setError(
        `Sync stopped: ${e.message}. Unsynchronized changes remain on this device.`,
      );
      await refreshPending();
    } finally {
      syncFlightRef.current = false;
      setSyncing(false);
    }
  }, [user, syncing, isNurse, authorized, refreshPending, selected]);

  // Keep the latest sync callback without making the retry effect run again
  // whenever unrelated component state changes.
  const syncNowRef = useRef(syncNow);
  syncNowRef.current = syncNow;

  // Automatically send queued work when the page opens online, when the
  // connection returns, or when a new pending queue entry appears.
  useEffect(() => {
    if (!online || pending.length === 0 || (isNurse && !authorized)) return;
    void syncNowRef.current?.();
  }, [online, pending.length, isNurse, authorized]);

  const loadNurseAccess = useCallback(async () => {
    if (!isMidwife || !user?.district_id) return;
    setAccessLoading(true);
    setAccessError("");
    try {
      const [people, grants] = await Promise.all([
        supabase
          .from("users")
          .select(
            "id,first_name,middle_name,last_name,username,email,is_active,is_retired,district_id",
          )
          .eq("role", "nurse")
          .eq("is_retired", false)
          .eq("district_id", user.district_id)
          .order("last_name"),
        supabase
          .from("child_monitoring_access")
          .select("id,nurse_id,is_active,granted_at,granted_by")
          .eq("midwife_id", user.id)
          .eq("district_id", user.district_id),
      ]);
      if (people.error) throw people.error;
      if (grants.error) throw grants.error;
      const byNurse = new Map(
        (grants.data || []).map((g) => [String(g.nurse_id), g]),
      );
      setNurses(
        (people.data || []).map((n) => ({
          ...n,
          access: byNurse.get(String(n.id)) || null,
        })),
      );
    } catch (e) {
      setAccessError(e.message || "Unable to load nurse permissions.");
    } finally {
      setAccessLoading(false);
    }
  }, [isMidwife, user?.id, user?.district_id]);

  const checkAuthorization = useCallback(async () => {
    setAuthorizationChecked(false);
    setAuthorized(false);
    if (!navigator.onLine && isNurse) {
      setAccessError(
        "Nurse authorization must be verified online before accessing monitoring records.",
      );
      setAuthorizationChecked(true);
      return;
    }
    if (!isNurse || !user?.id || !user?.district_id) {
      setAuthorizationChecked(true);
      return;
    }
    try {
      await verifyChildMonitoringActor(user);
      const { data, error: e } = await supabase
        .from("child_monitoring_access")
        .select("id")
        .eq("nurse_id", user.id)
        .eq("district_id", user.district_id)
        .eq("is_active", true)
        .limit(1);
      if (e) throw e;
      setAuthorized(Boolean(data?.length));
    } catch (e) {
      setAccessError(e.message || "Unable to verify authorization.");
    } finally {
      setAuthorizationChecked(true);
    }
  }, [isNurse, user?.id, user?.district_id]);

  useEffect(() => {
    void checkAuthorization();
  }, [checkAuthorization]);
  useEffect(() => {
    void loadNurseAccess();
  }, [loadNurseAccess]);

  const changeAccess = async (nurse, enable) => {
    if (
      !isMidwife ||
      !user?.district_id ||
      !nurse?.id ||
      nurse.is_active !== true ||
      nurse.is_retired !== false
    )
      return;
    if (
      !window.confirm(
        `${enable ? "Authorize" : "Revoke access for"} ${nameOf(nurse)} to monitor children in this district?`,
      )
    )
      return;
    setAccessBusy(nurse.id);
    setAccessError("");
    try {
      await verifyChildMonitoringActor(user);
      const { data: current, error: nurseError } = await supabase
        .from("users")
        .select("id")
        .eq("id", nurse.id)
        .eq("role", "nurse")
        .eq("district_id", user.district_id)
        .eq("is_active", true)
        .eq("is_retired", false)
        .single();
      if (nurseError || !current)
        throw new Error("Nurse account is no longer eligible.");
      const old = nurse.access;
      const values = {
        is_active: enable,
        granted_by: user.id,
        granted_at: enable ? new Date().toISOString() : old?.granted_at || null,
        revoked_at: enable ? null : new Date().toISOString(),
      };
      const result = old?.id
        ? await supabase
            .from("child_monitoring_access")
            .update(values)
            .eq("id", old.id)
            .eq("midwife_id", user.id)
            .eq("district_id", user.district_id)
            .select("id")
            .single()
        : await supabase
            .from("child_monitoring_access")
            .insert({
              ...values,
              midwife_id: user.id,
              nurse_id: nurse.id,
              district_id: user.district_id,
            })
            .select("id")
            .single();
      if (result.error) throw result.error;
      const { error: auditError } = await supabase
        .from("it_audit_logs")
        .insert({
          actor_id: user.id,
          action: enable
            ? "child_monitoring_access_granted"
            : "child_monitoring_access_revoked",
          entity_type: "child_monitoring_access",
          entity_id: String(result.data.id),
          details: {
            audit_status: "success",
            module: "Child Monitoring",
            nurse_id: nurse.id,
            district_id: user.district_id,
          },
        });
      if (auditError)
        console.warn(
          "Authorization changed, but audit logging failed:",
          auditError,
        );
      await loadNurseAccess();
    } catch (e) {
      setAccessError(e.message || "Unable to update access.");
    } finally {
      setAccessBusy(null);
    }
  };

  const loadChildren = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (!user?.id || (!isMidwife && !isNurse))
        throw new Error("A valid Midwife or Nurse account is required.");
      if (isMidwife && assignedBarangayIds.length === 0)
        throw new Error(
          "Your Midwife account has no active barangay assignments. Please ask the administrator to assign at least one barangay.",
        );
      if (isNurse && user.district_id == null)
        throw new Error("Your Nurse account has no assigned district.");
      if (isNurse && (!authorizationChecked || !authorized)) {
        setChildren([]);
        return;
      }

      const cacheScope = isMidwife
        ? `barangays:${[...assignedBarangayIds].sort().join(",")}`
        : "district";
      const cachedChildren = await readChildMonitoringCache(
        user,
        "children",
        cacheScope,
      );
      if (!navigator.onLine && cachedChildren) setChildren(cachedChildren);
      if (!navigator.onLine) {
        if (!cachedChildren)
          setError("No cached child directory. Open this page online first.");
        return;
      }
      await verifyChildMonitoringActor(user);
      // Midwife: all explicitly assigned barangays in her district.
      // Authorized Nurse: all barangays in the authorized district.
      let barangayQuery = supabase
        .from("barangays")
        .select("id,name,district_id");
      barangayQuery = isMidwife
        ? barangayQuery
            .in("id", assignedBarangayIds)
            .eq("district_id", user.district_id)
        : barangayQuery.eq("district_id", user.district_id);
      const { data: scopedBarangays, error: bErr } = await barangayQuery;
      if (bErr) throw bErr;
      const barangayIds = (scopedBarangays || []).map((b) => b.id);
      if (!barangayIds.length) {
        setChildren([]);
        return;
      }

      let areas = [];
      for (const group of chunks(barangayIds)) {
        const { data, error: e } = await supabase
          .from("local_areas")
          .select("id,name,barangay_id")
          .in("barangay_id", group);
        if (e) throw e;
        areas.push(...(data || []));
      }
      const areaIds = areas.map((a) => a.id);
      if (!areaIds.length) {
        setChildren([]);
        return;
      }

      let households = [];
      for (const group of chunks(areaIds)) {
        // Paginate to avoid Supabase's default 1000-row limit.
        for (let start = 0; ; start += 1000) {
          const { data, error: e } = await supabase
            .from("households")
            .select(
              "id,household_code,household_head,local_area_id,is_archived",
            )
            .eq("is_archived", false)
            .in("local_area_id", group)
            .range(start, start + 999);
          if (e) throw e;
          households.push(...(data || []));
          if ((data || []).length < 1000) break;
        }
      }
      const householdIds = households.map((h) => h.id);
      if (!householdIds.length) {
        setChildren([]);
        return;
      }

      let residents = [];
      for (const group of chunks(householdIds)) {
        for (let start = 0; ; start += 1000) {
          const { data, error: e } = await supabase
            .from("residents")
            .select(
              "id,household_id,first_name,middle_name,last_name,sex,birth_date,is_archived",
            )
            .eq("is_archived", false)
            .in("household_id", group)
            .range(start, start + 999);
          if (e) throw e;
          residents.push(...(data || []));
          if ((data || []).length < 1000) break;
        }
      }
      const underFive = residents.filter((r) => {
        const m = ageMonths(r.birth_date);
        return m !== null && m >= 0 && m < 60;
      });
      const residentIds = underFive.map((r) => r.id);
      let healthRecords = [];
      for (const group of chunks(residentIds)) {
        const { data, error: e } = await supabase
          .from("child_health_records")
          .select(
            "id,resident_id,date_of_registration,document_record_no,grade_level,is_archived",
          )
          .in("resident_id", group);
        if (e) throw e;
        healthRecords.push(...(data || []));
      }
      const areaMap = new Map(areas.map((a) => [String(a.id), a]));
      const barangayMap = new Map(
        (scopedBarangays || []).map((b) => [String(b.id), b]),
      );
      const householdMap = new Map(households.map((h) => [String(h.id), h]));
      const healthMap = new Map(
        healthRecords.map((r) => [String(r.resident_id), r]),
      );
      const nextChildren = underFive
        .map((r) => {
          const house = householdMap.get(String(r.household_id));
          const area = areaMap.get(String(house?.local_area_id));
          const bg = barangayMap.get(String(area?.barangay_id));
          return {
            ...r,
            household: house,
            area,
            barangay: bg,
            health_record: healthMap.get(String(r.id)) || null,
          };
        })
        .filter(monitorableChild)
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
      setChildren(nextChildren);
      await writeChildMonitoringCache(
        user,
        "children",
        cacheScope,
        nextChildren,
      );
    } catch (e) {
      setError(e.message || "Could not load children in your authorized area.");
      if (navigator.onLine) setChildren([]);
    } finally {
      setLoading(false);
    }
  }, [
    user?.id,
    user?.role,
    user?.district_id,
    user?.barangay_id,
    user?.barangay_ids,
    user?.assigned_barangays,
    assignedBarangayIds.join(","),
    isMidwife,
    isNurse,
    authorized,
    authorizationChecked,
  ]);

  useEffect(() => {
    if (isMidwife || (isNurse && authorizationChecked)) void loadChildren();
  }, [loadChildren, isMidwife, isNurse, authorizationChecked, online]);

  useEffect(() => {
    if (
      !loading &&
      selected &&
      !children.some((c) => String(c.id) === String(selected.id))
    ) {
      const d = draftRef.current;
      if (d)
        void writeChildMonitoringDraft(
          user,
          d.childId,
          d.section,
          d.recordKey,
          d.data,
        ).catch((e) => setError(e.message));
      setSelected(null);
      setFormOpen(false);
      setDraftReady(false);
      draftRef.current = null;
      setRecords(EMPTY);
    }
  }, [loading, children, selected, user]);

  const loadRecords = useCallback(
    async (child) => {
      if (!child?.health_record?.id || !monitorableChild(child)) return;
      setLoadingRecords(true);
      try {
        if (navigator.onLine)
          await verifyChildMonitoringScope(user, child.health_record.id);
        const cachedRecords = await readChildMonitoringCache(
          user,
          "records",
          child.health_record.id,
        );
        if (cachedRecords) setRecords(cachedRecords);
        if (!navigator.onLine) {
          if (!cachedRecords)
            setError(
              "No cached monitoring details for this child. Open online first.",
            );
          return;
        }
        const entries = await Promise.all(
          Object.entries(SECTIONS).map(async ([key, cfg]) => {
            const { data, error: e } = await supabase
              .from(cfg.table)
              .select("*")
              .eq("child_health_record_id", child.health_record.id)
              .order(cfg.date, { ascending: false });
            if (e) throw new Error(`${cfg.label}: ${e.message}`);
            return [key, data || []];
          }),
        );
        const nextRecords = Object.fromEntries(entries);
        setRecords(nextRecords);
        await writeChildMonitoringCache(
          user,
          "records",
          child.health_record.id,
          nextRecords,
        );
      } catch (e) {
        setError(e.message);
      } finally {
        setLoadingRecords(false);
      }
    },
    [user],
  );

  const loadChildGrade = useCallback(
    async (child) => {
      const healthRecordId = child?.health_record?.id;
      setGradeError("");
      setGradeNotice("");
      setGradeLevel(child?.health_record?.grade_level || "");
      if (!healthRecordId || !navigator.onLine) return;
      setGradeLoading(true);
      try {
        await verifyChildMonitoringScope(user, healthRecordId);
        const { data, error: gradeLoadError } = await supabase
          .from("child_health_records")
          .select("id,grade_level")
          .eq("id", healthRecordId)
          .maybeSingle();
        if (gradeLoadError) throw gradeLoadError;
        const savedGrade = data?.grade_level || "";
        setGradeLevel(savedGrade);
        const updatedHealthRecord = {
          ...child.health_record,
          grade_level: savedGrade,
        };
        setSelected((current) =>
          current &&
          String(current.health_record?.id) === String(healthRecordId)
            ? { ...current, health_record: updatedHealthRecord }
            : current,
        );
        setChildren((current) =>
          current.map((item) =>
            String(item.health_record?.id) === String(healthRecordId)
              ? { ...item, health_record: updatedHealthRecord }
              : item,
          ),
        );
      } catch (e) {
        setGradeError(e.message || "Could not load the child's grade level.");
      } finally {
        setGradeLoading(false);
      }
    },
    [user],
  );

  const saveChildGrade = async () => {
    const healthRecordId = selected?.health_record?.id;
    if (!healthRecordId || gradeSaving || (isNurse && !authorized)) return;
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
      await verifyChildMonitoringScope(user, healthRecordId);
      const { data, error: gradeSaveError } = await supabase
        .from("child_health_records")
        .update({
          grade_level: gradeLevel || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", healthRecordId)
        .select("id,grade_level")
        .maybeSingle();
      if (gradeSaveError) throw gradeSaveError;
      if (!data)
        throw new Error(
          "The child profile was not updated. Check your access permissions.",
        );
      const savedGrade = data.grade_level || "";
      setGradeLevel(savedGrade);
      const updatedHealthRecord = {
        ...selected.health_record,
        grade_level: savedGrade,
      };
      setSelected((current) =>
        current && String(current.health_record?.id) === String(healthRecordId)
          ? { ...current, health_record: updatedHealthRecord }
          : current,
      );
      setChildren((current) =>
        current.map((child) =>
          String(child.health_record?.id) === String(healthRecordId)
            ? { ...child, health_record: updatedHealthRecord }
            : child,
        ),
      );
      setGradeNotice("Grade level saved to the child's profile.");
    } catch (e) {
      setGradeError(e.message || "Unable to save the child's grade level.");
    } finally {
      setGradeSaving(false);
    }
  };

  const openChild = (child) => {
    if (!child.health_record || !monitorableChild(child)) return;
    setSelected(child);
    setGradeLevel(child.health_record?.grade_level || "");
    setGradeError("");
    setGradeNotice("");
    if (navigator.onLine) void loadChildGrade(child);
    setSection("monitoring");
    setRecords(EMPTY);
    void loadRecords(child);
  };

  useEffect(() => {
    let active = true;
    const householdId = selected?.household?.id;
    if (!householdId || !navigator.onLine) {
      setMotherCandidates([]);
      return () => {
        active = false;
      };
    }
    (async () => {
      const { data, error } = await supabase
        .from("residents")
        .select(
          "id,first_name,middle_name,last_name,sex,birth_date,household_id,is_archived",
        )
        .eq("household_id", householdId)
        .eq("is_archived", false)
        .order("first_name");
      if (!active) return;
      if (error) {
        console.warn("Unable to load mother candidates:", error);
        setMotherCandidates([]);
        return;
      }
      setMotherCandidates(
        (data || []).filter((r) =>
          ["female", "f"].includes(String(r.sex || "").toLowerCase()),
        ),
      );
    })();
    return () => {
      active = false;
    };
  }, [selected?.household?.id]);

  const startForm = async (record) => {
    if (!monitorableChild(selected)) return;
    try {
      if (navigator.onLine)
        await verifyChildMonitoringScope(user, selected.health_record.id);
    } catch (e) {
      setError(e.message);
      void loadChildren();
      return;
    }
    const cfg = SECTIONS[section];
    const initial = Object.fromEntries(
      Object.entries(cfg.fields).map(([field, type]) => [
        field,
        record?.[field] ??
          cfg.defaults?.[field] ??
          (type === "boolean" ? false : ""),
      ]),
    );
    if (section === "newborn") {
      initial.mother_name =
        selected?.health_record?.mother_name || initial.mother_name || "";
      initial.mother_resident_id =
        record?.mother_resident_id || initial.mother_resident_id || "";
    }
    const recordKey = record?.id || "new";
    setEditing(record || null);
    setForm(initial);
    setFormOpen(true);
    setDraftReady(false);
    setDraftMessage("Loading draft...");
    let value = initial;
    try {
      const saved = await readChildMonitoringDraft(
        user,
        selected.health_record.id,
        section,
        recordKey,
      );
      if (
        saved &&
        window.confirm("Restore unfinished changes for this monitoring form?")
      ) {
        value = { ...initial, ...saved };
        setDraftMessage("Draft restored");
      } else if (saved) {
        await deleteChildMonitoringDraft(
          user,
          selected.health_record.id,
          section,
          recordKey,
        );
        setDraftMessage("New draft");
      } else setDraftMessage("Draft saves automatically");
    } catch (e) {
      setDraftMessage(`Draft storage unavailable: ${e.message}`);
    }
    draftRef.current = {
      childId: selected.health_record.id,
      section,
      recordKey,
      data: value,
    };
    setForm(value);
    setDraftReady(true);
  };

  useEffect(() => {
    if (!formOpen || !draftReady || !draftRef.current || !user?.id) return;
    draftRef.current = { ...draftRef.current, data: form };
    const snapshot = draftRef.current;
    const timer = window.setTimeout(async () => {
      try {
        await writeChildMonitoringDraft(
          user,
          snapshot.childId,
          snapshot.section,
          snapshot.recordKey,
          snapshot.data,
        );
        setDraftMessage("Draft saved locally");
      } catch (e) {
        setDraftMessage(`Draft save failed: ${e.message}`);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [form, formOpen, draftReady, user]);

  const closeForm = async () => {
    if (saving) return;
    if (draftRef.current) {
      try {
        const d = draftRef.current;
        await writeChildMonitoringDraft(
          user,
          d.childId,
          d.section,
          d.recordKey,
          form,
        );
      } catch (e) {
        alert(`Cannot preserve draft: ${e.message}`);
        return;
      }
    }
    setFormOpen(false);
    setDraftReady(false);
    draftRef.current = null;
  };

  const clearDraft = async () => {
    const d = draftRef.current;
    draftRef.current = null;
    setDraftReady(false);
    if (d)
      await deleteChildMonitoringDraft(user, d.childId, d.section, d.recordKey);
  };

  const save = async () => {
    if (
      !monitorableChild(selected) ||
      !selected?.health_record?.id ||
      saving ||
      (isNurse && !authorized)
    )
      return;
    const cfg = SECTIONS[section];
    const requiredDate = cfg.date;
    if (requiredDate && !form[requiredDate] && section !== "newborn") {
      alert(`Please enter ${label(requiredDate)}.`);
      return;
    }
    if (
      form.next_visit_date &&
      form[requiredDate] &&
      form.next_visit_date < form[requiredDate]
    ) {
      alert("Next visit cannot be before the recorded visit date.");
      return;
    }
    if (section === "sick" && !String(form.diagnosis || "").trim()) {
      alert("Please enter the diagnosis.");
      return;
    }
    if (section === "immunization") {
      if (!String(form.vaccine_name || "").trim()) {
        alert("Please select a vaccine name.");
        return;
      }
      if (!String(form.dose || "").trim()) {
        alert("Please enter the vaccine dose.");
        return;
      }
    }
    const data = {
      child_health_record_id: selected.health_record.id,
      updated_at: new Date().toISOString(),
    };
    for (const [key, type] of Object.entries(cfg.fields)) {
      const value = form[key];
      data[key] =
        type === "boolean"
          ? Boolean(value)
          : value === "" || value == null
            ? null
            : type === "number"
              ? Number(value)
              : typeof value === "string"
                ? value.trim()
                : value;
    }
    if (section === "newborn") {
      data.mother_resident_id = form.mother_resident_id || null;
      delete data.mother_name; // Stored on child_health_records, not child_newborn_tracking.
      data.exclusive_breastfeeding =
        form.exclusive_breastfeeding === ""
          ? null
          : form.exclusive_breastfeeding === "Yes";
    }
    if (section === "sick") {
      data.consultation_type = "Sick child consultation";
      data.diagnosis = String(form.diagnosis || "").trim();
      data.other_diagnosis =
        data.diagnosis === "Other"
          ? String(form.other_diagnosis || "").trim() || null
          : null;
      data.vitamin_a_given = form.vitamin_a_given === "Yes";
      data.ors_given = form.ors_given === "Yes";
      data.zinc_given = form.zinc_given === "Yes";
      data.created_by = editing?.created_by ?? user.id;
    }
    setSaving(true);
    try {
      if (section === "newborn") {
        const motherName = String(form.mother_name ?? "").trim();
        const existingMotherName = String(
          selected?.health_record?.mother_name ?? "",
        ).trim();
        if (!navigator.onLine && motherName !== existingMotherName) {
          throw new Error(
            "An internet connection is required to save a new or changed mother's name. Reconnect and save the Newborn Tracking record again.",
          );
        }
        if (navigator.onLine && motherName !== existingMotherName) {
          const { error: motherNameError } = await supabase
            .from("child_health_records")
            .update({
              mother_name: motherName || null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", selected.health_record.id);
          if (motherNameError) throw motherNameError;
          setSelected((current) =>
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
      if (section === "sick") {
        if (!navigator.onLine) {
          throw new Error(
            "Sick-child consultation records require an internet connection. Other monitoring sections remain available offline.",
          );
        }
        await verifyChildMonitoringScope(user, selected.health_record.id);
        const query = editing?.id
          ? supabase
              .from("child_sick_consultations")
              .update(data)
              .eq("id", editing.id)
              .eq("child_health_record_id", selected.health_record.id)
          : supabase.from("child_sick_consultations").insert(data);
        const { data: savedRows, error: sickSaveError } =
          await query.select("*");
        if (sickSaveError) throw sickSaveError;
        const saved = savedRows?.[0] || { ...data, id: editing?.id };
        const nextRecords = {
          ...records,
          sick: editing?.id
            ? (records.sick || []).map((row) =>
                String(row.id) === String(editing.id) ? saved : row,
              )
            : [saved, ...(records.sick || [])],
        };
        setRecords(nextRecords);
        await writeChildMonitoringCache(
          user,
          "records",
          selected.health_record.id,
          nextRecords,
        );
        await clearDraft();
        setFormOpen(false);
        setEditing(null);
        await loadRecords(selected);
        return;
      }
      const operation = {
        table: cfg.table,
        section,
        method: editing?.id ? "update" : "insert",
        rowId: editing?.id ?? null,
        childHealthRecordId: selected.health_record.id,
        payload: editing?.id ? data : { ...data, created_by: user.id },
      };
      await queueChildMonitoringChange(user, operation);
      await clearDraft();
      const temporary = {
        ...operation.payload,
        id: editing?.id || `pending-${Date.now()}`,
      };
      const nextRecords = {
        ...records,
        [section]: editing?.id
          ? (records[section] || []).map((r) =>
              String(r.id) === String(editing.id) ? temporary : r,
            )
          : [temporary, ...(records[section] || [])],
      };
      setRecords(nextRecords);
      await writeChildMonitoringCache(
        user,
        "records",
        selected.health_record.id,
        nextRecords,
      );
      setFormOpen(false);
      setEditing(null);
      await refreshPending();
      if (navigator.onLine) {
        // Save to IndexedDB first, then immediately attempt synchronization.
        // If the network/server is unavailable, syncNow retains the queue.
        await syncNow();
      } else {
        setError(
          "Saved on this device. It will synchronize automatically when the internet connection returns.",
        );
      }
    } catch (e) {
      alert(`Unable to queue record: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };
  const remove = (record) => {
    if (
      !isMidwife ||
      !monitorableChild(selected) ||
      !navigator.onLine ||
      syncing ||
      saving ||
      loadingRecords ||
      String(record.id).startsWith("pending-")
    )
      return;
    setDeleteReason("");
    setDeleteConfirmation("");
    setDeleteTarget({ record, section, child: selected });
  };
  const confirmDelete = async () => {
    if (
      !isMidwife ||
      !deleteTarget ||
      deleteLock.current ||
      !navigator.onLine ||
      syncing ||
      saving ||
      deleteConfirmation !== "DELETE" ||
      deleteReason.trim().length < 10 ||
      deleteReason.trim().length > 500
    )
      return;
    const { record, section: targetSection, child } = deleteTarget;
    const childId = child.health_record.id;
    deleteLock.current = true;
    setBusyId(record.id);
    let committed = false;
    try {
      await verifyChildMonitoringScope(user, childId);
      if (
        (await pendingChildMonitoringChanges(user)).some(
          (x) => String(x.childHealthRecordId) === String(childId),
        )
      )
        throw new Error("Synchronize pending changes for this child first.");
      let deletionMessage = "Monitoring record deleted.";
      if (targetSection === "sick") {
        const { data, error } = await supabase
          .from("child_sick_consultations")
          .delete()
          .eq("id", record.id)
          .eq("child_health_record_id", childId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data?.id)
          throw new Error("Deletion was not confirmed by the database.");
        deletionMessage = "Sick-child consultation record deleted.";
      } else {
        const token = sessionStorage.getItem("mchms_session_token");
        if (!token) throw new Error("Sign in again.");
        const { data, error } = await supabase.rpc(
          "mchms_child_monitoring_delete",
          {
            p_token: token,
            p_child_id: childId,
            p_section: targetSection,
            p_record_id: record.id,
            p_reason: deleteReason.trim(),
            p_confirmation: deleteConfirmation,
          },
        );
        if (error) throw error;
        if (!data?.success) throw new Error("Deletion not confirmed.");
        deletionMessage = "Monitoring record deleted.";
      }
      committed = true;
      setDeleteTarget(null);
      setRecords((old) => ({
        ...old,
        [targetSection]: (old[targetSection] || []).filter(
          (r) => String(r.id) !== String(record.id),
        ),
      }));
      await deleteChildMonitoringDraft(user, childId, targetSection, record.id);
      await loadRecords(child);
      alert(deletionMessage);
    } catch (e) {
      alert(
        committed
          ? "Deletion committed. Refresh records before continuing."
          : e.message || "Deletion failed.",
      );
    } finally {
      deleteLock.current = false;
      setBusyId(null);
    }
  };

  const barangays = useMemo(
    () =>
      Array.from(
        new Map(
          children
            .filter((c) => c.barangay)
            .map((c) => [String(c.barangay.id), c.barangay]),
        ).values(),
      ).sort((a, b) => a.name.localeCompare(b.name)),
    [children],
  );
  const loadVaccineTracker = useCallback(async () => {
    setTrackerError("");
    setTrackerCounts({ rows: [], totals: {} });

    if (!online) {
      setTrackerError(
        "Connect to the internet to retrieve vaccine administration counts.",
      );
      return;
    }
    if (isNurse && (!authorizationChecked || !authorized)) return;
    if (!trackerFromDate || !trackerToDate || trackerFromDate > trackerToDate) {
      setTrackerError("Please select a valid date range.");
      return;
    }

    const scopedChildren = children.filter(
      (child) =>
        child?.health_record?.id &&
        child?.area?.id != null &&
        (trackerBarangay === "all" ||
          String(child.barangay?.id) === trackerBarangay),
    );

    // Create a row for every local area represented in the authorized child
    // directory, including areas with zero vaccinations in the selected period.
    const areaMap = new Map();
    scopedChildren.forEach((child) => {
      const areaId = String(child.area.id);
      if (!areaMap.has(areaId)) {
        areaMap.set(areaId, {
          id: areaId,
          name: child.area.name || "Unnamed local area",
          barangayName: child.barangay?.name || "",
          childIds: new Set(),
          vaccineChildIds: Object.fromEntries(
            TRACKER_VACCINES.map((vaccine) => [vaccine.key, new Set()]),
          ),
        });
      }
      areaMap.get(areaId).childIds.add(String(child.health_record.id));
    });

    const childAreaByHealthId = new Map(
      scopedChildren.map((child) => [
        String(child.health_record.id),
        String(child.area.id),
      ]),
    );
    const childIds = [...childAreaByHealthId.keys()];

    setTrackerLoading(true);
    try {
      for (const group of chunks(childIds, 100)) {
        const { data, error: queryError } = await supabase
          .from("child_immunization")
          .select("child_health_record_id,vaccination_date,vaccine_name,dose")
          .in("child_health_record_id", group)
          .gte("vaccination_date", trackerFromDate)
          .lte("vaccination_date", trackerToDate);
        if (queryError) throw queryError;

        (data || []).forEach((record) => {
          const childId = String(record.child_health_record_id || "");
          const areaId = childAreaByHealthId.get(childId);
          const area = areaMap.get(areaId);
          if (!area) return;

          const vaccineName = String(record.vaccine_name || "")
            .toLowerCase()
            .replace(/[_./()-]+/g, " ")
            .replace(/\\s+/g, " ")
            .trim();
          const doseNumber = getTrackerDoseNumber(record.dose);

          TRACKER_VACCINES.forEach((vaccine) => {
            if (!vaccine.match(vaccineName)) return;
            if (vaccine.dose && doseNumber !== vaccine.dose) return;

            // Count each child once in each vaccine-dose column, even if
            // duplicate administration rows exist for that same dose.
            area.vaccineChildIds[vaccine.key].add(childId);
          });
        });
      }

      const rows = [...areaMap.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((area) => {
          const counts = Object.fromEntries(
            TRACKER_VACCINES.map((vaccine) => [
              vaccine.key,
              area.vaccineChildIds[vaccine.key].size,
            ]),
          );
          return {
            id: area.id,
            name: area.name,
            barangayName: area.barangayName,
            counts,
          };
        });

      const totals = Object.fromEntries(
        TRACKER_VACCINES.map((vaccine) => [
          vaccine.key,
          rows.reduce((sum, row) => sum + row.counts[vaccine.key], 0),
        ]),
      );

      setTrackerCounts({ rows, totals });
    } catch (e) {
      setTrackerError(
        e.message || "Unable to load vaccine administration counts.",
      );
    } finally {
      setTrackerLoading(false);
    }
  }, [
    online,
    isNurse,
    authorizationChecked,
    authorized,
    children,
    trackerFromDate,
    trackerToDate,
    trackerBarangay,
  ]);

  useEffect(() => {
    if (
      activeView === "vaccines" &&
      (!isNurse || (authorizationChecked && authorized))
    ) {
      void loadVaccineTracker();
    }
  }, [
    activeView,
    loadVaccineTracker,
    isNurse,
    authorizationChecked,
    authorized,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return children.filter(
      (c) =>
        monitorableChild(c) &&
        (barangay === "all" || String(c.barangay?.id) === barangay) &&
        (!q ||
          [
            nameOf(c),
            c.household?.household_code,
            c.barangay?.name,
            c.area?.name,
          ].some((s) =>
            String(s || "")
              .toLowerCase()
              .includes(q),
          )),
    );
  }, [children, barangay, search]);
  const registered = filtered.filter((c) => c.health_record).length;
  const isDeathSection = section === "death";
  const sectionCfg = SECTIONS[section] || {
    label: "Child Death Record",
    icon: ShieldOff,
  };
  const Icon = sectionCfg.icon;
  const list = records[section] || [];
  const pageCount = (items, page) =>
    items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const visibleChildren = pageCount(filtered, childrenPage);
  const visibleNurses = pageCount(nurses, nursesPage);
  const visibleRecords = pageCount(list, recordsPage);
  const visiblePending = pageCount(pending, pendingPage);

  useEffect(() => setChildrenPage(1), [search, barangay]);
  useEffect(() => setNursesPage(1), [nurses.length]);
  useEffect(() => setRecordsPage(1), [selected?.id, section]);
  useEffect(() => {
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (recordsPage > pages) setRecordsPage(pages);
  }, [list.length, recordsPage]);
  useEffect(() => {
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (childrenPage > pages) setChildrenPage(pages);
  }, [filtered.length, childrenPage]);
  useEffect(() => {
    const pages = Math.max(1, Math.ceil(pending.length / PAGE_SIZE));
    if (pendingPage > pages) setPendingPage(pages);
  }, [pending.length, pendingPage]);

  return (
    <DashboardLayout>
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-teal-100 p-3 text-teal-700">
              <Baby size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Child Monitoring
              </h1>
              <p className="text-sm text-slate-500">
                Assigned-area child monitoring for Midwives and authorized
                district-wide access for Nurses, including BNS records.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm ${online ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}
            >
              {online ? <Wifi size={16} /> : <WifiOff size={16} />}
              {online ? "Online" : "Offline"}
            </span>
            <button
              type="button"
              onClick={() => {
                void refreshPending();
                setPendingOpen(true);
              }}
              className="rounded-lg border px-3 py-2 text-sm font-semibold"
            >
              <Clock3 size={15} className="mr-1 inline" /> View Pending Changes
              ({pending.length})
            </button>
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={!online || syncing || (isNurse && !authorized)}
              className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {syncing ? "Syncing..." : "Sync Now"}
            </button>
            <button
              onClick={loadChildren}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />{" "}
              Refresh
            </button>
          </div>
        </div>
        {isNurse && !authorizationChecked && (
          <p className="rounded-xl border bg-white p-4 text-sm">
            Checking child-monitoring authorization...
          </p>
        )}
        {isNurse && authorizationChecked && !authorized && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            <strong>Child Monitoring access is not authorized.</strong> A
            Midwife in your district must grant you access before you can view
            or edit child monitoring records.
            <button
              type="button"
              onClick={checkAuthorization}
              className="ml-3 rounded-lg border border-amber-300 px-3 py-1.5 font-semibold"
            >
              Check again
            </button>
          </div>
        )}
        {isMidwife && (
          <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-slate-800">
                  <UserCheck size={19} /> Nurse Child-Monitoring Authorization
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Grant or revoke district-wide monitoring access when you are
                  unavailable. Pregnancy-monitoring access is managed
                  separately.
                </p>
              </div>
              <button
                onClick={loadNurseAccess}
                disabled={accessLoading}
                className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {accessLoading ? "Refreshing..." : "Refresh Nurses"}
              </button>
            </div>
            {accessError && (
              <p
                role="alert"
                className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                {accessError}
              </p>
            )}
            {accessLoading ? (
              <p className="p-5 text-sm text-slate-500">Loading nurses...</p>
            ) : !nurses.length ? (
              <p className="p-5 text-sm text-slate-500">
                No nurses assigned to your district.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Nurse</th>
                      <th className="px-5 py-3">Account</th>
                      <th className="px-5 py-3">Authorization</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleNurses.map((n) => (
                      <tr key={n.id}>
                        <td className="px-5 py-3">
                          <strong>{nameOf(n)}</strong>
                          <p className="text-xs text-slate-500">
                            {n.email || n.username || "—"}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          {n.is_active === false ? "Inactive" : "Active"}
                        </td>
                        <td className="px-5 py-3">
                          {n.access?.is_active
                            ? "Authorized"
                            : "Not authorized"}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            disabled={
                              accessBusy === n.id || n.is_active === false
                            }
                            onClick={() =>
                              changeAccess(n, !n.access?.is_active)
                            }
                            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 font-semibold text-white disabled:opacity-40 ${n.access?.is_active ? "bg-red-600" : "bg-teal-700"}`}
                          >
                            {n.access?.is_active ? (
                              <ShieldOff size={15} />
                            ) : (
                              <UserCheck size={15} />
                            )}{" "}
                            {accessBusy === n.id
                              ? "Saving..."
                              : n.access?.is_active
                                ? "Revoke"
                                : "Authorize"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={nursesPage}
              total={nurses.length}
              onPageChange={setNursesPage}
            />
          </section>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}
        {(!isNurse || authorized) && (
          <>
            <div className="flex flex-wrap gap-2 rounded-xl border bg-white p-2">
              <button
                type="button"
                onClick={() => setActiveView("children")}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${activeView === "children" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                Child Monitoring
              </button>
              <button
                type="button"
                onClick={() => setActiveView("vaccines")}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${activeView === "vaccines" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                <Syringe size={16} /> Vaccine Administration Tracker
              </button>
            </div>
            {activeView === "children" ? (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ["Children under five", filtered.length],
                    ["Registered children", registered],
                    [
                      "Barangays represented",
                      new Set(
                        filtered.map((c) => c.barangay?.id).filter(Boolean),
                      ).size,
                    ],
                  ].map(([title, value]) => (
                    <div
                      key={title}
                      className="rounded-xl border bg-white p-4 shadow-sm"
                    >
                      <p className="text-xs text-slate-500">{title}</p>
                      <p className="mt-1 text-2xl font-bold text-slate-900">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-3 rounded-xl border bg-white p-4">
                  <div className="relative min-w-56 flex-1">
                    <Search
                      size={17}
                      className="absolute left-3 top-3 text-slate-400"
                    />
                    <input
                      className={`${baseInput} pl-9`}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search child, household or area"
                    />
                  </div>
                  <select
                    className={`${baseInput} sm:w-64`}
                    value={barangay}
                    onChange={(e) => setBarangay(e.target.value)}
                  >
                    <option value="all">All barangays</option>
                    {barangays.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
                  <div className="border-b px-5 py-4 font-semibold">
                    Children in Authorized Area
                  </div>
                  {loading ? (
                    <p className="p-10 text-center text-slate-500">
                      Loading children in your authorized area...
                    </p>
                  ) : !filtered.length ? (
                    <p className="p-10 text-center text-slate-500">
                      No children found.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[760px] text-sm">
                        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                          <tr>
                            {[
                              "Child",
                              "Age",
                              "Sex",
                              "Household",
                              "Barangay",
                              "Registration",
                              "Action",
                            ].map((h) => (
                              <th key={h} className="px-4 py-3">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {visibleChildren.map((c) => (
                            <tr key={c.id} className="hover:bg-slate-50">
                              <td className="px-4 py-3 font-semibold">
                                {nameOf(c)}
                                <div className="text-xs font-normal text-slate-500">
                                  DOB: {formatDate(c.birth_date)}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                {ageMonths(c.birth_date)} months
                              </td>
                              <td className="px-4 py-3">{c.sex || "—"}</td>
                              <td className="px-4 py-3">
                                {c.household?.household_code || "—"}
                              </td>
                              <td className="px-4 py-3">
                                {c.barangay?.name || "—"}
                              </td>
                              <td className="px-4 py-3">
                                {c.health_record ? (
                                  <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs text-emerald-800">
                                    Registered
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800">
                                    Not registered
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <button
                                  disabled={!c.health_record}
                                  onClick={() => openChild(c)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-3 py-2 font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-40"
                                >
                                  <Eye size={15} /> Monitor
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <Pagination
                    page={childrenPage}
                    total={filtered.length}
                    onPageChange={setChildrenPage}
                  />
                </div>
              </>
            ) : (
              <section className="space-y-4 rounded-xl border bg-white p-4 shadow-sm">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                    <Syringe size={20} className="text-teal-700" />
                    Vaccine Administration Tracker
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Number of children vaccinated in each local area during the
                    selected date range. Each child is counted once per
                    vaccine-dose column; the final row shows the totals.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-sm font-medium text-slate-700">
                    From Date
                    <input
                      type="date"
                      value={trackerFromDate}
                      max={trackerToDate || undefined}
                      onChange={(e) => setTrackerFromDate(e.target.value)}
                      className={`${baseInput} mt-1`}
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    To Date
                    <input
                      type="date"
                      value={trackerToDate}
                      min={trackerFromDate || undefined}
                      onChange={(e) => setTrackerToDate(e.target.value)}
                      className={`${baseInput} mt-1`}
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Barangay
                    <select
                      value={trackerBarangay}
                      onChange={(e) => setTrackerBarangay(e.target.value)}
                      className={`${baseInput} mt-1 bg-white`}
                    >
                      <option value="all">All assigned barangays</option>
                      {barangays.map((item) => (
                        <option key={item.id} value={String(item.id)}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    Reporting period: {formatDate(trackerFromDate)} –{" "}
                    {formatDate(trackerToDate)}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadVaccineTracker()}
                    disabled={
                      trackerLoading ||
                      !online ||
                      !trackerFromDate ||
                      !trackerToDate ||
                      trackerFromDate > trackerToDate
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    <RefreshCw
                      size={15}
                      className={trackerLoading ? "animate-spin" : ""}
                    />
                    {trackerLoading ? "Loading..." : "Refresh Counts"}
                  </button>
                </div>
                {trackerError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
                  >
                    {trackerError}
                  </p>
                )}
                {trackerLoading ? (
                  <p className="py-8 text-center text-sm text-slate-500">
                    Loading vaccination records...
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full min-w-[1100px] text-sm">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="sticky left-0 z-10 border-b bg-slate-50 px-3 py-3 text-left">
                            Local Area
                          </th>
                          {TRACKER_VACCINES.map((vaccine) => (
                            <th
                              key={vaccine.key}
                              className="border-b px-2 py-3 text-center text-xs font-semibold text-slate-600"
                            >
                              {vaccine.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(trackerCounts.rows || []).length > 0 ? (
                          trackerCounts.rows.map((row) => (
                            <tr key={row.id} className="hover:bg-slate-50">
                              <th className="sticky left-0 border-b bg-white px-3 py-3 text-left font-medium text-slate-700">
                                <span>{row.name}</span>
                                {row.barangayName && (
                                  <span className="mt-0.5 block text-xs font-normal text-slate-400">
                                    {row.barangayName}
                                  </span>
                                )}
                              </th>
                              {TRACKER_VACCINES.map((vaccine) => (
                                <td
                                  key={vaccine.key}
                                  className="border-b border-l px-2 py-3 text-center tabular-nums text-slate-700"
                                >
                                  {row.counts[vaccine.key] ?? 0}
                                </td>
                              ))}
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td
                              colSpan={TRACKER_VACCINES.length + 1}
                              className="px-3 py-8 text-center text-sm text-slate-500"
                            >
                              No local areas or child records found for this
                              selection.
                            </td>
                          </tr>
                        )}
                        <tr className="bg-teal-50">
                          <th className="sticky left-0 border-t-2 border-teal-200 bg-teal-50 px-3 py-3 text-left font-bold text-teal-900">
                            TOTAL
                          </th>
                          {TRACKER_VACCINES.map((vaccine) => (
                            <td
                              key={vaccine.key}
                              className="border-l border-t-2 border-teal-200 px-2 py-3 text-center text-base font-bold tabular-nums text-teal-900"
                            >
                              {trackerCounts.totals?.[vaccine.key] ?? 0}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-xs text-slate-500">
                  Counts are based on distinct children in the current
                  authorized child directory, grouped by their household local
                  area and matching vaccination dates. Each child is counted
                  once per applicable vaccine-dose column. The TOTAL row sums
                  the local-area counts.
                </p>
              </section>
            )}
          </>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b p-4">
              <div>
                <h2 className="text-xl font-bold">{nameOf(selected)}</h2>
                <p className="text-xs text-slate-500">
                  {selected.barangay?.name} · {ageMonths(selected.birth_date)}{" "}
                  months · {selected.sex}
                </p>
              </div>
              <button
                aria-label="Close"
                className="rounded-lg p-2 hover:bg-slate-100"
                onClick={() => {
                  if (!formOpen) setSelected(null);
                }}
              >
                <X size={21} />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              <div className="flex gap-1 overflow-x-auto border-b bg-slate-50 p-2 md:w-60 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r">
                {Object.entries(SECTIONS).map(([key, cfg]) => {
                  const TabIcon = cfg.icon;
                  return (
                    <button
                      key={key}
                      onClick={() => setSection(key)}
                      className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold md:w-full ${section === key ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-white"}`}
                    >
                      <TabIcon size={16} />
                      <span className="flex-1">{cfg.label}</span>
                      <span className="rounded-full bg-black/10 px-2 py-0.5">
                        {records[key]?.length || 0}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSection("death")}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold md:w-full ${isDeathSection ? "bg-rose-700 text-white" : "text-slate-600 hover:bg-white"}`}
                >
                  <ShieldOff size={16} />
                  <span className="flex-1">Child Death Record</span>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {isDeathSection ? (
                  <ChildDeathSection
                    child={selected}
                    user={user}
                    online={online}
                    isMidwife={isMidwife}
                  />
                ) : (
                  <>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="flex items-center gap-2 font-bold">
                        <Icon size={20} />
                        {sectionCfg.label}
                      </h3>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            void loadRecords(selected);
                          }}
                          className="rounded-lg border p-2"
                          title="Refresh records"
                        >
                          <RefreshCw size={17} />
                        </button>
                        <button
                          onClick={() =>
                            startForm(
                              section === "newborn" ? list[0] || null : null,
                            )
                          }
                          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                        >
                          <Plus size={16} />
                          {section === "newborn" && list.length
                            ? "Edit Newborn"
                            : "Add Record"}
                        </button>
                      </div>
                    </div>
                    <section className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h4 className="font-semibold text-slate-800">
                            Child Educational Information
                          </h4>
                          <p className="mt-1 text-xs text-slate-600">
                            Save the child's school grade once in the child
                            profile. Immunization records will use this saved
                            grade for school-based Td/MR reporting. Update it
                            only when the child advances to another grade.
                          </p>
                        </div>
                        <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600">
                          Current:{" "}
                          {selected.health_record?.grade_level ||
                            "Not recorded"}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <label className="min-w-56 flex-1">
                          <span className="mb-1.5 block text-sm font-medium text-gray-700">
                            Grade Level
                          </span>
                          <select
                            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-gray-100"
                            value={gradeLevel}
                            disabled={gradeLoading || gradeSaving || !online}
                            onChange={(e) => {
                              setGradeLevel(e.target.value);
                              setGradeNotice("");
                            }}
                          >
                            <option value="">Select grade level...</option>
                            {SCHOOL_GRADE_OPTIONS.map((grade) => (
                              <option key={grade} value={grade}>
                                {grade}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => void saveChildGrade()}
                          disabled={
                            !online ||
                            gradeLoading ||
                            gradeSaving ||
                            (isNurse && !authorized) ||
                            gradeLevel ===
                              (selected.health_record?.grade_level || "")
                          }
                          className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          <Save size={15} />{" "}
                          {gradeSaving ? "Saving..." : "Save Grade Level"}
                        </button>
                      </div>
                      {gradeLoading && (
                        <p className="mt-2 text-xs text-slate-500">
                          Loading saved grade level...
                        </p>
                      )}
                      {gradeError && (
                        <p role="alert" className="mt-2 text-xs text-red-700">
                          {gradeError}
                        </p>
                      )}
                      {gradeNotice && (
                        <p className="mt-2 text-xs text-emerald-700">
                          {gradeNotice}
                        </p>
                      )}
                    </section>
                    {loadingRecords ? (
                      <p className="py-10 text-center text-slate-500">
                        Loading records...
                      </p>
                    ) : !list.length ? (
                      <div className="rounded-xl border border-dashed p-12 text-center text-slate-500">
                        No {sectionCfg.label.toLowerCase()} records yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {visibleRecords.map((r) => (
                          <div key={r.id} className="rounded-xl border p-4">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="font-semibold">
                                {formatDate(r[sectionCfg.date])}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => startForm(r)}
                                  disabled={String(r.id).startsWith("pending-")}
                                  title="Edit"
                                  className="rounded-lg p-2 text-blue-700 hover:bg-blue-50"
                                >
                                  <Pencil size={16} />
                                </button>
                                {isMidwife && (
                                  <button
                                    disabled={
                                      !online ||
                                      busyId !== null ||
                                      syncing ||
                                      saving ||
                                      loadingRecords ||
                                      String(r.id).startsWith("pending-")
                                    }
                                    onClick={() => remove(r)}
                                    title="Delete"
                                    className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                              {Object.keys(sectionCfg.fields)
                                .filter(
                                  (k) =>
                                    r[k] !== null &&
                                    r[k] !== undefined &&
                                    r[k] !== "",
                                )
                                .map((k) => (
                                  <div key={k} className="min-w-0">
                                    <p className="text-xs text-slate-500">
                                      {label(k)}
                                    </p>
                                    <p className="break-words text-sm font-medium">
                                      {typeof r[k] === "boolean"
                                        ? r[k]
                                          ? "Yes"
                                          : "No"
                                        : sectionCfg.fields[k] === "date"
                                          ? formatDate(r[k])
                                          : String(r[k])}
                                    </p>
                                    {k === "next_visit_date" &&
                                      statusOf(r[k]) && (
                                        <span
                                          className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${statusOf(r[k]).style}`}
                                        >
                                          {statusOf(r[k]).text}
                                        </span>
                                      )}
                                  </div>
                                ))}
                            </div>
                          </div>
                        ))}
                        <Pagination
                          page={recordsPage}
                          total={list.length}
                          onPageChange={setRecordsPage}
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 space-y-4">
            <h2 className="font-bold text-red-700">Delete monitoring record</h2>
            <p className="text-sm">
              Permanently delete this monitoring record. This action cannot be
              undone.
            </p>
            <label className="block text-sm">
              Reason (10–500 characters)
              <textarea
                className={baseInput}
                maxLength={500}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                disabled={busyId !== null}
              />
            </label>
            <label className="block text-sm">
              Type DELETE to confirm
              <input
                className={baseInput}
                value={deleteConfirmation}
                onChange={(e) => setDeleteConfirmation(e.target.value)}
                disabled={busyId !== null}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                disabled={busyId !== null}
                onClick={() => setDeleteTarget(null)}
                className="rounded border px-3 py-2"
              >
                Cancel
              </button>
              <button
                disabled={
                  !online ||
                  busyId !== null ||
                  deleteConfirmation !== "DELETE" ||
                  deleteReason.trim().length < 10
                }
                onClick={confirmDelete}
                className="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-40"
              >
                {busyId !== null ? "Deleting..." : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">
                Pending Synchronization ({pending.length})
              </h3>
              <button
                type="button"
                onClick={() => setPendingOpen(false)}
                aria-label="Close pending changes"
              >
                <X size={20} />
              </button>
            </div>
            <p className="mb-3 text-sm text-slate-500">
              Changes are stored on this device until successfully synchronized.
              Clinical values are hidden here.
            </p>
            {pending.length === 0 ? (
              <p className="rounded-lg border p-5 text-center text-sm text-slate-500">
                No queued changes.
              </p>
            ) : (
              <div className="space-y-2">
                {visiblePending.map((item) => (
                  <div key={item.id} className="rounded-lg border p-3 text-sm">
                    <div className="flex justify-between gap-3">
                      <strong>
                        {SECTIONS[item.section]?.label || item.table}
                      </strong>
                      <span className="text-amber-700">Awaiting sync</span>
                    </div>
                    <p className="capitalize text-slate-600">
                      {item.method} record
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.createdAt
                        ? new Date(item.createdAt).toLocaleString("en-PH")
                        : "Time unavailable"}
                    </p>
                  </div>
                ))}
                <Pagination
                  page={pendingPage}
                  total={pending.length}
                  onPageChange={setPendingPage}
                />
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void refreshPending()}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Refresh
              </button>
              <button
                type="button"
                disabled={!online || syncing || (isNurse && !authorized)}
                onClick={() => void syncNow()}
                className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Sync Now
              </button>
            </div>
          </div>
        </div>
      )}

      {formOpen && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">
                  {editing ? "Edit" : "Add"} {sectionCfg.label}
                </h3>
                <p className="text-xs text-slate-500">{nameOf(selected)}</p>
              </div>
              <button
                onClick={() => void closeForm()}
                aria-label="Close form"
                className="rounded-lg p-2 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>
            <p className="mb-3 text-xs text-teal-700">{draftMessage}</p>
            <RecordForm
              section={section}
              form={form}
              motherCandidates={motherCandidates}
              onChange={(event) => {
                const { name, value } = event.target;
                setForm((current) => {
                  const next = { ...current, [name]: value };
                  if (name === "vaccine_name") next.dose = "";
                  if (name === "mother_resident_id") {
                    const mother = motherCandidates.find(
                      (row) => String(row.id) === String(value),
                    );
                    if (mother)
                      next.mother_name = [
                        mother.first_name,
                        mother.middle_name,
                        mother.last_name,
                      ]
                        .filter(Boolean)
                        .join(" ");
                  }
                  return next;
                });
              }}
            />
            <div className="mt-5 flex justify-end gap-2 border-t pt-4">
              <button
                disabled={saving}
                onClick={save}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Save size={16} />
                {saving ? "Saving..." : "Save Record"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

/* =============================================================
   CHILD DEATH RECORDING
   Uses the existing resident + child_health_records identities
   and the central mortality_records table.
============================================================= */
function calculateChildAgeAtDeath(birthDate, deathDate) {
  if (!birthDate || !deathDate) return null;
  const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  const death = new Date(`${String(deathDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(birth.getTime()) || Number.isNaN(death.getTime()))
    return null;
  if (death < birth) return null;
  let years = death.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    death.getUTCMonth() < birth.getUTCMonth() ||
    (death.getUTCMonth() === birth.getUTCMonth() &&
      death.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) years--;
  const days = Math.floor((death.getTime() - birth.getTime()) / 86400000);
  return { years, days };
}

function childDeathClassifications(birthDate, deathDate) {
  const age = calculateChildAgeAtDeath(birthDate, deathDate);
  if (!age) return [];
  const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  const death = new Date(`${String(deathDate).slice(0, 10)}T00:00:00Z`);
  const firstBirthday = new Date(birth);
  firstBirthday.setUTCFullYear(firstBirthday.getUTCFullYear() + 1);
  const fifthBirthday = new Date(birth);
  fifthBirthday.setUTCFullYear(fifthBirthday.getUTCFullYear() + 5);
  const classes = [];
  if (age.days <= 27) classes.push("Neonatal death (0–27 days)");
  if (age.days <= 6) classes.push("Early neonatal death (0–6 days)");
  if (death < firstBirthday) classes.push("Infant death (under 1 year)");
  if (death < fifthBirthday) classes.push("Under-five death");
  return classes;
}

function ChildDeathSection({ child, user, online, isMidwife }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [form, setForm] = useState({
    date_of_death: today(),
    cause_of_death: "",
    place_of_death: "",
    source_of_information: "",
    remarks: "",
  });

  const refresh = useCallback(async () => {
    const childRecordId = child?.health_record?.id;
    if (!childRecordId || !online) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("mortality_records")
        .select("*")
        .eq("child_health_record_id", childRecordId)
        .eq("resident_id", child.id)
        .eq("death_category", "child")
        .order("date_of_death", { ascending: false });
      if (queryError) throw queryError;
      setItems(data || []);
    } catch (e) {
      setError(e.message || "Unable to load child mortality records.");
    } finally {
      setLoading(false);
    }
  }, [child?.health_record?.id, child?.id, online]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const agePreview = form.date_of_death
    ? calculateChildAgeAtDeath(child?.birth_date, form.date_of_death)
    : null;
  const classifications = form.date_of_death
    ? childDeathClassifications(child?.birth_date, form.date_of_death)
    : [];
  const blockingRecord = items.find(
    (row) =>
      ["pending", "verified"].includes(row.verification_status) &&
      String(row.id) !== String(editingRecord?.id),
  );

  const saveDeath = async () => {
    if (!isMidwife || !online || saving) return;
    setError("");
    setNotice("");
    if (!child?.id || !child?.health_record?.id) {
      setError(
        "This child must have an existing resident and child health record.",
      );
      return;
    }
    if (!child.birth_date) {
      setError(
        "The child's registered date of birth is missing. Update the resident record first.",
      );
      return;
    }
    if (
      !["male", "female", "m", "f"].includes(
        String(child.sex || "").toLowerCase(),
      )
    ) {
      setError(
        "The child's registered sex is missing or invalid. Update the resident record first.",
      );
      return;
    }
    if (!form.date_of_death || !form.cause_of_death.trim()) {
      setError("Date of death and cause of death are required.");
      return;
    }
    if (form.date_of_death > today()) {
      setError("Date of death cannot be in the future.");
      return;
    }
    if (form.date_of_death < dateOnly(child.birth_date)) {
      setError(
        "Date of death cannot be earlier than the child's date of birth.",
      );
      return;
    }
    if (editingRecord && editingRecord.verification_status !== "pending") {
      setError(
        "Only pending child death records can be edited. Verified records are locked.",
      );
      return;
    }
    if (!editingRecord && blockingRecord) {
      setError(
        "A pending or verified child death record already exists for this child. Review the existing record instead of creating a duplicate.",
      );
      return;
    }

    const age = calculateChildAgeAtDeath(child.birth_date, form.date_of_death);
    const normalizedSex = ["male", "m"].includes(
      String(child.sex).toLowerCase(),
    )
      ? "Male"
      : "Female";
    const payload = {
      resident_id: child.id,
      child_health_record_id: child.health_record.id,
      deceased_name: nameOf(child),
      sex: normalizedSex,
      date_of_birth: dateOnly(child.birth_date),
      date_of_death: form.date_of_death,
      age_at_death_years: age?.years ?? null,
      death_category: "child",
      maternal_death_classification: null,
      cause_of_death: form.cause_of_death.trim(),
      place_of_death: form.place_of_death.trim() || null,
      source_of_information: form.source_of_information.trim() || null,
      remarks: form.remarks.trim() || null,
      verification_status: "pending",
      recorded_by: user?.id || null,
      recorded_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setSaving(true);
    try {
      if (editingRecord) {
        const { data, error: updateError } = await supabase
          .from("mortality_records")
          .update({
            date_of_death: payload.date_of_death,
            age_at_death_years: payload.age_at_death_years,
            cause_of_death: payload.cause_of_death,
            place_of_death: payload.place_of_death,
            source_of_information: payload.source_of_information,
            remarks: payload.remarks,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingRecord.id)
          .eq("resident_id", child.id)
          .eq("child_health_record_id", child.health_record.id)
          .eq("death_category", "child")
          .eq("verification_status", "pending")
          .select("id")
          .maybeSingle();
        if (updateError) throw updateError;
        if (!data?.id)
          throw new Error(
            "The record was not updated. It may no longer be pending.",
          );
        setNotice("Pending child death record updated.");
      } else {
        const { error: insertError } = await supabase
          .from("mortality_records")
          .insert(payload);
        if (insertError) throw insertError;
        setNotice("Child death record saved and marked Pending verification.");
      }
      setFormOpen(false);
      setEditingRecord(null);
      setForm({
        date_of_death: today(),
        cause_of_death: "",
        place_of_death: "",
        source_of_information: "",
        remarks: "",
      });
      await refresh();
    } catch (e) {
      setError(e.message || "Unable to save child death record.");
    } finally {
      setSaving(false);
    }
  };

  const editPendingRecord = (record) => {
    if (!isMidwife || !online || record?.verification_status !== "pending")
      return;
    setEditingRecord(record);
    setForm({
      date_of_death: dateOnly(record.date_of_death),
      cause_of_death: record.cause_of_death || "",
      place_of_death: record.place_of_death || "",
      source_of_information: record.source_of_information || "",
      remarks: record.remarks || "",
    });
    setError("");
    setNotice("");
    setFormOpen(true);
  };

  const verifyDeath = async (record) => {
    if (!isMidwife || !online || verifyingId) return;
    if (
      !window.confirm(
        "Verify this child death record? Verified records may be included in official mortality reports.",
      )
    )
      return;
    setVerifyingId(record.id);
    setError("");
    setNotice("");
    try {
      const { data, error: updateError } = await supabase
        .from("mortality_records")
        .update({
          verification_status: "verified",
          verified_by: user?.id || null,
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", record.id)
        .eq("child_health_record_id", child.health_record.id)
        .eq("death_category", "child")
        .eq("verification_status", "pending")
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data?.id)
        throw new Error(
          "The record was not verified. It may have already been updated.",
        );
      setNotice("Child death record verified.");
      await refresh();
    } catch (e) {
      setError(e.message || "Unable to verify child death record.");
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <section className="mb-4 rounded-xl border border-rose-200 bg-rose-50/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-semibold text-rose-900">Child Death Record</h4>
          <p className="mt-1 text-xs text-slate-600">
            Linked to this child's existing resident and child health records.
            One death record is used for all applicable age classifications.
          </p>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600">
          Resident #{child?.id} · Child record #{child?.health_record?.id}
        </span>
      </div>

      {!online && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Connect to the internet to view, record, or verify child deaths. Death
          records are not saved to the offline monitoring queue.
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
      {notice && (
        <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">
          {loading ? "Loading death records..." : `${items.length} record(s)`}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={!online || loading}
            className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw size={14} className="mr-1 inline" /> Refresh
          </button>
          {isMidwife && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setNotice("");
                if (formOpen) {
                  setFormOpen(false);
                  setEditingRecord(null);
                } else {
                  setEditingRecord(null);
                  setForm({
                    date_of_death: today(),
                    cause_of_death: "",
                    place_of_death: "",
                    source_of_information: "",
                    remarks: "",
                  });
                  setFormOpen(true);
                }
              }}
              disabled={!online || Boolean(blockingRecord) || formOpen}
              className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Plus size={14} className="mr-1 inline" /> Record Child Death
            </button>
          )}
        </div>
      </div>

      {formOpen && (
        <div className="mt-4 rounded-lg border bg-white p-4">
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <InputField
              label="Date of Death"
              name="date_of_death"
              type="date"
              value={form.date_of_death}
              onChange={(e) =>
                setForm((v) => ({ ...v, date_of_death: e.target.value }))
              }
              required
            />
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">
                Age at Death
              </label>
              <div className="rounded-lg border bg-slate-50 px-3 py-2.5 text-sm">
                {agePreview
                  ? `${agePreview.years} year(s), ${agePreview.days} day(s)`
                  : "Enter a valid date"}
              </div>
            </div>
            <div className="sm:col-span-2">
              <p className="mb-1 text-xs font-semibold text-slate-600">
                Automatically applicable classifications
              </p>
              {classifications.length ? (
                <div className="flex flex-wrap gap-2">
                  {classifications.map((item) => (
                    <span
                      key={item}
                      className="rounded-full bg-rose-100 px-2.5 py-1 text-xs text-rose-800"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Classifications will appear when the date is valid.
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <TextAreaField
                label="Cause of Death"
                name="cause_of_death"
                value={form.cause_of_death}
                onChange={(e) =>
                  setForm((v) => ({ ...v, cause_of_death: e.target.value }))
                }
                placeholder="Enter the documented cause of death..."
              />
            </div>
            <InputField
              label="Place of Death"
              name="place_of_death"
              value={form.place_of_death}
              onChange={(e) =>
                setForm((v) => ({ ...v, place_of_death: e.target.value }))
              }
              placeholder="Hospital, health facility, home..."
            />
            <InputField
              label="Source of Information"
              name="source_of_information"
              value={form.source_of_information}
              onChange={(e) =>
                setForm((v) => ({
                  ...v,
                  source_of_information: e.target.value,
                }))
              }
              placeholder="Death certificate, family, facility..."
            />
            <div className="sm:col-span-2">
              <TextAreaField
                label="Remarks"
                name="remarks"
                value={form.remarks}
                onChange={(e) =>
                  setForm((v) => ({ ...v, remarks: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t pt-3">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingRecord(null);
              }}
              disabled={saving}
              className="rounded-lg border px-3 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void saveDeath()}
              disabled={saving || !online}
              className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Save size={15} className="mr-1 inline" />{" "}
              {saving
                ? "Saving..."
                : editingRecord
                  ? "Update Pending Record"
                  : "Save Pending Record"}
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 space-y-2">
        {items.map((record) => {
          const age = calculateChildAgeAtDeath(
            record.date_of_birth || child.birth_date,
            record.date_of_death,
          );
          const labels = childDeathClassifications(
            record.date_of_birth || child.birth_date,
            record.date_of_death,
          );
          return (
            <div key={record.id} className="rounded-lg border bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-800">
                    {formatDate(record.date_of_death)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {age
                      ? `${age.years} year(s), ${age.days} day(s)`
                      : "Age unavailable"}{" "}
                    · {record.cause_of_death}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${record.verification_status === "verified" ? "bg-emerald-100 text-emerald-800" : record.verification_status === "rejected" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}
                >
                  {record.verification_status || "pending"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {labels.map((item) => (
                  <span
                    key={item}
                    className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700"
                  >
                    {item}
                  </span>
                ))}
              </div>
              {(record.place_of_death ||
                record.source_of_information ||
                record.remarks) && (
                <p className="mt-2 text-xs text-slate-600">
                  {[
                    record.place_of_death,
                    record.source_of_information,
                    record.remarks,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {record.verification_status === "verified" && (
                <p className="mt-3 text-right text-xs text-slate-500">
                  Verified record — editing is locked.
                </p>
              )}
              {isMidwife && record.verification_status === "pending" && (
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => editPendingRecord(record)}
                    disabled={!online || saving || verifyingId !== null}
                    className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 disabled:opacity-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void verifyDeath(record)}
                    disabled={!online || verifyingId !== null}
                    className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {verifyingId === record.id
                      ? "Verifying..."
                      : "Verify Record"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {!loading && online && items.length === 0 && (
          <p className="rounded-lg border border-dashed bg-white p-4 text-center text-xs text-slate-500">
            No child death records are linked to this child.
          </p>
        )}
      </div>
    </section>
  );
}

/* BNS-identical monitoring form components */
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
