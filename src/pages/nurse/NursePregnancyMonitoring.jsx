import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Baby,
  CalendarDays,
  ClipboardList,
  Clock3,
  Edit,
  Eye,
  FileText,
  HeartPulse,
  MapPin,
  Plus,
  Save,
  Search,
  Stethoscope,
  Trash2,
  UserRound,
  BookOpen,
  X,
  Wifi,
  WifiOff,
  RefreshCw,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import {
  readNursePregnancyDraft,
  saveNursePregnancyDraft,
  deleteNursePregnancyDraft,
} from "../../lib/nursePregnancyDrafts";
import { supabase } from "../../lib/supabase";
import {
  readPregnancyCache,
  writePregnancyCache,
  getPendingPregnancyActions,
  queuePregnancyUpdate,
  syncPregnancyActions,
} from "../../lib/nursePregnancyOffline";

/* =========================================================
   HELPERS
========================================================= */

const monitorable = (p) => Boolean(p?.id) && p.is_archived === false;
const visiblePregnancies = (rows) => (rows || []).filter(monitorable);

async function verifyNurseAccess(user) {
  const { data: account, error } = await supabase
    .from("users")
    .select("id")
    .eq("id", user.id)
    .eq("role", "nurse")
    .eq("district_id", user.district_id)
    .eq("is_active", true)
    .eq("is_retired", false)
    .maybeSingle();
  if (error) throw error;
  if (!account)
    throw new Error("Nurse account is inactive, retired or unavailable.");
  const { data, error: accessError } = await supabase
    .from("pregnancy_monitoring_access")
    .select("id")
    .eq("nurse_id", user.id)
    .eq("district_id", user.district_id)
    .eq("is_active", true)
    .limit(1);
  if (accessError) throw accessError;
  if (!data?.length)
    throw new Error("Midwife authorization is no longer active.");
}

async function verifyPregnancy(user, id) {
  await verifyNurseAccess(user);
  const { data, error } = await supabase
    .from("pregnant_women")
    .select(
      "id,is_archived,residents!inner(households!inner(local_areas!inner(barangays!inner(district_id))))",
    )
    .eq("id", id)
    .eq("is_archived", false)
    .eq(
      "residents.households.local_areas.barangays.district_id",
      user.district_id,
    )
    .maybeSingle();
  if (error) throw error;
  if (!monitorable(data))
    throw new Error(
      "Pregnancy is archived or outside your authorized district.",
    );
}

const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const emptyAncForm = {
  visit_number: "",
  visit_date: today(),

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
  fetal_movement: false,

  fundal_height_cm: "",
  weight_kg: "",
  edema: false,
  concerns: "",

  multiple_pregnancy: false,
  presentation: "",
  fetal_heart_rate: "",
  transverse_or_breech: false,
  family_planning_counseled: false,

  preeclampsia_check: false,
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

  tetanus_toxoid: false,
  iron_folate_given: false,
  oral_care_done: false,

  self_care_advice: "",
  nutrition_advice: "",
  routine_followup_advice: "",
  labor_danger_signs_advice: "",
  breastfeeding_advice: "",
  newborn_screening_advice: "",

  birth_emergency_plan: "",
  overall_assessment: "",
  management_advice: "",

  next_visit_date: "",
};

const numberFields = [
  "visit_number",
  "respiratory_rate",
  "systolic_bp",
  "diastolic_bp",
  "pulse_rate",
  "temperature",
  "gestational_age_weeks",
  "fundal_height_cm",
  "weight_kg",
  "fetal_heart_rate",
  "hemoglobin",
];

const booleanLabels = {
  vaginal_bleeding: "Vaginal Bleeding",
  severe_headache: "Severe Headache",
  blurred_vision: "Blurred Vision",
  severe_abdominal_pain: "Severe Abdominal Pain",
  fetal_movement: "Fetal Movement Present",
  edema: "Edema",
  multiple_pregnancy: "Multiple Pregnancy",
  transverse_or_breech: "Transverse / Breech",
  family_planning_counseled: "Family Planning Counseled",
  preeclampsia_check: "Preeclampsia Check Positive",
  anemia_tiredness: "Anemia: Tiredness",
  anemia_shortness_of_breath: "Anemia: Shortness of Breath",
  anemia_pallor: "Anemia: Pallor",
  no_fetal_movement: "No Fetal Movement",
  ruptured_membranes: "Ruptured Membranes",
  fever_or_burning_urination: "Fever / Burning Urination",
  vaginal_discharge: "Vaginal Discharge",
  coughing_or_breathing_difficulty: "Coughing / Breathing Difficulty",
  taking_anti_tb_drugs: "Taking Anti-TB Drugs",
  smoking_alcohol_drug_use: "Smoking / Alcohol / Drug Use",
  history_of_violence: "History of Violence",
  signs_of_sti_hiv: "Signs of STI / HIV",
  hiv_counseling: "HIV Counseling",
  infant_feeding_counseling: "Infant Feeding Counseling",
  tetanus_toxoid: "Tetanus Toxoid Given",
  iron_folate_given: "Iron / Folate Given",
  oral_care_done: "Oral Care Done",
};

/*
 * These fields are displayed separately in the form but stored
 * together in the single overall_assessment database column.
 */
const textAreaFields = [
  ["emergency_signs", "Emergency Signs"],
  ["birth_plan", "Birth Plan"],
  ["concerns", "Concerns"],
  ["current_medical_condition", "Current Medical Condition"],
  ["physical_exam_findings", "Physical Examination Findings"],
  ["other_laboratory_findings", "Other Laboratory Findings"],
  ["other_problems", "Other Problems"],
  ["self_care_advice", "Self-Care Advice"],
  ["nutrition_advice", "Nutrition Advice"],
  ["routine_followup_advice", "Routine Follow-up Advice"],
  ["labor_danger_signs_advice", "Labor Danger Signs Advice"],
  ["breastfeeding_advice", "Breastfeeding Advice"],
  ["newborn_screening_advice", "Newborn Screening Advice"],
  ["birth_emergency_plan", "Birth Emergency Plan"],
  ["overall_assessment", "Overall Assessment"],
  ["management_advice", "Management / Management Advice"],
];

const assessmentFieldNames = new Set(textAreaFields.map(([field]) => field));

/*
 * Built-in assessment template library.
 * Templates are stored in this React file, not in Supabase.
 * Review and edit every template for the individual patient.
 */
const assessmentTemplates = [
  {
    id: "routine",
    name: "Routine ANC Assessment",
    values: {
      emergency_signs: "",
      birth_plan: "",
      concerns: "",
      current_medical_condition: "",
      physical_exam_findings: "",
      other_laboratory_findings: "",
      other_problems: "",
      self_care_advice: "",
      nutrition_advice: "",
      routine_followup_advice: "Attend the next scheduled antenatal checkup.",
      labor_danger_signs_advice:
        "Discuss warning signs that require urgent assessment with the healthcare provider.",
      breastfeeding_advice: "",
      newborn_screening_advice: "",
      birth_emergency_plan: "",
      overall_assessment: "",
      management_advice: "",
    },
  },
  {
    id: "followup",
    name: "Follow-up Visit",
    values: {
      emergency_signs: "",
      birth_plan: "",
      concerns: "",
      current_medical_condition: "",
      physical_exam_findings: "",
      other_laboratory_findings: "",
      other_problems: "",
      self_care_advice: "",
      nutrition_advice: "",
      routine_followup_advice:
        "Confirm the next follow-up schedule with the healthcare provider.",
      labor_danger_signs_advice: "",
      breastfeeding_advice: "",
      newborn_screening_advice: "",
      birth_emergency_plan: "",
      overall_assessment: "",
      management_advice: "",
    },
  },
  {
    id: "highrisk",
    name: "High-Risk Assessment Notes",
    values: {
      emergency_signs: "",
      birth_plan: "",
      concerns: "",
      current_medical_condition: "",
      physical_exam_findings: "",
      other_laboratory_findings: "",
      other_problems: "",
      self_care_advice: "",
      nutrition_advice: "",
      routine_followup_advice:
        "Document the provider-directed follow-up schedule.",
      labor_danger_signs_advice: "",
      breastfeeding_advice: "",
      newborn_screening_advice: "",
      birth_emergency_plan: "",
      overall_assessment: "",
      management_advice:
        "Document the clinical management and referral plan directed by the responsible healthcare provider.",
    },
  },
];

/*
 * Save a readable, labeled record into overall_assessment.
 * The labels allow the form to reconstruct the individual fields.
 */
const buildOverallAssessment = (form) => {
  return textAreaFields
    .map(([field, label]) => ({
      field,
      label,
      value: String(form[field] ?? "").trim(),
    }))
    .filter((item) => item.value)
    .map((item) => `[${item.label}]\n${item.value}`)
    .join("\n\n");
};

/*
 * Parse the formatted assessment when editing an existing ANC visit.
 * Older records that contain plain text are preserved as Overall Assessment.
 */
const parseOverallAssessment = (savedText) => {
  const result = {};

  textAreaFields.forEach(([field]) => {
    result[field] = "";
  });

  if (!savedText) return result;

  const text = String(savedText);
  let recognizedSections = 0;

  textAreaFields.forEach(([field, label]) => {
    const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const expression = new RegExp(
      `(?:^|\\n\\n)\\[${escapedLabel}\\]\\n([\\s\\S]*?)(?=\\n\\n\\[[^\\]]+\\]\\n|$)`,
    );

    const match = text.match(expression);

    if (match) {
      result[field] = match[1].trim();
      recognizedSections += 1;
    }
  });

  if (recognizedSections === 0) {
    result.overall_assessment = text;
  }

  return result;
};

const statusOptions = [
  ["active", "Active"],
  ["for_review", "For Review"],
  ["high_risk", "High Risk"],
  ["referred", "Referred"],
  ["delivered", "Delivered"],
  ["miscarriage", "Miscarriage"],
  ["stillbirth", "Stillbirth"],
  ["inactive", "Inactive"],
];

const statusStyles = {
  active: "bg-green-100 text-green-700",
  for_review: "bg-yellow-100 text-yellow-700",
  high_risk: "bg-red-100 text-red-700",
  referred: "bg-purple-100 text-purple-700",
  delivered: "bg-blue-100 text-blue-700",
  miscarriage: "bg-orange-100 text-orange-700",
  stillbirth: "bg-gray-200 text-gray-700",
  inactive: "bg-gray-100 text-gray-500",
};

const statusLabel = (status) =>
  statusOptions.find(([value]) => value === status)?.[1] || status || "Active";

const formatDate = (value) => {
  if (!value) return "—";

  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

/*
 * Calculate gestational age from the first day of the LMP through
 * the ANC visit date. Date-only UTC arithmetic avoids timezone shifts.
 * The database field stores completed weeks; days are shown as a hint.
 */
const calculateGestationalAge = (lmp, visitDate) => {
  if (!lmp || !visitDate) return null;

  const parseDateOnly = (value) => {
    const parts = String(value).slice(0, 10).split("-").map(Number);
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
      return null;
    }

    const [year, month, day] = parts;
    const timestamp = Date.UTC(year, month - 1, day);
    const check = new Date(timestamp);

    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }

    return timestamp;
  };

  const lmpTime = parseDateOnly(lmp);
  const visitTime = parseDateOnly(visitDate);

  if (lmpTime === null || visitTime === null || visitTime < lmpTime) {
    return null;
  }

  const totalDays = Math.floor((visitTime - lmpTime) / 86400000);

  return {
    weeks: Math.floor(totalDays / 7),
    days: totalDays % 7,
    totalDays,
  };
};

