import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  RefreshCw,
  Search,
  Trash2,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";
const btn =
  "rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold disabled:opacity-50";
async function rpc(name, args = {}) {
  const token = sessionStorage.getItem("mchms_session_token");
  if (!token) throw new Error("Please sign in again.");
  const { data, error } = await supabase.rpc(name, { p_token: token, ...args });
  if (error) throw error;
  return data;
}
export default function ArchivedRecords() {
  const [rows, setRows] = useState([]),
    [search, setSearch] = useState(""),
    [kind, setKind] = useState("all"),
    [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [selected, setSelected] = useState(null),
    [preview, setPreview] = useState(null),
    [related, setRelated] = useState(false),
    [reason, setReason] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows((await rpc("list_archived_records")) || []);
    } catch (e) {
      setRows([]);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    setPage(1);
  }, [search, kind]);
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (kind === "all" || r.kind === kind) &&
          `${r.name} ${r.id} ${r.household_id}`
            .toLowerCase()
            .includes(search.toLowerCase().trim()),
      ),
    [rows, kind, search],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 20)),
    current = Math.min(page, pages);
  const open = async (r) => {
    if (lock.current || !r.deletion_authorized) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    setSelected(r);
    setPreview(null);
    setRelated(false);
    setReason("");
    setConfirm("");
    try {
      setPreview(
        await rpc("admin_archived_cleanup", { p_kind: r.kind, p_id: r.id }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const dependencies = preview
    ? Object.values(preview).reduce((a, b) => a + Number(b), 0) -
      (["resident", "pregnancy", "child"].includes(selected?.kind) ? 1 : 0)
    : 0;
  const purge = async () => {
    if (
      lock.current ||
      !preview ||
      confirm !== "DELETE" ||
      reason.trim().length < 10 ||
      (!related && dependencies > 0) ||
      !navigator.onLine
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await rpc("admin_archived_cleanup", {
        p_kind: selected.kind,
        p_id: selected.id,
        p_execute: true,
        p_related: related,
        p_reason: reason.trim(),
        p_confirmation: confirm,
        p_expected: preview,
      });
      if (!result?.success) throw new Error("Deletion not confirmed.");
      setSelected(null);
      setPreview(null);
      setSuccess("Record permanently deleted. Audit entry recorded.");
      await load();
    } catch (e) {
      setError(e.message);
      setPreview(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <DashboardLayout>
      <div className="space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
              IT Administration
            </span>
            <h1 className="mt-3 text-3xl font-bold text-slate-800">
              Archived Records
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Only records explicitly authorized by a BHW may be permanently
              deleted.
            </p>
          </div>
          <button className={btn} disabled={loading || busy} onClick={load}>
            <RefreshCw size={17} className="mr-2 inline" />
            Refresh
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ["Total archived", rows.length],
            ["Households", rows.filter((r) => r.kind === "household").length],
            ["Residents", rows.filter((r) => r.kind === "resident").length],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-2xl border bg-white p-5 shadow-sm"
            >
              <Archive className="mb-2 text-slate-500" />
              <p className="text-sm text-slate-500">{label}</p>
              <h2 className="text-2xl font-bold">{value}</h2>
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
            <AlertCircle className="mr-2 inline" size={18} />
            {error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="rounded-xl bg-emerald-50 p-4 text-emerald-700"
          >
            {success}
          </p>
        )}
        <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
          <div className="flex flex-wrap gap-3 p-5">
            <div className="relative flex-1">
              <Search
                size={17}
                className="absolute left-3 top-3 text-slate-400"
              />
              <input
                aria-label="Search archived records"
                className="w-full rounded-lg border py-2.5 pl-10"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or ID"
              />
            </div>
            <select
              className={btn}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="all">All records</option>
              <option value="household">Households</option>
              <option value="resident">Residents</option>
              <option value="pregnancy">Pregnancies</option>
              <option value="child">Child health records</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {[
                    "Record",
                    "Type",
                    "Household ID",
                    "Archived at",
                    "Reason",
                    "Action",
                  ].map((x) => (
                    <th key={x} className="px-5 py-3">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!loading &&
                  filtered.slice((current - 1) * 20, current * 20).map((r) => (
                    <tr key={`${r.kind}:${r.id}`} className="border-t">
                      <td className="px-5 py-3 font-medium">
                        {r.name} (#{r.id})
                      </td>
                      <td className="px-5 py-3">{r.kind}</td>
                      <td className="px-5 py-3">{r.household_id}</td>
                      <td className="px-5 py-3">
                        {r.archived_at
                          ? new Date(r.archived_at).toLocaleString("en-PH")
                          : "—"}
                      </td>
                      <td className="px-5 py-3">
                        {r.archive_reason || "—"}
                        {r.deletion_authorized && (
                          <p className="mt-1 text-xs text-emerald-700">
                            Authorized: {r.authorization_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <button
                          className={btn + " text-red-700"}
                          disabled={busy || !r.deletion_authorized}
                          onClick={() => open(r)}
                        >
                          <Trash2 size={15} className="mr-1 inline" />
                          {r.deletion_authorized
                            ? "Review deletion"
                            : "Awaiting Worker authorization"}
                        </button>
                      </td>
                    </tr>
                  ))}
                {(loading || !filtered.length) && (
                  <tr>
                    <td colSpan={6} className="p-10 text-center text-slate-500">
                      {loading ? "Loading..." : "No matching archived records"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-3 border-t p-4">
            <button
              aria-label="Previous page"
              className={btn}
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            Page {current} of {pages}
            <button
              aria-label="Next page"
              className={btn}
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </section>
        {selected && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="purge-title"
              className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
            >
              <h2 id="purge-title" className="text-xl font-bold">
                Review permanent deletion
              </h2>
              <p className="my-3">
                {selected.name} — #{selected.id}
              </p>
              {error && (
                <p role="alert" className="mb-3 text-red-700">
                  {error}
                </p>
              )}
              {busy && !preview && <Loader2 className="animate-spin" />}
              {preview && (
                <>
                  <div className="rounded-xl bg-slate-50 p-4 text-sm">
                    {Object.entries(preview).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 py-1">
                        <span>{k.replaceAll("_", " ")}</span>
                        <strong>{v}</strong>
                      </div>
                    ))}
                  </div>
                  <p className="my-3 text-sm text-red-700">
                    Permanent deletion cannot be undone. SMS logs marked to
                    detach and external newborn records are retained. Child SMS
                    logs belonging to deleted child records are deleted.
                  </p>
                  <label className="block py-2">
                    <input
                      type="radio"
                      checked={!related}
                      onChange={() => setRelated(false)}
                      disabled={busy}
                    />{" "}
                    Delete selected record only
                  </label>
                  <label className="block py-2">
                    <input
                      type="radio"
                      checked={related}
                      onChange={() => setRelated(true)}
                      disabled={busy}
                    />{" "}
                    Delete with related records (pregnancy cleanup retains
                    mother and household)
                  </label>
                  {!related && dependencies > 0 && (
                    <p className="text-sm text-red-700">
                      Dependencies prevent single-record deletion.
                    </p>
                  )}
                  <label className="mt-3 block text-sm">
                    Reason (at least 10 characters)
                    <textarea
                      className="mt-1 w-full rounded-lg border p-2"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label className="mt-3 block text-sm">
                    Type DELETE
                    <input
                      className="mt-1 w-full rounded-lg border p-2"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                </>
              )}
              <div className="mt-5 flex justify-end gap-3">
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => setSelected(null)}
                >
                  Cancel
                </button>
                <button
                  className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-50"
                  disabled={
                    busy ||
                    !preview ||
                    confirm !== "DELETE" ||
                    reason.trim().length < 10 ||
                    (!related && dependencies > 0)
                  }
                  onClick={purge}
                >
                  {busy ? "Processing..." : "Permanently delete"}
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
