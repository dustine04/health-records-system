import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Baby,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileText,
  Download,
  HeartPulse,
  LoaderCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import { downloadMidwifeNurseFhsisPdf } from "../../utils/midwifeNurseFhsisPdf";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const BNS_AGE_FIELDS = [
  { key: "age_0_11", label: "Children aged 0–11 months" },
  { key: "age_0_12", label: "Children aged 0–12 months" },
  { key: "age_13_23", label: "Children aged 13–23 months" },
  { key: "age_24_59", label: "Children aged 24–59 months" },
];

const BNS_METRICS = [
  { key: "male", label: "Male" },
  { key: "female", label: "Female" },
  { key: "deceased_male", label: "Deceased male" },
  { key: "deceased_female", label: "Deceased female" },
  { key: "trans_out_male", label: "Male transferred out" },
  { key: "trans_out_female", label: "Female transferred out" },
];

// Only administered vaccine records are counted; next_vaccine_name is scheduled.
const BNS_IMMUNIZATION_FIELDS = [
  { key: "bcg", label: "BCG" },
  { key: "hepb_24h", label: "HepB within 24 hours" },
  { key: "pentavalent_1", label: "DPT-Hib-HepB 1 / Pentavalent 1" },
  { key: "pentavalent_2", label: "DPT-Hib-HepB 2 / Pentavalent 2" },
  { key: "pentavalent_3", label: "DPT-Hib-HepB 3 / Pentavalent 3" },
  { key: "opv_1", label: "OPV 1" },
  { key: "opv_2", label: "OPV 2" },
  { key: "opv_3", label: "OPV 3" },
  { key: "ipv_1", label: "IPV 1" },
  { key: "ipv_2", label: "IPV 2" },
  { key: "pcv_1", label: "PCV 1" },
  { key: "pcv_2", label: "PCV 2" },
  { key: "pcv_3", label: "PCV 3" },
  { key: "mcv_1", label: "MCV 1" },
  { key: "mcv_2", label: "MCV 2" },
  { key: "fic", label: "FIC" },
  { key: "cic", label: "CIC" },
];

const BNS_CHILD_MONITORING_FIELDS = [
  { key: "growth", label: "Growth monitoring records" },
  { key: "feeding", label: "Feeding records" },
  { key: "newborn", label: "Newborn records" },
  { key: "deworming", label: "Deworming records" },
  { key: "followups", label: "Follow-up records" },
  { key: "immunization", label: "Immunization records" },
  { key: "micronutrients", label: "Micronutrient records" },
];

const BHW_OBJECT_FIELDS = [
  {
    key: "pregnancy_tracking",
    label: "Pregnancy tracking",
    fields: [
      { key: "new", label: "Newly recorded pregnancies" },
      { key: "total", label: "Total pregnancies recorded" },
      { key: "last_month", label: "Pregnancies from last month" },
      { key: "mc_book", label: "With MC book" },
      { key: "birth_plan", label: "With birth plan" },
      {
        key: "completed_home_visits",
        label: "Completed pregnancy home visits",
      },
    ],
  },
  {
    key: "deliveries",
    label: "Delivery indicators",
    fields: [
      { key: "total", label: "Total deliveries" },
      { key: "with_pnv4", label: "With PNV4" },
      { key: "home_delivery", label: "Home deliveries" },
      { key: "at_health_facility", label: "Deliveries at a health facility" },
      { key: "with_completed_4_hv", label: "With completed 4 home visits" },
    ],
  },
  {
    key: "breastfeeding",
    label: "Breastfeeding",
    fields: [
      { key: "initiated_breastfeeding", label: "Initiated breastfeeding" },
      { key: "exclusively_breastfed", label: "Exclusively breastfed" },
    ],
  },
  {
    key: "postpartum",
    label: "Postpartum indicators",
    fields: [
      {
        key: "pregnant_next_month",
        label: "Pregnant again the following month",
      },
      {
        key: "fp_completed_home_visit",
        label: "Family planning home visits completed",
      },
    ],
  },
  {
    key: "iec",
    label: "Information, education and communication",
    fields: [
      { key: "bench_conference", label: "Bench conferences" },
      { key: "care_giver_class", label: "Caregiver classes" },
      { key: "household_study_group", label: "Household study groups" },
      {
        key: "individual_health_counseling",
        label: "Individual health counseling",
      },
    ],
  },
];

const FAMILY_PLANNING_GROUPS = [
  { key: "current_users", label: "Current users" },
  { key: "new_acceptors", label: "New acceptors" },
  { key: "dropouts", label: "Dropouts" },
];

// These are contraceptive methods, not age groups.
const FAMILY_PLANNING_METHODS = [
  { key: "btl", label: "BTL" },
  { key: "coc", label: "COC" },
  { key: "iud", label: "IUD" },
  { key: "lam", label: "LAM" },
  { key: "nsv", label: "NSV" },
  { key: "pop", label: "POP" },
  { key: "dmpa", label: "DMPA" },
  { key: "condom", label: "Condom" },
  { key: "implant", label: "Implant" },
];

const FAMILY_PLANNING_AGE_GROUPS = [
  { key: "age_15_19", label: "Age 15–19" },
  { key: "age_20_49", label: "Age 20–49" },
];

const BHW_ARRAY_FIELDS = [
  { key: "pregnant_women", label: "Pregnant women records" },
  { key: "deaths", label: "Death records" },
  { key: "delivery_details", label: "Delivery detail records" },
  { key: "women_deworming", label: "Women deworming records" },
  { key: "pregnant_deworming", label: "Pregnant women deworming records" },
  { key: "tb_dots_referrals", label: "TB-DOTS referrals" },
  { key: "teenage_pregnancy", label: "Teenage pregnancy records" },
  { key: "agencies_coordinated", label: "Agencies coordinated with" },
  { key: "nutrition_assessment", label: "Nutrition assessment records" },
  { key: "postpartum_vitamin_a", label: "Postpartum vitamin A records" },
  { key: "consultation_referrals", label: "Consultation referrals" },
];

const PRENATAL_TRIMESTERS = [
  { key: "first_trimester", label: "First trimester" },
  { key: "second_trimester", label: "Second trimester" },
  { key: "third_trimester", label: "Third trimester" },
];

const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return 0;

  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const asObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};

const asArray = (value) => (Array.isArray(value) ? value : []);

const emptyBnsTotals = () => ({
  ...Object.fromEntries(
    BNS_AGE_FIELDS.map(({ key }) => [
      key,
      Object.fromEntries(BNS_METRICS.map(({ key: metric }) => [metric, 0])),
    ]),
  ),
  child_monitoring: Object.fromEntries(
    BNS_CHILD_MONITORING_FIELDS.map(({ key }) => [key, 0]),
  ),
  immunization: Object.fromEntries(
    BNS_IMMUNIZATION_FIELDS.map(({ key }) => [key, 0]),
  ),
});

const classifyBnsImmunization = (record) => {
  const name = String(record?.vaccine_name || "").toLowerCase();
  const normalized = name.replace(/[^a-z0-9]/g, "");
  const doseFromName = Number(name.match(/(?:^|\s)([123])\s*$/)?.[1] || 0);
  const dose = Number(record?.dose) || doseFromName;

  if (normalized === "bcg" || normalized.includes("bacillecalmetteguerin"))
    return "bcg";

  if (normalized.includes("hepb") || normalized.includes("hepatitisb")) {
    const timing = String(record?.hepb_timing || "").toLowerCase();
    return timing.includes("24") || timing.includes("within24")
      ? "hepb_24h"
      : null;
  }

  if (
    normalized.includes("pentavalent") ||
    normalized.includes("dpthibhepb") ||
    normalized.includes("dpt")
  ) {
    return dose >= 1 && dose <= 3 ? `pentavalent_${dose}` : null;
  }

  for (const prefix of ["opv", "ipv", "pcv", "mcv"]) {
    if (normalized.startsWith(prefix)) {
      const vaccineDose = dose || Number(normalized.match(/[123]$/)?.[0] || 0);
      return vaccineDose >= 1 && vaccineDose <= 3
        ? `${prefix}_${vaccineDose}`
        : null;
    }
  }

  if (normalized === "fic") return "fic";
  if (normalized === "cic") return "cic";
  return null;
};

const addBnsReport = (totals, reportData) => {
  const data = asObject(reportData);

  BNS_AGE_FIELDS.forEach(({ key }) => {
    const ageData = asObject(data[key]);
    BNS_METRICS.forEach(({ key: metric }) => {
      totals[key][metric] += asNumber(ageData[metric]);
    });
  });

  const childMonitoring = asObject(data.child_monitoring);
  BNS_CHILD_MONITORING_FIELDS.forEach(({ key }) => {
    totals.child_monitoring[key] += asArray(childMonitoring[key]).filter(
      (record) => record?.is_archived !== true,
    ).length;
  });

  asArray(childMonitoring.immunization)
    .filter((record) => record?.is_archived !== true)
    .forEach((record) => {
      const key = classifyBnsImmunization(record);
      if (
        key &&
        Object.prototype.hasOwnProperty.call(totals.immunization, key)
      ) {
        totals.immunization[key] += 1;
      }
    });
};

const emptyBhwTotals = () => ({
  ...Object.fromEntries(
    BHW_OBJECT_FIELDS.map(({ key, fields }) => [
      key,
      Object.fromEntries(fields.map(({ key: field }) => [field, 0])),
    ]),
  ),
  family_planning: Object.fromEntries(
    FAMILY_PLANNING_GROUPS.map(({ key: group }) => [
      group,
      Object.fromEntries(
        [...FAMILY_PLANNING_METHODS, ...FAMILY_PLANNING_AGE_GROUPS].map(
          ({ key: field }) => [field, 0],
        ),
      ),
    ]),
  ),
  records: Object.fromEntries(BHW_ARRAY_FIELDS.map(({ key }) => [key, 0])),
  prenatal_checkup: {
    ...Object.fromEntries(PRENATAL_TRIMESTERS.map(({ key }) => [key, 0])),
    first_trimester_women: 0,
    women_with_4_anc_visits: 0,
  },
});

const addBhwReport = (totals, reportData) => {
  const data = asObject(reportData);

  BHW_OBJECT_FIELDS.forEach(({ key, fields }) => {
    const section = asObject(data[key]);

    fields.forEach(({ key: field }) => {
      totals[key][field] += asNumber(section[field]);
    });
  });

  FAMILY_PLANNING_GROUPS.forEach(({ key: group }) => {
    const groupData = asObject(asObject(data.family_planning)[group]);

    [...FAMILY_PLANNING_METHODS, ...FAMILY_PLANNING_AGE_GROUPS].forEach(
      ({ key: field }) => {
        totals.family_planning[group][field] += asNumber(groupData[field]);
      },
    );
  });

  BHW_ARRAY_FIELDS.forEach(({ key }) => {
    const value = data[key];
    if (Array.isArray(value)) {
      totals.records[key] += value.length;
    } else if (
      value !== null &&
      value !== undefined &&
      value !== "" &&
      Number.isFinite(Number(value))
    ) {
      totals.records[key] += Number(value);
    }
  });

  PRENATAL_TRIMESTERS.forEach(({ key }) => {
    totals.prenatal_checkup[key] += asArray(
      asObject(data.prenatal_checkup)[key],
    ).length;
  });

  const firstTrimesterEntries = asArray(
    asObject(data.prenatal_checkup).first_trimester,
  );
  const firstTrimesterWomen = new Set(
    firstTrimesterEntries
      .map(
        (entry) => entry?.pregnant_woman_id ?? entry?.resident_id ?? entry?.id,
      )
      .filter((id) => id != null)
      .map(String),
  );
  totals.prenatal_checkup.first_trimester_women += firstTrimesterWomen.size;

  // Prefer all_anc_visits so monthly_anc is not double-counted.
  asArray(data.pregnant_women).forEach((woman) => {
    const visits = asArray(
      woman?.all_anc_visits?.length ? woman.all_anc_visits : woman?.monthly_anc,
    );
    const visitIds = new Set(
      visits
        .map((visit) => visit?.id ?? visit?.sync_uuid)
        .filter((id) => id != null)
        .map(String),
    );
    if (visitIds.size >= 4) {
      totals.prenatal_checkup.women_with_4_anc_visits += 1;
    }
  });
};

const POSTPARTUM_FIELDS = [
  ["mothers_monitored", "Mothers monitored (source count)"],
  ["total_visits", "Total postpartum visits"],
  ["reviewed_visits", "Reviewed visits"],
  ["pending_visits", "Pending review"],
  ["returned_visits", "Returned visits"],
  ["scheduled_followups", "Mothers with scheduled follow-ups (source count)"],
  ["overdue_followups", "Mothers with overdue follow-ups (source count)"],
];
const consolidatePostpartum = (reports, month, year) => {
  const totals = Object.fromEntries(POSTPARTUM_FIELDS.map(([k]) => [k, 0]));
  const visits = new Set(),
    workers = new Set(),
    cutoffs = new Set();
  let included = 0;
  for (const r of [...reports].sort(
    (a, b) =>
      String(b.reviewed_at || b.submitted_at || "").localeCompare(
        String(a.reviewed_at || a.submitted_at || ""),
      ) || String(b.id).localeCompare(String(a.id)),
  )) {
    const d = asObject(r.report_data),
      pp = asObject(d.maternal_postpartum_indicators);
    const ids = Array.isArray(pp.visit_ids) ? pp.visit_ids.map(String) : null;
    const covered = new Set((r.coveredAreaIds || []).map(String));
    if (
      Number(pp.month) !== Number(month) ||
      Number(pp.year) !== Number(year) ||
      !Array.isArray(d.area_ids) ||
      !d.area_ids.length ||
      !d.area_ids.every((id) => covered.has(String(id))) ||
      !POSTPARTUM_FIELDS.every(
        ([k]) =>
          pp[k] != null &&
          Number.isSafeInteger(Number(pp[k])) &&
          Number(pp[k]) >= 0,
      ) ||
      !ids ||
      ids.length !== Number(pp.total_visits) ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => visits.has(id)) ||
      workers.has(String(r.bhw_id))
    )
      continue;
    included++;
    workers.add(String(r.bhw_id));
    ids.forEach((id) => visits.add(id));
    if (pp.cutoff) cutoffs.add(pp.cutoff);
    POSTPARTUM_FIELDS.forEach(([k]) => {
      totals[k] += Number(pp[k]);
    });
  }
  return {
    ...Object.fromEntries(
      POSTPARTUM_FIELDS.map(([k]) => [k, included ? totals[k] : null]),
    ),
    included_source_reports: included,
    excluded_source_reports: reports.length - included,
    total_source_reports: reports.length,
    cutoff_dates: [...cutoffs].sort(),
    visit_ids: [...visits],
    aggregation_method: "reviewed_source_counts_not_unique_mothers",
    coverage:
      included === 0
        ? "unavailable"
        : included < reports.length
          ? "partial"
          : "complete_sources",
  };
};

const getUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
};

// Best-effort audit trail. Never include patient data or report snapshots.
// For tamper-resistant logs, move writes to a trusted database RPC/trigger.
const writeFhsisAudit = async (
  actor,
  action,
  status,
  details = {},
  reportId = null,
) => {
  if (!actor?.id) return;
  try {
    const { error } = await supabase.from("it_audit_logs").insert({
      actor_id: actor.id,
      action,
      entity_type: "midwife_nurse_fhsis_reports",
      entity_id: reportId == null ? null : String(reportId),
      status,
      details: { module: "Midwife to Nurse FHSIS", ...details },
    });
    if (error) throw error;
  } catch (auditError) {
    console.warn("Unable to record FHSIS audit event:", auditError);
  }
};

const emptyOralHealthTotals = () => ({
  exam_fit: { male: 0, female: 0, total: 0 },
  dmft: { male: 0, female: 0, total: 0 },
  bohc_infants: { male: 0, female: 0, total: 0 },
  bohc_children_1_4: { male: 0, female: 0, total: 0 },
  bohc_children_5_9: { male: 0, female: 0, total: 0 },
  bohc_adolescents: { male: 0, female: 0, total: 0 },
  bohc_adolescents_10_14: { male: 0, female: 0, total: 0 },
  bohc_adolescents_15_19: { male: 0, female: 0, total: 0 },
  bohc_adults_20_59: { male: 0, female: 0, total: 0 },
  bohc_seniors_60_plus: { male: 0, female: 0, total: 0 },
  pregnant_bohc: {
    age_10_14: 0,
    age_15_19: 0,
    age_20_49: 0,
    total: 0,
  },
  source_records: 0,
  unique_clients: 0,
});

const aggregateOralHealthIndicators = (records) => {
  const totals = emptyOralHealthTotals();
  const seen = new Map();
  const seenClients = new Set();

  const ageOnDate = (birthDate, serviceDate) => {
    if (!birthDate || !serviceDate) return null;
    const birth = new Date(`${birthDate}T00:00:00`);
    const service = new Date(`${serviceDate}T00:00:00`);
    if (
      Number.isNaN(birth.getTime()) ||
      Number.isNaN(service.getTime()) ||
      service < birth
    )
      return null;
    let age = service.getFullYear() - birth.getFullYear();
    if (
      service.getMonth() < birth.getMonth() ||
      (service.getMonth() === birth.getMonth() &&
        service.getDate() < birth.getDate())
    )
      age--;
    return age;
  };

  const sexKey = (value) => {
    const sex = String(value || "")
      .trim()
      .toLowerCase();
    if (sex === "m" || sex === "male") return "male";
    if (sex === "f" || sex === "female") return "female";
    return null;
  };

  const countUnique = (key, row, sex) => {
    const residentId = String(row.resident_id);
    if (!seen.has(key)) seen.set(key, new Set());
    const ids = seen.get(key);
    if (ids.has(residentId)) return;
    ids.add(residentId);
    const target = totals[key];
    target.total++;
    if (sex) target[sex]++;
  };

  (records || []).forEach((row) => {
    if (!row?.resident_id) return;
    const residentId = String(row.resident_id);
    const age = ageOnDate(row.birth_date, row.service_date);
    if (age == null) return;
    const sex = sexKey(row.sex);
    seenClients.add(residentId);

    if (
      age >= 5 &&
      row.oral_examination_done === true &&
      row.orally_fit_after_rehabilitation === true
    ) {
      countUnique("exam_fit", row, sex);
    }
    if (age >= 5 && row.dmft_case === true) {
      countUnique("dmft", row, sex);
    }
    if (row.bohc_received === true) {
      if (age <= 0) {
        // 0–11 months: completed months are calculated below to avoid
        // treating a child who has just turned one as an infant.
        const birth = new Date(`${row.birth_date}T00:00:00`);
        const service = new Date(`${row.service_date}T00:00:00`);
        const months =
          (service.getFullYear() - birth.getFullYear()) * 12 +
          service.getMonth() -
          birth.getMonth() -
          (service.getDate() < birth.getDate() ? 1 : 0);
        if (months >= 0 && months <= 11) countUnique("bohc_infants", row, sex);
      } else if (age >= 1 && age <= 4) {
        countUnique("bohc_children_1_4", row, sex);
      } else if (age >= 5 && age <= 9) {
        countUnique("bohc_children_5_9", row, sex);
      } else if (age >= 10 && age <= 19) {
        countUnique("bohc_adolescents", row, sex);
        countUnique(
          age <= 14 ? "bohc_adolescents_10_14" : "bohc_adolescents_15_19",
          row,
          sex,
        );
      } else if (age >= 20 && age <= 59) {
        countUnique("bohc_adults_20_59", row, sex);
      } else if (age >= 60) {
        countUnique("bohc_seniors_60_plus", row, sex);
      }
      if (row.is_pregnant === true && age >= 10 && age <= 49) {
        const ageKey =
          age <= 14 ? "age_10_14" : age <= 19 ? "age_15_19" : "age_20_49";
        // A pregnant client is counted once in the applicable age band.
        if (!seen.has(`pregnant_${ageKey}`))
          seen.set(`pregnant_${ageKey}`, new Set());
        const ids = seen.get(`pregnant_${ageKey}`);
        if (!ids.has(residentId)) {
          ids.add(residentId);
          totals.pregnant_bohc[ageKey]++;
          totals.pregnant_bohc.total++;
        }
      }
    }
  });

  totals.source_records = (records || []).length;
  totals.unique_clients = seenClients.size;
  return totals;
};

const emptyChildCareTotals = () => ({
  immunization: Object.fromEntries(
    [
      "bcg",
      "hepb_24h",
      "pentavalent_1",
      "pentavalent_2",
      "pentavalent_3",
      "opv_1",
      "opv_2",
      "opv_3",
      "ipv_1",
      "ipv_2",
      "pcv_1",
      "pcv_2",
      "pcv_3",
      "mcv_1",
      "mcv_2",
    ].map((key) => [key, { male: 0, female: 0, total: 0 }]),
  ),
  deworming: {
    total: { male: 0, female: 0, total: 0 },
    psac: { male: 0, female: 0, total: 0 },
    sac: { male: 0, female: 0, total: 0 },
    adolescents: { male: 0, female: 0, total: 0 },
  },
  sick_child: Object.fromEntries(
    [
      "sick_infants_6_11_seen",
      "sick_infants_6_11_vitamin_a",
      "sick_children_12_59_seen",
      "sick_children_12_59_vitamin_a",
      "diarrhea_0_59_seen",
      "diarrhea_0_59_ors",
      "diarrhea_0_59_ors_zinc",
      "pneumonia_0_59_seen",
      "pneumonia_0_59_completed_treatment",
    ].map((key) => [key, { male: 0, female: 0, total: 0 }]),
  ),
  source_counts: {
    children: 0,
    immunization_records: 0,
    deworming_records: 0,
    sick_child_consultations: 0,
  },
  limitations: [
    "CPAB, FIC, CIC, school-based vaccination, breastfeeding duration, complementary-feeding categories, vitamin A, and MNP completion remain blank unless the source fields explicitly support the official definition.",
    "Deworming counts require at least two records with status Given or Completed during the calendar year through the reporting month; children are counted once by age group at the reporting cutoff.",
    "Sick-child indicators count distinct consultation records in the reporting month, classified by the child's age on the consultation date. Repeat consultations are counted as separate encounters.",
  ],
});

const aggregateChildCareIndicators = ({
  children,
  immunizations,
  deworming,
  sickChildConsultations,
  periodStart,
  periodEnd,
  yearStart,
}) => {
  const totals = emptyChildCareTotals();
  const childById = new Map(
    (children || []).map((row) => [String(row.id), row]),
  );
  const uniqueByIndicator = Object.fromEntries(
    Object.keys(totals.immunization).map((key) => [key, new Set()]),
  );
  const immunizationAliases = [
    [/\bbcg\b/, "bcg"],
    [/\bhep\s*b\b|\bhepatitis\s*b\b/, "hepb"],
    [/pentavalent|dpt\s*[- ]?hib|penta/, "pentavalent"],
    [/\bopv\b|oral polio/, "opv"],
    [/\bipv\b|inactivated polio/, "ipv"],
    [/\bpcv\b|pneumococcal/, "pcv"],
    [/\bmcv\b|\bmmr\b|measles|\bmr\b|measles.rubella/, "mcv"],
  ];
  (immunizations || []).forEach((row) => {
    const childId = String(row.child_health_record_id);
    if (
      !childById.has(childId) ||
      row.vaccination_date < periodStart ||
      row.vaccination_date > periodEnd
    )
      return;
    const vaccine = String(row.vaccine_name || "").toLowerCase();
    const doseText = String(row.dose || "").toLowerCase();
    const doseMatch = doseText.match(
      /(?:dose\s*)?(1|2|3|4|5|first|second|third)/i,
    );
    const dose = doseMatch
      ? { first: 1, second: 2, third: 3 }[doseMatch[1].toLowerCase()] ||
        Number(doseMatch[1])
      : null;
    const group = immunizationAliases.find(([pattern]) =>
      pattern.test(vaccine),
    )?.[1];
    if (!group) return;
    let key = null;
    if (group === "bcg") key = "bcg";
    else if (group === "hepb") {
      if (
        /24\s*hours?|within\s*24|birth\s*dose|at\s*birth/i.test(
          String(row.hepb_timing || ""),
        )
      )
        key = "hepb_24h";
    } else if (dose && dose >= 1 && dose <= 3) {
      const prefix = group === "pentavalent" ? "pentavalent" : group;
      key = `${prefix}_${dose}`;
    }
    if (key && uniqueByIndicator[key]) uniqueByIndicator[key].add(childId);
  });
  const sexOf = (childId) => {
    const value = String(childById.get(String(childId))?.sex || "")
      .trim()
      .toLowerCase();
    if (["m", "male"].includes(value)) return "male";
    if (["f", "female"].includes(value)) return "female";
    return null;
  };
  Object.entries(uniqueByIndicator).forEach(([key, ids]) => {
    totals.immunization[key].total = ids.size;
    ids.forEach((id) => {
      const sex = sexOf(id);
      if (sex) totals.immunization[key][sex]++;
    });
  });

  const qualifyingDosesByChild = new Map();
  (deworming || []).forEach((row) => {
    const childId = String(row.child_health_record_id);
    const status = String(row.status || "")
      .trim()
      .toLowerCase();
    if (
      !childById.has(childId) ||
      row.deworming_date < yearStart ||
      row.deworming_date > periodEnd
    )
      return;
    if (!["given", "completed"].includes(status)) return;
    if (!qualifyingDosesByChild.has(childId))
      qualifyingDosesByChild.set(childId, new Set());
    qualifyingDosesByChild.get(childId).add(String(row.deworming_date));
  });
  const ageAtCutoff = (birthDate) => {
    if (!birthDate) return null;
    const b = new Date(`${birthDate}T00:00:00`);
    const e = new Date(`${periodEnd}T00:00:00`);
    let age = e.getFullYear() - b.getFullYear();
    if (
      e.getMonth() < b.getMonth() ||
      (e.getMonth() === b.getMonth() && e.getDate() < b.getDate())
    )
      age--;
    return age;
  };
  qualifyingDosesByChild.forEach((doseDates, childId) => {
    if (doseDates.size < 2) return;
    const child = childById.get(childId);
    const age = ageAtCutoff(child?.date_of_birth);
    if (age == null || age < 1 || age > 19) return;
    const sex = sexOf(childId);
    totals.deworming.total.total++;
    if (sex) totals.deworming.total[sex]++;
    const group = age <= 4 ? "psac" : age <= 9 ? "sac" : "adolescents";
    totals.deworming[group].total++;
    if (sex) totals.deworming[group][sex]++;
  });
  const ageInMonthsOnDate = (birthDate, referenceDate) => {
    if (!birthDate || !referenceDate) return null;
    const birth = new Date(`${birthDate}T00:00:00`);
    const reference = new Date(`${referenceDate}T00:00:00`);
    if (
      Number.isNaN(birth.getTime()) ||
      Number.isNaN(reference.getTime()) ||
      reference < birth
    )
      return null;
    let months =
      (reference.getFullYear() - birth.getFullYear()) * 12 +
      reference.getMonth() -
      birth.getMonth();
    if (reference.getDate() < birth.getDate()) months--;
    return months;
  };
  const addSickCount = (key, row, child) => {
    if (!key || !child) return;
    const target = totals.sick_child[key];
    if (!target) return;
    target.total++;
    const sex = sexOf(child.id);
    if (sex) target[sex]++;
  };
  const seenConsultationIds = new Set();
  (sickChildConsultations || []).forEach((row) => {
    const consultationId = String(row.id);
    if (!row.id || seenConsultationIds.has(consultationId)) return;
    seenConsultationIds.add(consultationId);
    if (
      row.consultation_date < periodStart ||
      row.consultation_date > periodEnd
    )
      return;
    const child = childById.get(String(row.child_health_record_id));
    if (!child) return;
    const ageMonths = ageInMonthsOnDate(
      child.date_of_birth,
      row.consultation_date,
    );
    if (ageMonths == null || ageMonths > 59) return;
    const diagnosis = String(row.diagnosis || "")
      .trim()
      .toLowerCase();
    if (ageMonths >= 6 && ageMonths <= 11) {
      addSickCount("sick_infants_6_11_seen", row, child);
      if (row.vitamin_a_given === true)
        addSickCount("sick_infants_6_11_vitamin_a", row, child);
    }
    if (ageMonths >= 12 && ageMonths <= 59) {
      addSickCount("sick_children_12_59_seen", row, child);
      if (row.vitamin_a_given === true)
        addSickCount("sick_children_12_59_vitamin_a", row, child);
    }
    if (diagnosis === "diarrhea") {
      addSickCount("diarrhea_0_59_seen", row, child);
      if (row.ors_given === true) addSickCount("diarrhea_0_59_ors", row, child);
      if (row.ors_given === true && row.zinc_given === true)
        addSickCount("diarrhea_0_59_ors_zinc", row, child);
    }
    if (diagnosis === "pneumonia") {
      addSickCount("pneumonia_0_59_seen", row, child);
      if (
        String(row.pneumonia_treatment_status || "")
          .trim()
          .toLowerCase() === "completed"
      ) {
        addSickCount("pneumonia_0_59_completed_treatment", row, child);
      }
    }
  });
  totals.source_counts = {
    children: childById.size,
    immunization_records: (immunizations || []).length,
    deworming_records: (deworming || []).length,
    sick_child_consultations: (sickChildConsultations || []).length,
  };
  return totals;
};

