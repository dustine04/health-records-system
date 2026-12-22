import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  Eye,
  FileCheck2,
  Loader2,
  Search,
  UserRound,
  X,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock3,
  RotateCcw,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
import { useNavigate } from "react-router-dom";

const statusConfig = {
  submitted: {
    label: "Submitted",
    icon: Clock3,
    className: "bg-blue-50 text-blue-700 border border-blue-200",
  },
  reviewed: {
    label: "Reviewed",
    icon: CheckCircle2,
    className: "bg-green-50 text-green-700 border border-green-200",
  },
  returned: {
    label: "Returned",
    icon: RotateCcw,
    className: "bg-orange-50 text-orange-700 border border-orange-200",
  },
  draft: {
    label: "Draft",
    icon: ClipboardList,
    className: "bg-gray-50 text-gray-600 border border-gray-200",
  },
};

function getFullName(user) {
  if (!user) return "Unknown BHW";
  return (
    [user.first_name, user.middle_name, user.last_name]
      .filter(Boolean)
      .join(" ") || "Unknown BHW"
  );
}

function formatDate(date) {
  if (!date) return "—";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return String(date);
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
  return new Date(Number(year), monthNumber - 1, 1).toLocaleDateString(
    "en-PH",
    { month: "long", year: "numeric" },
  );
}

function getPregnantWomenCount(report) {
  const trackedTotal = report?.report_data?.pregnancy_tracking?.total;
  if (trackedTotal !== undefined && trackedTotal !== null)
    return Number(trackedTotal) || 0;
  return Array.isArray(report?.report_data?.pregnant_women)
    ? report.report_data.pregnant_women.length
    : 0;
}

function getTotalPregnancyCount(report) {
  const total = report?.report_data?.pregnancy_tracking?.total;
  return total !== undefined && total !== null
    ? Number(total) || 0
    : getPregnantWomenCount(report);
}

function getNewPregnancyCount(report) {
  const value = report?.report_data?.pregnancy_tracking?.new;
  return value !== undefined && value !== null ? Number(value) || 0 : 0;
}

function getCurrentUser() {
  try {
    const storedUser = localStorage.getItem("user");
    return storedUser ? JSON.parse(storedUser) : null;
  } catch (error) {
    console.error("Unable to read logged-in user:", error);
    return null;
  }
}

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

