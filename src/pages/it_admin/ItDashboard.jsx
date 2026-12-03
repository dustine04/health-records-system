import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Users,
  UserCheck,
  UserX,
  UserMinus,
  Building2,
  MapPin,
  RefreshCw,
  Download,
  ScrollText,
  ShieldCheck,
  Archive,
  AlertCircle,
  ArrowRight,
} from "lucide-react";

import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

/* =========================================================
   STATISTIC CARDS
========================================================= */

const cards = [
  {
    title: "Total Accounts",
    key: "total",
    icon: Users,
    color: "bg-blue-50 text-blue-700",
    description: "Excludes retired accounts",
  },
  {
    title: "Active Accounts",
    key: "active",
    icon: UserCheck,
    color: "bg-emerald-50 text-emerald-700",
    description: "Accounts with login access",
  },
  {
    title: "Inactive Accounts",
    key: "inactive",
    icon: UserX,
    color: "bg-amber-50 text-amber-700",
    description: "Accounts eligible for activation",
  },
  {
    title: "Retired Accounts",
    key: "retired",
    icon: UserMinus,
    color: "bg-rose-50 text-rose-700",
    description: "Permanently disabled accounts",
  },
  {
    title: "Districts",
    key: "districts",
    icon: Building2,
    color: "bg-violet-50 text-violet-700",
    description: "Registered health districts",
  },
  {
    title: "Barangays",
    key: "barangays",
    icon: MapPin,
    color: "bg-cyan-50 text-cyan-700",
    description: "Registered barangays",
  },
];

/* =========================================================
   QUICK ACCESS LINKS
========================================================= */

const quickLinks = [
  {
    to: "/dashboard/it-admin/users",
    icon: Users,
    title: "User Management",
    desc: "Manage account activation, deactivation, retirement, and permanent deletion.",
    color: "bg-blue-50 text-blue-700",
  },
  {
    to: "/dashboard/it-admin/exports",
    icon: Download,
    title: "Data Exports",
    desc: "Export a filtered account directory without passwords.",
    color: "bg-emerald-50 text-emerald-700",
  },
  {
    to: "/dashboard/it-admin/archived-records",
    icon: Archive,
    title: "Archived Records",
    desc: "Review archived households and residents for authorized permanent cleanup.",
    color: "bg-amber-50 text-amber-700",
  },
  {
    to: "/dashboard/it-admin/audit-logs",
    icon: ScrollText,
    title: "Audit Logs",
    desc: "Review recorded administrative actions and account removal history.",
    color: "bg-violet-50 text-violet-700",
  },
];

const INITIAL_STATS = {
  total: 0,
  active: 0,
  inactive: 0,
  retired: 0,
  districts: 0,
  barangays: 0,
  archivedHouseholds: 0,
  archivedResidents: 0,
  archivedPregnancies: 0,
};

/* =========================================================
   IT ADMINISTRATOR DASHBOARD
========================================================= */