const emptyMaternalTotals = () => ({
  women_with_4_anc_visits: 0,
  first_trimester_assessed: 0,
  first_trimester_seen: 0,
  first_trimester_normal_bmi: 0,
  first_trimester_low_bmi: 0,
  first_trimester_high_bmi: 0,
  first_pregnancy_td2: 0,
  subsequent_pregnancy_td3: 0,
  iodine_given: 0,
  deworming_given: 0,
  syphilis_screened: 0,
  syphilis_positive: 0,
  hepatitis_b_screened: 0,
  hepatitis_b_positive: 0,
  hiv_screened: 0,
  cbc_done: 0,
  anemia_diagnosed: 0,
  gestational_diabetes_screened: 0,
  gestational_diabetes_positive: 0,
  iron_folic_acid_completed: null,
  calcium_completed: null,
});

const hasPositiveResult = (value) =>
  /positive|reactive|diagnosed/i.test(String(value || ""));

const hasScreeningResult = (value) => {
  const text = String(value || "")
    .trim()
    .toLowerCase();
  return (
    !!text &&
    ![
      "not done",
      "not_done",
      "not screened",
      "not tested",
      "pending",
      "unknown",
    ].includes(text)
  );
};

const aggregateMaternalIndicators = ({
  assessments,
  visits,
  pregnancies,
  periodEndForAge,
}) => {
  const totals = emptyMaternalTotals();
  const pregnancyById = new Map(pregnancies.map((p) => [String(p.id), p]));
  const unique = Object.fromEntries(
    Object.keys(totals).map((key) => [key, new Set()]),
  );
  const maxTdByWoman = new Map();

  assessments.forEach((a) => {
    const id = String(a.pregnant_woman_id);
    if (!id || id === "undefined") return;
    if (Number(a.trimester) === 1) unique.first_trimester_seen.add(id);
    if (Number(a.trimester) === 1 && a.bmi != null) {
      unique.first_trimester_assessed.add(id);
      const category = String(a.bmi_category || "").toLowerCase();
      if (category.includes("normal"))
        unique.first_trimester_normal_bmi.add(id);
      else if (category.includes("low") || category.includes("underweight"))
        unique.first_trimester_low_bmi.add(id);
      else if (
        category.includes("high") ||
        category.includes("overweight") ||
        category.includes("obese")
      )
        unique.first_trimester_high_bmi.add(id);
    }
    const dose = Number(a.td_dose_number || 0);
    if (dose > (maxTdByWoman.get(id) || 0)) maxTdByWoman.set(id, dose);
    if (a.iodine_supplement_given === true) unique.iodine_given.add(id);
    if (a.deworming_given === true) unique.deworming_given.add(id);
    if (hasScreeningResult(a.syphilis_screening_status))
      unique.syphilis_screened.add(id);
    if (hasPositiveResult(a.syphilis_screening_status))
      unique.syphilis_positive.add(id);
    if (hasScreeningResult(a.hepatitis_b_screening_status))
      unique.hepatitis_b_screened.add(id);
    if (hasPositiveResult(a.hepatitis_b_screening_status))
      unique.hepatitis_b_positive.add(id);
    if (hasScreeningResult(a.hiv_screening_status)) unique.hiv_screened.add(id);
    if (a.cbc_done === true) unique.cbc_done.add(id);
    if (
      ["mild", "moderate", "severe", "anemia", "anemic", "anaemic"].includes(
        String(a.anemia_status || "").toLowerCase(),
      )
    )
      unique.anemia_diagnosed.add(id);
    if (a.gestational_diabetes_screened === true)
      unique.gestational_diabetes_screened.add(id);
    if (hasPositiveResult(a.gestational_diabetes_result))
      unique.gestational_diabetes_positive.add(id);
  });

  maxTdByWoman.forEach((dose, id) => {
    const pregnancy = pregnancyById.get(id);
    const gravida = Number(pregnancy?.gravida || 0);
    if (gravida === 1 && dose >= 2) unique.first_pregnancy_td2.add(id);
    if (gravida >= 2 && dose >= 3) unique.subsequent_pregnancy_td3.add(id);
  });

  const visitsByWoman = new Map();
  const womenWithVisitInPeriod = new Set();
  visits.forEach((visit) => {
    const id = String(visit.pregnant_woman_id);
    if (!visitsByWoman.has(id)) visitsByWoman.set(id, new Set());
    visitsByWoman.get(id).add(String(visit.id));
    if (visit.__in_reporting_period) womenWithVisitInPeriod.add(id);
    if (
      Number(visit.gestational_age_weeks) > 0 &&
      Number(visit.gestational_age_weeks) <= 13 &&
      visit.__in_reporting_period
    ) {
      unique.first_trimester_seen.add(id);
    }
  });
  visitsByWoman.forEach((visitIds, id) => {
    if (visitIds.size >= 4 && womenWithVisitInPeriod.has(id))
      unique.women_with_4_anc_visits.add(id);
  });

  Object.keys(totals).forEach((key) => {
    if (unique[key]) totals[key] = unique[key].size;
  });
  const ageBreakdown = {};
  Object.entries(unique).forEach(([key, ids]) => {
    const counts = { age_10_14: 0, age_15_19: 0, age_20_49: 0 };
    ids.forEach((id) => {
      const birthDate = pregnancyById.get(id)?.birth_date;
      if (!birthDate) return;
      const birth = new Date(`${birthDate}T00:00:00`);
      const end = new Date(`${periodEndForAge}T00:00:00`);
      let age = end.getFullYear() - birth.getFullYear();
      const beforeBirthday =
        end.getMonth() < birth.getMonth() ||
        (end.getMonth() === birth.getMonth() &&
          end.getDate() < birth.getDate());
      if (beforeBirthday) age -= 1;
      if (age >= 10 && age <= 14) counts.age_10_14 += 1;
      else if (age >= 15 && age <= 19) counts.age_15_19 += 1;
      else if (age >= 20 && age <= 49) counts.age_20_49 += 1;
    });
    ageBreakdown[key] = counts;
  });
  totals.age_breakdown = ageBreakdown;
  // Completion thresholds for iron-folic acid and calcium are not defined
  // by the available schema; do not equate a single administration with completion.
  totals.iron_folic_acid_completed = null;
  totals.calcium_completed = null;
  return totals;
};

