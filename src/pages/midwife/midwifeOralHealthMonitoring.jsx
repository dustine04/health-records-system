import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ClipboardCheck,
  Plus,
  RefreshCw,
  Search,
  Stethoscope,
  X,
} from "lucide-react";
import DashboardLayout from "../../components/DashboardLayout";
import { supabase } from "../../lib/supabase";

const getAssignedBarangayIds = (user) => {
  const ids = [
    ...(Array.isArray(user?.barangay_ids) ? user.barangay_ids : []),
    ...(Array.isArray(user?.assigned_barangays)
      ? user.assigned_barangays.map((item) =>
          item && typeof item === "object" ? item.id : item,
        )
      : []),
    ...(user?.barangay_id != null ? [user.barangay_id] : []),
  ];
  return [...new Set(ids.filter((id) => id != null).map(String))];
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const emptyForm = () => ({
  service_date: today(),
  resident_id: "",
  client_name: "",
  birth_date: "",
  sex: "",
  is_pregnant: false,
  oral_examination_done: false,
  dmft_case: false,
  dmft_score: "",
  rehabilitation_done: false,
  orally_fit_after_rehabilitation: false,
  bohc_received: false,
  bohc_type: "",
  remarks: "",
});

const ageOnDate = (birthDate, serviceDate) => {
  if (!birthDate || !serviceDate) return null;
  const birth = new Date(`${birthDate}T00:00:00`);
  const visit = new Date(`${serviceDate}T00:00:00`);
  if (
    Number.isNaN(birth.getTime()) ||
    Number.isNaN(visit.getTime()) ||
    visit < birth
  )
    return null;
  let years = visit.getFullYear() - birth.getFullYear();
  let months = visit.getMonth() - birth.getMonth();
  if (visit.getDate() < birth.getDate()) months--;
  if (months < 0) {
    years--;
    months += 12;
  }
  return { years, months, totalMonths: years * 12 + months };
};

const fullName = (resident) =>
  [resident?.first_name, resident?.middle_name, resident?.last_name]
    .filter(Boolean)
    .join(" ");

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

function Field({ label, children }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}

function Toggle({ checked, onChange, children }) {
  return (
    <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-teal-700"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

export default function MidwifeOralHealthMonitoring({ user: userProp = null }) {
  const [user, setUser] = useState(userProp);
  const [records, setRecords] = useState([]);
  const [residents, setResidents] = useState([]);
  const [barangays, setBarangays] = useState([]);
  const [localAreas, setLocalAreas] = useState([]);
  const [householdOptions, setHouseholdOptions] = useState([]);
  const [showRegistration, setShowRegistration] = useState(false);
  const [registrationMode, setRegistrationMode] = useState("existing");
  const [registrationSaving, setRegistrationSaving] = useState(false);
  const [registrationError, setRegistrationError] = useState("");
  const [registration, setRegistration] = useState({
    household_id: "",
    household_code: "",
    household_head: "",
    barangay_id: "",
    local_area_id: "",
    address: "",
    household_contact: "",
    first_name: "",
    middle_name: "",
    last_name: "",
    sex: "Male",
    birth_date: "",
    civil_status: "",
    relationship_to_head: "Household Head",
    resident_contact: "",
    is_household_head: true,
  });
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [search, setSearch] = useState("");
  const [residentSearch, setResidentSearch] = useState("");
  const [showResidentSuggestions, setShowResidentSuggestions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [residentsLoading, setResidentsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (userProp?.id) {
      setUser(userProp);
      return;
    }
    try {
      const storedUser = localStorage.getItem("user");
      const parsed = storedUser ? JSON.parse(storedUser) : null;
      setUser(parsed?.id ? parsed : null);
    } catch {
      setUser(null);
    }
  }, [userProp]);

  // Midwives are restricted to their assigned barangay; Nurses retain district scope.
  const loadResidents = useCallback(async () => {
    const role = String(user?.role || "").toLowerCase();
    const isMidwife = role === "midwife";
    const isNurse = role === "nurse";
    if (!user?.id || (!isMidwife && !isNurse)) {
      setResidents([]);
      throw new Error("A valid Midwife or Nurse account is required.");
    }
    const assignedBarangayIds = isMidwife ? getAssignedBarangayIds(user) : [];
    if (isMidwife && (!user?.district_id || assignedBarangayIds.length === 0)) {
      setResidents([]);
      setHouseholdOptions([]);
      setBarangays([]);
      setLocalAreas([]);
      throw new Error(
        "Your Midwife account has no active barangay assignments. Please sign in again or ask the administrator to check your assignments.",
      );
    }
    if (isNurse && !user?.district_id) {
      setResidents([]);
      throw new Error("Your Nurse account has no assigned district.");
    }

    setResidentsLoading(true);
    try {
      let barangayQuery = supabase
        .from("barangays")
        .select("id,name,district_id");
      barangayQuery = isMidwife
        ? barangayQuery
            .in("id", assignedBarangayIds)
            .eq("district_id", user.district_id)
        : barangayQuery.eq("district_id", user.district_id);
      const { data: barangays, error: barangayError } = await barangayQuery;
      if (barangayError) throw barangayError;

      setBarangays(barangays || []);
      const barangayIds = (barangays || []).map((row) => row.id);
      if (!barangayIds.length) {
        setResidents([]);
        return;
      }

      const { data: areas, error: areaError } = await supabase
        .from("local_areas")
        .select("id,name,barangay_id")
        .in("barangay_id", barangayIds);
      if (areaError) throw areaError;

      setLocalAreas(areas || []);
      const areaIds = (areas || []).map((row) => row.id);
      if (!areaIds.length) {
        setResidents([]);
        setHouseholdOptions([]);
        return;
      }

      const { data: households, error: householdError } = await supabase
        .from("households")
        .select("id,household_code,household_head,local_area_id,is_archived")
        .eq("is_archived", false)
        .in("local_area_id", areaIds);
      if (householdError) throw householdError;

      const householdIds = (households || []).map((row) => row.id);
      const areaById = new Map(
        (areas || []).map((row) => [String(row.id), row]),
      );
      const barangayById = new Map(
        (barangays || []).map((row) => [String(row.id), row]),
      );
      const householdOptionsWithArea = (households || []).map((house) => {
        const area = areaById.get(String(house.local_area_id));
        const barangay = area
          ? barangayById.get(String(area.barangay_id))
          : null;
        return {
          ...house,
          local_area_name: area?.name || "",
          barangay_name: barangay?.name || "",
        };
      });
      if (!householdIds.length) {
        setResidents([]);
        return;
      }

      const { data: residentRows, error: residentError } = await supabase
        .from("residents")
        .select(
          "id,household_id,first_name,middle_name,last_name,sex,birth_date,is_archived,is_household_head,relationship_to_head",
        )
        .eq("is_archived", false)
        .in("household_id", householdIds)
        .order("last_name", { ascending: true })
        .order("first_name", { ascending: true });
      if (residentError) throw residentError;

      // Prefer the name of the resident explicitly marked as household head.
      // Fall back to households.household_head for legacy records.
      const headNameByHousehold = new Map();
      (residentRows || [])
        .filter(
          (row) =>
            row.is_household_head === true ||
            String(row.relationship_to_head || "")
              .trim()
              .toLowerCase() === "household head",
        )
        .forEach((row) => {
          const name = [row.first_name, row.middle_name, row.last_name]
            .filter(Boolean)
            .join(" ")
            .trim();
          if (name) headNameByHousehold.set(String(row.household_id), name);
        });
      setHouseholdOptions(
        householdOptionsWithArea.map((house) => ({
          ...house,
          household_head:
            headNameByHousehold.get(String(house.id)) ||
            house.household_head ||
            "",
        })),
      );

      const householdById = new Map(
        (households || []).map((row) => [String(row.id), row]),
      );

      setResidents(
        (residentRows || []).map((resident) => {
          const household = householdById.get(String(resident.household_id));
          const area = household
            ? areaById.get(String(household.local_area_id))
            : null;
          const barangay = area
            ? barangayById.get(String(area.barangay_id))
            : null;
          return {
            ...resident,
            household_code: household?.household_code || "",
            local_area_name: area?.name || "",
            barangay_name: barangay?.name || "",
            local_area_id: household?.local_area_id || null,
          };
        }),
      );
    } finally {
      setResidentsLoading(false);
    }
  }, [user]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (
        !user?.id ||
        !["midwife", "nurse"].includes(String(user.role || "").toLowerCase())
      ) {
        throw new Error(
          "A valid Midwife or Nurse account is required to access Oral Health Services.",
        );
      }

      const scopedResidents = await loadResidents();
      const residentIds = (scopedResidents || []).map(
        (resident) => resident.id,
      );
      if (!residentIds.length) {
        setRecords([]);
        return;
      }
      const recordRows = [];
      for (let offset = 0; offset < residentIds.length; offset += 500) {
        const { data, error: recordsError } = await supabase
          .from("oral_health_services")
          .select("*")
          .in("resident_id", residentIds.slice(offset, offset + 500))
          .order("service_date", { ascending: false })
          .order("id", { ascending: false });
        if (recordsError) throw recordsError;
        recordRows.push(...(data || []));
      }
      setRecords(recordRows);
    } catch (e) {
      setRecords([]);
      setError(e?.message || "Unable to load oral-health records.");
    } finally {
      setLoading(false);
    }
  }, [user, loadResidents]);

  useEffect(() => {
    if (user) void loadRecords();
    else setLoading(false);
  }, [user, loadRecords]);

  const setField = (name, value) =>
    setForm((current) => ({ ...current, [name]: value }));

  const startNew = () => {
    setEditingId(null);
    setForm(emptyForm());
    setResidentSearch("");
    setShowResidentSuggestions(false);
    setError("");
    setNotice("");
    setShowForm(true);
  };

  const openRegistration = () => {
    setRegistrationError("");
    setRegistration({
      household_id: "",
      household_code: "",
      household_head: "",
      barangay_id: "",
      local_area_id: "",
      address: "",
      household_contact: "",
      first_name: "",
      middle_name: "",
      last_name: "",
      sex: "Male",
      birth_date: "",
      civil_status: "",
      relationship_to_head: "Household Head",
      resident_contact: "",
      is_household_head: true,
    });
    setRegistrationMode("existing");
    setShowRegistration(true);
  };

  const setRegistrationField = (name, value) =>
    setRegistration((current) => ({ ...current, [name]: value }));

  const saveNewHouseholdResident = async (event) => {
    event.preventDefault();
    setRegistrationSaving(true);
    setRegistrationError("");
    try {
      const required = [
        registration.first_name,
        registration.last_name,
        registration.birth_date,
      ];
      if (required.some((value) => !String(value || "").trim())) {
        throw new Error(
          "Enter the resident's first name, last name, and date of birth.",
        );
      }
      if (
        new Date(`${registration.birth_date}T00:00:00`) >
        new Date(`${today()}T23:59:59`)
      ) {
        throw new Error("Date of birth cannot be in the future.");
      }

      let householdId = registration.household_id;
      let householdCode = "";
      if (registrationMode === "new") {
        if (
          !registration.household_code.trim() ||
          !registration.barangay_id ||
          !registration.local_area_id
        ) {
          throw new Error(
            "Enter a household code, select a Barangay, and select its Purok/Sitio.",
          );
        }
        const selectedArea = localAreas.find(
          (area) => String(area.id) === String(registration.local_area_id),
        );
        if (
          !selectedArea ||
          !barangays.some(
            (b) => String(b.id) === String(registration.barangay_id),
          ) ||
          String(selectedArea.barangay_id) !== String(registration.barangay_id)
        ) {
          throw new Error(
            "The selected Purok/Sitio does not belong to the selected Barangay.",
          );
        }
        const headName = [
          registration.first_name,
          registration.middle_name,
          registration.last_name,
        ]
          .filter(Boolean)
          .join(" ");
        const { data: createdHousehold, error: householdError } = await supabase
          .from("households")
          .insert({
            household_code: registration.household_code.trim(),
            household_head:
              (
                registration.household_head ||
                (registration.is_household_head ? headName : "")
              ).trim() || null,
            contact_number: registration.household_contact.trim() || null,
            address: registration.address.trim() || null,
            local_area_id: Number(registration.local_area_id),
            created_by: Number(user.id),
          })
          .select("id,household_code")
          .single();
        if (householdError) throw householdError;
        householdId = createdHousehold.id;
        householdCode =
          createdHousehold.household_code || registration.household_code.trim();
      } else {
        const existingHousehold = householdOptions.find(
          (h) => String(h.id) === String(householdId),
        );
        householdCode = existingHousehold?.household_code || "";
        if (!householdId)
          throw new Error(
            "Select an existing household or choose New Household.",
          );
      }

      const { data: createdResident, error: residentError } = await supabase
        .from("residents")
        .insert({
          household_id: Number(householdId),
          first_name: registration.first_name.trim(),
          middle_name: registration.middle_name.trim() || null,
          last_name: registration.last_name.trim(),
          sex: registration.sex,
          birth_date: registration.birth_date,
          civil_status: registration.civil_status || null,
          relationship_to_head: registration.relationship_to_head || null,
          contact_number: registration.resident_contact.trim() || null,
          is_household_head: Boolean(registration.is_household_head),
        })
        .select(
          "id,household_id,first_name,middle_name,last_name,sex,birth_date,is_archived,is_household_head",
        )
        .single();
      if (residentError) throw residentError;

      if (registration.is_household_head) {
        const residentHeadName = [
          createdResident.first_name,
          createdResident.middle_name,
          createdResident.last_name,
        ]
          .filter(Boolean)
          .join(" ")
          .trim();
        const { error: headUpdateError } = await supabase
          .from("households")
          .update({ household_head: residentHeadName })
          .eq("id", householdId);
        if (headUpdateError) throw headUpdateError;
      }

      const chosenHousehold = householdOptions.find(
        (house) => String(house.id) === String(householdId),
      );
      const chosenArea = localAreas.find(
        (area) =>
          String(area.id) ===
          String(registration.local_area_id || chosenHousehold?.local_area_id),
      );
      const chosenBarangay = barangays.find(
        (barangay) => String(barangay.id) === String(chosenArea?.barangay_id),
      );
      const residentWithHousehold = {
        ...createdResident,
        household_code: householdCode,
        local_area_id: chosenArea?.id || null,
        local_area_name:
          chosenArea?.name || chosenHousehold?.local_area_name || "",
        barangay_name:
          chosenBarangay?.name || chosenHousehold?.barangay_name || "",
      };
      setResidents((current) =>
        [...current, residentWithHousehold].sort((a, b) =>
          fullName(a).localeCompare(fullName(b)),
        ),
      );
      if (registration.is_household_head) {
        setHouseholdOptions((current) =>
          current.map((house) =>
            String(house.id) === String(householdId)
              ? { ...house, household_head: fullName(createdResident) }
              : house,
          ),
        );
      } else if (registrationMode === "new") {
        setHouseholdOptions((current) => [
          ...current,
          {
            id: householdId,
            household_code: householdCode,
            household_head: registration.household_head || "",
            local_area_id: Number(registration.local_area_id),
            local_area_name: chosenArea?.name || "",
            barangay_name: chosenBarangay?.name || "",
          },
        ]);
      }
      setForm((current) => ({
        ...current,
        resident_id: String(createdResident.id),
        client_name: fullName(createdResident),
        birth_date: createdResident.birth_date || "",
        sex: createdResident.sex || "",
      }));
      setResidentSearch(fullName(createdResident));
      setShowResidentSuggestions(false);
      setShowRegistration(false);
      setNotice(
        "Household/resident registration saved. The new resident has been selected.",
      );
    } catch (e) {
      setRegistrationError(
        e?.message || "Unable to register household and resident.",
      );
    } finally {
      setRegistrationSaving(false);
    }
  };

  const startEdit = (record) => {
    setEditingId(record.id);
    setForm({
      ...emptyForm(),
      ...record,
      resident_id: record.resident_id ?? "",
      dmft_score: record.dmft_score ?? "",
    });
    const recordResident = residents.find(
      (row) => String(row.id) === String(record.resident_id),
    );
    setResidentSearch(
      recordResident ? fullName(recordResident) : record.client_name || "",
    );
    setShowResidentSuggestions(false);
    setError("");
    setNotice("");
    setShowForm(true);
  };

  const handleResidentChange = (residentId) => {
    const resident = residents.find(
      (row) => String(row.id) === String(residentId),
    );
    setForm((current) => ({
      ...current,
      resident_id: residentId,
      client_name: resident ? fullName(resident) : "",
      birth_date: resident?.birth_date || "",
      sex: resident?.sex || "",
    }));
    setResidentSearch(resident ? fullName(resident) : "");
    setShowResidentSuggestions(false);
  };

  const filteredResidents = useMemo(() => {
    const q = residentSearch.trim().toLowerCase();
    if (!q) return residents;
    return residents.filter((resident) =>
      [
        fullName(resident),
        resident.household_code,
        resident.barangay_name,
        resident.local_area_name,
        resident.sex,
      ].some((value) =>
        String(value || "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [residents, residentSearch]);

  const calculatedAge = useMemo(
    () => ageOnDate(form.birth_date, form.service_date),
    [form.birth_date, form.service_date],
  );

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [r.client_name, r.service_date, r.bohc_type].some((v) =>
        String(v || "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [records, search]);

  const saveRecord = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (!user?.id)
        throw new Error(
          "User account information is unavailable. Please sign in again.",
        );
      if (!form.resident_id)
        throw new Error(
          "Select a registered resident or create a household and resident from this page.",
        );
      const selectedResident = residents.find(
        (row) => String(row.id) === String(form.resident_id),
      );
      if (!selectedResident && !editingId) {
        throw new Error(
          "The selected resident is not available in your district. Refresh the resident list.",
        );
      }
      if (!form.birth_date || !calculatedAge)
        throw new Error(
          "The resident's date of birth or service date is invalid.",
        );
      if (!form.sex)
        throw new Error(
          "The selected resident has no recorded sex. Update the resident profile before saving.",
        );
      if (
        form.dmft_case &&
        form.dmft_score !== "" &&
        Number(form.dmft_score) < 0
      )
        throw new Error("DMFT score cannot be negative.");
      if (form.orally_fit_after_rehabilitation && !form.rehabilitation_done) {
        throw new Error(
          "Mark rehabilitation as completed before recording an orally fit outcome.",
        );
      }

      const payload = {
        service_date: form.service_date,
        resident_id: Number(form.resident_id),
        client_name: form.client_name.trim(),
        birth_date: form.birth_date,
        sex: form.sex,
        is_pregnant: Boolean(form.is_pregnant),
        oral_examination_done: Boolean(form.oral_examination_done),
        dmft_case: Boolean(form.dmft_case),
        dmft_score:
          form.dmft_case && form.dmft_score !== ""
            ? Number(form.dmft_score)
            : null,
        rehabilitation_done: Boolean(form.rehabilitation_done),
        orally_fit_after_rehabilitation: Boolean(
          form.orally_fit_after_rehabilitation,
        ),
        bohc_received: Boolean(form.bohc_received),
        bohc_type: form.bohc_received ? form.bohc_type || null : null,
        remarks: form.remarks.trim() || null,
        recorded_by: Number(user.id),
      };

      const result = editingId
        ? await supabase
            .from("oral_health_services")
            .update(payload)
            .eq("id", editingId)
        : await supabase.from("oral_health_services").insert(payload);
      if (result.error) throw result.error;

      setNotice(
        editingId ? "Oral-health record updated." : "Oral-health record saved.",
      );
      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm());
      await loadRecords();
    } catch (e) {
      setError(e?.message || "Unable to save oral-health record.");
    } finally {
      setSaving(false);
    }
  };

  const ageLabel = (record) => {
    const age = ageOnDate(record.birth_date, record.service_date);
    if (!age) return "Age unavailable";
    if (age.years === 0) return `${age.months} mo`;
    return `${age.years} yr${age.years === 1 ? "" : "s"}${age.months ? ` ${age.months} mo` : ""}`;
  };

  if (
    user &&
    !["midwife", "nurse"].includes(String(user.role || "").toLowerCase())
  ) {
    return (
      <DashboardLayout>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          A valid Midwife or Nurse account is required to access Oral Health
          Services.
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-2 text-sm font-medium text-teal-700">
              <Stethoscope size={17} /> MIDWIFE / NURSE MODULE
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              Oral Health Services
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Record oral examinations, DMFT findings, rehabilitation outcomes,
              and Basic Oral Health Care (BOHC).
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadRecords()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              disabled={loading}
            >
              <RefreshCw size={16} /> Refresh
            </button>
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus size={17} /> Add Record
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
          >
            {notice}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-sm text-slate-500">Records loaded</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {records.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-sm text-slate-500">BOHC received</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {records.filter((r) => r.bohc_received).length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-sm text-slate-500">
              Oral examination + orally fit
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {
                records.filter(
                  (r) =>
                    r.oral_examination_done &&
                    r.rehabilitation_done &&
                    r.orally_fit_after_rehabilitation,
                ).length
              }
            </div>
          </div>
        </div>

        {showForm && (
          <form
            onSubmit={saveRecord}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {editingId
                    ? "Edit Oral Health Record"
                    : "New Oral Health Record"}
                </h2>
                <p className="text-sm text-slate-500">
                  Select an existing resident registered by the BHW. Age is
                  calculated using date of birth and service date.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close form"
              >
                <X size={19} />
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Date of Service">
                <input
                  className={inputClass}
                  type="date"
                  value={form.service_date}
                  max={today()}
                  onChange={(e) => setField("service_date", e.target.value)}
                  required
                />
              </Field>
              <Field label="Registered Resident">
                <div className="relative">
                  <div className="relative">
                    <input
                      className={`${inputClass} pr-9`}
                      value={residentSearch}
                      onChange={(e) => {
                        setResidentSearch(e.target.value);
                        setShowResidentSuggestions(true);
                        if (form.resident_id) {
                          setForm((current) => ({
                            ...current,
                            resident_id: "",
                            client_name: "",
                            birth_date: "",
                            sex: "",
                          }));
                        }
                      }}
                      onFocus={() => setShowResidentSuggestions(true)}
                      placeholder={
                        residentsLoading
                          ? "Loading residents..."
                          : "Search by resident name, household, barangay, or purok..."
                      }
                      disabled={residentsLoading}
                      autoComplete="off"
                      aria-label="Search registered residents"
                    />
                    <Search
                      size={16}
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </div>
                  {showResidentSuggestions && !residentsLoading && (
                    <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
                      <div className="sticky top-0 border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                        {filteredResidents.length} resident(s) found — type to
                        narrow the list
                      </div>
                      {filteredResidents.length ? (
                        filteredResidents.slice(0, 100).map((resident) => (
                          <button
                            key={resident.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              handleResidentChange(String(resident.id))
                            }
                            className={`block w-full border-b border-slate-50 px-3 py-2 text-left text-sm hover:bg-teal-50 ${String(form.resident_id) === String(resident.id) ? "bg-teal-50" : ""}`}
                          >
                            <span className="block font-medium text-slate-800">
                              {fullName(resident)}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {resident.household_code || "No household code"} ·{" "}
                              {resident.barangay_name || "No barangay"} ·{" "}
                              {resident.local_area_name || "No Purok/Sitio"}
                            </span>
                          </button>
                        ))
                      ) : (
                        <p className="px-3 py-4 text-sm text-slate-500">
                          No matching residents. Try another name or create a
                          new household/resident.
                        </p>
                      )}
                      {filteredResidents.length > 100 && (
                        <p className="px-3 py-2 text-xs text-slate-500">
                          Showing the first 100 matches. Refine your search to
                          see more.
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Search by first name, last name, household code, Barangay, or
                  Purok/Sitio.
                </p>
                <button
                  type="button"
                  onClick={openRegistration}
                  className="mt-2 inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                >
                  <Plus size={14} /> Create Household & Resident
                </button>
              </Field>
              <Field label="Household / Barangay">
                <div className={`${inputClass} min-h-[38px] bg-slate-50`}>
                  {residents.find(
                    (r) => String(r.id) === String(form.resident_id),
                  )
                    ? `${residents.find((r) => String(r.id) === String(form.resident_id)).household_code || "—"} · ${residents.find((r) => String(r.id) === String(form.resident_id)).barangay_name || "—"} · ${residents.find((r) => String(r.id) === String(form.resident_id)).local_area_name || "—"}`
                    : "Select a resident"}
                </div>
              </Field>
              <Field label="Client Full Name">
                <input
                  className={`${inputClass} bg-slate-50`}
                  value={form.client_name}
                  readOnly
                  required
                />
              </Field>
              <Field label="Date of Birth">
                <input
                  className={`${inputClass} bg-slate-50`}
                  type="date"
                  value={form.birth_date}
                  readOnly
                  required
                />
              </Field>
              <Field label="Sex">
                <input
                  className={`${inputClass} bg-slate-50`}
                  value={form.sex}
                  readOnly
                  required
                />
              </Field>
              <Field label="Age at Service">
                <div className={`${inputClass} bg-slate-50`}>
                  {calculatedAge
                    ? `${calculatedAge.years} year(s), ${calculatedAge.months} month(s)`
                    : "Select a resident"}
                </div>
              </Field>
            </div>

            <div className="mt-5">
              <Toggle
                checked={form.is_pregnant}
                onChange={(v) => setField("is_pregnant", v)}
              >
                Client is currently pregnant (for FHSIS Section D, Indicator 9).
              </Toggle>
            </div>
            <div className="mt-6 grid gap-3 md:grid-cols-2">
              <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                <h3 className="font-semibold text-slate-800">
                  Oral Examination and DMFT
                </h3>
                <Toggle
                  checked={form.oral_examination_done}
                  onChange={(v) => setField("oral_examination_done", v)}
                >
                  Oral examination performed
                </Toggle>
                <Toggle
                  checked={form.dmft_case}
                  onChange={(v) => setField("dmft_case", v)}
                >
                  DMFT case identified
                </Toggle>
                {form.dmft_case && (
                  <Field label="DMFT Score (optional)">
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      step="1"
                      value={form.dmft_score}
                      onChange={(e) => setField("dmft_score", e.target.value)}
                    />
                  </Field>
                )}
              </div>
              <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                <h3 className="font-semibold text-slate-800">
                  Rehabilitation Outcome
                </h3>
                <Toggle
                  checked={form.rehabilitation_done}
                  onChange={(v) => setField("rehabilitation_done", v)}
                >
                  Oral rehabilitation completed
                </Toggle>
                <Toggle
                  checked={form.orally_fit_after_rehabilitation}
                  onChange={(v) =>
                    setField("orally_fit_after_rehabilitation", v)
                  }
                >
                  Client assessed as orally fit after rehabilitation
                </Toggle>
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-slate-50 p-4">
              <h3 className="mb-3 font-semibold text-slate-800">
                Basic Oral Health Care (BOHC)
              </h3>
              <Toggle
                checked={form.bohc_received}
                onChange={(v) => setField("bohc_received", v)}
              >
                Client received BOHC during this service
              </Toggle>
              {form.bohc_received && (
                <div className="mt-3">
                  <Field label="BOHC Service Provided">
                    <select
                      className={inputClass}
                      value={form.bohc_type}
                      onChange={(e) => setField("bohc_type", e.target.value)}
                    >
                      <option value="">Select service</option>
                      <option value="Oral health education">
                        Oral health education
                      </option>
                      <option value="Oral hygiene instruction">
                        Oral hygiene instruction
                      </option>
                      <option value="Fluoride application">
                        Fluoride application
                      </option>
                      <option value="Oral prophylaxis">Oral prophylaxis</option>
                      <option value="Other BOHC">Other BOHC</option>
                    </select>
                  </Field>
                </div>
              )}
            </div>

            <div className="mt-4">
              <Field label="Remarks / Findings">
                <textarea
                  className={inputClass}
                  rows={3}
                  value={form.remarks}
                  onChange={(e) => setField("remarks", e.target.value)}
                  placeholder="Additional findings, treatment, or referral notes"
                />
              </Field>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || residentsLoading}
                className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {saving
                  ? "Saving…"
                  : editingId
                    ? "Update Record"
                    : "Save Record"}
              </button>
            </div>
          </form>
        )}

        {showRegistration && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-3 sm:p-5">
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Create Household & Resident
                  </h2>
                  <p className="text-xs text-slate-500">
                    Register the household and resident without leaving Oral
                    Health Services.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRegistration(false)}
                  disabled={registrationSaving}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X size={19} />
                </button>
              </div>
              <form
                onSubmit={saveNewHouseholdResident}
                className="min-h-0 space-y-5 overflow-y-auto p-5"
              >
                {registrationError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                  >
                    {registrationError}
                  </div>
                )}
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700">
                    Household option
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setRegistrationMode("existing")}
                      className={`rounded-lg px-3 py-2 text-sm ${registrationMode === "existing" ? "bg-teal-700 text-white" : "border border-slate-300 text-slate-700"}`}
                    >
                      Add to existing household
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegistrationMode("new")}
                      className={`rounded-lg px-3 py-2 text-sm ${registrationMode === "new" ? "bg-teal-700 text-white" : "border border-slate-300 text-slate-700"}`}
                    >
                      Create new household
                    </button>
                  </div>
                </div>
                {registrationMode === "existing" ? (
                  <Field label="Existing Household">
                    <select
                      className={inputClass}
                      value={registration.household_id}
                      onChange={(e) =>
                        setRegistrationField("household_id", e.target.value)
                      }
                      required
                    >
                      <option value="">Select household</option>
                      {householdOptions.map((house) => (
                        <option key={house.id} value={house.id}>
                          {house.household_code || `Household #${house.id}`} —{" "}
                          {house.household_head || "No head name"} ·{" "}
                          {house.barangay_name || "No barangay"} /{" "}
                          {house.local_area_name || "No Purok/Sitio"}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                    <h3 className="font-semibold text-slate-800">
                      New Household Information
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Household Code">
                        <input
                          className={inputClass}
                          value={registration.household_code}
                          onChange={(e) =>
                            setRegistrationField(
                              "household_code",
                              e.target.value,
                            )
                          }
                          required
                        />
                      </Field>
                      <Field label="Barangay">
                        <select
                          className={inputClass}
                          value={registration.barangay_id}
                          onChange={(e) => {
                            setRegistrationField("barangay_id", e.target.value);
                            setRegistrationField("local_area_id", "");
                          }}
                          required
                        >
                          <option value="">Select barangay</option>
                          {barangays.map((barangay) => (
                            <option key={barangay.id} value={barangay.id}>
                              {barangay.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Purok / Sitio">
                        <select
                          className={inputClass}
                          value={registration.local_area_id}
                          onChange={(e) =>
                            setRegistrationField(
                              "local_area_id",
                              e.target.value,
                            )
                          }
                          required
                          disabled={!registration.barangay_id}
                        >
                          <option value="">
                            {registration.barangay_id
                              ? "Select Purok/Sitio"
                              : "Select barangay first"}
                          </option>
                          {localAreas
                            .filter(
                              (area) =>
                                String(area.barangay_id) ===
                                String(registration.barangay_id),
                            )
                            .map((area) => (
                              <option key={area.id} value={area.id}>
                                {area.name}
                                {area.type ? ` (${area.type})` : ""}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label="Household Head Name (optional)">
                        <input
                          className={inputClass}
                          value={registration.household_head}
                          onChange={(e) =>
                            setRegistrationField(
                              "household_head",
                              e.target.value,
                            )
                          }
                          placeholder="Defaults to resident name"
                        />
                      </Field>
                      <Field label="Household Contact Number">
                        <input
                          className={inputClass}
                          inputMode="numeric"
                          maxLength={11}
                          value={registration.household_contact}
                          onChange={(e) =>
                            setRegistrationField(
                              "household_contact",
                              e.target.value.replace(/\D/g, "").slice(0, 11),
                            )
                          }
                        />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="Complete Address">
                          <input
                            className={inputClass}
                            value={registration.address}
                            onChange={(e) =>
                              setRegistrationField("address", e.target.value)
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  </div>
                )}
                <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                  <h3 className="font-semibold text-slate-800">
                    Resident Information
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="First Name">
                      <input
                        className={inputClass}
                        value={registration.first_name}
                        onChange={(e) =>
                          setRegistrationField("first_name", e.target.value)
                        }
                        required
                      />
                    </Field>
                    <Field label="Middle Name">
                      <input
                        className={inputClass}
                        value={registration.middle_name}
                        onChange={(e) =>
                          setRegistrationField("middle_name", e.target.value)
                        }
                      />
                    </Field>
                    <Field label="Last Name">
                      <input
                        className={inputClass}
                        value={registration.last_name}
                        onChange={(e) =>
                          setRegistrationField("last_name", e.target.value)
                        }
                        required
                      />
                    </Field>
                    <Field label="Sex">
                      <select
                        className={inputClass}
                        value={registration.sex}
                        onChange={(e) =>
                          setRegistrationField("sex", e.target.value)
                        }
                        required
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                    </Field>
                    <Field label="Date of Birth">
                      <input
                        className={inputClass}
                        type="date"
                        max={today()}
                        value={registration.birth_date}
                        onChange={(e) =>
                          setRegistrationField("birth_date", e.target.value)
                        }
                        required
                      />
                    </Field>
                    <Field label="Civil Status">
                      <select
                        className={inputClass}
                        value={registration.civil_status}
                        onChange={(e) =>
                          setRegistrationField("civil_status", e.target.value)
                        }
                      >
                        <option value="">Select civil status</option>
                        {[
                          "Single",
                          "Married",
                          "Common Law",
                          "Widowed",
                          "Separated",
                          "Divorced",
                        ].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Relationship to Household Head">
                      <select
                        className={inputClass}
                        value={registration.relationship_to_head}
                        onChange={(e) =>
                          setRegistrationField(
                            "relationship_to_head",
                            e.target.value,
                          )
                        }
                      >
                        {[
                          "Household Head",
                          "Spouse",
                          "Common Law",
                          "Son",
                          "Daughter",
                          "Father",
                          "Mother",
                          "Brother",
                          "Sister",
                          "Grandparent",
                          "Grandchild",
                          "Other Relative",
                          "Non-relative",
                        ].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Resident Contact Number">
                      <input
                        className={inputClass}
                        inputMode="numeric"
                        maxLength={11}
                        value={registration.resident_contact}
                        onChange={(e) =>
                          setRegistrationField(
                            "resident_contact",
                            e.target.value.replace(/\D/g, "").slice(0, 11),
                          )
                        }
                      />
                    </Field>
                  </div>
                  <Toggle
                    checked={registration.is_household_head}
                    onChange={(v) =>
                      setRegistrationField("is_household_head", v)
                    }
                  >
                    This resident is the household head
                  </Toggle>
                </div>
                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowRegistration(false)}
                    disabled={registrationSaving}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={registrationSaving}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {registrationSaving
                      ? "Saving..."
                      : "Save & Select Resident"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold text-slate-900">
                Oral Health Records
              </h2>
              <p className="text-sm text-slate-500">
                Records available to your authorized account.
              </p>
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="absolute left-3 top-2.5 text-slate-400"
                size={16}
              />
              <input
                className={`${inputClass} pl-9`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search client or date"
              />
            </div>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Loading oral-health records…
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="p-10 text-center">
              <ClipboardCheck
                className="mx-auto mb-2 text-slate-300"
                size={30}
              />
              <p className="font-medium text-slate-700">
                No oral-health records found
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Add a record after an oral-health service has been provided.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Age</th>
                    <th className="px-4 py-3">Service Date</th>
                    <th className="px-4 py-3">Oral Exam</th>
                    <th className="px-4 py-3">DMFT</th>
                    <th className="px-4 py-3">BOHC</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {r.client_name}
                        {r.is_pregnant && (
                          <span className="ml-2 rounded-full bg-pink-50 px-2 py-0.5 text-xs text-pink-700">
                            Pregnant
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {ageLabel(r)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {r.service_date}
                      </td>
                      <td className="px-4 py-3">
                        {r.oral_examination_done ? "Yes" : "No"}
                      </td>
                      <td className="px-4 py-3">
                        {r.dmft_case
                          ? `Yes${r.dmft_score != null ? ` (${r.dmft_score})` : ""}`
                          : "No"}
                      </td>
                      <td className="px-4 py-3">
                        {r.bohc_received ? "Yes" : "No"}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => startEdit(r)}
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                        >
                          Edit
                        </button>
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
