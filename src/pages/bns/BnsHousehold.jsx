import { useCallback, useEffect, useRef, useState } from "react";
import Dexie from "dexie";
import {
  Home,
  Search,
  Users,
  Eye,
  X,
  RefreshCw,
  Cloud,
  CloudOff,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

// Separate server-only snapshot: never replay or overlay old BNS mutations.
const db = new Dexie("mchms-bns-households-readonly-v1");
db.version(1).stores({ snapshots: "userId" });
function readHouseholdPendingQueue(userId) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open("mchms-bns-households-v1");
    request.onerror = () =>
      reject(request.error || new Error("Unable to open offline storage."));
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("queue")) {
        db.close();
        reject(new Error("Household offline queue was not found."));
        return;
      }
      const transaction = db.transaction("queue", "readonly");
      const query = transaction.objectStore("queue").getAll();
      query.onsuccess = () => {
        resolve(
          (query.result || [])
            .filter((entry) => String(entry.userId) === String(userId))
            .sort((a, b) =>
              String(a.createdAt || "").localeCompare(
                String(b.createdAt || ""),
              ),
            ),
        );
      };
      query.onerror = () =>
        reject(query.error || new Error("Unable to read queued changes."));
      transaction.oncomplete = () => db.close();
      transaction.onabort = () => db.close();
    };
  });
}

const inputClass =
  "w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-100";

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