const getCheckupStatus = (nextVisitDate, pregnancyStatus = "active") => {
  const inactiveStatuses = [
    "delivered",
    "miscarriage",
    "stillbirth",
    "inactive",
  ];

  if (inactiveStatuses.includes(pregnancyStatus)) {
    return {
      key: "inactive",
      label: "Not Applicable",
      className: "bg-gray-100 text-gray-500",
    };
  }

  if (!nextVisitDate) {
    return {
      key: "none",
      label: "No Schedule",
      className: "bg-gray-100 text-gray-600",
    };
  }

  const todayDate = new Date(`${today()}T00:00:00`);
  const visitDate = new Date(`${nextVisitDate}T00:00:00`);
  const diffDays = Math.ceil(
    (visitDate.getTime() - todayDate.getTime()) / 86400000,
  );

  if (diffDays < 0) {
    return {
      key: "missed",
      label: "Missed Check-up",
      className: "bg-red-100 text-red-700",
      daysOverdue: Math.abs(diffDays),
    };
  }

  if (diffDays === 0) {
    return {
      key: "today",
      label: "Due Today",
      className: "bg-orange-100 text-orange-700",
    };
  }

  if (diffDays <= 7) {
    return {
      key: "upcoming",
      label: "Upcoming",
      className: "bg-yellow-100 text-yellow-700",
      daysUntil: diffDays,
    };
  }

  return {
    key: "scheduled",
    label: "Scheduled",
    className: "bg-blue-100 text-blue-700",
    daysUntil: diffDays,
  };
};

const fullName = (person) => {
  if (!person) return "Unknown";

  return [person.first_name, person.middle_name, person.last_name]
    .filter(Boolean)
    .join(" ");
};

/* Audit events contain identifiers and workflow metadata only, not patient notes. */
const NURSE_AUDIT_PREFIX = "mchms_nurse_pregnancy_audit_v1_";
const auditFlushInProgress = new Set();

const nurseAuditKey = (user) =>
  `${NURSE_AUDIT_PREFIX}${user?.id ?? "unknown"}_${user?.district_id ?? "unknown"}`;

const queueNurseAudit = (
  user,
  action,
  status = "success",
  entityId = null,
  details = {},
) => {
  if (!user?.id) return;
  const key = nurseAuditKey(user);
  const pending = JSON.parse(localStorage.getItem(key) || "[]");
  pending.push({
    actor_id: user.id,
    action,
    entity_type: "pregnancy_monitoring",
    entity_id: entityId == null ? null : String(entityId),
    details: {
      audit_status: status,
      module: "nurse_pregnancy_monitoring",
      district_id: user.district_id ?? null,
      recorded_at: new Date().toISOString(),
      ...details,
    },
  });
  localStorage.setItem(key, JSON.stringify(pending));
};

const flushNurseAudit = async (user) => {
  if (!user?.id || !navigator.onLine) return;
  const key = nurseAuditKey(user);
  if (auditFlushInProgress.has(key)) return;
  auditFlushInProgress.add(key);
  try {
    const pending = JSON.parse(localStorage.getItem(key) || "[]");
    if (!pending.length) return;
    const { error } = await supabase.from("it_audit_logs").insert(pending);
    if (error) throw error;
    // Retain events appended while the request was in flight.
    const current = JSON.parse(localStorage.getItem(key) || "[]");
    localStorage.setItem(key, JSON.stringify(current.slice(pending.length)));
  } catch (error) {
    console.warn("Nurse pregnancy audit sync failed:", error);
  } finally {
    auditFlushInProgress.delete(key);
  }
};

/* =========================================================
   MAIN COMPONENT
========================================================= */

