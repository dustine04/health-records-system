import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileCheck2,
  HeartPulse,
  Home,
  MapPin,
  RefreshCw,
  Save,
  Send,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import { Download } from "lucide-react";
import { downloadBhwMonthlyReportPdf } from "../../utils/bhwMonthlyReportPdf";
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

const EMPTY_REPORT = {
  pregnancy_tracking: {
    last_month: 0,
    new: 0,
    total: 0,
    mc_book: 0,
    birth_plan: 0,
    completed_home_visits: 0,
  },

  monitoring_summary: {
    high_risk_or_flagged: 0,
    for_review: 0,
    overdue_home_followups: 0,
    no_anc_record_this_month: 0,
    urgent_open_referrals: 0,
    without_upcoming_home_visit: 0,
  },

  pregnant_women: [],

  newborn_tracking: {
    summary: {
      newborns_with_activity: 0,
      newborn_screening_done: 0,
      exclusive_breastfeeding: 0,
      home_visits_recorded: 0,
      immunization_records: 0,
    },
    records: [],
  },

  prenatal_checkup: {
    first_trimester: [],
    second_trimester: [],
    third_trimester: [],
  },

  deliveries: {
    total: 0,
    at_health_facility: 0,
    with_pnv4: 0,
    with_completed_4_hv: 0,
    home_delivery: 0,
  },

  postpartum: {
    fp_completed_home_visit: 0,
    pregnant_next_month: 0,
  },

  pregnant_deworming: 0,

  postpartum_vitamin_a: 0,

  family_planning: {
    new_acceptors: {
      age_15_19: 0,
      age_20_49: 0,
      btl: 0,
      nsv: 0,
      coc: 0,
      pop: 0,
      iud: 0,
      dmpa: 0,
      lam: 0,
      condom: 0,
      implant: 0,
    },

    dropouts: {
      age_15_19: 0,
      age_20_49: 0,
      btl: 0,
      nsv: 0,
      coc: 0,
      pop: 0,
      iud: 0,
      dmpa: 0,
      lam: 0,
      condom: 0,
      implant: 0,
    },

    current_users: {
      age_15_19: 0,
      age_20_49: 0,
      btl: 0,
      nsv: 0,
      coc: 0,
      pop: 0,
      iud: 0,
      dmpa: 0,
      lam: 0,
      condom: 0,
      implant: 0,
    },
  },

  women_deworming: 0,

  consultation_referrals: 0,

  iec: {
    individual_health_counseling: 0,
    bench_conference: 0,
    household_study_group: 0,
    care_giver_class: 0,
  },

  tb_dots_referrals: 0,

  agencies_coordinated: "",

  deaths: [],
};

/* =========================================================
   GENERAL HELPERS
========================================================= */

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getMonthRange(month, year) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 1);

  return {
    start,
    end,
  };
}

async function fetchAllSupabaseRows(queryFactory, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await queryFactory().range(
      from,
      from + pageSize - 1,
    );
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function isDateInRange(dateValue, start, end) {
  if (!dateValue) return false;

  const date = new Date(`${dateValue}T00:00:00`);

  return date >= start && date < end;
}

function formatDate(value) {
  if (!value) return "-";

  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function calculateAge(birthDate, referenceDate = new Date()) {
  if (!birthDate) return "-";

  const birth = new Date(`${birthDate}T00:00:00`);

  let age = referenceDate.getFullYear() - birth.getFullYear();

  const monthDifference = referenceDate.getMonth() - birth.getMonth();

  if (
    monthDifference < 0 ||
    (monthDifference === 0 && referenceDate.getDate() < birth.getDate())
  ) {
    age--;
  }

  return age;
}

function getFullName(resident) {
  if (!resident) return "Unknown";

  return [resident.first_name, resident.middle_name, resident.last_name]
    .filter(Boolean)
    .join(" ");
}

function getTrimester(gestationalAge) {
  const weeks = Number(gestationalAge);

  if (!Number.isFinite(weeks)) {
    return "Unknown";
  }

  if (weeks <= 13) return "First Trimester";
  if (weeks <= 27) return "Second Trimester";

  return "Third Trimester";
}

function getTrimesterKey(gestationalAge) {
  const weeks = Number(gestationalAge);

  if (!Number.isFinite(weeks)) {
    return null;
  }

  if (weeks <= 13) return "first_trimester";
  if (weeks <= 27) return "second_trimester";

  return "third_trimester";
}

/* =========================================================
   REPORT STATUS HELPERS
========================================================= */

function isReportLocked(status) {
  return status === "submitted" || status === "reviewed";
}

function canEditReport(status) {
  return status === "draft" || status === "returned";
}

function canSubmitReport(status) {
  return status === "draft" || status === "returned";
}

function getStatusLabel(status) {
  switch (status) {
    case "draft":
      return "Draft";

    case "submitted":
      return "Submitted - Under Review";

    case "reviewed":
      return "Reviewed / Accepted";

    case "returned":
      return "Returned for Correction";

    default:
      return status || "Draft";
  }
}

/* =========================================================
   MERGE SAVED + AUTOMATIC REPORT
========================================================= */

function mergeReport(existing, generated) {
  const existingReport = existing || {};

  return {
    ...clone(EMPTY_REPORT),
    ...existingReport,

    pregnancy_tracking: {
      ...EMPTY_REPORT.pregnancy_tracking,
      ...(existingReport.pregnancy_tracking || {}),
      ...generated.pregnancy_tracking,
    },

    maternal_postpartum_indicators: generated.maternal_postpartum_indicators,
    newborn_tracking:
      generated.newborn_tracking ||
      existingReport.newborn_tracking ||
      clone(EMPTY_REPORT.newborn_tracking),
    pregnant_women: generated.pregnant_women,

    monitoring_summary: {
      ...EMPTY_REPORT.monitoring_summary,
      ...(existingReport.monitoring_summary || {}),
      ...(generated.monitoring_summary || EMPTY_REPORT.monitoring_summary),
    },

    prenatal_checkup: generated.prenatal_checkup,

    deliveries: {
      ...EMPTY_REPORT.deliveries,
      ...(existingReport.deliveries || {}),
      total: 0,
      at_health_facility: 0,
      with_pnv4: null,
      with_completed_4_hv: 0,
      home_delivery: 0,
      ...(generated.deliveries || {}),
    },

    postpartum: {
      ...EMPTY_REPORT.postpartum,
      ...(existingReport.postpartum || {}),
    },

    family_planning: {
      ...clone(EMPTY_REPORT.family_planning),
      ...(generated.family_planning || {}),
    },

    pregnant_deworming: generated.pregnant_deworming ?? 0,
    postpartum_vitamin_a: generated.postpartum_vitamin_a ?? 0,
    women_deworming: generated.women_deworming ?? null,
    consultation_referrals: generated.consultation_referrals ?? 0,
    tb_dots_referrals: generated.tb_dots_referrals ?? null,

    iec: {
      ...EMPTY_REPORT.iec,
      ...(generated.iec || {}),
    },

    agencies_coordinated: generated.agencies_coordinated ?? null,
    deaths: generated.deaths || [],
  };
}

/* =========================================================
   SMALL UI COMPONENTS
========================================================= */

function SectionCard({ title, icon: Icon, children, description }) {
  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <div className="flex items-center gap-2">
          {Icon && (
            <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <Icon size={19} />
            </div>
          )}

          <div>
            <h2 className="font-semibold text-gray-800">{title}</h2>

            {description && (
              <p className="mt-0.5 text-xs text-gray-500">{description}</p>
            )}
          </div>
        </div>
      </div>

      <div className="p-5">{children}</div>
    </section>
  );
}

function MetricValue({ label, value, note }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-gray-900">
        {value ?? 0}
      </p>
      {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
    </div>
  );
}

function InfoItem({ label, value }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
        {label}
      </p>

      <p className="mt-1 text-sm font-medium text-gray-800">{value || "-"}</p>
    </div>
  );
}

