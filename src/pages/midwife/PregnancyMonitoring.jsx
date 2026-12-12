import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Baby,
  CalendarDays,
  ClipboardList,
  Clock3,
  Wifi,
  RefreshCw,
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
  WifiOff,
  Send,
  CheckCircle2,
  X,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import {
  getPregnancyCache,
  setPregnancyCache,
  pendingPregnancyChanges,
  queuePregnancyChange,
  syncPregnancyChanges,
} from "../../lib/midwifePregnancyOffline";
import { supabase } from "../../lib/supabase";
import {
  pregnancyDraftKey,
  readPregnancyDraft,
  savePregnancyDraft,
  deletePregnancyDraft,
} from "../../lib/pregnancyDrafts";

/* =========================================================
   HELPERS
========================================================= */

// Use the local calendar date so the monitoring page and dashboard agree.
const today = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/* =========================================================
   LOCAL DRAFT STORAGE — IndexedDB (Dexie)
========================================================= */
// Temporarily disabled: BHW handles missed ANC SMS reminders.
// Set to true to restore Midwife SMS sending.
const MIDWIFE_ANC_SMS_ENABLED = false;

// Unknown archive status in older caches is not safe for monitoring.
const monitorable = (p) => p?.is_archived === false;
const visiblePregnancies = (rows) => (rows || []).filter(monitorable);
async function verifyMonitorable(id) {
  const { data, error } = await supabase
    .from("pregnant_women")
    .select("id, is_archived")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!monitorable(data))
    throw new Error(
      "Pregnancy is archived or unavailable. Refresh monitoring.",
    );
}
const DRAFT_SAVE_DELAY = 500;
const formatDraftTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
};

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

  // Structured FHSIS 2026 B1 maternal assessment fields.
  maternal_assessment_id: null,
  height_cm: "",
  bmi: "",
  bmi_category: "",
  td_dose_number: "",
  td_dose_date: "",
  iron_folic_acid_tablets: "",
  calcium_given: false,
  calcium_tablets: "",
  iodine_supplement_given: false,
  deworming_given: false,
  deworming_date: "",
  deworming_medicine: "",
  syphilis_screening_status: "",
  syphilis_screening_date: "",
  hepatitis_b_screening_status: "",
  hepatitis_b_screening_date: "",
  hiv_screening_status: "",
  hiv_screening_date: "",
  cbc_done: false,
  cbc_date: "",
  anemia_status: "",
  gestational_diabetes_screened: false,
  gestational_diabetes_screening_date: "",
  gestational_diabetes_result: "",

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

const maternalAssessmentFieldNames = new Set([
  "maternal_assessment_id",
  "iron_folate_given",
  "height_cm",
  "bmi",
  "bmi_category",
  "td_dose_number",
  "td_dose_date",
  "iron_folic_acid_tablets",
  "calcium_given",
  "calcium_tablets",
  "iodine_supplement_given",
  "deworming_given",
  "deworming_date",
  "deworming_medicine",
  "syphilis_screening_status",
  "syphilis_screening_date",
  "hepatitis_b_screening_status",
  "hepatitis_b_screening_date",
  "hiv_screening_status",
  "hiv_screening_date",
  "cbc_done",
  "cbc_date",
  "anemia_status",
  "gestational_diabetes_screened",
  "gestational_diabetes_screening_date",
  "gestational_diabetes_result",
]);

const getBmiCategory = (bmi) => {
  const value = Number(bmi);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 18.5) return "underweight";
  if (value < 25) return "normal";
  if (value < 30) return "overweight";
  return "obese";
};

const buildMaternalAssessmentPayload = (form, pregnancyId, visitId, userId) => {
  const gestationalWeeks = Number(form.gestational_age_weeks);
  const trimester =
    Number.isFinite(gestationalWeeks) && gestationalWeeks > 0
      ? gestationalWeeks <= 13
        ? 1
        : gestationalWeeks <= 27
          ? 2
          : 3
      : null;

  const weight = Number(form.weight_kg);
  const height = Number(form.height_cm);
  const calculatedBmi =
    Number.isFinite(weight) &&
    weight > 0 &&
    Number.isFinite(height) &&
    height > 0
      ? Number((weight / (height / 100) ** 2).toFixed(2))
      : null;

  const hasData = [
    // Weight is a maternal-assessment value too. Include it so a valid
    // weight-only assessment is not silently skipped.
    form.weight_kg,
    form.height_cm,
    form.td_dose_number,
    form.td_dose_date,
    form.iron_folate_given,
    form.iron_folic_acid_tablets,
    form.calcium_given,
    form.calcium_tablets,
    form.iodine_supplement_given,
    form.deworming_given,
    form.deworming_date,
    form.deworming_medicine,
    form.syphilis_screening_status,
    form.syphilis_screening_date,
    form.hepatitis_b_screening_status,
    form.hepatitis_b_screening_date,
    form.hiv_screening_status,
    form.hiv_screening_date,
    form.cbc_done,
    form.cbc_date,
    form.hemoglobin,
    form.anemia_status,
    form.gestational_diabetes_screened,
    form.gestational_diabetes_screening_date,
    form.gestational_diabetes_result,
  ].some(
    (value) =>
      value !== "" && value !== null && value !== undefined && value !== false,
  );

  if (!hasData) return null;

  const toNumberOrNull = (value) =>
    value === "" || value === null || value === undefined
      ? null
      : Number(value);
  const toTextOrNull = (value) =>
    value === "" || value === null || value === undefined ? null : value;

  return {
    pregnant_woman_id: pregnancyId,
    pregnant_woman_visit_id: visitId,
    assessment_date: form.visit_date,
    trimester,
    weight_kg: toNumberOrNull(form.weight_kg),
    height_cm: toNumberOrNull(form.height_cm),
    bmi: calculatedBmi ?? toNumberOrNull(form.bmi),
    bmi_category: calculatedBmi
      ? getBmiCategory(calculatedBmi)
      : toTextOrNull(form.bmi_category),
    td_dose_number: toNumberOrNull(form.td_dose_number),
    td_dose_date: toTextOrNull(form.td_dose_date),
    iron_folic_acid_given: Boolean(form.iron_folate_given),
    iron_folic_acid_tablets: toNumberOrNull(form.iron_folic_acid_tablets),
    calcium_given: Boolean(form.calcium_given),
    calcium_tablets: toNumberOrNull(form.calcium_tablets),
    iodine_supplement_given: Boolean(form.iodine_supplement_given),
    deworming_given: Boolean(form.deworming_given),
    deworming_date: toTextOrNull(form.deworming_date),
    deworming_medicine: toTextOrNull(form.deworming_medicine),
    syphilis_screening_status: toTextOrNull(form.syphilis_screening_status),
    syphilis_screening_date: toTextOrNull(form.syphilis_screening_date),
    hepatitis_b_screening_status: toTextOrNull(
      form.hepatitis_b_screening_status,
    ),
    hepatitis_b_screening_date: toTextOrNull(form.hepatitis_b_screening_date),
    hiv_screening_status: toTextOrNull(form.hiv_screening_status),
    hiv_screening_date: toTextOrNull(form.hiv_screening_date),
    cbc_done: Boolean(form.cbc_done),
    cbc_date: toTextOrNull(form.cbc_date),
    hemoglobin_g_dl: toNumberOrNull(form.hemoglobin),
    anemia_status: toTextOrNull(form.anemia_status),
    gestational_diabetes_screened: Boolean(form.gestational_diabetes_screened),
    gestational_diabetes_screening_date: toTextOrNull(
      form.gestational_diabetes_screening_date,
    ),
    gestational_diabetes_result: toTextOrNull(form.gestational_diabetes_result),
    recorded_by: userId,
    updated_at: new Date().toISOString(),
  };
};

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

/* =========================================================
   AUDIT LOGGING — do not include clinical values or notes
========================================================= */

async function recordPregnancyAudit(actor, event) {
  const { error } = await supabase.from("it_audit_logs").insert({
    actor_id: actor.id,
    action: event.action,
    entity_type: event.entityType,
    entity_id: String(event.entityId),
    details: {
      module: "Pregnancy Monitoring",
      actor_role: actor.role,
      district_id: actor.district_id ?? null,
      ...event.details,
    },
  });
  if (error) {
    console.error("Pregnancy monitoring audit failed:", error);
    return false;
  }
  return true;
}