export default function ItDashboard() {
  const [stats, setStats] = useState(INITIAL_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  /* =======================================================
     LOAD DASHBOARD STATISTICS
  ======================================================= */

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const user = JSON.parse(localStorage.getItem("user") || "null");
      if (!user?.id || user.role !== "it_admin") {
        throw new Error("Please sign in with an IT Administrator account.");
      }
      const { data: account, error: accountError } = await supabase
        .from("users")
        .select("id")
        .eq("id", user.id)
        .eq("role", "it_admin")
        .eq("is_active", true)
        .eq("is_retired", false)
        .maybeSingle();
      if (accountError) throw accountError;
      if (!account)
        throw new Error("Your account is inactive, retired or unavailable.");
      const [
        total,
        active,
        inactive,
        retired,
        districts,
        barangays,
        archivedHouseholds,
        archivedResidents,
        archivedPregnancies,
      ] = await Promise.all([
        // Total accounts, excluding retired users
        supabase
          .from("users")
          .select("id", {
            count: "exact",
            head: true,
          })
          .eq("is_retired", false),

        // Active accounts
        supabase
          .from("users")
          .select("id", {
            count: "exact",
            head: true,
          })
          .eq("is_retired", false)
          .eq("is_active", true),

        // Inactive accounts that can still be activated
        supabase
          .from("users")
          .select("id", {
            count: "exact",
            head: true,
          })
          .eq("is_retired", false)
          .not("is_active", "is", true),

        // Permanently retired accounts
        supabase
          .from("users")
          .select("id", {
            count: "exact",
            head: true,
          })
          .eq("is_retired", true),

        // Districts
        supabase.from("districts").select("id", {
          count: "exact",
          head: true,
        }),

        // Barangays
        supabase.from("barangays").select("id", {
          count: "exact",
          head: true,
        }),
        ...["households", "residents", "pregnant_women"].map((table) =>
          supabase
            .from(table)
            .select("id", { count: "exact", head: true })
            .eq("is_archived", true),
        ),
      ]);

      const results = [
        total,
        active,
        inactive,
        retired,
        districts,
        barangays,
        archivedHouseholds,
        archivedResidents,
        archivedPregnancies,
      ];

      for (const result of results) {
        if (result.error) {
          throw result.error;
        }
      }

      setStats({
        total: total.count ?? 0,
        active: active.count ?? 0,
        inactive: inactive.count ?? 0,
        retired: retired.count ?? 0,
        districts: districts.count ?? 0,
        barangays: barangays.count ?? 0,
        archivedHouseholds: archivedHouseholds.count ?? 0,
        archivedResidents: archivedResidents.count ?? 0,
        archivedPregnancies: archivedPregnancies.count ?? 0,
      });

      setLastUpdated(new Date());
    } catch (err) {
      setStats(INITIAL_STATS);
      setLastUpdated(null);
      console.error("IT Dashboard loading error:", err);

      setError(err?.message || "Could not load dashboard overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  /* =======================================================
     INITIAL LOAD
  ======================================================= */

  useEffect(() => {
    load();
  }, [load]);

  /* =======================================================
     ACCOUNT DISTRIBUTION
  ======================================================= */

  const activePercentage =
    stats.total > 0 ? Math.round((stats.active / stats.total) * 100) : 0;

  const inactivePercentage =
    stats.total > 0 ? Math.round((stats.inactive / stats.total) * 100) : 0;

  const historicalTotal = stats.total + stats.retired;

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <DashboardLayout>
      <div className="space-y-7 pb-8">
        {/* PAGE HEADER */}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
              IT Administrator Portal
            </span>

            <h1 className="mt-3 text-3xl font-bold text-slate-900">
              System Overview
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              Account inventory, archived records, and administrative
              monitoring. Clinical approvals remain with the CHO Administrator.
            </p>

            {lastUpdated && (
              <p className="mt-2 text-xs text-slate-400">
                Last updated:{" "}
                {lastUpdated.toLocaleString("en-PH", {
                  timeZone: "Asia/Manila",
                })}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />

            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {/* ERROR MESSAGE */}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <AlertCircle size={20} className="shrink-0" />

            <div>
              <p className="font-semibold">Unable to load dashboard</p>

              <p className="mt-1">{error}</p>

              <button
                type="button"
                onClick={load}
                disabled={loading}
                className="mt-2 font-semibold underline disabled:opacity-50"
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {/* STATISTIC CARDS */}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {cards.map(({ title, key, icon: Icon, color, description }) => (
            <div
              key={key}
              className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition hover:shadow-md"
            >
              <span className={`inline-flex rounded-xl p-3 ${color}`}>
                <Icon size={22} />
              </span>

              <p className="mt-4 text-sm font-medium text-slate-500">{title}</p>

              <p className="mt-2 text-3xl font-bold text-slate-900">
                {loading ? "…" : error ? "—" : stats[key].toLocaleString()}
              </p>

              <p className="mt-2 text-xs leading-5 text-slate-400">
                {description}
              </p>
            </div>
          ))}
        </div>

        {/* ACCOUNT OVERVIEW */}

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ACCOUNT DISTRIBUTION */}

          <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-blue-50 p-3 text-blue-700">
                <Users size={22} />
              </span>

              <div>
                <h2 className="font-bold text-slate-900">
                  Account Distribution
                </h2>

                <p className="text-xs text-slate-500">
                  Current non-retired accounts
                </p>
              </div>
            </div>

            {loading ? (
              <div className="mt-6 animate-pulse space-y-4">
                <div className="h-4 rounded-full bg-slate-100" />
                <div className="h-4 rounded-full bg-slate-100" />
              </div>
            ) : error ? (
              <p className="mt-6 text-sm text-slate-400">
                Account statistics are unavailable.
              </p>
            ) : (
              <div className="mt-6 space-y-5">
                {/* ACTIVE ACCOUNTS */}

                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-600">
                      Active accounts
                    </span>

                    <span className="font-semibold text-emerald-700">
                      {stats.active} ({activePercentage}%)
                    </span>
                  </div>

                  <div
                    className="h-3 overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-label="Active accounts"
                    aria-valuenow={activePercentage}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{
                        width: `${activePercentage}%`,
                      }}
                    />
                  </div>
                </div>

                {/* INACTIVE ACCOUNTS */}

                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-600">
                      Inactive accounts
                    </span>

                    <span className="font-semibold text-amber-700">
                      {stats.inactive} ({inactivePercentage}%)
                    </span>
                  </div>

                  <div
                    className="h-3 overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-label="Inactive accounts"
                    aria-valuenow={inactivePercentage}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-500"
                      style={{
                        width: `${inactivePercentage}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
                  <span className="text-slate-500">Total current accounts</span>

                  <span className="font-bold text-slate-900">
                    {stats.total.toLocaleString()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* RETIRED ACCOUNT OVERVIEW */}

          <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-rose-50 p-3 text-rose-700">
                <UserMinus size={22} />
              </span>

              <div>
                <h2 className="font-bold text-slate-900">Account Retirement</h2>

                <p className="text-xs text-slate-500">
                  Historical account preservation
                </p>
              </div>
            </div>

            <div className="mt-6 space-y-3">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4">
                <span className="text-sm text-slate-600">Current accounts</span>

                <span className="text-lg font-bold text-slate-900">
                  {loading ? "…" : error ? "—" : stats.total}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-rose-50 p-4">
                <span className="text-sm font-medium text-rose-700">
                  Retired accounts
                </span>

                <span className="text-lg font-bold text-rose-700">
                  {loading ? "…" : error ? "—" : stats.retired}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                <span className="text-sm text-slate-500">
                  Total retained user records
                </span>

                <span className="font-bold text-slate-900">
                  {loading ? "…" : error ? "—" : historicalTotal}
                </span>
              </div>
            </div>

            <p className="mt-4 text-xs leading-5 text-slate-500">
              Retired accounts cannot be reactivated. Their associated medical
              records, submitted reports, and historical attribution are
              preserved. Physically deleted accounts are not included.
            </p>
          </div>
        </div>

        {/* ARCHIVE OVERVIEW */}
        <section className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Archived Records Overview
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Explicitly archived records retained in the database.
              </p>
            </div>
            {!loading && !error && (
              <Link
                to="/dashboard/it-admin/archived-records"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Review archived records <ArrowRight size={16} />
              </Link>
            )}
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            {[
              ["archivedHouseholds", "Archived households"],
              ["archivedResidents", "Archived residents"],
              ["archivedPregnancies", "Archived pregnancy episodes"],
            ].map(([key, label]) => (
              <div
                key={key}
                className="rounded-xl border border-slate-100 bg-slate-50 p-4"
              >
                <Archive size={20} className="text-amber-700" />
                <p className="mt-3 text-sm text-slate-600">{label}</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {loading ? "…" : error ? "—" : stats[key].toLocaleString()}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-slate-500">
            Counts are separate, not additive patient totals. Residents of
            archived households are not counted as explicitly archived unless
            their own archive flag is set. Archiving does not authorize
            permanent deletion.
          </p>
        </section>

        {/* QUICK ACCESS */}

        <div>
          <h2 className="text-lg font-bold text-slate-900">Quick Access</h2>

          <p className="mt-1 text-sm text-slate-500">
            Access IT administration and data management modules.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {(!loading && !error ? quickLinks : []).map(
              ({ to, icon: Icon, title, desc, color }) => (
                <Link
                  key={to}
                  to={to}
                  className="group flex flex-col rounded-2xl border border-slate-100 bg-white p-6 shadow-sm transition hover:border-slate-300 hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <span className={`rounded-xl p-3 ${color}`}>
                      <Icon size={25} />
                    </span>

                    <ArrowRight
                      size={18}
                      className="text-slate-300 transition group-hover:translate-x-1 group-hover:text-slate-600"
                    />
                  </div>

                  <h3 className="mt-4 font-bold text-slate-900">{title}</h3>

                  <p className="mt-2 text-sm leading-6 text-slate-500">
                    {desc}
                  </p>
                </Link>
              ),
            )}
          </div>
        </div>

        {/* SECURITY INFORMATION */}

        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          <ShieldCheck className="shrink-0 text-slate-700" size={22} />

          <div>
            <p className="font-semibold text-slate-800">
              Data Protection and Accountability
            </p>

            <p className="mt-1 leading-6">
              Account retirement preserves historical medical records, submitted
              reports, and audit history. Permanent deletion and archived record
              cleanup must be authorized and validated by the database. Browser
              role checks alone are not sufficient to protect health records.
            </p>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