function getUser() {
  try {
    const stored = localStorage.getItem("user");
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

async function allRows(makeQuery) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
}
const PAGE_SIZE = 8;

function Pagination({ page, total, onPageChange, label }) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(page * PAGE_SIZE, total);
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-gray-500">
        Showing {start}–{end} of {total} {label}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
          className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <span className="min-w-[90px] text-center text-xs font-medium text-gray-600">
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          onClick={() => onPageChange((p) => Math.min(pageCount, p + 1))}
          disabled={page >= pageCount}
          className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

function BnsHousehold() {
  const [user] = useState(getUser);
  const userId = user?.role === "bns" ? String(user.id ?? "") : "";
  const [snapshot, setSnapshot] = useState({
    households: [],
    areas: [],
    residents: {},
  });
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [syncError, setSyncError] = useState("");
  const [legacyPending, setLegacyPending] = useState(0);
  const [search, setSearch] = useState("");
  const [householdPage, setHouseholdPage] = useState(1);
  const [residentPage, setResidentPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const busy = useRef(false);
  const loadData = useCallback(
    async (remote = true) => {
      if (!userId || busy.current) return;
      busy.current = true;
      setLoading(true);
      setSyncError("");
      try {
        const cached = await db.snapshots.get(userId);
        if (cached) setSnapshot(cached);
        if (!remote || !navigator.onLine) {
          if (!cached)
            setSyncError(
              "Connect to the internet to download your assigned records first.",
            );
          return;
        }
        const assignments = await allRows(() =>
          supabase
            .from("worker_area_assignments")
            .select("id,local_area_id")
            .eq("worker_id", user.id)
            .eq("is_active", true)
            .order("id"),
        );
        const ids = [...new Set(assignments.map((a) => a.local_area_id))];
        const areas = [],
          households = [],
          residents = {};
        for (let i = 0; i < ids.length; i += 100) {
          const batch = ids.slice(i, i + 100);
          areas.push(
            ...(await allRows(() =>
              supabase
                .from("local_areas")
                .select("*,barangays(name)")
                .in("id", batch)
                .order("id"),
            )),
          );
          households.push(
            ...(await allRows(() =>
              supabase
                .from("households")
                .select("*")
                .in("local_area_id", batch)
                .eq("is_archived", false)
                .order("id"),
            )),
          );
        }
        for (let i = 0; i < households.length; i += 100) {
          const batch = households.slice(i, i + 100).map((h) => h.id);
          const members = await allRows(() =>
            supabase
              .from("residents")
              .select("*")
              .in("household_id", batch)
              .eq("is_archived", false)
              .order("id"),
          );
          for (const r of members)
            (residents[String(r.household_id)] ??= []).push(r);
        }
        const areaMap = new Map(areas.map((a) => [String(a.id), a]));
        const next = {
          userId,
          areas,
          residents,
          households: households.map((h) => ({
            ...h,
            local_areas: areaMap.get(String(h.local_area_id)),
            resident_count: (residents[String(h.id)] || []).length,
          })),
        };
        setSnapshot(next);
        await db.snapshots.put(next);
      } catch (error) {
        setSyncError(
          `Unable to refresh records: ${error.message}. Cached records may be outdated.`,
        );
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [userId, user],
  );
  useEffect(() => {
    if (!userId) return;
    void loadData(true);
    readHouseholdPendingQueue(userId)
      .then((rows) => setLegacyPending(rows.length))
      .catch(() => {});
    const connected = () => {
      setOnline(true);
      void loadData(true);
    };
    const disconnected = () => setOnline(false);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    return () => {
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
    };
  }, [userId, loadData]);
  const { households, areas: localAreas } = snapshot;
  const selectedHousehold = households.find((h) => String(h.id) === selectedId);
  const showDetailsModal = Boolean(selectedHousehold);
  const residents = snapshot.residents[selectedId] || [];
  const residentsLoading = false;
  const viewHousehold = (h) => {
    setResidentPage(1);
    setSelectedId(String(h.id));
  };
  const closeDetails = () => {
    setSelectedId(null);
    setResidentPage(1);
  };
  const filteredHouseholds = households.filter((h) =>
    [h.household_code, h.household_head, h.local_areas?.name].some((v) =>
      String(v || "")
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  );
  const householdPageCount = Math.max(
    1,
    Math.ceil(filteredHouseholds.length / PAGE_SIZE),
  );
  const pagedHouseholds = filteredHouseholds.slice(
    (householdPage - 1) * PAGE_SIZE,
    householdPage * PAGE_SIZE,
  );
  const residentPageCount = Math.max(
    1,
    Math.ceil(residents.length / PAGE_SIZE),
  );
  const pagedResidents = residents.slice(
    (residentPage - 1) * PAGE_SIZE,
    residentPage * PAGE_SIZE,
  );
  useEffect(() => {
    setHouseholdPage((page) => Math.min(page, householdPageCount));
  }, [householdPageCount]);
  useEffect(() => {
    setResidentPage((page) => Math.min(page, residentPageCount));
  }, [residentPageCount, selectedId]);
  if (!userId)
    return (
      <DashboardLayout>
        <div className="p-6 text-red-600">A valid BNS session is required.</div>
      </DashboardLayout>
    );
  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* OFFLINE STATUS */}

        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-4 text-sm">
          <span
            className={`inline-flex items-center gap-2 font-semibold ${
              online ? "text-green-700" : "text-amber-700"
            }`}
          >
            {online ? <Cloud size={18} /> : <CloudOff size={18} />}

            {online ? "Online" : "Offline"}
          </span>

          <span className="rounded-full bg-green-50 px-3 py-1 text-green-700">
            Read-only access
          </span>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={!online || loading}
            className={secondaryButton}
          >
            <RefreshCw size={16} /> Refresh records
          </button>
          {legacyPending > 0 && (
            <p className="w-full text-amber-700">
              {legacyPending} old pending changes retained for IT review. They
              will not be uploaded by this page.
            </p>
          )}
          {syncError && (
            <p className="w-full text-sm text-red-600">{syncError}</p>
          )}
        </div>

        {/* PAGE HEADER */}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-100">
              <Home className="h-6 w-6 text-green-600" />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-gray-800">Households</h1>

              <p className="text-sm text-gray-500">
                View households and household members in your assigned areas
              </p>
            </div>
          </div>
        </div>

        {/* ASSIGNED AREAS */}

        <div className="rounded-xl border border-green-100 bg-green-50 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Users size={18} className="text-green-600" />

            <span className="text-sm font-medium text-gray-700">
              Assigned Purok/Sitio:
            </span>

            <div className="flex flex-wrap gap-2">
              {localAreas.length > 0 ? (
                localAreas.map((area) => (
                  <span
                    key={area.id}
                    className="rounded-full bg-white px-3 py-1 text-xs font-medium text-green-700 shadow-sm"
                  >
                    {area.name}
                    {area.barangays?.name ? ` - ${area.barangays.name}` : ""}
                  </span>
                ))
              ) : (
                <span className="text-sm text-gray-500">
                  No assigned Purok/Sitio
                </span>
              )}
            </div>
          </div>
        </div>

        {/* SEARCH */}

        <div className="relative">
          <Search
            size={19}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />

          <input
            type="text"
            placeholder="Search household code, household head, or Purok/Sitio..."
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setHouseholdPage(1);
            }}
            className={`${inputClass} py-3 pl-10`}
          />
        </div>

        {/* HOUSEHOLDS TABLE */}

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead className="bg-gray-50">
                <tr className="border-b">
                  {[
                    "Household Code",
                    "Household Head",
                    "Purok/Sitio",
                    "Barangay",
                    "Members",
                    "View",
                  ].map((heading) => (
                    <th
                      key={heading}
                      className="px-5 py-4 text-left text-xs font-semibold uppercase text-gray-500"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-10 text-center text-sm text-gray-500"
                    >
                      Loading households...
                    </td>
                  </tr>
                ) : filteredHouseholds.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center">
                      <Home className="mx-auto mb-3 h-10 w-10 text-gray-300" />

                      <p className="text-sm font-medium text-gray-600">
                        No households found
                      </p>

                      <p className="mt-1 text-xs text-gray-400">
                        No matching active households in your assigned areas.
                      </p>
                    </td>
                  </tr>
                ) : (
                  pagedHouseholds.map((household) => (
                    <tr
                      key={household.id}
                      className="border-b last:border-0 hover:bg-gray-50"
                    >
                      <td className="px-5 py-4 text-sm font-medium text-gray-800">
                        {household.household_code}

                        {household._pending && (
                          <span className="ml-2 text-xs text-amber-600">
                            Pending
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4 text-sm text-gray-700">
                        {household.household_head || "No household head"}
                      </td>

                      <td className="px-5 py-4 text-sm text-gray-600">
                        {household.local_areas?.name || "-"}
                      </td>

                      <td className="px-5 py-4 text-sm text-gray-600">
                        {household.local_areas?.barangays?.name || "-"}
                      </td>

                      <td className="px-5 py-4">
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-700">
                          <Users size={14} />
                          {household.resident_count ?? 0}
                        </span>
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => viewHousehold(household)}
                            title="View Household"
                            className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                          >
                            <Eye size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={householdPage}
            total={filteredHouseholds.length}
            onPageChange={setHouseholdPage}
            label="households"
          />
        </div>

        {showDetailsModal && selectedHousehold && (
          <div className="fixed inset-0 z-50 bg-black/50 p-3 sm:p-5">
            <div className="mx-auto flex h-full max-h-[96vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              {/* HEADER */}

              <div className="flex shrink-0 items-center justify-between border-b bg-white px-6 py-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-green-100">
                    <Home className="h-6 w-6 text-green-600" />
                  </div>

                  <div>
                    <h2 className="text-xl font-bold text-gray-800">
                      Household Details
                    </h2>

                    <p className="text-sm text-gray-500">
                      {selectedHousehold.household_code}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={closeDetails}
                  className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"
                >
                  <X size={24} />
                </button>
              </div>

              {/* CONTENT */}

              <div className="flex-1 overflow-y-auto bg-gray-50 p-6">
                {/* HOUSEHOLD INFORMATION */}

                <div className="mb-6 rounded-xl border border-gray-200 bg-white p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <Home size={19} className="text-green-600" />

                    <h3 className="font-semibold text-gray-800">
                      Household Information
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {[
                      ["Household Code", selectedHousehold.household_code],
                      ["Household Head", selectedHousehold.household_head],
                      ["Contact Number", selectedHousehold.contact_number],
                      [
                        "Barangay",
                        selectedHousehold.local_areas?.barangays?.name,
                      ],
                      ["Purok/Sitio", selectedHousehold.local_areas?.name],
                      ["Address", selectedHousehold.address],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <p className="text-xs font-medium uppercase text-gray-400">
                          {label}
                        </p>

                        <p className="mt-1 break-words text-sm font-semibold text-gray-800">
                          {value || "-"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* RESIDENTS */}

                <div className="rounded-xl border border-gray-200 bg-white">
                  <div className="flex flex-col gap-3 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-green-100">
                        <Users size={18} className="text-green-600" />
                      </div>

                      <div>
                        <h3 className="font-semibold text-gray-800">
                          Household Members
                        </h3>

                        <p className="text-xs text-gray-500">
                          {residents.length} member
                          {residents.length !== 1 ? "s" : ""}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px]">
                      <thead className="bg-gray-50">
                        <tr className="border-b">
                          {[
                            "Name",
                            "Sex",
                            "Birth Date",
                            "Civil Status",
                            "Relationship",
                            "Contact",
                          ].map((heading) => (
                            <th
                              key={heading}
                              className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500"
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>

                      <tbody>
                        {residentsLoading ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-5 py-10 text-center text-sm text-gray-500"
                            >
                              Loading household members...
                            </td>
                          </tr>
                        ) : residents.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-10 text-center">
                              <Users className="mx-auto mb-3 h-10 w-10 text-gray-300" />

                              <p className="text-sm font-medium text-gray-600">
                                No household members yet
                              </p>

                              <p className="mt-1 text-xs text-gray-400">
                                No active members are registered.
                              </p>
                            </td>
                          </tr>
                        ) : (
                          pagedResidents.map((resident) => (
                            <tr
                              key={resident.id}
                              className="border-b last:border-0 hover:bg-gray-50"
                            >
                              <td className="px-5 py-4">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium text-gray-800">
                                    {resident.first_name}{" "}
                                    {resident.middle_name
                                      ? `${resident.middle_name} `
                                      : ""}
                                    {resident.last_name}
                                  </span>

                                  {resident._pending && (
                                    <span className="text-xs text-amber-600">
                                      Pending
                                    </span>
                                  )}

                                  {resident.is_household_head && (
                                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700">
                                      HEAD
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="px-5 py-4 text-sm text-gray-600">
                                {resident.sex || "-"}
                              </td>

                              <td className="px-5 py-4 text-sm text-gray-600">
                                {resident.birth_date || "-"}
                              </td>

                              <td className="px-5 py-4 text-sm text-gray-600">
                                {resident.civil_status || "-"}
                              </td>

                              <td className="px-5 py-4 text-sm text-gray-600">
                                {resident.relationship_to_head || "-"}
                              </td>

                              <td className="px-5 py-4 text-sm text-gray-600">
                                {resident.contact_number || "-"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={residentPage}
                    total={residents.length}
                    onPageChange={setResidentPage}
                    label="members"
                  />
                </div>
              </div>

              {/* FOOTER */}

              <div className="flex shrink-0 justify-end border-t bg-white px-6 py-4">
                <button
                  type="button"
                  onClick={closeDetails}
                  className={secondaryButton}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

export default BnsHousehold;