export default function MidwifeMonthlyReports() {
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [bhwUsers, setBhwUsers] = useState([]);
  const [districtName, setDistrictName] = useState("");
  const [assignedBarangayNames, setAssignedBarangayNames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("submitted");
  const [selectedReport, setSelectedReport] = useState(null);

  useEffect(() => {
    fetchReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Access rule:
   * A Midwife can see BHW accounts assigned to barangays in the
   * Midwife's district. Account ownership/creator fields are not used.
   * Monthly report_data is displayed as the submitted snapshot.
   */
  async function fetchReports(showRefresh = false) {
    try {
      if (showRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");

      const currentUser = getCurrentUser();
      if (!currentUser?.id) {
        throw new Error(
          "Unable to identify the logged-in Midwife. Please log in again.",
        );
      }
      if (currentUser.role && currentUser.role !== "midwife") {
        throw new Error("Only a Midwife account can access this page.");
      }
      if (!currentUser.district_id) {
        throw new Error(
          "Your Midwife account does not have a district assigned. Please contact the CHO administrator.",
        );
      }

      // 1. Resolve the Midwife's district and active barangay scope.
      const { data: districtData, error: districtError } = await supabase
        .from("districts")
        .select("id, name")
        .eq("id", currentUser.district_id)
        .maybeSingle();
      if (districtError) throw districtError;
      setDistrictName(districtData?.name || "");

      const { data: barangayData, error: barangayError } = await supabase
        .from("barangays")
        .select("id, name, district_id")
        .eq("district_id", currentUser.district_id);
      if (barangayError) throw barangayError;

      const districtBarangays = barangayData || [];
      const districtBarangayMap = new Map(
        districtBarangays.map((barangay) => [String(barangay.id), barangay]),
      );

      // The login session may expose assigned_barangay_ids and/or
      // assigned_barangays. Keep the legacy barangay_id fallback for older
      // sessions, but never silently grant access to the whole district.
      const sessionIds = Array.isArray(currentUser.assigned_barangay_ids)
        ? currentUser.assigned_barangay_ids
        : [];
      const sessionBarangays = Array.isArray(currentUser.assigned_barangays)
        ? currentUser.assigned_barangays
        : [];
      const rawAssignedIds = [
        ...sessionIds,
        ...sessionBarangays.map((item) =>
          item && typeof item === "object"
            ? (item.id ?? item.barangay_id)
            : item,
        ),
      ];
      if (rawAssignedIds.length === 0 && currentUser.barangay_id != null) {
        rawAssignedIds.push(currentUser.barangay_id);
      }

      const authorizedIds = [
        ...new Set(
          rawAssignedIds
            .filter(
              (id) => id !== null && id !== undefined && String(id).trim(),
            )
            .map(String)
            .filter((id) => districtBarangayMap.has(id)),
        ),
      ];
      const authorizedBarangays = authorizedIds
        .map((id) => districtBarangayMap.get(id))
        .filter(Boolean);
      const barangayIds = authorizedBarangays.map((barangay) => barangay.id);

      setAssignedBarangayNames(
        authorizedBarangays.map((barangay) => barangay.name),
      );

      if (barangayIds.length === 0) {
        setBhwUsers([]);
        setReports([]);
        setSelectedReport(null);
        setError(
          "No active barangay assignment was found for your account in this district. Please contact the CHO administrator.",
        );
        return;
      }

      // 2. Find BHW accounts whose assigned barangay is within this
      // Midwife's authorized barangays, not every barangay in the district.
      const { data: userData, error: userError } = await supabase
        .from("users")
        .select(
          "id, first_name, middle_name, last_name, username, role, barangay_id, district_id, is_active, is_retired",
        )
        .eq("role", "bhw")
        .in("barangay_id", barangayIds);
      if (userError) throw userError;

      const districtBhwUsers = userData || [];
      setBhwUsers(
        districtBhwUsers.filter((worker) => worker.is_retired === false),
      );

      if (districtBhwUsers.length === 0) {
        setReports([]);
        setSelectedReport(null);
        return;
      }

      const bhwIds = [
        ...new Set(
          districtBhwUsers
            .map((user) => Number(user.id))
            .filter((id) => Number.isSafeInteger(id) && id > 0),
        ),
      ];
      if (bhwIds.length === 0) {
        setReports([]);
        setSelectedReport(null);
        return;
      }

      // 3. Load monthly reports submitted by BHWs in this district.
      const { data: reportData, error: reportError } = await supabase
        .from("bhw_monthly_reports")
        .select(
          "id, bhw_id, month, year, status, report_data, submitted_at, updated_at",
        )
        .in("bhw_id", bhwIds)
        .order("year", { ascending: false })
        .order("month", { ascending: false })
        .order("submitted_at", { ascending: false });
      if (reportError) throw reportError;

      const userMap = new Map(
        districtBhwUsers.map((user) => [String(user.id), user]),
      );
      const barangayMap = new Map(
        authorizedBarangays.map((barangay) => [String(barangay.id), barangay]),
      );
      const combinedReports = (reportData || [])
        .filter((report) => userMap.has(String(report.bhw_id)))
        .filter(
          (report) =>
            !(
              report.status === "draft" &&
              userMap.get(String(report.bhw_id))?.is_retired === true
            ),
        )
        .map((report) => {
          const bhw = userMap.get(String(report.bhw_id));
          return {
            ...report,
            bhw,
            barangay: barangayMap.get(String(bhw?.barangay_id)) || null,
          };
        });

      setReports(combinedReports);
      setSelectedReport((previous) => {
        if (!previous) return null;
        return (
          combinedReports.find(
            (report) => String(report.id) === String(previous.id),
          ) || null
        );
      });
    } catch (err) {
      console.error("Error loading Midwife monthly reports:", err);
      setReports([]);
      setBhwUsers([]);
      setSelectedReport(null);
      setError(err?.message || "Unable to load monthly pregnancy reports.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  const filteredReports = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();
    return reports.filter((report) => {
      if (statusFilter !== "all" && report.status !== statusFilter)
        return false;
      if (!search) return true;
      const text = [
        getFullName(report.bhw),
        report.bhw?.username,
        report.barangay?.name,
        formatMonthYear(report.month, report.year),
        report.status,
        String(report.month || ""),
        String(report.year || ""),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return text.includes(search);
    });
  }, [reports, searchTerm, statusFilter]);

  const statistics = useMemo(
    () => ({
      submitted: reports.filter((report) => report.status === "submitted")
        .length,
      reviewed: reports.filter((report) => report.status === "reviewed").length,
      returned: reports.filter((report) => report.status === "returned").length,
      pregnancyCount: reports.reduce(
        (sum, report) => sum + getPregnantWomenCount(report),
        0,
      ),
    }),
    [reports],
  );

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <p className="text-sm text-gray-500">
              Loading assigned-barangay BHW monthly pregnancy reports...
            </p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const openFullReport = (report) =>
    navigate(`/dashboard/midwife/monthly-reports/${report.id}`);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100">
              <FileCheck2 className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                Monthly Pregnancy Reports
              </h1>
              <p className="text-sm text-gray-500">
                Review monthly reports submitted by BHWs in your assigned
                barangays
                {assignedBarangayNames.length
                  ? ` — ${assignedBarangayNames.join(", ")}`
                  : districtName
                    ? ` — ${districtName}`
                    : ""}
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchReports(true)}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
            />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Unable to load reports</p>
              <p className="mt-1 text-sm">{error}</p>
              <button
                type="button"
                onClick={() => fetchReports(true)}
                className="mt-3 text-sm font-semibold underline"
              >
                Try again
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              key: "submitted",
              label: "Pending Review",
              value: statistics.submitted,
              icon: Clock3,
              bgClass: "bg-blue-100",
              iconClass: "text-blue-600",
            },
            {
              key: "reviewed",
              label: "Reviewed",
              value: statistics.reviewed,
              icon: CheckCircle2,
              bgClass: "bg-green-100",
              iconClass: "text-green-600",
            },
            {
              key: "returned",
              label: "Returned",
              value: statistics.returned,
              icon: RotateCcw,
              bgClass: "bg-orange-100",
              iconClass: "text-orange-600",
            },
            {
              key: "all",
              label: "Women in Reports",
              value: statistics.pregnancyCount,
              icon: UserRound,
              bgClass: "bg-pink-100",
              iconClass: "text-pink-600",
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = statusFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key)}
                className={`rounded-xl border bg-white p-5 text-left shadow-sm transition hover:shadow-md ${active ? "border-blue-300 ring-2 ring-blue-100" : "border-gray-200"}`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">
                      {item.label}
                    </p>
                    <p className="mt-1 text-2xl font-bold text-gray-900">
                      {item.value}
                    </p>
                  </div>
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-lg ${item.bgClass}`}
                  >
                    <Icon className={`h-5 w-5 ${item.iconClass}`} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <UserRound className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <p className="font-semibold text-blue-900">
                Non-retired BHW accounts in your assigned barangays
              </p>
              <p className="mt-1 text-sm text-blue-800">
                Reports are limited to BHWs whose assigned barangays are
                assigned to you and belong to your district, not who created the
                account. Previously submitted reports from retired workers
                remain available.
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-blue-200 bg-white px-4 py-2 text-center">
            <p className="text-xs text-gray-500">BHW Accounts</p>
            <p className="text-xl font-bold text-blue-700">{bhwUsers.length}</p>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search BHW name, barangay, month, year..."
                className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-10 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="w-full lg:w-52">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              >
                <option value="submitted">Submitted</option>
                <option value="reviewed">Reviewed</option>
                <option value="returned">Returned</option>
                <option value="draft">Draft</option>
                <option value="all">All Statuses</option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-200 px-5 py-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-gray-900">
                  BHW Monthly Reports
                </h2>
                <p className="text-sm text-gray-500">
                  {filteredReports.length} report
                  {filteredReports.length !== 1 ? "s" : ""} found
                </p>
              </div>
              {statusFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className="text-sm font-medium text-blue-600 hover:text-blue-700"
                >
                  Show all reports
                </button>
              )}
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center px-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
                <ClipboardList className="h-7 w-7 text-gray-400" />
              </div>
              <h3 className="mt-4 font-semibold text-gray-900">
                No monthly reports found
              </h3>
              <p className="mt-1 max-w-md text-sm text-gray-500">
                {bhwUsers.length === 0
                  ? "No BHW accounts or reports were found in your assigned barangays; retired workers may still have historical reports."
                  : "No reports from BHWs in your assigned barangays match the current search and status filter."}
              </p>
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="mt-3 text-sm font-medium text-blue-600 hover:text-blue-700"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left">
                  <thead className="border-b border-gray-200 bg-gray-50">
                    <tr>
                      {[
                        "BHW",
                        "Barangay",
                        "Report Period",
                        "Women",
                        "New",
                        "Submitted",
                        "Status",
                        "Action",
                      ].map((heading, index) => (
                        <th
                          key={heading}
                          className={`px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500 ${[3, 4, 6].includes(index) ? "text-center" : ""} ${index === 7 ? "text-right" : ""}`}
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredReports.map((report) => {
                      const config =
                        statusConfig[report.status] || statusConfig.submitted;
                      const StatusIcon = config.icon;
                      return (
                        <tr
                          key={report.id}
                          className="transition hover:bg-gray-50"
                        >
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100">
                                <UserRound className="h-5 w-5 text-orange-600" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-gray-900">
                                  {getFullName(report.bhw)}
                                  {report.bhw?.is_retired === true && (
                                    <span className="ml-2 text-xs font-semibold text-gray-500">
                                      (Retired BHW)
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-gray-500">
                                  {report.bhw?.username || "BHW"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-4 text-sm text-gray-700">
                            {report.barangay?.name || "—"}
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-2 text-sm font-medium text-gray-900">
                              <CalendarDays className="h-4 w-4 text-gray-400" />
                              {formatMonthYear(report.month, report.year)}
                            </div>
                          </td>
                          <td className="px-5 py-4 text-center font-semibold text-gray-900">
                            {getPregnantWomenCount(report)}
                            <div className="text-xs font-normal text-gray-500">
                              Postpartum visits:{" "}
                              {report.report_data
                                ?.maternal_postpartum_indicators
                                ?.total_visits ?? "—"}
                            </div>
                          </td>
                          <td className="px-5 py-4 text-center font-semibold text-blue-600">
                            {getNewPregnancyCount(report)}
                          </td>
                          <td className="px-5 py-4 text-sm text-gray-600">
                            {formatDate(report.submitted_at)}
                          </td>
                          <td className="px-5 py-4 text-center">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${config.className}`}
                            >
                              <StatusIcon className="h-3.5 w-3.5" />
                              {config.label}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <button
                              type="button"
                              onClick={() => openFullReport(report)}
                              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
                            >
                              <Eye className="h-4 w-4" />
                              View Report
                            </button>
                            <details className="mt-2 text-left">
                              <summary className="cursor-pointer text-xs text-blue-700">
                                Postpartum summary
                              </summary>
                              <PostpartumSummary
                                data={
                                  report.report_data
                                    ?.maternal_postpartum_indicators
                                }
                              />
                            </details>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-gray-100 md:hidden">
                {filteredReports.map((report) => {
                  const config =
                    statusConfig[report.status] || statusConfig.submitted;
                  const StatusIcon = config.icon;
                  return (
                    <div key={report.id} className="space-y-4 p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100">
                            <UserRound className="h-5 w-5 text-orange-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-900">
                              {getFullName(report.bhw)}
                              {report.bhw?.is_retired === true && (
                                <span className="ml-2 text-xs font-semibold text-gray-500">
                                  (Retired BHW)
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500">
                              {report.bhw?.username || "BHW"}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${config.className}`}
                        >
                          <StatusIcon className="h-3.5 w-3.5" />
                          {config.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg bg-gray-50 p-3">
                          <p className="text-xs text-gray-500">Barangay</p>
                          <p className="mt-1 text-sm font-semibold text-gray-900">
                            {report.barangay?.name || "—"}
                          </p>
                        </div>
                        <div className="rounded-lg bg-gray-50 p-3">
                          <p className="text-xs text-gray-500">Report Period</p>
                          <p className="mt-1 text-sm font-semibold text-gray-900">
                            {formatMonthYear(report.month, report.year)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-gray-50 p-3">
                          <p className="text-xs text-gray-500">Submitted</p>
                          <p className="mt-1 text-sm font-semibold text-gray-900">
                            {formatDate(report.submitted_at)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-pink-50 p-3">
                          <p className="text-xs text-gray-500">
                            Pregnant Women
                          </p>
                          <p className="mt-1 text-lg font-bold text-pink-700">
                            {getPregnantWomenCount(report)}
                            <div className="text-xs font-normal text-gray-500">
                              Postpartum visits:{" "}
                              {report.report_data
                                ?.maternal_postpartum_indicators
                                ?.total_visits ?? "—"}
                            </div>
                          </p>
                        </div>
                        <div className="rounded-lg bg-blue-50 p-3">
                          <p className="text-xs text-gray-500">
                            New This Month
                          </p>
                          <p className="mt-1 text-lg font-bold text-blue-700">
                            {getNewPregnancyCount(report)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openFullReport(report)}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
                      >
                        <Eye className="h-4 w-4" />
                        View Report
                      </button>
                      <details>
                        <summary className="cursor-pointer text-sm text-blue-700">
                          Postpartum summary
                        </summary>
                        <PostpartumSummary
                          data={
                            report.report_data?.maternal_postpartum_indicators
                          }
                        />
                      </details>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {selectedReport && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelectedReport(null);
            }}
          >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-start justify-between border-b border-gray-200 px-5 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-5 w-5 text-blue-600" />
                    <h2 className="text-lg font-bold text-gray-900">
                      Monthly Pregnancy Report
                    </h2>
                  </div>
                  <p className="mt-1 text-sm text-gray-500">
                    {formatMonthYear(selectedReport.month, selectedReport.year)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReport(null)}
                  className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                  aria-label="Close report preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="overflow-y-auto p-5">
                <div className="space-y-5">
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Submitted By
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-100">
                        <UserRound className="h-5 w-5 text-orange-600" />
                      </div>
                      <div>
                        <p className="font-semibold text-gray-900">
                          {getFullName(selectedReport.bhw)}
                          {selectedReport.bhw?.is_retired === true && (
                            <span className="ml-2 text-xs font-semibold text-gray-500">
                              (Retired BHW)
                            </span>
                          )}
                        </p>
                        <p className="text-sm text-gray-500">
                          {selectedReport.bhw?.username ||
                            "Barangay Health Worker"}
                        </p>
                        <p className="text-xs text-gray-500">
                          Barangay: {selectedReport.barangay?.name || "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">
                      Report Information
                    </h3>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">
                          Reporting Period
                        </p>
                        <p className="mt-1 font-semibold text-gray-900">
                          {formatMonthYear(
                            selectedReport.month,
                            selectedReport.year,
                          )}
                        </p>
                      </div>
                      <div className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">Submitted Date</p>
                        <p className="mt-1 font-semibold text-gray-900">
                          {formatDate(selectedReport.submitted_at)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">Pregnant Women</p>
                        <p className="mt-1 text-xl font-bold text-pink-600">
                          {getPregnantWomenCount(selectedReport)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-gray-200 p-3">
                        <p className="text-xs text-gray-500">
                          Newly Registered
                        </p>
                        <p className="mt-1 text-xl font-bold text-blue-600">
                          {getNewPregnancyCount(selectedReport)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-gray-200 p-3 sm:col-span-2">
                        <p className="text-xs text-gray-500">
                          Total Pregnancies
                        </p>
                        <p className="mt-1 text-xl font-bold text-gray-900">
                          {getTotalPregnancyCount(selectedReport)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <PostpartumSummary
                    data={
                      selectedReport.report_data?.maternal_postpartum_indicators
                    }
                  />
                  <div>
                    <h3 className="font-semibold text-gray-900">
                      Pregnant Women Included
                    </h3>
                    <p className="mt-1 text-sm text-gray-500">
                      These records are taken from the submitted report
                      snapshot.
                    </p>
                    <div className="mt-3 space-y-2">
                      {Array.isArray(
                        selectedReport.report_data?.pregnant_women,
                      ) &&
                      selectedReport.report_data.pregnant_women.length > 0 ? (
                        selectedReport.report_data.pregnant_women.map(
                          (woman, index) => (
                            <div
                              key={
                                woman.pregnant_woman_id ||
                                `${selectedReport.id}-${index}`
                              }
                              className="flex items-center gap-3 rounded-lg border border-gray-200 p-3"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-pink-100 text-sm font-bold text-pink-700">
                                {index + 1}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-gray-900">
                                  {woman.name || "Unnamed pregnant woman"}
                                  {woman.is_archived === true && (
                                    <span className="ml-2 text-xs text-gray-500">
                                      (Archived at reporting)
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-gray-500">
                                  Pregnancy ID: {woman.pregnant_woman_id || "—"}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-xs text-gray-500">ANC</p>
                                <p className="font-semibold text-gray-900">
                                  {woman.anc ?? 0}
                                </p>
                              </div>
                            </div>
                          ),
                        )
                      ) : (
                        <div className="rounded-lg border border-dashed border-gray-300 p-5 text-center text-sm text-gray-500">
                          No individual pregnancy records were included in this
                          report.
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
                    <div className="flex gap-3">
                      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
                      <div>
                        <p className="font-semibold text-blue-900">
                          Review workflow
                        </p>
                        <p className="mt-1 text-sm leading-6 text-blue-800">
                          This preview displays the report snapshot submitted by
                          the BHW. Open the full report to inspect the available
                          details and continue the review process.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-gray-200 bg-gray-50 px-5 py-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedReport(null)}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => openFullReport(selectedReport)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
                >
                  <Eye className="h-4 w-4" />
                  Open Full Report
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
