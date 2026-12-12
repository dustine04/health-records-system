import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Database,
  Download,
  RefreshCw,
  ShieldCheck,
  Loader2,
  LockKeyhole,
  Eye,
  EyeOff,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

const roleLabels = {
  cho_admin: "CHO Administrator",
  it_admin: "IT Administrator",
  nurse: "Nurse",
  midwife: "Midwife",
  bns: "BNS",
  bhw: "BHW",
};
const buttonClass =
  "inline-flex items-center gap-2 rounded-xl bg-slate-800 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50";
function currentUser() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
}
function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^\s*[=+@\-\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
function download(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return blob.size;
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

export default function DataExports() {
  const [user] = useState(currentUser);
  const isITAdmin = user?.role === "it_admin";
  const [users, setUsers] = useState([]);
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [backingUp, setBackingUp] = useState(false);
  const [backupError, setBackupError] = useState("");
  const [backupInfo, setBackupInfo] = useState(null);
  const [showVerify, setShowVerify] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const openVerify = () => {
    setPassword("");
    setShowPassword(false);
    setVerifyError("");
    setBackupError("");
    setShowVerify(true);
  };
  const closeVerify = () => {
    if (backingUp) return;
    setPassword("");
    setShowPassword(false);
    setVerifyError("");
    setShowVerify(false);
  };
  const load = useCallback(async () => {
    if (!isITAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("users")
        .select(
          "id,username,first_name,middle_name,last_name,role,is_active,district_id,barangay_id,created_at",
        )
        .order("id", { ascending: true })
        .limit(1000);
      if (queryError) throw queryError;
      setUsers(data || []);
    } catch (e) {
      setUsers([]);
      setError(e.message || "Unable to load accounts.");
    } finally {
      setLoading(false);
    }
  }, [isITAdmin]);
  useEffect(() => {
    load();
  }, [load]);
  const filtered = useMemo(
    () =>
      users.filter(
        (u) =>
          (role === "all" || u.role === role) &&
          (status === "all" ||
            (status === "active"
              ? u.is_active === true
              : u.is_active !== true)),
      ),
    [users, role, status],
  );
  const exportCsv = () => {
    if (!isITAdmin) return;
    const header = [
      "User ID",
      "Username",
      "Full Name",
      "Role",
      "Status",
      "District ID",
      "Barangay ID",
      "Created At",
    ];
    const rows = filtered.map((u) => [
      u.id,
      u.username,
      [u.first_name, u.middle_name, u.last_name].filter(Boolean).join(" "),
      roleLabels[u.role] || u.role,
      u.is_active ? "Active" : "Inactive",
      u.district_id,
      u.barangay_id,
      u.created_at,
    ]);
    download(
      "\uFEFF" +
        [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n"),
      `MCHMS_Accounts_${stamp()}.csv`,
      "text/csv;charset=utf-8",
    );
  };
  const exportDatabaseSql = async (e) => {
    e.preventDefault();
    if (!isITAdmin || backingUp || !password) return;
    setVerifyError("");
    setBackingUp(true);
    setBackupError("");
    setBackupInfo(null);
    try {
      // Login.jsx stores the server-issued token in sessionStorage.
      const token = sessionStorage.getItem("mchms_session_token");
      if (!token?.trim())
        throw new Error(
          "Session missing. Please sign out and sign in again in this tab.",
        );
      const { data, error: rpcError } = await supabase.rpc(
        "mchms_export_database_sql_verified",
        { p_token: token, p_password: password },
      );
      if (rpcError) throw rpcError;
      if (typeof data?.sql !== "string" || !data.sql.trim())
        throw new Error("No SQL backup was generated.");
      const filename = `MCHMS_Database_Backup_${stamp()}.sql`;
      const size = download(
        data.sql,
        filename,
        "application/sql;charset=utf-8",
      );
      setShowVerify(false);
      setBackupInfo({
        filename,
        size,
        tables: data.metadata?.total_tables,
        records: data.metadata?.total_records,
      });
    } catch (e) {
      setVerifyError(e.message || "Database backup failed.");
    } finally {
      setPassword("");
      setShowPassword(false);
      setBackingUp(false);
    }
  };
  if (!isITAdmin)
    return (
      <DashboardLayout>
        <div className="rounded-xl border bg-white p-6">
          Access restricted to IT Administrators.
        </div>
      </DashboardLayout>
    );
  return (
    <DashboardLayout>
      <div className="space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
              IT Administration
            </span>
            <h1 className="mt-3 text-3xl font-bold">
              Data Exports &amp; Backup
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Download application data and account directories.
            </p>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl border bg-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
        <div className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-3 text-blue-700">
              <Database size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold">Database Backup</h2>
              <p className="text-sm text-slate-500">
                SQL · Selected application records for an existing compatible
                database
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openVerify}
            disabled={backingUp}
            className={`mt-5 ${buttonClass}`}
          >
            {backingUp ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                Generating SQL Backup...
              </>
            ) : (
              <>
                <Download size={18} />
                Download SQL Backup
              </>
            )}
          </button>
          {backupError && (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700"
            >
              {backupError}
            </p>
          )}
          {backupInfo && (
            <div
              role="status"
              className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800"
            >
              <p>SQL backup generated. Check your browser downloads.</p>
              <p className="break-all">{backupInfo.filename}</p>
              <p>
                Tables: {backupInfo.tables ?? "—"} · Records:{" "}
                {backupInfo.records ?? "—"} ·{" "}
                {(backupInfo.size / 1024).toFixed(2)} KB
              </p>
            </div>
          )}
          <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
            <ShieldCheck size={16} className="shrink-0" />
            Confidential data: store in encrypted storage. This export excludes
            account credentials and schema definitions.
          </p>
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        <div className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-3 text-blue-700">
              <Database size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold">User Account Directory</h2>
              <p className="text-sm text-slate-500">
                CSV · Account information and assignments
              </p>
            </div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">
              Role
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="mt-2 w-full rounded-lg border p-3 font-normal"
              >
                <option value="all">All roles</option>
                {Object.entries(roleLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="mt-2 w-full rounded-lg border p-3 font-normal"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </div>
          <p className="mt-4 text-sm text-slate-500">
            {loading
              ? "Loading…"
              : `${filtered.length} matching accounts (up to 1,000 loaded)`}
          </p>
          <button
            onClick={exportCsv}
            disabled={loading || !filtered.length}
            className={`mt-5 ${buttonClass}`}
          >
            <Download size={18} />
            Export CSV
          </button>
        </div>
      </div>
      {showVerify && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={exportDatabaseSql}
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-backup-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <LockKeyhole size={24} />
            </div>
            <h2 id="verify-backup-title" className="text-xl font-bold">
              Verify Your Password
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Enter your current IT Administrator password to download the SQL
              backup.
            </p>
            <label
              htmlFor="backup-password"
              className="mt-5 block text-sm font-semibold"
            >
              Password
            </label>
            <div className="relative mt-2">
              <input
                id="backup-password"
                autoFocus
                required
                autoComplete="current-password"
                type={showPassword ? "text" : "password"}
                value={password}
                disabled={backingUp}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setVerifyError("");
                }}
                className="w-full rounded-xl border p-3 pr-12"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                disabled={backingUp}
                className="absolute right-3 top-3 text-slate-500"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {verifyError && (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                {verifyError}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeVerify}
                disabled={backingUp}
                className="rounded-xl border px-4 py-3 text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={backingUp || !password}
                className={buttonClass}
              >
                {backingUp ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Verifying...
                  </>
                ) : (
                  <>
                    <Download size={18} /> Verify &amp; Download
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