const ageGroupAtDate = (birthDate, referenceDate) => {
  if (!birthDate || !referenceDate) return null;
  const birth = new Date(`${birthDate}T00:00:00`);
  const ref = new Date(`${referenceDate}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || Number.isNaN(ref.getTime())) return null;
  let age = ref.getFullYear() - birth.getFullYear();
  if (
    ref.getMonth() < birth.getMonth() ||
    (ref.getMonth() === birth.getMonth() && ref.getDate() < birth.getDate())
  )
    age -= 1;
  if (age >= 10 && age <= 14) return "age_10_14";
  if (age >= 15 && age <= 19) return "age_15_19";
  if (age >= 20 && age <= 49) return "age_20_49";
  return null;
};

const emptyMaternalDeliveryTotals = () => ({
  deliveries: {
    total: 0,
    skilled: 0,
    doctor: 0,
    nurse: 0,
    midwife: 0,
    facility: 0,
    public_facility: 0,
    private_facility: 0,
    non_facility: 0,
    vaginal: 0,
    cesarean: 0,
    miscarriage_abortion: 0,
  },
  births: {
    live: 0,
    normal_weight: 0,
    low_weight: 0,
    unknown_weight: 0,
    full_term: 0,
    preterm: 0,
    fetal_death: 0,
  },
  postpartum: {
    women_with_2_checkups: 0,
    iron_folic_acid_completed: null,
    vitamin_a_given: 0,
  },
  age_sex: {},
  source_counts: {
    deliveries: 0,
    birth_outcomes: 0,
    postpartum_visits: 0,
    postpartum_supplementations: 0,
  },
});

const aggregateMaternalDeliveryIndicators = ({
  deliveries,
  outcomes,
  postpartumVisits,
  postpartumSupplements,
  pregnancies,
  periodStart,
  periodEnd,
}) => {
  const totals = emptyMaternalDeliveryTotals();
  const pregnancyById = new Map(pregnancies.map((p) => [String(p.id), p]));
  const ageSex = {};
  const ensure = (indicator) => {
    if (!ageSex[indicator])
      ageSex[indicator] = Object.fromEntries(
        ["age_10_14", "age_15_19", "age_20_49", "total"].map((g) => [
          g,
          { male: 0, female: 0 },
        ]),
      );
    return ageSex[indicator];
  };
  const increment = (indicator, group, sex) => {
    if (!group) return;
    const normalizedSex = String(sex || "").toLowerCase();
    if (normalizedSex !== "male" && normalizedSex !== "female") return;
    const target = ensure(indicator);
    target[group][normalizedSex] += 1;
    target.total[normalizedSex] += 1;
  };
  const deliveryById = new Map(deliveries.map((d) => [String(d.id), d]));
  const deliveredPregnancyIds = new Set();
  deliveries.forEach((d) => {
    const womanId = String(d.pregnant_woman_id);
    deliveredPregnancyIds.add(womanId);
    const woman = pregnancyById.get(womanId);
    const group = ageGroupAtDate(
      woman?.birth_date,
      d.delivery_date || periodEnd,
    );
    const sex = "female";
    totals.deliveries.total += 1;
    increment("deliveries", group, sex);
    const attendant = String(d.attendant_category || "").toLowerCase();
    if (["doctor", "nurse", "midwife"].includes(attendant)) {
      totals.deliveries.skilled += 1;
      increment("skilled", group, sex);
    }
    if (attendant === "doctor") {
      totals.deliveries.doctor += 1;
      increment("doctor", group, sex);
    }
    if (attendant === "nurse") {
      totals.deliveries.nurse += 1;
      increment("nurse", group, sex);
    }
    if (attendant === "midwife") {
      totals.deliveries.midwife += 1;
      increment("midwife", group, sex);
    }
    if (d.delivery_setting === "facility") {
      totals.deliveries.facility += 1;
      increment("facility", group, sex);
    }
    if (d.delivery_setting === "non_facility") {
      totals.deliveries.non_facility += 1;
      increment("non_facility", group, sex);
    }
    if (d.delivery_setting === "facility" && d.facility_sector === "public") {
      totals.deliveries.public_facility += 1;
      increment("public_facility", group, sex);
    }
    if (d.delivery_setting === "facility" && d.facility_sector === "private") {
      totals.deliveries.private_facility += 1;
      increment("private_facility", group, sex);
    }
    if (
      ["spontaneous_vaginal", "assisted_vaginal", "breech"].includes(
        d.mode_of_delivery,
      )
    ) {
      totals.deliveries.vaginal += 1;
      increment("vaginal", group, sex);
    }
    if (d.mode_of_delivery === "cesarean") {
      totals.deliveries.cesarean += 1;
      increment("cesarean", group, sex);
    }
    if (["miscarriage", "abortion"].includes(d.pregnancy_outcome)) {
      totals.deliveries.miscarriage_abortion += 1;
      increment("miscarriage_abortion", group, sex);
    }
  });
  outcomes.forEach((o) => {
    const delivery = deliveryById.get(String(o.maternal_delivery_id));
    if (!delivery) return;
    const woman = pregnancyById.get(String(delivery.pregnant_woman_id));
    const group = ageGroupAtDate(
      woman?.birth_date,
      delivery.delivery_date || periodEnd,
    );
    const sex =
      o.sex === "male" ? "male" : o.sex === "female" ? "female" : null;
    if (o.outcome === "liveborn") {
      totals.births.live += 1;
      increment("live_births", group, sex);
      if (o.birth_weight_kg == null) {
        totals.births.unknown_weight += 1;
        increment("unknown_weight", group, sex);
      } else if (Number(o.birth_weight_kg) < 2.5) {
        totals.births.low_weight += 1;
        increment("low_weight", group, sex);
      } else {
        totals.births.normal_weight += 1;
        increment("normal_weight", group, sex);
      }
      if (o.term_status === "term") {
        totals.births.full_term += 1;
        increment("full_term", group, sex);
      }
      if (o.term_status === "preterm") {
        totals.births.preterm += 1;
        increment("preterm", group, sex);
      }
    }
    if (o.outcome === "stillborn" || o.outcome === "fetal_death") {
      totals.births.fetal_death += 1;
      increment("fetal_death", group, sex);
    }
  });
  const postpartumByWoman = new Map();
  postpartumVisits.forEach((v) => {
    if (v.review_status !== "reviewed") return;
    const id = String(v.pregnant_woman_id);
    if (!postpartumByWoman.has(id)) postpartumByWoman.set(id, []);
    postpartumByWoman.get(id).push(v);
  });
  totals.postpartum.women_with_2_checkups = [
    ...postpartumByWoman.entries(),
  ].filter(([womanId, rows]) => {
    const ordered = rows.sort((a, b) =>
      String(a.visit_date).localeCompare(String(b.visit_date)),
    );
    const completionVisit = ordered[1];
    if (
      !completionVisit ||
      completionVisit.visit_date < periodStart ||
      completionVisit.visit_date > periodEnd
    )
      return false;
    const woman = pregnancyById.get(womanId);
    increment(
      "postpartum_2_checkups",
      ageGroupAtDate(woman?.birth_date, completionVisit.visit_date),
      "female",
    );
    return true;
  }).length;
  const reviewedVisitIds = new Set(
    postpartumVisits
      .filter(
        (v) =>
          v.review_status === "reviewed" &&
          v.visit_date >= periodStart &&
          v.visit_date <= periodEnd,
      )
      .map((v) => String(v.id)),
  );
  const vitaminAWomen = new Set();
  postpartumSupplements.forEach((s) => {
    if (
      s.vitamin_a_given !== true ||
      !reviewedVisitIds.has(String(s.postpartum_visit_id))
    )
      return;
    const womanId = String(s.pregnant_woman_id);
    if (vitaminAWomen.has(womanId)) return;
    vitaminAWomen.add(womanId);
    const woman = pregnancyById.get(womanId);
    const linkedVisit = postpartumVisits.find(
      (v) => String(v.id) === String(s.postpartum_visit_id),
    );
    increment(
      "postpartum_vitamin_a",
      ageGroupAtDate(woman?.birth_date, linkedVisit?.visit_date || periodEnd),
      "female",
    );
  });
  totals.postpartum.vitamin_a_given = vitaminAWomen.size;
  totals.source_counts = {
    deliveries: deliveries.length,
    birth_outcomes: outcomes.length,
    postpartum_visits: postpartumVisits.length,
    postpartum_supplementations: postpartumSupplements.length,
  };
  totals.age_sex = ageSex;
  return totals;
};

const displayName = (user) =>
  [user?.first_name, user?.middle_name, user?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim() ||
  user?.username ||
  `User #${user?.id ?? ""}`;

const formatNumber = (value) =>
  asNumber(value).toLocaleString("en-PH", {
    maximumFractionDigits: 2,
  });

function MetricTable({ rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-4 py-3 font-semibold">Indicator</th>
            <th className="px-4 py-3 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.key}
              className="border-b border-slate-100 last:border-0"
            >
              <td className="px-4 py-3 text-slate-700">{row.label}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                {row.value == null ? "Not available" : formatNumber(row.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionCard({ title, description, icon: Icon, children }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
          <Icon size={20} />
        </div>
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {description && (
            <p className="mt-1 text-sm text-slate-500">{description}</p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function SourceReportList({
  title,
  reports,
  emptyText,
  statusLabel = "Reviewed",
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div>
          <p className="font-medium text-slate-800">{title}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {reports.length} {statusLabel.toLowerCase()} source report
            {reports.length === 1 ? "" : "s"}
          </p>
        </div>

        {expanded ? (
          <ChevronDown size={18} className="text-slate-500" />
        ) : (
          <ChevronRight size={18} className="text-slate-500" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-slate-100">
          {reports.length === 0 ? (
            <p className="px-4 py-4 text-sm text-slate-500">{emptyText}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {reports.map((report) => (
                <div key={report.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-800">
                      {report.sourceName || `Source report #${report.id}`}{" "}
                      {report.sourceRetired ? "(Retired worker)" : ""}
                    </p>

                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                      {statusLabel}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-slate-500">
                    Report ID: {report.id}
                    {report.barangayName ? ` · ${report.barangayName}` : ""}
                    {report.submitted_at
                      ? ` · Submitted ${new Date(
                          report.submitted_at,
                        ).toLocaleDateString()}`
                      : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function MidwifeNurseFhsisReport() {
  const currentUser = useMemo(() => getUser(), []);
  const now = new Date();

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [nurseId, setNurseId] = useState("");

  const [district, setDistrict] = useState(null);
  const [nurses, setNurses] = useState([]);
  const [bnsReports, setBnsReports] = useState([]);
  const [bhwReports, setBhwReports] = useState([]);
  const [maternalTotals, setMaternalTotals] = useState(emptyMaternalTotals());
  const [childCareTotals, setChildCareTotals] = useState(
    emptyChildCareTotals(),
  );
  const [oralHealthTotals, setOralHealthTotals] = useState(
    emptyOralHealthTotals(),
  );
  const [oralHealthSnapshot, setOralHealthSnapshot] = useState([]);
  const [childCareSnapshot, setChildCareSnapshot] = useState({
    children: [],
    immunizations: [],
    deworming: [],
    sickChildConsultations: [],
  });
  const [maternalSourceSnapshot, setMaternalSourceSnapshot] = useState({
    assessments: [],
    visits: [],
  });
  const [maternalDeliveryTotals, setMaternalDeliveryTotals] = useState(
    emptyMaternalDeliveryTotals(),
  );
  const [maternalDeliverySnapshot, setMaternalDeliverySnapshot] = useState({
    deliveries: [],
    outcomes: [],
    postpartumVisits: [],
    postpartumSupplements: [],
  });
  const [existingReports, setExistingReports] = useState([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [coverageWarnings, setCoverageWarnings] = useState([]);

  const districtId = currentUser?.district_id;
  const loadReportData = useCallback(async () => {
    setLoading(true);
    setCoverageWarnings([]);
    setError("");
    setNotice("");

    try {
      if (!currentUser?.id) {
        throw new Error(
          "Your login session could not be found. Please log in again.",
        );
      }

      if (currentUser.role !== "midwife") {
        throw new Error("This page is available to Midwife accounts only.");
      }

      if (!districtId) {
        throw new Error(
          "Your account has no assigned district. Please ask the CHO Admin to assign your district.",
        );
      }

      const [
        districtResult,
        nursesResult,
        barangaysResult,
        bnsResult,
        bhwResult,
        priorReportsResult,
      ] = await Promise.all([
        supabase
          .from("districts")
          .select("id, name")
          .eq("id", districtId)
          .maybeSingle(),

        supabase
          .from("users")
          .select(
            "id, username, first_name, middle_name, last_name, role, district_id, is_active, is_retired",
          )
          .eq("role", "nurse")
          .eq("district_id", districtId)
          .eq("is_active", true)
          .eq("is_retired", false)
          .order("last_name", { ascending: true }),

        supabase
          .from("barangays")
          .select("id, name, district_id")
          .eq("district_id", districtId),

        supabase
          .from("bns_child_monthly_reports")
          .select(
            "id, bns_id, barangay_id, report_month, report_year, status, report_data, submitted_at, reviewed_at, reviewed_by, created_at",
          )
          .eq("report_month", month)
          .eq("report_year", year)
          .eq("status", "approved"),

        supabase
          .from("bhw_monthly_reports")
          .select(
            "id, bhw_id, month, year, status, report_data, submitted_at, reviewed_at, reviewed_by, created_at",
          )
          .eq("month", month)
          .eq("year", year)
          .eq("status", "reviewed"),

        supabase
          .from("midwife_nurse_fhsis_reports")
          .select(
            "id, reporting_month, reporting_year, district_id, midwife_id, nurse_id, report_title, status, submitted_at, reviewed_at, review_notes, reviewed_by, created_at, report_data, source_snapshot",
          )
          .eq("reporting_month", month)
          .eq("reporting_year", year)
          .eq("district_id", districtId)
          .eq("midwife_id", currentUser.id)
          .order("created_at", { ascending: false }),
      ]);

      for (const result of [
        districtResult,
        nursesResult,
        barangaysResult,
        bnsResult,
        bhwResult,
        priorReportsResult,
      ]) {
        if (result.error) throw result.error;
      }

      if (!districtResult.data) {
        throw new Error("The district assigned to your account was not found.");
      }

      const districtBarangays = barangaysResult.data || [];

      const barangayIds = new Set(
        districtBarangays.map((item) => String(item.id)),
      );

      const barangayNames = new Map(
        districtBarangays.map((item) => [String(item.id), item.name]),
      );

      setDistrict(districtResult.data);

      const activeNurses = nursesResult.data || [];

      setNurses(activeNurses);

      // Automatically select the district's only active nurse.
      setNurseId(activeNurses.length === 1 ? String(activeNurses[0].id) : "");

      setExistingReports(priorReportsResult.data || []);

      // --------------------------------------------------
      // CURRENT AND HISTORICAL AREAS ASSIGNED BY THIS MIDWIFE ONLY
      // --------------------------------------------------
      //
      // The assigned_by field must contain the logged-in
      // midwife's users.id.
      //
      // This prevents reports assigned to another midwife
      // from being included merely because they share
      // the same district.
      // --------------------------------------------------

      const { data: assignments, error: assignmentsError } = await supabase
        .from("worker_area_assignments")
        .select(
          "id, worker_id, local_area_id, assigned_by, is_active, assigned_at",
        )
        .eq("assigned_by", currentUser.id);

      if (assignmentsError) throw assignmentsError;

      const assignmentRows = assignments || [];

      const assignedWorkerIds = new Set(
        assignmentRows.map((item) => String(item.worker_id)),
      );

      const assignedAreaIds = [
        ...new Set(assignmentRows.map((item) => String(item.local_area_id))),
      ];

      let assignedAreas = [];

      if (assignedAreaIds.length > 0) {
        const { data, error: areasError } = await supabase
          .from("local_areas")
          .select("id, name, type, barangay_id")
          .in("id", assignedAreaIds);

        if (areasError) throw areasError;

        assignedAreas = data || [];
      }

      // Only areas in this midwife's district are eligible.
      const areasById = new Map(
        assignedAreas
          .filter((area) => barangayIds.has(String(area.barangay_id)))
          .map((area) => [String(area.id), area]),
      );

      // Worker ID -> areas assigned to this midwife.
      const areasByWorker = new Map();

      assignmentRows.forEach((assignment) => {
        const area = areasById.get(String(assignment.local_area_id));

        if (!area) return;

        const workerKey = String(assignment.worker_id);

        if (!areasByWorker.has(workerKey)) {
          areasByWorker.set(workerKey, []);
        }

        areasByWorker.get(workerKey).push({ ...area, assignment });
      });

      // --------------------------------------------------
      // BNS REPORTS
      // --------------------------------------------------
      //
      // A BNS report is included only when:
      // 1. It is approved.
      // 2. Its reporting month/year matches.
      // 3. Its barangay belongs to this district.
      // 4. The BNS has a verified area assignment made
      //    by the logged-in midwife.
      // 5. The report's barangay matches one of the
      //    BNS worker's areas assigned by this midwife.
      // --------------------------------------------------

      const uniqueCandidateBns = Array.from(
        new Map(
          (bnsResult.data || [])
            .filter(
              (report) =>
                report.barangay_id != null &&
                barangayIds.has(String(report.barangay_id)),
            )
            .map((report) => [String(report.id), report]),
        ).values(),
      );

      const bnsIds = [
        ...new Set(uniqueCandidateBns.map((report) => String(report.bns_id))),
      ];

      let bnsUsersById = new Map();

      if (bnsIds.length > 0) {
        const { data, error: usersError } = await supabase
          .from("users")
          .select(
            "id, username, first_name, middle_name, last_name, role, district_id, is_retired",
          )
          .in("id", bnsIds);

        if (usersError) throw usersError;

        bnsUsersById = new Map(
          (data || [])
            .filter((user) => user.role === "bns")
            .map((user) => [String(user.id), user]),
        );
      }

      const warnings = [];
      // Historical assignments alone cannot prove an end date. Require the
      // current midwife's recorded review for inactive assignment coverage.
      const eligibleAreas = (report, workerId) => {
        const submitted = Date.parse(report.submitted_at || "");
        return (areasByWorker.get(String(workerId)) || []).filter(
          ({ assignment }) => {
            const start = Date.parse(assignment.assigned_at || "");
            return (
              Number.isFinite(start) &&
              Number.isFinite(submitted) &&
              start <= submitted &&
              (assignment.is_active === true ||
                String(report.reviewed_by) === String(currentUser.id))
            );
          },
        );
      };
      const relevant = (report, workerId) =>
        assignedWorkerIds.has(String(workerId)) ||
        String(report.reviewed_by) === String(currentUser.id);
      const verifiedBns = uniqueCandidateBns
        .filter((report) => {
          const workerId = String(report.bns_id);
          const worker = bnsUsersById.get(workerId);
          const workerAreas = eligibleAreas(report, workerId);

          const valid =
            !!worker &&
            workerAreas.some(
              (area) => String(area.barangay_id) === String(report.barangay_id),
            );
          if (!valid && relevant(report, workerId))
            warnings.push(
              `BNS report #${report.id}: historical coverage could not be verified.`,
            );
          return valid;
        })
        .map((report) => ({
          ...report,
          sourceName: displayName(bnsUsersById.get(String(report.bns_id))),
          sourceRetired:
            bnsUsersById.get(String(report.bns_id))?.is_retired === true,
          barangayName: barangayNames.get(String(report.barangay_id)) || "",
        }));

      // --------------------------------------------------
      // BHW REPORTS
      // --------------------------------------------------
      //
      // A BHW report is included only when:
      // 1. It is reviewed for the selected period.
      // 2. The BHW has a verified area assigned by this
      //    particular midwife.
      // 3. The assigned area belongs to this district.
      // 4. If report_data.area_ids exists, it intersects
      //    the BHW's verified assigned areas.
      //
      // Legacy reports without area_ids require reconciliation.
      // --------------------------------------------------

      const uniqueCandidateBhw = Array.from(
        new Map(
          (bhwResult.data || []).map((report) => [String(report.id), report]),
        ).values(),
      );

      const bhwIds = [
        ...new Set(uniqueCandidateBhw.map((report) => String(report.bhw_id))),
      ];

      let verifiedBhw = [];

      if (bhwIds.length > 0) {
        const { data: bhwUsers, error: usersError } = await supabase
          .from("users")
          .select(
            "id, username, first_name, middle_name, last_name, role, district_id, is_retired",
          )
          .in("id", bhwIds);

        if (usersError) throw usersError;

        const bhwUsersById = new Map(
          (bhwUsers || [])
            .filter((user) => user.role === "bhw")
            .map((user) => [String(user.id), user]),
        );

        verifiedBhw = uniqueCandidateBhw
          .filter((report) => relevant(report, report.bhw_id))
          .map((report) => {
            const reportData = asObject(report.report_data);

            const workerAreas = eligibleAreas(report, report.bhw_id);

            const hasAreaIds = Array.isArray(reportData.area_ids);

            const coveredAreas = workerAreas.filter((area) => {
              if (!barangayIds.has(String(area.barangay_id))) {
                return false;
              }

              // Older reports may not contain area_ids.
              if (!hasAreaIds) return true;

              return reportData.area_ids.some(
                (id) => String(id) === String(area.id),
              );
            });

            if (
              !bhwUsersById.has(String(report.bhw_id)) ||
              !coveredAreas.length ||
              !hasAreaIds ||
              !reportData.area_ids.length ||
              !reportData.area_ids.every((id) =>
                coveredAreas.some((area) => String(area.id) === String(id)),
              )
            ) {
              warnings.push(
                `BHW report #${report.id}: complete saved area coverage could not be verified.`,
              );
              return null;
            }

            const coveredBarangayNames = [
              ...new Set(
                coveredAreas
                  .map((area) => barangayNames.get(String(area.barangay_id)))
                  .filter(Boolean),
              ),
            ];

            return {
              ...report,
              sourceName: displayName(bhwUsersById.get(String(report.bhw_id))),
              sourceRetired:
                bhwUsersById.get(String(report.bhw_id))?.is_retired === true,
              barangayName: coveredBarangayNames.join(", "),
              coveredAreaIds: coveredAreas.map((area) => area.id),
            };
          })
          .filter(Boolean);
      }

      // --------------------------------------------------
      // DIRECT ANC / MATERNAL ASSESSMENT SOURCE RECORDS
      // Scope through this midwife's assigned local areas -> households -> residents.
      // Archived records are retained as valid historical service records.
      // --------------------------------------------------
      const periodStart = `${year}-${String(month).padStart(2, "0")}-01`;
      const lastDay = new Date(Number(year), Number(month), 0).getDate();
      const periodEnd = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      const eligibleLocalAreaIds = [...areasById.keys()];
      let maternalAssessments = [];
      let ancVisits = [];
      let pregnancyRows = [];
      let maternalDeliveries = [];
      let maternalBirthOutcomes = [];
      let postpartumVisits = [];
      let postpartumSupplements = [];
      let childHealthRows = [];
      let childImmunizationRows = [];
      let childDewormingRows = [];
      let sickChildConsultationRows = [];

      if (eligibleLocalAreaIds.length) {
        const { data: householdRows, error: householdError } = await supabase
          .from("households")
          .select("id, local_area_id")
          .in("local_area_id", eligibleLocalAreaIds);
        if (householdError) throw householdError;
        const householdIds = (householdRows || []).map((row) => row.id);

        if (householdIds.length) {
          const { data: residentRows, error: residentError } = await supabase
            .from("residents")
            .select("id, household_id, birth_date")
            .in("household_id", householdIds);
          if (residentError) throw residentError;
          const residentIds = (residentRows || []).map((row) => row.id);
          const residentBirthDateById = new Map(
            (residentRows || []).map((row) => [String(row.id), row.birth_date]),
          );

          if (residentIds.length) {
            const { data: pregnancies, error: pregnancyError } = await supabase
              .from("pregnant_women")
              .select("id, resident_id, gravida, is_archived")
              .in("resident_id", residentIds);
            if (pregnancyError) throw pregnancyError;
            pregnancyRows = (pregnancies || []).map((row) => ({
              ...row,
              birth_date:
                residentBirthDateById.get(String(row.resident_id)) || null,
            }));
            const pregnancyIds = pregnancyRows.map((row) => row.id);

            if (pregnancyIds.length) {
              const [assessmentResult, visitResult] = await Promise.all([
                supabase
                  .from("maternal_assessments")
                  .select(
                    "id, pregnant_woman_id, pregnant_woman_visit_id, assessment_date, trimester, bmi, bmi_category, td_dose_number, iron_folic_acid_given, iron_folic_acid_tablets, calcium_given, calcium_tablets, iodine_supplement_given, deworming_given, deworming_date, syphilis_screening_status, hepatitis_b_screening_status, hiv_screening_status, cbc_done, anemia_status, gestational_diabetes_screened, gestational_diabetes_result",
                  )
                  .in("pregnant_woman_id", pregnancyIds)
                  .gte("assessment_date", periodStart)
                  .lte("assessment_date", periodEnd),
                supabase
                  .from("pregnant_woman_visits")
                  .select(
                    "id, pregnant_woman_id, visit_date, gestational_age_weeks",
                  )
                  .in("pregnant_woman_id", pregnancyIds)
                  .lte("visit_date", periodEnd),
              ]);
              if (assessmentResult.error) throw assessmentResult.error;
              if (visitResult.error) throw visitResult.error;
              maternalAssessments = assessmentResult.data || [];
              ancVisits = (visitResult.data || []).map((visit) => ({
                ...visit,
                __in_reporting_period:
                  visit.visit_date >= periodStart &&
                  visit.visit_date <= periodEnd,
              }));
              const deliveryResult = await supabase
                .from("maternal_deliveries")
                .select(
                  "id, pregnant_woman_id, delivery_date, delivery_setting, facility_sector, attendant_category, mode_of_delivery, pregnancy_outcome",
                )
                .in("pregnant_woman_id", pregnancyIds)
                .gte("delivery_date", periodStart)
                .lte("delivery_date", periodEnd);
              if (deliveryResult.error) throw deliveryResult.error;
              maternalDeliveries = deliveryResult.data || [];

              // Postpartum visits must use the existing token-validated RPC.
              // Direct PostgREST SELECT uses the anon role in this app's custom
              // login system and is not permitted for this sensitive table.
              const mchmsToken = sessionStorage.getItem("mchms_session_token");
              if (!mchmsToken) {
                throw new Error(
                  "Your MCHMS session has expired. Please log in again.",
                );
              }

              const postpartumRows = [];
              const postpartumBatchSize = 10;
              for (
                let offset = 0;
                offset < pregnancyIds.length;
                offset += postpartumBatchSize
              ) {
                const batch = pregnancyIds.slice(
                  offset,
                  offset + postpartumBatchSize,
                );
                const batchResults = await Promise.all(
                  batch.map(async (pregnancyId) => {
                    const { data, error: postpartumError } = await supabase.rpc(
                      "mchms_list_postpartum_visits",
                      { p_token: mchmsToken, p_pregnancy_id: pregnancyId },
                    );
                    if (postpartumError) throw postpartumError;
                    if (!Array.isArray(data)) {
                      throw new Error(
                        "The postpartum visit service returned an invalid response.",
                      );
                    }
                    return data;
                  }),
                );
                batchResults.forEach((rows) => postpartumRows.push(...rows));
              }

              // Keep only visits within the selected reporting cutoff and
              // de-duplicate by primary key in case an RPC returns repeats.
              postpartumVisits = Array.from(
                new Map(
                  postpartumRows
                    .filter((row) => row?.id && row.visit_date <= periodEnd)
                    .map((row) => [String(row.id), row]),
                ).values(),
              );
              const deliveryIds = maternalDeliveries.map((row) => row.id);
              if (deliveryIds.length) {
                const { data, error: outcomesError } = await supabase
                  .from("maternal_birth_outcomes")
                  .select(
                    "id, maternal_delivery_id, outcome, sex, birth_weight_kg, term_status",
                  )
                  .in("maternal_delivery_id", deliveryIds);
                if (outcomesError) throw outcomesError;
                maternalBirthOutcomes = data || [];
              }
              const postpartumVisitIds = postpartumVisits.map((row) => row.id);
              if (postpartumVisitIds.length) {
                const { data, error: supplementsError } = await supabase
                  .from("postpartum_supplementations")
                  .select(
                    "id, postpartum_visit_id, pregnant_woman_id, iron_folic_acid_given, iron_folic_acid_tablets, vitamin_a_given, vitamin_a_dose_iu",
                  )
                  .in("postpartum_visit_id", postpartumVisitIds);
                if (supplementsError) throw supplementsError;
                postpartumSupplements = data || [];
              }
            }
          }
        }
      }

      // --------------------------------------------------
      // DIRECT CHILD CARE SOURCE RECORDS
      // Scoped to the same midwife-assigned local areas as ANC.
      // Child Monitoring uses child_health_record_id as the parent key.
      // --------------------------------------------------
      if (eligibleLocalAreaIds.length) {
        const { data: childHouseholds, error: childHouseholdError } =
          await supabase
            .from("households")
            .select("id")
            .in("local_area_id", eligibleLocalAreaIds);
        if (childHouseholdError) throw childHouseholdError;
        const childHouseholdIds = (childHouseholds || []).map((row) => row.id);
        if (childHouseholdIds.length) {
          const { data: childResidents, error: childResidentError } =
            await supabase
              .from("residents")
              .select("id, birth_date")
              .in("household_id", childHouseholdIds);
          if (childResidentError) throw childResidentError;
          const childResidentIds = (childResidents || []).map((row) => row.id);
          if (childResidentIds.length) {
            const { data: childRows, error: childRowsError } = await supabase
              .from("child_health_records")
              .select("id, resident_id, date_of_birth, sex")
              .in("resident_id", childResidentIds);
            if (childRowsError) throw childRowsError;
            const residentBirthDate = new Map(
              (childResidents || []).map((row) => [
                String(row.id),
                row.birth_date,
              ]),
            );
            childHealthRows = (childRows || []).map((row) => ({
              ...row,
              date_of_birth:
                row.date_of_birth ||
                residentBirthDate.get(String(row.resident_id)) ||
                null,
            }));
            const childRecordIds = childHealthRows.map((row) => row.id);
            if (childRecordIds.length) {
              const [immunizationResult, dewormingResult, sickChildResult] =
                await Promise.all([
                  supabase
                    .from("child_immunization")
                    .select(
                      "id, child_health_record_id, vaccination_date, vaccine_name, dose, hepb_timing",
                    )
                    .in("child_health_record_id", childRecordIds)
                    .gte("vaccination_date", periodStart)
                    .lte("vaccination_date", periodEnd),
                  supabase
                    .from("child_deworming")
                    .select(
                      "id, child_health_record_id, deworming_date, status",
                    )
                    .in("child_health_record_id", childRecordIds)
                    .gte("deworming_date", `${year}-01-01`)
                    .lte("deworming_date", periodEnd),
                  supabase
                    .from("child_sick_consultations")
                    .select(
                      "id, child_health_record_id, consultation_date, diagnosis, vitamin_a_given, ors_given, zinc_given, pneumonia_treatment_status",
                    )
                    .in("child_health_record_id", childRecordIds)
                    .gte("consultation_date", periodStart)
                    .lte("consultation_date", periodEnd),
                ]);
              if (immunizationResult.error) throw immunizationResult.error;
              if (dewormingResult.error) throw dewormingResult.error;
              if (sickChildResult.error) throw sickChildResult.error;
              childImmunizationRows = immunizationResult.data || [];
              childDewormingRows = dewormingResult.data || [];
              sickChildConsultationRows = sickChildResult.data || [];
            }
          }
        }
      }

      const childCare = aggregateChildCareIndicators({
        children: childHealthRows,
        immunizations: childImmunizationRows,
        deworming: childDewormingRows,
        sickChildConsultations: sickChildConsultationRows,
        periodStart,
        periodEnd,
        yearStart: `${year}-01-01`,
      });
      setChildCareTotals(childCare);
      setChildCareSnapshot({
        children: childHealthRows,
        immunizations: childImmunizationRows,
        deworming: childDewormingRows,
        sickChildConsultations: sickChildConsultationRows,
      });

      // --------------------------------------------------
      // DIRECT ORAL HEALTH SOURCE RECORDS (FHSIS SECTION D)
      // Scope records through the Midwife's assigned local areas:
      // local_areas -> households -> residents -> oral_health_services.
      // --------------------------------------------------
      let oralHealthRows = [];
      if (eligibleLocalAreaIds.length) {
        const { data: oralHouseholds, error: oralHouseholdError } =
          await supabase
            .from("households")
            .select("id")
            .in("local_area_id", eligibleLocalAreaIds);
        if (oralHouseholdError) throw oralHouseholdError;
        const oralHouseholdIds = (oralHouseholds || []).map((row) => row.id);

        if (oralHouseholdIds.length) {
          const { data: oralResidents, error: oralResidentError } =
            await supabase
              .from("residents")
              .select("id, birth_date")
              .in("household_id", oralHouseholdIds);
          if (oralResidentError) throw oralResidentError;
          const oralResidentIds = (oralResidents || []).map((row) => row.id);

          if (oralResidentIds.length) {
            const birthDateByResident = new Map(
              (oralResidents || []).map((row) => [
                String(row.id),
                row.birth_date,
              ]),
            );
            // Read directly from the same Supabase table used by the
            // Oral Health Services page. Limit the query to residents in this
            // Midwife's assigned local areas and the selected reporting month.
            const { data: oralServiceRows, error: oralServiceError } =
              await supabase
                .from("oral_health_services")
                .select("*")
                .in("resident_id", oralResidentIds)
                .gte("service_date", periodStart)
                .lte("service_date", periodEnd)
                .order("service_date", { ascending: false })
                .order("id", { ascending: false })
                .limit(5000);

            if (oralServiceError) throw oralServiceError;

            oralHealthRows = (oralServiceRows || []).map((row) => ({
              ...row,
              birth_date:
                row.birth_date ||
                birthDateByResident.get(String(row.resident_id)) ||
                null,
            }));
          }
        }
      }

      const oralHealth = aggregateOralHealthIndicators(oralHealthRows);
      setOralHealthTotals(oralHealth);
      setOralHealthSnapshot(oralHealthRows);

      setMaternalTotals(
        aggregateMaternalIndicators({
          assessments: maternalAssessments,
          visits: ancVisits,
          pregnancies: pregnancyRows,
          periodEndForAge: periodEnd,
        }),
      );
      setMaternalSourceSnapshot({
        assessments: maternalAssessments,
        visits: ancVisits,
      });
      setMaternalDeliveryTotals(
        aggregateMaternalDeliveryIndicators({
          deliveries: maternalDeliveries,
          outcomes: maternalBirthOutcomes,
          postpartumVisits,
          postpartumSupplements,
          pregnancies: pregnancyRows,
          periodStart,
          periodEnd,
        }),
      );
      setMaternalDeliverySnapshot({
        deliveries: maternalDeliveries,
        outcomes: maternalBirthOutcomes,
        postpartumVisits,
        postpartumSupplements,
      });

      setCoverageWarnings(warnings);
      // Remove duplicate source report IDs.
      setBnsReports(
        Array.from(
          new Map(
            verifiedBns.map((report) => [String(report.id), report]),
          ).values(),
        ),
      );

      setBhwReports(
        Array.from(
          new Map(
            verifiedBhw.map((report) => [String(report.id), report]),
          ).values(),
        ),
      );
    } catch (err) {
      console.error("Failed to load Midwife FHSIS data:", err);
      setError(err?.message || "Unable to load district source reports.");
      setBnsReports([]);
      setBhwReports([]);
      setMaternalTotals(emptyMaternalTotals());
      setChildCareTotals(emptyChildCareTotals());
      setOralHealthTotals(emptyOralHealthTotals());
      setOralHealthSnapshot([]);
      setChildCareSnapshot({
        children: [],
        immunizations: [],
        deworming: [],
        sickChildConsultations: [],
      });
      setMaternalSourceSnapshot({ assessments: [], visits: [] });
      setMaternalDeliveryTotals(emptyMaternalDeliveryTotals());
      setMaternalDeliverySnapshot({
        deliveries: [],
        outcomes: [],
        postpartumVisits: [],
        postpartumSupplements: [],
      });
      setNurses([]);
      setNurseId("");
    } finally {
      setLoading(false);
    }
  }, [currentUser, districtId, month, year]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData, refreshKey]);

  const bnsTotals = useMemo(() => {
    const totals = emptyBnsTotals();
    bnsReports.forEach((report) => addBnsReport(totals, report.report_data));
    return totals;
  }, [bnsReports]);

  const bhwTotals = useMemo(() => {
    const totals = emptyBhwTotals();
    bhwReports.forEach((report) => addBhwReport(totals, report.report_data));
    return totals;
  }, [bhwReports]);

  const postpartumTotals = useMemo(
    () => consolidatePostpartum(bhwReports, month, year),
    [bhwReports, month, year],
  );

  const selectedNurse = nurses.find(
    (nurse) => String(nurse.id) === String(nurseId),
  );

  const alreadySubmitted = existingReports.find(
    (report) => !["draft", "returned"].includes(report.status),
  );

  const existingDraft = existingReports.find(
    (report) =>
      String(report.nurse_id || "") === String(nurseId) &&
      report.status === "draft",
  );

  const existingReturned = existingReports.find(
    (report) =>
      String(report.nurse_id || "") === String(nurseId) &&
      report.status === "returned",
  );

  const hasMaternalSourceData =
    maternalSourceSnapshot.assessments.length > 0 ||
    maternalSourceSnapshot.visits.length > 0 ||
    maternalDeliverySnapshot.deliveries.length > 0 ||
    maternalDeliverySnapshot.postpartumVisits.length > 0;
  const hasChildCareSourceData = childCareSnapshot.children.length > 0;

  const hasSourceReports =
    bnsReports.length > 0 ||
    bhwReports.length > 0 ||
    hasMaternalSourceData ||
    hasChildCareSourceData ||
    oralHealthSnapshot.length > 0;

  const buildReportData = () => ({
    report_type: "midwife_nurse_fhsis",
    reporting_period: {
      month,
      month_name: MONTHS[month - 1],
      year,
    },
    district: {
      id: districtId,
      name: district?.name || "",
    },
    prepared_by: {
      midwife_id: currentUser.id,
      name: displayName(currentUser),
    },
    submitted_to: selectedNurse
      ? {
          nurse_id: selectedNurse.id,
          name: displayName(selectedNurse),
          district_id: selectedNurse.district_id,
        }
      : null,
    source_counts: {
      bns_child_monthly_reports: bnsReports.length,
      bhw_monthly_reports: bhwReports.length,
      total_unique_source_reports: bnsReports.length + bhwReports.length,
      maternal_assessment_records: maternalSourceSnapshot.assessments.length,
      anc_visit_records: maternalSourceSnapshot.visits.length,
      maternal_delivery_records: maternalDeliverySnapshot.deliveries.length,
      maternal_birth_outcome_records: maternalDeliverySnapshot.outcomes.length,
      postpartum_visit_records:
        maternalDeliverySnapshot.postpartumVisits.length,
      child_health_records: childCareSnapshot.children.length,
      child_immunization_records: childCareSnapshot.immunizations.length,
      child_deworming_records: childCareSnapshot.deworming.length,
      child_sick_consultation_records:
        childCareSnapshot.sickChildConsultations.length,
      oral_health_service_records: oralHealthSnapshot.length,
    },
    bns_child_indicators: bnsTotals,
    bhw_maternal_community_indicators: {
      ...bhwTotals,
      maternal_postpartum_indicators: postpartumTotals,
    },
    maternal_anc_indicators: maternalTotals,
    maternal_delivery_postpartum_indicators: maternalDeliveryTotals,
    child_care_service_indicators: childCareTotals,
    oral_health_service_indicators: oralHealthTotals,
    indicator_limitations: [
      "Historical assignment end dates are unavailable; inactive assignments require recorded review by this midwife.",
      "Valid historical reports are retained regardless of worker retirement or patient archive status.",
      "This consolidation combines approved BNS and reviewed BHW report_data with direct ANC and maternal_assessment records from the midwife-assigned local areas.",
      "Family-planning age groups are separated from contraceptive methods.",
      "Array record counts represent source snapshot records and are not added to numeric indicators.",
      "Prenatal trimester counts represent visit entries, not necessarily unique pregnant women.",
      "Iron-folic acid and calcium completion remain unavailable because the schema has tablet counts but no verified completion threshold. These cells are intentionally blank.",
      "ANC visit totals count unique pregnant women with at least four recorded visits up to period end and at least one visit during the reporting month.",
      "B2 deliveries are counted once per maternal_deliveries record; newborn outcomes are counted per maternal_birth_outcomes record. Low birth weight is below 2.5 kg; unknown birth weight means the field is null. Delivery age groups use maternal resident birth dates.",
      "B3 postpartum check-ups count unique mothers with at least two reviewed postpartum_visits in the reporting month. Vitamin A counts unique mothers with a recorded vitamin_a_given=true linked to a reviewed postpartum visit. Postpartum iron-folic-acid completion remains blank because no completion threshold is defined.",
      "Summed source indicators may include duplicate people when source reports overlap.",
      "Postpartum counts are supplementary source totals, not unique district mothers; missing or overlapping snapshots are excluded and cutoffs may differ.",
      "The age_0_11 and age_0_12 BNS indicators are separate and must not be added together as a unique-child total.",
      "Section C direct child-care indicators use child_health_records and linked child_immunization, child_deworming, and child_sick_consultations records from assigned areas. Sick-child indicators count distinct consultation records in the reporting month and classify age on consultation date; repeat encounters are counted separately.",
      "BNS child-monitoring arrays are supplementary source-record counts. Immunization A1 values are classified from administered vaccine_name and dose; HepB within 24 hours is counted only when hepb_timing explicitly indicates the timing.",
      "Section D oral-health indicators use oral_health_services linked to residents in the Midwife assigned local areas. Each resident is counted once per indicator in the reporting month; age is calculated on service_date.",
      "Section E is limited to maternal-relevant indicators: E3 remains blank until two completed deworming doses for WRA aged 20-49 can be verified; E4 reuses maternal HIV, syphilis, and Hepatitis B screening reported in Section B1 and is not double-counted.",
      "Section H reports fetal deaths from maternal_birth_outcomes. Total, maternal, under-five, infant, neonatal, early neonatal, and perinatal deaths remain blank until a verified death registry with dates and classifications is available.",
      "Section I live births are counted from liveborn maternal_birth_outcomes linked to deliveries in the reporting period; adolescent live births use the mother's age on delivery date and count female mothers aged 15-19.",
    ],
  });

  const buildSourceSnapshot = () => ({
    snapshot_created_at: new Date().toISOString(),
    reporting_period: { month, year },
    district_id: districtId,
    midwife_id: currentUser.id,
    nurse_id: selectedNurse?.id || null,
    source_rules: {
      bns_status: "approved",
      bhw_status: "reviewed",

      bns_district_filter: "barangays.district_id = midwife.district_id",

      bhw_district_filter:
        "verified current or historical assignments -> local_areas -> barangays.district_id",

      assignment_owner_filter:
        "worker_area_assignments.assigned_by = current midwife users.id",

      assignment_history_rule:
        "Assigned before submission; inactive assignments require review by current midwife; end dates unavailable.",

      bns_requires_verified_assignment_by_current_midwife: true,
      bns_report_barangay_must_match_assigned_area: true,
      bhw_requires_verified_assignment_by_current_midwife: true,
      bhw_all_area_ids_checked_against_verified_assignments: true,

      deduplicated_by_source_report_id: true,
    },
    maternal_delivery_postpartum_source: {
      deliveries: maternalDeliverySnapshot.deliveries,
      birth_outcomes: maternalDeliverySnapshot.outcomes,
      postpartum_visits: maternalDeliverySnapshot.postpartumVisits,
      postpartum_supplementations:
        maternalDeliverySnapshot.postpartumSupplements,
    },
    oral_health_source: { oral_health_services: oralHealthSnapshot },
    child_care_source: {
      child_health_records: childCareSnapshot.children,
      immunizations: childCareSnapshot.immunizations,
      deworming: childCareSnapshot.deworming,
      sick_child_consultations: childCareSnapshot.sickChildConsultations,
    },
    bns_child_monthly_reports: bnsReports.map((report) => ({
      source_type: "bns_child_monthly_reports",
      source_report_id: report.id,
      bns_id: report.bns_id,
      barangay_id: report.barangay_id,
      barangay_name: report.barangayName,
      source_name: report.sourceName,
      source_retired: report.sourceRetired,
      status: report.status,
      report_month: report.report_month,
      report_year: report.report_year,
      submitted_at: report.submitted_at,
      reviewed_at: report.reviewed_at,
      report_data: report.report_data,
    })),
    maternal_anc_source: {
      maternal_assessment_ids: maternalSourceSnapshot.assessments.map(
        (row) => row.id,
      ),
      anc_visit_ids: maternalSourceSnapshot.visits.map((row) => row.id),
      assessment_record_count: maternalSourceSnapshot.assessments.length,
      anc_visit_record_count: maternalSourceSnapshot.visits.length,
      aggregation:
        "unique pregnant_woman_id counts; assessments filtered to reporting month; ANC visit history through period end",
    },
    bhw_monthly_reports: bhwReports.map((report) => ({
      source_type: "bhw_monthly_reports",
      source_report_id: report.id,
      bhw_id: report.bhw_id,
      source_name: report.sourceName,
      source_retired: report.sourceRetired,
      barangay_name: report.barangayName,
      covered_area_ids: report.coveredAreaIds,
      status: report.status,
      month: report.month,
      year: report.year,
      submitted_at: report.submitted_at,
      reviewed_at: report.reviewed_at,
      report_data: report.report_data,
    })),
  });

  const handleSubmit = async () => {
    setError("");
    setNotice("");

    if (coverageWarnings.length || loading) {
      setError(
        "Refresh and resolve unverified source coverage before submitting.",
      );
      return;
    }
    if (nurses.length === 0) {
      setError("No active nurse is assigned to your district.");
      return;
    }

    if (nurses.length > 1) {
      setError(
        "Multiple active nurses were found in your district. Please correct the nurse assignments before submitting.",
      );
      return;
    }

    if (!selectedNurse) {
      setError("The assigned nurse could not be identified. Please refresh.");
      return;
    }

    if (String(selectedNurse.district_id) !== String(districtId)) {
      setError(
        "Submission blocked: the nurse is not assigned to your district.",
      );
      return;
    }

    if (!hasSourceReports) {
      setError(
        "There are no eligible BNS, BHW, or ANC source records for this period in your assigned areas.",
      );
      return;
    }

    if (alreadySubmitted) {
      setError(
        `This report has already been ${alreadySubmitted.status} for this reporting period.`,
      );
      return;
    }

    const confirmed = window.confirm(
      `Submit the ${MONTHS[month - 1]} ${year} district FHSIS report to ${displayName(selectedNurse)}?`,
    );

    if (!confirmed) return;

    setSubmitting(true);

    try {
      // Verify the current midwife and district against the database.
      const { data: midwifeCheck, error: midwifeError } = await supabase
        .from("users")
        .select("id, role, district_id, is_active, is_retired")
        .eq("id", currentUser.id)
        .maybeSingle();

      if (midwifeError) throw midwifeError;

      if (
        !midwifeCheck ||
        midwifeCheck.role !== "midwife" ||
        midwifeCheck.is_active !== true ||
        midwifeCheck.is_retired !== false ||
        String(midwifeCheck.district_id) !== String(districtId)
      ) {
        throw new Error(
          "Your account or district assignment changed. Please refresh.",
        );
      }

      const { data: nurseCheck, error: nurseError } = await supabase
        .from("users")
        .select("id, role, district_id, is_active, is_retired")
        .eq("id", selectedNurse.id)
        .maybeSingle();

      if (nurseError) throw nurseError;

      if (
        !nurseCheck ||
        nurseCheck.role !== "nurse" ||
        nurseCheck.is_active !== true ||
        nurseCheck.is_retired !== false ||
        String(nurseCheck.district_id) !== String(districtId)
      ) {
        throw new Error(
          "The selected nurse is no longer active or assigned to your district.",
        );
      }

      // Prevent accidental duplicate submissions.
      const { data: duplicateRows, error: duplicateError } = await supabase
        .from("midwife_nurse_fhsis_reports")
        .select("id, status")
        .eq("reporting_month", month)
        .eq("reporting_year", year)
        .eq("district_id", districtId)
        .eq("midwife_id", currentUser.id)
        .not("status", "in", "(draft,returned)")
        .limit(1);

      if (duplicateError) throw duplicateError;

      if ((duplicateRows || []).length) {
        throw new Error(
          "This report has already been submitted to the selected nurse.",
        );
      }

      // Revalidate the BNS reports.
      const bnsIds = bnsReports.map((report) => report.id);

      if (bnsIds.length) {
        const { data, error: checkError } = await supabase
          .from("bns_child_monthly_reports")
          .select(
            "id, bns_id, status, report_month, report_year, barangay_id, report_data, reviewed_by",
          )
          .in("id", bnsIds);

        if (checkError) throw checkError;

        const expected = new Map(
          bnsReports.map((report) => [String(report.id), report]),
        );

        const valid = new Map(
          (data || [])
            .filter(
              (row) =>
                row.status === "approved" &&
                Number(row.report_month) === Number(month) &&
                Number(row.report_year) === Number(year),
            )
            .map((row) => [String(row.id), row]),
        );

        if (valid.size !== bnsIds.length) {
          throw new Error(
            "A BNS report changed status or reporting period. Refresh before submitting.",
          );
        }

        for (const row of valid.values()) {
          const original = expected.get(String(row.id));

          if (
            !original ||
            String(original.bns_id) !== String(row.bns_id) ||
            String(original.barangay_id) !== String(row.barangay_id) ||
            String(original.reviewed_by) !== String(row.reviewed_by) ||
            JSON.stringify(original.report_data) !==
              JSON.stringify(row.report_data)
          ) {
            throw new Error(
              "A BNS report assignment changed. Refresh before submitting.",
            );
          }
        }
      }

      // Revalidate BHW report status, period and saved area coverage.
      const bhwIds = bhwReports.map((report) => report.id);

      if (bhwIds.length) {
        const { data, error: checkError } = await supabase
          .from("bhw_monthly_reports")
          .select("id, bhw_id, status, month, year, report_data, reviewed_by")
          .in("id", bhwIds);

        if (checkError) throw checkError;

        const expected = new Map(
          bhwReports.map((report) => [String(report.id), report]),
        );

        const valid = new Map(
          (data || [])
            .filter(
              (row) =>
                row.status === "reviewed" &&
                Number(row.month) === Number(month) &&
                Number(row.year) === Number(year),
            )
            .map((row) => [String(row.id), row]),
        );

        if (valid.size !== bhwIds.length) {
          throw new Error(
            "A BHW report changed status or reporting period. Refresh before submitting.",
          );
        }

        for (const row of valid.values()) {
          const original = expected.get(String(row.id));

          if (
            !original ||
            String(original.bhw_id) !== String(row.bhw_id) ||
            String(original.reviewed_by) !== String(row.reviewed_by)
          ) {
            throw new Error(
              "A BHW report's worker assignment changed. Refresh before submitting.",
            );
          }

          if (
            JSON.stringify(row.report_data) !==
            JSON.stringify(original.report_data)
          )
            throw new Error(
              "A BHW report snapshot changed. Refresh before submitting.",
            );
          const savedAreaIds = asObject(row.report_data).area_ids;

          if (
            Array.isArray(savedAreaIds) &&
            !savedAreaIds.every((id) =>
              (original.coveredAreaIds || []).some(
                (coveredId) => String(coveredId) === String(id),
              ),
            )
          ) {
            throw new Error(
              "A BHW report's area coverage changed. Refresh before submitting.",
            );
          }
        }
      }

      const payload = {
        reporting_month: month,
        reporting_year: year,
        district_id: districtId,
        midwife_id: currentUser.id,
        nurse_id: selectedNurse.id,
        report_title: `District FHSIS Report - ${MONTHS[month - 1]} ${year}`,
        report_data: buildReportData(),
        source_snapshot: buildSourceSnapshot(),
        status: "submitted",
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let savedReportId = null;
      let submissionType = "new";

      if (existingDraft) {
        submissionType = "draft_submission";
        const { data, error: updateError } = await supabase
          .from("midwife_nurse_fhsis_reports")
          .update(payload)
          .eq("id", existingDraft.id)
          .eq("midwife_id", currentUser.id)
          .eq("status", "draft")
          .select("id")
          .maybeSingle();

        if (updateError) throw updateError;

        if (!data) {
          throw new Error(
            "The draft could not be updated. It may have changed; refresh and try again.",
          );
        }
        savedReportId = data.id;
      } else if (existingReturned) {
        submissionType = "returned_resubmission";
        // Resubmission updates the returned report rather than creating
        // another report for the same period and nurse.
        const { data, error: updateError } = await supabase
          .from("midwife_nurse_fhsis_reports")
          .update(payload)
          .eq("id", existingReturned.id)
          .eq("midwife_id", currentUser.id)
          .eq("status", "returned")
          .select("id")
          .maybeSingle();

        if (updateError) throw updateError;

        if (!data) {
          throw new Error(
            "The returned report could not be updated. Refresh and try again.",
          );
        }
        savedReportId = data.id;
      } else {
        const { data, error: insertError } = await supabase
          .from("midwife_nurse_fhsis_reports")
          .insert(payload)
          .select("id")
          .single();

        if (insertError) throw insertError;
        savedReportId = data.id;
      }

      await writeFhsisAudit(
        currentUser,
        submissionType === "returned_resubmission"
          ? "fhsis_report_resubmitted"
          : "fhsis_report_submitted",
        "success",
        {
          district_id: districtId,
          nurse_id: selectedNurse.id,
          reporting_month: month,
          reporting_year: year,
          submission_type: submissionType,
          previous_status:
            submissionType === "returned_resubmission"
              ? "returned"
              : submissionType === "draft_submission"
                ? "draft"
                : null,
          new_status: "submitted",
          bns_source_count: bnsReports.length,
          bhw_source_count: bhwReports.length,
        },
        savedReportId,
      );

      setNotice(
        `The ${MONTHS[month - 1]} ${year} report was submitted to ${displayName(selectedNurse)}.`,
      );

      setRefreshKey((value) => value + 1);
    } catch (err) {
      console.error("FHSIS submission failed:", err);
      await writeFhsisAudit(
        currentUser,
        "fhsis_report_submission_failed",
        "failed",
        {
          district_id: districtId,
          nurse_id: selectedNurse?.id ?? null,
          reporting_month: month,
          reporting_year: year,
          error_message: String(err?.message || "Unknown error").slice(0, 250),
        },
      );
      setError(err?.message || "The report could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      setError("");
      setDownloadingPdf(true);
      if (!district?.name)
        throw new Error("District information is not loaded yet.");
      if (!hasSourceReports)
        throw new Error("No eligible source reports to download.");
      await downloadMidwifeNurseFhsisPdf({
        month,
        year,
        districtName: district.name,
        midwifeName: displayName(currentUser),
        nurseName: selectedNurse ? displayName(selectedNurse) : "Not selected",
        bnsTotals,
        bhwTotals: {
          ...bhwTotals,
          maternal_postpartum_indicators: postpartumTotals,
        },
        maternalTotals,
        maternalDeliveryTotals,
        childCareTotals,
        oralHealthTotals,
        bnsCount: bnsReports.length,
        bhwCount: bhwReports.length,
        reportLabel: "Current consolidation preview (not a saved submission)",
        retiredBnsCount: bnsReports.filter((r) => r.sourceRetired).length,
        retiredBhwCount: bhwReports.filter((r) => r.sourceRetired).length,
        coverageWarningCount: coverageWarnings.length,
      });
      await writeFhsisAudit(
        currentUser,
        "fhsis_report_pdf_downloaded",
        "success",
        {
          district_id: districtId,
          nurse_id: selectedNurse?.id ?? null,
          reporting_month: month,
          reporting_year: year,
          bns_source_count: bnsReports.length,
          bhw_source_count: bhwReports.length,
        },
      );
    } catch (err) {
      console.error("FHSIS PDF download failed:", err);
      await writeFhsisAudit(
        currentUser,
        "fhsis_report_pdf_download_failed",
        "failed",
        {
          district_id: districtId,
          reporting_month: month,
          reporting_year: year,
          error_message: String(err?.message || "Unknown error").slice(0, 250),
        },
      );
      setError(err?.message || "Unable to download FHSIS PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const downloadSavedReport = async (report) => {
    try {
      const d = report.report_data;
      if (!d?.bns_child_indicators || !d?.bhw_maternal_community_indicators)
        throw new Error("Saved report totals are unavailable.");
      await downloadMidwifeNurseFhsisPdf({
        month: report.reporting_month,
        year: report.reporting_year,
        districtName: d.district?.name || district?.name,
        midwifeName: d.prepared_by?.name,
        nurseName: d.submitted_to?.name,
        bnsTotals: d.bns_child_indicators,
        bhwTotals: d.bhw_maternal_community_indicators,
        maternalTotals: d.maternal_anc_indicators || emptyMaternalTotals(),
        maternalDeliveryTotals:
          d.maternal_delivery_postpartum_indicators ||
          emptyMaternalDeliveryTotals(),
        childCareTotals:
          d.child_care_service_indicators || emptyChildCareTotals(),
        oralHealthTotals: d.oral_health_service_indicators || {},
        bnsCount: d.source_counts?.bns_child_monthly_reports,
        bhwCount: d.source_counts?.bhw_monthly_reports,
        reportLabel: `Saved report #${report.id} (${report.status})`,
      });
    } catch (err) {
      setError(err.message || "Saved PDF download failed.");
    }
  };

  const renderMaternalSection = () => (
    <SectionCard
      title="ANC and Maternal Assessment Indicators (FHSIS B1)"
      description="Unique pregnant women counted from maternal_assessments and pregnant_woman_visits in this midwife's assigned local areas."
      icon={ClipboardList}
    >
      <div className="bg-slate-50 px-5 py-3 text-xs text-slate-600">
        {maternalSourceSnapshot.assessments.length} maternal assessment records
        · {maternalSourceSnapshot.visits.length} ANC visit records included
      </div>
      <MetricTable
        rows={[
          ["women_with_4_anc_visits", "At least four ANC visits"],
          [
            "first_trimester_assessed",
            "First-trimester nutritional assessment with BMI",
          ],
          ["first_trimester_seen", "Seen during first trimester"],
          ["first_trimester_normal_bmi", "First-trimester normal BMI"],
          ["first_trimester_low_bmi", "First-trimester low BMI"],
          ["first_trimester_high_bmi", "First-trimester high BMI"],
          ["first_pregnancy_td2", "Primigravida with at least two Td doses"],
          [
            "subsequent_pregnancy_td3",
            "Multigravida with at least three Td doses",
          ],
          ["iodine_given", "Iodine capsules given"],
          ["deworming_given", "Deworming given"],
          ["syphilis_screened", "Syphilis screened"],
          ["syphilis_positive", "Syphilis positive"],
          ["hepatitis_b_screened", "Hepatitis B screened"],
          ["hepatitis_b_positive", "Hepatitis B positive"],
          ["hiv_screened", "HIV screened"],
          ["cbc_done", "CBC completed"],
          ["anemia_diagnosed", "Anemia diagnosed"],
          ["gestational_diabetes_screened", "Gestational diabetes screened"],
          ["gestational_diabetes_positive", "Gestational diabetes diagnosed"],
          [
            "iron_folic_acid_completed",
            "Iron-folic acid completed (completion rule unavailable)",
          ],
          [
            "calcium_completed",
            "Calcium completed (completion rule unavailable)",
          ],
        ].map(([key, label]) => ({ key, label, value: maternalTotals[key] }))}
      />
    </SectionCard>
  );

  const renderBnsSection = () => (
    <SectionCard
      title="BNS Child Indicators"
      description="Consolidated from approved BNS child monthly reports in this district."
      icon={Baby}
    >
      <div className="bg-slate-50 px-5 py-3 text-sm text-slate-600">
        <strong>{bnsReports.length}</strong> reviewed BNS reports included
      </div>

      {BNS_AGE_FIELDS.map(({ key, label }) => (
        <div key={key} className="border-t border-slate-100">
          <div className="px-5 pt-4">
            <h3 className="font-semibold text-slate-800">{label}</h3>
            {key === "age_0_11" && (
              <p className="mt-1 text-xs text-amber-700">
                The 0–11 and 0–12 month indicators overlap. They are displayed
                separately and must not be added together as unique children.
              </p>
            )}
          </div>
          <MetricTable
            rows={BNS_METRICS.map((metric) => ({
              key: metric.key,
              label: metric.label,
              value: bnsTotals[key][metric.key],
            }))}
          />
        </div>
      ))}

      <div className="border-t border-slate-100">
        <div className="px-5 pt-4">
          <h3 className="font-semibold text-slate-800">
            Child monitoring record counts
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Counts of saved child_monitoring records; these are not unique-child
            totals.
          </p>
        </div>
        <MetricTable
          rows={BNS_CHILD_MONITORING_FIELDS.map(({ key, label }) => ({
            key,
            label,
            value: bnsTotals.child_monitoring[key],
          }))}
        />
      </div>

      <div className="border-t border-slate-100">
        <div className="px-5 pt-4">
          <h3 className="font-semibold text-slate-800">
            Immunization counts available for FHSIS A1
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Only administered vaccine records are counted. A scheduled next
            vaccine is not counted.
          </p>
        </div>
        <MetricTable
          rows={BNS_IMMUNIZATION_FIELDS.map(({ key, label }) => ({
            key,
            label,
            value: bnsTotals.immunization[key],
          }))}
        />
      </div>

      <div className="p-4">
        <SourceReportList
          title="BNS source reports"
          reports={bnsReports}
          statusLabel="Approved"
          emptyText="No approved BNS reports match this reporting period and district."
        />
      </div>
    </SectionCard>
  );

  const renderOralHealthSection = () => (
    <SectionCard
      title="Oral Health Care and Services (FHSIS Section D)"
      description="Consolidated from oral_health_services linked to residents in this Midwife's assigned local areas."
      icon={Activity}
    >
      <div className="bg-slate-50 px-5 py-3 text-sm text-slate-600">
        <strong>{oralHealthTotals.source_records}</strong> service records ·{" "}
        <strong>{oralHealthTotals.unique_clients}</strong> unique clients
        included
      </div>
      <MetricTable
        rows={[
          [
            "exam_fit",
            "Age 5+ with oral examination and orally fit after rehabilitation",
          ],
          ["dmft", "Age 5+ with DMFT cases"],
          ["bohc_infants", "Infants 0–11 months who received BOHC"],
          ["bohc_children_1_4", "Children 1–4 years who received BOHC"],
          ["bohc_children_5_9", "Children 5–9 years who received BOHC"],
          ["bohc_adolescents", "Adolescents 10–19 years who received BOHC"],
          [
            "bohc_adolescents_10_14",
            "Adolescents 10–14 years who received BOHC",
          ],
          [
            "bohc_adolescents_15_19",
            "Adolescents 15–19 years who received BOHC",
          ],
          ["bohc_adults_20_59", "Adults 20–59 years who received BOHC"],
          [
            "bohc_seniors_60_plus",
            "Senior citizens 60+ years who received BOHC",
          ],
        ].flatMap(([key, label]) => [
          {
            key: `${key}_male`,
            label: `${label} — Male`,
            value: oralHealthTotals[key].male,
          },
          {
            key: `${key}_female`,
            label: `${label} — Female`,
            value: oralHealthTotals[key].female,
          },
          {
            key: `${key}_total`,
            label: `${label} — Total`,
            value: oralHealthTotals[key].total,
          },
        ])}
      />
      <div className="border-t border-slate-100 px-5 pt-4">
        <h3 className="font-semibold text-slate-800">
          Pregnant women who received BOHC
        </h3>
        <MetricTable
          rows={[
            {
              key: "age_10_14",
              label: "10–14 years",
              value: oralHealthTotals.pregnant_bohc.age_10_14,
            },
            {
              key: "age_15_19",
              label: "15–19 years",
              value: oralHealthTotals.pregnant_bohc.age_15_19,
            },
            {
              key: "age_20_49",
              label: "20–49 years",
              value: oralHealthTotals.pregnant_bohc.age_20_49,
            },
            {
              key: "total",
              label: "Total",
              value: oralHealthTotals.pregnant_bohc.total,
            },
          ]}
        />
      </div>
      <p className="px-5 py-3 text-xs text-slate-500">
        Clients are counted once per indicator for the reporting month. Age is
        determined on the service date.
      </p>
    </SectionCard>
  );

  const renderBhwSection = () => (
    <SectionCard
      title="BHW Maternal and Community Indicators"
      description="Consolidated from reviewed BHW reports covering eligible assigned areas."
      icon={HeartPulse}
    >
      <div className="bg-slate-50 px-5 py-3 text-sm text-slate-600">
        <strong>{bhwReports.length}</strong> reviewed BHW reports included
      </div>

      {BHW_OBJECT_FIELDS.map(({ key, label, fields }) => (
        <div key={key} className="border-t border-slate-100">
          <div className="px-5 pt-4">
            <h3 className="font-semibold text-slate-800">{label}</h3>
          </div>
          <MetricTable
            rows={fields.map((field) => ({
              key: field.key,
              label: field.label,
              value: bhwTotals[key][field.key],
            }))}
          />
        </div>
      ))}

      <div className="border-t border-slate-100">
        <div className="px-5 pt-4">
          <h3 className="font-semibold text-slate-800">
            Maternal Postpartum Monitoring (Supplementary)
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {postpartumTotals.included_source_reports} of {bhwReports.length}{" "}
            reviewed BHW reports included. Mother counts are source totals, not
            unique district patients.
          </p>
          {postpartumTotals.excluded_source_reports > 0 && (
            <p className="mt-2 text-sm text-amber-700">
              Partial or unavailable coverage:{" "}
              {postpartumTotals.excluded_source_reports} reports excluded due to
              missing, invalid, overlapping or out-of-scope postpartum
              snapshots.
            </p>
          )}
          {postpartumTotals.cutoff_dates.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Follow-up cutoffs: {postpartumTotals.cutoff_dates.join(", ")}.
              Review statuses reflect source generation.
            </p>
          )}
        </div>
        <MetricTable
          rows={POSTPARTUM_FIELDS.map(([key, label]) => ({
            key,
            label,
            value: postpartumTotals[key],
          }))}
        />
      </div>

      <div className="border-t border-slate-100">
        <div className="px-5 pt-4">
          <h3 className="font-semibold text-slate-800">
            Family planning indicators
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Age groups are separate from contraceptive methods. These totals
            reflect the values actually present in the saved BHW reports.
          </p>
        </div>

        {FAMILY_PLANNING_GROUPS.map(({ key, label }) => (
          <div key={key}>
            <h4 className="px-5 pt-4 text-sm font-medium text-slate-600">
              {label}
            </h4>
            <MetricTable
              rows={[
                ...FAMILY_PLANNING_METHODS,
                ...FAMILY_PLANNING_AGE_GROUPS,
              ].map((item) => ({
                key: item.key,
                label: item.label,
                value: bhwTotals.family_planning[key][item.key],
              }))}
            />
          </div>
        ))}
      </div>

      <div className="border-t border-slate-100">
        <div className="px-5 pt-4">
          <h3 className="font-semibold text-slate-800">
            Detailed record counts
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            These count entries in the saved source snapshots. They are not
            added to the numeric summary indicators.
          </p>
        </div>
        <MetricTable
          rows={[
            ...BHW_ARRAY_FIELDS.map(({ key, label }) => ({
              key,
              label,
              value: bhwTotals.records[key],
            })),
            ...PRENATAL_TRIMESTERS.map(({ key, label }) => ({
              key,
              label: `Prenatal checkup entries — ${label.toLowerCase()}`,
              value: bhwTotals.prenatal_checkup[key],
            })),
          ]}
        />
      </div>

      <div className="p-4">
        <SourceReportList
          title="BHW source reports"
          reports={bhwReports}
          emptyText="No reviewed BHW reports cover eligible assigned areas for this period."
        />
      </div>
    </SectionCard>
  );

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-7xl space-y-6 pb-10">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
              <ShieldCheck size={17} />
              Midwife to Nurse Reporting
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
              District FHSIS Report
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              Consolidate reviewed BNS and BHW reports for your district,
              inspect the source breakdown, and submit to an active nurse in the
              same district.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={
                loading || submitting || downloadingPdf || !hasSourceReports
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {downloadingPdf ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Download size={16} />
              )}
              {downloadingPdf ? "Generating PDF..." : "Download preview PDF"}
            </button>
            <button
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
              disabled={loading || submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm disabled:opacity-50"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
              Refresh reports
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle size={19} className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        {coverageWarnings.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <strong>
              Source coverage requires verification. Submission blocked.
            </strong>
            {coverageWarnings.map((warning, i) => (
              <p key={i}>{warning}</p>
            ))}
            <p>
              Ask the CHO or IT administrator to reconcile historical assignment
              evidence.
            </p>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <CheckCircle2 size={19} className="mt-0.5 shrink-0" />
            <p>{notice}</p>
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <ClipboardList size={19} className="text-emerald-700" />
            <h2 className="font-semibold text-slate-900">
              Reporting information
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Reporting month
              </label>
              <select
                value={month}
                onChange={(event) => setMonth(Number(event.target.value))}
                disabled={loading || submitting}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {MONTHS.map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Reporting year
              </label>
              <select
                value={year}
                onChange={(event) => setYear(Number(event.target.value))}
                disabled={loading || submitting}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {Array.from(
                  { length: 7 },
                  (_, index) => now.getFullYear() - 5 + index,
                ).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                District
              </label>
              <div className="flex min-h-[42px] items-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700">
                {district?.name || (loading ? "Loading…" : "Not assigned")}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Receiving nurse
              </label>

              <div className="flex min-h-[42px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <Users size={18} />
                </div>

                <div className="min-w-0 flex-1">
                  {loading ? (
                    <p className="text-sm text-slate-500">
                      Loading assigned nurse...
                    </p>
                  ) : selectedNurse ? (
                    <>
                      <p className="truncate text-sm font-semibold text-slate-800">
                        {displayName(selectedNurse)}
                      </p>
                      <p className="text-xs text-emerald-700">Active Nurse</p>
                    </>
                  ) : (
                    <p className="text-sm text-amber-700">
                      {nurses.length === 0
                        ? "No active nurse assigned to this district."
                        : "Multiple active nurses found. Please check the district assignment."}
                    </p>
                  )}
                </div>

                {selectedNurse && (
                  <CheckCircle2
                    size={19}
                    className="shrink-0 text-emerald-600"
                  />
                )}
              </div>

              {!loading && nurses.length > 1 && (
                <p className="mt-1 text-xs text-amber-700">
                  More than one active nurse is assigned to this district.
                  Please correct the district assignment before submitting.
                </p>
              )}
            </div>
          </div>

          <p className="mt-4 text-xs leading-5 text-slate-500">
            Only reviewed source reports for the selected month and year are
            included.
          </p>
        </section>

        {loading ? (
          <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white">
            <LoaderCircle size={30} className="animate-spin text-emerald-700" />
            <p className="text-sm text-slate-500">
              Loading reviewed district reports…
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  label: "BNS reports",
                  value: bnsReports.length,
                  description: "Reviewed child reports",
                  icon: Baby,
                  color: "text-emerald-700",
                },
                {
                  label: "BHW reports",
                  value: bhwReports.length,
                  description: "Reviewed maternal and community reports",
                  icon: HeartPulse,
                  color: "text-rose-600",
                },
                {
                  label: "Total sources",
                  value: bnsReports.length + bhwReports.length,
                  description: "Unique source reports",
                  icon: FileText,
                  color: "text-blue-600",
                },
                {
                  label: "Assigned nurse",
                  value: selectedNurse ? 1 : 0,
                  description: "Automatically selected district nurse",
                  icon: Users,
                  color: "text-violet-600",
                },
              ].map(({ label, value, description, icon: Icon, color }) => (
                <div
                  key={label}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-slate-500">{label}</p>
                    <Icon size={19} className={color} />
                  </div>
                  <p className="mt-3 text-3xl font-bold text-slate-900">
                    {value}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{description}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-6">
              {renderBnsSection()}
              {renderMaternalSection()}
              {renderOralHealthSection()}
              {renderBhwSection()}
            </div>

            <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <Activity size={20} className="text-emerald-700" />
                    <h2 className="font-semibold text-slate-900">
                      Submit consolidated report
                    </h2>
                  </div>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                    The system saves consolidated indicators and a snapshot of
                    every included source report. The selected nurse must belong
                    to your district.
                  </p>

                  {alreadySubmitted && (
                    <p className="mt-2 text-sm font-medium text-amber-800">
                      This report has already been {alreadySubmitted.status} to
                      a nurse for this reporting period.
                    </p>
                  )}

                  {existingReturned && !alreadySubmitted && (
                    <p className="mt-2 text-sm text-amber-800">
                      A returned report exists. Submitting will update that
                      report.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={
                    submitting ||
                    loading ||
                    !selectedNurse ||
                    !hasSourceReports ||
                    Boolean(alreadySubmitted) ||
                    coverageWarnings.length > 0
                  }
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {submitting ? (
                    <LoaderCircle size={18} className="animate-spin" />
                  ) : (
                    <Send size={18} />
                  )}
                  {submitting ? "Submitting…" : "Submit to Nurse"}
                </button>
              </div>

              {!hasSourceReports && (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  No eligible reviewed source reports are available for this
                  period. An empty report cannot be submitted.
                </p>
              )}
            </section>

            {existingReports.length > 0 && (
              <SectionCard
                title="Previously saved reports"
                description={`Your district reports for ${MONTHS[month - 1]} ${year}.`}
                icon={FileText}
              >
                <div className="divide-y divide-slate-100">
                  {existingReports.map((report) => (
                    <div
                      key={report.id}
                      className="flex flex-col justify-between gap-2 px-5 py-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="font-medium text-slate-800">
                          {report.report_title}
                          <button
                            type="button"
                            className="ml-2 text-xs text-emerald-700 underline"
                            onClick={() => downloadSavedReport(report)}
                          >
                            Download saved PDF
                          </button>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Report ID: {report.id}
                          {report.submitted_at
                            ? ` · Submitted ${new Date(report.submitted_at).toLocaleString()}`
                            : ""}
                        </p>
                        {report.reviewed_by && (
                          <p className="mt-1 text-xs text-slate-500">
                            Reviewed by nurse ID: {report.reviewed_by}
                          </p>
                        )}
                        {report.review_notes && (
                          <p className="mt-2 text-sm text-slate-600">
                            Nurse notes: {report.review_notes}
                          </p>
                        )}
                      </div>
                      <span
                        className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${
                          report.status === "reviewed"
                            ? "bg-emerald-100 text-emerald-800"
                            : report.status === "submitted"
                              ? "bg-blue-100 text-blue-800"
                              : report.status === "returned"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {report.status}
                      </span>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