export default function NursePregnancyMonitoring() {
  const [user, setUser] = useState(null);
  const [hasNurseAuthorization, setHasNurseAuthorization] = useState(false);
  const [authorizationChecked, setAuthorizationChecked] = useState(false);
  const [nurseAccessError, setNurseAccessError] = useState("");
  const [pregnancies, setPregnancies] = useState([]);
  // Read-only SMS reminder history; nurses cannot send reminders from this page.
  const [smsLogs, setSmsLogs] = useState([]);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState("");
  const [smsVerified, setSmsVerified] = useState(false);

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [phase, setPhase] = useState("all");
  const [selectedPregnancy, setSelectedPregnancy] = useState(null);

  const [homeVisits, setHomeVisits] = useState([]);
  const [ancVisits, setAncVisits] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [ancModal, setAncModal] = useState(false);
  const [editingAnc, setEditingAnc] = useState(null);
  const [ancForm, setAncForm] = useState(emptyAncForm);

  const [referralModal, setReferralModal] = useState(false);
  const [selectedReferral, setSelectedReferral] = useState(null);
  const [referralStatus, setReferralStatus] = useState("pending");
  const [referralNotes, setReferralNotes] = useState("");

  const [outcomeModal, setOutcomeModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingActions, setPendingActions] = useState([]);
  const [pendingModal, setPendingModal] = useState(false);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState("");
  const [authorizedThisSession, setAuthorizedThisSession] = useState(false);

  const [draftStatus, setDraftStatus] = useState("");
  const [draftSession, setDraftSession] = useState(null);
  const draftTimer = useRef(null);
  const draftRevision = useRef(0);

  const [outcomeForm, setOutcomeForm] = useState({
    status: "active",
    pregnancy_outcome: "",
    birth_status: "",
    date_of_delivery: "",
    place_of_delivery: "",
    facility_name: "",
    attended_by: "",
  });

  const recordAudit = (
    action,
    status = "success",
    entityId = null,
    details = {},
  ) => {
    try {
      queueNurseAudit(user, action, status, entityId, details);
      if (navigator.onLine) void flushNurseAudit(user);
    } catch (error) {
      console.warn("Unable to queue audit event:", error);
    }
  };

  useEffect(() => {
    if (user?.id && navigator.onLine) void flushNurseAudit(user);
  }, [user]);

  // A draft is written only after its form has been initialized/restored.
  // The key includes the Nurse, district, patient, form and visit/referral ID.
  const beginDraft = async (kind, pregnancyId, recordId, defaults, apply) => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const revision = ++draftRevision.current;
    setDraftSession(null);
    setDraftStatus("Checking for an unfinished draft...");
    try {
      const saved = await readNursePregnancyDraft(
        user,
        kind,
        pregnancyId,
        recordId,
      );
      if (revision !== draftRevision.current) return false;
      apply(saved ? { ...defaults, ...saved.values } : defaults);
      setDraftSession({ kind, pregnancyId, recordId, revision });
      setDraftStatus(
        saved
          ? "Unfinished draft restored from this device."
          : "Autosave enabled for this form.",
      );
      return true;
    } catch (error) {
      if (revision !== draftRevision.current) return false;
      console.error("Draft restore failed:", error);
      apply(defaults);
      setDraftStatus("Draft storage unavailable. Do not leave without saving.");
      return true;
    }
  };

  const closeDraftForm = async (kind, values, close) => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    if (draftSession?.kind === kind) {
      try {
        await saveNursePregnancyDraft(
          user,
          kind,
          draftSession.pregnancyId,
          draftSession.recordId,
          values,
        );
      } catch (error) {
        alert(`Unable to preserve your draft: ${error.message}`);
        return;
      }
    }
    ++draftRevision.current;
    setDraftSession(null);
    setDraftStatus("");
    close();
  };

  const completeDraft = async (kind) => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    if (draftSession?.kind === kind) {
      try {
        await deleteNursePregnancyDraft(
          user,
          kind,
          draftSession.pregnancyId,
          draftSession.recordId,
        );
      } catch (error) {
        console.error("Could not clear completed draft:", error);
      }
    }
    ++draftRevision.current;
    setDraftSession(null);
    setDraftStatus("");
  };

  useEffect(() => {
    if (!draftSession || !hasNurseAuthorization) return;
    const { kind, pregnancyId, recordId, revision } = draftSession;
    const values =
      kind === "anc"
        ? ancForm
        : kind === "referral"
          ? { status: referralStatus, notes: referralNotes }
          : outcomeForm;
    setDraftStatus("Saving draft...");
    draftTimer.current = setTimeout(async () => {
      if (revision !== draftRevision.current) return;
      try {
        await saveNursePregnancyDraft(
          user,
          kind,
          pregnancyId,
          recordId,
          values,
        );
        if (revision === draftRevision.current)
          setDraftStatus("Draft saved on this device.");
      } catch (error) {
        console.error("Autosave failed:", error);
        if (revision === draftRevision.current)
          setDraftStatus("Draft autosave failed. Check device storage.");
      }
    }, 500);
    return () => clearTimeout(draftTimer.current);
  }, [
    draftSession,
    ancForm,
    referralStatus,
    referralNotes,
    outcomeForm,
    hasNurseAuthorization,
    user,
  ]);

  useEffect(() => {
    const savedUser = localStorage.getItem("user");

    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser));
      } catch (error) {
        console.error("Invalid user session:", error);
      }
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;

    if (String(user.role || "").toLowerCase() !== "nurse") {
      setLoading(false);
      setAuthorizationChecked(true);
      setPregnancies([]);
      return;
    }

    checkNurseAuthorization();
  }, [user]);

  // A Nurse must have an active authorization granted by a Midwife
  // for the same district before any pregnancy records are loaded.
  const checkNurseAuthorization = async () => {
    setLoading(true);
    setAuthorizationChecked(false);
    setHasNurseAuthorization(false);
    setAuthorizedThisSession(false);
    setNurseAccessError("");
    setPregnancies([]);
    setAncModal(false);
    setReferralModal(false);
    setOutcomeModal(false);
    setSelectedPregnancy(null);

    try {
      if (!user?.id || !user?.district_id) {
        setAuthorizationChecked(true);
        setNurseAccessError(
          "Your account has no assigned district. Please contact your administrator.",
        );
        return;
      }

      await verifyNurseAccess(user);
      const { data, error } = await supabase
        .from("pregnancy_monitoring_access")
        .select("id")
        .eq("nurse_id", user.id)
        .eq("district_id", user.district_id)
        .eq("is_active", true)
        .limit(1);

      if (error) throw error;

      const authorized = Boolean(data?.length);
      setHasNurseAuthorization(authorized);
      setAuthorizedThisSession(authorized);
      setAuthorizationChecked(true);
      recordAudit(
        authorized
          ? "nurse_pregnancy_access_verified"
          : "nurse_pregnancy_access_denied",
        authorized ? "success" : "failed",
        null,
        { authorization_active: authorized },
      );

      if (authorized) {
        await loadPregnancies(true);
      }
    } catch (error) {
      console.error(
        "Unable to verify nurse pregnancy-monitoring access:",
        error,
      );
      setNurseAccessError(
        error.message || "Unable to verify your authorization.",
      );
      recordAudit("nurse_pregnancy_access_check_failed", "failed", null, {
        error_code: error.code || null,
      });
      setHasNurseAuthorization(false);
      setAuthorizedThisSession(false);
      setAuthorizationChecked(true);
      setPregnancies([]);
    } finally {
      setLoading(false);
    }
  };

  const loadPregnancies = async (authorizationAlreadyChecked = false) => {
    try {
      setLoading(true);

      // This page is exclusively for Nurse accounts.
      if (!user?.id || String(user.role || "").toLowerCase() !== "nurse") {
        setPregnancies([]);
        console.error("Access denied: a valid Nurse session is required.");
        return;
      }

      // Never load pregnancy records for a Nurse without Midwife authorization.
      if (!authorizationAlreadyChecked && !hasNurseAuthorization) {
        setPregnancies([]);
        return;
      }

      // Nurse access is always limited to the Nurse's assigned district.
      const districtId = user.district_id;

      if (!districtId) {
        setPregnancies([]);
        console.warn(
          "This Nurse has no assigned district. Assign a district to display pregnancy records.",
        );
        return;
      }

      if (!navigator.onLine) {
        const cached = await readPregnancyCache(user, "directory");
        setPregnancies(visiblePregnancies(cached?.data));
        setOfflineNotice(
          cached
            ? "Showing last verified non-archived records. Archive status may change while offline."
            : "No cached pregnancy records. Open this page online first.",
        );
        return;
      }

      await verifyNurseAccess(user);
      const { data: pregnancyData, error: pregnancyError } = await supabase
        .from("pregnant_women")
        .select("*")
        .eq("is_archived", false)
        .order("created_at", { ascending: false });

      if (pregnancyError) throw pregnancyError;

      if (!pregnancyData?.length) {
        setPregnancies([]);
        await writePregnancyCache(user, "directory", []);
        return;
      }

      const residentIds = [
        ...new Set(
          pregnancyData.map((item) => item.resident_id).filter(Boolean),
        ),
      ];

      if (!residentIds.length) {
        setPregnancies([]);
        await writePregnancyCache(user, "directory", []);
        return;
      }

      const { data: residentData, error: residentError } = await supabase
        .from("residents")
        .select(
          `
        id,
        first_name,
        middle_name,
        last_name,
        sex,
        birth_date,
        contact_number,
        household_id,
        households (
          id,
          household_code,
          household_head,
          address,
          local_area_id,
          local_areas (
            id,
            name,
            type,
            barangay_id,
            barangays (
              id,
              name,
              district_id,
              districts (
                id,
                name
              )
            )
          )
        )
      `,
        )
        .in("id", residentIds);

      if (residentError) throw residentError;

      const residentMap = {};

      (residentData || []).forEach((resident) => {
        residentMap[String(resident.id)] = resident;
      });

      let combined = pregnancyData.map((pregnancy) => ({
        ...pregnancy,
        resident: residentMap[String(pregnancy.resident_id)] || null,
      }));

      // Apply the Nurse's district scope. Barangay assignment is not used
      // because the Nurse provides coverage across the entire district.
      combined = combined.filter((pregnancy) => {
        const residentDistrictId =
          pregnancy.resident?.households?.local_areas?.barangays?.district_id;

        return (
          residentDistrictId != null &&
          String(residentDistrictId) === String(districtId)
        );
      });

      // Only fetch ANC data for pregnancies visible to this Nurse.
      const pregnancyIds = combined.map((item) => item.id).filter(Boolean);
      const latestAncMap = {};

      if (pregnancyIds.length > 0) {
        const { data: ancData, error: ancError } = await supabase
          .from("pregnant_woman_visits")
          .select(
            "id, pregnant_woman_id, visit_number, visit_date, next_visit_date",
          )
          .in("pregnant_woman_id", pregnancyIds)
          .order("visit_date", { ascending: false, nullsFirst: false })
          .order("visit_number", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false });

        if (ancError) throw ancError;

        (ancData || []).forEach((visit) => {
          const pregnancyId = String(visit.pregnant_woman_id);

          if (!latestAncMap[pregnancyId]) {
            latestAncMap[pregnancyId] = visit;
          }
        });
      }

      combined = combined.map((pregnancy) => ({
        ...pregnancy,
        latest_anc_visit: latestAncMap[String(pregnancy.id)] || null,
        next_visit_date: (() => {
          const v = latestAncMap[String(pregnancy.id)];
          return !pregnancy.date_of_delivery &&
            v?.visit_date &&
            v.next_visit_date > v.visit_date
            ? v.next_visit_date
            : null;
        })(),
      }));

      combined = visiblePregnancies(combined);
      setPregnancies(combined);
      await writePregnancyCache(user, "directory", combined);
      setOfflineNotice("");
    } catch (error) {
      console.error("Error loading pregnancies:", error);
      setPregnancies([]);
      setOfflineNotice(
        "Unable to verify current records. Refresh online before monitoring.",
      );
    } finally {
      setLoading(false);
    }
  };

  const smsLogFor = (pregnancyId, scheduledDate, visitId) => {
    if (!visitId || !scheduledDate) return null;
    const matches = smsLogs.filter(
      (log) =>
        log.anc_visit_id != null &&
        String(log.anc_visit_id) === String(visitId) &&
        String(log.pregnant_woman_id) === String(pregnancyId) &&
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

  const loadSmsHistory = async (records) => {
    setSmsVerified(false);
    setSmsLogs([]);
    if (!navigator.onLine) {
      setSmsError("SMS history cannot be verified offline.");
      return;
    }
    setSmsLoading(true);
    setSmsError("");
    try {
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("SMS session missing. Please sign in again.");
      const ids = [
        ...new Set(
          records
            .map((p) => Number(p.id))
            .filter((id) => Number.isSafeInteger(id) && id > 0),
        ),
      ];
      const logs = [];
      for (let i = 0; i < ids.length; i += 500) {
        const { data, error } = await supabase.functions.invoke(
          "mchms-sms-history",
          {
            headers: { "x-mchms-session": token },
            body: { pregnancy_ids: ids.slice(i, i + 500) },
          },
        );
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (!Array.isArray(data?.logs)) {
          throw new Error("SMS history response was incomplete.");
        }
        logs.push(...data.logs);
      }
      setSmsLogs(logs);
      setSmsVerified(true);
    } catch (error) {
      console.error("Nurse SMS history:", error);
      setSmsError(error?.message || "Unable to verify SMS history.");
    } finally {
      setSmsLoading(false);
    }
  };

  useEffect(() => {
    if (authorizationChecked && hasNurseAuthorization && user?.id) {
      void loadSmsHistory(pregnancies);
    } else {
      setSmsLogs([]);
      setSmsVerified(false);
    }
  }, [authorizationChecked, hasNurseAuthorization, user?.id, pregnancies]);

  const filteredPregnancies = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const scoped = pregnancies.filter(
      (p) =>
        phase === "all" ||
        (phase === "postpartum"
          ? postpartumEligible(p)
          : !pregnancyClosed(p) &&
            !p.date_of_delivery &&
            p.status !== "inactive"),
    );
    if (!keyword) return scoped;

    return scoped.filter((item) => {
      const resident = item.resident;
      const household = resident?.households;
      const localArea = household?.local_areas;
      const barangay = localArea?.barangays;

      return [
        fullName(resident),
        household?.household_code,
        localArea?.name,
        barangay?.name,
        item.family_record_no,
        item.pregnancy_outcome,
        statusLabel(item.status),
      ].some((value) =>
        String(value || "")
          .toLowerCase()
          .includes(keyword),
      );
    });
  }, [pregnancies, search, phase]);

  const statistics = useMemo(() => {
    const active = pregnancies.filter((item) =>
      ["active", "for_review", "high_risk", "referred"].includes(
        item.status || "active",
      ),
    );

    const forReview = pregnancies.filter(
      (item) => item.status === "for_review",
    );

    const highRisk = pregnancies.filter((item) => item.status === "high_risk");

    const dueSoon = pregnancies.filter((item) => {
      if (!item.edc) return false;

      const edc = new Date(`${item.edc}T00:00:00`);
      const now = new Date();
      const startToday = new Date(`${today()}T00:00:00`);
      const future = new Date(startToday);
      future.setDate(future.getDate() + 30);

      return (
        edc >= startToday &&
        edc <= future &&
        ["active", "for_review", "high_risk", "referred"].includes(
          item.status || "active",
        )
      );
    });

    const missedCheckups = pregnancies.filter(
      (item) =>
        getCheckupStatus(item.next_visit_date, item.status).key === "missed",
    );

    const dueToday = pregnancies.filter(
      (item) =>
        getCheckupStatus(item.next_visit_date, item.status).key === "today",
    );

    return {
      active: active.length,
      forReview: forReview.length,
      highRisk: highRisk.length,
      dueSoon: dueSoon.length,
      missedCheckups: missedCheckups.length,
      dueToday: dueToday.length,
    };
  }, [pregnancies]);

  /* =========================================================
     LOAD PREGNANCY DETAILS
  ========================================================= */

  const openPregnancy = async (pregnancy) => {
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }

    try {
      if (!monitorable(pregnancy))
        throw new Error("Archived pregnancy cannot be monitored.");
      if (navigator.onLine) await verifyPregnancy(user, pregnancy.id);
      ++draftRevision.current;
      setDraftSession(null);
      setDraftStatus("");
      setSelectedPregnancy(pregnancy);
      setLoadingDetails(true);
      recordAudit("nurse_pregnancy_record_viewed", "success", pregnancy.id);

      if (!navigator.onLine) {
        const cached = await readPregnancyCache(user, "details", pregnancy.id);
        setHomeVisits(cached?.data?.homeVisits || []);
        setAncVisits(cached?.data?.ancVisits || []);
        setReferrals(cached?.data?.referrals || []);
        setOutcomeForm({
          status: pregnancy.status || "active",
          pregnancy_outcome: pregnancy.pregnancy_outcome || "",
          birth_status: pregnancy.birth_status || "",
          date_of_delivery: pregnancy.date_of_delivery || "",
          place_of_delivery: pregnancy.place_of_delivery || "",
          facility_name: pregnancy.facility_name || "",
          attended_by: pregnancy.attended_by || "",
        });
        if (!cached)
          setOfflineNotice(
            "No cached details for this pregnancy. Open it online first.",
          );
        return;
      }

      const [homeResult, ancResult, referralResult] = await Promise.all([
        supabase
          .from("pregnant_woman_home_visits")
          .select("*")
          .eq("pregnant_woman_id", pregnancy.id)
          .order("visit_number", { ascending: true }),

        supabase
          .from("pregnant_woman_visits")
          .select("*")
          .eq("pregnant_woman_id", pregnancy.id)
          .order("visit_number", { ascending: true }),

        supabase
          .from("pregnancy_referrals")
          .select("*")
          .eq("pregnant_woman_id", pregnancy.id)
          .order("created_at", { ascending: false }),
      ]);

      if (homeResult.error) throw homeResult.error;
      if (ancResult.error) throw ancResult.error;

      if (referralResult.error && referralResult.error.code !== "42P01") {
        throw referralResult.error;
      }

      setHomeVisits(homeResult.data || []);
      setAncVisits(ancResult.data || []);
      const latest =
        [...(ancResult.data || [])].sort(
          (a, b) =>
            String(b.visit_date || "").localeCompare(
              String(a.visit_date || ""),
            ) ||
            Number(b.visit_number || 0) - Number(a.visit_number || 0) ||
            Number(b.id) - Number(a.id),
        )[0] || null;
      setSelectedPregnancy((current) =>
        current?.id === pregnancy.id
          ? {
              ...current,
              latest_anc_visit: latest,
              next_visit_date:
                !pregnancy.date_of_delivery &&
                latest?.visit_date &&
                latest.next_visit_date > latest.visit_date
                  ? latest.next_visit_date
                  : null,
            }
          : current,
      );
      setReferrals(referralResult.data || []);
      await writePregnancyCache(
        user,
        "details",
        {
          homeVisits: homeResult.data || [],
          ancVisits: ancResult.data || [],
          referrals: referralResult.data || [],
        },
        pregnancy.id,
      );

      setOutcomeForm({
        status: pregnancy.status || "active",
        pregnancy_outcome: pregnancy.pregnancy_outcome || "",
        birth_status: pregnancy.birth_status || "",
        date_of_delivery: pregnancy.date_of_delivery || "",
        place_of_delivery: pregnancy.place_of_delivery || "",
        facility_name: pregnancy.facility_name || "",
        attended_by: pregnancy.attended_by || "",
      });
    } catch (error) {
      console.error(error);
      alert(error.message || "Failed to load pregnancy details.");
    } finally {
      setLoadingDetails(false);
    }
  };

  /* =========================================================
     ANC FORM
  ========================================================= */

  const getNextVisitNumber = () => {
    const usedNumbers = ancVisits
      .map((visit) => Number(visit.visit_number))
      .filter(Boolean);

    for (let i = 1; i <= 8; i++) {
      if (!usedNumbers.includes(i)) return i;
    }

    return ancVisits.length + 1;
  };

  const openEditAnc = async (visit) => {
    if (!monitorable(selectedPregnancy)) return;
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }

    if (navigator.onLine) {
      try {
        await verifyPregnancy(user, selectedPregnancy.id);
        const { data, error } = await supabase
          .from("pregnant_woman_visits")
          .select("*")
          .eq("id", visit.id)
          .eq("pregnant_woman_id", selectedPregnancy.id)
          .maybeSingle();
        if (error) throw error;
        if (!data) {
          await openPregnancy(selectedPregnancy);
          await loadPregnancies();
          alert(
            "This ANC visit is no longer available. It may have been deleted by the Midwife.",
          );
          return;
        }
        visit = data;
      } catch (error) {
        alert(error.message || "Unable to verify ANC visit.");
        return;
      }
    }
    setEditingAnc(visit);

    const form = { ...emptyAncForm };

    Object.keys(form).forEach((key) => {
      if (
        !assessmentFieldNames.has(key) &&
        visit[key] !== undefined &&
        visit[key] !== null
      ) {
        form[key] = visit[key];
      }
    });

    /*
     * Reconstruct the individual text areas from the one stored column.
     * Also preserve older rows that used separate assessment columns.
     */
    const parsedAssessment = parseOverallAssessment(visit.overall_assessment);

    Object.assign(form, parsedAssessment);

    textAreaFields.forEach(([field]) => {
      if (!form[field] && visit[field]) {
        form[field] = visit[field];
      }
    });

    // Recalculate from the pregnancy's LMP and this visit's date,
    // rather than relying on a manually entered or stale saved value.
    const gestationalAge = calculateGestationalAge(
      selectedPregnancy?.lmp,
      form.visit_date,
    );
    form.gestational_age_weeks =
      gestationalAge && gestationalAge.totalDays >= 0
        ? String(gestationalAge.weeks)
        : "";

    if (
      await beginDraft("anc", selectedPregnancy.id, visit.id, form, setAncForm)
    )
      setAncModal(true);
  };

  const handleAncChange = (field, value) => {
    setAncForm((prev) => {
      const next = { ...prev, [field]: value };

      if (field === "visit_date") {
        const gestationalAge = calculateGestationalAge(
          selectedPregnancy?.lmp,
          value,
        );
        next.gestational_age_weeks =
          gestationalAge && gestationalAge.totalDays >= 0
            ? String(gestationalAge.weeks)
            : "";
      }

      return next;
    });
  };

  /* =========================================================
     SAVE ANC — ALL ASSESSMENT NOTES GO INTO ONE COLUMN
  ========================================================= */

  const saveAnc = async (event) => {
    event.preventDefault();
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }
    if (!monitorable(selectedPregnancy) || !editingAnc) return;
    if (
      ancForm.next_visit_date &&
      ancForm.next_visit_date <= editingAnc.visit_date
    ) {
      alert("Next visit must be after the ANC visit date.");
      return;
    }

    try {
      if (navigator.onLine) await verifyPregnancy(user, selectedPregnancy.id);
      setSaving(true);

      const payload = {
        pregnant_woman_id: selectedPregnancy.id,
      };

      Object.keys(ancForm).forEach((field) => {
        /*
         * Do not send assessment fields as separate Supabase columns.
         * They are combined into overall_assessment below.
         */
        if (
          assessmentFieldNames.has(field) ||
          ancVitalFields.some(([key]) => key === field) ||
          ["visit_number", "visit_date", "gestational_age_weeks"].includes(
            field,
          )
        )
          return;

        let value = ancForm[field];

        if (numberFields.includes(field)) {
          value =
            value === "" || value === null || value === undefined
              ? null
              : Number(value);
        }

        if (typeof value === "string" && value.trim() === "") {
          value = null;
        }

        payload[field] = value;
      });

      const assessmentText = buildOverallAssessment(ancForm);
      payload.overall_assessment = assessmentText || null;

      if (!editingAnc) {
        payload.created_by = user?.id;
        payload.assessed_by = user?.id;
      } else {
        payload.assessed_by = user?.id;
        payload.updated_at = new Date().toISOString();
      }

      if (!navigator.onLine) {
        if (!editingAnc)
          throw new Error(
            "Adding an ANC visit requires internet. Existing ANC visits can be edited offline.",
          );
        delete payload.pregnant_woman_id;
        await queuePregnancyUpdate(
          user,
          "pregnant_woman_visits",
          editingAnc.id,
          payload,
        );
        setAncVisits((old) =>
          old.map((v) => (v.id === editingAnc.id ? { ...v, ...payload } : v)),
        );
        recordAudit("nurse_anc_visit_update_queued", "success", editingAnc.id, {
          pregnancy_id: selectedPregnancy.id,
        });
        await completeDraft("anc");
        setAncModal(false);
        setEditingAnc(null);
        await refreshPendingOffline();
        setOfflineNotice("ANC edit queued. It is not yet saved to Supabase.");
        return;
      }

      const result = await supabase
        .from("pregnant_woman_visits")
        .update(payload)
        .eq("id", editingAnc.id)
        .eq("pregnant_woman_id", selectedPregnancy.id)
        .select("id")
        .maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) {
        setAncModal(false);
        setEditingAnc(null);
        await openPregnancy(selectedPregnancy);
        await loadPregnancies();
        throw new Error(
          "ANC visit is no longer available. Your draft has been retained for review.",
        );
      }
      recordAudit(
        editingAnc ? "nurse_anc_visit_updated" : "nurse_anc_visit_created",
        "success",
        editingAnc?.id ?? selectedPregnancy.id,
        { pregnancy_id: selectedPregnancy.id },
      );

      await completeDraft("anc");
      setAncModal(false);
      setEditingAnc(null);

      await openPregnancy(selectedPregnancy);
      await loadPregnancies();

      alert(
        editingAnc
          ? "ANC visit updated successfully."
          : "ANC visit added successfully.",
      );
    } catch (error) {
      console.error("Error saving ANC:", error);
      recordAudit(
        "nurse_anc_visit_save_failed",
        "failed",
        editingAnc?.id ?? selectedPregnancy?.id,
        {
          operation: editingAnc ? "update" : "create",
          error_code: error.code || null,
        },
      );
      alert(error.message || "Failed to save ANC visit.");
    } finally {
      setSaving(false);
    }
  };

  /* =========================================================
     REFERRAL REVIEW
  ========================================================= */

  const openReferral = async (referral) => {
    if (!hasNurseAuthorization || !monitorable(selectedPregnancy)) return;
    setSelectedReferral(referral);
    const initial = {
      status: referral.status || "pending",
      notes: referral.midwife_notes || "",
    };
    if (
      await beginDraft(
        "referral",
        selectedPregnancy.id,
        referral.id,
        initial,
        (values) => {
          setReferralStatus(values.status);
          setReferralNotes(values.notes);
        },
      )
    )
      setReferralModal(true);
  };

  const saveReferralReview = async (event) => {
    event.preventDefault();
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }
    if (!monitorable(selectedPregnancy) || !selectedReferral) return;

    try {
      if (navigator.onLine) await verifyPregnancy(user, selectedPregnancy.id);
      setSaving(true);

      if (!navigator.onLine) {
        await queuePregnancyUpdate(
          user,
          "pregnancy_referrals",
          selectedReferral.id,
          {
            status: referralStatus,
            midwife_notes: referralNotes || null,
            reviewed_by: user.id,
            reviewed_at: new Date().toISOString(),
          },
        );
        setReferrals((old) =>
          old.map((r) =>
            r.id === selectedReferral.id
              ? { ...r, status: referralStatus, midwife_notes: referralNotes }
              : r,
          ),
        );
        recordAudit(
          "nurse_pregnancy_referral_review_queued",
          "success",
          selectedReferral.id,
          {
            pregnancy_id: selectedPregnancy?.id,
            review_status: referralStatus,
          },
        );
        await completeDraft("referral");
        setReferralModal(false);
        await refreshPendingOffline();
        setOfflineNotice(
          "Referral review queued. It is not yet saved to Supabase.",
        );
        return;
      }

      const { error } = await supabase
        .from("pregnancy_referrals")
        .update({
          status: referralStatus,
          midwife_notes: referralNotes || null,
          reviewed_by: user?.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", selectedReferral.id);

      if (error) throw error;
      recordAudit(
        "nurse_pregnancy_referral_reviewed",
        "success",
        selectedReferral.id,
        { pregnancy_id: selectedPregnancy?.id, review_status: referralStatus },
      );

      await completeDraft("referral");
      setReferralModal(false);
      await openPregnancy(selectedPregnancy);

      alert("Referral updated successfully.");
    } catch (error) {
      console.error(error);
      recordAudit(
        "nurse_pregnancy_referral_review_failed",
        "failed",
        selectedReferral?.id,
        { error_code: error.code || null },
      );
      alert(error.message || "Failed to update referral.");
    } finally {
      setSaving(false);
    }
  };

  /* =========================================================
     SAVE PREGNANCY OUTCOME
  ========================================================= */

  const saveOutcome = async (event) => {
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }

    event.preventDefault();
    if (!monitorable(selectedPregnancy)) return;

    if (
      pregnancyClosed(outcomeForm) &&
      (!outcomeForm.date_of_delivery || outcomeForm.date_of_delivery > today())
    ) {
      alert("Enter a valid pregnancy completion date.");
      return;
    }
    try {
      if (navigator.onLine) await verifyPregnancy(user, selectedPregnancy.id);
      setSaving(true);

      if (!navigator.onLine) {
        const changes = {
          status: outcomeForm.status,
          pregnancy_outcome: outcomeForm.pregnancy_outcome || null,
          birth_status: outcomeForm.birth_status || null,
          date_of_delivery: outcomeForm.date_of_delivery || null,
          place_of_delivery: outcomeForm.place_of_delivery || null,
          facility_name: outcomeForm.facility_name || null,
          attended_by: outcomeForm.attended_by || null,
        };
        await queuePregnancyUpdate(
          user,
          "pregnant_women",
          selectedPregnancy.id,
          changes,
        );
        setSelectedPregnancy((prev) => ({ ...prev, ...changes }));
        setPregnancies((old) =>
          old.map((p) =>
            p.id === selectedPregnancy.id ? { ...p, ...changes } : p,
          ),
        );
        recordAudit(
          "nurse_pregnancy_outcome_update_queued",
          "success",
          selectedPregnancy.id,
          { new_status: outcomeForm.status },
        );
        await completeDraft("outcome");
        setOutcomeModal(false);
        await refreshPendingOffline();
        setOfflineNotice(
          "Pregnancy outcome queued. It is not yet saved to Supabase.",
        );
        return;
      }

      const { error } = await supabase
        .from("pregnant_women")
        .update({
          status: outcomeForm.status,
          pregnancy_outcome: outcomeForm.pregnancy_outcome || null,
          birth_status: outcomeForm.birth_status || null,
          date_of_delivery: outcomeForm.date_of_delivery || null,
          place_of_delivery: outcomeForm.place_of_delivery || null,
          facility_name: outcomeForm.facility_name || null,
          attended_by: outcomeForm.attended_by || null,
        })
        .eq("id", selectedPregnancy.id)
        .eq("is_archived", false)
        .select("id")
        .single();

      if (error) throw error;
      recordAudit(
        "nurse_pregnancy_outcome_updated",
        "success",
        selectedPregnancy.id,
        {
          previous_status: selectedPregnancy.status,
          new_status: outcomeForm.status,
        },
      );

      await completeDraft("outcome");
      setOutcomeModal(false);

      const updatedPregnancy = {
        ...selectedPregnancy,
        ...outcomeForm,
      };

      setSelectedPregnancy(updatedPregnancy);
      await loadPregnancies();

      alert("Pregnancy outcome updated successfully.");
    } catch (error) {
      console.error(error);
      recordAudit(
        "nurse_pregnancy_outcome_update_failed",
        "failed",
        selectedPregnancy?.id,
        { error_code: error.code || null },
      );
      alert(error.message || "Failed to update pregnancy outcome.");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (status) => {
    if (!hasNurseAuthorization) {
      alert(
        "You are not authorized by a Midwife to monitor pregnancy records.",
      );
      return;
    }
    if (!monitorable(selectedPregnancy)) return;

    try {
      if (navigator.onLine) await verifyPregnancy(user, selectedPregnancy.id);
      if (!navigator.onLine) {
        await queuePregnancyUpdate(
          user,
          "pregnant_women",
          selectedPregnancy.id,
          { status },
        );
        setSelectedPregnancy((prev) => ({ ...prev, status }));
        setPregnancies((old) =>
          old.map((p) =>
            p.id === selectedPregnancy.id ? { ...p, status } : p,
          ),
        );
        setOutcomeForm((prev) => ({ ...prev, status }));
        recordAudit(
          "nurse_pregnancy_status_update_queued",
          "success",
          selectedPregnancy.id,
          { previous_status: selectedPregnancy.status, new_status: status },
        );
        await refreshPendingOffline();
        setOfflineNotice(
          "Pregnancy status queued. It is not yet saved to Supabase.",
        );
        return;
      }
      const { error } = await supabase
        .from("pregnant_women")
        .update({ status })
        .eq("id", selectedPregnancy.id)
        .eq("is_archived", false)
        .select("id")
        .single();

      if (error) throw error;
      recordAudit(
        "nurse_pregnancy_status_updated",
        "success",
        selectedPregnancy.id,
        { previous_status: selectedPregnancy.status, new_status: status },
      );

      setSelectedPregnancy((prev) => ({ ...prev, status }));
      await loadPregnancies();

      setOutcomeForm((prev) => ({ ...prev, status }));
    } catch (error) {
      console.error(error);
      recordAudit(
        "nurse_pregnancy_status_update_failed",
        "failed",
        selectedPregnancy?.id,
        { error_code: error.code || null },
      );
      alert(error.message || "Failed to update status.");
    }
  };

  const refreshPendingOffline = async () => {
    if (!user?.id || !user?.district_id) return;
    const actions = await getPendingPregnancyActions(user);
    setPendingCount(actions.length);
    setPendingActions(actions);
  };

  const syncOfflineNow = async () => {
    if (!navigator.onLine || !user?.id || syncing) return;
    setSyncing(true);
    try {
      await verifyNurseAccess(user);
      const count = await syncPregnancyActions(user);
      recordAudit("nurse_pregnancy_offline_sync_completed", "success", null, {
        synced_changes: count,
      });
      await flushNurseAudit(user);
      await refreshPendingOffline();
      if (hasNurseAuthorization) {
        await loadPregnancies(true);
      }
      setOfflineNotice(`${count} change(s) synchronized.`);
    } catch (error) {
      recordAudit("nurse_pregnancy_offline_sync_failed", "failed", null, {
        error_code: error.code || null,
      });
      await refreshPendingOffline();
      setOfflineNotice(`Sync stopped: ${error.message}`);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!user?.id || !user?.district_id || !authorizedThisSession) return;
    refreshPendingOffline();
    const onOnline = () => {
      setOnline(true);
      void checkNurseAuthorization();
      void flushNurseAudit(user);
      setOfflineNotice(
        "Connection restored. Use Sync Now to submit pending changes.",
      );
    };
    const onOffline = () => {
      setOnline(false);
      setOfflineNotice(
        "Offline: displaying cached data and allowing supported edits.",
      );
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [user, authorizedThisSession]);

  useEffect(() => {
    if (!selectedPregnancy || loading) return;
    if (
      hasNurseAuthorization &&
      pregnancies.some(
        (p) => monitorable(p) && String(p.id) === String(selectedPregnancy.id),
      )
    )
      return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    if (draftSession) {
      const values =
        draftSession.kind === "anc"
          ? ancForm
          : draftSession.kind === "referral"
            ? { status: referralStatus, notes: referralNotes }
            : outcomeForm;
      void saveNursePregnancyDraft(
        user,
        draftSession.kind,
        draftSession.pregnancyId,
        draftSession.recordId,
        values,
      ).catch((error) => console.error("Draft preservation failed", error));
    }
    ++draftRevision.current;
    setDraftSession(null);
    setAncModal(false);
    setReferralModal(false);
    setOutcomeModal(false);
    setSelectedPregnancy(null);
    setHomeVisits([]);
    setAncVisits([]);
    setReferrals([]);
  }, [pregnancies, loading, hasNurseAuthorization, selectedPregnancy]);

  /* =========================================================
     RENDER
  ========================================================= */

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">
            Pregnancy Monitoring
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            District-wide pregnancy monitoring, including ANC visits, BHW home
            visits, referrals, pregnancy status, and outcomes. Monitoring is
            available only after your assigned Midwife grants access.
          </p>
        </div>

        {authorizationChecked && hasNurseAuthorization && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 text-sm">
            <span className={online ? "text-green-700" : "text-amber-700"}>
              {online ? (
                <Wifi size={16} className="mr-1 inline" />
              ) : (
                <WifiOff size={16} className="mr-1 inline" />
              )}
              {online ? "Online" : "Offline"}
            </span>
            <span className="text-amber-700">
              {pendingCount} pending change(s)
            </span>
            <button
              type="button"
              onClick={async () => {
                setPendingModal(true);
                setPendingLoading(true);
                try {
                  await refreshPendingOffline();
                } catch (e) {
                  setOfflineNotice(
                    `Unable to read pending changes: ${e.message}`,
                  );
                } finally {
                  setPendingLoading(false);
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 font-semibold text-amber-900 hover:bg-amber-100"
            >
              <ClipboardList size={15} /> View Pending Changes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={syncOfflineNow}
              disabled={!online || syncing || saving}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-white disabled:opacity-50"
            >
              <RefreshCw size={15} className={syncing ? "animate-spin" : ""} />
              {syncing ? "Syncing..." : "Sync Now"}
            </button>
            {offlineNotice && (
              <p className="w-full text-amber-800">{offlineNotice}</p>
            )}
            <p className="w-full text-xs text-gray-500">
              Offline data is stored on this device. Add/delete ANC visits
              require internet. Changes are not official until synced.
            </p>
          </div>
        )}

        {String(user?.role || "").toLowerCase() === "nurse" &&
          authorizationChecked &&
          !hasNurseAuthorization && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
              <div className="flex items-start gap-3">
                <AlertTriangle size={22} className="text-amber-700" />
                <div className="flex-1">
                  <h2 className="font-semibold text-amber-900">
                    Pregnancy-Monitoring Access Not Yet Authorized
                  </h2>
                  <p className="mt-1 text-sm text-amber-800">
                    Your assigned Midwife has not granted permission to monitor
                    pregnancy records in this district. Contact your Midwife.
                    This page will remain unavailable until access is granted.
                  </p>
                  {nurseAccessError && (
                    <p className="mt-3 text-sm text-red-700">
                      {nurseAccessError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={checkNurseAuthorization}
                    disabled={loading}
                    className="mt-4 rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    {loading ? "Checking..." : "Check Authorization Again"}
                  </button>
                </div>
              </div>
            </section>
          )}

        {authorizationChecked && hasNurseAuthorization && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                title="Active Pregnancies"
                value={statistics.active}
                icon={Baby}
                iconClass="bg-green-100 text-green-600"
              />
              <StatCard
                title="For Review"
                value={statistics.forReview}
                icon={Clock3}
                iconClass="bg-yellow-100 text-yellow-600"
              />
              <StatCard
                title="High Risk"
                value={statistics.highRisk}
                icon={AlertTriangle}
                iconClass="bg-red-100 text-red-600"
              />
              <StatCard
                title="Due Within 30 Days"
                value={statistics.dueSoon}
                icon={CalendarDays}
                iconClass="bg-blue-100 text-blue-600"
              />
              <StatCard
                title="Missed Check-ups"
                value={statistics.missedCheckups}
                icon={AlertTriangle}
                iconClass="bg-red-100 text-red-600"
              />
              <StatCard
                title="Due Today"
                value={statistics.dueToday}
                icon={Clock3}
                iconClass="bg-orange-100 text-orange-600"
              />
            </div>

            <div className="rounded-xl border bg-white p-4 shadow-sm">
              <div className="relative max-w-xl">
                <Search
                  size={18}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search pregnant woman, household, barangay..."
                  className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <select
                aria-label="Monitoring phase"
                value={phase}
                onChange={(e) => setPhase(e.target.value)}
                className="mt-3 rounded-lg border p-2 text-sm"
              >
                <option value="all">All records</option>
                <option value="prenatal">Prenatal</option>
                <option value="postpartum">Postpartum</option>
              </select>
            </div>

            <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-5 py-4">Pregnant Woman</th>
                      <th className="px-5 py-4">Area</th>
                      <th className="px-5 py-4">EDC</th>
                      <th className="px-5 py-4">ANC</th>
                      <th className="px-5 py-4">Next Check-up</th>
                      <th className="px-5 py-4">SMS Reminder</th>
                      <th className="px-5 py-4">Status</th>
                      <th className="px-5 py-4 text-right">Action</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y">
                    {loading ? (
                      <tr>
                        <td
                          colSpan="8"
                          className="px-5 py-10 text-center text-gray-500"
                        >
                          Loading pregnancy records...
                        </td>
                      </tr>
                    ) : filteredPregnancies.length === 0 ? (
                      <tr>
                        <td
                          colSpan="8"
                          className="px-5 py-10 text-center text-gray-500"
                        >
                          No pregnancy records found.
                        </td>
                      </tr>
                    ) : (
                      filteredPregnancies.map((pregnancy) => {
                        const resident = pregnancy.resident;
                        const household = resident?.households;
                        const localArea = household?.local_areas;
                        const barangay = localArea?.barangays;
                        const checkupStatus = getCheckupStatus(
                          pregnancy.next_visit_date,
                          pregnancy.status,
                        );

                        return (
                          <tr key={pregnancy.id} className="hover:bg-gray-50">
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-pink-100 text-pink-600">
                                  <UserRound size={18} />
                                </div>
                                <div>
                                  <p className="font-semibold text-gray-800">
                                    {fullName(resident)}
                                  </p>
                                  <p className="text-xs text-gray-500">
                                    Family Record No:{" "}
                                    {pregnancy.family_record_no || "—"}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              <div className="flex items-start gap-2">
                                <MapPin
                                  size={15}
                                  className="mt-0.5 text-gray-400"
                                />
                                <div>
                                  <p className="font-medium text-gray-700">
                                    {localArea?.name || "—"}
                                  </p>
                                  <p className="text-xs text-gray-500">
                                    {barangay?.name || "—"}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              <p className="font-medium text-gray-700">
                                {formatDate(pregnancy.edc)}
                              </p>
                              {pregnancy.lmp && (
                                <p className="text-xs text-gray-500">
                                  LMP: {formatDate(pregnancy.lmp)}
                                </p>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              <div className="flex items-center gap-2">
                                <Activity size={16} className="text-blue-500" />
                                <span className="font-medium">
                                  {pregnancy.latest_anc_visit
                                    ? `${pregnancy.latest_anc_visit.visit_number || 0} visit${Number(pregnancy.latest_anc_visit.visit_number) === 1 ? "" : "s"}`
                                    : "No ANC"}
                                </span>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              {pregnancy.next_visit_date ? (
                                <div className="space-y-1">
                                  <p className="font-medium text-gray-700">
                                    {formatDate(pregnancy.next_visit_date)}
                                  </p>
                                  <span
                                    className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${checkupStatus.className}`}
                                  >
                                    {checkupStatus.label}
                                  </span>
                                  {checkupStatus.key === "missed" && (
                                    <p className="text-xs font-medium text-red-600">
                                      {checkupStatus.daysOverdue} day
                                      {checkupStatus.daysOverdue === 1
                                        ? ""
                                        : "s"}{" "}
                                      overdue
                                    </p>
                                  )}
                                  {checkupStatus.key === "upcoming" && (
                                    <p className="text-xs text-yellow-700">
                                      In {checkupStatus.daysUntil} day
                                      {checkupStatus.daysUntil === 1 ? "" : "s"}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-gray-400">
                                  No schedule
                                </span>
                              )}
                            </td>

                            <td className="px-5 py-4">
                              {checkupStatus.key !== "missed" ? (
                                <span className="text-xs text-gray-500">
                                  Not applicable
                                </span>
                              ) : smsLoading ? (
                                <span className="text-xs text-gray-500">
                                  Checking...
                                </span>
                              ) : !smsVerified ? (
                                <span
                                  className="text-xs text-amber-700"
                                  title={smsError}
                                >
                                  Status unavailable
                                </span>
                              ) : (
                                (() => {
                                  const log = smsLogFor(
                                    pregnancy.id,
                                    pregnancy.next_visit_date,
                                    pregnancy.latest_anc_visit?.id,
                                  );
                                  return log?.status === "sent" ? (
                                    <div className="space-y-1">
                                      <span className="inline-flex rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
                                        SMS sent
                                      </span>
                                    </div>
                                  ) : log?.status === "pending" ? (
                                    <span className="inline-flex rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-semibold text-yellow-800">
                                      Pending
                                    </span>
                                  ) : log ? (
                                    <span className="inline-flex rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
                                      {log.status === "failed"
                                        ? "SMS failed"
                                        : "Not sent"}
                                    </span>
                                  ) : (
                                    <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
                                      Not sent
                                    </span>
                                  );
                                })()
                              )}
                            </td>

                            <td className="px-5 py-4">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[pregnancy.status || "active"] || statusStyles.active}`}
                              >
                                {statusLabel(pregnancy.status || "active")}
                              </span>
                            </td>

                            <td className="px-5 py-4 text-right">
                              <button
                                onClick={() => openPregnancy(pregnancy)}
                                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                <Eye size={15} /> View
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* PREGNANCY DETAILS */}
      {hasNurseAuthorization && selectedPregnancy && (
        <Modal
          title="Pregnancy Monitoring"
          onClose={() => setSelectedPregnancy(null)}
          large
        >
          {loadingDetails ? (
            <div className="py-12 text-center text-gray-500">
              Loading pregnancy details...
            </div>
          ) : (
            <div className="space-y-6">
              <section className="rounded-xl border bg-gray-50 p-5">
                <div className="mb-4 flex items-center gap-2">
                  <UserRound size={19} className="text-pink-600" />
                  <h3 className="font-semibold text-gray-800">
                    Pregnancy Information
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <InfoItem
                    label="Pregnant Woman"
                    value={fullName(selectedPregnancy.resident)}
                  />
                  <InfoItem
                    label="Family Record No."
                    value={selectedPregnancy.family_record_no || "—"}
                  />
                  <InfoItem
                    label="Registration Date"
                    value={formatDate(selectedPregnancy.date_of_registration)}
                  />
                  <InfoItem
                    label="Gravida"
                    value={selectedPregnancy.gravida ?? "—"}
                  />
                  <InfoItem
                    label="Para"
                    value={selectedPregnancy.para ?? "—"}
                  />
                  <InfoItem
                    label="LMP"
                    value={formatDate(selectedPregnancy.lmp)}
                  />
                  <InfoItem
                    label="EDC"
                    value={formatDate(selectedPregnancy.edc)}
                  />
                  <InfoItem
                    label="Blood Type"
                    value={selectedPregnancy.blood_type || "—"}
                  />
                  <InfoItem
                    label="PhilHealth No."
                    value={selectedPregnancy.philhealth_no || "—"}
                  />
                  <InfoItem
                    label="Household"
                    value={
                      selectedPregnancy.resident?.households?.household_code ||
                      "—"
                    }
                  />
                  <InfoItem
                    label="Barangay"
                    value={
                      selectedPregnancy.resident?.households?.local_areas
                        ?.barangays?.name || "—"
                    }
                  />
                  <InfoItem
                    label="Local Area"
                    value={
                      selectedPregnancy.resident?.households?.local_areas
                        ?.name || "—"
                    }
                  />
                </div>
              </section>

              {(() => {
                const checkupStatus = getCheckupStatus(
                  selectedPregnancy.next_visit_date,
                  selectedPregnancy.status,
                );

                if (checkupStatus.key !== "missed") return null;

                return (
                  <section className="rounded-xl border border-red-200 bg-red-50 p-5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                        <AlertTriangle size={20} />
                      </div>
                      <div>
                        <h3 className="font-semibold text-red-800">
                          Missed ANC Check-up
                        </h3>
                        <p className="mt-1 text-sm text-red-700">
                          This pregnant woman missed her scheduled ANC
                          follow-up.
                        </p>
                        <p className="mt-2 text-sm font-medium text-red-800">
                          SMS reminder:{" "}
                          {smsLoading
                            ? "Checking..."
                            : !smsVerified
                              ? "Status unavailable"
                              : (() => {
                                  const log = smsLogFor(
                                    selectedPregnancy.id,
                                    selectedPregnancy.next_visit_date,
                                    selectedPregnancy.latest_anc_visit?.id,
                                  );
                                  return log?.status === "sent"
                                    ? "SMS sent"
                                    : log?.status === "pending"
                                      ? "Pending"
                                      : log?.status === "failed"
                                        ? "SMS failed"
                                        : "Not sent";
                                })()}
                        </p>
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <InfoItem
                            label="Scheduled Date"
                            value={formatDate(
                              selectedPregnancy.next_visit_date,
                            )}
                          />
                          <InfoItem
                            label="Days Overdue"
                            value={`${checkupStatus.daysOverdue} day${checkupStatus.daysOverdue === 1 ? "" : "s"}`}
                          />
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })()}

              <section className="rounded-xl border bg-white p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity size={19} className="text-blue-600" />
                    <h3 className="font-semibold text-gray-800">
                      Pregnancy Status
                    </h3>
                  </div>
                  <button
                    onClick={async () => {
                      if (
                        await beginDraft(
                          "outcome",
                          selectedPregnancy.id,
                          "outcome",
                          outcomeForm,
                          setOutcomeForm,
                        )
                      )
                        setOutcomeModal(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Edit size={14} /> Update Outcome
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {statusOptions.map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() =>
                        pregnancyClosed({ status: value })
                          ? (setOutcomeForm((prev) => ({
                              ...prev,
                              status: value,
                            })),
                            setOutcomeModal(true))
                          : updateStatus(value)
                      }
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                        selectedPregnancy.status === value
                          ? statusStyles[value]
                          : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>

              {postpartumEligible(selectedPregnancy) && (
                <PostpartumReview
                  key={selectedPregnancy.id}
                  pregnancy={selectedPregnancy}
                  online={online}
                />
              )}
              {pregnancyClosed(selectedPregnancy) &&
                !postpartumEligible(selectedPregnancy) && (
                  <p className="rounded bg-amber-50 p-4 text-sm">
                    Pregnancy completion date is required for postpartum
                    monitoring.
                  </p>
                )}
              {/* BHW HOME VISITS */}
              <section className="rounded-xl border bg-white">
                <div className="flex items-center justify-between border-b p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <MapPin size={19} className="text-green-600" />
                      <h3 className="font-semibold text-gray-800">
                        BHW Home Visits
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      Community monitoring recorded by the BHW.
                    </p>
                  </div>
                  <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">
                    {homeVisits.length} visits
                  </span>
                </div>

                <div className="overflow-x-auto">
                  {homeVisits.length === 0 ? (
                    <p className="p-5 text-sm text-gray-500">
                      No home visits recorded yet.
                    </p>
                  ) : (
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                        <tr>
                          <th className="px-5 py-3">Visit</th>
                          <th className="px-5 py-3">Date</th>
                          <th className="px-5 py-3">Trimester</th>
                          <th className="px-5 py-3">Findings</th>
                          <th className="px-5 py-3">Danger Signs</th>
                          <th className="px-5 py-3">Action Taken</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {homeVisits.map((visit) => (
                          <tr key={visit.id}>
                            <td className="px-5 py-3 font-semibold">
                              #{visit.visit_number}
                            </td>
                            <td className="px-5 py-3">
                              {formatDate(visit.visit_date)}
                            </td>
                            <td className="px-5 py-3">
                              {visit.trimester || "—"}
                            </td>
                            <td className="max-w-xs px-5 py-3">
                              {visit.findings || "—"}
                            </td>
                            <td className="max-w-xs px-5 py-3">
                              {visit.danger_signs || "None"}
                            </td>
                            <td className="max-w-xs px-5 py-3">
                              {visit.action_taken || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

              <AncIntake
                key={`${selectedPregnancy.id}:${ancVisits.map((v) => `${v.id}:${v.updated_at || ""}`).join(",")}`}
                pregnancy={selectedPregnancy}
                online={online}
              />
              {/* ANC VISITS */}
              <section className="rounded-xl border bg-white">
                <div className="flex items-center justify-between border-b p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Stethoscope size={19} className="text-blue-600" />
                      <h3 className="font-semibold text-gray-800">
                        Antenatal Care Visits
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      Clinical ANC assessment recorded by authorized health
                      personnel.
                    </p>
                    {selectedPregnancy.next_visit_date && (
                      <div className="mt-3">
                        {(() => {
                          const status = getCheckupStatus(
                            selectedPregnancy.next_visit_date,
                            selectedPregnancy.status,
                          );

                          return (
                            <div
                              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${status.className}`}
                            >
                              <CalendarDays size={14} />
                              Next scheduled check-up:{" "}
                              {formatDate(selectedPregnancy.next_visit_date)}
                              {status.key === "missed" &&
                                ` — ${status.daysOverdue} day${status.daysOverdue === 1 ? "" : "s"} overdue`}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  <span className="text-xs text-gray-500">
                    New ANC visits are completed by the Midwife after BHW
                    submission.
                  </span>
                </div>

                <div className="overflow-x-auto">
                  {ancVisits.length === 0 ? (
                    <p className="p-5 text-sm text-gray-500">
                      No ANC visits recorded yet.
                    </p>
                  ) : (
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                        <tr>
                          <th className="px-5 py-3">Visit</th>
                          <th className="px-5 py-3">Date</th>
                          <th className="px-5 py-3">Gestational Age</th>
                          <th className="px-5 py-3">BP</th>
                          <th className="px-5 py-3">Weight</th>
                          <th className="px-5 py-3">Assessment</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {ancVisits.map((visit) => (
                          <tr key={visit.id}>
                            <td className="px-5 py-3 font-semibold">
                              ANC #{visit.visit_number}
                            </td>
                            <td className="px-5 py-3">
                              {formatDate(visit.visit_date)}
                            </td>
                            <td className="px-5 py-3">
                              {visit.gestational_age_weeks
                                ? `${visit.gestational_age_weeks} weeks`
                                : "—"}
                            </td>
                            <td className="px-5 py-3">
                              {visit.systolic_bp || visit.diastolic_bp
                                ? `${visit.systolic_bp || "—"}/${visit.diastolic_bp || "—"}`
                                : "—"}
                            </td>
                            <td className="px-5 py-3">
                              {visit.weight_kg ? `${visit.weight_kg} kg` : "—"}
                            </td>
                            <td className="max-w-sm px-5 py-3">
                              <p className="whitespace-pre-line">
                                {visit.overall_assessment || "—"}
                              </p>
                            </td>
                            <td className="px-5 py-3">
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => openEditAnc(visit)}
                                  className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50"
                                  title="Edit"
                                >
                                  <Edit size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

              {/* REFERRALS */}
              <section className="rounded-xl border bg-white">
                <div className="flex items-center justify-between border-b p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={19} className="text-red-600" />
                      <h3 className="font-semibold text-gray-800">
                        Pregnancy Referrals
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      Referrals and notifications submitted for this pregnancy.
                    </p>
                  </div>
                  <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
                    {referrals.length} referrals
                  </span>
                </div>

                <div className="divide-y">
                  {referrals.length === 0 ? (
                    <p className="p-5 text-sm text-gray-500">
                      No referrals recorded.
                    </p>
                  ) : (
                    referrals.map((referral) => (
                      <div
                        key={referral.id}
                        className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-gray-800">
                              {referral.reason}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                                referral.urgency === "emergency"
                                  ? "bg-red-100 text-red-700"
                                  : referral.urgency === "urgent"
                                    ? "bg-orange-100 text-orange-700"
                                    : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {referral.urgency}
                            </span>
                            <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                              {referral.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-gray-500">
                            Referred: {formatDate(referral.referral_date)}
                          </p>
                          {referral.notes && (
                            <p className="mt-2 text-sm text-gray-600">
                              {referral.notes}
                            </p>
                          )}
                          {referral.midwife_notes && (
                            <p className="mt-2 text-sm text-blue-700">
                              <strong>Clinical Review Notes:</strong>{" "}
                              {referral.midwife_notes}
                            </p>
                          )}
                        </div>
                        <button
                          onClick={() => openReferral(referral)}
                          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-blue-300 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                        >
                          <ClipboardList size={15} /> Review
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}
        </Modal>
      )}

      {/* ANC MODAL */}
      {hasNurseAuthorization && monitorable(selectedPregnancy) && ancModal && (
        <Modal
          title={
            editingAnc
              ? `Edit ANC Visit #${editingAnc.visit_number}`
              : "Add ANC Visit"
          }
          onClose={() =>
            closeDraftForm("anc", ancForm, () => setAncModal(false))
          }
          large
        >
          <form onSubmit={saveAnc} className="space-y-6">
            <p role="status" className="text-xs text-blue-700">
              {draftStatus}
            </p>
            <FormSection title="ANC Visit Information" icon={CalendarDays}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Visit Number"
                  type="number"
                  value={editingAnc?.visit_number ?? ""}
                  readOnly
                  required
                />
                <FormInput
                  label="Visit Date"
                  type="date"
                  value={editingAnc?.visit_date ?? ""}
                  readOnly
                  required
                />
                <FormInput
                  label="Gestational Age (completed weeks)"
                  type="number"
                  value={ancForm.gestational_age_weeks}
                  readOnly
                />
                <div className="md:col-span-3 -mt-2 text-xs text-gray-500">
                  {selectedPregnancy?.lmp
                    ? (() => {
                        const gestationalAge = calculateGestationalAge(
                          selectedPregnancy.lmp,
                          ancForm.visit_date,
                        );

                        if (!gestationalAge) {
                          return "Gestational age cannot be calculated. Check that the visit date is on or after the recorded LMP.";
                        }

                        return `Calculated from LMP (${formatDate(selectedPregnancy.lmp)}): ${gestationalAge.weeks} week${gestationalAge.weeks === 1 ? "" : "s"} and ${gestationalAge.days} day${gestationalAge.days === 1 ? "" : "s"}.`;
                      })()
                    : "No LMP is recorded for this pregnancy. Add the LMP to the pregnancy record to calculate gestational age."}
                </div>
              </div>
            </FormSection>

            <FormSection title="Vital Signs — read only" icon={Activity}>
              <VitalValues values={editingAnc || {}} />
            </FormSection>

            <FormSection
              title="Danger Signs / Clinical Findings"
              icon={AlertTriangle}
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "vaginal_bleeding",
                  "severe_headache",
                  "blurred_vision",
                  "severe_abdominal_pain",
                  "fetal_movement",
                  "no_fetal_movement",
                  "ruptured_membranes",
                  "fever_or_burning_urination",
                  "vaginal_discharge",
                  "coughing_or_breathing_difficulty",
                  "preeclampsia_check",
                ].map((field) => (
                  <CheckboxField
                    key={field}
                    label={booleanLabels[field]}
                    checked={ancForm[field]}
                    onChange={(value) => handleAncChange(field, value)}
                  />
                ))}
              </div>
            </FormSection>

            <FormSection title="Pregnancy Assessment" icon={Baby}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Presentation"
                  value={ancForm.presentation}
                  onChange={(value) => handleAncChange("presentation", value)}
                />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "multiple_pregnancy",
                  "transverse_or_breech",
                  "family_planning_counseled",
                ].map((field) => (
                  <CheckboxField
                    key={field}
                    label={booleanLabels[field]}
                    checked={ancForm[field]}
                    onChange={(value) => handleAncChange(field, value)}
                  />
                ))}
              </div>
            </FormSection>

            <FormSection
              title="Anemia, Infection and Social Assessment"
              icon={HeartPulse}
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "anemia_tiredness",
                  "anemia_shortness_of_breath",
                  "anemia_pallor",
                  "taking_anti_tb_drugs",
                  "smoking_alcohol_drug_use",
                  "history_of_violence",
                  "signs_of_sti_hiv",
                ].map((field) => (
                  <CheckboxField
                    key={field}
                    label={booleanLabels[field]}
                    checked={ancForm[field]}
                    onChange={(value) => handleAncChange(field, value)}
                  />
                ))}
              </div>
            </FormSection>

            <FormSection title="Counseling and Services" icon={ClipboardList}>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "hiv_counseling",
                  "infant_feeding_counseling",
                  "tetanus_toxoid",
                  "iron_folate_given",
                  "oral_care_done",
                ].map((field) => (
                  <CheckboxField
                    key={field}
                    label={booleanLabels[field]}
                    checked={ancForm[field]}
                    onChange={(value) => handleAncChange(field, value)}
                  />
                ))}
              </div>
              <div className="mt-4">
                <FormInput
                  label="HIV Test Result"
                  value={ancForm.hiv_test_result}
                  onChange={(value) =>
                    handleAncChange("hiv_test_result", value)
                  }
                />
              </div>
            </FormSection>

            {/* ASSESSMENT TEMPLATE LIBRARY + TEXT FIELDS */}
            <FormSection
              title="Assessment, Advice and Management"
              icon={FileText}
            >
              <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
                <div className="mb-2 flex items-center gap-2">
                  <BookOpen size={18} className="text-blue-700" />
                  <h4 className="font-semibold text-blue-900">
                    Assessment Template Library
                  </h4>
                </div>
                <p className="mb-3 text-sm text-blue-800">
                  Select a template to prefill the fields. Review and customize
                  every entry before saving.
                </p>
                <select
                  value=""
                  onChange={(event) => {
                    const template = assessmentTemplates.find(
                      (item) => item.id === event.target.value,
                    );

                    if (template) {
                      setAncForm((previous) => ({
                        ...previous,
                        ...template.values,
                      }));
                    }
                  }}
                  className="w-full rounded-lg border border-blue-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
                >
                  <option value="">Choose a template...</option>
                  {assessmentTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mb-4 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600">
                All fields below are saved together in the single
                <code className="mx-1 rounded bg-gray-100 px-1.5 py-0.5">
                  overall_assessment
                </code>
                database column.
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {textAreaFields.map(([field, label]) => (
                  <FormTextArea
                    key={field}
                    label={label}
                    value={ancForm[field]}
                    onChange={(value) => handleAncChange(field, value)}
                  />
                ))}
              </div>

              <div className="mt-4">
                <FormInput
                  label="Next Visit Date"
                  type="date"
                  value={ancForm.next_visit_date}
                  onChange={(value) =>
                    handleAncChange("next_visit_date", value)
                  }
                />
              </div>
            </FormSection>

            <div className="flex justify-end gap-3 border-t pt-5">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Save size={16} />
                {saving
                  ? "Saving..."
                  : editingAnc
                    ? "Update ANC Visit"
                    : "Save ANC Visit"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* REFERRAL MODAL */}
      {hasNurseAuthorization &&
        monitorable(selectedPregnancy) &&
        referralModal &&
        selectedReferral && (
          <Modal
            title="Review Pregnancy Referral"
            onClose={() =>
              closeDraftForm(
                "referral",
                { status: referralStatus, notes: referralNotes },
                () => setReferralModal(false),
              )
            }
          >
            <form onSubmit={saveReferralReview} className="space-y-5">
              <div className="rounded-lg bg-gray-50 p-4">
                <p className="text-xs text-gray-500">Referral Reason</p>
                <p className="mt-1 font-semibold text-gray-800">
                  {selectedReferral.reason}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <InfoItem label="Urgency" value={selectedReferral.urgency} />
                  <InfoItem
                    label="Referral Date"
                    value={formatDate(selectedReferral.referral_date)}
                  />
                </div>
                {selectedReferral.notes && (
                  <div className="mt-3">
                    <p className="text-xs text-gray-500">BHW Notes</p>
                    <p className="mt-1 text-sm text-gray-700">
                      {selectedReferral.notes}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Referral Status
                </label>
                <select
                  value={referralStatus}
                  onChange={(e) => setReferralStatus(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                >
                  <option value="pending">Pending</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="action_taken">Action Taken</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Clinical Review Notes
                </label>
                <textarea
                  rows={5}
                  value={referralNotes}
                  onChange={(e) => setReferralNotes(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                  placeholder="Enter assessment, action taken, or follow-up notes..."
                />
              </div>

              <div className="flex justify-end gap-3 border-t pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Save size={16} /> {saving ? "Saving..." : "Save Review"}
                </button>
              </div>
            </form>
          </Modal>
        )}

      {/* OUTCOME MODAL */}
      {hasNurseAuthorization &&
        monitorable(selectedPregnancy) &&
        outcomeModal && (
          <Modal
            title="Pregnancy Outcome"
            onClose={() =>
              closeDraftForm("outcome", outcomeForm, () =>
                setOutcomeModal(false),
              )
            }
          >
            <form onSubmit={saveOutcome} className="space-y-5">
              <p role="status" className="text-xs text-blue-700">
                {draftStatus}
              </p>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Pregnancy Status
                </label>
                <select
                  value={outcomeForm.status}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      status: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                >
                  {statusOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormInput
                  label="Pregnancy Outcome"
                  value={outcomeForm.pregnancy_outcome}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      pregnancy_outcome: value,
                    }))
                  }
                  placeholder="e.g. Live Birth, Miscarriage..."
                />
                <FormInput
                  label="Birth Status"
                  value={outcomeForm.birth_status}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({ ...prev, birth_status: value }))
                  }
                />
                <FormInput
                  label="Date of Delivery"
                  type="date"
                  value={outcomeForm.date_of_delivery}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      date_of_delivery: value,
                    }))
                  }
                />
                <FormInput
                  label="Place of Delivery"
                  value={outcomeForm.place_of_delivery}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      place_of_delivery: value,
                    }))
                  }
                />
                <FormInput
                  label="Facility Name"
                  value={outcomeForm.facility_name}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      facility_name: value,
                    }))
                  }
                />
                <FormInput
                  label="Attended By"
                  value={outcomeForm.attended_by}
                  onChange={(value) =>
                    setOutcomeForm((prev) => ({ ...prev, attended_by: value }))
                  }
                />
              </div>

              <div className="flex justify-end gap-3 border-t pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Save size={16} /> {saving ? "Saving..." : "Save Outcome"}
                </button>
              </div>
            </form>
          </Modal>
        )}

      {pendingModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pending offline changes"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b p-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Pending Offline Changes
                </h2>
                <p className="text-xs text-slate-500">
                  Saved on this device; not yet confirmed by Supabase.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close pending changes"
                onClick={() => setPendingModal(false)}
                className="rounded-lg p-2 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {pendingLoading ? (
                <p className="text-sm text-slate-500">
                  Loading pending changes...
                </p>
              ) : pendingActions.length === 0 ? (
                <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">
                  No pending changes for this Nurse account.
                </p>
              ) : (
                pendingActions.map((action, index) => (
                  <div
                    key={action.id ?? index}
                    className="rounded-xl border p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-slate-800">
                        {String(
                          action.table ||
                            action.entity_type ||
                            "Pregnancy record",
                        ).replaceAll("_", " ")}
                      </strong>
                      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
                        {action.conflict ? "Needs review" : "Pending sync"}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">
                      {String(
                        action.method || action.operation || "update",
                      ).toUpperCase()}{" "}
                      · Record #
                      {String(
                        action.rowId ??
                          action.recordId ??
                          action.entityId ??
                          "—",
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Queued:{" "}
                      {action.createdAt
                        ? new Date(action.createdAt).toLocaleString("en-PH")
                        : "Unknown time"}
                    </p>
                    {action.conflict && (
                      <p className="mt-2 text-amber-800">{action.conflict}</p>
                    )}
                    {action.payload && (
                      <p className="mt-2 text-xs text-slate-500">
                        Fields:{" "}
                        {Object.keys(action.payload).join(", ") || "None"}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t p-4">
              <button
                type="button"
                onClick={() => void refreshPendingOffline()}
                className="rounded-lg border px-3 py-2 text-sm font-semibold"
              >
                Refresh List
              </button>
              <button
                type="button"
                disabled={!online || syncing || !pendingActions.length}
                onClick={() => void syncOfflineNow()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {syncing ? "Syncing..." : "Sync Now"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

/* =========================================================
   REUSABLE COMPONENTS
========================================================= */

function StatCard({ title, value, icon: Icon, iconClass }) {
  return (
    <div className="rounded-xl border bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="mt-2 text-2xl font-bold text-gray-800">{value}</p>
        </div>
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl ${iconClass}`}
        >
          <Icon size={21} />
        </div>
      </div>
    </div>
  );
}

function InfoItem({ label, value }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 whitespace-pre-line break-words text-sm font-medium text-gray-800">
        {value || "—"}
      </p>
    </div>
  );
}

function FormSection({ title, icon: Icon, children }) {
  return (
    <section className="rounded-xl border bg-gray-50 p-5">
      <div className="mb-4 flex items-center gap-2">
        <Icon size={18} className="text-blue-600" />
        <h3 className="font-semibold text-gray-800">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function FormInput({
  label,
  type = "text",
  value,
  onChange,
  required = false,
  step,
  placeholder,
  readOnly = false,
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">
        {label}
      </label>
      <input
        type={type}
        value={value ?? ""}
        onChange={(e) => onChange?.(e.target.value)}
        required={required}
        step={step}
        placeholder={placeholder}
        readOnly={readOnly}
        className={`w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none transition ${
          readOnly
            ? "cursor-not-allowed bg-gray-100 text-gray-600"
            : "bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        }`}
      />
    </div>
  );
}

function FormTextArea({ label, value, onChange }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">
        {label}
      </label>
      <textarea
        rows={4}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function CheckboxField({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 hover:bg-gray-50">
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
      />
      <span className="text-sm text-gray-700">{label}</span>
    </label>
  );
}

function Modal({ title, children, onClose, large = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className={`flex max-h-[95vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${large ? "max-w-7xl" : "max-w-2xl"}`}
      >
        <div className="flex items-center justify-between border-b px-5 py-4">
          <h2 className="text-lg font-bold text-gray-800">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700"
          >
            <X size={19} />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function pregnancyClosed(p) {
  return ["delivered", "miscarriage", "stillbirth"].includes(p?.status);
}
function postpartumEligible(p) {
  return pregnancyClosed(p) && Boolean(p.date_of_delivery);
}

function usePregnancyRows(pregnancy, online, rpcName) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setRows([]);
    setError("");
    setLoading(true);
    (async () => {
      try {
        if (!online)
          throw new Error("Connect to the internet to view these records.");
        const token = sessionStorage.getItem("mchms_session_token");
        if (!token) throw new Error("Please sign in again.");
        const { data, error } = await supabase.rpc(rpcName, {
          p_token: token,
          p_pregnancy_id: pregnancy.id,
        });
        if (error) throw error;
        if (!Array.isArray(data))
          throw new Error("Unexpected records response.");
        if (current) setRows(data);
      } catch (e) {
        if (current) setError(e.message || "Unable to load records.");
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
    };
  }, [pregnancy.id, online, rpcName, revision]);
  return { rows, error, loading, refresh: () => setRevision((v) => v + 1) };
}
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

function VitalValues({ values }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
      {ancVitalFields.map(([k, label]) => (
        <div key={k} className="rounded border p-2">
          {label}:{" "}
          {values[k] == null || values[k] === ""
            ? "Not recorded"
            : k === "edema"
              ? values[k]
                ? "Present"
                : "Absent"
              : String(values[k])}
        </div>
      ))}
    </div>
  );
}
function ReadOnlySection({ title, state, children }) {
  return (
    <section className="rounded-xl border bg-white p-5 space-y-3">
      <div className="flex justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <button
          type="button"
          onClick={state.refresh}
          disabled={state.loading}
          className="text-blue-700 text-sm"
        >
          Refresh
        </button>
      </div>
      {state.loading ? (
        <p>Loading records...</p>
      ) : state.error ? (
        <p role="alert" className="text-red-700">
          {state.error}
        </p>
      ) : !state.rows.length ? (
        <p className="text-gray-500">No records yet.</p>
      ) : (
        children
      )}
    </section>
  );
}
function AncIntake({ pregnancy, online }) {
  const state = usePregnancyRows(pregnancy, online, "mchms_anc_intake_list");
  return (
    <ReadOnlySection
      title="ANC vital signs — BHW handoff (read only)"
      state={state}
    >
      {state.rows.map((r) => (
        <article key={r.id} className="rounded border p-3 space-y-2">
          <div className="flex justify-between">
            <strong>{formatDate(r.visit_date)}</strong>
            <span>
              {r.status === "pending"
                ? "Pending Midwife assessment"
                : r.status === "completed"
                  ? "Completed"
                  : r.status}
            </span>
          </div>
          <VitalValues values={r.vitals || {}} />
        </article>
      ))}
    </ReadOnlySection>
  );
}
function PostpartumReview({ pregnancy, online }) {
  const state = usePregnancyRows(
    pregnancy,
    online,
    "mchms_list_postpartum_visits",
  );
  const latest = state.rows[0];
  return (
    <ReadOnlySection
      title="Maternal Postpartum Monitoring (read only)"
      state={state}
    >
      <p>Completion date: {formatDate(pregnancy.date_of_delivery)}</p>
      {latest?.next_visit_date && (
        <p className="rounded bg-gray-100 p-3">
          Next postpartum follow-up: {formatDate(latest.next_visit_date)} —{" "}
          {getCheckupStatus(latest.next_visit_date).label}
        </p>
      )}
      {state.rows.map((r) => (
        <article key={r.id} className="rounded border p-3 space-y-2 text-sm">
          <div className="flex justify-between">
            <strong>{formatDate(r.visit_date)}</strong>
            <span>{r.review_status}</span>
          </div>
          {[
            ["Findings", r.findings],
            ["Danger signs", r.danger_signs],
            ["Action taken", r.action_taken],
            ["Review notes", r.review_notes],
          ].map(([label, value]) => (
            <p key={label} className="whitespace-pre-wrap">
              {label}: {value || "Not documented"}
            </p>
          ))}
          <p>Next visit: {formatDate(r.next_visit_date)}</p>
        </article>
      ))}
    </ReadOnlySection>
  );
}