function notifyAuditFailure() {
  window.alert(
    "The record was saved, but its audit log could not be recorded. Please notify your administrator.",
  );
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

export default function PregnancyMonitoring() {
  const [user, setUser] = useState(null);
  const [nurses, setNurses] = useState([]);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessSavingId, setAccessSavingId] = useState(null);
  const [nurseAccessError, setNurseAccessError] = useState("");
  const [hasNurseAuthorization, setHasNurseAuthorization] = useState(false);
  const [authorizationChecked, setAuthorizationChecked] = useState(false);
  const [pregnancies, setPregnancies] = useState([]);
  // SMS history is loaded securely; no SMS credentials are stored in React.
  const [smsLogs, setSmsLogs] = useState([]);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsError, setSmsError] = useState("");
  const [smsTarget, setSmsTarget] = useState(null);
  const [smsSending, setSmsSending] = useState(false);
  const [smsFeedback, setSmsFeedback] = useState("");
  const [smsSuccess, setSmsSuccess] = useState("");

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
  const [intake, setIntake] = useState(null);
  const [intakeRefresh, setIntakeRefresh] = useState(0);
  const [ancForm, setAncForm] = useState(emptyAncForm);

  const [referralModal, setReferralModal] = useState(false);
  const [selectedReferral, setSelectedReferral] = useState(null);
  const [referralStatus, setReferralStatus] = useState("pending");
  const [referralNotes, setReferralNotes] = useState("");

  const [outcomeModal, setOutcomeModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [outcomeForm, setOutcomeForm] = useState({
    status: "active",
    pregnancy_outcome: "",
    birth_status: "",
    date_of_delivery: "",
    place_of_delivery: "",
    facility_name: "",
    attended_by: "",
    maternal_delivery_id: null,
    delivery_setting: "",
    facility_sector: "",
    delivery_attendant: "",
    attendant_category: "",
    mode_of_delivery: "",
    delivery_gestational_age_weeks: "",
    delivery_complications: "",
    delivery_remarks: "",
    birth_outcomes: [],
  });

  const [activeDraftKey, setActiveDraftKey] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const [showPendingChanges, setShowPendingChanges] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [pendingItems, setPendingItems] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState("");
  const refreshPending = async () => {
    if (!user?.id || !user?.district_id) return;
    try {
      setPendingItems(await pendingPregnancyChanges(user));
    } catch (error) {
      setOfflineNotice(error.message);
    }
  };
  const syncNow = async () => {
    if (!user?.id || syncing || !navigator.onLine) return;
    setSyncing(true);
    try {
      for (const item of await pendingPregnancyChanges(user)) {
        await verifyMonitorable(item.pregnancyId);
      }
      const count = await syncPregnancyChanges(user);
      setOfflineNotice(`${count} queued change(s) synchronized.`);
      await loadPregnancies();
      // Refresh the directory; do not reopen a potentially archived selection.
    } catch (error) {
      setOfflineNotice(
        `Sync stopped: ${error.message}. Remaining changes are kept locally.`,
      );
    } finally {
      await refreshPending();
      setSyncing(false);
    }
  };
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  useEffect(() => {
    refreshPending();
  }, [user?.id, user?.district_id, showPendingChanges]);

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
    const role = String(user.role || "").toLowerCase();
    if (role === "midwife") {
      loadNursesAndAccess();
      loadPregnancies();
    } else if (role === "nurse") {
      checkNurseAuthorization();
    } else {
      setLoading(false);
      setAuthorizationChecked(true);
    }
  }, [user, online]);

  const checkNurseAuthorization = async () => {
    setLoading(true);
    setAuthorizationChecked(false);
    setHasNurseAuthorization(false);
    setPregnancies([]);
    try {
      if (!user?.id || !user?.district_id) {
        setAuthorizationChecked(true);
        return;
      }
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
      setAuthorizationChecked(true);
      if (authorized) await loadPregnancies(true);
    } catch (error) {
      console.error(
        "Unable to verify nurse pregnancy-monitoring access:",
        error,
      );
      setNurseAccessError(
        error.message || "Unable to verify your authorization.",
      );
      setHasNurseAuthorization(false);
      setAuthorizationChecked(true);
    } finally {
      setLoading(false);
    }
  };

  const loadNursesAndAccess = async () => {
    if (!user?.id || !user?.district_id) return;
    try {
      setAccessLoading(true);
      setNurseAccessError("");
      const [
        { data: nurseRows, error: nurseError },
        { data: accessRows, error: accessError },
      ] = await Promise.all([
        supabase
          .from("users")
          .select(
            "id, first_name, middle_name, last_name, username, email, is_active, district_id",
          )
          .eq("role", "nurse")
          .eq("is_retired", false)
          .eq("district_id", user.district_id)
          .order("last_name", { ascending: true }),
        supabase
          .from("pregnancy_monitoring_access")
          .select("id, nurse_id, is_active, granted_at, granted_by")
          .eq("midwife_id", user.id)
          .eq("district_id", user.district_id),
      ]);
      if (nurseError) throw nurseError;
      if (accessError) throw accessError;
      const accessMap = new Map(
        (accessRows || []).map((row) => [String(row.nurse_id), row]),
      );
      setNurses(
        (nurseRows || []).map((nurse) => ({
          ...nurse,
          pregnancy_access: accessMap.get(String(nurse.id)) || null,
        })),
      );
    } catch (error) {
      console.error("Error loading Nurses and permissions:", error);
      setNurseAccessError(
        error.message ||
          "Could not load Nurses. Check the authorization table.",
      );
    } finally {
      setAccessLoading(false);
    }
  };

  const setNurseAccess = async (nurse, shouldEnable) => {
    if (!user?.id || !user?.district_id || !nurse?.id) return;
    if (!navigator.onLine) {
      setNurseAccessError(
        "Nurse authorization changes require an internet connection.",
      );
      return;
    }
    const verb = shouldEnable ? "grant access to" : "revoke access for";
    if (
      !window.confirm(
        `Are you sure you want to ${verb} ${fullName(nurse)} for district-wide pregnancy monitoring?`,
      )
    )
      return;

    try {
      setAccessSavingId(nurse.id);
      setNurseAccessError("");
      const { data: eligible, error: eligibilityError } = await supabase
        .from("users")
        .select("id")
        .eq("id", nurse.id)
        .eq("role", "nurse")
        .eq("district_id", user.district_id)
        .eq("is_retired", false)
        .maybeSingle();
      if (eligibilityError) throw eligibilityError;
      if (!eligible)
        throw new Error("Nurse account is retired or unavailable.");
      const existing = nurse.pregnancy_access;
      let result;
      if (existing?.id) {
        result = await supabase
          .from("pregnancy_monitoring_access")
          .update({
            is_active: shouldEnable,
            granted_by: shouldEnable ? user.id : existing.granted_by || user.id,
            granted_at: shouldEnable
              ? new Date().toISOString()
              : existing.granted_at,
            revoked_at: shouldEnable ? null : new Date().toISOString(),
          })
          .eq("id", existing.id)
          .eq("midwife_id", user.id)
          .eq("nurse_id", nurse.id)
          .eq("district_id", user.district_id)
          .select("id")
          .single();
      } else {
        result = await supabase
          .from("pregnancy_monitoring_access")
          .insert({
            midwife_id: user.id,
            nurse_id: nurse.id,
            district_id: user.district_id,
            is_active: true,
            granted_by: user.id,
            granted_at: new Date().toISOString(),
          })
          .select("id")
          .single();
      }
      if (result.error) throw result.error;
      if (!result.data?.id)
        throw new Error("Authorization change was not confirmed.");
      const audited = await recordPregnancyAudit(user, {
        action: shouldEnable ? "nurse_access_granted" : "nurse_access_revoked",
        entityType: "pregnancy_monitoring_access",
        entityId: result.data.id,
        details: {
          nurse_id: nurse.id,
          previous_access: Boolean(existing?.is_active),
          new_access: shouldEnable,
        },
      });
      if (!audited) notifyAuditFailure();
      await loadNursesAndAccess();
      alert(
        shouldEnable
          ? "Pregnancy-monitoring access granted."
          : "Pregnancy-monitoring access revoked.",
      );
    } catch (error) {
      console.error("Error changing Nurse access:", error);
      setNurseAccessError(error.message || "Could not update Nurse access.");
    } finally {
      setAccessSavingId(null);
    }
  };

  const loadPregnancies = async (authorizationAlreadyChecked = false) => {
    try {
      setLoading(true);

      if (!navigator.onLine) {
        const cached = await getPregnancyCache(user, "pregnancies");
        setPregnancies(visiblePregnancies(cached));
        setOfflineNotice(
          cached
            ? "Showing cached pregnancy records."
            : "No cached records. Open this page online first.",
        );
        return;
      }
      // Midwives and Nurses have full monitoring permissions within their district.
      const role = String(user?.role || "").toLowerCase();
      const isMidwife = role === "midwife";
      const isNurse = role === "nurse";

      if (!user?.id || (!isMidwife && !isNurse)) {
        setPregnancies([]);
        console.error(
          "Access denied: a valid Midwife or Nurse session is required.",
        );
        return;
      }

      if (isNurse && !authorizationAlreadyChecked && !hasNurseAuthorization) {
        setPregnancies([]);
        return;
      }

      // District-wide monitoring for both Midwife and authorized Nurse.
      // Barangay is a fallback only when the Midwife has no district.
      const barangayId = isMidwife ? user.barangay_id : null;
      const districtId = user.district_id;

      if (!districtId && !barangayId) {
        setPregnancies([]);
        console.warn(
          `This ${isNurse ? "Nurse" : "Midwife"} has no assigned district${isNurse ? "" : " or barangay"}. Assign a location to display pregnancy records.`,
        );
        return;
      }

      const { data: pregnancyData, error: pregnancyError } = await supabase
        .from("pregnant_women")
        .select("*")
        .eq("is_archived", false)
        .order("created_at", { ascending: false });

      if (pregnancyError) throw pregnancyError;

      if (!pregnancyData?.length) {
        setPregnancies([]);
        await setPregnancyCache(user, "pregnancies", []);
        return;
      }

      const residentIds = [
        ...new Set(
          pregnancyData.map((item) => item.resident_id).filter(Boolean),
        ),
      ];

      if (!residentIds.length) {
        setPregnancies([]);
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

      /*
       * Match Midwife Dashboard notification scope: district first.
       * An authorized Nurse remains strictly district-scoped.
       */
      if (districtId != null) {
        combined = combined.filter((pregnancy) => {
          const residentDistrictId =
            pregnancy.resident?.households?.local_areas?.barangays?.district_id;
          return (
            residentDistrictId != null &&
            String(residentDistrictId) === String(districtId)
          );
        });
      } else if (isMidwife && barangayId != null) {
        combined = combined.filter((pregnancy) => {
          const residentBarangayId =
            pregnancy.resident?.households?.local_areas?.barangays?.id;
          return (
            residentBarangayId != null &&
            String(residentBarangayId) === String(barangayId)
          );
        });
      } else {
        combined = [];
      }

      // Only fetch ANC data for pregnancies visible to this Midwife.
      const pregnancyIds = combined.map((item) => item.id).filter(Boolean);
      const latestAncMap = {};

      if (pregnancyIds.length > 0) {
        const { data: ancData, error: ancError } = await supabase
          .from("pregnant_woman_visits")
          .select(
            "id, pregnant_woman_id, visit_number, visit_date, next_visit_date",
          )
          .in("pregnant_woman_id", pregnancyIds)
          .order("visit_date", { ascending: false })
          .order("visit_number", { ascending: false })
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
        next_visit_date:
          latestAncMap[String(pregnancy.id)]?.next_visit_date || null,
      }));

      combined = visiblePregnancies(combined);
      setPregnancies(combined);
      await setPregnancyCache(user, "pregnancies", combined);
    } catch (error) {
      console.error("Error loading pregnancies:", error);
      const cached = user ? await getPregnancyCache(user, "pregnancies") : null;
      setPregnancies(visiblePregnancies(cached));
      setOfflineNotice(
        cached
          ? "Network unavailable; showing cached records."
          : error.message || "Failed to load pregnancy records.",
      );
    } finally {
      setLoading(false);
    }
  };

  const loadSmsLogs = useCallback(async () => {
    if (!user?.id || !navigator.onLine) return;
    setSmsLoading(true);
    setSmsError("");
    try {
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("Please sign in again to check SMS history.");
      const ids = pregnancies.map((pregnancy) => pregnancy.id).filter(Boolean);
      if (!ids.length) {
        setSmsLogs([]);
        return;
      }
      const logs = [];
      for (let offset = 0; offset < ids.length; offset += 500) {
        const { data, error } = await supabase.functions.invoke(
          "mchms-sms-history",
          {
            headers: { "x-mchms-session": token },
            body: { pregnancy_ids: ids.slice(offset, offset + 500) },
          },
        );
        if (error) throw error;
        if (!data?.success)
          throw new Error(data?.error || "Unable to load SMS history.");
        logs.push(...(data.logs || []));
      }
      setSmsLogs(logs);
    } catch (error) {
      console.error("SMS history error:", error);
      setSmsError(error?.message || "SMS status unavailable.");
    } finally {
      setSmsLoading(false);
    }
  }, [user?.id, pregnancies]);

  useEffect(() => {
    if (
      user?.id &&
      pregnancies.length &&
      navigator.onLine &&
      (user.role === "midwife" || hasNurseAuthorization)
    ) {
      loadSmsLogs();
    }
  }, [user?.id, user?.role, pregnancies, hasNurseAuthorization, loadSmsLogs]);

  const smsLogFor = useCallback(
    (pregnancy) => {
      const matches = smsLogs.filter(
        (log) =>
          log.anc_visit_id != null &&
          String(log.anc_visit_id) === String(pregnancy.latest_anc_visit?.id) &&
          String(log.pregnant_woman_id) === String(pregnancy.id) &&
          String(log.scheduled_date).slice(0, 10) ===
            String(pregnancy.next_visit_date).slice(0, 10),
      );
      return (
        matches.find((log) => String(log.status).toLowerCase() === "sent") ||
        matches.find(
          (log) =>
            String(log.anc_visit_id) === String(pregnancy.latest_anc_visit?.id),
        ) ||
        matches[0] ||
        null
      );
    },
    [smsLogs],
  );

  const submitManualSms = async () => {
    if (!MIDWIFE_ANC_SMS_ENABLED) return;
    if (!smsTarget || smsSending || user?.role !== "midwife") return;
    setSmsSending(true);
    setSmsFeedback("");
    setSmsSuccess("");
    try {
      if (!navigator.onLine)
        throw new Error("An internet connection is required to send SMS.");
      await verifyMonitorable(smsTarget.id);
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token)
        throw new Error("Please sign in again to send SMS reminders.");
      const { data, error } = await supabase.functions.invoke(
        "send-missed-anc-sms-manual",
        {
          headers: { "x-mchms-session": token },
          body: { pregnancy_id: smsTarget.id },
        },
      );
      if (error) throw error;
      if (!data?.success || data?.sent !== 1) {
        throw new Error(
          data?.message ||
            "SMS was not sent. Please check the reminder status.",
        );
      }
      setSmsSuccess(
        `SMS reminder submitted for ${fullName(smsTarget.resident)}. Delivery to the recipient is not yet confirmed.`,
      );
      setSmsLogs((previous) => [
        {
          pregnant_woman_id: smsTarget.id,
          anc_visit_id: smsTarget.latest_anc_visit?.id,
          scheduled_date: smsTarget.next_visit_date,
          status: "sent",
          created_at: new Date().toISOString(),
        },
        ...previous,
      ]);
      setSmsTarget(null);
      await loadSmsLogs();
    } catch (error) {
      setSmsFeedback(error?.message || "Unable to submit SMS reminder.");
    } finally {
      setSmsSending(false);
    }
  };

  const filteredPregnancies = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const scoped = pregnancies.filter(
      (p) =>
        phase === "all" ||
        (phase === "postpartum" ? postpartumEligible(p) : !pregnancyClosed(p)),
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
    try {
      if (!monitorable(pregnancy))
        throw new Error("Pregnancy is archived or unavailable.");
      if (navigator.onLine) await verifyMonitorable(pregnancy.id);
      setSelectedPregnancy(pregnancy);
      setLoadingDetails(true);

      if (!navigator.onLine) {
        const cached = await getPregnancyCache(user, `details:${pregnancy.id}`);
        if (!cached)
          throw new Error(
            "No cached visits for this pregnancy. Open it online first.",
          );
        setHomeVisits(cached.homeVisits);
        setAncVisits(cached.ancVisits);
        setReferrals(cached.referrals);
        setOfflineNotice(
          "Showing cached visits. Unsynced edits are listed under Pending Changes.",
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
      setReferrals(referralResult.data || []);
      await setPregnancyCache(user, `details:${pregnancy.id}`, {
        homeVisits: homeResult.data || [],
        ancVisits: ancResult.data || [],
        referrals: referralResult.data || [],
      });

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
     DRAFT RESTORE / AUTO-SAVE
  ========================================================= */

  // Keep the current form in a ref so closing immediately after typing
  // cannot lose changes while the 500ms debounce is still pending.
  const draftRef = useRef(null);
  const draftOpenToken = useRef(0);
  useEffect(() => {
    if (
      loading ||
      !selectedPregnancy ||
      pregnancies.some((p) => String(p.id) === String(selectedPregnancy.id))
    )
      return;
    const snapshot = draftRef.current;
    if (snapshot && user)
      void savePregnancyDraft(user, snapshot.key, snapshot.data).catch(
        console.error,
      );
    ++draftOpenToken.current;
    draftRef.current = null;
    setDraftReady(false);
    setActiveDraftKey(null);
    setAncModal(false);
    setReferralModal(false);
    setOutcomeModal(false);
    setSmsTarget(null);
    setSelectedPregnancy(null);
    setHomeVisits([]);
    setAncVisits([]);
    setReferrals([]);
    setOfflineNotice(
      "Selected pregnancy is no longer available for monitoring.",
    );
  }, [pregnancies, selectedPregnancy, loading, user]);

  const prepareDraft = async (key, initialData, formLabel, applyData) => {
    const token = ++draftOpenToken.current;
    setDraftReady(false);
    setDraftStatus("Checking saved draft...");
    let restoredData = initialData;
    try {
      const savedDraft = await readPregnancyDraft(key);
      if (token !== draftOpenToken.current) return;
      if (savedDraft) {
        const savedAt = formatDraftTime(savedDraft.savedAt);
        if (
          window.confirm(
            `An unfinished ${formLabel} draft was found${savedAt ? ` (last saved ${savedAt})` : ""}.\\n\\nRestore it?`,
          )
        ) {
          restoredData = { ...initialData, ...savedDraft.data };
          setDraftStatus("Draft restored");
        } else {
          await deletePregnancyDraft(key);
          setDraftStatus("Draft will save automatically");
        }
      } else {
        setDraftStatus("Draft will save automatically");
      }
      if (token !== draftOpenToken.current) return;
      draftRef.current = { key, data: restoredData };
      setActiveDraftKey(key);
      applyData(restoredData);
      setDraftReady(true);
    } catch (error) {
      console.error("Unable to restore draft:", error);
      if (token !== draftOpenToken.current) return;
      draftRef.current = { key, data: initialData };
      setActiveDraftKey(key);
      applyData(initialData);
      setDraftReady(true);
      setDraftStatus("Draft storage unavailable");
    }
  };

  const discardActiveDraft = async () => {
    if (!activeDraftKey) return;
    if (
      !window.confirm("Discard this unfinished draft? This cannot be undone.")
    )
      return;
    ++draftOpenToken.current;
    const key = activeDraftKey;
    draftRef.current = null;
    setActiveDraftKey(null);
    setDraftReady(false);
    setDraftStatus("Draft discarded");
    try {
      await deletePregnancyDraft(key);
    } catch (error) {
      console.error("Unable to delete draft:", error);
      setDraftStatus("Could not delete draft");
    }
  };

  useEffect(() => {
    if (!draftReady || !activeDraftKey || !user?.id) return undefined;
    let formData;
    if (ancModal && activeDraftKey.includes(":anc:")) {
      formData = ancForm;
    } else if (referralModal && activeDraftKey.includes(":referral:")) {
      formData = { status: referralStatus, notes: referralNotes };
    } else if (outcomeModal && activeDraftKey.includes(":outcome:")) {
      formData = outcomeForm;
    } else {
      return undefined;
    }

    const key = activeDraftKey;
    draftRef.current = { key, data: formData };
    setDraftStatus("Saving draft...");
    const timer = window.setTimeout(async () => {
      if (draftRef.current?.key !== key) return;
      try {
        await savePregnancyDraft(user, key, formData);
        if (draftRef.current?.key === key) {
          setDraftStatus(`Draft saved at ${new Date().toLocaleTimeString()}`);
        }
      } catch (error) {
        console.error("Unable to autosave:", error);
        setDraftStatus("Draft could not be saved");
      }
    }, DRAFT_SAVE_DELAY);
    return () => window.clearTimeout(timer);
  }, [
    ancForm,
    ancModal,
    referralModal,
    referralStatus,
    referralNotes,
    outcomeModal,
    outcomeForm,
    activeDraftKey,
    draftReady,
    user,
  ]);

  const closeDraftModal = async (kind) => {
    const snapshot = draftRef.current;
    if (snapshot && user) {
      try {
        await savePregnancyDraft(user, snapshot.key, snapshot.data);
      } catch (error) {
        console.error("Unable to save draft on close:", error);
        alert("The unfinished draft could not be saved. Please try again.");
        return;
      }
    }
    ++draftOpenToken.current;
    draftRef.current = null;
    setDraftReady(false);
    setActiveDraftKey(null);
    setDraftStatus("");
    if (kind === "anc") setAncModal(false);
    if (kind === "referral") setReferralModal(false);
    if (kind === "outcome") setOutcomeModal(false);
  };

  const clearSavedDraft = async () => {
    const key = activeDraftKey;
    ++draftOpenToken.current;
    draftRef.current = null;
    setDraftReady(false);
    setActiveDraftKey(null);
    setDraftStatus("");
    if (key) {
      try {
        await deletePregnancyDraft(key);
      } catch (error) {
        console.error("Unable to clear saved draft:", error);
      }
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

  const openAddAnc = (row) => {
    if (!monitorable(selectedPregnancy)) return;
    if (!row?.vitals || user?.role !== "midwife" || !navigator.onLine) return;
    setIntake(row);
    if (pregnancyClosed(selectedPregnancy)) return;
    const visitDate = row.visit_date;
    const gestationalAge = calculateGestationalAge(
      selectedPregnancy?.lmp,
      visitDate,
    );

    setEditingAnc(null);
    const initialForm = {
      ...emptyAncForm,
      ...row.vitals,
      visit_number: getNextVisitNumber(),
      visit_date: visitDate,
      gestational_age_weeks:
        gestationalAge && gestationalAge.totalDays >= 0
          ? String(gestationalAge.weeks)
          : "",
    };
    const key = pregnancyDraftKey(
      user,
      selectedPregnancy?.id,
      "anc",
      `intake-${row.id}`,
    );
    prepareDraft(key, initialForm, "ANC visit", setAncForm);
    setAncModal(true);
  };

  const openEditAnc = async (visit) => {
    if (!monitorable(selectedPregnancy)) return;
    setIntake(null);
    setEditingAnc(visit);

    const form = { ...emptyAncForm };

    Object.keys(form).forEach((key) => {
      if (
        !assessmentFieldNames.has(key) &&
        !maternalAssessmentFieldNames.has(key) &&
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
      if (!form[field] && visit[field]) form[field] = visit[field];
    });

    // Load the structured FHSIS B1 assessment linked to this ANC visit.
    if (navigator.onLine) {
      const { data: maternalAssessment, error } = await supabase
        .from("maternal_assessments")
        .select("*")
        .eq("pregnant_woman_visit_id", visit.id)
        .maybeSingle();

      if (error) {
        console.error("Unable to load maternal assessment:", error);
        alert(
          "The ANC visit loaded, but its FHSIS maternal assessment could not be retrieved: " +
            error.message,
        );
      } else if (maternalAssessment) {
        form.maternal_assessment_id = maternalAssessment.id;
        form.height_cm = maternalAssessment.height_cm ?? "";
        form.bmi = maternalAssessment.bmi ?? "";
        form.bmi_category = maternalAssessment.bmi_category ?? "";
        form.td_dose_number = maternalAssessment.td_dose_number ?? "";
        form.td_dose_date = maternalAssessment.td_dose_date ?? "";
        form.iron_folate_given =
          maternalAssessment.iron_folic_acid_given ?? form.iron_folate_given;
        form.iron_folic_acid_tablets =
          maternalAssessment.iron_folic_acid_tablets ?? "";
        form.calcium_given = maternalAssessment.calcium_given ?? false;
        form.calcium_tablets = maternalAssessment.calcium_tablets ?? "";
        form.iodine_supplement_given =
          maternalAssessment.iodine_supplement_given ?? false;
        form.deworming_given = maternalAssessment.deworming_given ?? false;
        form.deworming_date = maternalAssessment.deworming_date ?? "";
        form.deworming_medicine = maternalAssessment.deworming_medicine ?? "";
        form.syphilis_screening_status =
          maternalAssessment.syphilis_screening_status ?? "";
        form.syphilis_screening_date =
          maternalAssessment.syphilis_screening_date ?? "";
        form.hepatitis_b_screening_status =
          maternalAssessment.hepatitis_b_screening_status ?? "";
        form.hepatitis_b_screening_date =
          maternalAssessment.hepatitis_b_screening_date ?? "";
        form.hiv_screening_status =
          maternalAssessment.hiv_screening_status ?? "";
        form.hiv_screening_date = maternalAssessment.hiv_screening_date ?? "";
        form.cbc_done = maternalAssessment.cbc_done ?? false;
        form.cbc_date = maternalAssessment.cbc_date ?? "";
        form.hemoglobin =
          maternalAssessment.hemoglobin_g_dl ?? form.hemoglobin ?? "";
        form.anemia_status = maternalAssessment.anemia_status ?? "";
        form.gestational_diabetes_screened =
          maternalAssessment.gestational_diabetes_screened ?? false;
        form.gestational_diabetes_screening_date =
          maternalAssessment.gestational_diabetes_screening_date ?? "";
        form.gestational_diabetes_result =
          maternalAssessment.gestational_diabetes_result ?? "";
      }
    }

    // Recalculate from the pregnancy's LMP and this visit's date.
    const gestationalAge = calculateGestationalAge(
      selectedPregnancy?.lmp,
      form.visit_date,
    );
    form.gestational_age_weeks =
      gestationalAge && gestationalAge.totalDays >= 0
        ? String(gestationalAge.weeks)
        : "";

    const key = pregnancyDraftKey(user, selectedPregnancy?.id, "anc", visit.id);
    prepareDraft(key, form, "ANC visit", setAncForm);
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

      if (field === "height_cm" || field === "weight_kg") {
        const height = Number(next.height_cm);
        const weight = Number(next.weight_kg);
        if (
          Number.isFinite(height) &&
          height > 0 &&
          Number.isFinite(weight) &&
          weight > 0
        ) {
          next.bmi = (weight / (height / 100) ** 2).toFixed(2);
          next.bmi_category = getBmiCategory(next.bmi);
        } else {
          next.bmi = "";
          next.bmi_category = "";
        }
      }

      return next;
    });
  };

  const queueClinicalOffline = async (
    table,
    method,
    pregnancyId,
    rowId,
    payload,
    label,
  ) => {
    if (!monitorable(selectedPregnancy))
      throw new Error("Pregnancy is archived or unavailable.");
    await queuePregnancyChange(user, {
      table,
      method,
      pregnancyId,
      rowId,
      payload,
      label,
    });
    await refreshPending();
    setOfflineNotice(`${label} saved on this device. Sync when connected.`);
  };

  /* =========================================================
     SAVE ANC — ALL ASSESSMENT NOTES GO INTO ONE COLUMN
  ========================================================= */

  const saveAnc = async (event) => {
    event.preventDefault();
    if (!monitorable(selectedPregnancy)) return;
    if (
      !editingAnc &&
      (pregnancyClosed(selectedPregnancy) ||
        !intake ||
        !navigator.onLine ||
        user?.role !== "midwife")
    )
      return;
    if (
      ancForm.next_visit_date &&
      ancForm.next_visit_date <= ancForm.visit_date
    ) {
      alert("Next appointment must be after the visit date.");
      return;
    }

    try {
      if (!monitorable(selectedPregnancy))
        throw new Error("Pregnancy is archived or unavailable.");
      if (navigator.onLine) await verifyMonitorable(selectedPregnancy.id);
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
          maternalAssessmentFieldNames.has(field)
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
        if (intake) throw new Error("Connect to complete the ANC handoff.");
        await queueClinicalOffline(
          "pregnant_woman_visits",
          editingAnc ? "update" : "insert",
          selectedPregnancy.id,
          editingAnc?.id ?? null,
          payload,
          editingAnc ? "Update ANC visit" : "Add ANC visit",
        );

        if (editingAnc) {
          const maternalPayload = buildMaternalAssessmentPayload(
            ancForm,
            selectedPregnancy.id,
            editingAnc.id,
            user?.id,
          );
          if (maternalPayload) {
            await queueClinicalOffline(
              "maternal_assessments",
              ancForm.maternal_assessment_id ? "update" : "insert",
              selectedPregnancy.id,
              ancForm.maternal_assessment_id ?? null,
              maternalPayload,
              "Save FHSIS B1 maternal assessment",
            );
          }
        }
        await clearSavedDraft();
        setAncModal(false);
        setEditingAnc(null);
        return;
      }
      let result;

      if (editingAnc) {
        result = await supabase
          .from("pregnant_woman_visits")
          .update(payload)
          .eq("id", editingAnc.id)
          .select("id")
          .single();
      } else {
        result = await supabase.rpc("mchms_anc_intake_complete", {
          p_token: sessionStorage.getItem("mchms_session_token"),
          p_pregnancy_id: selectedPregnancy.id,
          p_intake_id: intake.id,
          p_data: payload,
        });
      }

      if (result.error) throw result.error;
      if (!result.data?.id) throw new Error("ANC save was not confirmed.");

      const savedVisitId = result.data.id;
      const maternalPayload = buildMaternalAssessmentPayload(
        ancForm,
        selectedPregnancy.id,
        savedVisitId,
        user?.id,
      );

      let maternalAssessmentSaveWarning = "";
      if (maternalPayload) {
        try {
          let existingAssessmentId = ancForm.maternal_assessment_id;

          if (!existingAssessmentId) {
            const { data: existingAssessment, error: lookupError } =
              await supabase
                .from("maternal_assessments")
                .select("id")
                .eq("pregnant_woman_visit_id", savedVisitId)
                .maybeSingle();

            if (lookupError) throw lookupError;
            existingAssessmentId = existingAssessment?.id ?? null;
          }

          let maternalResult;
          if (existingAssessmentId) {
            maternalResult = await supabase
              .from("maternal_assessments")
              .update(maternalPayload)
              .eq("id", existingAssessmentId)
              .select("id")
              .single();
          } else {
            maternalResult = await supabase
              .from("maternal_assessments")
              .insert(maternalPayload)
              .select("id")
              .single();
          }

          if (maternalResult.error) throw maternalResult.error;
          if (!maternalResult.data?.id) {
            throw new Error("Maternal assessment save was not confirmed.");
          }
        } catch (maternalError) {
          console.error(
            "FHSIS B1 maternal assessment save failed:",
            maternalError,
          );
          maternalAssessmentSaveWarning =
            " The ANC visit was saved, but the FHSIS B1 maternal assessment could not be saved. Please edit this ANC visit and save the maternal assessment again. " +
            (maternalError.message || "");
        }
      }

      const audited = await recordPregnancyAudit(user, {
        action: editingAnc ? "anc_visit_updated" : "anc_visit_created",
        entityType: "pregnant_woman_visits",
        entityId: result.data.id,
        details: {
          pregnant_woman_id: selectedPregnancy.id,
          visit_number: Number(payload.visit_number),
          changed_fields: editingAnc
            ? Object.keys(payload).filter(
                (field) =>
                  field !== "pregnant_woman_id" &&
                  String(editingAnc[field] ?? "") !==
                    String(payload[field] ?? ""),
              )
            : undefined,
        },
      });
      if (!audited) notifyAuditFailure();

      await clearSavedDraft();
      setIntake(null);
      setIntakeRefresh((n) => n + 1);
      setAncModal(false);
      setEditingAnc(null);

      await openPregnancy(selectedPregnancy);
      await loadPregnancies();

      alert(
        (editingAnc
          ? "ANC visit updated successfully."
          : "ANC visit added successfully.") + maternalAssessmentSaveWarning,
      );
    } catch (error) {
      console.error("Error saving ANC:", error);
      alert(error.message || "Failed to save ANC visit.");
    } finally {
      setSaving(false);
    }
  };

  const deleteAncLock = useRef(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteMode, setDeleteMode] = useState("assessment_only");
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const deleteAnc = (visit) => {
    if (
      user?.role !== "midwife" ||
      saving ||
      syncing ||
      !navigator.onLine ||
      !monitorable(selectedPregnancy)
    )
      return;
    setDeleteTarget({ visit, pregnancy: selectedPregnancy });
    setDeleteMode("assessment_only");
    setDeleteReason("");
    setDeleteConfirmation("");
    setDeleteError("");
  };
  const executeAncDelete = async () => {
    if (
      !deleteTarget ||
      deleteAncLock.current ||
      saving ||
      syncing ||
      !navigator.onLine ||
      user?.role !== "midwife" ||
      deleteConfirmation !== "DELETE" ||
      deleteReason.trim().length < 10 ||
      deleteReason.trim().length > 500
    )
      return;
    const { visit, pregnancy } = deleteTarget;
    deleteAncLock.current = true;
    setSaving(true);
    setDeleteError("");
    let deleted = false;
    try {
      await verifyMonitorable(pregnancy.id);
      if (
        (await pendingPregnancyChanges(user)).some(
          (item) => String(item.pregnancyId) === String(pregnancy.id),
        )
      )
        throw new Error("Synchronize pending changes first.");
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("Please sign in again.");
      const { data, error } = await supabase.rpc("mchms_anc_delete", {
        p_token: token,
        p_pregnancy_id: pregnancy.id,
        p_visit_id: visit.id,
        p_mode: deleteMode,
        p_reason: deleteReason.trim(),
        p_confirmation: deleteConfirmation,
      });
      if (error) throw error;
      if (!data?.success)
        throw new Error("Deletion not confirmed. Refresh before retrying.");
      deleted = true;
      setDeleteTarget(null);
      setAncVisits((previous) =>
        previous.filter((row) => String(row.id) !== String(visit.id)),
      );
      setIntakeRefresh((value) => value + 1);
      await openPregnancy(pregnancy);
      await loadPregnancies();
      alert("ANC visit deleted. SMS history retained.");
    } catch (error) {
      if (deleted)
        alert("Deletion completed. Refresh the page to update records.");
      else
        setDeleteError(
          error.code === "23503"
            ? "Related records prevent deletion. Contact IT."
            : error.message ||
                "Deletion not confirmed. Refresh before retrying.",
        );
    } finally {
      deleteAncLock.current = false;
      setSaving(false);
    }
  };

  /* =========================================================
     REFERRAL REVIEW
  ========================================================= */

  const openReferral = (referral) => {
    if (!monitorable(selectedPregnancy)) return;
    setSelectedReferral(referral);
    const initialData = {
      status: referral.status || "pending",
      notes: referral.midwife_notes || "",
    };
    const key = pregnancyDraftKey(
      user,
      selectedPregnancy?.id,
      "referral",
      referral.id,
    );
    setReferralModal(true);
    prepareDraft(key, initialData, "referral review", (restored) => {
      setReferralStatus(restored.status || "pending");
      setReferralNotes(restored.notes || "");
    });
  };

  const saveReferralReview = async (event) => {
    event.preventDefault();
    if (!selectedReferral) return;

    try {
      if (!monitorable(selectedPregnancy))
        throw new Error("Pregnancy is archived or unavailable.");
      if (navigator.onLine) await verifyMonitorable(selectedPregnancy.id);
      setSaving(true);

      if (!navigator.onLine) {
        await queueClinicalOffline(
          "pregnancy_referrals",
          "update",
          selectedPregnancy.id,
          selectedReferral.id,
          {
            status: referralStatus,
            midwife_notes: referralNotes || null,
            reviewed_by: user?.id,
            reviewed_at: new Date().toISOString(),
          },
          "Referral review",
        );
        await clearSavedDraft();
        setReferralModal(false);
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
        .eq("id", selectedReferral.id)
        .select("id")
        .single();

      if (error) throw error;
      const audited = await recordPregnancyAudit(user, {
        action: "pregnancy_referral_reviewed",
        entityType: "pregnancy_referrals",
        entityId: selectedReferral.id,
        details: {
          pregnant_woman_id: selectedPregnancy?.id,
          previous_status: selectedReferral.status,
          new_status: referralStatus,
          notes_updated:
            String(selectedReferral.midwife_notes ?? "") !==
            String(referralNotes ?? ""),
        },
      });
      if (!audited) notifyAuditFailure();

      await clearSavedDraft();
      setReferralModal(false);
      await openPregnancy(selectedPregnancy);

      alert("Referral updated successfully.");
    } catch (error) {
      console.error(error);
      alert(error.message || "Failed to update referral.");
    } finally {
      setSaving(false);
    }
  };

  /* =========================================================
     SAVE PREGNANCY OUTCOME
  ========================================================= */

  const openOutcomeModal = async () => {
    if (!monitorable(selectedPregnancy)) return;
    const legacyOutcome = String(selectedPregnancy.pregnancy_outcome || "")
      .toLowerCase()
      .replace(/[ -]+/g, "_");
    const normalizedOutcome =
      {
        live_birth: "live_birth",
        livebirth: "live_birth",
        liveborn: "live_birth",
        stillborn: "stillbirth",
        stillbirth: "stillbirth",
        miscarriage: "miscarriage",
        abortion: "abortion",
        ectopic: "ectopic",
        other: "other",
        unknown: "unknown",
      }[legacyOutcome] || "";
    const initialForm = {
      status: selectedPregnancy.status || "active",
      pregnancy_outcome: normalizedOutcome,
      birth_status: selectedPregnancy.birth_status || "",
      date_of_delivery: selectedPregnancy.date_of_delivery || "",
      place_of_delivery: selectedPregnancy.place_of_delivery || "",
      facility_name: selectedPregnancy.facility_name || "",
      attended_by: selectedPregnancy.attended_by || "",
      maternal_delivery_id: null,
      delivery_setting: "",
      facility_sector: "",
      delivery_attendant: selectedPregnancy.attended_by || "",
      attendant_category: "",
      mode_of_delivery: "",
      delivery_gestational_age_weeks: "",
      delivery_complications: "",
      delivery_remarks: "",
      birth_outcomes: [],
    };

    // Load B2 delivery and newborn records before opening the editor.
    if (navigator.onLine) {
      try {
        const { data: delivery, error: deliveryError } = await supabase
          .from("maternal_deliveries")
          .select("*")
          .eq("pregnant_woman_id", selectedPregnancy.id)
          .maybeSingle();
        if (deliveryError) throw deliveryError;
        if (delivery) {
          Object.assign(initialForm, {
            maternal_delivery_id: delivery.id,
            date_of_delivery:
              delivery.delivery_date || initialForm.date_of_delivery,
            place_of_delivery:
              delivery.place_of_delivery || initialForm.place_of_delivery,
            facility_name: delivery.facility_name || initialForm.facility_name,
            delivery_setting: delivery.delivery_setting || "",
            facility_sector: delivery.facility_sector || "",
            delivery_attendant:
              delivery.delivery_attendant || initialForm.attended_by,
            attendant_category: delivery.attendant_category || "",
            mode_of_delivery: delivery.mode_of_delivery || "",
            delivery_gestational_age_weeks:
              delivery.gestational_age_weeks ?? "",
            pregnancy_outcome:
              delivery.pregnancy_outcome || initialForm.pregnancy_outcome,
            delivery_complications: delivery.complications || "",
            delivery_remarks: delivery.remarks || "",
          });
          const { data: babies, error: babiesError } = await supabase
            .from("maternal_birth_outcomes")
            .select("*")
            .eq("maternal_delivery_id", delivery.id)
            .order("birth_order", { ascending: true });
          if (babiesError) throw babiesError;
          initialForm.birth_outcomes = (babies || []).map((baby) => ({
            id: baby.id,
            child_health_record_id: baby.child_health_record_id ?? "",
            birth_order: baby.birth_order ?? "",
            outcome: baby.outcome || "liveborn",
            sex: baby.sex || "",
            birth_weight_kg: baby.birth_weight_kg ?? "",
            gestational_age_weeks: baby.gestational_age_weeks ?? "",
            term_status: baby.term_status || "",
            newborn_status: baby.newborn_status || "",
            remarks: baby.remarks || "",
          }));
        }
      } catch (error) {
        console.error("Unable to load FHSIS B2 delivery details:", error);
        alert(
          "The pregnancy outcome editor could not load the saved FHSIS delivery details: " +
            error.message,
        );
        return;
      }
    }

    const key = pregnancyDraftKey(
      user,
      selectedPregnancy.id,
      "outcome",
      "current",
    );
    prepareDraft(key, initialForm, "pregnancy outcome", setOutcomeForm);
    setOutcomeModal(true);
  };

  const saveOutcome = async (event) => {
    event.preventDefault();
    if (!monitorable(selectedPregnancy)) return;
    const closed = pregnancyClosed(outcomeForm);
    if (
      closed &&
      (!outcomeForm.date_of_delivery || outcomeForm.date_of_delivery > today())
    ) {
      alert("Enter a valid pregnancy completion date.");
      return;
    }
    if (closed && !navigator.onLine) {
      alert(
        "Connect to the internet to save FHSIS B2 delivery and newborn records. Your existing offline pregnancy-status workflow is still available for non-delivery status changes.",
      );
      return;
    }

    try {
      if (!monitorable(selectedPregnancy))
        throw new Error("Pregnancy is archived or unavailable.");
      if (navigator.onLine) await verifyMonitorable(selectedPregnancy.id);
      setSaving(true);

      const legacyPayload = {
        status: outcomeForm.status,
        pregnancy_outcome: outcomeForm.pregnancy_outcome || null,
        birth_status: outcomeForm.birth_status || null,
        date_of_delivery: outcomeForm.date_of_delivery || null,
        place_of_delivery: outcomeForm.place_of_delivery || null,
        facility_name: outcomeForm.facility_name || null,
        attended_by:
          outcomeForm.delivery_attendant || outcomeForm.attended_by || null,
      };

      if (!navigator.onLine) {
        await queueClinicalOffline(
          "pregnant_women",
          "update",
          selectedPregnancy.id,
          selectedPregnancy.id,
          legacyPayload,
          "Pregnancy outcome",
        );
        await clearSavedDraft();
        setOutcomeModal(false);
        return;
      }

      let deliveryId = outcomeForm.maternal_delivery_id;
      if (closed) {
        const outcomeMap = {
          live_birth: "live_birth",
          liveborn: "live_birth",
          stillbirth: "stillbirth",
          stillborn: "stillbirth",
          miscarriage: "miscarriage",
          abortion: "abortion",
          ectopic: "ectopic",
          other: "other",
          unknown: "unknown",
        };
        const rawOutcome = String(outcomeForm.pregnancy_outcome || "")
          .toLowerCase()
          .replace(/[ -]+/g, "_");
        const deliveryPayload = {
          pregnant_woman_id: selectedPregnancy.id,
          delivery_date: outcomeForm.date_of_delivery,
          place_of_delivery: outcomeForm.place_of_delivery || null,
          delivery_setting: outcomeForm.delivery_setting || null,
          facility_sector: outcomeForm.facility_sector || null,
          facility_name: outcomeForm.facility_name || null,
          delivery_attendant:
            outcomeForm.delivery_attendant || outcomeForm.attended_by || null,
          attendant_category: outcomeForm.attendant_category || null,
          mode_of_delivery: outcomeForm.mode_of_delivery || null,
          gestational_age_weeks:
            outcomeForm.delivery_gestational_age_weeks === ""
              ? null
              : Number(outcomeForm.delivery_gestational_age_weeks),
          pregnancy_outcome:
            outcomeMap[rawOutcome] ||
            (outcomeForm.status === "delivered"
              ? "live_birth"
              : outcomeForm.status === "stillbirth"
                ? "stillbirth"
                : outcomeForm.status === "miscarriage"
                  ? "miscarriage"
                  : "unknown"),
          complications: outcomeForm.delivery_complications || null,
          remarks: outcomeForm.delivery_remarks || null,
          recorded_by: user?.id || null,
          updated_at: new Date().toISOString(),
        };
        const { data: delivery, error: deliveryError } = await supabase
          .from("maternal_deliveries")
          .upsert(deliveryPayload, { onConflict: "pregnant_woman_id" })
          .select("id")
          .single();
        if (deliveryError) throw deliveryError;
        deliveryId = delivery.id;

        const existingBabyIds = (outcomeForm.birth_outcomes || [])
          .map((baby) => baby.id)
          .filter(Boolean);
        const { data: currentBabies, error: currentBabiesError } =
          await supabase
            .from("maternal_birth_outcomes")
            .select("id")
            .eq("maternal_delivery_id", deliveryId);
        if (currentBabiesError) throw currentBabiesError;
        const removedBabyIds = (currentBabies || [])
          .map((baby) => baby.id)
          .filter((id) => !existingBabyIds.includes(id));
        if (removedBabyIds.length) {
          const { error: deleteBabiesError } = await supabase
            .from("maternal_birth_outcomes")
            .delete()
            .in("id", removedBabyIds);
          if (deleteBabiesError) throw deleteBabiesError;
        }

        for (const [index, baby] of (
          outcomeForm.birth_outcomes || []
        ).entries()) {
          const babyPayload = {
            maternal_delivery_id: deliveryId,
            child_health_record_id:
              baby.child_health_record_id === ""
                ? null
                : Number(baby.child_health_record_id),
            birth_order: index + 1,
            outcome: baby.outcome || "liveborn",
            sex: baby.sex || null,
            birth_weight_kg:
              baby.birth_weight_kg === "" ? null : Number(baby.birth_weight_kg),
            gestational_age_weeks:
              baby.gestational_age_weeks === ""
                ? null
                : Number(baby.gestational_age_weeks),
            term_status: baby.term_status || null,
            newborn_status: baby.newborn_status || null,
            remarks: baby.remarks || null,
            recorded_by: user?.id || null,
            updated_at: new Date().toISOString(),
          };
          let babyResult;
          if (baby.id) {
            babyResult = await supabase
              .from("maternal_birth_outcomes")
              .update(babyPayload)
              .eq("id", baby.id)
              .eq("maternal_delivery_id", deliveryId);
          } else {
            babyResult = await supabase
              .from("maternal_birth_outcomes")
              .insert(babyPayload);
          }
          if (babyResult.error) throw babyResult.error;
        }
      }

      // Update the legacy pregnancy row only after all structured B2 records
      // have been saved, so a failed delivery/newborn save does not close the
      // pregnancy without its corresponding FHSIS records.
      const { error: pregnancyError } = await supabase
        .from("pregnant_women")
        .update(legacyPayload)
        .eq("id", selectedPregnancy.id)
        .eq("is_archived", false)
        .select("id")
        .single();
      if (pregnancyError) throw pregnancyError;

      const outcomeFields = [
        "status",
        "pregnancy_outcome",
        "birth_status",
        "date_of_delivery",
        "place_of_delivery",
        "facility_name",
        "attended_by",
      ];
      const audited = await recordPregnancyAudit(user, {
        action: "pregnancy_outcome_updated",
        entityType: "pregnant_women",
        entityId: selectedPregnancy.id,
        details: {
          previous_status: selectedPregnancy.status,
          new_status: outcomeForm.status,
          changed_fields: outcomeFields.filter(
            (field) =>
              String(selectedPregnancy[field] ?? "") !==
              String(legacyPayload[field] ?? ""),
          ),
          maternal_delivery_id: deliveryId || null,
          newborn_outcome_count: outcomeForm.birth_outcomes?.length || 0,
        },
      });
      if (!audited) notifyAuditFailure();

      await clearSavedDraft();
      setOutcomeModal(false);
      const updatedPregnancy = {
        ...selectedPregnancy,
        ...legacyPayload,
        attended_by: legacyPayload.attended_by,
      };
      setSelectedPregnancy(updatedPregnancy);
      await loadPregnancies();
      alert(
        closed
          ? "Pregnancy outcome, FHSIS B2 delivery, and newborn records saved successfully."
          : "Pregnancy outcome updated successfully.",
      );
    } catch (error) {
      console.error(error);
      alert(
        error.message || "Failed to save pregnancy outcome and FHSIS records.",
      );
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (status) => {
    if (!monitorable(selectedPregnancy)) return;

    try {
      if (!monitorable(selectedPregnancy))
        throw new Error("Pregnancy is archived or unavailable.");
      if (navigator.onLine) await verifyMonitorable(selectedPregnancy.id);
      if (!navigator.onLine) {
        await queueClinicalOffline(
          "pregnant_women",
          "update",
          selectedPregnancy.id,
          selectedPregnancy.id,
          { status },
          "Update pregnancy status",
        );
        setSelectedPregnancy((prev) => ({ ...prev, status }));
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
      if (selectedPregnancy.status !== status) {
        const audited = await recordPregnancyAudit(user, {
          action: "pregnancy_status_updated",
          entityType: "pregnant_women",
          entityId: selectedPregnancy.id,
          details: {
            previous_status: selectedPregnancy.status,
            new_status: status,
          },
        });
        if (!audited) notifyAuditFailure();
      }

      setSelectedPregnancy((prev) => ({ ...prev, status }));
      await loadPregnancies();

      setOutcomeForm((prev) => ({ ...prev, status }));
    } catch (error) {
      console.error(error);
      alert(error.message || "Failed to update status.");
    }
  };

  /* =========================================================
     RENDER
  ========================================================= */

  return (
    <DashboardLayout>
      {deleteTarget && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Delete ANC assessment"
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-xl font-bold">
              Delete ANC Visit #{deleteTarget.visit.visit_number}
            </h2>
            <p className="text-sm text-slate-600">
              SMS history is retained. Deletion cannot be undone.
            </p>
            <label className="block rounded-lg border p-3">
              <input
                type="radio"
                checked={deleteMode === "assessment_only"}
                onChange={() => setDeleteMode("assessment_only")}
                disabled={saving}
              />{" "}
              Delete ANC Assessment Only
              <p className="text-sm text-slate-500">
                Keep BHW vital signs and return the linked handoff to Pending.
              </p>
            </label>
            <label className="block rounded-lg border p-3">
              <input
                type="radio"
                checked={deleteMode === "both"}
                onChange={() => setDeleteMode("both")}
                disabled={saving}
              />{" "}
              Delete ANC Assessment and BHW Handoff
              <p className="text-sm text-red-700">
                Permanently remove both records.
              </p>
            </label>
            <label className="block text-sm">
              Reason (10–500 characters)
              <textarea
                className="block w-full rounded-lg border p-2"
                value={deleteReason}
                maxLength={500}
                onChange={(e) => setDeleteReason(e.target.value)}
                disabled={saving}
              />
            </label>
            <label className="block text-sm">
              Type DELETE to confirm
              <input
                className="block w-full rounded-lg border p-2"
                value={deleteConfirmation}
                onChange={(e) => setDeleteConfirmation(e.target.value)}
                disabled={saving}
              />
            </label>
            {deleteError && (
              <p role="alert" className="text-sm text-red-700">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <button
                className="rounded-lg border px-4 py-2"
                disabled={saving}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-50"
                disabled={
                  saving ||
                  syncing ||
                  !online ||
                  deleteConfirmation !== "DELETE" ||
                  deleteReason.trim().length < 10
                }
                onClick={executeAncDelete}
              >
                {saving ? "Deleting..." : "Confirm deletion"}
              </button>
            </div>
          </section>
        </div>
      )}

      {MIDWIFE_ANC_SMS_ENABLED && (smsSuccess || smsFeedback) && (
        <div
          className="fixed right-4 top-20 z-[190] w-[min(26rem,calc(100vw-2rem))]"
          role={smsFeedback ? "alert" : "status"}
        >
          <div
            className={`flex items-start gap-3 rounded-xl border p-4 shadow-lg ${smsFeedback ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800"}`}
          >
            {smsFeedback ? (
              <AlertTriangle size={20} />
            ) : (
              <CheckCircle2 size={20} />
            )}
            <p className="flex-1 text-sm font-medium">
              {smsFeedback || smsSuccess}
            </p>
            <button
              type="button"
              aria-label="Dismiss SMS notification"
              onClick={() => {
                setSmsSuccess("");
                setSmsFeedback("");
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
      {MIDWIFE_ANC_SMS_ENABLED && smsTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm SMS reminder"
        >
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-gray-900">
              Confirm SMS reminder
            </h3>
            <p className="mt-3 text-sm text-gray-600">
              Send an SMS reminder to{" "}
              <strong>{fullName(smsTarget.resident)}</strong> for the missed ANC
              check-up on{" "}
              <strong>{formatDate(smsTarget.next_visit_date)}</strong>?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={smsSending}
                onClick={() => setSmsTarget(null)}
                className="rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={smsSending}
                onClick={submitManualSms}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {smsSending ? "Sending..." : "Confirm send"}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">
            Pregnancy Monitoring
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Review pregnancy records, ANC visits, referrals, and pregnancy
            outcomes within your assigned service area. Nurses can provide full
            monitoring coverage across their assigned district when a Midwife is
            absent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-4 shadow-sm">
          <span
            className={`inline-flex items-center gap-2 text-sm ${online ? "text-green-700" : "text-amber-700"}`}
          >
            {online ? <Wifi size={16} /> : <WifiOff size={16} />}
            {online ? "Online" : "Offline"}
          </span>
          <button
            type="button"
            onClick={() => {
              refreshPending();
              setShowPendingChanges(true);
            }}
            className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800"
          >
            <Clock3 size={16} className="inline mr-1" /> View Pending Changes (
            {pendingItems.length})
          </button>
          <button
            type="button"
            onClick={syncNow}
            disabled={!online || syncing || !pendingItems.length}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <RefreshCw size={16} className="inline mr-1" />
            {syncing ? "Syncing..." : "Sync Now"}
          </button>
          {offlineNotice && (
            <p className="w-full text-sm text-amber-800">{offlineNotice}</p>
          )}
        </div>
        {showPendingChanges && (
          <Modal
            title="Pending Offline Changes"
            onClose={() => setShowPendingChanges(false)}
          >
            <div className="space-y-3 text-sm">
              {pendingItems.length ? (
                pendingItems.map((item) => (
                  <div key={item.id} className="rounded-lg border p-3">
                    <p className="font-semibold">
                      {item.label || `${item.method} ${item.table}`}
                    </p>
                    <p className="text-gray-500">
                      Pregnancy #{item.pregnancyId} ·{" "}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                    <p className="text-amber-700">Awaiting sync</p>
                  </div>
                ))
              ) : (
                <p>No queued clinical changes.</p>
              )}
              <p className="text-xs text-gray-500">
                Unfinished form drafts are separate from queued changes. Queued
                actions will be sent in order when you sync. Keep this browser's
                site data until synchronization completes.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={refreshPending}
                  className="rounded-lg border px-4 py-2"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowPendingChanges(false)}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </Modal>
        )}

        {String(user?.role || "").toLowerCase() === "midwife" && (
          <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
            <div className="flex flex-col gap-2 border-b p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-gray-800">
                  Nurse Pregnancy-Monitoring Authorization
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Grant or revoke district-wide access for Nurses assigned to
                  your district. Nurses cannot monitor pregnancy records until
                  you authorize them.
                </p>
              </div>
              <button
                type="button"
                onClick={loadNursesAndAccess}
                disabled={accessLoading}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {accessLoading ? "Refreshing..." : "Refresh Nurses"}
              </button>
            </div>
            {nurseAccessError && (
              <p className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {nurseAccessError}
              </p>
            )}
            {accessLoading ? (
              <p className="p-5 text-sm text-gray-500">Loading Nurses...</p>
            ) : nurses.length === 0 ? (
              <p className="p-5 text-sm text-gray-500">
                No Nurses are assigned to your district.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-5 py-3">Nurse</th>
                      <th className="px-5 py-3">Account</th>
                      <th className="px-5 py-3">Authorization</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {nurses.map((nurse) => {
                      const active = Boolean(nurse.pregnancy_access?.is_active);
                      const busy = accessSavingId === nurse.id;
                      return (
                        <tr key={nurse.id}>
                          <td className="px-5 py-3">
                            <p className="font-semibold text-gray-800">
                              {fullName(nurse)}
                            </p>
                            <p className="text-xs text-gray-500">
                              {nurse.email || nurse.username || "—"}
                            </p>
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${nurse.is_active === false ? "bg-gray-100 text-gray-500" : "bg-green-100 text-green-700"}`}
                            >
                              {nurse.is_active === false
                                ? "Inactive"
                                : "Active"}
                            </span>
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${active ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}
                            >
                              {active ? "Authorized" : "Not Authorized"}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              disabled={busy || nurse.is_active === false}
                              onClick={() => setNurseAccess(nurse, !active)}
                              className={`rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${active ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}
                            >
                              {busy
                                ? "Saving..."
                                : active
                                  ? "Revoke Access"
                                  : "Grant Access"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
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
                    Your Midwife has not granted permission to monitor pregnancy
                    records in this district. Contact your assigned Midwife.
                    This page remains unavailable until access is granted.
                  </p>
                  {nurseAccessError && (
                    <p className="mt-3 text-sm text-red-700">
                      {nurseAccessError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={checkNurseAuthorization}
                    className="mt-4 rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Check Authorization Again
                  </button>
                </div>
              </div>
            </section>
          )}

        {(String(user?.role || "").toLowerCase() !== "nurse" ||
          hasNurseAuthorization) && (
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
                <select
                  aria-label="Monitoring phase"
                  value={phase}
                  onChange={(e) => setPhase(e.target.value)}
                  className="rounded-lg border bg-white px-3 py-2 text-sm"
                >
                  <option value="all">All records</option>
                  <option value="prenatal">Prenatal</option>
                  <option value="postpartum">Postpartum</option>
                </select>
              </div>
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
                      <th className="px-5 py-4">Status</th>
                      <th className="px-5 py-4">SMS reminder</th>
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
                              <span
                                className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[pregnancy.status || "active"] || statusStyles.active}`}
                              >
                                {statusLabel(pregnancy.status || "active")}
                              </span>
                            </td>

                            <td className="px-5 py-4 text-xs">
                              {checkupStatus.key !== "missed" ? (
                                <span className="text-gray-400">
                                  Not overdue
                                </span>
                              ) : !online ? (
                                <span className="text-gray-500">
                                  Offline — status unavailable
                                </span>
                              ) : smsLoading ? (
                                <span className="text-gray-500">
                                  Checking SMS...
                                </span>
                              ) : smsError ? (
                                <span className="text-red-600">
                                  Status unavailable
                                </span>
                              ) : smsLogFor(pregnancy)?.status === "sent" ? (
                                <span className="font-semibold text-green-700">
                                  SMS sent
                                </span>
                              ) : smsLogFor(pregnancy) ? (
                                <span className="font-semibold text-amber-700">
                                  {String(
                                    smsLogFor(pregnancy).status || "Pending",
                                  ).replaceAll("_", " ")}
                                </span>
                              ) : (
                                <span className="font-semibold text-gray-500">
                                  Not sent
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-4 text-right">
                              {MIDWIFE_ANC_SMS_ENABLED &&
                                user?.role === "midwife" &&
                                checkupStatus.key === "missed" &&
                                online &&
                                !smsLoading &&
                                !smsError &&
                                !smsLogFor(pregnancy) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSmsFeedback("");
                                      setSmsSuccess("");
                                      setSmsTarget(pregnancy);
                                    }}
                                    className="mr-2 inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                                  >
                                    <Send size={13} /> Send SMS
                                  </button>
                                )}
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
      {selectedPregnancy &&
        (String(user?.role || "").toLowerCase() !== "nurse" ||
          hasNurseAuthorization) && (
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
                        selectedPregnancy.resident?.households
                          ?.household_code || "—"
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
                      onClick={openOutcomeModal}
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
                            ? openOutcomeModal()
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
                    user={user}
                    online={online}
                  />
                )}
                {pregnancyClosed(selectedPregnancy) &&
                  !postpartumEligible(selectedPregnancy) && (
                    <p className="rounded-lg bg-amber-50 p-4 text-sm">
                      Record the pregnancy completion date to enable postpartum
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
                  key={`${selectedPregnancy.id}:${intakeRefresh}`}
                  pregnancy={selectedPregnancy}
                  user={user}
                  online={online}
                  onAssess={openAddAnc}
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
                                {visit.weight_kg
                                  ? `${visit.weight_kg} kg`
                                  : "—"}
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
                                  <button
                                    onClick={() => deleteAnc(visit)}
                                    disabled={
                                      saving ||
                                      syncing ||
                                      !online ||
                                      user?.role !== "midwife"
                                    }
                                    className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                                    title="Delete ANC visit (online only)"
                                  >
                                    <Trash2 size={15} />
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
                        Referrals and notifications submitted for this
                        pregnancy.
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
      {ancModal && (
        <Modal
          title={
            editingAnc
              ? `Edit ANC Visit #${editingAnc.visit_number}`
              : "Add ANC Visit"
          }
          onClose={() => closeDraftModal("anc")}
          large
        >
          <form onSubmit={saveAnc} className="space-y-6">
            <DraftStatus status={draftStatus} onDiscard={discardActiveDraft} />
            <FormSection title="ANC Visit Information" icon={CalendarDays}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Visit Number"
                  type="number"
                  value={ancForm.visit_number}
                  onChange={(value) => handleAncChange("visit_number", value)}
                  required
                />
                <FormInput
                  label="Visit Date"
                  type="date"
                  value={ancForm.visit_date}
                  onChange={(value) => handleAncChange("visit_date", value)}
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

            <FormSection title="Vital Signs" icon={Activity}>
              <p className="text-sm text-gray-500">
                {intake
                  ? "Submitted by BHW — original measurements are read-only."
                  : "Existing ANC measurements"}
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {ancVitalFields.map(([key, label]) => (
                  <div key={key} className="rounded border p-2 text-sm">
                    {label}:{" "}
                    {(intake?.vitals ?? ancForm)[key] == null ||
                    (intake?.vitals ?? ancForm)[key] === ""
                      ? "Not recorded"
                      : key === "edema"
                        ? (intake?.vitals ?? ancForm)[key]
                          ? "Present"
                          : "Absent"
                        : String((intake?.vitals ?? ancForm)[key])}
                  </div>
                ))}
              </div>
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
              title="FHSIS B1 – Maternal Assessment and Screening"
              icon={ClipboardList}
            >
              <p className="mb-3 text-xs text-gray-500">
                These structured fields are saved to the maternal_assessments
                table and linked to this ANC visit for FHSIS reporting. Record
                only services and screening results actually performed.
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                <FormInput
                  label="Weight for BMI (kg)"
                  type="number"
                  step="0.1"
                  value={ancForm.weight_kg}
                  onChange={(value) => handleAncChange("weight_kg", value)}
                  placeholder="e.g. 55"
                />
                <FormInput
                  label="Height (cm)"
                  type="number"
                  step="0.1"
                  value={ancForm.height_cm}
                  onChange={(value) => handleAncChange("height_cm", value)}
                  placeholder="e.g. 155"
                />
                <FormInput
                  label="BMI (calculated)"
                  value={ancForm.bmi}
                  readOnly
                />
                <FormInput
                  label="BMI Category"
                  value={ancForm.bmi_category}
                  readOnly
                />
              </div>
              <p className="mt-2 text-xs text-gray-500">
                BMI is calculated from the recorded ANC weight and height. For
                FHSIS first-trimester reporting, use the appropriate
                first-trimester assessment.
              </p>

              <div className="mt-5 border-t pt-4">
                <h4 className="mb-3 text-sm font-semibold text-gray-800">
                  Tetanus-containing vaccine and supplements
                </h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Td Dose Number
                    </label>
                    <select
                      value={ancForm.td_dose_number}
                      onChange={(event) =>
                        handleAncChange("td_dose_number", event.target.value)
                      }
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="">Not recorded</option>
                      {[1, 2, 3, 4, 5].map((dose) => (
                        <option key={dose} value={dose}>{`Td ${dose}`}</option>
                      ))}
                    </select>
                  </div>
                  <FormInput
                    label="Td Dose Date"
                    type="date"
                    value={ancForm.td_dose_date}
                    onChange={(value) => handleAncChange("td_dose_date", value)}
                  />
                  <FormInput
                    label="IFA Tablets Provided"
                    type="number"
                    value={ancForm.iron_folic_acid_tablets}
                    onChange={(value) =>
                      handleAncChange("iron_folic_acid_tablets", value)
                    }
                    placeholder="Quantity"
                  />
                  <FormInput
                    label="Calcium Tablets Provided"
                    type="number"
                    value={ancForm.calcium_tablets}
                    onChange={(value) =>
                      handleAncChange("calcium_tablets", value)
                    }
                    placeholder="Quantity"
                  />
                  <FormInput
                    label="Deworming Date"
                    type="date"
                    value={ancForm.deworming_date}
                    onChange={(value) =>
                      handleAncChange("deworming_date", value)
                    }
                  />
                  <FormInput
                    label="Deworming Medicine"
                    value={ancForm.deworming_medicine}
                    onChange={(value) =>
                      handleAncChange("deworming_medicine", value)
                    }
                    placeholder="Medicine / dose"
                  />
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <CheckboxField
                    label="Iron / Folic Acid Provided"
                    checked={ancForm.iron_folate_given}
                    onChange={(value) =>
                      handleAncChange("iron_folate_given", value)
                    }
                  />
                  <CheckboxField
                    label="Calcium Supplement Provided"
                    checked={ancForm.calcium_given}
                    onChange={(value) =>
                      handleAncChange("calcium_given", value)
                    }
                  />
                  <CheckboxField
                    label="Iodine Supplement Provided"
                    checked={ancForm.iodine_supplement_given}
                    onChange={(value) =>
                      handleAncChange("iodine_supplement_given", value)
                    }
                  />
                  <CheckboxField
                    label="Deworming Given"
                    checked={ancForm.deworming_given}
                    onChange={(value) =>
                      handleAncChange("deworming_given", value)
                    }
                  />
                </div>
              </div>

              <div className="mt-5 border-t pt-4">
                <h4 className="mb-3 text-sm font-semibold text-gray-800">
                  Maternal infection screening
                </h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[
                    {
                      field: "syphilis_screening_status",
                      label: "Syphilis Screening",
                      dateField: "syphilis_screening_date",
                      dateLabel: "Syphilis Screening Date",
                    },
                    {
                      field: "hepatitis_b_screening_status",
                      label: "Hepatitis B Screening",
                      dateField: "hepatitis_b_screening_date",
                      dateLabel: "Hepatitis B Screening Date",
                    },
                    {
                      field: "hiv_screening_status",
                      label: "HIV Screening",
                      dateField: "hiv_screening_date",
                      dateLabel: "HIV Screening Date",
                    },
                  ].map((item) => (
                    <div
                      key={item.field}
                      className="space-y-3 rounded-lg border border-gray-200 p-3"
                    >
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">
                          {item.label} Result
                        </label>
                        <select
                          value={ancForm[item.field]}
                          onChange={(event) =>
                            handleAncChange(item.field, event.target.value)
                          }
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                        >
                          <option value="">Not recorded</option>
                          <option value="not_done">Not done</option>
                          <option value="negative">Negative</option>
                          <option value="positive">Positive</option>
                          <option value="inconclusive">Inconclusive</option>
                          <option value="referred">Referred</option>
                        </select>
                      </div>
                      <FormInput
                        label={item.dateLabel}
                        type="date"
                        value={ancForm[item.dateField]}
                        onChange={(value) =>
                          handleAncChange(item.dateField, value)
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 border-t pt-4">
                <h4 className="mb-3 text-sm font-semibold text-gray-800">
                  CBC, anemia and gestational diabetes
                </h4>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <CheckboxField
                    label="CBC Performed"
                    checked={ancForm.cbc_done}
                    onChange={(value) => handleAncChange("cbc_done", value)}
                  />
                  <CheckboxField
                    label="Gestational Diabetes Screening Performed"
                    checked={ancForm.gestational_diabetes_screened}
                    onChange={(value) =>
                      handleAncChange("gestational_diabetes_screened", value)
                    }
                  />
                </div>
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormInput
                    label="Hemoglobin (g/dL)"
                    type="number"
                    step="0.1"
                    value={ancForm.hemoglobin}
                    onChange={(value) => handleAncChange("hemoglobin", value)}
                    placeholder="e.g. 11.5"
                  />
                  <FormInput
                    label="CBC Date"
                    type="date"
                    value={ancForm.cbc_date}
                    onChange={(value) => handleAncChange("cbc_date", value)}
                  />
                  <FormInput
                    label="Gestational Diabetes Screening Date"
                    type="date"
                    value={ancForm.gestational_diabetes_screening_date}
                    onChange={(value) =>
                      handleAncChange(
                        "gestational_diabetes_screening_date",
                        value,
                      )
                    }
                  />
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Anemia Classification
                    </label>
                    <select
                      value={ancForm.anemia_status}
                      onChange={(event) =>
                        handleAncChange("anemia_status", event.target.value)
                      }
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="">Not recorded</option>
                      <option value="not_anemic">Not anemic</option>
                      <option value="mild">Mild</option>
                      <option value="moderate">Moderate</option>
                      <option value="severe">Severe</option>
                      <option value="not_assessed">Not assessed</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">
                      Gestational Diabetes Result
                    </label>
                    <select
                      value={ancForm.gestational_diabetes_result}
                      onChange={(event) =>
                        handleAncChange(
                          "gestational_diabetes_result",
                          event.target.value,
                        )
                      }
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="">Not recorded</option>
                      <option value="not_done">Not done</option>
                      <option value="normal">Normal</option>
                      <option value="elevated">Elevated</option>
                      <option value="diagnosed">Diagnosed</option>
                      <option value="inconclusive">Inconclusive</option>
                    </select>
                  </div>
                </div>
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
      {referralModal && selectedReferral && (
        <Modal
          title="Review Pregnancy Referral"
          onClose={() => closeDraftModal("referral")}
        >
          <form onSubmit={saveReferralReview} className="space-y-5">
            <DraftStatus status={draftStatus} onDiscard={discardActiveDraft} />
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
      {outcomeModal && (
        <Modal
          title="Pregnancy Outcome"
          onClose={() => closeDraftModal("outcome")}
        >
          <form onSubmit={saveOutcome} className="space-y-5">
            <DraftStatus status={draftStatus} onDiscard={discardActiveDraft} />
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
              <label className="block text-sm font-medium text-gray-700">
                Pregnancy Outcome
                <select
                  value={outcomeForm.pregnancy_outcome}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      pregnancy_outcome: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                >
                  <option value="">Select outcome</option>
                  <option value="live_birth">Live Birth</option>
                  <option value="stillbirth">Stillbirth</option>
                  <option value="miscarriage">Miscarriage</option>
                  <option value="abortion">Abortion</option>
                  <option value="ectopic">Ectopic</option>
                  <option value="other">Other</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>
              <FormInput
                label="Birth Status (legacy field)"
                value={outcomeForm.birth_status}
                onChange={(value) =>
                  setOutcomeForm((prev) => ({ ...prev, birth_status: value }))
                }
              />
              <FormInput
                label="Date of Delivery / Pregnancy Completion"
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
                  setOutcomeForm((prev) => ({ ...prev, facility_name: value }))
                }
              />
              <label className="block text-sm font-medium text-gray-700">
                Delivery Setting
                <select
                  value={outcomeForm.delivery_setting}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      delivery_setting: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
                >
                  <option value="">Not recorded</option>
                  <option value="facility">Health facility</option>
                  <option value="non_facility">Non-facility</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Facility Sector
                <select
                  value={outcomeForm.facility_sector}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      facility_sector: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
                >
                  <option value="">Not recorded</option>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                  <option value="other">Other</option>
                  <option value="not_applicable">Not applicable</option>
                </select>
              </label>
              <FormInput
                label="Delivery Attendant"
                value={outcomeForm.delivery_attendant}
                onChange={(value) =>
                  setOutcomeForm((prev) => ({
                    ...prev,
                    delivery_attendant: value,
                  }))
                }
              />
              <label className="block text-sm font-medium text-gray-700">
                Attendant Category
                <select
                  value={outcomeForm.attendant_category}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      attendant_category: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
                >
                  <option value="">Not recorded</option>
                  <option value="doctor">Doctor</option>
                  <option value="nurse">Nurse</option>
                  <option value="midwife">Midwife</option>
                  <option value="trained_birth_attendant">
                    Trained birth attendant
                  </option>
                  <option value="traditional_birth_attendant">
                    Traditional birth attendant
                  </option>
                  <option value="other">Other</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Mode of Delivery
                <select
                  value={outcomeForm.mode_of_delivery}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      mode_of_delivery: e.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
                >
                  <option value="">Not recorded</option>
                  <option value="spontaneous_vaginal">
                    Spontaneous vaginal
                  </option>
                  <option value="assisted_vaginal">Assisted vaginal</option>
                  <option value="cesarean">Cesarean section</option>
                  <option value="breech">Breech</option>
                  <option value="other">Other</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>
              <FormInput
                label="Gestational Age at Delivery (weeks)"
                type="number"
                value={outcomeForm.delivery_gestational_age_weeks}
                onChange={(value) =>
                  setOutcomeForm((prev) => ({
                    ...prev,
                    delivery_gestational_age_weeks: value,
                  }))
                }
              />
            </div>
            <FormInput
              label="Delivery Complications"
              value={outcomeForm.delivery_complications}
              onChange={(value) =>
                setOutcomeForm((prev) => ({
                  ...prev,
                  delivery_complications: value,
                }))
              }
              placeholder="Document complications, if any"
            />
            <FormInput
              label="Delivery Remarks"
              value={outcomeForm.delivery_remarks}
              onChange={(value) =>
                setOutcomeForm((prev) => ({ ...prev, delivery_remarks: value }))
              }
            />

            <section className="space-y-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-gray-800">
                    B2 – Newborn / Birth Outcomes
                  </h3>
                  <p className="text-xs text-gray-500">
                    Record one row for each baby or fetal outcome, including
                    multiple births.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      birth_outcomes: [
                        ...(prev.birth_outcomes || []),
                        {
                          outcome: "liveborn",
                          sex: "",
                          birth_weight_kg: "",
                          gestational_age_weeks: "",
                          term_status: "",
                          newborn_status: "",
                          remarks: "",
                        },
                      ],
                    }))
                  }
                  className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700"
                >
                  + Add newborn outcome
                </button>
              </div>
              {(outcomeForm.birth_outcomes || []).length === 0 ? (
                <p className="text-sm text-gray-500">
                  No individual newborn outcomes recorded. Add a row for each
                  baby/fetal outcome when applicable.
                </p>
              ) : (
                (outcomeForm.birth_outcomes || []).map((baby, index) => (
                  <div
                    key={baby.id || `new-${index}`}
                    className="space-y-3 rounded-lg bg-gray-50 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="text-sm">
                        Baby / Outcome #{index + 1}
                      </strong>
                      <button
                        type="button"
                        onClick={() =>
                          setOutcomeForm((prev) => ({
                            ...prev,
                            birth_outcomes: prev.birth_outcomes.filter(
                              (_, i) => i !== index,
                            ),
                          }))
                        }
                        className="text-xs font-semibold text-red-600"
                      >
                        Remove
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <label className="text-sm">
                        Outcome
                        <select
                          value={baby.outcome || "liveborn"}
                          onChange={(e) =>
                            setOutcomeForm((prev) => ({
                              ...prev,
                              birth_outcomes: prev.birth_outcomes.map(
                                (item, i) =>
                                  i === index
                                    ? { ...item, outcome: e.target.value }
                                    : item,
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded border p-2"
                        >
                          <option value="liveborn">Liveborn</option>
                          <option value="stillborn">Stillborn</option>
                          <option value="fetal_death">Fetal death</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <label className="text-sm">
                        Sex
                        <select
                          value={baby.sex || ""}
                          onChange={(e) =>
                            setOutcomeForm((prev) => ({
                              ...prev,
                              birth_outcomes: prev.birth_outcomes.map(
                                (item, i) =>
                                  i === index
                                    ? { ...item, sex: e.target.value }
                                    : item,
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded border p-2"
                        >
                          <option value="">Not recorded</option>
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                          <option value="indeterminate">Indeterminate</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                      <FormInput
                        label="Birth Weight (kg)"
                        type="number"
                        value={baby.birth_weight_kg}
                        onChange={(value) =>
                          setOutcomeForm((prev) => ({
                            ...prev,
                            birth_outcomes: prev.birth_outcomes.map(
                              (item, i) =>
                                i === index
                                  ? { ...item, birth_weight_kg: value }
                                  : item,
                            ),
                          }))
                        }
                      />
                      <FormInput
                        label="Gestational Age (weeks)"
                        type="number"
                        value={baby.gestational_age_weeks}
                        onChange={(value) =>
                          setOutcomeForm((prev) => ({
                            ...prev,
                            birth_outcomes: prev.birth_outcomes.map(
                              (item, i) =>
                                i === index
                                  ? { ...item, gestational_age_weeks: value }
                                  : item,
                            ),
                          }))
                        }
                      />
                      <label className="text-sm">
                        Term Status
                        <select
                          value={baby.term_status || ""}
                          onChange={(e) =>
                            setOutcomeForm((prev) => ({
                              ...prev,
                              birth_outcomes: prev.birth_outcomes.map(
                                (item, i) =>
                                  i === index
                                    ? { ...item, term_status: e.target.value }
                                    : item,
                              ),
                            }))
                          }
                          className="mt-1 w-full rounded border p-2"
                        >
                          <option value="">Not recorded</option>
                          <option value="preterm">Preterm</option>
                          <option value="term">Term</option>
                          <option value="post_term">Post-term</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                      <FormInput
                        label="Newborn Status / Condition"
                        value={baby.newborn_status}
                        onChange={(value) =>
                          setOutcomeForm((prev) => ({
                            ...prev,
                            birth_outcomes: prev.birth_outcomes.map(
                              (item, i) =>
                                i === index
                                  ? { ...item, newborn_status: value }
                                  : item,
                            ),
                          }))
                        }
                      />
                    </div>
                    <FormInput
                      label="Remarks"
                      value={baby.remarks}
                      onChange={(value) =>
                        setOutcomeForm((prev) => ({
                          ...prev,
                          birth_outcomes: prev.birth_outcomes.map((item, i) =>
                            i === index ? { ...item, remarks: value } : item,
                          ),
                        }))
                      }
                    />
                  </div>
                ))
              )}
            </section>
            <p className="text-xs text-gray-500">
              Structured B2 records are saved to maternal_deliveries and
              maternal_birth_outcomes. Delivery records require an internet
              connection.
            </p>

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

function DraftStatus({ status, onDiscard }) {
  if (!status) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
      <span className="inline-flex items-center gap-2">
        <Save size={14} /> {status}
      </span>
      <button
        type="button"
        onClick={onDiscard}
        className="font-semibold underline underline-offset-2 hover:text-blue-950"
      >
        Discard draft
      </button>
    </div>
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

function PostpartumReview({ pregnancy, user, online }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(null);
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("reviewed");
  const [supplements, setSupplements] = useState({});
  const [supplementTarget, setSupplementTarget] = useState(null);
  const [supplementForm, setSupplementForm] = useState({
    iron_folic_acid_given: false,
    iron_folic_acid_tablets: "",
    iron_folic_acid_date: "",
    vitamin_a_given: false,
    vitamin_a_dose_iu: "",
    vitamin_a_date: "",
    notes: "",
  });
  const [supplementBusy, setSupplementBusy] = useState(false);
  const canReview = user?.role === "midwife" && monitorable(pregnancy);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setRows([]);
    try {
      if (!online)
        throw new Error("Connect to the internet to view postpartum records.");
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("Please sign in again.");
      await verifyMonitorable(pregnancy.id);
      const { data, error } = await supabase.rpc(
        "mchms_list_postpartum_visits",
        { p_token: token, p_pregnancy_id: pregnancy.id },
      );
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Invalid postpartum response.");
      setRows(data);
      const visitIds = data.map((row) => row.id).filter(Boolean);
      if (visitIds.length) {
        const { data: supplementRows, error: supplementError } = await supabase
          .from("postpartum_supplementations")
          .select("*")
          .in("postpartum_visit_id", visitIds);
        if (supplementError) throw supplementError;
        setSupplements(
          Object.fromEntries(
            (supplementRows || []).map((row) => [
              String(row.postpartum_visit_id),
              row,
            ]),
          ),
        );
      } else {
        setSupplements({});
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [pregnancy.id, online]);
  useEffect(() => {
    load();
  }, [load]);
  const submit = async (e) => {
    e.preventDefault();
    if (!canReview || !online || busy || !target) return;
    if (!notes.trim()) {
      setError("Enter assessment or return notes.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token) throw new Error("Please sign in again.");
      await verifyMonitorable(pregnancy.id);
      const { error } = await supabase.rpc("mchms_review_postpartum_visit", {
        p_token: token,
        p_pregnancy_id: pregnancy.id,
        p_visit_id: target.id,
        p_status: status,
        p_notes: notes.trim(),
        p_expected_updated_at: target.updated_at,
      });
      if (error) throw error;
      setTarget(null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const openSupplementEditor = (row) => {
    const existing = supplements[String(row.id)] || {};
    setSupplementTarget(row);
    setSupplementForm({
      iron_folic_acid_given: existing.iron_folic_acid_given ?? false,
      iron_folic_acid_tablets: existing.iron_folic_acid_tablets ?? "",
      iron_folic_acid_date: existing.iron_folic_acid_date || "",
      vitamin_a_given: existing.vitamin_a_given ?? false,
      vitamin_a_dose_iu: existing.vitamin_a_dose_iu ?? "",
      vitamin_a_date: existing.vitamin_a_date || "",
      notes: existing.notes || "",
    });
  };
  const saveSupplementation = async (e) => {
    e.preventDefault();
    if (!canReview || !online || supplementBusy || !supplementTarget) return;
    setSupplementBusy(true);
    setError("");
    try {
      await verifyMonitorable(pregnancy.id);
      const payload = {
        postpartum_visit_id: supplementTarget.id,
        pregnant_woman_id: pregnancy.id,
        iron_folic_acid_given: Boolean(supplementForm.iron_folic_acid_given),
        iron_folic_acid_tablets:
          supplementForm.iron_folic_acid_tablets === ""
            ? null
            : Number(supplementForm.iron_folic_acid_tablets),
        iron_folic_acid_date: supplementForm.iron_folic_acid_date || null,
        vitamin_a_given: Boolean(supplementForm.vitamin_a_given),
        vitamin_a_dose_iu:
          supplementForm.vitamin_a_dose_iu === ""
            ? null
            : Number(supplementForm.vitamin_a_dose_iu),
        vitamin_a_date: supplementForm.vitamin_a_date || null,
        notes: supplementForm.notes.trim() || null,
        recorded_by: user?.id || null,
        updated_at: new Date().toISOString(),
      };
      const { data, error: saveError } = await supabase
        .from("postpartum_supplementations")
        .upsert(payload, { onConflict: "postpartum_visit_id" })
        .select("*")
        .single();
      if (saveError) throw saveError;
      setSupplements((prev) => ({
        ...prev,
        [String(supplementTarget.id)]: data,
      }));
      setSupplementTarget(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSupplementBusy(false);
    }
  };
  const latest = rows[0];
  const schedule = latest?.next_visit_date
    ? getCheckupStatus(latest.next_visit_date, "active")
    : null;
  return (
    <section className="rounded-xl border border-pink-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h3 className="font-semibold text-pink-800">
            Maternal Postpartum Monitoring
          </h3>
          <p className="text-sm text-gray-500">
            Completion date: {formatDate(pregnancy.date_of_delivery)} · BHW
            observations and Midwife review
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={!online || loading || busy}
          className="rounded-lg border px-3 py-2 text-sm"
        >
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {loading ? (
        <p>Loading postpartum visits...</p>
      ) : !error && rows.length === 0 ? (
        <p>No postpartum visits recorded.</p>
      ) : null}
      {schedule && (
        <p className={`rounded-lg p-3 text-sm ${schedule.className}`}>
          Next postpartum follow-up: {formatDate(latest.next_visit_date)} —{" "}
          {schedule.key === "missed"
            ? "Missed postpartum visit"
            : schedule.label}
        </p>
      )}
      {rows.map((row) => (
        <article
          key={row.id}
          className="rounded-lg border p-4 space-y-2 text-sm"
        >
          <div className="flex justify-between gap-2">
            <strong>{formatDate(row.visit_date)}</strong>
            <span className="rounded bg-gray-100 px-2 py-1">
              {row.review_status}
            </span>
          </div>
          <p className="whitespace-pre-wrap">Findings: {row.findings || "—"}</p>
          <p className="whitespace-pre-wrap">
            Danger signs: {row.danger_signs || "Not documented"}
          </p>
          <p className="whitespace-pre-wrap">
            Action taken: {row.action_taken || "—"}
          </p>
          <p>Next visit: {formatDate(row.next_visit_date)}</p>
          <div className="rounded-lg bg-pink-50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-pink-900">
                B3 – Postpartum Supplements
              </strong>
              {canReview && (
                <button
                  type="button"
                  disabled={!online || supplementBusy}
                  onClick={() => openSupplementEditor(row)}
                  className="rounded border border-pink-300 bg-white px-3 py-1.5 text-xs font-semibold text-pink-800"
                >
                  {supplements[String(row.id)]
                    ? "Edit supplements"
                    : "Record supplements"}
                </button>
              )}
            </div>
            {supplements[String(row.id)] ? (
              <div className="text-xs text-gray-700">
                <p>
                  Iron/Folic Acid:{" "}
                  {supplements[String(row.id)].iron_folic_acid_given
                    ? "Given"
                    : "Not given / not recorded"}{" "}
                  · Tablets:{" "}
                  {supplements[String(row.id)].iron_folic_acid_tablets ?? "—"} ·
                  Date:{" "}
                  {formatDate(supplements[String(row.id)].iron_folic_acid_date)}
                </p>
                <p>
                  Vitamin A:{" "}
                  {supplements[String(row.id)].vitamin_a_given
                    ? "Given"
                    : "Not given / not recorded"}{" "}
                  · Dose:{" "}
                  {supplements[String(row.id)].vitamin_a_dose_iu
                    ? `${supplements[String(row.id)].vitamin_a_dose_iu} IU`
                    : "—"}{" "}
                  · Date:{" "}
                  {formatDate(supplements[String(row.id)].vitamin_a_date)}
                </p>
                {supplements[String(row.id)].notes && (
                  <p>Notes: {supplements[String(row.id)].notes}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-gray-500">
                No structured supplementation record for this postpartum visit.
              </p>
            )}
          </div>
          <p className="whitespace-pre-wrap">
            Review notes: {row.review_notes || "—"}
          </p>
          {canReview && row.review_status === "pending" && (
            <button
              type="button"
              disabled={!online || busy}
              onClick={() => {
                setTarget(row);
                setNotes("");
                setStatus("reviewed");
              }}
              className="rounded bg-pink-700 px-3 py-2 text-white"
            >
              Review visit
            </button>
          )}
        </article>
      ))}
      {supplementTarget && (
        <form
          onSubmit={saveSupplementation}
          className="space-y-3 rounded-lg border border-pink-200 bg-white p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold">
              B3 supplements — {formatDate(supplementTarget.visit_date)}
            </h4>
            <button
              type="button"
              onClick={() => setSupplementTarget(null)}
              className="text-sm text-gray-500"
            >
              Close
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={supplementForm.iron_folic_acid_given}
              onChange={(e) =>
                setSupplementForm((prev) => ({
                  ...prev,
                  iron_folic_acid_given: e.target.checked,
                }))
              }
            />{" "}
            Iron / Folic Acid given
          </label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="text-sm">
              Number of tablets
              <input
                type="number"
                min="0"
                value={supplementForm.iron_folic_acid_tablets}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    iron_folic_acid_tablets: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
            <label className="text-sm">
              Date given
              <input
                type="date"
                value={supplementForm.iron_folic_acid_date}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    iron_folic_acid_date: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={supplementForm.vitamin_a_given}
              onChange={(e) =>
                setSupplementForm((prev) => ({
                  ...prev,
                  vitamin_a_given: e.target.checked,
                }))
              }
            />{" "}
            Vitamin A given
          </label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="text-sm">
              Vitamin A dose (IU)
              <input
                type="number"
                min="1"
                value={supplementForm.vitamin_a_dose_iu}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    vitamin_a_dose_iu: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
            <label className="text-sm">
              Date given
              <input
                type="date"
                value={supplementForm.vitamin_a_date}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    vitamin_a_date: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
          </div>
          <label className="block text-sm">
            Notes
            <textarea
              rows="2"
              value={supplementForm.notes}
              onChange={(e) =>
                setSupplementForm((prev) => ({
                  ...prev,
                  notes: e.target.value,
                }))
              }
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <button
            type="submit"
            disabled={supplementBusy || !online}
            className="rounded-lg bg-pink-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {supplementBusy ? "Saving..." : "Save B3 supplementation"}
          </button>
        </form>
      )}
      {target && (
        <form onSubmit={submit} className="space-y-3 rounded-lg border p-4">
          <h4 className="font-semibold">
            Review visit — {formatDate(target.visit_date)}
          </h4>
          <label className="block text-sm">
            Decision
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="block w-full rounded border p-2"
            >
              <option value="reviewed">Reviewed</option>
              <option value="returned">Return for correction</option>
            </select>
          </label>
          <label className="block text-sm">
            Clinical assessment / review notes
            <textarea
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="block w-full rounded border p-2"
              rows={4}
            />
          </label>
          <div className="flex gap-2">
            <button
              disabled={busy || !online}
              className="rounded bg-pink-700 px-4 py-2 text-white"
            >
              {busy ? "Saving..." : "Save review"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setTarget(null)}
              className="rounded border px-4 py-2"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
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
function AncIntake({ pregnancy, user, online, onAssess }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ visit_date: "", edema: "" });
  const requestId = useRef(null);
  const lock = useRef(false);
  const rpc = async (name, args = {}) => {
    await verifyMonitorable(pregnancy.id);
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
    if (lock.current || !online) return;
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
    ["active", "for_review", "high_risk", "referred"].includes(
      pregnancy.status || "active",
    ) && !pregnancy.date_of_delivery;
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
