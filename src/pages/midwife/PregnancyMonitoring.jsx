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

  // Additional BEmONC patient-identification and follow-up fields.
  civil_status: "",
  husband_name: "",
  preeclampsia_repeat_bp: "",
  preeclampsia_rest_minutes: "",
  special_needs_assessment: "",
  assessment_management_notes: "",
  emergency_signs: "",
  // BEmONC/ANC form: first-visit obstetric and medical history.
  age_at_menarche: "",
  date_of_last_delivery: "",
  prior_cesarean_section: false,
  prior_instrumental_delivery: false,
  prior_third_degree_tear: false,
  prior_heavy_bleeding_delivery: false,
  prior_convulsions: false,
  prior_stillbirth_or_neonatal_death: "",
  past_medical_conditions: "",
  quick_check_convulsing: false,
  quick_check_looks_ill: false,
  quick_check_unconscious: false,
  quick_check_severe_pallor: false,
  quick_check_difficult_breathing: false,
  quick_check_cold_skin_weak_pulse: false,
  quick_check_in_labor: false,
  quick_check_delivery_imminent: false,
  quick_check_epigastric_pain: false,
  preeclampsia_severe_headache: false,
  preeclampsia_blurred_vision: false,
  preeclampsia_epigastric_pain: false,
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
  prior_cesarean_section: "Previous cesarean section",
  preeclampsia_bp_rechecked: "Blood pressure repeated after rest",
  anemia_rr_over_30: "Respiratory rate more than 30/minute",
  special_needs_identified: "Special needs identified",
  prior_instrumental_delivery: "Previous instrumental delivery",
  prior_third_degree_tear: "Previous third-degree tear",
  prior_heavy_bleeding_delivery:
    "Heavy bleeding during/after previous delivery",
  prior_convulsions: "Convulsions during previous pregnancy/delivery",
  quick_check_convulsing: "Convulsing",
  quick_check_looks_ill: "Looking very ill",
  quick_check_unconscious: "Unconscious",
  quick_check_severe_pallor: "Severe pallor",
  quick_check_difficult_breathing:
    "Very difficult breathing / central cyanosis",
  quick_check_cold_skin_weak_pulse: "Cold, moist skin / weak or fast pulse",
  quick_check_in_labor: "In labor",
  quick_check_delivery_imminent: "Delivery is imminent",
  quick_check_epigastric_pain: "Severe epigastric pain",
  preeclampsia_severe_headache: "Severe headache (pre-eclampsia check)",
  preeclampsia_blurred_vision: "Blurred vision (pre-eclampsia check)",
  preeclampsia_epigastric_pain: "Epigastric pain (pre-eclampsia check)",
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
 * Assessment note fields are stored as labeled sections in overall_assessment.
 * Birth Plan is retained here only for legacy parsing; new saves use its own
 * pregnant_woman_visits.birth_plan column.
 */
const textAreaFields = [
  ["preeclampsia_repeat_bp", "Repeat Blood Pressure After Rest"],
  ["preeclampsia_rest_minutes", "Rest Duration Before Repeat BP (minutes)"],
  ["special_needs_assessment", "Special Needs Assessment (H1-H4)"],
  ["assessment_management_notes", "Assessment and Management Notes"],
  ["emergency_signs", "Emergency Signs"],
  ["age_at_menarche", "Age at Menarche"],
  ["date_of_last_delivery", "Date of Last Delivery"],
  [
    "prior_stillbirth_or_neonatal_death",
    "Previous Stillbirths / Neonatal Deaths (specify)",
  ],
  [
    "past_medical_conditions",
    "Past Medical Conditions (DM, HPN, TB, asthma, heart conditions; write NONE if none)",
  ],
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

const ancChecklistFields = [
  "preeclampsia_bp_rechecked",
  "anemia_rr_over_30",
  "special_needs_identified",
  "prior_cesarean_section",
  "prior_instrumental_delivery",
  "prior_third_degree_tear",
  "prior_heavy_bleeding_delivery",
  "prior_convulsions",
  "quick_check_convulsing",
  "quick_check_looks_ill",
  "quick_check_unconscious",
  "quick_check_severe_pallor",
  "quick_check_difficult_breathing",
  "quick_check_cold_skin_weak_pulse",
  "quick_check_in_labor",
  "quick_check_delivery_imminent",
  "quick_check_epigastric_pain",
  "preeclampsia_severe_headache",
  "preeclampsia_blurred_vision",
  "preeclampsia_epigastric_pain",
];
const assessmentFieldNames = new Set([
  ...textAreaFields.map(([field]) => field),
  ...ancChecklistFields,
]);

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
 * Save assessment notes as a readable, labeled record in overall_assessment.
 * Birth Plan is deliberately excluded and saved in its dedicated column.
 */
const buildOverallAssessment = (form) => {
  return (
    textAreaFields
      // Birth Plan is now saved in its own pregnant_woman_visits column.
      // Keep it out of overall_assessment for all new and updated records.
      .filter(([field]) => field !== "birth_plan")
      .map(([field, label]) => ({
        field,
        label,
        value: String(form[field] ?? "").trim(),
      }))
      .filter((item) => item.value)
      .map((item) => `[${item.label}]\n${item.value}`)
      .concat(
        ancChecklistFields
          .filter((field) => form[field] === true)
          .map((field) => `[${booleanLabels[field]}]\nYes`),
      )
      .join("\n\n")
  );
};

/*
 * Parse the formatted assessment when editing an existing ANC visit.
 * Older records that contain plain text are preserved as Overall Assessment.
 */
const parseOverallAssessment = (savedText) => {
  const result = {};
  const text = String(savedText ?? "").trim();
  let recognizedSections = 0;

  textAreaFields.forEach(([field]) => {
    result[field] = "";
  });

  // Empty assessment: return the initialized fields without parsing.
  if (!text) return result;

  // Rebuild the separately displayed text fields from their saved labels.
  const sections = text.split(/\n\n(?=\[[^\]]+\]\n)/);
  const sectionValues = new Map();

  sections.forEach((section) => {
    const match = section.match(/^\[([^\]]+)\]\n([\s\S]*)$/);
    if (match) sectionValues.set(match[1], match[2].trim());
  });

  textAreaFields.forEach(([field, label]) => {
    const value = sectionValues.get(label);
    if (value !== undefined) {
      result[field] = value;
      recognizedSections += 1;
    }
  });

  // Backward compatibility: older ANC rows stored Birth Plan as a labeled
  // section inside overall_assessment. Load it into the dedicated form field.
  const legacyBirthPlan = sectionValues.get("Birth Plan");
  if (legacyBirthPlan !== undefined) {
    result.birth_plan = legacyBirthPlan;
    recognizedSections += 1;
  }

  ancChecklistFields.forEach((field) => {
    const value = sectionValues.get(booleanLabels[field]);
    if (value !== undefined) {
      result[field] = value.toLowerCase() === "yes";
      recognizedSections += 1;
    }
  });

  // Preserve older records that were saved as unstructured plain text.
  if (recognizedSections === 0) {
    result.overall_assessment = text;
  }

  return result;
};

/*
 * Convert the stored labeled assessment text into compact display entries.
 * Older plain-text records remain visible as a single "Overall Assessment".
 */
