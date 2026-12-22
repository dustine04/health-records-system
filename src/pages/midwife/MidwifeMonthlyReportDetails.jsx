import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  AlertCircle,
  Baby,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Download,
  FileCheck2,
  HeartPulse,
  Home,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCcw,
  Save,
  Stethoscope,
  UserRound,
  Users,
  X,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import { downloadBhwMonthlyReportPdf } from "../../utils/bhwMonthlyReportPdf";

/* ============================================================
   HELPERS
============================================================ */

function getFullName(user) {
  if (!user) return "Unknown BHW";

  return [user.first_name, user.middle_name, user.last_name]
    .filter(Boolean)
    .join(" ");
}

function formatDate(date) {
  if (!date) return "—";

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return date;
  }

  return parsed.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatMonthYear(month, year) {
  if (!month || !year) return "—";

  const monthNumber = Number(month);

  if (Number.isNaN(monthNumber) || monthNumber < 1 || monthNumber > 12) {
    return `${month} ${year}`;
  }

  const date = new Date(year, monthNumber - 1, 1);

  return date.toLocaleDateString("en-PH", {
    month: "long",
    year: "numeric",
  });
}

function formatBoolean(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "—";
}

function getStatusConfig(status) {
  switch (status) {
    case "reviewed":
      return {
        label: "Reviewed",
        className: "bg-green-50 text-green-700 border-green-200",
        icon: CheckCircle2,
      };

    case "returned":
      return {
        label: "Returned",
        className: "bg-orange-50 text-orange-700 border-orange-200",
        icon: RotateCcw,
      };

    case "submitted":
    default:
      return {
        label: "Submitted",
        className: "bg-blue-50 text-blue-700 border-blue-200",
        icon: Clock3,
      };
  }
}

/* ============================================================
   SMALL COMPONENTS
============================================================ */

function InfoItem({ icon: Icon, label, value }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex items-center gap-2 text-xs text-gray-500">
        {Icon && <Icon className="h-4 w-4" />}

        <span>{label}</span>
      </div>

      <p className="mt-1 break-words text-sm font-semibold text-gray-900">
        {value ?? "—"}
      </p>
    </div>
  );
}

function SectionTitle({ icon: Icon, title, description }) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2">
        {Icon && (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100">
            <Icon className="h-4 w-4 text-blue-600" />
          </div>
        )}

        <h3 className="font-semibold text-gray-900">{title}</h3>
      </div>

      {description && (
        <p className="mt-1 text-sm text-gray-500">{description}</p>
      )}
    </div>
  );
}

/* ============================================================
   PREGNANT WOMAN CARD
============================================================ */