function Badge({ children, className = "" }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${className}`}
    >
      {children}
    </span>
  );
}

/* =========================================================
   PREGNANT WOMAN CARD
========================================================= */

function PregnantWomanCard({ woman, index, expanded, onToggle }) {
  const pregnancy = woman.pregnancy || {};

  const monthlyAnc = woman.monthly_anc || [];
  const monthlyHomeVisits = woman.monthly_home_visits || [];
  const monthlyReferrals = woman.monthly_referrals || [];

  const totalAnc = woman.all_anc_visits?.length || 0;
  const totalHomeVisits = woman.all_home_visits?.length || 0;
  const totalReferrals = woman.all_referrals?.length || 0;

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <button type="button" onClick={onToggle} className="w-full text-left">
        <div className="border-b border-gray-200 bg-gray-50 p-5 transition hover:bg-gray-100">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pink-100 text-pink-600">
                <UserRound size={21} />
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-blue-600">
                    Pregnant Woman #{index + 1}
                  </span>

                  {pregnancy.is_archived && (
                    <Badge className="bg-gray-200 text-gray-700">
                      Archived - historical record
                    </Badge>
                  )}
                  {pregnancy.family_record_no && (
                    <Badge className="bg-purple-50 text-purple-700">
                      Family Record: {pregnancy.family_record_no}
                    </Badge>
                  )}

                  <Badge className="bg-blue-50 text-blue-700">
                    Pregnancy ID: {pregnancy.id}
                  </Badge>
                </div>

                <h3 className="mt-1 text-lg font-bold text-gray-800">
                  {woman.name}
                </h3>

                <p className="mt-1 text-sm text-gray-500">
                  {woman.address || "Address not available"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge className="bg-blue-50 text-blue-700">
                ANC: {monthlyAnc.length}
              </Badge>

              <Badge className="bg-green-50 text-green-700">
                Home: {monthlyHomeVisits.length}
              </Badge>

              <Badge className="bg-orange-50 text-orange-700">
                Referrals: {monthlyReferrals.length}
              </Badge>

              {expanded ? (
                <ChevronUp size={20} className="text-gray-400" />
              ) : (
                <ChevronDown size={20} className="text-gray-400" />
              )}
            </div>
          </div>
        </div>
      </button>

      {expanded && (
        <div className="space-y-6 p-5">
          {/* PREGNANCY INFORMATION */}

          <div>
            <div className="mb-3 flex items-center gap-2">
              <HeartPulse size={18} className="text-pink-600" />

              <h4 className="font-semibold text-gray-800">
                Pregnancy Information
              </h4>
            </div>

            <div className="grid gap-4 rounded-lg border border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <InfoItem label="Name" value={woman.name} />

              <InfoItem
                label="Age"
                value={woman.age !== "-" ? `${woman.age} years old` : "-"}
              />

              <InfoItem
                label="Family Record No."
                value={pregnancy.family_record_no}
              />

              <InfoItem label="MC Book No." value={pregnancy.mc_book_number} />

              <InfoItem
                label="Registration Date"
                value={formatDate(pregnancy.date_of_registration)}
              />

              <InfoItem label="LMP" value={formatDate(pregnancy.lmp)} />

              <InfoItem label="EDC / EDD" value={formatDate(pregnancy.edc)} />

              <InfoItem label="Gravida" value={pregnancy.gravida} />

              <InfoItem label="Para" value={pregnancy.para} />

              <InfoItem label="Civil Status" value={pregnancy.civil_status} />

              <InfoItem
                label="Husband / Partner"
                value={pregnancy.husband_name}
              />

              <InfoItem label="Blood Type" value={pregnancy.blood_type} />

              <InfoItem
                label="PhilHealth No."
                value={pregnancy.philhealth_no}
              />

              <InfoItem label="Facility" value={pregnancy.facility_name} />

              <InfoItem
                label="Birth Plan"
                value={woman.birth_plan ? "Accomplished" : "Not recorded"}
              />

              <InfoItem label="Pregnancy Status" value={pregnancy.status} />

              <InfoItem
                label="Pregnancy Outcome"
                value={woman.pregnancy_outcome?.pregnancy_outcome}
              />

              <InfoItem
                label="Date of Delivery"
                value={formatDate(woman.pregnancy_outcome?.date_of_delivery)}
              />

              <InfoItem
                label="Place of Delivery"
                value={woman.pregnancy_outcome?.place_of_delivery}
              />

              <InfoItem
                label="Birth Status"
                value={woman.pregnancy_outcome?.birth_status}
              />

              <InfoItem
                label="Attended By"
                value={woman.pregnancy_outcome?.attended_by}
              />
            </div>
          </div>

          {/* MONITORING AND FOLLOW-UP */}
          {woman.monitoring_eligible !== false && (
            <div>
              <div className="mb-3 flex items-center gap-2">
                <AlertCircle size={18} className="text-orange-600" />
                <h4 className="font-semibold text-gray-800">
                  Monitoring & Follow-up
                </h4>
              </div>

              <div className="grid gap-4 rounded-lg border border-orange-200 bg-orange-50/50 p-4 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem
                  label="Recorded Pregnancy Status"
                  value={
                    woman.monitoring?.pregnancy_status ||
                    pregnancy.status ||
                    "Not recorded"
                  }
                />
                <InfoItem
                  label="Next Home Visit"
                  value={formatDate(woman.monitoring?.next_home_visit_date)}
                />
                <InfoItem
                  label="Urgent / High Referrals"
                  value={woman.monitoring?.urgent_open_referrals ?? 0}
                />
                <InfoItem
                  label="ANC This Month"
                  value={
                    monthlyAnc.length > 0
                      ? `${monthlyAnc.length} recorded`
                      : "No ANC recorded this month"
                  }
                />
                <InfoItem
                  label="Home Visits This Month"
                  value={`${monthlyHomeVisits.length} recorded`}
                />
                <InfoItem
                  label="Monitoring Flags"
                  value={
                    woman.monitoring?.flags?.length
                      ? woman.monitoring.flags.join("; ")
                      : "No follow-up flags from available records"
                  }
                />
              </div>
              <p className="mt-2 text-xs text-gray-500">
                These indicators are generated from recorded pregnancy status,
                ANC visits, home-visit dates, and referral urgency/status. “No
                ANC recorded” means no visit was found in this reporting month;
                it does not by itself confirm a missed scheduled appointment.
              </p>
            </div>
          )}
          {woman.monitoring_eligible === false && (
            <p className="text-sm text-gray-500">
              Historical record: excluded from current monitoring alerts.
            </p>
          )}
          {/* LOCATION */}

          <div>
            <div className="mb-3 flex items-center gap-2">
              <MapPin size={18} className="text-red-500" />

              <h4 className="font-semibold text-gray-800">
                Household / Location
              </h4>
            </div>

            <div className="grid gap-4 rounded-lg border border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <InfoItem label="Household Code" value={woman.household_code} />

              <InfoItem label="Household Head" value={woman.household_head} />

              <InfoItem label="Purok / Sitio" value={woman.local_area_name} />

              <InfoItem label="Barangay" value={woman.barangay_name} />
            </div>
          </div>

          {/* ANC VISITS */}

          <div>
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Stethoscope size={18} className="text-blue-600" />

                <h4 className="font-semibold text-gray-800">
                  ANC Visits This Month
                </h4>
              </div>

              <span className="text-xs text-gray-500">
                Total ANC records: {totalAnc}
              </span>
            </div>

            {monthlyAnc.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-sm text-gray-500">
                No ANC visit recorded for this month.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Visit
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Date
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Trimester
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        GA
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        BP
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Pulse
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Temperature
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Assessment
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-200">
                    {monthlyAnc.map((visit) => (
                      <tr key={visit.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-semibold text-blue-600">
                          #{visit.visit_number}
                        </td>

                        <td className="px-4 py-3">
                          {formatDate(visit.visit_date)}
                        </td>

                        <td className="px-4 py-3">
                          {getTrimester(visit.gestational_age_weeks)}
                        </td>

                        <td className="px-4 py-3">
                          {visit.gestational_age_weeks
                            ? `${visit.gestational_age_weeks} weeks`
                            : "-"}
                        </td>

                        <td className="px-4 py-3">
                          {visit.systolic_bp || visit.diastolic_bp
                            ? `${visit.systolic_bp || "-"}/${
                                visit.diastolic_bp || "-"
                              }`
                            : "-"}
                        </td>

                        <td className="px-4 py-3">{visit.pulse_rate || "-"}</td>

                        <td className="px-4 py-3">
                          {visit.temperature || "-"}
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {visit.overall_assessment ||
                            visit.concerns ||
                            visit.other_problems ||
                            "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* HOME VISITS */}

          <div>
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Home size={18} className="text-green-600" />

                <h4 className="font-semibold text-gray-800">
                  Home Visits This Month
                </h4>
              </div>

              <span className="text-xs text-gray-500">
                Total home visits: {totalHomeVisits}
              </span>
            </div>

            {monthlyHomeVisits.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-sm text-gray-500">
                No home visit recorded for this month.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Visit
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Date
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Trimester
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Findings
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Danger Signs
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Action Taken
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Next Visit
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-200">
                    {monthlyHomeVisits.map((visit) => (
                      <tr key={visit.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-semibold text-green-600">
                          #{visit.visit_number}
                        </td>

                        <td className="px-4 py-3">
                          {formatDate(visit.visit_date)}
                        </td>

                        <td className="px-4 py-3">{visit.trimester || "-"}</td>

                        <td className="max-w-xs px-4 py-3">
                          {visit.findings || "-"}
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {visit.danger_signs || "-"}
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {visit.action_taken || "-"}
                        </td>

                        <td className="px-4 py-3">
                          {formatDate(visit.next_visit_date)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* REFERRALS */}

          <div>
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle size={18} className="text-orange-600" />

                <h4 className="font-semibold text-gray-800">
                  Pregnancy Referrals This Month
                </h4>
              </div>

              <span className="text-xs text-gray-500">
                Total referrals: {totalReferrals}
              </span>
            </div>

            {monthlyReferrals.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-sm text-gray-500">
                No pregnancy referral recorded for this month.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Referral Date
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Referred To
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Reason
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Urgency
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Status
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Notes
                      </th>

                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                        Midwife Notes
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-200">
                    {monthlyReferrals.map((referral) => (
                      <tr key={referral.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3">
                          {formatDate(referral.referral_date)}
                        </td>

                        <td className="px-4 py-3">
                          {referral.referred_to || "-"}
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {referral.reason || "-"}
                        </td>

                        <td className="px-4 py-3">
                          <Badge
                            className={
                              referral.urgency?.toLowerCase() === "urgent" ||
                              referral.urgency?.toLowerCase() === "high"
                                ? "bg-red-50 text-red-700"
                                : "bg-yellow-50 text-yellow-700"
                            }
                          >
                            {referral.urgency || "-"}
                          </Badge>
                        </td>

                        <td className="px-4 py-3">
                          <Badge className="bg-blue-50 text-blue-700">
                            {referral.status || "-"}
                          </Badge>
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {referral.notes || "-"}
                        </td>

                        <td className="max-w-xs px-4 py-3">
                          {referral.midwife_notes || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

function PostpartumSummary({ data }) {
  if (!data)
    return (
      <p className="text-sm text-gray-500">
        Postpartum statistics were not included in this report.
      </p>
    );
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        Visits recorded by this BHW in currently assigned areas. Review status
        at generation; follow-up cutoff: {data.cutoff}.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ["mothers_monitored", "Mothers monitored"],
          ["total_visits", "Total postpartum visits"],
          ["reviewed_visits", "Reviewed visits"],
          ["pending_visits", "Pending review"],
          ["returned_visits", "Returned visits"],
          ["scheduled_followups", "Mothers with scheduled follow-ups"],
          ["overdue_followups", "Mothers with overdue follow-ups"],
        ].map(([key, label]) => (
          <div key={key} className="rounded-lg border border-gray-200 p-3">
            <p className="text-sm text-gray-500">{label}</p>
            <p className="text-xl font-bold text-gray-900">
              {data[key] ?? "—"}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function NewbornTrackingSummary({ data }) {
  const summary = data?.summary || EMPTY_REPORT.newborn_tracking.summary;
  const records = data?.records || [];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Newborns with monthly activity", summary.newborns_with_activity],
          ["Newborn screening recorded", summary.newborn_screening_done],
          ["Exclusive breastfeeding", summary.exclusive_breastfeeding],
          ["Home visits recorded", summary.home_visits_recorded],
          ["Immunization records", summary.immunization_records],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-lg border border-gray-200 bg-gray-50 p-3"
          >
            <p className="text-xs text-gray-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {value ?? 0}
            </p>
          </div>
        ))}
      </div>

      {records.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-5 text-center text-sm text-gray-500">
          No newborn tracking or child immunization activity was recorded in the
          selected month for the BHW's assigned areas.
        </p>
      ) : (
        <div className="space-y-4">
          {records.map((record) => (
            <div
              key={record.child_health_record_id}
              className="overflow-hidden rounded-lg border border-gray-200"
            >
              <div className="grid gap-3 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <InfoItem label="Child" value={record.child_name} />
                <InfoItem label="Mother" value={record.mother_name} />
                <InfoItem
                  label="Birth Date / Sex"
                  value={`${formatDate(record.child_birth_date)} / ${record.child_sex || "-"}`}
                />
                <InfoItem
                  label="Household / Area"
                  value={[
                    record.household_code,
                    record.local_area_name,
                    record.barangay_name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem
                  label="Place of Delivery"
                  value={record.place_of_delivery}
                />
                <InfoItem
                  label="Delivery Date"
                  value={formatDate(record.delivery_date)}
                />
                <InfoItem
                  label="Birth Weight (kg)"
                  value={record.birth_weight_kg ?? "-"}
                />
                <InfoItem
                  label="Home Visit — 24 Hours"
                  value={formatDate(record.home_visit_24hrs_date)}
                />
                <InfoItem
                  label="Home Visit — 1 Week"
                  value={formatDate(record.home_visit_1week_date)}
                />
                <InfoItem
                  label="Home Visit — 2–3 Weeks"
                  value={formatDate(record.home_visit_2_3weeks_date)}
                />
                <InfoItem
                  label="Home Visit — 4–6 Weeks"
                  value={formatDate(record.home_visit_4_6weeks_date)}
                />
                <InfoItem
                  label="Newborn Screening"
                  value={
                    record.newborn_screening_done
                      ? `Done${record.newborn_screening_result ? ` — ${record.newborn_screening_result}` : ""}`
                      : "Not recorded"
                  }
                />
                <InfoItem
                  label="Screening Date"
                  value={formatDate(record.newborn_screening_date)}
                />
                <InfoItem
                  label="Exclusive Breastfeeding"
                  value={
                    record.exclusive_breastfeeding ? "Yes" : "Not recorded / No"
                  }
                />
                <InfoItem
                  label="Family Planning Method"
                  value={record.family_planning_method}
                />
                <InfoItem label="Remarks" value={record.remarks} />
              </div>
              <div className="border-t border-gray-200 p-4">
                <h4 className="mb-2 text-sm font-semibold text-gray-800">
                  Immunization This Month
                </h4>
                {(record.monthly_immunizations || []).length === 0 ? (
                  <p className="text-sm text-gray-500">
                    No immunization recorded this month.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-3 py-2 text-left">Date</th>
                          <th className="px-3 py-2 text-left">Vaccine</th>
                          <th className="px-3 py-2 text-left">Dose</th>
                          <th className="px-3 py-2 text-left">Facility</th>
                          <th className="px-3 py-2 text-left">Next Visit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {record.monthly_immunizations.map((vaccine) => (
                          <tr key={vaccine.id}>
                            <td className="px-3 py-2">
                              {formatDate(vaccine.vaccination_date)}
                            </td>
                            <td className="px-3 py-2">
                              {vaccine.vaccine_name || "-"}
                            </td>
                            <td className="px-3 py-2">{vaccine.dose || "-"}</td>
                            <td className="px-3 py-2">
                              {vaccine.facility || "-"}
                            </td>
                            <td className="px-3 py-2">
                              {formatDate(vaccine.next_visit_date)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-gray-500">
        Counts are generated from saved child_newborn_tracking and
        child_immunization records linked to residents in the BHW's active
        assigned areas. Only records with activity during the selected month are
        listed.
      </p>
    </div>
  );
}

export default function BhwMonthlyReport() {
  const storedUser = localStorage.getItem("user");

  const user = useMemo(() => {
    try {
      return storedUser ? JSON.parse(storedUser) : null;
    } catch {
      return null;
    }
  }, [storedUser]);

  const currentDate = new Date();

  const [month, setMonth] = useState(currentDate.getMonth() + 1);

  const [year, setYear] = useState(currentDate.getFullYear());

  const [report, setReport] = useState(clone(EMPTY_REPORT));

  const [assignedAreas, setAssignedAreas] = useState([]);

  const [reportId, setReportId] = useState(null);

  const [status, setStatus] = useState("draft");

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);

  const [saving, setSaving] = useState(false);

  const [message, setMessage] = useState("");

  const [error, setError] = useState("");

  const [expandedWomen, setExpandedWomen] = useState({});

  /* =======================================================
     AUDIT LOGGING
  ======================================================= */

  async function writeAuditLog(action, options = {}) {
    if (!user?.id) return false;

    const {
      id = reportId,
      auditStatus = "success",
      previousStatus = status,
      nextStatus = status,
      errorCode = null,
    } = options;

    const { error: auditError } = await supabase.from("it_audit_logs").insert({
      actor_id: Number(user.id),
      action,
      entity_type: "bhw_monthly_reports",
      entity_id: id == null ? null : String(id),
      status: auditStatus,
      details: {
        module: "BHW Monthly Pregnancy Tracking Report",
        actor_role: "bhw",
        bhw_id: user.id,
        report_month: month,
        report_year: year,
        previous_status: previousStatus,
        new_status: nextStatus,
        ...(errorCode ? { error_code: String(errorCode) } : {}),
      },
    });

    if (auditError) {
      console.error("Audit logging failed:", auditError);
      return false;
    }
    return true;
  }

  /* =======================================================
     LOAD REPORT
  ======================================================= */

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      setError("BHW user session was not found.");
      return;
    }

    setExpandedWomen({});
    loadReport();
  }, [user?.id, month, year]);

  /* =======================================================
     LOAD REPORT
  ======================================================= */

  async function loadReport() {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const { data: savedReport, error: savedReportError } = await supabase
        .from("bhw_monthly_reports")
        .select("*")
        .eq("bhw_id", user.id)
        .eq("month", month)
        .eq("year", year)
        .maybeSingle();

      if (savedReportError) {
        throw savedReportError;
      }

      if (savedReport && isReportLocked(savedReport.status)) {
        setReportId(savedReport.id);
        setStatus(savedReport.status);
        setReport({ ...clone(EMPTY_REPORT), ...savedReport.report_data });
        setAssignedAreas([]);
        return;
      }
      const generatedReport = await generateWithPostpartum();

      console.groupCollapsed(
        `[BHW Monthly Report][LOAD] ${year}-${String(month).padStart(2, "0")}`,
      );
      console.log("BHW user:", { id: user?.id, role: user?.role });
      console.log(
        "Saved report:",
        savedReport
          ? {
              id: savedReport.id,
              status: savedReport.status,
              locked: isReportLocked(savedReport.status),
            }
          : null,
      );
      console.log(
        "Generated mortality rows:",
        generatedReport?.deaths?.length ?? 0,
      );
      console.table(generatedReport?.deaths || []);
      console.groupEnd();

      if (savedReport) {
        setReportId(savedReport.id);

        setStatus(savedReport.status || "draft");

        setReport(mergeReport(savedReport.report_data || {}, generatedReport));
      } else {
        setReportId(null);
        setStatus("draft");

        setReport(mergeReport({}, generatedReport));
      }
    } catch (err) {
      console.error("Error loading monthly report:", err);

      setError(err.message || "Unable to load the monthly pregnancy report.");
    } finally {
      setLoading(false);
    }
  }

  /* =======================================================
     AUTOMATICALLY GENERATE PREGNANCY DATA
     
     NO CHILD TABLES ARE QUERIED.
  ======================================================= */

  async function generateWithPostpartum() {
    const token = sessionStorage.getItem("mchms_session_token");
    if (!token) throw new Error("Please sign in again.");
    const { data, error } = await supabase.rpc(
      "mchms_postpartum_monthly_summary",
      { p_token: token, p_month: month, p_year: year },
    );
    if (error) throw error;
    if (!data || data.month !== month || data.year !== year)
      throw new Error("Postpartum summary unavailable.");
    const automaticReport = await generateAutomaticReport();
    const newbornTracking = await generateNewbornTracking();
    const supplementary = await generateSupplementaryIndicators();

    return {
      ...automaticReport,
      ...supplementary,
      maternal_postpartum_indicators: data,
      newborn_tracking: newbornTracking,
    };
  }

  /*
   * Generate report indicators from the existing clinical and service tables.
   * Values are read-only summaries; the report never creates source records.
   */
  async function generateSupplementaryIndicators() {
    const { start, end } = getMonthRange(month, year);
    const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const endDate = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;

    const { data: assignments, error: assignmentError } = await supabase
      .from("worker_area_assignments")
      .select("local_area_id")
      .eq("worker_id", user.id)
      .eq("is_active", true);
    if (assignmentError) throw assignmentError;

    const areaIds = [
      ...new Set(
        (assignments || []).map((x) => x.local_area_id).filter(Boolean),
      ),
    ];
    console.groupCollapsed("[BHW Mortality Debug] Assigned-area resolution");
    console.log("BHW user id:", user?.id);
    console.log("Active assignment rows:", assignments || []);
    console.log("Resolved local_area_id values:", areaIds);
    console.log("Selected reporting period:", {
      month,
      year,
      startDate,
      endDate,
    });
    console.groupEnd();

    if (!areaIds.length) {
      console.error(
        "[BHW Mortality Debug] No active local_area_id assignments; mortality RPC will not run.",
      );
      return {
        pregnant_deworming: 0,
        postpartum_vitamin_a: 0,
        deliveries: { with_pnv4: 0 },
        women_deworming: null,
        family_planning: clone(EMPTY_REPORT.family_planning),
        fp_completed_home_visit: 0,
        pregnant_to_track_next_month: 0,
        consultation_referrals: 0,
        tb_dots_referrals: null,
        iec: null,
        agencies_coordinated: null,
        deaths: [],
      };
    }

    const { data: households, error: householdError } = await supabase
      .from("households")
      .select("id")
      .in("local_area_id", areaIds);
    if (householdError) throw householdError;

    const householdIds = (households || []).map((x) => x.id).filter(Boolean);
    console.log("[BHW Mortality Debug] Households found:", {
      count: householdIds.length,
      sampleIds: householdIds.slice(0, 20),
    });
    if (!householdIds.length) {
      console.error(
        "[BHW Mortality Debug] No households found for the BHW's assigned areas.",
      );
      return {
        pregnant_deworming: 0,
        postpartum_vitamin_a: 0,
        deliveries: { with_pnv4: 0 },
        women_deworming: null,
        family_planning: clone(EMPTY_REPORT.family_planning),
        fp_completed_home_visit: 0,
        pregnant_to_track_next_month: 0,
        consultation_referrals: 0,
        tb_dots_referrals: null,
        iec: null,
        agencies_coordinated: null,
        deaths: [],
      };
    }

    // Read every resident in the assigned households. Supabase's default
    // response limit can otherwise omit residents after the first page,
    // which in turn hides linked child mortality records.
    const residentRows = await fetchAllSupabaseRows(() =>
      supabase
        .from("residents")
        .select("id,birth_date,sex")
        .in("household_id", householdIds)
        .order("id", { ascending: true }),
    );
    const residentIds = residentRows.map((x) => x.id).filter(Boolean);
    console.log("[BHW Mortality Debug] Residents loaded:", {
      count: residentIds.length,
      sample: residentRows.slice(0, 10),
    });
    if (!residentIds.length) {
      console.error(
        "[BHW Mortality Debug] No residents found in the assigned households.",
      );
      return {
        pregnant_deworming: 0,
        postpartum_vitamin_a: 0,
        deliveries: { with_pnv4: 0 },
        women_deworming: null,
        family_planning: clone(EMPTY_REPORT.family_planning),
        fp_completed_home_visit: 0,
        pregnant_to_track_next_month: 0,
        consultation_referrals: 0,
        tb_dots_referrals: null,
        iec: null,
        agencies_coordinated: null,
        deaths: [],
      };
    }

    const [
      { data: pregnancies, error: pregnancyError },
      { data: fpClients, error: fpError },
    ] = await Promise.all([
      supabase
        .from("pregnant_women")
        .select("id,resident_id,status,edc,date_of_delivery,is_archived")
        .in("resident_id", residentIds),
      supabase
        .from("family_planning_clients")
        .select("id,resident_id,client_status")
        .in("resident_id", residentIds),
    ]);
    if (pregnancyError) throw pregnancyError;
    if (fpError) throw fpError;

    // Fetch all child health records for assigned residents, not just the
    // first Supabase page. Mortality records may point to these IDs while
    // resident_id on mortality_records itself is NULL.
    const childRecords = await fetchAllSupabaseRows(() =>
      supabase
        .from("child_health_records")
        .select("id,resident_id")
        .in("resident_id", residentIds)
        .order("id", { ascending: true }),
    );

    const pregnancyIds = (pregnancies || []).map((x) => x.id).filter(Boolean);
    const fpClientIds = (fpClients || []).map((x) => x.id).filter(Boolean);
    const childIds = childRecords.map((x) => x.id).filter(Boolean);

    console.groupCollapsed("[BHW Mortality Debug] Linked clinical record IDs");
    console.log("Pregnancy rows:", pregnancies || []);
    console.log("Pregnancy IDs:", pregnancyIds);
    console.log("Child health record count:", childIds.length);
    console.log("Child health record sample:", childRecords.slice(0, 30));
    console.groupEnd();

    // Mortality is recorded and verified by the Midwife. The BHW report
    // reads the shared verified records through a token-validated RPC because
    // direct BHW SELECT access to mortality_records is intentionally restricted.
    const mortalityToken = sessionStorage.getItem("mchms_session_token");
    if (!mortalityToken) throw new Error("Please sign in again.");
    const mortalityArgs = {
      p_token: mortalityToken,
      p_month: Number(month),
      p_year: Number(year),
    };
    console.groupCollapsed("[BHW Mortality Debug] Calling mortality RPC");
    console.log("RPC name:", "mchms_bhw_monthly_mortality");
    console.log("RPC arguments (token hidden):", {
      p_month: mortalityArgs.p_month,
      p_year: mortalityArgs.p_year,
      tokenPresent: Boolean(mortalityToken),
      tokenLength: mortalityToken?.length || 0,
    });
    console.log("Expected assigned-area scope:", {
      areaCount: areaIds.length,
      householdCount: householdIds.length,
      residentCount: residentIds.length,
      childHealthRecordCount: childIds.length,
      pregnancyCount: pregnancyIds.length,
    });
    console.groupEnd();

    const { data: mortalityData, error: mortalityError } = await supabase.rpc(
      "mchms_bhw_monthly_mortality",
      mortalityArgs,
    );
    if (mortalityError) {
      console.error(
        "[BHW Mortality Debug] RPC returned an error:",
        mortalityError,
      );
      throw mortalityError;
    }

    // Accept both the original JSON array and an object envelope, so a
    // diagnostic/compatibility response cannot silently become an empty list.
    const mortalityRows = Array.isArray(mortalityData)
      ? mortalityData
      : Array.isArray(mortalityData?.records)
        ? mortalityData.records
        : Array.isArray(mortalityData?.data)
          ? mortalityData.data
          : [];

    const mortalityCategorySummary = (mortalityRows || []).reduce(
      (acc, row) => {
        const raw = row?.death_category ?? "(null)";
        const key = String(raw).trim().toLowerCase() || "(blank)";
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      },
      {},
    );
    console.groupCollapsed("[BHW Mortality Debug] RPC response");
    console.log(
      "Raw response type:",
      Array.isArray(mortalityData) ? "array" : typeof mortalityData,
    );
    console.log(
      "Raw response keys:",
      mortalityData &&
        !Array.isArray(mortalityData) &&
        typeof mortalityData === "object"
        ? Object.keys(mortalityData)
        : [],
    );
    console.log("Raw RPC response:", mortalityData);
    console.log("Normalized mortality row count:", mortalityRows.length);
    console.log(
      "Rows grouped by exact death_category:",
      mortalityCategorySummary,
    );
    console.table(mortalityRows);
    console.groupEnd();

    if (!Array.isArray(mortalityData) && mortalityRows.length === 0) {
      console.warn(
        "[BHW Mortality Debug] RPC response was not an array or recognized records/data envelope. Check the SQL function return shape.",
        mortalityData,
      );
    }

    const { data: fpHomeVisitRows, error: fpHomeVisitError } =
      fpClientIds.length
        ? await supabase
            .from("family_planning_visits")
            .select("id,family_planning_client_id,visit_date,visit_location")
            .in("family_planning_client_id", fpClientIds)
            .eq("visit_location", "home")
            .gte("visit_date", startDate)
            .lte("visit_date", endDate)
        : { data: [], error: null };
    if (fpHomeVisitError) throw fpHomeVisitError;

    const fpCompletedHomeVisit = new Set(
      (fpHomeVisitRows || [])
        .map((row) => Number(row.family_planning_client_id))
        .filter(Number.isFinite),
    ).size;

    const nextMonthStart = new Date(Number(year), Number(month), 1);
    nextMonthStart.setHours(0, 0, 0, 0);
    const nextMonthStartISO = `${nextMonthStart.getFullYear()}-${String(nextMonthStart.getMonth() + 1).padStart(2, "0")}-01`;
    const excludedPregnancyStatuses = [
      "delivered",
      "completed",
      "closed",
      "inactive",
      "miscarriage",
      "aborted",
      "transferred",
      "deceased",
    ];
    const pregnantToTrackNextMonth = new Set(
      (pregnancies || [])
        .filter((pregnancy) => {
          const status = String(pregnancy.status || "active")
            .toLowerCase()
            .replaceAll(" ", "_");
          const edc = pregnancy.edc;
          const deliveryDate = pregnancy.date_of_delivery;
          return (
            !pregnancy.is_archived &&
            !excludedPregnancyStatuses.includes(status) &&
            Boolean(edc) &&
            edc >= nextMonthStartISO &&
            (!deliveryDate || deliveryDate >= nextMonthStartISO)
          );
        })
        .map((pregnancy) => Number(pregnancy.id))
        .filter(Number.isFinite),
    ).size;

    const [
      maternalResult,
      postpartumResult,
      methodResult,
      sickResult,
      wraDewormingResult,
      iecActivityResult,
      agencyCoordinationResult,
      tbDotsResult,
    ] = await Promise.all([
      pregnancyIds.length
        ? supabase
            .from("maternal_assessments")
            .select("pregnant_woman_id,deworming_given,deworming_date")
            .in("pregnant_woman_id", pregnancyIds)
            .gte("deworming_date", startDate)
            .lte("deworming_date", endDate)
        : Promise.resolve({ data: [], error: null }),
      pregnancyIds.length
        ? supabase
            .from("postpartum_supplementations")
            .select(
              "pregnant_woman_id,vitamin_a_given,vitamin_a_date,pnv4_given,pnv4_date",
            )
            .in("pregnant_woman_id", pregnancyIds)
            .or(
              `and(vitamin_a_date.gte.${startDate},vitamin_a_date.lte.${endDate}),and(pnv4_given.eq.true,pnv4_date.gte.${startDate},pnv4_date.lte.${endDate})`,
            )
        : Promise.resolve({ data: [], error: null }),
      fpClientIds.length
        ? supabase
            .from("family_planning_method_records")
            .select(
              "family_planning_client_id,method_code,method_name,acceptance_type,method_start_date,method_end_date,method_status,dropout_date",
            )
            .in("family_planning_client_id", fpClientIds)
        : Promise.resolve({ data: [], error: null }),
      childIds.length
        ? supabase
            .from("child_sick_consultations")
            .select(
              "consultation_date,consultation_type,diagnosis,other_diagnosis,referral",
            )
            .in("child_health_record_id", childIds)
            .gte("consultation_date", startDate)
            .lte("consultation_date", endDate)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("wra_deworming_records")
        .select("id,resident_id,local_area_id,date_given")
        .in("local_area_id", areaIds)
        .gte("date_given", startDate)
        .lte("date_given", endDate),
      supabase
        .from("bhw_iec_activities")
        .select(
          "id,activity_type,activity_date,participants_count,local_area_id",
        )
        .eq("bhw_id", user.id)
        .in("local_area_id", areaIds)
        .gte("activity_date", startDate)
        .lte("activity_date", endDate),
      supabase
        .from("bhw_agency_coordination")
        .select("id,agency_name,coordination_date,local_area_id")
        .eq("bhw_id", user.id)
        .in("local_area_id", areaIds)
        .gte("coordination_date", startDate)
        .lte("coordination_date", endDate),
      supabase
        .from("bhw_tb_dots_referrals")
        .select("id,resident_id,referral_date,referral_status,local_area_id")
        .in("local_area_id", areaIds)
        .gte("referral_date", startDate)
        .lte("referral_date", endDate),
    ]);
    for (const result of [
      maternalResult,
      postpartumResult,
      methodResult,
      sickResult,
      wraDewormingResult,
      iecActivityResult,
      agencyCoordinationResult,
      tbDotsResult,
    ]) {
      if (result.error) throw result.error;
    }

    const maternalRows = maternalResult.data || [];
    const postpartumRows = postpartumResult.data || [];
    const methodRows = methodResult.data || [];
    const sickRows = sickResult.data || [];
    const wraDewormingRows = wraDewormingResult.data || [];
    const iecActivityRows = iecActivityResult.data || [];
    const agencyCoordinationRows = agencyCoordinationResult.data || [];
    const tbDotsRows = tbDotsResult.data || [];
    const iecCounts = {
      individual_health_counseling: 0,
      bench_conference: 0,
      household_study_group: 0,
      care_giver_class: 0,
    };
    iecActivityRows.forEach((row) => {
      if (Object.prototype.hasOwnProperty.call(iecCounts, row.activity_type)) {
        iecCounts[row.activity_type] += 1;
      }
    });
    const agencyNames = [
      ...new Set(
        agencyCoordinationRows
          .map((row) => String(row.agency_name || "").trim())
          .filter(Boolean),
      ),
    ];
    const residentsById = new Map(residentRows.map((x) => [Number(x.id), x]));
    const clientsById = new Map(
      (fpClients || []).map((x) => [Number(x.id), x]),
    );
    const familyPlanning = clone(EMPTY_REPORT.family_planning);
    const referenceDate = new Date(year, month, 0);

    const classifyMethod = (row) => {
      const method =
        `${row.method_code || ""} ${row.method_name || ""}`.toLowerCase();
      if (method.includes("btl") || method.includes("tubal")) return "btl";
      if (method.includes("nsv") || method.includes("vasectomy")) return "nsv";
      if (method.includes("coc") || method.includes("combined oral"))
        return "coc";
      if (method.includes("pop") || method.includes("progestin-only pill"))
        return "pop";
      if (method.includes("iud") || method.includes("intrauterine"))
        return "iud";
      if (method.includes("dmpa") || method.includes("inject")) return "dmpa";
      if (method.includes("lam") || method.includes("lactational"))
        return "lam";
      if (method.includes("condom")) return "condom";
      if (method.includes("implant")) return "implant";
      return null;
    };

    const inMonth = (value) => isDateInRange(value, start, end);
    const seen = new Set();
    methodRows.forEach((row) => {
      const client = clientsById.get(Number(row.family_planning_client_id));
      const resident = residentsById.get(Number(client?.resident_id));
      if (!client || !resident) return;
      const age = calculateAge(resident.birth_date, referenceDate);
      const ageKey =
        age >= 15 && age <= 19
          ? "age_15_19"
          : age >= 20 && age <= 49
            ? "age_20_49"
            : null;
      const methodKey = classifyMethod(row);
      const startedThisMonth = inMonth(row.method_start_date);
      const droppedThisMonth =
        inMonth(row.dropout_date) ||
        (String(row.method_status || "")
          .toLowerCase()
          .includes("drop") &&
          inMonth(row.method_end_date));
      const activeAtMonthEnd =
        row.method_start_date &&
        row.method_start_date <= endDate &&
        (!row.method_end_date || row.method_end_date >= endDate) &&
        !["dropout", "dropped", "discontinued", "transferred"].includes(
          String(row.method_status || "").toLowerCase(),
        );
      const acceptor =
        startedThisMonth ||
        (String(row.acceptance_type || "")
          .toLowerCase()
          .includes("new") &&
          startedThisMonth);
      const bucket = droppedThisMonth
        ? "dropouts"
        : acceptor
          ? "new_acceptors"
          : activeAtMonthEnd
            ? "current_users"
            : null;
      if (!bucket) return;
      const uniqueKey = `${bucket}:${row.family_planning_client_id}:${methodKey || "unknown"}`;
      if (seen.has(uniqueKey)) return;
      seen.add(uniqueKey);
      if (ageKey) familyPlanning[bucket][ageKey] += 1;
      if (methodKey) familyPlanning[bucket][methodKey] += 1;
    });

    return {
      // Count unique pregnant women, not assessment rows, to avoid duplicates
      // when a woman has more than one maternal assessment in the month.
      pregnant_deworming: new Set(
        maternalRows
          .filter(
            (row) =>
              row.deworming_given === true &&
              isDateInRange(row.deworming_date, start, end),
          )
          .map((row) => Number(row.pregnant_woman_id))
          .filter(Number.isFinite),
      ).size,
      // Count each postpartum woman once even if multiple supplementation
      // rows exist in the selected reporting period.
      postpartum_vitamin_a: new Set(
        postpartumRows
          .filter(
            (row) =>
              row.vitamin_a_given === true &&
              isDateInRange(row.vitamin_a_date, start, end),
          )
          .map((row) => Number(row.pregnant_woman_id))
          .filter(Number.isFinite),
      ).size,
      deliveries: {
        // Count distinct mothers with PNV4 explicitly recorded during this reporting month.
        with_pnv4: new Set(
          postpartumRows
            .filter(
              (x) =>
                x.pnv4_given === true && isDateInRange(x.pnv4_date, start, end),
            )
            .map((x) => Number(x.pregnant_woman_id))
            .filter(Number.isFinite),
        ).size,
      },
      women_deworming: new Set(
        wraDewormingRows
          .map((row) => Number(row.resident_id))
          .filter(Number.isFinite),
      ).size,
      family_planning: familyPlanning,
      fp_completed_home_visit: fpCompletedHomeVisit,
      pregnant_to_track_next_month: pregnantToTrackNextMonth,
      consultation_referrals: sickRows.filter((x) => x.referral === true)
        .length,
      tb_dots_referrals: tbDotsRows.length,
      iec: iecCounts,
      agencies_coordinated: agencyNames.length ? agencyNames.join(", ") : "0",
      deaths: mortalityRows, // Verified maternal, child, and other resident deaths in the selected month.
    };
  }

  /*
   * Newborn tracking is generated independently of pregnancy registrations.
   * This ensures that child records are still included when there are no
   * pregnant_women rows for the selected month.
   */
  async function generateNewbornTracking() {
    const { start, end } = getMonthRange(month, year);

    const { data: assignments, error: assignmentError } = await supabase
      .from("worker_area_assignments")
      .select("local_area_id")
      .eq("worker_id", user.id)
      .eq("is_active", true);

    if (assignmentError) throw assignmentError;

    const areaIds = [
      ...new Set(
        (assignments || []).map((a) => a.local_area_id).filter(Boolean),
      ),
    ];
    if (!areaIds.length) return clone(EMPTY_REPORT.newborn_tracking);

    const { data: households, error: householdError } = await supabase
      .from("households")
      .select("id, household_code, household_head, local_area_id")
      .in("local_area_id", areaIds);

    if (householdError) throw householdError;

    const householdIds = (households || []).map((h) => h.id).filter(Boolean);
    if (!householdIds.length) return clone(EMPTY_REPORT.newborn_tracking);

    const { data: residents, error: residentError } = await supabase
      .from("residents")
      .select(
        `
        id, household_id, first_name, middle_name, last_name, sex, birth_date,
        households (
          id, household_code, household_head, local_area_id,
          local_areas ( id, name, barangays ( id, name ) )
        )
      `,
      )
      .in("household_id", householdIds);

    if (residentError) throw residentError;

    const residentRows = residents || [];
    const residentIds = residentRows.map((r) => r.id).filter(Boolean);
    if (!residentIds.length) return clone(EMPTY_REPORT.newborn_tracking);

    const { data: childRecords, error: childError } = await supabase
      .from("child_health_records")
      .select("id, resident_id")
      .in("resident_id", residentIds);

    if (childError) throw childError;

    const childRows = childRecords || [];
    const childRecordIds = childRows.map((r) => r.id).filter(Boolean);
    if (!childRecordIds.length) return clone(EMPTY_REPORT.newborn_tracking);

    const [newbornResult, immunizationResult] = await Promise.all([
      supabase
        .from("child_newborn_tracking")
        .select("*")
        .in("child_health_record_id", childRecordIds),
      supabase
        .from("child_immunization")
        .select("*")
        .in("child_health_record_id", childRecordIds),
    ]);

    if (newbornResult.error) throw newbornResult.error;
    if (immunizationResult.error) throw immunizationResult.error;

    const residentMap = new Map(residentRows.map((r) => [Number(r.id), r]));
    const childMap = new Map(childRows.map((r) => [Number(r.id), r]));
    const immunizationsByChild = new Map();

    (immunizationResult.data || []).forEach((vaccine) => {
      const key = Number(vaccine.child_health_record_id);
      if (!immunizationsByChild.has(key)) immunizationsByChild.set(key, []);
      immunizationsByChild.get(key).push(vaccine);
    });

    const records = (newbornResult.data || [])
      .map((tracking) => {
        const childRecord = childMap.get(
          Number(tracking.child_health_record_id),
        );
        const child = residentMap.get(Number(childRecord?.resident_id));
        const mother = residentMap.get(Number(tracking.mother_resident_id));
        const household = child?.households || {};
        const localArea = household.local_areas || {};
        const vaccines = (
          immunizationsByChild.get(Number(tracking.child_health_record_id)) ||
          []
        ).filter((v) => isDateInRange(v.vaccination_date, start, end));

        const monthlyDates = [
          tracking.delivery_date,
          tracking.home_visit_24hrs_date,
          tracking.home_visit_1week_date,
          tracking.home_visit_2_3weeks_date,
          tracking.home_visit_4_6weeks_date,
          tracking.newborn_screening_date,
        ].filter((date) => isDateInRange(date, start, end));

        return {
          ...tracking,
          child_name: getFullName(child),
          child_resident_id: child?.id || null,
          child_sex: child?.sex || "-",
          child_birth_date: child?.birth_date || null,
          mother_name: mother ? getFullName(mother) : "Not linked",
          mother_resident_id: tracking.mother_resident_id || null,
          household_code: household.household_code || "",
          household_head: household.household_head || "",
          local_area_name: localArea.name || "",
          barangay_name: localArea.barangays?.name || "",
          monthly_immunizations: vaccines,
          has_monthly_activity: monthlyDates.length > 0 || vaccines.length > 0,
        };
      })
      .filter((row) => row.has_monthly_activity);

    // Include children with vaccination activity even if a newborn-tracking
    // row has not yet been created.
    const trackedChildIds = new Set(
      records.map((r) => Number(r.child_health_record_id)),
    );
    childRows.forEach((childRecord) => {
      const childId = Number(childRecord.id);
      if (trackedChildIds.has(childId)) return;
      const child = residentMap.get(Number(childRecord.resident_id));
      const household = child?.households || {};
      const localArea = household.local_areas || {};
      const vaccines = (immunizationsByChild.get(childId) || []).filter((v) =>
        isDateInRange(v.vaccination_date, start, end),
      );
      if (!vaccines.length) return;
      records.push({
        child_health_record_id: childId,
        child_name: getFullName(child),
        child_resident_id: child?.id || null,
        child_sex: child?.sex || "-",
        child_birth_date: child?.birth_date || null,
        mother_name: "Not linked",
        mother_resident_id: null,
        household_code: household.household_code || "",
        household_head: household.household_head || "",
        local_area_name: localArea.name || "",
        barangay_name: localArea.barangays?.name || "",
        monthly_immunizations: vaccines,
        has_monthly_activity: true,
      });
    });

    const summary = {
      newborns_with_activity: records.length,
      newborn_screening_done: records.filter(
        (r) =>
          r.newborn_screening_done === true ||
          String(r.newborn_screening_done).toLowerCase() === "true",
      ).length,
      exclusive_breastfeeding: records.filter(
        (r) =>
          r.exclusive_breastfeeding === true ||
          String(r.exclusive_breastfeeding).toLowerCase() === "true",
      ).length,
      home_visits_recorded: records.reduce(
        (sum, r) =>
          sum +
          [
            r.home_visit_24hrs_date,
            r.home_visit_1week_date,
            r.home_visit_2_3weeks_date,
            r.home_visit_4_6weeks_date,
          ].filter((date) => isDateInRange(date, start, end)).length,
        0,
      ),
      immunization_records: records.reduce(
        (sum, r) => sum + (r.monthly_immunizations || []).length,
        0,
      ),
    };

    return { summary, records };
  }

  async function generateAutomaticReport() {
    const { start, end } = getMonthRange(month, year);

    /* -------------------------------------------------------
       1. GET BHW ASSIGNED AREAS
    ------------------------------------------------------- */

    const { data: assignments, error: assignmentError } = await supabase
      .from("worker_area_assignments")
      .select(
        `
        id,
        local_area_id,
        local_areas (
          id,
          name,
          type,
          barangays (
            id,
            name
          )
        )
      `,
      )
      .eq("worker_id", user.id)
      .eq("is_active", true);

    if (assignmentError) {
      throw assignmentError;
    }

    const activeAssignments = assignments || [];

    setAssignedAreas(activeAssignments);

    const areaIds = activeAssignments
      .map((item) => item.local_area_id)
      .filter(Boolean);

    if (areaIds.length === 0) {
      return {
        pregnancy_tracking: {
          last_month: 0,
          new: 0,
          total: 0,
          mc_book: 0,
          birth_plan: 0,
          completed_home_visits: 0,
        },

        pregnant_women: [],

        deliveries: {
          total: 0,
          at_health_facility: 0,
          with_completed_4_hv: 0,
          home_delivery: 0,
        },

        prenatal_checkup: {
          first_trimester: [],
          second_trimester: [],
          third_trimester: [],
        },
      };
    }

    /* -------------------------------------------------------
       2. GET HOUSEHOLDS
    ------------------------------------------------------- */

    const { data: households, error: householdError } = await supabase
      .from("households")
      .select(
        `
        id,
        household_code,
        household_head,
        local_area_id
      `,
      )
      .in("local_area_id", areaIds);

    if (householdError) {
      throw householdError;
    }

    const householdIds = (households || [])
      .map((household) => household.id)
      .filter(Boolean);

    if (householdIds.length === 0) {
      return {
        pregnancy_tracking: {
          last_month: 0,
          new: 0,
          total: 0,
          mc_book: 0,
          birth_plan: 0,
          completed_home_visits: 0,
        },

        pregnant_women: [],

        deliveries: {
          total: 0,
          at_health_facility: 0,
          with_completed_4_hv: 0,
          home_delivery: 0,
        },

        prenatal_checkup: {
          first_trimester: [],
          second_trimester: [],
          third_trimester: [],
        },
      };
    }

    /* -------------------------------------------------------
       3. GET FEMALE RESIDENTS
    ------------------------------------------------------- */

    const { data: residents, error: residentError } = await supabase
      .from("residents")
      .select(
        `
        id,
        household_id,
        first_name,
        middle_name,
        last_name,
        sex,
        birth_date,
        civil_status,
        contact_number,
        households (
          id,
          household_code,
          household_head,
          local_area_id,
          local_areas (
            id,
            name,
            type,
            barangays (
              id,
              name
            )
          )
        )
      `,
      )
      .in("household_id", householdIds)
      .eq("sex", "Female");

    if (residentError) {
      throw residentError;
    }

    const residentIds = (residents || [])
      .map((resident) => resident.id)
      .filter(Boolean);

    if (residentIds.length === 0) {
      return {
        pregnancy_tracking: {
          last_month: 0,
          new: 0,
          total: 0,
          mc_book: 0,
          birth_plan: 0,
          completed_home_visits: 0,
        },

        pregnant_women: [],

        deliveries: {
          total: 0,
          at_health_facility: 0,
          with_completed_4_hv: 0,
          home_delivery: 0,
        },

        prenatal_checkup: {
          first_trimester: [],
          second_trimester: [],
          third_trimester: [],
        },
      };
    }

    /* -------------------------------------------------------
       4. GET PREGNANCY REGISTRATIONS
    ------------------------------------------------------- */

    const { data: registrations, error: registrationError } = await supabase
      .from("pregnant_women")
      .select("*")
      .in("resident_id", residentIds)
      .order("date_of_registration", {
        ascending: true,
      });

    if (registrationError) {
      throw registrationError;
    }

    const registeredByEndOfMonth = (registrations || []).filter(
      (registration) => {
        if (!registration.date_of_registration) {
          return false;
        }

        const registrationDate = new Date(
          `${registration.date_of_registration}T00:00:00`,
        );

        return registrationDate < end;
      },
    );

    if (registeredByEndOfMonth.length === 0) {
      return {
        pregnancy_tracking: {
          last_month: 0,
          new: 0,
          total: 0,
          mc_book: 0,
          birth_plan: 0,
          completed_home_visits: 0,
        },

        pregnant_women: [],

        deliveries: {
          total: 0,
          at_health_facility: 0,
          with_completed_4_hv: 0,
          home_delivery: 0,
        },

        prenatal_checkup: {
          first_trimester: [],
          second_trimester: [],
          third_trimester: [],
        },
      };
    }

    const pregnancyIds = registeredByEndOfMonth
      .map((pregnancy) => pregnancy.id)
      .filter(Boolean);

    /* -------------------------------------------------------
       5. GET ANC VISITS
    ------------------------------------------------------- */

    const { data: allAncVisits, error: ancError } = await supabase
      .from("pregnant_woman_visits")
      .select("*")
      .in("pregnant_woman_id", pregnancyIds)
      .order("visit_date", {
        ascending: true,
      });

    if (ancError) {
      throw ancError;
    }

    /* -------------------------------------------------------
       6. GET HOME VISITS
    ------------------------------------------------------- */

    const { data: allHomeVisits, error: homeVisitError } = await supabase
      .from("pregnant_woman_home_visits")
      .select("*")
      .in("pregnant_woman_id", pregnancyIds)
      .order("visit_date", {
        ascending: true,
      });

    if (homeVisitError) {
      throw homeVisitError;
    }

    /* -------------------------------------------------------
       7. GET PREGNANCY REFERRALS
    ------------------------------------------------------- */

    const { data: allReferrals, error: referralError } = await supabase
      .from("pregnancy_referrals")
      .select("*")
      .in("pregnant_woman_id", pregnancyIds)
      .order("referral_date", {
        ascending: true,
      });

    if (referralError) {
      throw referralError;
    }

    const { data: allDeliveries, error: deliveryError } = await supabase
      .from("maternal_deliveries")
      .select("*")
      .in("pregnant_woman_id", pregnancyIds)
      .order("delivery_date", { ascending: true });

    if (deliveryError) {
      throw deliveryError;
    }

    /* -------------------------------------------------------
       8. LOOKUP MAPS
    ------------------------------------------------------- */

    const residentMap = new Map();

    (residents || []).forEach((resident) => {
      residentMap.set(Number(resident.id), resident);
    });

    const ancByPregnancy = new Map();

    (allAncVisits || []).forEach((visit) => {
      const pregnancyId = Number(visit.pregnant_woman_id);

      if (!ancByPregnancy.has(pregnancyId)) {
        ancByPregnancy.set(pregnancyId, []);
      }

      ancByPregnancy.get(pregnancyId).push(visit);
    });

    const homeVisitsByPregnancy = new Map();

    (allHomeVisits || []).forEach((visit) => {
      const pregnancyId = Number(visit.pregnant_woman_id);

      if (!homeVisitsByPregnancy.has(pregnancyId)) {
        homeVisitsByPregnancy.set(pregnancyId, []);
      }

      homeVisitsByPregnancy.get(pregnancyId).push(visit);
    });

    const referralsByPregnancy = new Map();

    (allReferrals || []).forEach((referral) => {
      const pregnancyId = Number(referral.pregnant_woman_id);

      if (!referralsByPregnancy.has(pregnancyId)) {
        referralsByPregnancy.set(pregnancyId, []);
      }

      referralsByPregnancy.get(pregnancyId).push(referral);
    });

    const deliveryByPregnancy = new Map();
    (allDeliveries || []).forEach((delivery) => {
      deliveryByPregnancy.set(Number(delivery.pregnant_woman_id), delivery);
    });

    /* -------------------------------------------------------
       9. BUILD PREGNANT WOMEN
    ------------------------------------------------------- */

    // Historical activity and current monitoring are separate populations.
    const ongoingStatuses = new Set([
      "active",
      "for_review",
      "high_risk",
      "referred",
    ]);
    const isCurrentlyOngoing = (p) =>
      !p.is_archived && ongoingStatuses.has(p.status);
    const overlapsMonth = (p) => {
      const outcomeDate =
        deliveryByPregnancy.get(Number(p.id))?.delivery_date ||
        p.date_of_delivery;
      if (outcomeDate) return new Date(`${outcomeDate}T00:00:00`) >= start;
      // Without a dated outcome, do not infer historical carryover for closed cases.
      return isCurrentlyOngoing(p);
    };
    const pregnantWomen = registeredByEndOfMonth
      .map((pregnancy) => {
        const resident = residentMap.get(Number(pregnancy.resident_id));

        if (!resident) {
          return null;
        }

        const household = resident.households || {};

        const localArea = household.local_areas || {};

        const ancVisits = (
          ancByPregnancy.get(Number(pregnancy.id)) || []
        ).filter(
          (v) => v.visit_date && new Date(`${v.visit_date}T00:00:00`) < end,
        );

        const homeVisits =
          homeVisitsByPregnancy.get(Number(pregnancy.id)) || [];

        const referrals = referralsByPregnancy.get(Number(pregnancy.id)) || [];
        const deliveryRecord =
          deliveryByPregnancy.get(Number(pregnancy.id)) || null;
        const recordedDeliveryDate =
          deliveryRecord?.delivery_date || pregnancy.date_of_delivery || null;

        const monthlyAnc = ancVisits.filter((visit) =>
          isDateInRange(visit.visit_date, start, end),
        );

        const monthlyHomeVisits = homeVisits.filter((visit) =>
          isDateInRange(visit.visit_date, start, end),
        );

        const monthlyReferrals = referrals.filter((referral) =>
          isDateInRange(referral.referral_date, start, end),
        );

        const monitoringEligible = isCurrentlyOngoing(pregnancy);
        const relevant =
          overlapsMonth(pregnancy) ||
          isDateInRange(pregnancy.date_of_registration, start, end) ||
          monthlyAnc.length > 0 ||
          monthlyHomeVisits.length > 0 ||
          monthlyReferrals.length > 0 ||
          isDateInRange(recordedDeliveryDate, start, end);
        if (!relevant) return null;

        // Monitoring indicators use records already stored in Supabase.
        // They are follow-up prompts, not a clinical diagnosis.
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const nextHomeVisitDates = homeVisits
          .map((visit) => visit.next_visit_date)
          .filter(Boolean)
          .sort(
            (a, b) => new Date(`${a}T00:00:00`) - new Date(`${b}T00:00:00`),
          );

        const upcomingHomeVisitDate =
          nextHomeVisitDates.find(
            (date) => new Date(`${date}T00:00:00`) >= today,
          ) || null;

        const pastDueHomeVisitDates = nextHomeVisitDates.filter(
          (date) => new Date(`${date}T00:00:00`) < today,
        );

        const latestPastDueHomeVisitDate =
          pastDueHomeVisitDates[pastDueHomeVisitDates.length - 1] || null;

        const hasVisitAfterLatestDueDate =
          latestPastDueHomeVisitDate &&
          homeVisits.some(
            (visit) =>
              visit.visit_date &&
              new Date(`${visit.visit_date}T00:00:00`) >=
                new Date(`${latestPastDueHomeVisitDate}T00:00:00`),
          );

        const overdueHomeFollowup =
          !upcomingHomeVisitDate &&
          Boolean(latestPastDueHomeVisitDate) &&
          !hasVisitAfterLatestDueDate;

        const pregnancyStatus = String(pregnancy.status || "").toLowerCase();
        const flaggedHighRisk =
          pregnancyStatus.includes("high_risk") ||
          pregnancyStatus.includes("high risk");
        const flaggedForReview =
          pregnancyStatus.includes("for_review") ||
          pregnancyStatus.includes("for review");

        const urgentOpenReferrals = referrals.filter((referral) => {
          const urgency = String(referral.urgency || "").toLowerCase();
          const referralStatus = String(referral.status || "").toLowerCase();
          const urgent = urgency === "urgent" || urgency === "high";
          const resolved = ["resolved", "closed", "completed", "done"].includes(
            referralStatus,
          );
          return urgent && !resolved;
        });

        const monitoringFlags = [];
        if (flaggedHighRisk)
          monitoringFlags.push("Marked high risk in pregnancy record");
        if (flaggedForReview)
          monitoringFlags.push("Marked for review in pregnancy record");
        if (overdueHomeFollowup)
          monitoringFlags.push("Home-visit follow-up date may be overdue");
        if (monthlyAnc.length === 0)
          monitoringFlags.push("No ANC visit recorded this month");
        if (urgentOpenReferrals.length > 0)
          monitoringFlags.push("Urgent/high referral needs status review");
        if (!upcomingHomeVisitDate)
          monitoringFlags.push("No upcoming home-visit date recorded");

        const referenceDate = new Date(year, month, 0);

        return {
          pregnant_woman_id: pregnancy.id,

          resident_id: resident.id,

          name: getFullName(resident),

          age: calculateAge(resident.birth_date, referenceDate),

          address:
            [localArea.name, localArea.barangays?.name]
              .filter(Boolean)
              .join(", ") ||
            household.household_head ||
            "",

          household_code: household.household_code || "",

          household_head: household.household_head || "",

          local_area_name: localArea.name || "",

          barangay_name: localArea.barangays?.name || "",

          pregnancy,

          pregnancy_outcome: {
            place_of_delivery:
              deliveryRecord?.place_of_delivery ||
              pregnancy.place_of_delivery ||
              null,
            date_of_delivery: recordedDeliveryDate,
            pregnancy_outcome:
              deliveryRecord?.pregnancy_outcome ||
              pregnancy.pregnancy_outcome ||
              null,
            birth_status: pregnancy.birth_status || null,
            attended_by:
              deliveryRecord?.delivery_attendant ||
              pregnancy.attended_by ||
              null,
          },
          delivery_record: deliveryRecord,

          birth_plan: Boolean(
            pregnancy.birth_plan ||
            monthlyAnc.some((visit) => visit.birth_plan),
          ),

          mc_book: Boolean(pregnancy.mc_book_number),

          monitoring_eligible: monitoringEligible,
          pregnancy_overlaps_month: overlapsMonth(pregnancy),
          monitoring: {
            pregnancy_status: pregnancy.status || "Not recorded",
            flagged_high_risk: flaggedHighRisk,
            flagged_for_review: flaggedForReview,
            overdue_home_followup: overdueHomeFollowup,
            next_home_visit_date: upcomingHomeVisitDate,
            no_anc_record_this_month: monthlyAnc.length === 0,
            urgent_open_referrals: urgentOpenReferrals.length,
            flags: monitoringEligible ? monitoringFlags : [],
          },

          monthly_anc: monthlyAnc,

          monthly_home_visits: monthlyHomeVisits,

          monthly_referrals: monthlyReferrals,

          all_anc_visits: ancVisits,

          all_home_visits: homeVisits,

          all_referrals: referrals,
        };
      })
      .filter(Boolean);

    /* -------------------------------------------------------
       10. PREGNANCY TRACKING
    ------------------------------------------------------- */

    const registeredBeforeMonth = registeredByEndOfMonth.filter((pregnancy) => {
      const registrationDate = new Date(
        `${pregnancy.date_of_registration}T00:00:00`,
      );

      return registrationDate < start && overlapsMonth(pregnancy);
    });

    const registeredDuringMonth = registeredByEndOfMonth.filter((pregnancy) =>
      isDateInRange(pregnancy.date_of_registration, start, end),
    );

    const womenWithHomeVisits = pregnantWomen.filter(
      (woman) => woman.monthly_home_visits.length > 0,
    );

    const trackedWomen = pregnantWomen.filter(
      (woman) =>
        woman.pregnancy_overlaps_month ||
        isDateInRange(woman.pregnancy.date_of_registration, start, end),
    );
    const womenWithMCBook = trackedWomen.filter((woman) => woman.mc_book);

    const womenWithBirthPlan = trackedWomen.filter((woman) => woman.birth_plan);

    const deliveredThisMonth = pregnantWomen.filter((woman) =>
      isDateInRange(woman.pregnancy_outcome?.date_of_delivery, start, end),
    );

    const autoDeliverySummary = {
      total: deliveredThisMonth.length,
      with_pnv4: null,
      at_health_facility: deliveredThisMonth.filter((woman) =>
        /health|facility|hospital|clinic/i.test(
          woman.pregnancy_outcome?.place_of_delivery || "",
        ),
      ).length,
      // PNV4 is not stored in the reviewed pregnancy/visit fields, so that
      // value remains manually editable in the report.
      with_completed_4_hv: deliveredThisMonth.filter(
        (woman) =>
          (woman.all_home_visits || []).filter(
            (v) =>
              v.visit_date &&
              v.visit_date <= woman.pregnancy_outcome.date_of_delivery,
          ).length >= 4,
      ).length,
      home_delivery: deliveredThisMonth.filter((woman) =>
        /home/i.test(woman.pregnancy_outcome?.place_of_delivery || ""),
      ).length,
    };

    const monitoringWomen = pregnantWomen.filter(
      (woman) => woman.monitoring_eligible,
    );
    const monitoringSummary = {
      high_risk_or_flagged: monitoringWomen.filter(
        (woman) => woman.monitoring?.flagged_high_risk,
      ).length,
      for_review: monitoringWomen.filter(
        (woman) => woman.monitoring?.flagged_for_review,
      ).length,
      overdue_home_followups: monitoringWomen.filter(
        (woman) => woman.monitoring?.overdue_home_followup,
      ).length,
      no_anc_record_this_month: monitoringWomen.filter(
        (woman) => woman.monitoring?.no_anc_record_this_month,
      ).length,
      urgent_open_referrals: monitoringWomen.reduce(
        (sum, woman) => sum + (woman.monitoring?.urgent_open_referrals || 0),
        0,
      ),
      without_upcoming_home_visit: monitoringWomen.filter(
        (woman) => !woman.monitoring?.next_home_visit_date,
      ).length,
    };

    /* -------------------------------------------------------
       11. ANC GROUPS
    ------------------------------------------------------- */

    const prenatalCheckup = {
      first_trimester: [],
      second_trimester: [],
      third_trimester: [],
    };

    pregnantWomen.forEach((woman) => {
      woman.monthly_anc.forEach((visit) => {
        const key = getTrimesterKey(visit.gestational_age_weeks);

        if (!key) return;

        prenatalCheckup[key].push({
          ...visit,
          is_archived: Boolean(woman.pregnancy.is_archived),

          pregnant_woman_id: woman.pregnant_woman_id,

          resident_id: woman.resident_id,

          name: woman.name,

          age: woman.age,

          address: woman.address,

          household_code: woman.household_code,

          local_area_name: woman.local_area_name,

          barangay_name: woman.barangay_name,
        });
      });
    });

    return {
      pregnancy_tracking: {
        last_month: registeredBeforeMonth.length,

        new: registeredDuringMonth.length,

        total: registeredBeforeMonth.length + registeredDuringMonth.length,

        mc_book: womenWithMCBook.length,

        birth_plan: womenWithBirthPlan.length,

        completed_home_visits: womenWithHomeVisits.length,
      },

      pregnant_women: pregnantWomen,

      monitoring_summary: monitoringSummary,

      deliveries: autoDeliverySummary,

      prenatal_checkup: prenatalCheckup,
    };
  }

  /* =======================================================
     REFRESH
  ======================================================= */

  async function refreshReport() {
    if (!user?.id) return;

    if (isReportLocked(status)) {
      setError(
        "This report is locked because it has already been submitted or reviewed.",
      );
      return;
    }

    setRefreshing(true);
    setError("");
    setMessage("");

    try {
      const generatedReport = await generateWithPostpartum();

      setReport((previous) => mergeReport(previous, generatedReport));

      setMessage(
        "Pregnancy, postpartum, newborn, and child immunization data refreshed successfully from Supabase.",
      );
    } catch (err) {
      console.error(err);

      setError(err.message || "Unable to refresh pregnancy data.");
    } finally {
      setRefreshing(false);
    }
  }

  /* =======================================================
     REPORT UPDATE HELPERS
  ======================================================= */

  function updateSection(section, field, value) {
    if (!canEditReport(status)) {
      return;
    }

    setReport((previous) => ({
      ...previous,

      [section]: {
        ...previous[section],
        [field]: value,
      },
    }));
  }

  function updateNestedSection(section, subsection, field, value) {
    if (!canEditReport(status)) {
      return;
    }

    setReport((previous) => ({
      ...previous,

      [section]: {
        ...previous[section],

        [subsection]: {
          ...previous[section][subsection],

          [field]: value,
        },
      },
    }));
  }

  /* =======================================================
     SAVE / SUBMIT REPORT
  ======================================================= */

  async function saveReport(submit = false) {
    if (!user?.id) {
      setError("User session not found.");
      return;
    }

    if (status === "reviewed") {
      setError(
        "This report has already been reviewed and accepted by the Midwife. It cannot be edited or submitted again.",
      );
      return;
    }
    if (status === "submitted") {
      setError(
        "This report has already been submitted and is currently under Midwife review.",
      );
      return;
    }
    if (!canEditReport(status) || (submit && !canSubmitReport(status))) {
      setError(
        "This report cannot be edited or submitted in its current status.",
      );
      return;
    }

    if (
      loading ||
      refreshing ||
      report.maternal_postpartum_indicators?.month !== month ||
      report.maternal_postpartum_indicators?.year !== year
    ) {
      setError("Refresh the selected reporting period before saving.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");

    const previousStatus = status;
    const action = submit
      ? status === "returned"
        ? "bhw_monthly_report_resubmitted"
        : "bhw_monthly_report_submitted"
      : reportId
        ? "bhw_monthly_report_draft_updated"
        : "bhw_monthly_report_draft_created";

    try {
      const now = new Date().toISOString();
      const reportData = {
        ...report,
        generated_for_month: month,
        generated_for_year: year,
        area_ids: assignedAreas
          .map((item) => item.local_area_id)
          .filter(Boolean),
        saved_at: now,
      };
      const payload = {
        bhw_id: user.id,
        month,
        year,
        status: submit ? "submitted" : status,
        report_data: reportData,
        updated_at: now,
      };

      let saved;
      if (reportId) {
        const updatePayload = {
          ...payload,
          ...(submit ? { submitted_at: now } : {}),
        };
        const { data, error: updateError } = await supabase
          .from("bhw_monthly_reports")
          .update(updatePayload)
          .eq("id", reportId)
          .in("status", ["draft", "returned"])
          .select()
          .maybeSingle();
        if (updateError) throw updateError;
        if (!data)
          throw new Error(
            "The report could not be updated. It may already have been submitted or reviewed.",
          );
        saved = data;
      } else {
        const { data, error: insertError } = await supabase
          .from("bhw_monthly_reports")
          .insert({
            ...payload,
            status: submit ? "submitted" : "draft",
            submitted_at: submit ? now : null,
          })
          .select()
          .single();
        if (insertError) throw insertError;
        saved = data;
      }

      setReportId(saved.id);
      setStatus(saved.status);
      setMessage(
        submit
          ? "Monthly pregnancy report has been submitted to the Midwife for review."
          : saved.status === "returned"
            ? "Corrections saved. The report is still marked as returned until you resubmit it."
            : "Monthly pregnancy report saved as draft.",
      );

      try {
        const logged = await writeAuditLog(action, {
          id: saved.id,
          previousStatus,
          nextStatus: saved.status,
        });
        if (!logged)
          setError(
            "Report saved successfully, but its audit event could not be recorded.",
          );
      } catch (auditError) {
        console.error("Audit logging failed:", auditError);
        setError(
          "Report saved successfully, but its audit event could not be recorded.",
        );
      }
    } catch (err) {
      console.error("Error saving monthly report:", err);
      setError(err.message || "Unable to save monthly report.");
      try {
        await writeAuditLog("bhw_monthly_report_save_failed", {
          auditStatus: "failed",
          previousStatus,
          nextStatus: submit ? "submitted" : previousStatus,
          errorCode: err.code || "operation_failed",
        });
      } catch (auditError) {
        console.error("Failed to record audit failure:", auditError);
      }
    } finally {
      setSaving(false);
    }
  }

  /* =======================================================
     EXPAND / COLLAPSE WOMEN
  ======================================================= */

  function toggleWoman(pregnantWomanId) {
    setExpandedWomen((previous) => ({
      ...previous,

      [pregnantWomanId]: !previous[pregnantWomanId],
    }));
  }

  function expandAllWomen() {
    const expanded = {};

    report.pregnant_women.forEach((woman) => {
      expanded[woman.pregnant_woman_id] = true;
    });

    setExpandedWomen(expanded);
  }

  function collapseAllWomen() {
    setExpandedWomen({});
  }

  /* =======================================================
     CALCULATED VALUES
  ======================================================= */

  const totalANC =
    report.prenatal_checkup.first_trimester.length +
    report.prenatal_checkup.second_trimester.length +
    report.prenatal_checkup.third_trimester.length;

  const totalHomeVisits = report.pregnant_women.reduce(
    (sum, woman) => sum + woman.monthly_home_visits.length,
    0,
  );

  const totalReferrals = report.pregnant_women.reduce(
    (sum, woman) => sum + woman.monthly_referrals.length,
    0,
  );

  const reportTitle = useMemo(
    () =>
      `BHW Monthly Pregnancy Tracking Report - ${MONTHS[month - 1]} ${year}`,
    [month, year],
  );

  const assignedAreaLabel = useMemo(
    () =>
      assignedAreas
        .map((item) => {
          const localArea = item.local_areas;

          const barangay = localArea?.barangays?.name;

          if (!localArea?.name) {
            return barangay || "";
          }

          return barangay ? `${localArea.name} - ${barangay}` : localArea.name;
        })
        .filter(Boolean)
        .join(", "),
    [assignedAreas],
  );
  async function handleDownloadPdf() {
    if (!user?.id) {
      setError("BHW user session was not found.");
      return;
    }
    try {
      setError("");
      await downloadBhwMonthlyReportPdf({
        report: {
          ...report,
          newborn_tracking:
            report.newborn_tracking || clone(EMPTY_REPORT.newborn_tracking),
        },
        user,
        month,
        year,
        assignedAreas,
      });
      try {
        const logged = await writeAuditLog("bhw_monthly_report_pdf_downloaded");
        if (!logged)
          setError("PDF generated, but its audit event could not be recorded.");
      } catch (auditError) {
        console.error("PDF audit logging failed:", auditError);
        setError("PDF generated, but its audit event could not be recorded.");
      }
    } catch (err) {
      console.error("PDF download failed:", err);
      setError(err.message || "Unable to generate the monthly report PDF.");
      try {
        await writeAuditLog("bhw_monthly_report_pdf_download_failed", {
          auditStatus: "failed",
          errorCode: err.code || "pdf_generation_failed",
        });
      } catch (auditError) {
        console.error("Failed to audit PDF error:", auditError);
      }
    }
  }
  /* =======================================================
     LOADING
  ======================================================= */

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[400px] items-center justify-center">
          <div className="text-center">
            <RefreshCw
              size={28}
              className="mx-auto mb-3 animate-spin text-blue-600"
            />

            <p className="font-medium text-gray-700">
              Loading pregnancy report...
            </p>

            <p className="mt-1 text-sm text-gray-500">
              Preparing the CHT summary, individual pregnancy tracking, and
              postpartum/newborn tracking records.
            </p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <DashboardLayout>
      <div className="space-y-6 p-4 sm:p-6">
        {/* =================================================
            HEADER
        ================================================= */}

        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileCheck2 size={28} className="text-blue-600" />

              <h1 className="text-2xl font-bold text-gray-800 sm:text-3xl">
                BHW Monthly Pregnancy Tracking Report
              </h1>
            </div>

            <p className="mt-1 text-sm text-gray-500">{reportTitle}</p>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-400">Status:</span>

              <Badge
                className={
                  status === "draft"
                    ? "bg-gray-100 text-gray-700"
                    : status === "submitted"
                      ? "bg-blue-50 text-blue-700"
                      : status === "reviewed"
                        ? "bg-green-50 text-green-700"
                        : "bg-yellow-50 text-yellow-700"
                }
              >
                {getStatusLabel(status)}
              </Badge>
            </div>

            <p className="mt-1 text-xs text-gray-400">
              Pregnancy information is automatically populated from your
              assigned areas. In the PDF delivery table, Sex comes from the
              mother's resident record and Weight comes directly from her
              pregnancy registration weight
              (pregnant_women.registration_weight_kg).
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {/* REFRESH */}
            {/* DOWNLOAD PDF */}
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={loading || saving}
              className="flex items-center gap-2 rounded-lg border border-green-600 bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={17} />
              Download PDF
            </button>
            <button
              type="button"
              onClick={refreshReport}
              disabled={refreshing || isReportLocked(status)}
              className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                size={17}
                className={refreshing ? "animate-spin" : ""}
              />
              Refresh Data
            </button>

            {/* SAVE */}

            <button
              type="button"
              disabled={saving || !canEditReport(status)}
              onClick={() => saveReport(false)}
              className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save size={17} />
              Save Draft
            </button>

            {/* SUBMIT / RESUBMIT */}

            <button
              type="button"
              disabled={saving || !canSubmitReport(status)}
              onClick={() => {
                const confirmationMessage =
                  status === "returned"
                    ? "Submit the corrected monthly pregnancy report to the Midwife again?"
                    : "Submit this monthly pregnancy report to the Midwife?";

                if (window.confirm(confirmationMessage)) {
                  saveReport(true);
                }
              }}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={17} />

              {status === "returned"
                ? "Resubmit to Midwife"
                : "Submit to Midwife"}
            </button>
          </div>
        </div>

        {/* =================================================
            ERROR
        ================================================= */}

        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={19} className="mt-0.5 shrink-0" />

            <div>
              <p className="font-semibold">Unable to load/save report</p>

              <p className="mt-1">{error}</p>
            </div>
          </div>
        )}

        {/* =================================================
            SUCCESS MESSAGE
        ================================================= */}

        {message && (
          <div className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
            <FileCheck2 size={19} className="mt-0.5 shrink-0" />

            <p>{message}</p>
          </div>
        )}

        {/* =================================================
            SUBMITTED BANNER
        ================================================= */}

        {status === "submitted" && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
            <div className="flex items-start gap-3">
              <Send size={20} className="mt-0.5 shrink-0" />

              <div>
                <p className="font-semibold">Report Submitted</p>

                <p className="mt-1">
                  This monthly pregnancy report has been submitted to the
                  Midwife and is currently under review. You cannot edit or
                  resubmit it while it is under review.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* =================================================
            REVIEWED BANNER
        ================================================= */}

        {status === "reviewed" && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">
            <div className="flex items-start gap-3">
              <FileCheck2 size={20} className="mt-0.5 shrink-0" />

              <div>
                <p className="font-semibold">Report Reviewed and Accepted</p>

                <p className="mt-1">
                  The Midwife has reviewed and accepted this monthly pregnancy
                  report. This report is now finalized and cannot be edited or
                  submitted again.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* =================================================
            RETURNED BANNER
        ================================================= */}

        {status === "returned" && (
          <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-sm text-yellow-800">
            <div className="flex items-start gap-3">
              <AlertCircle size={20} className="mt-0.5 shrink-0" />

              <div>
                <p className="font-semibold">Returned for Correction</p>

                <p className="mt-1">
                  The Midwife returned this report for correction. You may edit
                  the report, save your corrections, and resubmit it to the
                  Midwife.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* =================================================
            REPORT INFORMATION
        ================================================= */}

        <SectionCard title="Report Information" icon={CalendarDays}>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                BHW
              </label>

              <input
                disabled
                value={
                  user
                    ? [user.first_name, user.middle_name, user.last_name]
                        .filter(Boolean)
                        .join(" ")
                    : ""
                }
                className="w-full rounded-lg border border-gray-300 bg-gray-100 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Month
              </label>

              <select
                value={month}
                onChange={(e) => {
                  setMonth(Number(e.target.value));
                }}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm disabled:bg-gray-100"
              >
                {MONTHS.map((monthName, index) => (
                  <option key={monthName} value={index + 1}>
                    {monthName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Year
              </label>

              <input
                type="number"
                value={year}
                onChange={(e) => {
                  setYear(Number(e.target.value));
                }}
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100"
              />
            </div>
          </div>

          <div className="mt-5">
            <label className="mb-1 block text-sm font-medium text-gray-700">
              Assigned Purok / Sitio
            </label>

            <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              {assignedAreaLabel || "No assigned local areas found."}
            </div>
          </div>
        </SectionCard>

        {/* =================================================
            SUMMARY CARDS
        ================================================= */}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
            <div className="flex items-center gap-2 text-blue-600">
              <Users size={19} />

              <span className="text-xs font-semibold uppercase">
                Pregnant Women
              </span>
            </div>

            <p className="mt-2 text-3xl font-bold text-blue-800">
              {report.pregnancy_tracking.total}
            </p>

            <p className="mt-1 text-xs text-blue-600">
              Registered by end of month
            </p>
          </div>

          <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
            <div className="flex items-center gap-2 text-purple-600">
              <UserRound size={19} />

              <span className="text-xs font-semibold uppercase">New</span>
            </div>

            <p className="mt-2 text-3xl font-bold text-purple-800">
              {report.pregnancy_tracking.new}
            </p>

            <p className="mt-1 text-xs text-purple-600">
              Registered this month
            </p>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
            <div className="flex items-center gap-2 text-blue-600">
              <Stethoscope size={19} />

              <span className="text-xs font-semibold uppercase">
                ANC Visits
              </span>
            </div>

            <p className="mt-2 text-3xl font-bold text-blue-800">{totalANC}</p>

            <p className="mt-1 text-xs text-blue-600">Recorded this month</p>
          </div>

          <div className="rounded-xl border border-green-200 bg-green-50 p-4">
            <div className="flex items-center gap-2 text-green-600">
              <Home size={19} />

              <span className="text-xs font-semibold uppercase">
                Home Visits
              </span>
            </div>

            <p className="mt-2 text-3xl font-bold text-green-800">
              {totalHomeVisits}
            </p>

            <p className="mt-1 text-xs text-green-600">Recorded this month</p>
          </div>

          <div className="rounded-xl border border-orange-200 bg-orange-50 p-4">
            <div className="flex items-center gap-2 text-orange-600">
              <AlertCircle size={19} />

              <span className="text-xs font-semibold uppercase">Referrals</span>
            </div>

            <p className="mt-2 text-3xl font-bold text-orange-800">
              {totalReferrals}
            </p>

            <p className="mt-1 text-xs text-orange-600">Recorded this month</p>
          </div>
        </div>

        {/* =================================================
            PREGNANCY TRACKING
        ================================================= */}

        <SectionCard
          title="Pregnancy Tracking Summary"
          icon={HeartPulse}
          description="Carryover pregnancies and new registrations during the selected month, including valid historical episodes."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MetricValue
              label="Pregnancy Last Month"
              value={report.pregnancy_tracking.last_month}
            />
            <MetricValue
              label="New Pregnancies"
              value={report.pregnancy_tracking.new}
            />
            <MetricValue
              label="Total Pregnancies Tracked During Month"
              value={report.pregnancy_tracking.total}
            />
            <MetricValue
              label="With MC Book"
              value={report.pregnancy_tracking.mc_book}
            />
            <MetricValue
              label="With Birth Plan"
              value={report.pregnancy_tracking.birth_plan}
            />
            <MetricValue
              label="Completed Home Visits"
              value={report.pregnancy_tracking.completed_home_visits}
            />
          </div>
        </SectionCard>

        {/* =================================================
            MONITORING AND FOLLOW-UP SUMMARY
        ================================================= */}

        <SectionCard
          title="Monitoring & Follow-up Summary"
          icon={AlertCircle}
          description="Current ongoing, non-archived pregnancies only. ANC activity is measured for the selected month; scheduling alerts reflect today."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <p className="text-xs font-semibold uppercase text-red-700">
                Marked High Risk
              </p>
              <p className="mt-2 text-3xl font-bold text-red-800">
                {report.monitoring_summary?.high_risk_or_flagged ?? 0}
              </p>
              <p className="mt-1 text-xs text-red-700">
                Based on saved pregnancy status
              </p>
            </div>
            <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4">
              <p className="text-xs font-semibold uppercase text-yellow-700">
                For Review
              </p>
              <p className="mt-2 text-3xl font-bold text-yellow-800">
                {report.monitoring_summary?.for_review ?? 0}
              </p>
              <p className="mt-1 text-xs text-yellow-700">
                Based on saved pregnancy status
              </p>
            </div>
            <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
              <p className="text-xs font-semibold uppercase text-orange-700">
                Potentially Overdue Home Follow-up
              </p>
              <p className="mt-2 text-3xl font-bold text-orange-800">
                {report.monitoring_summary?.overdue_home_followups ?? 0}
              </p>
              <p className="mt-1 text-xs text-orange-700">
                Review dates before taking action
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-xs font-semibold uppercase text-blue-700">
                No ANC Recorded This Month
              </p>
              <p className="mt-2 text-3xl font-bold text-blue-800">
                {report.monitoring_summary?.no_anc_record_this_month ?? 0}
              </p>
              <p className="mt-1 text-xs text-blue-700">
                Not proof of a missed scheduled checkup
              </p>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <p className="text-xs font-semibold uppercase text-red-700">
                Urgent / High Referrals
              </p>
              <p className="mt-2 text-3xl font-bold text-red-800">
                {report.monitoring_summary?.urgent_open_referrals ?? 0}
              </p>
              <p className="mt-1 text-xs text-red-700">
                Referral records not marked resolved/closed/completed
              </p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
              <p className="text-xs font-semibold uppercase text-gray-600">
                No Upcoming Home Visit Date
              </p>
              <p className="mt-2 text-3xl font-bold text-gray-800">
                {report.monitoring_summary?.without_upcoming_home_visit ?? 0}
              </p>
              <p className="mt-1 text-xs text-gray-600">
                Check whether follow-up scheduling is needed
              </p>
            </div>
          </div>
        </SectionCard>

        {/* =================================================
            PREGNANT WOMEN
        ================================================= */}

        <SectionCard
          title="Pregnancy Records — Monthly Activity"
          icon={Users}
          description="Includes relevant historical and archived pregnancy activity. Archived records are excluded from current monitoring alerts."
        >
          {report.pregnant_women.length > 0 && (
            <div className="mb-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={expandAllWomen}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                Expand All
              </button>

              <button
                type="button"
                onClick={collapseAllWomen}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                Collapse All
              </button>
            </div>
          )}

          <div className="space-y-4">
            {report.pregnant_women.map((woman, index) => (
              <PregnantWomanCard
                key={woman.pregnant_woman_id}
                woman={woman}
                index={index}
                expanded={expandedWomen[woman.pregnant_woman_id] === true}
                onToggle={() => toggleWoman(woman.pregnant_woman_id)}
              />
            ))}

            {report.pregnant_women.length === 0 && (
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-8 text-center">
                <Users size={34} className="mx-auto mb-3 text-gray-300" />

                <p className="font-medium text-gray-600">
                  No pregnant women found.
                </p>

                <p className="mt-1 text-sm text-gray-400">
                  No pregnancy registration was found in the BHW's assigned
                  Purok/Sitio for this report period.
                </p>
              </div>
            )}
          </div>
        </SectionCard>

        {/* =================================================
            ANC SUMMARY
        ================================================= */}

        <SectionCard
          title="ANC Summary by Trimester"
          icon={Stethoscope}
          description="This summary is automatically generated from pregnant_woman_visits."
        >
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-5">
              <p className="text-xs font-semibold uppercase text-blue-600">
                First Trimester
              </p>

              <p className="mt-2 text-3xl font-bold text-blue-800">
                {report.prenatal_checkup.first_trimester.length}
              </p>

              <p className="mt-1 text-xs text-blue-600">0–13 weeks</p>
            </div>

            <div className="rounded-lg border border-purple-200 bg-purple-50 p-5">
              <p className="text-xs font-semibold uppercase text-purple-600">
                Second Trimester
              </p>

              <p className="mt-2 text-3xl font-bold text-purple-800">
                {report.prenatal_checkup.second_trimester.length}
              </p>

              <p className="mt-1 text-xs text-purple-600">14–27 weeks</p>
            </div>

            <div className="rounded-lg border border-orange-200 bg-orange-50 p-5">
              <p className="text-xs font-semibold uppercase text-orange-600">
                Third Trimester
              </p>

              <p className="mt-2 text-3xl font-bold text-orange-800">
                {report.prenatal_checkup.third_trimester.length}
              </p>

              <p className="mt-1 text-xs text-orange-600">28+ weeks</p>
            </div>
          </div>
        </SectionCard>

        {/* =================================================
            DELIVERIES
        ================================================= */}

        <SectionCard
          title="Deliveries This Month"
          icon={HeartPulse}
          description="Automatically populated from delivery and postpartum supplementation records for the selected reporting month."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MetricValue
              label="Number of Deliveries"
              value={report.deliveries.total}
            />
            <MetricValue
              label="Delivered at Health Facility"
              value={report.deliveries.at_health_facility}
            />
            <MetricValue
              label="Delivered with PNV4"
              value={report.deliveries.with_pnv4 ?? 0}
              note="Distinct mothers with PNV4 recorded as given during the selected month."
            />
            <MetricValue
              label="Completed 4 Home Visits"
              value={report.deliveries.with_completed_4_hv}
            />
            <MetricValue
              label="Home Deliveries"
              value={report.deliveries.home_delivery}
            />
          </div>
        </SectionCard>

        {/* =================================================
            POSTPARTUM
        ================================================= */}

        <SectionCard title="Postpartum" icon={HeartPulse}>
          <div className="grid gap-4 md:grid-cols-2">
            <MetricValue
              label="FP with Completed Home Visit"
              value={report.fp_completed_home_visit ?? 0}
              note="Distinct FP clients with a saved Home Visit record during the selected month."
            />
            <MetricValue
              label="Pregnant Women to Track Next Month"
              value={report.pregnant_to_track_next_month ?? 0}
              note="Active, non-archived pregnancies with an EDC on or after the first day of the following month and no earlier recorded delivery."
            />
          </div>
        </SectionCard>

        {/* =================================================
            MATERNAL ACTIVITIES
        ================================================= */}

        <SectionCard
          title="Maternal Postpartum Monitoring Indicators"
          icon={HeartPulse}
          description="Automatically generated supplementary indicators."
        >
          <PostpartumSummary data={report.maternal_postpartum_indicators} />
        </SectionCard>

        <SectionCard
          title="Postpartum & Newborn / Child Tracking"
          icon={HeartPulse}
          description="Automatically generated from newborn tracking and child immunization records in the BHW's active assigned areas."
        >
          <NewbornTrackingSummary data={report.newborn_tracking} />
        </SectionCard>

        <SectionCard
          title="Maternal Health Activities"
          icon={HeartPulse}
          description="Counts are retrieved from maternal assessments and postpartum supplementation records."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MetricValue
              label="Pregnant Women Given Deworming"
              value={report.pregnant_deworming}
            />
            <MetricValue
              label="Postpartum Women Given Vitamin A"
              value={report.postpartum_vitamin_a}
            />
            <MetricValue
              label="Women of Reproductive Age Given Deworming"
              value={report.women_deworming ?? 0}
              note="Unique WRA residents with a deworming record dated within the selected month."
            />
          </div>
        </SectionCard>

        {/* =================================================
            FAMILY PLANNING
        ================================================= */}

        <SectionCard
          title="Family Planning"
          icon={Users}
          description="Automatically summarized from family-planning client and method records. Age is calculated at the end of the selected reporting month."
        >
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr className="bg-gray-50 text-left">
                  <th className="border p-3">Indicator</th>
                  <th className="border p-3 text-right">Age 15–19</th>
                  <th className="border p-3 text-right">Age 20–49</th>
                  <th className="border p-3 text-right">Method records</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["New Acceptors", "new_acceptors"],
                  ["Drop-outs", "dropouts"],
                  ["Current Users", "current_users"],
                ].map(([label, key]) => (
                  <tr key={key}>
                    <td className="border p-3 font-medium">{label}</td>
                    <td className="border p-3 text-right tabular-nums">
                      {report.family_planning[key]?.age_15_19 ?? 0}
                    </td>
                    <td className="border p-3 text-right tabular-nums">
                      {report.family_planning[key]?.age_20_49 ?? 0}
                    </td>
                    <td className="border p-3 text-right tabular-nums">
                      {[
                        "btl",
                        "nsv",
                        "coc",
                        "pop",
                        "iud",
                        "dmpa",
                        "lam",
                        "condom",
                        "implant",
                      ].reduce(
                        (sum, method) =>
                          sum +
                          Number(report.family_planning[key]?.[method] || 0),
                        0,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["BTL", "btl"],
              ["NSV", "nsv"],
              ["COC", "coc"],
              ["POP", "pop"],
              ["IUD", "iud"],
              ["DMPA", "dmpa"],
              ["LAM", "lam"],
              ["Condom", "condom"],
              ["Implant", "implant"],
            ].map(([label, key]) => (
              <MetricValue
                key={key}
                label={`Current Users – ${label}`}
                value={report.family_planning.current_users?.[key] ?? 0}
              />
            ))}
          </div>
        </SectionCard>

        {/* =================================================
            IEC / REFERRALS
        ================================================= */}

        <SectionCard
          title="IEC and Other Referrals"
          icon={ClipboardList}
          description="Automatically generated from the community health activity registers for your assigned areas and selected reporting month."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MetricValue
              label="Consultation Referrals"
              value={report.consultation_referrals ?? 0}
            />
            <MetricValue
              label="TB-DOTS Referrals"
              value={report.tb_dots_referrals ?? 0}
            />
            <MetricValue
              label="Individual Health Counseling"
              value={report.iec?.individual_health_counseling ?? 0}
            />
            <MetricValue
              label="Bench Conference"
              value={report.iec?.bench_conference ?? 0}
            />
            <MetricValue
              label="Household Study Group"
              value={report.iec?.household_study_group ?? 0}
            />
            <MetricValue
              label="Care Giver Class"
              value={report.iec?.care_giver_class ?? 0}
            />
          </div>
          <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs font-semibold uppercase text-gray-500">
              Agencies Coordinated This Month
            </p>
            <p className="mt-2 text-sm text-gray-700">
              {report.agencies_coordinated || "0"}
            </p>
          </div>
        </SectionCard>

        {/* =================================================
            MATERNAL AND CHILD DEATHS
        ================================================= */}

        {/* Console diagnostics are emitted when the RPC loads; this section
            intentionally displays the raw verified rows returned by the RPC. */}
        <SectionCard
          title="Maternal, Child, and Other Deaths"
          icon={AlertCircle}
          description="Verified mortality records linked to residents, child health records, or pregnancy records in the BHW's active assigned areas during the selected reporting month."
        >
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <MetricValue
              label="Maternal Deaths"
              value={
                (report.deaths || []).filter(
                  (d) => d.death_category === "maternal",
                ).length
              }
            />
            <MetricValue
              label="Child Deaths"
              value={
                (report.deaths || []).filter(
                  (d) => d.death_category === "child",
                ).length
              }
            />
            <MetricValue
              label="Other Deaths"
              value={
                (report.deaths || []).filter(
                  (d) => d.death_category === "other",
                ).length
              }
            />
          </div>

          {(report.deaths || []).length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    {[
                      "Name",
                      "Age",
                      "Sex",
                      "Date of Death",
                      "Cause",
                      "Place of Death",
                      "Category",
                      "Maternal Classification",
                    ].map((label) => (
                      <th
                        key={label}
                        className="whitespace-nowrap border-b px-3 py-2 text-left text-xs font-semibold uppercase text-gray-500"
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {(report.deaths || []).map((record) => (
                    <tr key={record.id}>
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-800">
                        {record.deceased_name || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-700">
                        {record.age_at_death_years ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-700">
                        {record.sex || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-700">
                        {formatDate(record.date_of_death)}
                      </td>
                      <td className="px-3 py-2 text-gray-700">
                        {record.cause_of_death || "—"}
                      </td>
                      <td className="px-3 py-2 text-gray-700">
                        {record.place_of_death || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 capitalize text-gray-700">
                        {record.death_category || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 capitalize text-gray-700">
                        {record.maternal_death_classification || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-6 text-center">
              <p className="font-medium text-gray-700">
                No verified deaths for this reporting month
              </p>
              <p className="mt-1 text-sm text-gray-500">
                Check that the record is marked Verified, its date of death
                falls within the selected month, and it is linked to a resident,
                child health record, or pregnancy record in your assigned areas.
              </p>
            </div>
          )}
          <p className="mt-2 text-xs text-gray-500">
            Pending and rejected records are excluded. Child deaths are counted
            using the child category and can be retrieved through
            child_health_record_id even if resident_id is blank. Fetal outcomes
            are not counted as resident deaths.
          </p>
        </SectionCard>

        {/* =================================================
            FOOTER ACTIONS
        ================================================= */}

        <div className="flex flex-col justify-end gap-3 border-t pt-5 sm:flex-row">
          <button
            type="button"
            disabled={saving || !canEditReport(status)}
            onClick={() => saveReport(false)}
            className="flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-5 py-2.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save size={18} />
            Save Draft
          </button>

          <button
            type="button"
            disabled={saving || !canSubmitReport(status)}
            onClick={() => {
              const confirmationMessage =
                status === "returned"
                  ? "Are you sure you want to resubmit the corrected monthly pregnancy report to the Midwife?"
                  : "Are you sure you want to submit this monthly pregnancy report to the Midwife?";

              if (window.confirm(confirmationMessage)) {
                saveReport(true);
              }
            }}
            className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={18} />

            {status === "returned"
              ? "Resubmit to Midwife"
              : "Submit to Midwife"}
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