const getAssessmentDisplayEntries = (savedText) => {
  if (!savedText) return [];
  const parsed = parseOverallAssessment(savedText);
  const entries = textAreaFields
    .map(([field, label]) => ({
      field,
      label,
      value: String(parsed[field] || "").trim(),
    }))
    .filter((item) => item.value);

  if (entries.length) return entries;
  return [
    {
      field: "legacy",
      label: "Overall Assessment",
      value: String(savedText).trim(),
    },
  ];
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

// Resolve all active barangay assignments returned by the login session.
// Keep barangay_id as a backward-compatible fallback for older sessions.
const getAssignedBarangayIds = (sessionUser) => {
  const ids = new Set();
  const addId = (value) => {
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      ids.add(String(value));
    }
  };

  (Array.isArray(sessionUser?.barangay_ids)
    ? sessionUser.barangay_ids
    : []
  ).forEach((item) =>
    addId(typeof item === "object" ? (item?.id ?? item?.barangay_id) : item),
  );
  (Array.isArray(sessionUser?.assigned_barangays)
    ? sessionUser.assigned_barangays
    : []
  ).forEach((item) =>
    addId(typeof item === "object" ? (item?.id ?? item?.barangay_id) : item),
  );

  if (ids.size === 0) addId(sessionUser?.barangay_id);
  return ids;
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
  const PAGE_SIZE = 8;
  const [pregnancyPage, setPregnancyPage] = useState(1);
  const [nursePage, setNursePage] = useState(1);
  const [homeVisitPage, setHomeVisitPage] = useState(1);
  const [ancVisitPage, setAncVisitPage] = useState(1);
  const [referralPage, setReferralPage] = useState(1);
  const [selectedPregnancy, setSelectedPregnancy] = useState(null);

  const [pregnancyView, setPregnancyView] = useState("records");
  const [monitorFromDate, setMonitorFromDate] = useState(
    `${today().slice(0, 7)}-01`,
  );
  const [monitorToDate, setMonitorToDate] = useState(today());
  const [monitorBarangay, setMonitorBarangay] = useState("all");
  const [monitorCounts, setMonitorCounts] = useState({ rows: [], total: 0 });
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorError, setMonitorError] = useState("");

  const [homeVisits, setHomeVisits] = useState([]);
  const [ancVisits, setAncVisits] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [ancModal, setAncModal] = useState(false);
  const [editingAnc, setEditingAnc] = useState(null);
  const [intake, setIntake] = useState(null);
  const [intakeRefresh, setIntakeRefresh] = useState(0);
  const [ancForm, setAncForm] = useState(emptyAncForm);
  const [editPatientProfile, setEditPatientProfile] = useState(false);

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

      const role = String(user?.role || "").toLowerCase();
      const isMidwife = role === "midwife";
      const isNurse = role === "nurse";
      const assignedBarangayIds = isMidwife
        ? getAssignedBarangayIds(user)
        : new Set();
      const districtId = user?.district_id;

      // A Midwife must have an explicit barangay assignment. A district
      // assignment alone must never broaden her access to other barangays.
      if (
        !user?.id ||
        (isMidwife && assignedBarangayIds.size === 0) ||
        (isNurse && districtId == null)
      ) {
        setPregnancies([]);
        setHomeVisits([]);
        setOfflineNotice(
          isMidwife
            ? "No barangay is assigned to this Midwife account. Ask the administrator to assign a barangay."
            : "No district is assigned to this Nurse account.",
        );
        return;
      }

      const isInUserScope = (pregnancy) => {
        const barangay =
          pregnancy?.resident?.households?.local_areas?.barangays;
        if (isMidwife) {
          return (
            barangay?.id != null && assignedBarangayIds.has(String(barangay.id))
          );
        }
        return (
          barangay?.district_id != null &&
          String(barangay.district_id) === String(districtId)
        );
      };

      if (!navigator.onLine) {
        const cached = await getPregnancyCache(user, "pregnancies");
        const scopedCache = visiblePregnancies(cached).filter(isInUserScope);
        setPregnancies(scopedCache);
        setOfflineNotice(
          scopedCache.length
            ? "Showing cached records within your authorized area."
            : "No cached records are available for your assigned area. Open this page online first.",
        );
        return;
      }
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

      // Midwives are scoped to every explicitly assigned barangay;
      // authorized Nurses remain district-scoped. These scopes are distinct.
      if (
        (isMidwife && assignedBarangayIds.size === 0) ||
        (isNurse && districtId == null)
      ) {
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

      // Apply role-specific scope before loading related visits.
      // Midwife: any assigned barangay. Nurse: authorized district.
      combined = combined.filter(isInUserScope);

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
      const role = String(user?.role || "").toLowerCase();
      const cachedScoped = visiblePregnancies(cached).filter((pregnancy) => {
        const barangay =
          pregnancy?.resident?.households?.local_areas?.barangays;
        if (role === "midwife") {
          const assignedIds = getAssignedBarangayIds(user);
          return barangay?.id != null && assignedIds.has(String(barangay.id));
        }
        if (role === "nurse") {
          return (
            user?.district_id != null &&
            barangay?.district_id != null &&
            String(barangay.district_id) === String(user.district_id)
          );
        }
        return false;
      });
      setPregnancies(cachedScoped);
      setOfflineNotice(
        cachedScoped.length
          ? "Network unavailable; showing cached records within your authorized area."
          : error.message ||
              "No cached records are available for your authorized area.",
      );
    } finally {
      setLoading(false);
    }
  };

  const loadPregnancyMonitoringCounts = useCallback(async () => {
    setMonitorError("");
    setMonitorCounts({ rows: [], total: 0 });
    if (!navigator.onLine) {
      setMonitorError("Connect to the internet to retrieve monitoring counts.");
      return;
    }
    if (!monitorFromDate || !monitorToDate || monitorFromDate > monitorToDate) {
      setMonitorError("Please select a valid date range.");
      return;
    }

    const areaMap = new Map();
    const pregnancyAreaMap = new Map();
    pregnancies.forEach((pregnancy) => {
      const localArea = pregnancy?.resident?.households?.local_areas;
      const barangay = localArea?.barangays;
      if (!pregnancy?.id || localArea?.id == null || barangay?.id == null)
        return;
      if (
        monitorBarangay !== "all" &&
        String(barangay.id) !== String(monitorBarangay)
      )
        return;
      const areaId = String(localArea.id);
      if (!areaMap.has(areaId)) {
        areaMap.set(areaId, {
          id: areaId,
          name: localArea.name || "Unnamed local area",
          barangayName: barangay.name || "Unnamed barangay",
          monitoredIds: new Set(),
        });
      }
      pregnancyAreaMap.set(String(pregnancy.id), {
        areaId,
        residentId: String(
          pregnancy.resident_id || pregnancy.resident?.id || pregnancy.id,
        ),
      });
    });

    const pregnancyIds = [...pregnancyAreaMap.keys()];
    setMonitorLoading(true);
    try {
      for (let offset = 0; offset < pregnancyIds.length; offset += 100) {
        const batch = pregnancyIds.slice(offset, offset + 100);
        const [ancResult, homeResult] = await Promise.all([
          supabase
            .from("pregnant_woman_visits")
            .select("pregnant_woman_id,visit_date")
            .in("pregnant_woman_id", batch)
            .gte("visit_date", monitorFromDate)
            .lte("visit_date", monitorToDate),
          supabase
            .from("pregnant_woman_home_visits")
            .select("pregnant_woman_id,visit_date")
            .in("pregnant_woman_id", batch)
            .gte("visit_date", monitorFromDate)
            .lte("visit_date", monitorToDate),
        ]);
        if (ancResult.error) throw ancResult.error;
        if (homeResult.error) throw homeResult.error;
        [...(ancResult.data || []), ...(homeResult.data || [])].forEach(
          (visit) => {
            const pregnancyId = String(visit.pregnant_woman_id || "");
            const mapping = pregnancyAreaMap.get(pregnancyId);
            const area = mapping ? areaMap.get(mapping.areaId) : null;
            if (area) area.monitoredIds.add(mapping.residentId);
          },
        );
      }
      const rows = [...areaMap.values()]
        .sort(
          (a, b) =>
            a.barangayName.localeCompare(b.barangayName) ||
            a.name.localeCompare(b.name),
        )
        .map((area) => ({
          id: area.id,
          name: area.name,
          barangayName: area.barangayName,
          count: area.monitoredIds.size,
        }));
      setMonitorCounts({
        rows,
        total: rows.reduce((sum, row) => sum + row.count, 0),
      });
    } catch (error) {
      setMonitorError(
        error.message || "Unable to load pregnancy monitoring counts.",
      );
    } finally {
      setMonitorLoading(false);
    }
  }, [pregnancies, monitorFromDate, monitorToDate, monitorBarangay]);

  // Load the local-area tracker automatically when its tab is opened.
  // The `loading` guard prevents an early query against an empty pregnancy
  // list while the main pregnancy directory is still being fetched.
  // Changes to the date range, barangay, or pregnancy records recreate the
  // callback and automatically refresh the displayed counts.
  useEffect(() => {
    if (pregnancyView !== "tracker" || loading || !user?.id) return;
    loadPregnancyMonitoringCounts();
  }, [pregnancyView, loading, user?.id, loadPregnancyMonitoringCounts]);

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

  const paginatedPregnancies = useMemo(
    () =>
      filteredPregnancies.slice(
        (pregnancyPage - 1) * PAGE_SIZE,
        pregnancyPage * PAGE_SIZE,
      ),
    [filteredPregnancies, pregnancyPage],
  );
  const paginatedNurses = useMemo(
    () => nurses.slice((nursePage - 1) * PAGE_SIZE, nursePage * PAGE_SIZE),
    [nurses, nursePage],
  );
  const paginatedHomeVisits = useMemo(
    () =>
      homeVisits.slice(
        (homeVisitPage - 1) * PAGE_SIZE,
        homeVisitPage * PAGE_SIZE,
      ),
    [homeVisits, homeVisitPage],
  );
  const paginatedAncVisits = useMemo(
    () =>
      ancVisits.slice((ancVisitPage - 1) * PAGE_SIZE, ancVisitPage * PAGE_SIZE),
    [ancVisits, ancVisitPage],
  );
  const paginatedReferrals = useMemo(
    () =>
      referrals.slice((referralPage - 1) * PAGE_SIZE, referralPage * PAGE_SIZE),
    [referrals, referralPage],
  );

  useEffect(() => {
    setPregnancyPage(1);
  }, [search, phase]);

  useEffect(() => {
    setPregnancyPage((page) =>
      Math.min(
        page,
        Math.max(1, Math.ceil(filteredPregnancies.length / PAGE_SIZE)),
      ),
    );
  }, [filteredPregnancies.length]);

  useEffect(() => {
    setNursePage((page) =>
      Math.min(page, Math.max(1, Math.ceil(nurses.length / PAGE_SIZE))),
    );
  }, [nurses.length]);

  useEffect(() => {
    setHomeVisitPage(1);
    setAncVisitPage(1);
    setReferralPage(1);
  }, [selectedPregnancy?.id]);

  useEffect(() => {
    setHomeVisitPage((page) =>
      Math.min(page, Math.max(1, Math.ceil(homeVisits.length / PAGE_SIZE))),
    );
  }, [homeVisits.length]);

  useEffect(() => {
    setAncVisitPage((page) =>
      Math.min(page, Math.max(1, Math.ceil(ancVisits.length / PAGE_SIZE))),
    );
  }, [ancVisits.length]);

  useEffect(() => {
    setReferralPage((page) =>
      Math.min(page, Math.max(1, Math.ceil(referrals.length / PAGE_SIZE))),
    );
  }, [referrals.length]);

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
      const assignedBarangay =
        pregnancy?.resident?.households?.local_areas?.barangays;
      const role = String(user?.role || "").toLowerCase();
      const assignedBarangayIds =
        role === "midwife" ? getAssignedBarangayIds(user) : new Set();
      const inScope =
        role === "midwife"
          ? assignedBarangay?.id != null &&
            assignedBarangayIds.has(String(assignedBarangay.id))
          : role === "nurse" &&
            user?.district_id != null &&
            assignedBarangay?.district_id != null &&
            String(assignedBarangay.district_id) === String(user.district_id) &&
            hasNurseAuthorization;
      if (!inScope)
        throw new Error(
          "This pregnancy is outside your authorized monitoring area.",
        );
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
    setEditPatientProfile(
      !selectedPregnancy?.civil_status || !selectedPregnancy?.husband_name,
    );
    const initialForm = {
      ...emptyAncForm,
      ...row.vitals,
      civil_status: selectedPregnancy?.civil_status || "",
      husband_name: selectedPregnancy?.husband_name || "",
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

    setEditPatientProfile(false);
    const form = {
      ...emptyAncForm,
      civil_status: selectedPregnancy?.civil_status || "",
      husband_name: selectedPregnancy?.husband_name || "",
    };

    Object.keys(form).forEach((key) => {
      if (
        key !== "civil_status" &&
        key !== "husband_name" &&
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

      // Civil status and husband/partner name belong to the pregnancy profile,
      // not to each ANC visit. Only persist non-empty values when first entered
      // or when the Midwife explicitly enables profile editing.
      const profilePayload = {};
      const nextCivilStatus = String(ancForm.civil_status || "").trim();
      const nextHusbandName = String(ancForm.husband_name || "").trim();
      if (
        nextCivilStatus &&
        nextCivilStatus !== String(selectedPregnancy.civil_status || "").trim()
      )
        profilePayload.civil_status = nextCivilStatus;
      if (
        nextHusbandName &&
        nextHusbandName !== String(selectedPregnancy.husband_name || "").trim()
      )
        profilePayload.husband_name = nextHusbandName;

      if (Object.keys(profilePayload).length) {
        if (navigator.onLine) {
          const { data: updatedProfile, error: profileError } = await supabase
            .from("pregnant_women")
            .update({ ...profilePayload, updated_at: new Date().toISOString() })
            .eq("id", selectedPregnancy.id)
            .select("id, civil_status, husband_name")
            .single();
          if (profileError) throw profileError;
          if (!updatedProfile?.id)
            throw new Error("Patient identification details were not saved.");
          const mergedProfile = { ...selectedPregnancy, ...updatedProfile };
          setSelectedPregnancy(mergedProfile);
          setPregnancies((previous) =>
            previous.map((item) =>
              String(item.id) === String(selectedPregnancy.id)
                ? { ...item, ...updatedProfile }
                : item,
            ),
          );
        } else {
          await queueClinicalOffline(
            "pregnant_women",
            "update",
            selectedPregnancy.id,
            selectedPregnancy.id,
            { ...profilePayload, updated_at: new Date().toISOString() },
            "Update patient identification details",
          );
          setSelectedPregnancy((previous) => ({
            ...previous,
            ...profilePayload,
          }));
        }
      }

      const payload = {
        pregnant_woman_id: selectedPregnancy.id,
      };

      Object.keys(ancForm).forEach((field) => {
        /*
         * Do not send assessment fields as separate Supabase columns.
         * They are combined into overall_assessment below.
         */
        if (
          field === "civil_status" ||
          field === "husband_name" ||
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

      // Store Birth Plan as a dedicated database field, not inside
      // overall_assessment. This payload is also used by the offline queue.
      payload.birth_plan = String(ancForm.birth_plan ?? "").trim() || null;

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
      setEditPatientProfile(false);

      await openPregnancy({ ...selectedPregnancy, ...profilePayload });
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
      breastfeeding_initiated: false,
      breastfeeding_initiation_datetime: "",
      breastfeeding_initiation_type: "",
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
            breastfeeding_initiated: delivery.breastfeeding_initiated ?? false,
            breastfeeding_initiation_datetime:
              delivery.breastfeeding_initiation_datetime || "",
            breastfeeding_initiation_type:
              delivery.breastfeeding_initiation_type || "",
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
          breastfeeding_initiated: Boolean(outcomeForm.breastfeeding_initiated),
          breastfeeding_initiation_datetime:
            outcomeForm.breastfeeding_initiation_datetime || null,
          breastfeeding_initiation_type:
            outcomeForm.breastfeeding_initiation_type || null,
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
                    {paginatedNurses.map((nurse) => {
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
                <Pagination
                  currentPage={nursePage}
                  totalItems={nurses.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setNursePage}
                  label="Nurses"
                />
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
            <div className="flex flex-wrap gap-2 rounded-xl border bg-white p-2 shadow-sm">
              <button
                type="button"
                onClick={() => setPregnancyView("records")}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${pregnancyView === "records" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                Pregnancy Records
              </button>
              <button
                type="button"
                onClick={() => setPregnancyView("tracker")}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${pregnancyView === "tracker" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                Monitoring by Local Area
              </button>
            </div>

            {pregnancyView === "tracker" ? (
              <section className="space-y-4 rounded-xl border bg-white p-4 shadow-sm">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                    <HeartPulse size={20} className="text-teal-700" />
                    Pregnancy Monitoring Tracker
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Distinct pregnant women with at least one recorded ANC or
                    home visit during the selected date range, grouped by
                    barangay and local area. Each woman is counted once.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-sm font-medium text-slate-700">
                    From Date
                    <input
                      type="date"
                      value={monitorFromDate}
                      max={monitorToDate || undefined}
                      onChange={(event) =>
                        setMonitorFromDate(event.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2.5"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    To Date
                    <input
                      type="date"
                      value={monitorToDate}
                      min={monitorFromDate || undefined}
                      onChange={(event) => setMonitorToDate(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2.5"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Barangay
                    <select
                      value={monitorBarangay}
                      onChange={(event) =>
                        setMonitorBarangay(event.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5"
                    >
                      <option value="all">All assigned barangays</option>
                      {[
                        ...new Map(
                          pregnancies
                            .map((pregnancy) => {
                              const barangay =
                                pregnancy?.resident?.households?.local_areas
                                  ?.barangays;
                              return barangay?.id != null
                                ? [String(barangay.id), barangay]
                                : null;
                            })
                            .filter(Boolean),
                        ).values(),
                      ]
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((barangay) => (
                          <option key={barangay.id} value={String(barangay.id)}>
                            {barangay.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    Reporting period: {formatDate(monitorFromDate)} –{" "}
                    {formatDate(monitorToDate)}
                  </p>
                  <button
                    type="button"
                    onClick={loadPregnancyMonitoringCounts}
                    disabled={monitorLoading || !online}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <RefreshCw size={15} />{" "}
                    {monitorLoading ? "Refreshing..." : "Refresh Counts"}
                  </button>
                </div>
                {monitorError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {monitorError}
                  </p>
                )}
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[650px] text-sm">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="border-b px-3 py-3 text-left">
                          Barangay
                        </th>
                        <th className="border-b px-3 py-3 text-left">
                          Local Area
                        </th>
                        <th className="border-b px-3 py-3 text-center">
                          Pregnant Women Monitored
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {monitorLoading ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-3 py-8 text-center text-slate-500"
                          >
                            Loading monitoring counts...
                          </td>
                        </tr>
                      ) : monitorCounts.rows.length ? (
                        monitorCounts.rows.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="border-b px-3 py-3 text-slate-700">
                              {row.barangayName}
                            </td>
                            <td className="border-b px-3 py-3 font-medium text-slate-700">
                              {row.name}
                            </td>
                            <td className="border-b px-3 py-3 text-center font-semibold tabular-nums text-teal-800">
                              {row.count}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-3 py-8 text-center text-slate-500"
                          >
                            No local areas or monitored pregnancies found for
                            this selection.
                          </td>
                        </tr>
                      )}
                      <tr className="bg-teal-50">
                        <th
                          colSpan={2}
                          className="border-t-2 border-teal-200 px-3 py-3 text-left font-bold text-teal-900"
                        >
                          TOTAL
                        </th>
                        <td className="border-l border-t-2 border-teal-200 px-3 py-3 text-center text-base font-bold tabular-nums text-teal-900">
                          {monitorCounts.total}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-slate-500">
                  Counts include women with at least one ANC visit or home visit
                  dated within the selected period. Multiple visits by the same
                  woman count once. Areas with zero visits remain visible.
                </p>
              </section>
            ) : (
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
                          paginatedPregnancies.map((pregnancy) => {
                            const resident = pregnancy.resident;
                            const household = resident?.households;
                            const localArea = household?.local_areas;
                            const barangay = localArea?.barangays;
                            const checkupStatus = getCheckupStatus(
                              pregnancy.next_visit_date,
                              pregnancy.status,
                            );

                            return (
                              <tr
                                key={pregnancy.id}
                                className="hover:bg-gray-50"
                              >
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
                                    <Activity
                                      size={16}
                                      className="text-blue-500"
                                    />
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
                                          {checkupStatus.daysUntil === 1
                                            ? ""
                                            : "s"}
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
                                  ) : smsLogFor(pregnancy)?.status ===
                                    "sent" ? (
                                    <span className="font-semibold text-green-700">
                                      SMS sent
                                    </span>
                                  ) : smsLogFor(pregnancy) ? (
                                    <span className="font-semibold text-amber-700">
                                      {String(
                                        smsLogFor(pregnancy).status ||
                                          "Pending",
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
                  <Pagination
                    currentPage={pregnancyPage}
                    totalItems={filteredPregnancies.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setPregnancyPage}
                    label="Pregnancy records"
                  />
                </div>
              </>
            )}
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
                <section className="rounded-xl border-2 border-gray-200 bg-white p-5 shadow-sm sm:p-6">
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

                {user?.role === "midwife" && (
                  <MaternalDeathSection
                    key={`maternal-death-${selectedPregnancy.id}`}
                    pregnancy={selectedPregnancy}
                    user={user}
                    online={online}
                  />
                )}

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
                          {paginatedHomeVisits.map((visit) => (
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
                    <Pagination
                      currentPage={homeVisitPage}
                      totalItems={homeVisits.length}
                      pageSize={PAGE_SIZE}
                      onPageChange={setHomeVisitPage}
                      label="Home visits"
                    />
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

                  {/* Mobile-friendly ANC cards: avoids squeezing table columns
                      inside the narrow pregnancy-details modal. */}
                  <div className="space-y-3 p-3 sm:p-4 md:hidden">
                    {ancVisits.length === 0 ? (
                      <p className="py-3 text-sm text-gray-500">
                        No ANC visits recorded yet.
                      </p>
                    ) : (
                      paginatedAncVisits.map((visit) => {
                        const assessmentEntries = getAssessmentDisplayEntries(
                          visit.overall_assessment,
                        );
                        return (
                          <article
                            key={`mobile-${visit.id}`}
                            className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h4 className="font-semibold text-gray-900">
                                  ANC Visit #{visit.visit_number}
                                </h4>
                                <p className="mt-0.5 text-xs text-gray-500">
                                  {formatDate(visit.visit_date)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditAnc(visit)}
                                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                                  title="Edit ANC visit"
                                >
                                  <Edit size={14} />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteAnc(visit)}
                                  disabled={
                                    saving ||
                                    syncing ||
                                    !online ||
                                    user?.role !== "midwife"
                                  }
                                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                                  title="Delete ANC visit (online only)"
                                >
                                  <Trash2 size={14} />
                                  Delete
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 grid grid-cols-2 gap-2">
                              {[
                                [
                                  "Gestational age",
                                  visit.gestational_age_weeks
                                    ? `${visit.gestational_age_weeks} weeks`
                                    : "—",
                                ],
                                [
                                  "Blood pressure",
                                  visit.systolic_bp || visit.diastolic_bp
                                    ? `${visit.systolic_bp || "—"}/${visit.diastolic_bp || "—"}`
                                    : "—",
                                ],
                                [
                                  "Weight",
                                  visit.weight_kg
                                    ? `${visit.weight_kg} kg`
                                    : "—",
                                ],
                              ].map(([label, value]) => (
                                <div
                                  key={label}
                                  className="min-w-0 rounded-lg bg-gray-50 px-3 py-2"
                                >
                                  <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                                    {label}
                                  </p>
                                  <p className="mt-1 break-words text-sm font-semibold text-gray-800">
                                    {value}
                                  </p>
                                </div>
                              ))}
                            </div>

                            <div className="mt-3">
                              {assessmentEntries.length ? (
                                <details className="group min-w-0 rounded-lg border border-blue-100 bg-blue-50/40">
                                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium text-blue-700">
                                    <span className="min-w-0">
                                      View assessment (
                                      {assessmentEntries.length}{" "}
                                      {assessmentEntries.length === 1
                                        ? "item"
                                        : "items"}
                                      )
                                    </span>
                                    <span className="shrink-0 text-xs text-gray-500 group-open:hidden">
                                      Expand
                                    </span>
                                    <span className="hidden shrink-0 text-xs text-gray-500 group-open:inline">
                                      Collapse
                                    </span>
                                  </summary>
                                  <div className="grid grid-cols-1 gap-2 border-t border-blue-100 p-3">
                                    {assessmentEntries.map((item) => (
                                      <div
                                        key={item.field}
                                        className="min-w-0 rounded-md bg-white p-2.5"
                                      >
                                        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                                          {item.label}
                                        </p>
                                        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-800">
                                          {item.value}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              ) : (
                                <p className="text-xs text-gray-400">
                                  No assessment notes recorded.
                                </p>
                              )}
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    {ancVisits.length === 0 ? (
                      <p className="p-5 text-sm text-gray-500">
                        No ANC visits recorded yet.
                      </p>
                    ) : (
                      <table className="w-full table-fixed text-sm">
                        <colgroup>
                          <col style={{ width: "9%" }} />
                          <col style={{ width: "11%" }} />
                          <col style={{ width: "13%" }} />
                          <col style={{ width: "10%" }} />
                          <col style={{ width: "10%" }} />
                          <col style={{ width: "39%" }} />
                          <col style={{ width: "8%" }} />
                        </colgroup>
                        <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-3">Visit</th>
                            <th className="px-3 py-3">Date</th>
                            <th className="px-3 py-3">Gestational Age</th>
                            <th className="px-3 py-3">BP</th>
                            <th className="px-3 py-3">Weight</th>
                            <th className="px-3 py-3">Assessment & Advice</th>
                            <th className="px-3 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {paginatedAncVisits.map((visit) => {
                            const assessmentEntries =
                              getAssessmentDisplayEntries(
                                visit.overall_assessment,
                              );
                            return (
                              <tr
                                key={visit.id}
                                className="align-top hover:bg-gray-50/70"
                              >
                                <td className="px-3 py-3 font-semibold text-gray-800">
                                  ANC #{visit.visit_number}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap text-gray-700">
                                  {formatDate(visit.visit_date)}
                                </td>
                                <td className="px-3 py-3 text-gray-700">
                                  {visit.gestational_age_weeks
                                    ? `${visit.gestational_age_weeks} weeks`
                                    : "—"}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap text-gray-700">
                                  {visit.systolic_bp || visit.diastolic_bp
                                    ? `${visit.systolic_bp || "—"}/${visit.diastolic_bp || "—"}`
                                    : "—"}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap text-gray-700">
                                  {visit.weight_kg
                                    ? `${visit.weight_kg} kg`
                                    : "—"}
                                </td>
                                <td className="px-3 py-3">
                                  {assessmentEntries.length ? (
                                    <details className="group rounded-lg border border-gray-200 bg-gray-50/70">
                                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium text-blue-700 hover:bg-blue-50">
                                        <span>
                                          View assessment (
                                          {assessmentEntries.length}{" "}
                                          {assessmentEntries.length === 1
                                            ? "item"
                                            : "items"}
                                          )
                                        </span>
                                        <span className="text-xs text-gray-500 group-open:hidden">
                                          Expand
                                        </span>
                                        <span className="hidden text-xs text-gray-500 group-open:inline">
                                          Collapse
                                        </span>
                                      </summary>
                                      <div className="grid grid-cols-1 gap-2 border-t border-gray-200 p-3 md:grid-cols-2">
                                        {assessmentEntries.map((item) => (
                                          <div
                                            key={item.field}
                                            className="min-w-0 rounded-md bg-white p-2.5"
                                          >
                                            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                                              {item.label}
                                            </div>
                                            <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-800">
                                              {item.value}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </details>
                                  ) : (
                                    <span className="text-gray-400">
                                      No assessment notes recorded.
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-3">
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
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <Pagination
                    currentPage={ancVisitPage}
                    totalItems={ancVisits.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setAncVisitPage}
                    label="ANC visits"
                  />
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
                      paginatedReferrals.map((referral) => (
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
                  <Pagination
                    currentPage={referralPage}
                    totalItems={referrals.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setReferralPage}
                    label="Referrals"
                  />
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
          <form onSubmit={saveAnc} className="space-y-7 text-base">
            <DraftStatus status={draftStatus} onDiscard={discardActiveDraft} />
            <div className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 text-base leading-relaxed text-blue-950">
              <p className="font-bold text-lg">How to complete this form</p>
              <p className="mt-1">
                Work from the first section to the last. Read each heading
                before entering information. Use the checkboxes for items that
                were actually observed or completed. Leave an item blank if it
                was not assessed.
              </p>
              <p className="mt-2 font-semibold">
                Please review all entries before selecting Save ANC Visit.
              </p>
            </div>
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

            <FormSection
              title="Patient Identification Details"
              icon={UserRound}
            >
              <p className="mb-3 text-xs text-gray-500">
                Civil status and husband/partner name are saved once in the
                pregnancy profile. They are reused for future ANC visits. Use
                Edit patient details only when the profile needs correction. The
                assessment provider is recorded separately for every ANC visit.
              </p>
              {(selectedPregnancy?.civil_status ||
                selectedPregnancy?.husband_name) && (
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setEditPatientProfile((value) => !value)}
                    className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                  >
                    {editPatientProfile
                      ? "Cancel profile editing"
                      : "Edit patient details"}
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Civil Status"
                  value={ancForm.civil_status}
                  onChange={(value) => handleAncChange("civil_status", value)}
                  placeholder="e.g. Single / Married / Widowed"
                  readOnly={
                    Boolean(selectedPregnancy?.civil_status) &&
                    !editPatientProfile
                  }
                />
                <FormInput
                  label="Name of Husband / Partner"
                  value={ancForm.husband_name}
                  onChange={(value) => handleAncChange("husband_name", value)}
                  readOnly={
                    Boolean(selectedPregnancy?.husband_name) &&
                    !editPatientProfile
                  }
                />
              </div>
            </FormSection>

            <FormSection
              title="1. QUICK CHECK (B2) / RAM (B3 TO B7) – ASK, LOOK, LISTEN AND FEEL"
              icon={AlertTriangle}
            >
              <p className="mb-3 text-xs text-gray-500">
                Mark observed or reported danger signs. An unchecked item means
                not marked in this assessment, not a confirmed negative finding.
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "quick_check_convulsing",
                  "quick_check_looks_ill",
                  "quick_check_unconscious",
                  "quick_check_severe_pallor",
                  "quick_check_difficult_breathing",
                  "quick_check_cold_skin_weak_pulse",
                  "quick_check_in_labor",
                  "quick_check_delivery_imminent",
                  "quick_check_epigastric_pain",
                  "preeclampsia_severe_headache",
                  "preeclampsia_blurred_vision",
                  "preeclampsia_epigastric_pain",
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

            <FormSection title="CHECK VITAL SIGNS" icon={Activity}>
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
              title="2. ASK CHECK RECORD (C2) – FIRST VISIT: PAST OBSTETRICAL HISTORY"
              icon={ClipboardList}
            >
              <p className="mb-3 text-xs text-gray-500">
                Complete these history items during the first ANC visit, or
                update them when verified. They are stored with the ANC
                assessment notes and do not require new database columns.
              </p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Age at Menarche"
                  type="number"
                  value={ancForm.age_at_menarche}
                  onChange={(value) =>
                    handleAncChange("age_at_menarche", value)
                  }
                />
                <FormInput
                  label="Date of Last Delivery"
                  type="date"
                  value={ancForm.date_of_last_delivery}
                  onChange={(value) =>
                    handleAncChange("date_of_last_delivery", value)
                  }
                />
                <FormTextArea
                  label="Previous Stillbirths / Neonatal Deaths (specify)"
                  value={ancForm.prior_stillbirth_or_neonatal_death}
                  onChange={(value) =>
                    handleAncChange("prior_stillbirth_or_neonatal_death", value)
                  }
                />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  "prior_cesarean_section",
                  "prior_instrumental_delivery",
                  "prior_third_degree_tear",
                  "prior_heavy_bleeding_delivery",
                  "prior_convulsions",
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
                <FormTextArea
                  label="Past Medical Conditions (DM, hypertension, TB, asthma, heart conditions; write NONE if none)"
                  value={ancForm.past_medical_conditions}
                  onChange={(value) =>
                    handleAncChange("past_medical_conditions", value)
                  }
                />
              </div>
            </FormSection>

            <FormSection title="3. ALL VISITS (C2)" icon={ClipboardList}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormInput
                  label="Age of Gestation (weeks)"
                  type="number"
                  value={ancForm.gestational_age_weeks}
                  readOnly
                />
                <FormTextArea
                  label="Where do you plan to deliver? (check Birth Emergency Plan)"
                  value={ancForm.birth_plan}
                  onChange={(value) => handleAncChange("birth_plan", value)}
                />
                <CheckboxField
                  label="Any vaginal bleeding since last visit?"
                  checked={ancForm.vaginal_bleeding}
                  onChange={(value) =>
                    handleAncChange("vaginal_bleeding", value)
                  }
                />
                <CheckboxField
                  label="Is baby moving? (after 16 weeks)"
                  checked={ancForm.fetal_movement}
                  onChange={(value) => handleAncChange("fetal_movement", value)}
                />
                <FormInput
                  label="Fundic Height (cm)"
                  type="number"
                  value={ancForm.fundal_height_cm}
                  onChange={(value) =>
                    handleAncChange("fundal_height_cm", value)
                  }
                />
                <FormInput
                  label="Weight (kg)"
                  type="number"
                  value={ancForm.weight_kg}
                  onChange={(value) => handleAncChange("weight_kg", value)}
                />
                <CheckboxField
                  label="Edema"
                  checked={ancForm.edema}
                  onChange={(value) => handleAncChange("edema", value)}
                />
                <FormTextArea
                  label="Do you have any concern? If none, write down NONE."
                  value={ancForm.concerns}
                  onChange={(value) => handleAncChange("concerns", value)}
                />
              </div>
            </FormSection>

            <FormSection title="4. THIRD TRIMESTER (C2)" icon={Baby}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Fetal Heart Rate (beats per minute)"
                  type="number"
                  value={ancForm.fetal_heart_rate}
                  onChange={(value) =>
                    handleAncChange("fetal_heart_rate", value)
                  }
                />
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
              title="5. CHECK FOR PRE-ECLAMPSIA (C3)"
              icon={HeartPulse}
            >
              <p className="mb-3 text-xs text-gray-500">
                Record the repeat measurement only when the recommended rest and
                reassessment have actually been completed. Follow the current
                clinical protocol for urgent findings.
              </p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormInput
                  label="Repeat BP after rest (e.g. 150/95 mmHg)"
                  value={ancForm.preeclampsia_repeat_bp}
                  onChange={(value) =>
                    handleAncChange("preeclampsia_repeat_bp", value)
                  }
                />
                <FormInput
                  label="Rest duration before repeat BP (minutes)"
                  type="number"
                  value={ancForm.preeclampsia_rest_minutes}
                  onChange={(value) =>
                    handleAncChange("preeclampsia_rest_minutes", value)
                  }
                />
                <CheckboxField
                  label="Blood pressure was repeated after rest"
                  checked={ancForm.preeclampsia_bp_rechecked}
                  onChange={(value) =>
                    handleAncChange("preeclampsia_bp_rechecked", value)
                  }
                />
              </div>
              <div className="mt-4">
                <FormInput
                  label="Check protein in urine (- / + / ++)"
                  value={ancForm.urine_protein}
                  onChange={(value) => handleAncChange("urine_protein", value)}
                />
              </div>
            </FormSection>

            <FormSection title="6. CHECK FOR ANEMIA (C4)" icon={HeartPulse}>
              <div className="mb-3 text-sm font-semibold text-gray-800">
                ASK, CHECK, RECORD
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <FormInput
                  label="Hgb measured? If so, write down the value (g/dL)"
                  type="number"
                  step="0.1"
                  value={ancForm.hemoglobin}
                  onChange={(value) => handleAncChange("hemoglobin", value)}
                />
                <CheckboxField
                  label="Do you get tired easily?"
                  checked={ancForm.anemia_tiredness}
                  onChange={(value) =>
                    handleAncChange("anemia_tiredness", value)
                  }
                />
                <CheckboxField
                  label="Are you breathless (short of breath) during routine household work?"
                  checked={ancForm.anemia_shortness_of_breath}
                  onChange={(value) =>
                    handleAncChange("anemia_shortness_of_breath", value)
                  }
                />
                <CheckboxField
                  label="Look for conjunctival and palmar pallor. Are they pale?"
                  checked={ancForm.anemia_pallor}
                  onChange={(value) => handleAncChange("anemia_pallor", value)}
                />
                <CheckboxField
                  label="Is the RR more than 30/min?"
                  checked={ancForm.anemia_rr_over_30}
                  onChange={(value) =>
                    handleAncChange("anemia_rr_over_30", value)
                  }
                />
              </div>
            </FormSection>

            <FormSection
              title="7. DOES THE PATIENT HAVE ONE OF THE FOLLOWING OBSERVED SIGNS OR VOLUNTEERED PROBLEMS?"
              icon={AlertTriangle}
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[
                  "no_fetal_movement",
                  "ruptured_membranes",
                  "fever_or_burning_urination",
                  "vaginal_discharge",
                  "coughing_or_breathing_difficulty",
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
                <FormTextArea
                  label="Current medical condition (DM, HPN, TB, Asthma, Cardiac condition) – Specify"
                  value={ancForm.current_medical_condition}
                  onChange={(value) =>
                    handleAncChange("current_medical_condition", value)
                  }
                />
              </div>
            </FormSection>

            <FormSection
              title="8. PHYSICAL EXAMINATION FINDING"
              icon={Stethoscope}
            >
              <p className="mb-3 text-sm text-gray-600">
                Check for Nutrition, Skin, Head and Neck, Heart and Lungs,
                Breast/Nipple, Extremities, and write down any abnormal
                findings.
              </p>
              <FormTextArea
                label="Physical Examination Findings"
                value={ancForm.physical_exam_findings}
                onChange={(value) =>
                  handleAncChange("physical_exam_findings", value)
                }
              />
            </FormSection>

            <FormSection
              title="9. OTHER LABORATORY FINDINGS – FHSIS B1 MATERNAL ASSESSMENT AND SCREENING"
              icon={ClipboardList}
            >
              <p className="mb-3 text-xs text-gray-500">
                Record other laboratory findings and the additional FHSIS B1
                maternal assessment and screening data. Structured B1 fields are
                saved to maternal_assessments and linked to this ANC visit.
                Record only services and screening results actually performed.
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
                    <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
                      Td Dose Number
                    </label>
                    <select
                      value={ancForm.td_dose_number}
                      onChange={(event) =>
                        handleAncChange("td_dose_number", event.target.value)
                      }
                      className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 bg-white px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
                        <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
                          {item.label} Result
                        </label>
                        <select
                          value={ancForm[item.field]}
                          onChange={(event) =>
                            handleAncChange(item.field, event.target.value)
                          }
                          className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 bg-white px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
                    <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
                      Anemia Classification
                    </label>
                    <select
                      value={ancForm.anemia_status}
                      onChange={(event) =>
                        handleAncChange("anemia_status", event.target.value)
                      }
                      className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 bg-white px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
                    <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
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
                      className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 bg-white px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
              title="10. ASSESS FOR OTHER PROBLEMS (H1-H4)"
              icon={ClipboardList}
            >
              <p className="mb-3 text-xs text-gray-500">
                Document the specific concern, support required, and action or
                referral taken. Do not assume a special-needs category if it has
                not been assessed.
              </p>
              <CheckboxField
                label="Special needs identified"
                checked={ancForm.special_needs_identified}
                onChange={(value) =>
                  handleAncChange("special_needs_identified", value)
                }
              />
              <div className="mt-3">
                <FormTextArea
                  label="Special needs / assessment details"
                  value={ancForm.special_needs_assessment}
                  onChange={(value) =>
                    handleAncChange("special_needs_assessment", value)
                  }
                />
              </div>
            </FormSection>

            <FormSection
              title="11. INFORM AND COUNSEL ON HIV (G2-G3)"
              icon={ClipboardList}
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {["hiv_counseling", "infant_feeding_counseling"].map(
                  (field) => (
                    <CheckboxField
                      key={field}
                      label={booleanLabels[field]}
                      checked={ancForm[field]}
                      onChange={(value) => handleAncChange(field, value)}
                    />
                  ),
                )}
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

            <FormSection title="12. PREVENTIVE MEASURE (C12)" icon={HeartPulse}>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <CheckboxField
                  label="Tetanus toxoid given (TT1-TT5); specify dose above"
                  checked={ancForm.tetanus_toxoid}
                  onChange={(value) => handleAncChange("tetanus_toxoid", value)}
                />
                <CheckboxField
                  label="No. of Iron / Folate tablets given"
                  checked={ancForm.iron_folate_given}
                  onChange={(value) =>
                    handleAncChange("iron_folate_given", value)
                  }
                />
                <CheckboxField
                  label="Oral Health (Examination and prophylaxis, at least once)"
                  checked={ancForm.oral_care_done}
                  onChange={(value) => handleAncChange("oral_care_done", value)}
                />
              </div>
            </FormSection>

            <FormSection title="13. ADVICE / COUNSELLING" icon={FileText}>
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
                  className="min-h-[50px] w-full rounded-lg border-2 border-blue-200 bg-white px-4 py-3 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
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
                {textAreaFields
                  .filter(([field]) =>
                    [
                      "self_care_advice",
                      "nutrition_advice",
                      "routine_followup_advice",
                      "labor_danger_signs_advice",
                      "breastfeeding_advice",
                      "newborn_screening_advice",
                    ].includes(field),
                  )
                  .map(([field, label]) => (
                    <FormTextArea
                      key={field}
                      label={label}
                      value={ancForm[field]}
                      onChange={(value) => handleAncChange(field, value)}
                    />
                  ))}
              </div>
            </FormSection>

            <FormSection
              title="14. DEVELOP AND ATTACH BIRTH AND EMERGENCY PLAN (C14) (M3)"
              icon={ClipboardList}
            >
              <FormTextArea
                label="Birth and Emergency Plan"
                value={ancForm.birth_emergency_plan}
                onChange={(value) =>
                  handleAncChange("birth_emergency_plan", value)
                }
              />
            </FormSection>

            <FormSection
              title="15. OVERALL ASSESSMENT AND MANAGEMENT (Treatment/Advice)"
              icon={FileText}
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormTextArea
                  label="Overall Assessment"
                  value={ancForm.overall_assessment}
                  onChange={(value) =>
                    handleAncChange("overall_assessment", value)
                  }
                />
                <FormTextArea
                  label="Management (Treatment/Advice)"
                  value={ancForm.management_advice}
                  onChange={(value) =>
                    handleAncChange("management_advice", value)
                  }
                />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormInput
                  label="Date of Next Visit (agreed upon with the woman)"
                  type="date"
                  value={ancForm.next_visit_date}
                  onChange={(value) =>
                    handleAncChange("next_visit_date", value)
                  }
                />
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <p className="text-xs text-gray-500">Assessment done by</p>
                  <p className="mt-1 text-sm font-semibold text-gray-800">
                    {fullName(user) !== "Unknown"
                      ? fullName(user)
                      : user?.username || user?.email || "Signed-in Midwife"}
                  </p>
                </div>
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
              <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
                Referral Status
              </label>
              <select
                value={referralStatus}
                onChange={(e) => setReferralStatus(e.target.value)}
                className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
              >
                <option value="pending">Pending</option>
                <option value="reviewed">Reviewed</option>
                <option value="action_taken">Action Taken</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
                Clinical Review Notes
              </label>
              <textarea
                rows={5}
                value={referralNotes}
                onChange={(e) => setReferralNotes(e.target.value)}
                className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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
              <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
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
                className="min-h-[50px] w-full rounded-lg border-2 border-gray-300 px-4 py-3 text-base text-gray-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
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

            <section className="space-y-3 rounded-xl border border-pink-200 bg-pink-50/40 p-4">
              <h3 className="font-semibold text-gray-800">
                Early Breastfeeding Initiation
              </h3>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(outcomeForm.breastfeeding_initiated)}
                  onChange={(e) =>
                    setOutcomeForm((prev) => ({
                      ...prev,
                      breastfeeding_initiated: e.target.checked,
                    }))
                  }
                />
                Breastfeeding initiated after birth
              </label>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-sm">
                  Date and time initiated
                  <input
                    type="datetime-local"
                    value={outcomeForm.breastfeeding_initiation_datetime || ""}
                    onChange={(e) =>
                      setOutcomeForm((prev) => ({
                        ...prev,
                        breastfeeding_initiation_datetime: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded border p-2"
                  />
                </label>
                <label className="text-sm">
                  Initiation timing
                  <select
                    value={outcomeForm.breastfeeding_initiation_type || ""}
                    onChange={(e) =>
                      setOutcomeForm((prev) => ({
                        ...prev,
                        breastfeeding_initiation_type: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded border p-2"
                  >
                    <option value="">Not recorded</option>
                    <option value="within_1_hour">
                      Within 1 hour after birth
                    </option>
                    <option value="after_1_hour">After 1 hour</option>
                    <option value="not_initiated">Not initiated</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-gray-500">
                Record actual initiation time where known. Do not infer
                initiation from breastfeeding advice or exclusive breastfeeding
                status.
              </p>
            </section>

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

function Pagination({
  currentPage,
  totalItems,
  pageSize = 8,
  onPageChange,
  label = "Records",
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="flex flex-col gap-3 border-t border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-gray-500" aria-live="polite">
        Showing {start}-{end} of {totalItems} {label.toLowerCase()}
      </p>
      <div className="flex items-center justify-between gap-2 sm:justify-end">
        <button
          type="button"
          onClick={() => onPageChange((page) => Math.max(1, page - 1))}
          disabled={currentPage <= 1}
          className="min-h-9 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <span className="min-w-20 text-center text-xs font-medium text-gray-600">
          Page {currentPage} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange((page) => Math.min(totalPages, page + 1))}
          disabled={currentPage >= totalPages}
          className="min-h-9 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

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
    <section className="rounded-xl border-2 border-gray-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-center gap-3 border-b-2 border-blue-100 pb-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-lg font-extrabold text-blue-800">
          <Icon size={22} />
        </span>
        <h3 className="text-lg font-bold leading-snug text-gray-900 sm:text-xl">
          {title}
        </h3>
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
      <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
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
        className={`min-h-[50px] w-full rounded-lg border-2 border-gray-300 px-4 py-3 text-base outline-none transition focus:ring-2 focus:ring-blue-200 ${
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
      <label className="mb-2 block text-base font-semibold leading-snug text-gray-900">
        {label}
      </label>
      <textarea
        rows={4}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[120px] w-full rounded-lg border-2 border-gray-300 bg-white px-4 py-3 text-base leading-relaxed outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-200"
      />
    </div>
  );
}

function CheckboxField({ label, checked, onChange }) {
  return (
    <label className="flex min-h-[56px] cursor-pointer items-center gap-4 rounded-xl border-2 border-gray-200 bg-white p-4 hover:border-blue-300 hover:bg-blue-50">
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-6 shrink-0 rounded border-2 border-gray-400 text-blue-700 focus:ring-2 focus:ring-blue-500"
      />
      <span className="text-base font-medium leading-snug text-gray-900">
        {label}
      </span>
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
        className={`flex max-h-[95vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${large ? "max-w-[1600px]" : "max-w-2xl"}`}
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
        <div className="overflow-y-auto p-4 sm:p-7">{children}</div>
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

function calculateAgeAtDeath(birthDate, deathDate) {
  if (!birthDate || !deathDate) return null;
  const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  const death = new Date(`${String(deathDate).slice(0, 10)}T00:00:00Z`);
  if (
    Number.isNaN(birth.getTime()) ||
    Number.isNaN(death.getTime()) ||
    death < birth
  )
    return null;
  let age = death.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    death.getUTCMonth() < birth.getUTCMonth() ||
    (death.getUTCMonth() === birth.getUTCMonth() &&
      death.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

function MaternalDeathSection({ pregnancy, user, online }) {
  const resident = pregnancy?.resident || {};
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({
    date_of_death: "",
    maternal_death_classification: "unspecified",
    cause_of_death: "",
    place_of_death: "",
    source_of_information: "",
    remarks: "",
  });

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (!online)
        throw new Error(
          "Connect to the internet to view maternal death records.",
        );
      const { data, error: queryError } = await supabase
        .from("mortality_records")
        .select("*")
        .eq("pregnant_woman_id", pregnancy.id)
        .eq("death_category", "maternal")
        .order("date_of_death", { ascending: false });
      if (queryError) throw queryError;
      setRecords(data || []);
    } catch (e) {
      setError(e?.message || "Unable to load maternal death records.");
    } finally {
      setLoading(false);
    }
  }, [pregnancy.id, online]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const submit = async (event) => {
    event.preventDefault();
    if (!online || saving) return;
    setError("");
    setSuccess("");

    if (!resident?.id || !resident?.birth_date || !resident?.sex) {
      setError(
        "The linked resident record must have a birth date and sex before a maternal death can be recorded.",
      );
      return;
    }
    if (!form.date_of_death) {
      setError("Enter the date of death.");
      return;
    }
    if (form.date_of_death > new Date().toISOString().slice(0, 10)) {
      setError("Date of death cannot be in the future.");
      return;
    }
    if (!form.cause_of_death.trim()) {
      setError("Enter the cause of death.");
      return;
    }
    if (editingRecord && editingRecord.verification_status !== "pending") {
      setError(
        "Only pending maternal death records can be edited. Verified records are locked.",
      );
      return;
    }
    if (
      !editingRecord &&
      records.some((row) => row.verification_status !== "rejected")
    ) {
      setError(
        "A maternal death record already exists for this pregnancy. Refresh the records or review the existing entry instead of creating a duplicate.",
      );
      return;
    }

    setSaving(true);
    try {
      const editableValues = {
        date_of_death: form.date_of_death,
        age_at_death_years: calculateAgeAtDeath(
          resident.birth_date,
          form.date_of_death,
        ),
        maternal_death_classification:
          form.maternal_death_classification || "unspecified",
        cause_of_death: form.cause_of_death.trim(),
        place_of_death: form.place_of_death.trim() || null,
        source_of_information: form.source_of_information.trim() || null,
        remarks: form.remarks.trim() || null,
        updated_at: new Date().toISOString(),
      };
      let data;
      if (editingRecord) {
        const result = await supabase
          .from("mortality_records")
          .update(editableValues)
          .eq("id", editingRecord.id)
          .eq("pregnant_woman_id", pregnancy.id)
          .eq("death_category", "maternal")
          .eq("verification_status", "pending")
          .select("*")
          .maybeSingle();
        if (result.error) throw result.error;
        if (!result.data)
          throw new Error(
            "The record was not updated. It may no longer be pending.",
          );
        data = result.data;
      } else {
        const result = await supabase
          .from("mortality_records")
          .insert({
            resident_id: resident.id,
            pregnant_woman_id: pregnancy.id,
            child_health_record_id: null,
            deceased_name: fullName(resident),
            sex: resident.sex,
            date_of_birth: resident.birth_date,
            ...editableValues,
            death_category: "maternal",
            verification_status: "pending",
            verified_by: null,
            verified_at: null,
            recorded_by: user?.id || null,
          })
          .select("*")
          .single();
        if (result.error) throw result.error;
        data = result.data;
      }
      setRecords((previous) =>
        editingRecord
          ? previous.map((row) =>
              String(row.id) === String(data.id) ? data : row,
            )
          : [data, ...previous],
      );
      setEditingRecord(null);
      setForm({
        date_of_death: "",
        maternal_death_classification: "unspecified",
        cause_of_death: "",
        place_of_death: "",
        source_of_information: "",
        remarks: "",
      });
      setShowForm(false);
      setSuccess(
        editingRecord
          ? "Pending maternal death record updated."
          : "Maternal death record saved and marked Pending Verification.",
      );
    } catch (e) {
      setError(e?.message || "Unable to save maternal death record.");
    } finally {
      setSaving(false);
    }
  };

  const editPendingRecord = (record) => {
    if (!online || record?.verification_status !== "pending") return;
    setEditingRecord(record);
    setForm({
      date_of_death: record.date_of_death || "",
      maternal_death_classification:
        record.maternal_death_classification || "unspecified",
      cause_of_death: record.cause_of_death || "",
      place_of_death: record.place_of_death || "",
      source_of_information: record.source_of_information || "",
      remarks: record.remarks || "",
    });
    setError("");
    setSuccess("");
    setShowForm(true);
  };

  const verifyRecord = async (record) => {
    if (!online || verifyingId) return;
    if (
      !window.confirm(
        "Verify this maternal death record? Only verify after checking the source information and supporting documentation.",
      )
    )
      return;
    setVerifyingId(record.id);
    setError("");
    setSuccess("");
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
        .eq("pregnant_woman_id", pregnancy.id)
        .eq("death_category", "maternal")
        .eq("verification_status", "pending")
        .select("*")
        .single();
      if (updateError) throw updateError;
      setRecords((previous) =>
        previous.map((row) => (row.id === data.id ? data : row)),
      );
      setSuccess("Maternal death record verified.");
    } catch (e) {
      setError(e?.message || "Unable to verify maternal death record.");
    } finally {
      setVerifyingId(null);
    }
  };

  const hasOpenRecord = records.some(
    (row) => row.verification_status !== "rejected",
  );

  return (
    <section className="space-y-4 rounded-xl border border-rose-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <HeartPulse size={19} className="text-rose-600" />
            <h3 className="font-semibold text-gray-800">
              Maternal Death Record
            </h3>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Record a maternal death linked to this woman's pregnancy. New
            entries require verification.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={loadRecords}
            disabled={!online || loading}
            className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
          >
            <RefreshCw size={14} className="mr-1 inline" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setError("");
              setSuccess("");
              if (showForm) {
                setShowForm(false);
                setEditingRecord(null);
              } else {
                setEditingRecord(null);
                setForm({
                  date_of_death: "",
                  maternal_death_classification: "unspecified",
                  cause_of_death: "",
                  place_of_death: "",
                  source_of_information: "",
                  remarks: "",
                });
                setShowForm(true);
              }
            }}
            disabled={!online || hasOpenRecord}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={14} /> Record Maternal Death
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-lg bg-rose-50 p-4 text-sm sm:grid-cols-2">
        <div>
          <span className="text-gray-500">Mother</span>
          <p className="font-semibold text-gray-900">{fullName(resident)}</p>
        </div>
        <div>
          <span className="text-gray-500">Linked pregnancy record</span>
          <p className="font-semibold text-gray-900">#{pregnancy.id}</p>
        </div>
      </div>

      {!online && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Maternal death records require an internet connection and are not
          saved offline.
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
      {success && (
        <p
          role="status"
          className="rounded-lg bg-green-50 p-3 text-sm text-green-700"
        >
          {success}
        </p>
      )}

      {showForm && (
        <form
          onSubmit={submit}
          className="space-y-4 rounded-lg border border-rose-100 p-4"
        >
          <h4 className="font-semibold text-gray-900">
            New Maternal Death Entry
          </h4>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-gray-700">
              Date of Death *
              <input
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                required
                value={form.date_of_death}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    date_of_death: e.target.value,
                  }))
                }
                className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Maternal Death Classification *
              <select
                required
                value={form.maternal_death_classification}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    maternal_death_classification: e.target.value,
                  }))
                }
                className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2"
              >
                <option value="direct">Direct</option>
                <option value="indirect">Indirect</option>
                <option value="late">Late</option>
                <option value="unspecified">Unspecified / For Review</option>
              </select>
            </label>
            <label className="text-sm font-medium text-gray-700 sm:col-span-2">
              Cause of Death *
              <textarea
                required
                rows={2}
                value={form.cause_of_death}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    cause_of_death: e.target.value,
                  }))
                }
                placeholder="Enter the documented cause of death."
                className="mt-1 w-full rounded-lg border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Place of Death
              <input
                value={form.place_of_death}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    place_of_death: e.target.value,
                  }))
                }
                placeholder="Hospital, health facility, home, etc."
                className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Source of Information
              <input
                value={form.source_of_information}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    source_of_information: e.target.value,
                  }))
                }
                placeholder="Death certificate, facility report, informant..."
                className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700 sm:col-span-2">
              Remarks
              <textarea
                rows={2}
                value={form.remarks}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, remarks: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border px-3 py-2"
              />
            </label>
          </div>
          <p className="text-xs text-gray-500">
            The mother's name, sex, date of birth, resident ID, and pregnancy ID
            are taken from the existing records. The age at death is calculated
            automatically.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingRecord(null);
              }}
              className="rounded-lg border px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !online}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Save size={15} />{" "}
              {saving
                ? "Saving..."
                : editingRecord
                  ? "Update Pending Record"
                  : "Save Pending Record"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">
          Loading maternal death records...
        </p>
      ) : records.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-gray-500">
          No maternal death record has been entered for this pregnancy.
        </p>
      ) : (
        <div className="space-y-3">
          {records.map((record) => (
            <article key={record.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-gray-900">
                  Date of Death: {formatDate(record.date_of_death)}
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    record.verification_status === "verified"
                      ? "bg-green-100 text-green-800"
                      : record.verification_status === "rejected"
                        ? "bg-red-100 text-red-800"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {record.verification_status === "verified"
                    ? "Verified"
                    : record.verification_status === "rejected"
                      ? "Rejected"
                      : "Pending Verification"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <InfoItem
                  label="Classification"
                  value={record.maternal_death_classification || "Unspecified"}
                />
                <InfoItem
                  label="Age at Death"
                  value={
                    record.age_at_death_years == null
                      ? "—"
                      : `${record.age_at_death_years} years`
                  }
                />
                <InfoItem
                  label="Cause of Death"
                  value={record.cause_of_death || "—"}
                />
                <InfoItem
                  label="Place of Death"
                  value={record.place_of_death || "—"}
                />
                <InfoItem
                  label="Source"
                  value={record.source_of_information || "—"}
                />
                <InfoItem
                  label="Recorded"
                  value={
                    record.recorded_at
                      ? new Date(record.recorded_at).toLocaleString("en-PH")
                      : "—"
                  }
                />
              </div>
              {record.remarks && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">
                  Remarks: {record.remarks}
                </p>
              )}
              {record.verification_status === "verified" && (
                <p className="mt-3 text-right text-xs text-gray-500">
                  Verified record — editing is locked.
                </p>
              )}
              {record.verification_status === "pending" &&
                user?.role === "midwife" && (
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => editPendingRecord(record)}
                      disabled={!online || saving || verifyingId === record.id}
                      className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => verifyRecord(record)}
                      disabled={!online || verifyingId === record.id}
                      className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <CheckCircle2 size={14} />{" "}
                      {verifyingId === record.id
                        ? "Verifying..."
                        : "Verify Record"}
                    </button>
                  </div>
                )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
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
    pnv4_given: false,
    pnv4_date: "",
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
      pnv4_given: existing.pnv4_given ?? false,
      pnv4_date: existing.pnv4_date || "",
      notes: existing.notes || "",
    });
  };
  const saveSupplementation = async (e) => {
    e.preventDefault();
    if (!canReview || !online || supplementBusy || !supplementTarget) return;
    if (supplementForm.vitamin_a_given && !supplementForm.vitamin_a_date) {
      setError(
        "Enter the Vitamin A administration date when Vitamin A is marked as given.",
      );
      return;
    }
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
        // A date is stored only when Vitamin A was actually administered.
        // The required-date validation above prevents TRUE + NULL records.
        vitamin_a_date: supplementForm.vitamin_a_given
          ? supplementForm.vitamin_a_date
          : null,
        pnv4_given: Boolean(supplementForm.pnv4_given),
        pnv4_date: supplementForm.pnv4_date || null,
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
                  // Clear the administration date when the supplement is
                  // changed to "not given", so the database receives NULL.
                  vitamin_a_date: e.target.checked ? prev.vitamin_a_date : "",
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
                required={Boolean(supplementForm.vitamin_a_given)}
                disabled={!supplementForm.vitamin_a_given}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    vitamin_a_date: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border p-2 disabled:bg-gray-100 disabled:text-gray-400"
              />
              {supplementForm.vitamin_a_given && (
                <span className="mt-1 block text-xs text-red-600">
                  Required when Vitamin A is marked as given.
                </span>
              )}
            </label>
          </div>
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
            <h4 className="font-semibold text-sm text-gray-800">
              PNV4 Administration
            </h4>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(supplementForm.pnv4_given)}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    pnv4_given: e.target.checked,
                  }))
                }
              />
              PNV4 given
            </label>
            <label className="mt-2 block text-sm">
              PNV4 administration date
              <input
                type="date"
                value={supplementForm.pnv4_date || ""}
                onChange={(e) =>
                  setSupplementForm((prev) => ({
                    ...prev,
                    pnv4_date: e.target.value,
                  }))
                }
                className="mt-1 w-full rounded border p-2"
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