function PregnantWomanCard({ woman, index, report }) {
  const [expanded, setExpanded] = useState(index === 0);

  const pregnancy = woman?.pregnancy || {};
  const pregnancyOutcome = woman?.pregnancy_outcome || {};
  const ancVisits =
    woman?.monthly_anc || woman?.anc_visits || woman?.all_anc_visits || [];
  const ancCount = Number(
    woman?.anc ?? woman?.monthly_anc?.length ?? woman?.anc_visits?.length ?? 0,
  );
  const homeVisitCount = Number(
    woman?.home_visits ??
      woman?.monthly_home_visits?.length ??
      woman?.all_home_visits?.length ??
      0,
  );

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* Header */}

      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-start gap-4 p-5 text-left transition hover:bg-gray-50"
      >
        {/* Number */}

        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-pink-100 text-sm font-bold text-pink-700">
          {index + 1}
        </div>

        {/* Name */}

        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
            <h4 className="text-base font-bold text-gray-900">
              {woman?.name || "Unnamed pregnant woman"}
            </h4>

            {woman?.pregnant_woman_id && (
              <span className="w-fit rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                Pregnancy ID: {woman.pregnant_woman_id}
              </span>
            )}
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            {woman?.household_code && (
              <span>
                Household:{" "}
                <strong className="text-gray-700">
                  {woman.household_code}
                </strong>
              </span>
            )}

            {woman?.local_area_name && (
              <span>
                Area:{" "}
                <strong className="text-gray-700">
                  {woman.local_area_name}
                </strong>
              </span>
            )}

            {woman?.barangay_name && (
              <span>
                Barangay:{" "}
                <strong className="text-gray-700">{woman.barangay_name}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Visit counts */}

        <div className="hidden shrink-0 items-center gap-2 sm:flex">
          <div className="rounded-lg bg-blue-50 px-3 py-2 text-center">
            <p className="text-xs text-blue-600">ANC</p>

            <p className="font-bold text-blue-800">{ancCount}</p>
          </div>

          <div className="rounded-lg bg-purple-50 px-3 py-2 text-center">
            <p className="text-xs text-purple-600">Home</p>

            <p className="font-bold text-purple-800">{homeVisitCount}</p>
          </div>
        </div>

        {/* Expand */}

        <div className="mt-2 shrink-0">
          {expanded ? (
            <ChevronUp className="h-5 w-5 text-gray-400" />
          ) : (
            <ChevronDown className="h-5 w-5 text-gray-400" />
          )}
        </div>
      </button>

      {/* Expanded content */}

      {expanded && (
        <div className="border-t border-gray-200 bg-gray-50/60 p-5">
          <div className="space-y-6">
            {/* =================================================
                IDENTIFICATION
            ================================================= */}

            <section>
              <SectionTitle
                icon={UserRound}
                title="Pregnancy Identification"
                description="Basic information identifying this pregnancy record."
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem
                  icon={UserRound}
                  label="Pregnant Woman"
                  value={woman?.name}
                />

                <InfoItem
                  icon={FileCheck2}
                  label="Pregnancy ID"
                  value={woman?.pregnant_woman_id}
                />

                <InfoItem
                  icon={ClipboardCheck}
                  label="Family Record No."
                  value={pregnancy.family_record_no || woman?.family_record_no}
                />
                <InfoItem
                  icon={UserRound}
                  label="Age"
                  value={
                    woman?.age !== undefined &&
                    woman?.age !== null &&
                    woman?.age !== "-"
                      ? `${woman.age} years old`
                      : "—"
                  }
                />
                <InfoItem
                  icon={Home}
                  label="Household Code"
                  value={woman?.household_code}
                />
                <InfoItem
                  icon={UserRound}
                  label="Household Head"
                  value={woman?.household_head}
                />

                <InfoItem
                  icon={MapPin}
                  label="Barangay"
                  value={woman?.barangay_name}
                />

                <InfoItem
                  icon={MapPin}
                  label="Purok / Sitio"
                  value={woman?.local_area_name}
                />
              </div>
            </section>

            {/* =================================================
                PREGNANCY DATES
            ================================================= */}

            <section>
              <SectionTitle icon={CalendarDays} title="Pregnancy Dates" />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <InfoItem
                  icon={CalendarDays}
                  label="Registration Date"
                  value={formatDate(
                    pregnancy.date_of_registration ||
                      woman?.date_of_registration,
                  )}
                />

                <InfoItem
                  icon={CalendarDays}
                  label="LMP"
                  value={formatDate(pregnancy.lmp || woman?.lmp)}
                />

                <InfoItem
                  icon={CalendarDays}
                  label="EDC / EDD"
                  value={formatDate(
                    pregnancy.edc || pregnancy.edd || woman?.edc,
                  )}
                />

                <InfoItem
                  icon={CalendarDays}
                  label="Gravida"
                  value={pregnancy.gravida}
                />
                <InfoItem
                  icon={CalendarDays}
                  label="Para"
                  value={pregnancy.para}
                />
                <InfoItem
                  icon={UserRound}
                  label="Civil Status"
                  value={pregnancy.civil_status}
                />
                <InfoItem
                  icon={UserRound}
                  label="Husband / Partner"
                  value={pregnancy.husband_name}
                />
                <InfoItem
                  icon={HeartPulse}
                  label="Blood Type"
                  value={pregnancy.blood_type}
                />
                <InfoItem
                  icon={ClipboardList}
                  label="PhilHealth No."
                  value={pregnancy.philhealth_no}
                />
                <InfoItem
                  icon={Home}
                  label="Facility"
                  value={pregnancy.facility_name}
                />
                <InfoItem
                  icon={ClipboardCheck}
                  label="MC Book No."
                  value={pregnancy.mc_book_number || "—"}
                />
              </div>
            </section>

            {/* =================================================
                ANC / HOME VISITS
            ================================================= */}

            <section>
              <SectionTitle
                icon={HeartPulse}
                title="Pregnancy Monitoring"
                description="Monitoring information included in the BHW monthly report."
              />

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
                  <p className="text-xs font-medium text-blue-600">
                    ANC Visits
                  </p>

                  <p className="mt-1 text-2xl font-bold text-blue-800">
                    {ancCount}
                  </p>
                </div>

                <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
                  <p className="text-xs font-medium text-purple-600">
                    Home Visits
                  </p>

                  <p className="mt-1 text-2xl font-bold text-purple-800">
                    {homeVisitCount}
                  </p>
                </div>

                <div className="rounded-xl border border-green-200 bg-green-50 p-4">
                  <p className="text-xs font-medium text-green-600">
                    Birth Plan
                  </p>

                  <p className="mt-1 text-sm font-bold text-green-800">
                    {woman?.birth_plan ? "Accomplished" : "Not recorded"}
                  </p>
                </div>

                <div className="rounded-xl border border-orange-200 bg-orange-50 p-4">
                  <p className="text-xs font-medium text-orange-600">
                    Status / Outcome
                  </p>

                  <p className="mt-1 text-sm font-bold text-orange-800">
                    {pregnancy.status ||
                      pregnancyOutcome.pregnancy_outcome ||
                      woman?.outcome ||
                      "Ongoing"}
                  </p>
                </div>
              </div>
              {Array.isArray(ancVisits) &&
                ancVisits.some((visit) =>
                  String(visit?.birth_plan || "").trim(),
                ) && (
                  <div className="mt-3 rounded-lg border border-green-200 bg-green-50 p-3">
                    <p className="text-xs font-semibold text-green-800">
                      Birth Plan Details
                    </p>
                    {ancVisits
                      .filter((visit) => String(visit?.birth_plan || "").trim())
                      .map((visit, index) => (
                        <p
                          key={`birth-plan-${visit.id || index}`}
                          className="mt-1 whitespace-pre-wrap text-sm text-green-900"
                        >
                          {visit.birth_plan}
                        </p>
                      ))}
                  </div>
                )}
            </section>

            {/* =================================================
                DELIVERY
            ================================================= */}

            {(pregnancyOutcome.place_of_delivery ||
              pregnancyOutcome.date_of_delivery ||
              pregnancyOutcome.pregnancy_outcome ||
              pregnancyOutcome.birth_status ||
              pregnancyOutcome.attended_by ||
              woman?.place_of_delivery ||
              woman?.date_of_delivery ||
              woman?.attended_by) && (
              <section>
                <SectionTitle
                  icon={Baby}
                  title="Delivery Information"
                  description="Delivery and pregnancy outcome details captured in the submitted report."
                />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <InfoItem
                    icon={Home}
                    label="Place of Delivery"
                    value={
                      pregnancyOutcome.place_of_delivery ||
                      woman?.place_of_delivery
                    }
                  />

                  <InfoItem
                    icon={CalendarDays}
                    label="Date of Delivery"
                    value={formatDate(
                      pregnancyOutcome.date_of_delivery ||
                        woman?.date_of_delivery,
                    )}
                  />

                  <InfoItem
                    icon={Stethoscope}
                    label="Attended By"
                    value={pregnancyOutcome.attended_by || woman?.attended_by}
                  />

                  <InfoItem
                    icon={Baby}
                    label="Pregnancy Outcome"
                    value={
                      pregnancyOutcome.pregnancy_outcome ||
                      woman?.pregnancy_outcome
                    }
                  />

                  <InfoItem
                    icon={Baby}
                    label="Birth Status"
                    value={pregnancyOutcome.birth_status || woman?.birth_status}
                  />
                </div>
              </section>
            )}

            {/* =================================================
                MONITORING AND FOLLOW-UP
            ================================================= */}

            {woman?.monitoring && (
              <section>
                <SectionTitle
                  icon={HeartPulse}
                  title="Monitoring & Follow-up"
                  description="Monitoring indicators saved in the BHW's submitted report snapshot. These are follow-up prompts, not a clinical diagnosis."
                />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <InfoItem
                    icon={HeartPulse}
                    label="Recorded Pregnancy Status"
                    value={woman.monitoring.pregnancy_status || "Not recorded"}
                  />
                  <InfoItem
                    icon={CalendarDays}
                    label="Next Home Visit"
                    value={formatDate(woman.monitoring.next_home_visit_date)}
                  />
                  <InfoItem
                    icon={AlertCircle}
                    label="Urgent / High Referrals Open"
                    value={Number(woman.monitoring.urgent_open_referrals || 0)}
                  />
                  <InfoItem
                    label="Flagged High Risk"
                    value={formatBoolean(woman.monitoring.flagged_high_risk)}
                  />
                  <InfoItem
                    label="Marked for Review"
                    value={formatBoolean(woman.monitoring.flagged_for_review)}
                  />
                  <InfoItem
                    label="Potentially Overdue Home Follow-up"
                    value={formatBoolean(
                      woman.monitoring.overdue_home_followup,
                    )}
                  />
                  <InfoItem
                    label="No ANC Recorded This Month"
                    value={formatBoolean(
                      woman.monitoring.no_anc_record_this_month,
                    )}
                  />
                </div>

                {Array.isArray(woman.monitoring.flags) &&
                  woman.monitoring.flags.length > 0 && (
                    <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50 p-4">
                      <p className="text-sm font-semibold text-orange-900">
                        Monitoring Flags
                      </p>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-orange-800">
                        {woman.monitoring.flags.map((flag, flagIndex) => (
                          <li
                            key={`${woman.pregnant_woman_id}-flag-${flagIndex}`}
                          >
                            {flag}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                {woman.monitoring.no_anc_record_this_month && (
                  <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
                    “No ANC recorded this month” means no ANC visit appears in
                    this report snapshot for the reporting month. It does not
                    independently confirm that a scheduled appointment was
                    missed.
                  </p>
                )}
              </section>
            )}

            {/* =================================================
                HOME VISIT DETAILS
            ================================================= */}

            {Array.isArray(woman?.monthly_home_visits) &&
              woman.monthly_home_visits.length > 0 && (
                <section>
                  <SectionTitle
                    icon={Home}
                    title="Home Visit Details"
                    description="BHW home visits recorded during this reporting month."
                  />
                  <div className="space-y-3">
                    {woman.monthly_home_visits.map((visit, visitIndex) => (
                      <div
                        key={
                          visit.id ||
                          `${woman.pregnant_woman_id}-home-${visitIndex}`
                        }
                        className="rounded-lg border border-gray-200 bg-white p-4"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <InfoItem
                            icon={CalendarDays}
                            label="Visit Date"
                            value={formatDate(visit.visit_date)}
                          />
                          <InfoItem
                            label="Visit Type / Purpose"
                            value={
                              visit.visit_type ||
                              visit.purpose ||
                              visit.visit_purpose
                            }
                          />
                          <InfoItem
                            label="Follow-up Needed"
                            value={formatBoolean(visit.follow_up_needed)}
                          />
                          <InfoItem
                            icon={CalendarDays}
                            label="Next Visit Date"
                            value={formatDate(visit.next_visit_date)}
                          />
                          <InfoItem
                            label="Notes / Findings"
                            value={
                              visit.notes || visit.findings || visit.remarks
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

            {/* =================================================
                REFERRAL DETAILS
            ================================================= */}

            {Array.isArray(woman?.monthly_referrals) &&
              woman.monthly_referrals.length > 0 && (
                <section>
                  <SectionTitle
                    icon={AlertCircle}
                    title="Referral Details"
                    description="Pregnancy referrals recorded during this reporting month."
                  />
                  <div className="space-y-3">
                    {woman.monthly_referrals.map((referral, referralIndex) => (
                      <div
                        key={
                          referral.id ||
                          `${woman.pregnant_woman_id}-referral-${referralIndex}`
                        }
                        className="rounded-lg border border-gray-200 bg-white p-4"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <InfoItem
                            icon={CalendarDays}
                            label="Referral Date"
                            value={formatDate(referral.referral_date)}
                          />
                          <InfoItem
                            label="Reason"
                            value={referral.reason || referral.referral_reason}
                          />
                          <InfoItem
                            label="Facility / Referred To"
                            value={
                              referral.referred_to ||
                              referral.facility_name ||
                              referral.referral_facility
                            }
                          />
                          <InfoItem label="Urgency" value={referral.urgency} />
                          <InfoItem label="Status" value={referral.status} />
                          <InfoItem
                            label="Notes"
                            value={referral.notes || referral.remarks}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

            {/* =================================================
                ANC DETAILS IF INCLUDED IN SNAPSHOT
            ================================================= */}

            {Array.isArray(ancVisits) && ancVisits.length > 0 && (
              <section>
                <SectionTitle
                  icon={Stethoscope}
                  title="ANC Visit Details"
                  description="ANC visits included in the submitted report snapshot."
                />

                <div className="space-y-3">
                  {ancVisits.map((visit, visitIndex) => (
                    <div
                      key={
                        visit.id ||
                        `${woman.pregnant_woman_id}-anc-${visitIndex}`
                      }
                      className="rounded-lg border border-gray-200 bg-white p-4"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold text-gray-900">
                            ANC Visit #{visit.visit_number || visitIndex + 1}
                          </p>

                          <p className="text-sm text-gray-500">
                            {formatDate(visit.visit_date)}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {visit.gestational_age_weeks !== undefined &&
                            visit.gestational_age_weeks !== null && (
                              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
                                GA: {visit.gestational_age_weeks} weeks
                              </span>
                            )}

                          {visit.fetal_heart_rate !== undefined &&
                            visit.fetal_heart_rate !== null && (
                              <span className="rounded-full bg-pink-50 px-2.5 py-1 text-xs font-medium text-pink-700">
                                FHR: {visit.fetal_heart_rate} bpm
                              </span>
                            )}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <InfoItem
                          label="BP"
                          value={
                            visit.systolic_bp && visit.diastolic_bp
                              ? `${visit.systolic_bp}/${visit.diastolic_bp}`
                              : "—"
                          }
                        />

                        <InfoItem
                          label="Weight"
                          value={
                            visit.weight_kg ? `${visit.weight_kg} kg` : "—"
                          }
                        />

                        <InfoItem
                          label="Fundal Height"
                          value={
                            visit.fundal_height_cm
                              ? `${visit.fundal_height_cm} cm`
                              : "—"
                          }
                        />

                        <InfoItem
                          label="Temperature"
                          value={
                            visit.temperature ? `${visit.temperature} °C` : "—"
                          }
                        />
                      </div>

                      {(visit.overall_assessment ||
                        visit.management_advice ||
                        visit.concerns) && (
                        <div className="mt-3 space-y-2">
                          {visit.overall_assessment && (
                            <div className="rounded-lg bg-gray-50 p-3">
                              <p className="text-xs font-semibold text-gray-500">
                                Assessment
                              </p>

                              <p className="mt-1 text-sm text-gray-700">
                                {visit.overall_assessment}
                              </p>
                            </div>
                          )}

                          {visit.management_advice && (
                            <div className="rounded-lg bg-gray-50 p-3">
                              <p className="text-xs font-semibold text-gray-500">
                                Management / Advice
                              </p>

                              <p className="mt-1 text-sm text-gray-700">
                                {visit.management_advice}
                              </p>
                            </div>
                          )}

                          {visit.concerns && (
                            <div className="rounded-lg bg-gray-50 p-3">
                              <p className="text-xs font-semibold text-gray-500">
                                Concerns
                              </p>

                              <p className="mt-1 text-sm text-gray-700">
                                {visit.concerns}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* =================================================
                MOBILE COUNTS
            ================================================= */}

            <div className="grid grid-cols-2 gap-3 sm:hidden">
              <div className="rounded-lg bg-blue-50 p-3">
                <p className="text-xs text-blue-600">ANC Visits</p>

                <p className="mt-1 text-xl font-bold text-blue-800">
                  {ancCount}
                </p>
              </div>

              <div className="rounded-lg bg-purple-50 p-3">
                <p className="text-xs text-purple-600">Home Visits</p>

                <p className="mt-1 text-xl font-bold text-purple-800">
                  {homeVisitCount}
                </p>
              </div>
            </div>

            {/* Snapshot note */}

            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <div className="flex gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />

                <div>
                  <p className="font-semibold text-blue-900">
                    Submitted report snapshot
                  </p>

                  <p className="mt-1 text-sm leading-6 text-blue-800">
                    The information shown here comes from the report snapshot
                    submitted by the BHW. This allows the Midwife to review
                    exactly what was submitted for this reporting period.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NewbornTrackingReview({ data }) {
  const summary = data?.summary || {};
  const records = Array.isArray(data?.records) ? data.records : [];

  const summaryItems = [
    ["Newborns with monthly activity", summary.newborns_with_activity],
    ["Newborn screening recorded", summary.newborn_screening_done],
    ["Exclusive breastfeeding", summary.exclusive_breastfeeding],
    ["Home visits recorded", summary.home_visits_recorded],
    ["Immunization records", summary.immunization_records],
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {summaryItems.map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-gray-200 bg-white p-4"
          >
            <p className="text-xs text-gray-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {Number(value) || 0}
            </p>
          </div>
        ))}
      </div>

      {records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <Baby className="mx-auto h-8 w-8 text-gray-400" />
          <p className="mt-2 font-medium text-gray-800">
            No newborn or child tracking records in this report
          </p>
          <p className="mt-1 text-sm text-gray-500">
            The submitted BHW report snapshot does not contain newborn tracking
            or child immunization activity for this reporting period.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {records.map((record, index) => (
            <article
              key={
                record.child_health_record_id || record.id || `newborn-${index}`
              }
              className="overflow-hidden rounded-xl border border-gray-200 bg-white"
            >
              <div className="grid grid-cols-1 gap-3 bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <InfoItem icon={Baby} label="Child" value={record.child_name} />
                <InfoItem
                  icon={UserRound}
                  label="Mother"
                  value={record.mother_name}
                />
                <InfoItem
                  icon={CalendarDays}
                  label="Birth Date / Sex"
                  value={`${formatDate(record.child_birth_date)} / ${record.child_sex || "—"}`}
                />
                <InfoItem
                  icon={Home}
                  label="Household / Area"
                  value={
                    [
                      record.household_code,
                      record.local_area_name,
                      record.barangay_name,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"
                  }
                />
              </div>

              <div className="space-y-4 p-4">
                <section>
                  <SectionTitle
                    icon={Baby}
                    title="Delivery & Newborn Information"
                    description="Details included in the BHW's submitted report snapshot."
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                      value={record.birth_weight_kg ?? "—"}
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
                        record.exclusive_breastfeeding
                          ? "Yes"
                          : "Not recorded / No"
                      }
                    />
                    <InfoItem
                      label="Family Planning Method"
                      value={record.family_planning_method}
                    />
                    <InfoItem label="Remarks" value={record.remarks} />
                  </div>
                </section>

                <section>
                  <SectionTitle
                    icon={Home}
                    title="Newborn Home Visits"
                    description="Recorded follow-up dates for the newborn."
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <InfoItem
                      label="Within 24 Hours"
                      value={formatDate(record.home_visit_24hrs_date)}
                    />
                    <InfoItem
                      label="Within 1 Week"
                      value={formatDate(record.home_visit_1week_date)}
                    />
                    <InfoItem
                      label="Within 2–3 Weeks"
                      value={formatDate(record.home_visit_2_3weeks_date)}
                    />
                    <InfoItem
                      label="Within 4–6 Weeks"
                      value={formatDate(record.home_visit_4_6weeks_date)}
                    />
                  </div>
                </section>

                <section>
                  <SectionTitle
                    icon={ClipboardCheck}
                    title="Child Immunization This Month"
                    description="Vaccinations included in the submitted monthly snapshot."
                  />
                  {(record.monthly_immunizations || []).length === 0 ? (
                    <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">
                      No immunization record was included for this month.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-gray-200">
                      <table className="min-w-full text-sm">
                        <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-3">Vaccination Date</th>
                            <th className="px-3 py-3">Vaccine</th>
                            <th className="px-3 py-3">Dose</th>
                            <th className="px-3 py-3">Facility</th>
                            <th className="px-3 py-3">Next Vaccine</th>
                            <th className="px-3 py-3">Next Visit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {record.monthly_immunizations.map(
                            (vaccine, vaccineIndex) => (
                              <tr
                                key={
                                  vaccine.id ||
                                  `${record.child_health_record_id}-vaccine-${vaccineIndex}`
                                }
                              >
                                <td className="px-3 py-3">
                                  {formatDate(vaccine.vaccination_date)}
                                </td>
                                <td className="px-3 py-3">
                                  {vaccine.vaccine_name || "—"}
                                </td>
                                <td className="px-3 py-3">
                                  {vaccine.dose || "—"}
                                </td>
                                <td className="px-3 py-3">
                                  {vaccine.facility || "—"}
                                </td>
                                <td className="px-3 py-3">
                                  {vaccine.next_vaccine_name || "—"}
                                </td>
                                <td className="px-3 py-3">
                                  {formatDate(vaccine.next_visit_date)}
                                </td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            </article>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-500">
        This section displays the newborn_tracking data saved in the BHW's
        submitted report snapshot. It does not query or modify the child's live
        clinical record.
      </p>
    </div>
  );
}

/* ============================================================
   MAIN PAGE
============================================================ */

export default function MidwifeMonthlyReportDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [report, setReport] = useState(null);
  const [bhw, setBhw] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [error, setError] = useState("");

  const [showReturnModal, setShowReturnModal] = useState(false);

  const [reviewNotes, setReviewNotes] = useState("");

  const [currentUser, setCurrentUser] = useState(null);

  // Audit metadata only: never copy report_data, pregnancy details, or notes.
  // Browser-side logs are best-effort; a trusted backend is needed for
  // tamper-resistant audit records and verified actor identity.
  async function recordAudit(
    action,
    status = "success",
    extra = {},
    sourceReport = report,
  ) {
    let actorId = currentUser?.id ?? null;
    if (!actorId) {
      try {
        actorId =
          JSON.parse(localStorage.getItem("user") || "null")?.id ?? null;
      } catch {
        actorId = null;
      }
    }

    try {
      const { error: auditError } = await supabase
        .from("it_audit_logs")
        .insert({
          actor_id: actorId,
          action,
          entity_type: "bhw_monthly_reports",
          entity_id: String(sourceReport?.id ?? id),
          status,
          details: {
            module: "Midwife BHW Monthly Reports",
            bhw_id: sourceReport?.bhw_id ?? null,
            reporting_month: sourceReport?.month ?? null,
            reporting_year: sourceReport?.year ?? null,
            ...extra,
          },
        });

      if (auditError) {
        console.error(
          "Unable to save BHW monthly report audit event:",
          auditError,
        );
        return false;
      }
      return true;
    } catch (auditException) {
      console.error("BHW audit request failed:", auditException);
      return false;
    }
  }

  /* ==========================================================
     CURRENT USER
  ========================================================== */

  useEffect(() => {
    try {
      const storedUser = localStorage.getItem("user");

      if (storedUser) {
        setCurrentUser(JSON.parse(storedUser));
      }
    } catch (err) {
      console.error("Unable to read current user:", err);
    }
  }, []);

  /* ==========================================================
     LOAD REPORT
  ========================================================== */

  useEffect(() => {
    if (id) {
      fetchReport();
    }
  }, [id]);

  async function fetchReport() {
    try {
      setLoading(true);
      setError("");

      /* ------------------------------------------------------
         Get report
      ------------------------------------------------------ */

      const { data: reportData, error: reportError } = await supabase
        .from("bhw_monthly_reports")
        .select(
          `
          id,
          bhw_id,
          month,
          year,
          status,
          report_data,
          submitted_at,
          updated_at
        `,
        )
        .eq("id", id)
        .single();

      if (reportError) {
        throw reportError;
      }

      if (!reportData) {
        throw new Error("Monthly report could not be found.");
      }

      setReport(reportData);
      // Log only after the requested report has been successfully retrieved.
      // React StrictMode may trigger duplicate view events in development.
      await recordAudit("bhw_monthly_report_viewed", "success", {}, reportData);

      /* ------------------------------------------------------
         Get BHW
      ------------------------------------------------------ */

      if (reportData.bhw_id) {
        const { data: bhwData, error: bhwError } = await supabase
          .from("users")
          .select(
            `
            id,
            first_name,
            middle_name,
            last_name,
            username,
            role,
            barangay_id,
            district_id
          `,
          )
          .eq("id", reportData.bhw_id)
          .single();

        if (bhwError) {
          console.error("Unable to load BHW:", bhwError);
        } else {
          setBhw(bhwData);
        }
      }
    } catch (err) {
      console.error("Error loading monthly report:", err);

      setError(err?.message || "Unable to load the monthly pregnancy report.");
    } finally {
      setLoading(false);
    }
  }

  /* ==========================================================
     REPORT DATA
  ========================================================== */

  const reportData = report?.report_data || {};

  const pregnantWomen = Array.isArray(reportData.pregnant_women)
    ? reportData.pregnant_women
    : [];

  const pregnancyTracking = reportData.pregnancy_tracking || {};

  const totalPregnantWomen =
    Number(pregnancyTracking.total) || pregnantWomen.length || 0;

  const newPregnancies = Number(pregnancyTracking.new) || 0;

  const previousPregnancies = Number(pregnancyTracking.last_month) || 0;

  const homeVisitsCompleted =
    Number(pregnancyTracking.completed_home_visits) || 0;

  const monitoringSummary = reportData.monitoring_summary || {};
  const deliveriesSummary = reportData.deliveries || {};
  const newbornTrackingData = reportData.newborn_tracking || {};

  /* ==========================================================
     SORT WOMEN
  ========================================================== */

  const sortedPregnantWomen = useMemo(() => {
    return [...pregnantWomen].sort((a, b) => {
      const nameA = String(a?.name || "").toLowerCase();
      const nameB = String(b?.name || "").toLowerCase();

      return nameA.localeCompare(nameB);
    });
  }, [pregnantWomen]);

  /* ==========================================================
     DOWNLOAD THE SUBMITTED BHW REPORT AS PDF
  ========================================================== */

  async function handleDownloadPdf() {
    if (!report?.report_data) {
      setError("The report data is unavailable for PDF export.");
      return;
    }

    if (!bhw?.id) {
      setError(
        "The submitting BHW could not be loaded. Please refresh the report.",
      );
      return;
    }

    try {
      setDownloadingPdf(true);
      setError("");

      // The shared PDF generator looks up active area assignments,
      // district, and household count using this BHW's ID.
      await downloadBhwMonthlyReportPdf({
        report: report.report_data,
        user: bhw,
        month: Number(report.month),
        year: Number(report.year),
      });
      const audited = await recordAudit("bhw_monthly_report_pdf_downloaded");
      if (!audited) {
        setError(
          "PDF generated, but audit logging failed. Please notify your administrator.",
        );
      }
    } catch (err) {
      await recordAudit("bhw_monthly_report_pdf_download_failed", "failed", {
        error_code: err?.code ?? null,
      });
      console.error("Unable to download BHW monthly report PDF:", err);
      setError(err?.message || "Unable to generate the monthly report PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  /* ==========================================================
     ACCEPT REPORT
  ========================================================== */

  async function handleAcceptReport() {
    if (!report) return;

    const confirmed = window.confirm(
      "Are you sure you want to mark this monthly pregnancy report as reviewed?",
    );

    if (!confirmed) {
      return;
    }

    try {
      setSaving(true);
      setError("");

      const reviewerId = currentUser?.id || null;

      /*
       * IMPORTANT:
       * This assumes the following columns exist:
       *
       * reviewed_by
       * reviewed_at
       * review_notes
       */

      const updateData = {
        status: "reviewed",
        reviewed_by: reviewerId,
        reviewed_at: new Date().toISOString(),
        review_notes: reviewNotes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const { data, error: updateError } = await supabase
        .from("bhw_monthly_reports")
        .update(updateData)
        .eq("id", report.id)
        .eq("status", "submitted")
        .select()
        .single();

      if (updateError) {
        throw updateError;
      }

      setReport(data);
      const audited = await recordAudit(
        "bhw_monthly_report_reviewed",
        "success",
        {
          previous_status: report.status,
          new_status: data.status,
          review_notes_provided: Boolean(reviewNotes.trim()),
        },
        data,
      );

      alert(
        audited
          ? "Monthly pregnancy report has been marked as reviewed."
          : "Report reviewed successfully, but audit logging failed. Please notify your administrator.",
      );

      navigate("/dashboard/midwife/monthly-reports");
    } catch (err) {
      console.error("Error accepting report:", err);
      await recordAudit("bhw_monthly_report_review_failed", "failed", {
        attempted_status: "reviewed",
        error_code: err?.code ?? null,
      });
      setError(err?.message || "Unable to mark the report as reviewed.");
    } finally {
      setSaving(false);
    }
  }

  /* ==========================================================
     RETURN REPORT
  ========================================================== */

  async function handleReturnReport() {
    if (!report) return;

    if (!reviewNotes.trim()) {
      setError(
        "Please provide a reason or review note before returning the report.",
      );

      return;
    }

    try {
      setSaving(true);
      setError("");

      const reviewerId = currentUser?.id || null;

      const updateData = {
        status: "returned",
        reviewed_by: reviewerId,
        reviewed_at: new Date().toISOString(),
        review_notes: reviewNotes.trim(),
        returned_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { data, error: updateError } = await supabase
        .from("bhw_monthly_reports")
        .update(updateData)
        .eq("id", report.id)
        .eq("status", "submitted")
        .select()
        .single();

      if (updateError) {
        throw updateError;
      }

      setReport(data);
      setShowReturnModal(false);
      const audited = await recordAudit(
        "bhw_monthly_report_returned",
        "success",
        {
          previous_status: report.status,
          new_status: data.status,
          review_notes_provided: true,
        },
        data,
      );

      alert(
        audited
          ? "Monthly pregnancy report has been returned to the BHW."
          : "Report returned successfully, but audit logging failed. Please notify your administrator.",
      );

      navigate("/dashboard/midwife/monthly-reports");
    } catch (err) {
      console.error("Error returning report:", err);
      await recordAudit("bhw_monthly_report_return_failed", "failed", {
        attempted_status: "returned",
        error_code: err?.code ?? null,
      });
      setError(err?.message || "Unable to return the report.");
    } finally {
      setSaving(false);
    }
  }

  /* ==========================================================
     LOADING
  ========================================================== */

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />

            <p className="text-sm text-gray-500">
              Loading monthly pregnancy report...
            </p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  /* ==========================================================
     ERROR / NOT FOUND
  ========================================================== */

  if (!report) {
    return (
      <DashboardLayout>
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => navigate("/dashboard/midwife/monthly-reports")}
            className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Monthly Reports
          </button>

          <div className="rounded-xl border border-red-200 bg-red-50 p-6">
            <div className="flex gap-3">
              <AlertCircle className="h-6 w-6 shrink-0 text-red-600" />

              <div>
                <h2 className="font-semibold text-red-900">Report not found</h2>

                <p className="mt-1 text-sm text-red-700">
                  {error || "The requested monthly report could not be found."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const statusConfig = getStatusConfig(report.status);

  const StatusIcon = statusConfig.icon;

  const isSubmitted = report.status === "submitted";

  /* ==========================================================
     PAGE
  ========================================================== */

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* ====================================================
            BACK
        ===================================================== */}

        <button
          type="button"
          onClick={() => navigate("/dashboard/midwife/monthly-reports")}
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 transition hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Monthly Reports
        </button>

        {/* ====================================================
            ERROR
        ===================================================== */}

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />

            <div className="flex-1">
              <p className="font-semibold">Unable to complete action</p>

              <p className="mt-1 text-sm">{error}</p>
            </div>

            <button
              type="button"
              onClick={() => setError("")}
              className="text-red-500 hover:text-red-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ====================================================
            HEADER
        ===================================================== */}

        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-200 p-5 sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-100">
                  <FileCheck2 className="h-6 w-6 text-blue-600" />
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">
                      Monthly Pregnancy Report
                    </h1>

                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusConfig.className}`}
                    >
                      <StatusIcon className="h-3.5 w-3.5" />

                      {statusConfig.label}
                    </span>
                  </div>

                  <p className="mt-1 text-gray-500">
                    {formatMonthYear(report.month, report.year)}
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    Report ID: {report.id}
                  </p>
                </div>
              </div>

              {/* PDF export and submitting BHW */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf || saving || !bhw?.id}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {downloadingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {downloadingPdf ? "Generating PDF..." : "Download PDF"}
                </button>

                <div className="flex items-center gap-3 rounded-xl bg-gray-50 p-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100">
                    <UserRound className="h-5 w-5 text-orange-600" />
                  </div>

                  <div>
                    <p className="text-xs text-gray-500">Submitted by</p>

                    <p className="font-semibold text-gray-900">
                      {getFullName(bhw)}
                    </p>

                    <p className="text-xs text-gray-500">
                      {bhw?.username || "Barangay Health Worker"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ==================================================
              REPORT METADATA
          =================================================== */}

          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <InfoItem
              icon={CalendarDays}
              label="Reporting Period"
              value={formatMonthYear(report.month, report.year)}
            />

            <InfoItem
              icon={Clock3}
              label="Submitted"
              value={formatDate(report.submitted_at)}
            />

            <InfoItem
              icon={Users}
              label="Pregnant Women"
              value={totalPregnantWomen}
            />

            <InfoItem
              icon={HeartPulse}
              label="New Pregnancies"
              value={newPregnancies}
            />
          </div>
        </div>

        {/* ====================================================
            SUMMARY
        ===================================================== */}

        <div>
          <SectionTitle
            icon={ClipboardCheck}
            title="Pregnancy Summary"
            description="Summary of pregnancy activities and monitoring totals reported by the BHW for this month."
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-5">
              <p className="text-sm text-blue-700">
                Registered Previous / Last Month
              </p>

              <p className="mt-2 text-3xl font-bold text-blue-900">
                {previousPregnancies}
              </p>
            </div>

            <div className="rounded-xl border border-pink-200 bg-pink-50 p-5">
              <p className="text-sm text-pink-700">New This Month</p>

              <p className="mt-2 text-3xl font-bold text-pink-900">
                {newPregnancies}
              </p>
            </div>

            <div className="rounded-xl border border-purple-200 bg-purple-50 p-5">
              <p className="text-sm text-purple-700">Total Pregnant Women</p>

              <p className="mt-2 text-3xl font-bold text-purple-900">
                {totalPregnantWomen}
              </p>
            </div>

            <div className="rounded-xl border border-green-200 bg-green-50 p-5">
              <p className="text-sm text-green-700">Completed Home Visits</p>

              <p className="mt-2 text-3xl font-bold text-green-900">
                {homeVisitsCompleted}
              </p>
            </div>
          </div>
        </div>

        {/* ====================================================
            MONITORING & FOLLOW-UP SUMMARY
        ===================================================== */}

        <div>
          <SectionTitle
            icon={HeartPulse}
            title="Monitoring & Follow-up Summary"
            description="Counts captured in the BHW's submitted report for the selected reporting period."
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                label: "High Risk / Flagged",
                value: monitoringSummary.high_risk_or_flagged,
                color: "red",
              },
              {
                label: "Marked for Review",
                value: monitoringSummary.for_review,
                color: "orange",
              },
              {
                label: "Potentially Overdue Home Follow-ups",
                value: monitoringSummary.overdue_home_followups,
                color: "amber",
              },
              {
                label: "No ANC Recorded This Month",
                value: monitoringSummary.no_anc_record_this_month,
                color: "blue",
              },
              {
                label: "Urgent / High Open Referrals",
                value: monitoringSummary.urgent_open_referrals,
                color: "purple",
              },
              {
                label: "No Upcoming Home Visit",
                value: monitoringSummary.without_upcoming_home_visit,
                color: "gray",
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-gray-200 bg-white p-4"
              >
                <p className="text-sm text-gray-600">{item.label}</p>
                <p className="mt-2 text-2xl font-bold text-gray-900">
                  {Number(item.value) || 0}
                </p>
              </div>
            ))}
          </div>

          <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
            A lack of ANC records in this snapshot does not by itself prove a
            missed appointment. Confirm the woman's actual schedule before
            treating it as a missed checkup.
          </p>
        </div>

        {/* ====================================================
            DELIVERY SUMMARY
        ===================================================== */}

        <div>
          <SectionTitle
            icon={Baby}
            title="Delivery Summary"
            description="Delivery totals calculated and saved with the submitted monthly report."
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <InfoItem
              icon={Baby}
              label="Total Deliveries"
              value={Number(deliveriesSummary.total) || 0}
            />
            <InfoItem
              icon={Home}
              label="Health Facility Deliveries"
              value={Number(deliveriesSummary.at_health_facility) || 0}
            />
            <InfoItem
              icon={Home}
              label="Home Deliveries"
              value={Number(deliveriesSummary.home_delivery) || 0}
            />
            <InfoItem
              icon={Users}
              label="Delivered with 4+ Home Visits"
              value={Number(deliveriesSummary.with_completed_4_hv) || 0}
            />
            <InfoItem
              icon={ClipboardCheck}
              label="PNV4"
              value={Number(deliveriesSummary.with_pnv4) || 0}
            />
          </div>
        </div>

        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <SectionTitle
            icon={HeartPulse}
            title="Maternal Postpartum Monitoring Summary"
            description="Supplementary indicators saved in the submitted BHW report."
          />
          {reportData.maternal_postpartum_indicators &&
          typeof reportData.maternal_postpartum_indicators === "object" ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["mothers_monitored", "Mothers monitored"],
                  ["total_visits", "Total postpartum visits"],
                  ["reviewed_visits", "Reviewed visits"],
                  ["pending_visits", "Pending review"],
                  ["returned_visits", "Returned visits"],
                  ["scheduled_followups", "Mothers with scheduled follow-ups"],
                  ["overdue_followups", "Mothers with overdue follow-ups"],
                ].map(([key, label]) => (
                  <InfoItem
                    key={key}
                    label={label}
                    value={
                      reportData.maternal_postpartum_indicators[key] ??
                      "Not recorded"
                    }
                  />
                ))}
              </div>
              <p className="mt-3 text-xs text-gray-500">
                Follow-up cutoff:{" "}
                {formatDate(reportData.maternal_postpartum_indicators.cutoff)}.
                Review statuses reflect report generation. Counts cover this
                BHW's recorded visits in areas assigned at generation.
              </p>
              <p className="mt-2 text-xs text-gray-500">
                Reviewing this monthly report does not change individual
                postpartum visit review statuses.
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-500">
              Postpartum monitoring statistics were not included in this report.
            </p>
          )}
        </section>

        {/* ====================================================
            POSTPARTUM & NEWBORN / CHILD TRACKING
        ===================================================== */}

        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <SectionTitle
            icon={Baby}
            title="Postpartum & Newborn / Child Tracking"
            description="Newborn tracking and child immunization details submitted by the BHW for this reporting period."
          />
          <NewbornTrackingReview data={newbornTrackingData} />
        </section>

        {/* ====================================================
            OTHER BHW REPORT INDICATORS
        ===================================================== */}
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <SectionTitle
            icon={ClipboardList}
            title="Other BHW Report Indicators"
            description="Additional totals and activities from the submitted BHW report snapshot."
          />
          <div className="space-y-5">
            {reportData.family_planning && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-gray-800">
                  Family Planning
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {["new_acceptors", "dropouts", "current_users"].map(
                    (group) => (
                      <div
                        key={group}
                        className="rounded-lg border border-gray-200 p-3"
                      >
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                          {group.replace(/_/g, " ")}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {Object.entries(
                            reportData.family_planning[group] || {},
                          ).map(([key, value]) => (
                            <InfoItem
                              key={`${group}-${key}`}
                              label={key.toUpperCase()}
                              value={value ?? "—"}
                            />
                          ))}
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </div>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-800">
                Maternal Health Activities & Referrals
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["pregnant_deworming", "Pregnant women deworming"],
                  ["postpartum_vitamin_a", "Postpartum Vitamin A"],
                  ["women_deworming", "Women deworming"],
                  ["consultation_referrals", "Consultation referrals"],
                  ["tb_dots_referrals", "TB-DOTS referrals"],
                ].map(([key, label]) => (
                  <InfoItem
                    key={key}
                    label={label}
                    value={reportData[key] ?? "—"}
                  />
                ))}
              </div>
            </div>
            {reportData.iec && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-gray-800">
                  IEC Activities
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {Object.entries(reportData.iec).map(([key, value]) => (
                    <InfoItem
                      key={key}
                      label={key.replace(/_/g, " ")}
                      value={value ?? "—"}
                    />
                  ))}
                </div>
              </div>
            )}
            {reportData.agencies_coordinated && (
              <InfoItem
                label="Agencies Coordinated"
                value={reportData.agencies_coordinated}
              />
            )}
            {/* ==================================================
                MATERNAL / RELATED DEATHS
            ================================================== */}
            <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex items-start gap-3 border-b border-gray-200 px-4 py-3">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50">
                  <AlertCircle className="h-4 w-4 text-blue-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-gray-800">
                    Maternal / Related Deaths
                  </h3>
                  <p className="mt-0.5 text-xs text-gray-500">
                    Verified death records linked to residents in the BHW's
                    active assigned areas and recorded within the selected
                    reporting month.
                  </p>
                </div>
              </div>

              {Array.isArray(reportData.deaths) &&
              reportData.deaths.length > 0 ? (
                <div className="space-y-3 p-4">
                  {reportData.deaths.map((death, index) => {
                    const details = Object.entries(death || {}).filter(
                      ([key, value]) =>
                        value !== null &&
                        value !== undefined &&
                        value !== "" &&
                        !["id", "resident_id", "household_id"].includes(key),
                    );

                    return (
                      <article
                        key={death?.id || `death-${index}`}
                        className="rounded-lg border border-gray-200 bg-gray-50 p-4"
                      >
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-gray-800">
                            Death Record {index + 1}
                          </p>
                          <span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">
                            Verified
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {details.map(([key, value]) => (
                            <InfoItem
                              key={`${death?.id || index}-${key}`}
                              label={key
                                .replace(/_/g, " ")
                                .replace(/\b\w/g, (letter) =>
                                  letter.toUpperCase(),
                                )}
                              value={
                                typeof value === "object"
                                  ? JSON.stringify(value)
                                  : String(value)
                              }
                            />
                          ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4">
                  <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50/70 px-4 py-5 text-center">
                    <p className="text-sm font-semibold text-gray-800">
                      No verified deaths for this reporting month
                    </p>
                    <p className="mt-1 text-xs leading-5 text-gray-500">
                      Check that the record is marked Verified, its date of
                      death falls within the selected month, and its resident
                      belongs to one of your active assigned areas.
                    </p>
                  </div>
                  <p className="mt-3 text-xs text-gray-500">
                    Pending and rejected records are excluded from this report.
                    Fetal outcomes are not counted as resident deaths.
                  </p>
                </div>
              )}
            </section>
          </div>
        </section>

        {/* ====================================================
            PREGNANT WOMEN
        ===================================================== */}

        <div>
          <SectionTitle
            icon={Users}
            title="Pregnant Women Included in Report"
            description="Each pregnancy is displayed separately so the Midwife can distinguish and review every woman."
          />

          {sortedPregnantWomen.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
                <Users className="h-7 w-7 text-gray-400" />
              </div>

              <h3 className="mt-4 font-semibold text-gray-900">
                No individual pregnancy records
              </h3>

              <p className="mt-1 text-sm text-gray-500">
                The submitted report does not contain individual pregnant woman
                records.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {sortedPregnantWomen.map((woman, index) => (
                <PregnantWomanCard
                  key={woman.pregnant_woman_id || `${report.id}-${index}`}
                  woman={woman}
                  index={index}
                  report={report}
                />
              ))}
            </div>
          )}
        </div>

        {/* ====================================================
            REVIEW AREA
        ===================================================== */}

        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-200 p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100">
                <ClipboardCheck className="h-5 w-5 text-blue-600" />
              </div>

              <div>
                <h2 className="font-semibold text-gray-900">Midwife Review</h2>

                <p className="text-sm text-gray-500">
                  Review the submitted report before accepting or returning it.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
              <label
                htmlFor="reviewNotes"
                className="flex items-center gap-2 text-sm font-semibold text-gray-700"
              >
                <MessageSquare className="h-4 w-4" />
                Review Notes
              </label>

              <textarea
                id="reviewNotes"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                rows={4}
                placeholder="Add notes, observations, or corrections..."
                disabled={!isSubmitted || saving}
                className="mt-3 w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-gray-100"
              />

              {!isSubmitted && (
                <p className="mt-2 text-xs text-gray-500">
                  This report has already been processed and cannot be reviewed
                  again from this page.
                </p>
              )}
            </div>

            {/* Buttons */}

            {isSubmitted ? (
              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(true)}
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-5 py-2.5 text-sm font-semibold text-orange-700 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" />
                  Return to BHW
                </button>

                <button
                  type="button"
                  onClick={handleAcceptReport}
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}

                  {saving ? "Saving..." : "Accept Report"}
                </button>
              </div>
            ) : (
              <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4">
                <div className="flex items-center gap-3">
                  <StatusIcon className="h-5 w-5 text-gray-500" />

                  <div>
                    <p className="font-medium text-gray-900">
                      Report Status: {statusConfig.label}
                    </p>

                    <p className="text-sm text-gray-500">
                      This report is no longer waiting for Midwife review.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ====================================================
            BOTTOM NOTE
        ===================================================== */}

        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />

            <div>
              <p className="font-semibold text-blue-900">Next workflow</p>

              <p className="mt-1 text-sm leading-6 text-blue-800">
                Once the Midwife accepts the report, it is marked as{" "}
                <strong>Reviewed</strong>. The next stage of your system can
                then use the reviewed monthly reports for the Midwife-to-Nurse
                submission workflow.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================
          RETURN MODAL
      ======================================================= */}

      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            {/* Header */}

            <div className="flex items-start justify-between border-b border-gray-200 p-5">
              <div>
                <div className="flex items-center gap-2">
                  <RotateCcw className="h-5 w-5 text-orange-600" />

                  <h2 className="text-lg font-bold text-gray-900">
                    Return Report
                  </h2>
                </div>

                <p className="mt-1 text-sm text-gray-500">
                  Send this report back to the BHW for correction.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                disabled={saving}
                className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}

            <div className="p-5">
              <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
                <p className="text-sm leading-6 text-orange-800">
                  Please provide a clear reason so the BHW knows what needs to
                  be corrected before resubmitting the report.
                </p>
              </div>

              <label
                htmlFor="returnReason"
                className="mt-4 block text-sm font-semibold text-gray-700"
              >
                Reason for Return
                <span className="ml-1 text-red-500">*</span>
              </label>

              <textarea
                id="returnReason"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                rows={5}
                placeholder="Example: Please verify the ANC count for Maria Santos and update the home visit information."
                disabled={saving}
                className="mt-2 w-full resize-none rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-100 disabled:bg-gray-100"
              />
            </div>

            {/* Footer */}

            <div className="flex flex-col-reverse gap-2 border-t border-gray-200 bg-gray-50 p-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                disabled={saving}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleReturnReport}
                disabled={saving || !reviewNotes.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}

                {saving ? "Returning..." : "Return Report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
