import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  RefreshCw,
  Save,
  Users,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

const TYPES = [
  ["individual_health_counseling", "Individual Health Counseling"],
  ["bench_conference", "Bench Conference"],
  ["household_study_group", "Household Study Group"],
  ["care_giver_class", "Caregiver Class"],
];
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

export default function BhwCommunityHealthActivities() {
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const [areas, setAreas] = useState([]);
  const [residents, setResidents] = useState([]);
  const [rows, setRows] = useState([]);
  const [tab, setTab] = useState("wra");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({
    local_area_id: "",
    resident_id: "",
    date: today(),
    medicine: "",
    remarks: "",
    activity_type: TYPES[0][0],
    participants_count: 1,
    agency_name: "",
    purpose: "",
    referral_facility: "",
    referral_status: "referred",
  });
  const areaIds = useMemo(() => areas.map((x) => x.local_area_id), [areas]);

  const load = async () => {
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const { data: assignments, error: aError } = await supabase
        .from("worker_area_assignments")
        .select("local_area_id")
        .eq("worker_id", user.id)
        .eq("is_active", true);
      if (aError) throw aError;
      const ids = [
        ...new Set(
          (assignments || []).map((x) => x.local_area_id).filter(Boolean),
        ),
      ];
      if (!ids.length) {
        setAreas([]);
        setResidents([]);
        setRows([]);
        return;
      }

      // local_area_id is a database key, not the Purok/Sitio label.
      // Resolve it through local_areas.name so the UI shows e.g. "2A".
      const { data: areaRows, error: areaError } = await supabase
        .from("local_areas")
        .select("id,name,type,barangay_id")
        .in("id", ids)
        .order("name");
      if (areaError) throw areaError;
      const areaMap = new Map(
        (areaRows || []).map((area) => [String(area.id), area]),
      );
      const assignedAreas = ids
        .map((id) => areaMap.get(String(id)))
        .filter(Boolean);
      setAreas(assignedAreas);

      const { data: households, error: hError } = await supabase
        .from("households")
        .select("id,local_area_id")
        .in("local_area_id", ids);
      if (hError) throw hError;
      const householdIds = (households || []).map((x) => x.id);
      if (!householdIds.length) {
        setResidents([]);
        setRows([]);
        return;
      }
      const { data: people, error: rError } = await supabase
        .from("residents")
        .select(
          "id,first_name,middle_name,last_name,household_id,birth_date,sex",
        )
        .in("household_id", householdIds)
        .order("last_name");
      if (rError) throw rError;
      setResidents(people || []);
      const [wra, iec, agency, tb] = await Promise.all([
        supabase
          .from("wra_deworming_records")
          .select("*")
          .in("local_area_id", ids)
          .order("date_given", { ascending: false })
          .limit(100),
        supabase
          .from("bhw_iec_activities")
          .select("*")
          .eq("bhw_id", user.id)
          .in("local_area_id", ids)
          .order("activity_date", { ascending: false })
          .limit(100),
        supabase
          .from("bhw_agency_coordination")
          .select("*")
          .eq("bhw_id", user.id)
          .in("local_area_id", ids)
          .order("coordination_date", { ascending: false })
          .limit(100),
        supabase
          .from("bhw_tb_dots_referrals")
          .select("*")
          .in("local_area_id", ids)
          .order("referral_date", { ascending: false })
          .limit(100),
      ]);
      for (const result of [wra, iec, agency, tb])
        if (result.error) throw result.error;
      const allRows = [
        ...(wra.data || []).map((x) => ({ ...x, _kind: "wra" })),
        ...(iec.data || []).map((x) => ({ ...x, _kind: "iec" })),
        ...(agency.data || []).map((x) => ({ ...x, _kind: "agency" })),
        ...(tb.data || []).map((x) => ({ ...x, _kind: "tb" })),
      ].map((row) => ({
        ...row,
        local_area_name:
          areaMap.get(String(row.local_area_id))?.name ||
          `Unknown area (${row.local_area_id})`,
        local_area_type: areaMap.get(String(row.local_area_id))?.type || "",
      }));
      setRows(
        allRows.sort((a, b) =>
          String(
            b.date_given ||
              b.activity_date ||
              b.coordination_date ||
              b.referral_date,
          ).localeCompare(
            String(
              a.date_given ||
                a.activity_date ||
                a.coordination_date ||
                a.referral_date,
            ),
          ),
        ),
      );
      setForm((prev) => ({
        ...prev,
        local_area_id: assignedAreas.some(
          (a) => String(a.id) === String(prev.local_area_id),
        )
          ? String(prev.local_area_id)
          : String(assignedAreas[0]?.id || ""),
      }));
    } catch (e) {
      setError(e.message || "Unable to load community activities.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (user?.id) load();
    else {
      setError("BHW session not found. Please sign in again.");
      setLoading(false);
    }
  }, []);

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      if (!areaIds.map(String).includes(String(form.local_area_id)))
        throw new Error("Choose one of your assigned areas.");
      const common = {
        local_area_id: Number(form.local_area_id),
        recorded_by: user.id,
        updated_at: new Date().toISOString(),
      };
      let table, payload;
      if (tab === "wra") {
        if (!form.resident_id || !form.date)
          throw new Error("Select a woman resident and date.");
        const person = residents.find(
          (x) => String(x.id) === String(form.resident_id),
        );
        if (!person || String(person.sex).toLowerCase() !== "female")
          throw new Error("Select a female resident.");
        table = "wra_deworming_records";
        payload = {
          ...common,
          resident_id: Number(form.resident_id),
          date_given: form.date,
          medicine: form.medicine || null,
          remarks: form.remarks || null,
        };
      } else if (tab === "iec") {
        table = "bhw_iec_activities";
        payload = {
          ...common,
          bhw_id: user.id,
          activity_type: form.activity_type,
          activity_date: form.date,
          participants_count: Math.max(0, Number(form.participants_count) || 0),
          remarks: form.remarks || null,
        };
      } else if (tab === "agency") {
        if (!form.agency_name.trim()) throw new Error("Enter the agency name.");
        table = "bhw_agency_coordination";
        payload = {
          ...common,
          bhw_id: user.id,
          agency_name: form.agency_name.trim(),
          coordination_date: form.date,
          purpose: form.purpose || null,
          remarks: form.remarks || null,
        };
      } else {
        if (!form.resident_id)
          throw new Error("Select the resident being referred.");
        table = "bhw_tb_dots_referrals";
        payload = {
          ...common,
          resident_id: Number(form.resident_id),
          referral_date: form.date,
          referral_facility: form.referral_facility || null,
          referral_status: form.referral_status,
          remarks: form.remarks || null,
        };
      }
      const saveQuery = editingRecord
        ? supabase.from(table).update(payload).eq("id", editingRecord.id)
        : supabase
            .from(table)
            .insert({ ...payload, created_at: new Date().toISOString() });
      const { error: saveError } = await saveQuery;
      if (saveError) throw saveError;
      setSuccess(
        editingRecord
          ? "Record updated successfully."
          : "Record saved successfully.",
      );
      setEditingRecord(null);
      setForm((prev) => ({
        ...prev,
        resident_id: "",
        medicine: "",
        remarks: "",
        participants_count: 1,
        agency_name: "",
        purpose: "",
        referral_facility: "",
      }));
      await load();
    } catch (e) {
      setError(e.message || "Unable to save record.");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (row) => {
    setEditingRecord({ id: row.id, kind: row._kind });
    setTab(row._kind);
    setForm((prev) => ({
      ...prev,
      local_area_id: String(row.local_area_id),
      resident_id: row.resident_id ? String(row.resident_id) : "",
      date:
        row.date_given ||
        row.activity_date ||
        row.coordination_date ||
        row.referral_date ||
        today(),
      medicine: row.medicine || "",
      remarks: row.remarks || "",
      activity_type: row.activity_type || TYPES[0][0],
      participants_count: row.participants_count ?? 1,
      agency_name: row.agency_name || "",
      purpose: row.purpose || "",
      referral_facility: row.referral_facility || "",
      referral_status: row.referral_status || "referred",
    }));
    setError("");
    setSuccess("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditingRecord(null);
    setForm((prev) => ({
      ...prev,
      resident_id: "",
      medicine: "",
      remarks: "",
      activity_type: TYPES[0][0],
      participants_count: 1,
      agency_name: "",
      purpose: "",
      referral_facility: "",
      referral_status: "referred",
      date: today(),
    }));
    setError("");
    setSuccess("");
  };

  const deleteRecord = async (row) => {
    const tableByKind = {
      wra: "wra_deworming_records",
      iec: "bhw_iec_activities",
      agency: "bhw_agency_coordination",
      tb: "bhw_tb_dots_referrals",
    };
    const table = tableByKind[row._kind];
    if (
      !table ||
      !window.confirm(
        "Delete this community health record? This action cannot be undone.",
      )
    )
      return;
    setError("");
    setSuccess("");
    try {
      const { error: deleteError } = await supabase
        .from(table)
        .delete()
        .eq("id", row.id);
      if (deleteError) throw deleteError;
      if (editingRecord?.id === row.id && editingRecord?.kind === row._kind)
        cancelEdit();
      setSuccess("Record deleted successfully.");
      await load();
    } catch (e) {
      setError(e.message || "Unable to delete record.");
    }
  };

  const personName = (id) => {
    const p = residents.find((x) => String(x.id) === String(id));
    return p
      ? [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(" ")
      : `Resident #${id || "—"}`;
  };
  const field = (label, name, type = "text") => (
    <label className="block text-sm font-medium text-gray-700">
      {label}
      <input
        type={type}
        value={form[name] ?? ""}
        onChange={(e) => setForm((p) => ({ ...p, [name]: e.target.value }))}
        className="mt-1 w-full rounded-lg border border-gray-300 p-2.5"
      />
    </label>
  );
  const tabButton = (key, label) => (
    <button
      type="button"
      onClick={() => setTab(key)}
      className={`rounded-lg px-3 py-2 text-sm font-medium ${tab === key ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700"}`}
    >
      {label}
    </button>
  );

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900">
              Community Health Activities
            </h1>
            <p className="text-sm text-gray-500">
              Record community services in your assigned areas.
            </p>
          </div>
          <button
            onClick={load}
            className="rounded-lg border p-2"
            title="Refresh"
          >
            <RefreshCw size={18} />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {tabButton("wra", "WRA Deworming")}
          {tabButton("iec", "IEC Activities")}
          {tabButton("agency", "Agency Coordination")}
          {tabButton("tb", "TB-DOTS Referrals")}
        </div>
        <form
          onSubmit={save}
          className="space-y-4 rounded-xl border bg-white p-5 shadow-sm"
        >
          {editingRecord && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Editing {editingRecord.kind.toUpperCase()} record #
              {editingRecord.id}.{" "}
              <button
                type="button"
                onClick={cancelEdit}
                className="ml-2 font-semibold underline"
              >
                Cancel editing
              </button>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-medium">
              Assigned Purok / Sitio
              <select
                required
                value={form.local_area_id}
                onChange={(e) =>
                  setForm((p) => ({ ...p, local_area_id: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border p-2.5"
              >
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.type ? ` (${a.type})` : ""}
                  </option>
                ))}
              </select>
            </label>
            {field("Activity / Service Date", "date", "date")}
            {tab === "wra" && (
              <label className="block text-sm font-medium">
                Woman Resident
                <select
                  required
                  value={form.resident_id}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, resident_id: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border p-2.5"
                >
                  <option value="">Select resident</option>
                  {residents
                    .filter((r) => String(r.sex).toLowerCase() === "female")
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {[r.first_name, r.middle_name, r.last_name]
                          .filter(Boolean)
                          .join(" ")}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {tab === "wra" && field("Medicine", "medicine")}
            {tab === "iec" && (
              <>
                <label className="block text-sm font-medium">
                  IEC Activity
                  <select
                    value={form.activity_type}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, activity_type: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border p-2.5"
                  >
                    {TYPES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                {field(
                  "Number of Participants",
                  "participants_count",
                  "number",
                )}
              </>
            )}
            {tab === "agency" && (
              <>
                {field("Agency Name *", "agency_name")}
                {field("Purpose", "purpose")}
              </>
            )}
            {tab === "tb" && (
              <>
                <label className="block text-sm font-medium">
                  Resident
                  <select
                    required
                    value={form.resident_id}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, resident_id: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border p-2.5"
                  >
                    <option value="">Select resident</option>
                    {residents.map((r) => (
                      <option key={r.id} value={r.id}>
                        {[r.first_name, r.middle_name, r.last_name]
                          .filter(Boolean)
                          .join(" ")}
                      </option>
                    ))}
                  </select>
                </label>
                {field("Referral Facility", "referral_facility")}
                <label className="block text-sm font-medium">
                  Status
                  <select
                    value={form.referral_status}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        referral_status: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border p-2.5"
                  >
                    <option value="referred">Referred</option>
                    <option value="completed">Completed</option>
                    <option value="declined">Declined</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
              </>
            )}
            <label className="block text-sm font-medium md:col-span-2">
              Remarks
              <textarea
                value={form.remarks}
                onChange={(e) =>
                  setForm((p) => ({ ...p, remarks: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border p-2.5"
                rows="2"
              />
            </label>
          </div>
          {error && (
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}
          {success && (
            <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">
              {success}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              disabled={saving || loading || !areas.length}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
            >
              <Save size={16} />
              {saving
                ? editingRecord
                  ? "Updating..."
                  : "Saving..."
                : editingRecord
                  ? "Update Record"
                  : "Save Record"}
            </button>
            {editingRecord && (
              <button
                type="button"
                onClick={cancelEdit}
                className="rounded-lg border px-4 py-2.5 text-sm font-semibold text-gray-700"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
        <section className="rounded-xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <ClipboardList size={18} />
            Recent Community Records
          </h2>
          {loading ? (
            <p>Loading…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-gray-500">No community records yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left">
                    <th className="p-2">Type</th>
                    <th className="p-2">Date</th>
                    <th className="p-2">Purok / Sitio</th>
                    <th className="p-2">Resident / Agency</th>
                    <th className="p-2">Details</th>
                    <th className="p-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r._kind}-${r.id}`} className="border-t">
                      <td className="p-2">
                        {r._kind === "wra"
                          ? "WRA Deworming"
                          : r._kind === "iec"
                            ? TYPES.find((x) => x[0] === r.activity_type)?.[1]
                            : r._kind === "agency"
                              ? "Agency Coordination"
                              : "TB-DOTS Referral"}
                      </td>
                      <td className="p-2">
                        {r.date_given ||
                          r.activity_date ||
                          r.coordination_date ||
                          r.referral_date}
                      </td>
                      <td className="p-2">{r.local_area_name}</td>
                      <td className="p-2">
                        {r._kind === "wra" || r._kind === "tb"
                          ? personName(r.resident_id)
                          : r._kind === "agency"
                            ? r.agency_name
                            : "—"}
                      </td>
                      <td className="p-2">
                        {r.medicine ||
                          r.purpose ||
                          r.referral_facility ||
                          r.remarks ||
                          `${r.participants_count || 0} participants`}
                      </td>
                      <td className="p-2">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(r)}
                            className="rounded border px-2 py-1 text-xs font-medium hover:bg-blue-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteRecord(r)}
                            className="rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
