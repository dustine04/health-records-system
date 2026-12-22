import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarDays,
  ClipboardList,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
  HeartHandshake,
  AlertCircle,
  Home,
  UserPlus,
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

const METHOD_OPTIONS = [
  ["btl", "BTL"],
  ["nsv", "NSV"],
  ["condom", "Condom"],
  ["pop", "Pills – POP"],
  ["coc", "Pills – COC"],
  ["dmpa", "Injectables (DMPA/POD)"],
  ["implant", "Implant"],
  ["iud_i", "IUD-I"],
  ["iud_pp", "IUD-PP"],
  ["lam", "NFP-LAM"],
  ["bbt", "NFP-BBT"],
  ["cmm", "NFP-CMM"],
  ["stm", "NFP-STM"],
  ["sdm", "NFP-SDM"],
  ["other", "Other"],
];
const METHOD_LABEL = Object.fromEntries(METHOD_OPTIONS);
const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const labelClass = "mb-1 block text-sm font-medium text-slate-700";

const fullName = (r) =>
  [r?.first_name, r?.middle_name, r?.last_name].filter(Boolean).join(" ");
const emptyVisit = () => ({
  visit_date: today(),
  visit_type: "initial",
  visit_location: "facility",
  reproductive_intention: "not_assessed",
  fecundity_status: "not_assessed",
  sexually_active: "",
  currently_pregnant: "false",
  postpartum_amenorrheic: "",
  unmet_need_status: "not_assessed",
  counseling_provided: false,
  counseling_topics: [],
  pregnancy_test_result: "not_done",
  referred: false,
  referral_reason: "",
  next_visit_date: "",
  notes: "",
});
const emptyMethod = () => ({
  method_code: "",
  method_name: "",
  acceptance_type: "new",
  method_start_date: today(),
  method_status: "active",
  method_end_date: "",
  dropout_date: "",
  transfer_date: "",
  transfer_destination: "",
  discontinuation_reason: "",
  notes: "",
});
const emptyClient = () => ({
  resident_id: "",
  registration_date: today(),
  reproductive_intention: "not_assessed",
  fecundity_status: "not_assessed",
  sexually_active: "",
  currently_pregnant: false,
  postpartum_amenorrheic: "",
  unmet_need_status: "not_assessed",
  unmet_need_assessed_on: today(),
  notes: "",
});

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
function Select({ value, onChange, children, required = false }) {
  return (
    <select
      className={inputClass}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      required={required}
    >
      {children}
    </select>
  );
}
function ageAt(birthDate, onDate = today()) {
  if (!birthDate || !onDate) return null;
  const b = new Date(`${birthDate}T00:00:00`);
  const d = new Date(`${onDate}T00:00:00`);
  if (Number.isNaN(b.getTime()) || Number.isNaN(d.getTime()) || d < b)
    return null;
  let y = d.getFullYear() - b.getFullYear(),
    m = d.getMonth() - b.getMonth();
  if (d.getDate() < b.getDate()) m--;
  if (m < 0) {
    y--;
    m += 12;
  }
  return { years: y, months: m };
}
const boolValue = (v) =>
  v === "" || v === null || v === undefined ? null : v === true || v === "true";

export default function MidwifeFamilyPlanning({ user: userProp = null }) {
  const [user, setUser] = useState(userProp);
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
    sex: "Female",
    birth_date: "",
    civil_status: "",
    relationship_to_head: "Household Head",
    resident_contact: "",
    is_household_head: true,
  });
  const [clients, setClients] = useState([]);
  const [visits, setVisits] = useState([]);
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [residentSearch, setResidentSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [showClientForm, setShowClientForm] = useState(false);
  const [showVisitForm, setShowVisitForm] = useState(false);
  const [showMethodForm, setShowMethodForm] = useState(false);
  const [editingClientId, setEditingClientId] = useState(null);
  const [editingVisitId, setEditingVisitId] = useState(null);
  const [editingMethodId, setEditingMethodId] = useState(null);
  const [clientForm, setClientForm] = useState(emptyClient);
  const [visitForm, setVisitForm] = useState(emptyVisit);
  const [methodForm, setMethodForm] = useState(emptyMethod);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  useEffect(() => {
    if (userProp?.id) {
      setUser(userProp);
      return;
    }
    try {
      const stored = localStorage.getItem("user");
      const parsed = stored ? JSON.parse(stored) : null;
      setUser(parsed?.id ? parsed : null);
    } catch {
      setUser(null);
    }
  }, [userProp]);

  const loadResidents = useCallback(async () => {
    if (!user?.id || String(user.role || "").toLowerCase() !== "midwife")
      throw new Error("A valid Midwife account is required.");
    const assignedBarangayIds = getAssignedBarangayIds(user);
    if (!user?.district_id || assignedBarangayIds.length === 0)
      throw new Error(
        "Your Midwife account has no active barangay assignments. Please sign in again or ask the administrator to check your assignments.",
      );
    const { data: barangayRows, error: bErr } = await supabase
      .from("barangays")
      .select("id,name,district_id")
      .in("id", assignedBarangayIds)
      .eq("district_id", user.district_id);
    if (bErr) throw bErr;
    setBarangays(barangayRows || []);
    const bIds = (barangayRows || []).map((x) => x.id);
    if (!bIds.length) {
      setResidents([]);
      setLocalAreas([]);
      setHouseholdOptions([]);
      return [];
    }
    const { data: areaRows, error: aErr } = await supabase
      .from("local_areas")
      .select("id,name,barangay_id")
      .in("barangay_id", bIds);
    if (aErr) throw aErr;
    setLocalAreas(areaRows || []);
    const areaIds = (areaRows || []).map((x) => x.id);
    if (!areaIds.length) {
      setResidents([]);
      setHouseholdOptions([]);
      return [];
    }
    const { data: householdRows, error: hErr } = await supabase
      .from("households")
      .select("id,household_code,household_head,local_area_id,is_archived")
      .eq("is_archived", false)
      .in("local_area_id", areaIds);
    if (hErr) throw hErr;
    const householdIds = (householdRows || []).map((x) => x.id);
    const areaById = new Map((areaRows || []).map((x) => [String(x.id), x]));
    const barangayById = new Map(
      (barangayRows || []).map((x) => [String(x.id), x]),
    );
    const householdById = new Map(
      (householdRows || []).map((x) => [String(x.id), x]),
    );
    if (!householdIds.length) {
      setResidents([]);
      setHouseholdOptions([]);
      return [];
    }
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from("residents")
        .select(
          "id,household_id,first_name,middle_name,last_name,sex,birth_date,is_archived,is_household_head,relationship_to_head,civil_status",
        )
        .eq("is_archived", false)
        .in("household_id", householdIds)
        .order("last_name", { ascending: true })
        .order("first_name", { ascending: true })
        .range(offset, offset + 999);
      if (error) throw error;
      all.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    const headByHousehold = new Map();
    all
      .filter(
        (r) =>
          r.is_household_head === true ||
          String(r.relationship_to_head || "")
            .trim()
            .toLowerCase() === "household head",
      )
      .forEach((r) => headByHousehold.set(String(r.household_id), fullName(r)));
    const enrichedHouseholds = (householdRows || []).map((h) => {
      const area = areaById.get(String(h.local_area_id));
      return {
        ...h,
        household_head:
          headByHousehold.get(String(h.id)) || h.household_head || "",
        local_area_name: area?.name || "",
        barangay_name: barangayById.get(String(area?.barangay_id))?.name || "",
      };
    });
    setHouseholdOptions(enrichedHouseholds);
    const mapped = all.map((r) => {
      const h = householdById.get(String(r.household_id));
      const a = h && areaById.get(String(h.local_area_id));
      return {
        ...r,
        household_code: h?.household_code || "",
        household_head:
          headByHousehold.get(String(h?.id)) || h?.household_head || "",
        local_area_name: a?.name || "",
        barangay_name: barangayById.get(String(a?.barangay_id))?.name || "",
        local_area_id: h?.local_area_id || null,
      };
    });
    setResidents(mapped);
    return mapped;
  }, [user]);

  const loadData = useCallback(async () => {
    if (!user?.id || String(user.role || "").toLowerCase() !== "midwife") {
      setLoading(false);
      setError(
        "A valid Midwife account is required to access Family Planning.",
      );
      return;
    }
    setLoading(true);
    setError("");
    try {
      const barangayResidents = await loadResidents();
      const residentIds = barangayResidents.map((r) => r.id);
      if (!residentIds.length) {
        setClients([]);
        setVisits([]);
        setMethods([]);
        return;
      }
      const clientRows = [];
      for (let offset = 0; offset < residentIds.length; offset += 200) {
        const batch = residentIds.slice(offset, offset + 200);
        const { data, error } = await supabase
          .from("family_planning_clients")
          .select("*")
          .in("resident_id", batch)
          .order("updated_at", { ascending: false });
        if (error) throw error;
        clientRows.push(...(data || []));
      }
      const clientIds = clientRows.map((c) => c.id);
      const visitRows = [],
        methodRows = [];
      for (let offset = 0; offset < clientIds.length; offset += 200) {
        const batch = clientIds.slice(offset, offset + 200);
        const [v, m] = await Promise.all([
          supabase
            .from("family_planning_visits")
            .select("*")
            .in("family_planning_client_id", batch)
            .order("visit_date", { ascending: false }),
          supabase
            .from("family_planning_method_records")
            .select("*")
            .in("family_planning_client_id", batch)
            .order("method_start_date", { ascending: false }),
        ]);
        if (v.error) throw v.error;
        if (m.error) throw m.error;
        visitRows.push(...(v.data || []));
        methodRows.push(...(m.data || []));
      }
      setClients(clientRows);
      setVisits(visitRows);
      setMethods(methodRows);
    } catch (e) {
      setError(e?.message || "Unable to load Family Planning data.");
    } finally {
      setLoading(false);
    }
  }, [user, loadResidents]);

  useEffect(() => {
    if (user) void loadData();
    else setLoading(false);
  }, [user, loadData]);

  const residentById = useMemo(
    () => new Map(residents.map((r) => [String(r.id), r])),
    [residents],
  );
  const clientById = useMemo(
    () => new Map(clients.map((c) => [String(c.id), c])),
    [clients],
  );
  const selectedClient = clientById.get(String(selectedClientId));
  const selectedResident = selectedClient
    ? residentById.get(String(selectedClient.resident_id))
    : null;
  const selectedVisits = useMemo(
    () =>
      visits.filter(
        (v) => String(v.family_planning_client_id) === String(selectedClientId),
      ),
    [visits, selectedClientId],
  );
  const selectedMethods = useMemo(
    () =>
      methods.filter(
        (m) => String(m.family_planning_client_id) === String(selectedClientId),
      ),
    [methods, selectedClientId],
  );

  const enrichedClients = useMemo(
    () =>
      clients.map((c) => ({
        ...c,
        resident: residentById.get(String(c.resident_id)),
      })),
    [clients, residentById],
  );
  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedClients.filter(
      (c) =>
        !q ||
        [
          fullName(c.resident),
          c.resident?.household_code,
          c.resident?.barangay_name,
          c.resident?.local_area_name,
          c.client_status,
        ].some((v) =>
          String(v || "")
            .toLowerCase()
            .includes(q),
        ),
    );
  }, [enrichedClients, search]);
  const pageCount = Math.max(1, Math.ceil(filteredClients.length / pageSize));
  const visibleClients = filteredClients.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const registeredResidentIds = useMemo(
    () =>
      new Set(
        clients
          .filter((c) => String(c.id) !== String(editingClientId || ""))
          .map((c) => String(c.resident_id)),
      ),
    [clients, editingClientId],
  );
  const filteredResidents = useMemo(() => {
    const q = residentSearch.trim().toLowerCase();
    return residents.filter(
      (r) =>
        !registeredResidentIds.has(String(r.id)) &&
        (!q ||
          [
            fullName(r),
            r.household_code,
            r.barangay_name,
            r.local_area_name,
          ].some((v) =>
            String(v || "")
              .toLowerCase()
              .includes(q),
          )),
    );
  }, [residents, residentSearch, registeredResidentIds]);

  const startClient = () => {
    setEditingClientId(null);
    setClientForm(emptyClient());
    setResidentSearch("");
    setShowSuggestions(false);
    setSelectedClientId("");
    setError("");
    setNotice("");
    setShowClientForm(true);
  };
  const editClient = (client) => {
    setEditingClientId(client.id);
    setClientForm({ ...emptyClient(), ...client });
    setSelectedClientId(String(client.id));
    setError("");
    setNotice("");
    setShowClientForm(true);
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
      sex: "Female",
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
      if (!user?.id) throw new Error("Please sign in again.");
      if (
        ![
          registration.first_name,
          registration.last_name,
          registration.birth_date,
        ].every((value) => String(value || "").trim())
      ) {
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
      let chosenHousehold = householdOptions.find(
        (h) => String(h.id) === String(householdId),
      );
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
        if (
          !getAssignedBarangayIds(user).includes(
            String(registration.barangay_id),
          )
        )
          throw new Error(
            "You can only register households in your assigned barangays.",
          );
        const area = localAreas.find(
          (a) => String(a.id) === String(registration.local_area_id),
        );
        if (
          !area ||
          !getAssignedBarangayIds(user).includes(String(area.barangay_id)) ||
          String(area.barangay_id) !== String(registration.barangay_id)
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
          .select("id,household_code,household_head,local_area_id")
          .single();
        if (householdError) throw householdError;
        householdId = createdHousehold.id;
        householdCode =
          createdHousehold.household_code || registration.household_code.trim();
        chosenHousehold = createdHousehold;
      } else {
        if (!householdId)
          throw new Error(
            "Select an existing household or choose New Household.",
          );
        if (
          !chosenHousehold ||
          !householdOptions.some((h) => String(h.id) === String(householdId))
        ) {
          throw new Error(
            "The selected household is outside your assigned barangays. Refresh the resident list and try again.",
          );
        }
        householdCode = chosenHousehold?.household_code || "";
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
          "id,household_id,first_name,middle_name,last_name,sex,birth_date,is_archived,is_household_head,civil_status,relationship_to_head",
        )
        .single();
      if (residentError) throw residentError;

      if (registration.is_household_head) {
        const headName = fullName(createdResident);
        const { error: headUpdateError } = await supabase
          .from("households")
          .update({ household_head: headName })
          .eq("id", householdId);
        if (headUpdateError) throw headUpdateError;
      }
      const area = localAreas.find(
        (a) =>
          String(a.id) ===
          String(registration.local_area_id || chosenHousehold?.local_area_id),
      );
      const barangay = barangays.find(
        (b) => String(b.id) === String(area?.barangay_id),
      );
      const mappedResident = {
        ...createdResident,
        household_code: householdCode,
        household_head: registration.is_household_head
          ? fullName(createdResident)
          : chosenHousehold?.household_head || "",
        local_area_id: area?.id || chosenHousehold?.local_area_id || null,
        local_area_name: area?.name || chosenHousehold?.local_area_name || "",
        barangay_name: barangay?.name || chosenHousehold?.barangay_name || "",
      };
      setResidents((current) =>
        [...current, mappedResident].sort((a, b) =>
          fullName(a).localeCompare(fullName(b)),
        ),
      );
      setClientForm((current) => ({
        ...current,
        resident_id: String(createdResident.id),
      }));
      setResidentSearch(`${fullName(createdResident)} · ${householdCode}`);
      setShowSuggestions(false);
      setShowRegistration(false);
      setNotice(
        "Resident registration saved. The new resident is selected. Complete the Family Planning profile and save it.",
      );
    } catch (e) {
      setRegistrationError(
        e?.message || "Unable to register household and resident.",
      );
    } finally {
      setRegistrationSaving(false);
    }
  };

  const saveClient = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (!user?.id) throw new Error("Please sign in again.");
      const resident = residentById.get(String(clientForm.resident_id));
      if (!editingClientId && !resident)
        throw new Error(
          "Select a registered resident or use Add Resident / New Household.",
        );
      if (editingClientId && !clientForm.resident_id)
        throw new Error("Resident is required.");
      const duplicate = clients.find(
        (c) =>
          String(c.resident_id) === String(clientForm.resident_id) &&
          String(c.id) !== String(editingClientId || ""),
      );
      if (duplicate) {
        setSelectedClientId(String(duplicate.id));
        throw new Error(
          `${fullName(resident) || "This resident"} is already registered as a Family Planning client. The existing profile has been selected; open it to add a visit or update its details.`,
        );
      }
      if (!editingClientId) {
        const { data: existingProfile, error: duplicateCheckError } =
          await supabase
            .from("family_planning_clients")
            .select("id")
            .eq("resident_id", Number(clientForm.resident_id))
            .maybeSingle();
        if (duplicateCheckError) throw duplicateCheckError;
        if (existingProfile?.id) {
          setSelectedClientId(String(existingProfile.id));
          throw new Error(
            "This resident already has a Family Planning profile. The existing profile has been selected. Close this form and open that client to add visits or update the record.",
          );
        }
      }
      const payload = {
        resident_id: Number(clientForm.resident_id),
        registration_date: clientForm.registration_date || today(),
        client_status: clientForm.client_status || "active",
        reproductive_intention:
          clientForm.reproductive_intention || "not_assessed",
        fecundity_status: clientForm.fecundity_status || "not_assessed",
        sexually_active: boolValue(clientForm.sexually_active),
        currently_pregnant: Boolean(clientForm.currently_pregnant),
        postpartum_amenorrheic: boolValue(clientForm.postpartum_amenorrheic),
        unmet_need_status: clientForm.unmet_need_status || "not_assessed",
        unmet_need_assessed_on: clientForm.unmet_need_assessed_on || null,
        transferred_out_date: clientForm.transferred_out_date || null,
        transfer_destination: clientForm.transfer_destination || null,
        notes: clientForm.notes?.trim() || null,
        ...(editingClientId
          ? { updated_by: Number(user.id) }
          : { created_by: Number(user.id), updated_by: Number(user.id) }),
      };
      const result = editingClientId
        ? await supabase
            .from("family_planning_clients")
            .update(payload)
            .eq("id", editingClientId)
            .select()
            .single()
        : await supabase
            .from("family_planning_clients")
            .insert(payload)
            .select()
            .single();
      if (result.error) {
        if (
          result.error.code === "23505" ||
          /family_planning_clients_resident_id_key/i.test(
            result.error.message || "",
          )
        ) {
          const { data: existingProfile } = await supabase
            .from("family_planning_clients")
            .select("id")
            .eq("resident_id", Number(clientForm.resident_id))
            .maybeSingle();
          await loadData();
          if (existingProfile?.id)
            setSelectedClientId(String(existingProfile.id));
          throw new Error(
            "This resident already has a Family Planning profile. The duplicate registration was stopped. Close this form and open the existing client profile instead.",
          );
        }
        throw result.error;
      }
      setNotice(
        editingClientId
          ? "Family Planning profile updated."
          : "Family Planning client registered.",
      );
      setShowClientForm(false);
      setSelectedClientId(String(result.data.id));
      await loadData();
    } catch (e) {
      setError(e?.message || "Unable to save Family Planning profile.");
    } finally {
      setSaving(false);
    }
  };

  const saveVisit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (!selectedClientId)
        throw new Error("Select a Family Planning client first.");
      const payload = {
        family_planning_client_id: Number(selectedClientId),
        visit_date: visitForm.visit_date,
        visit_type: visitForm.visit_type,
        visit_location:
          visitForm.visit_location === "home" ? "home" : "facility",
        reproductive_intention: visitForm.reproductive_intention || null,
        fecundity_status: visitForm.fecundity_status || null,
        sexually_active: boolValue(visitForm.sexually_active),
        currently_pregnant: boolValue(visitForm.currently_pregnant),
        postpartum_amenorrheic: boolValue(visitForm.postpartum_amenorrheic),
        unmet_need_status: visitForm.unmet_need_status || null,
        counseling_provided: Boolean(visitForm.counseling_provided),
        counseling_topics: visitForm.counseling_topics || [],
        pregnancy_test_result: visitForm.pregnancy_test_result || "not_done",
        referred: Boolean(visitForm.referred),
        referral_reason: visitForm.referral_reason?.trim() || null,
        next_visit_date: visitForm.next_visit_date || null,
        notes: visitForm.notes?.trim() || null,
        recorded_by: Number(user.id),
      };
      const result = editingVisitId
        ? await supabase
            .from("family_planning_visits")
            .update(payload)
            .eq("id", editingVisitId)
            .select()
            .single()
        : await supabase
            .from("family_planning_visits")
            .insert(payload)
            .select()
            .single();
      if (result.error) throw result.error;
      // Update the client summary only from an explicitly assessed visit.
      if (
        payload.unmet_need_status &&
        payload.unmet_need_status !== "not_assessed" &&
        (!selectedClient?.unmet_need_assessed_on ||
          payload.visit_date >= selectedClient.unmet_need_assessed_on)
      ) {
        const { error: updateError } = await supabase
          .from("family_planning_clients")
          .update({
            reproductive_intention:
              payload.reproductive_intention || "not_assessed",
            fecundity_status: payload.fecundity_status || "not_assessed",
            sexually_active: payload.sexually_active,
            currently_pregnant: payload.currently_pregnant ?? false,
            postpartum_amenorrheic: payload.postpartum_amenorrheic,
            unmet_need_status: payload.unmet_need_status,
            unmet_need_assessed_on: payload.visit_date,
            updated_by: Number(user.id),
          })
          .eq("id", selectedClientId);
        if (updateError) throw updateError;
      }
      setNotice(
        editingVisitId ? "Visit updated." : "Family Planning visit saved.",
      );
      setShowVisitForm(false);
      setEditingVisitId(null);
      setVisitForm(emptyVisit());
      await loadData();
    } catch (e) {
      setError(e?.message || "Unable to save Family Planning visit.");
    } finally {
      setSaving(false);
    }
  };

  const saveMethod = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (!selectedClientId)
        throw new Error("Select a Family Planning client first.");
      if (!methodForm.method_code)
        throw new Error("Select a contraceptive method.");
      if (!methodForm.method_start_date)
        throw new Error("Method start date is required.");
      if (
        methodForm.method_status !== "active" &&
        !methodForm.method_end_date &&
        !methodForm.dropout_date &&
        !methodForm.transfer_date
      )
        throw new Error(
          "Provide an end, dropout, or transfer date when closing a method.",
        );
      const payload = {
        family_planning_client_id: Number(selectedClientId),
        family_planning_visit_id: methodForm.family_planning_visit_id
          ? Number(methodForm.family_planning_visit_id)
          : null,
        method_code: methodForm.method_code,
        method_name:
          methodForm.method_name?.trim() ||
          METHOD_LABEL[methodForm.method_code],
        acceptance_type: methodForm.acceptance_type,
        method_start_date: methodForm.method_start_date,
        method_end_date: methodForm.method_end_date || null,
        method_status: methodForm.method_status,
        discontinuation_reason:
          methodForm.discontinuation_reason?.trim() || null,
        dropout_date: methodForm.dropout_date || null,
        transfer_date: methodForm.transfer_date || null,
        transfer_destination: methodForm.transfer_destination?.trim() || null,
        notes: methodForm.notes?.trim() || null,
        recorded_by: Number(user.id),
      };
      const result = editingMethodId
        ? await supabase
            .from("family_planning_method_records")
            .update(payload)
            .eq("id", editingMethodId)
            .select()
            .single()
        : await supabase
            .from("family_planning_method_records")
            .insert(payload)
            .select()
            .single();
      if (result.error) throw result.error;
      setNotice(
        editingMethodId
          ? "Method record updated."
          : "Contraceptive method recorded.",
      );
      setShowMethodForm(false);
      setEditingMethodId(null);
      setMethodForm(emptyMethod());
      await loadData();
    } catch (e) {
      setError(e?.message || "Unable to save contraceptive method.");
    } finally {
      setSaving(false);
    }
  };

  const openVisit = (visit = null) => {
    setEditingVisitId(visit?.id ?? null);
    setVisitForm(
      visit
        ? {
            ...emptyVisit(),
            ...visit,
            visit_location:
              visit.visit_location === "home" ? "home" : "facility",
            counseling_topics: visit.counseling_topics || [],
            sexually_active:
              visit.sexually_active == null
                ? ""
                : String(visit.sexually_active),
            currently_pregnant:
              visit.currently_pregnant == null
                ? ""
                : String(visit.currently_pregnant),
            postpartum_amenorrheic:
              visit.postpartum_amenorrheic == null
                ? ""
                : String(visit.postpartum_amenorrheic),
          }
        : emptyVisit(),
    );
    setShowVisitForm(true);
    setError("");
    setNotice("");
  };
  const openMethod = (method = null) => {
    setEditingMethodId(method?.id ?? null);
    setMethodForm(method ? { ...emptyMethod(), ...method } : emptyMethod());
    setShowMethodForm(true);
    setError("");
    setNotice("");
  };

  const ageText = (r) => {
    const a = ageAt(r?.birth_date);
    return a ? `${a.years}y ${a.months}m` : "Age unavailable";
  };

  if (user && String(user.role || "").toLowerCase() !== "midwife") {
    return (
      <DashboardLayout>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          A valid Midwife account is required to access Family Planning.
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-2 text-sm font-medium text-teal-700">
              <HeartHandshake size={17} /> MIDWIFE MODULE
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              Family Planning Monitoring
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Maintain Family Planning client profiles, counseling/assessment
              visits, and contraceptive method history.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"
            >
              <RefreshCw size={16} /> Refresh
            </button>
            <button
              type="button"
              onClick={startClient}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus size={17} /> Register FP Client
            </button>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            <AlertCircle className="mr-2 inline" size={16} />
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
          >
            {notice}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Registered FP clients</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {clients.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Active method records</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {
                methods.filter(
                  (m) =>
                    m.method_status === "active" &&
                    m.method_start_date <= today() &&
                    (!m.method_end_date || m.method_end_date >= today()),
                ).length
              }
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Visits recorded</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {visits.length}
            </p>
          </div>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold text-slate-900">
                Family Planning Clients
              </h2>
              <p className="text-sm text-slate-500">
                Clients are selected from registered district residents.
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
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search client, household, barangay"
              />
            </div>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Loading Family Planning records…
            </div>
          ) : filteredClients.length === 0 ? (
            <div className="p-10 text-center">
              <Users className="mx-auto mb-2 text-slate-300" size={30} />
              <p className="font-medium text-slate-700">
                No Family Planning clients found
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Register a resident to begin monitoring.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Client</th>
                      <th className="px-4 py-3">Age</th>
                      <th className="px-4 py-3">Household / Area</th>
                      <th className="px-4 py-3">Current method</th>
                      <th className="px-4 py-3">Unmet need</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleClients.map((c) => {
                      const active = methods.find(
                        (m) =>
                          String(m.family_planning_client_id) ===
                            String(c.id) &&
                          m.method_status === "active" &&
                          m.method_start_date <= today() &&
                          (!m.method_end_date || m.method_end_date >= today()),
                      );
                      return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {fullName(c.resident) ||
                              `Resident #${c.resident_id}`}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {ageText(c.resident)}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {c.resident?.household_code || "—"} ·{" "}
                            {c.resident?.barangay_name || "—"} /{" "}
                            {c.resident?.local_area_name || "—"}
                          </td>
                          <td className="px-4 py-3">
                            {active
                              ? METHOD_LABEL[active.method_code] ||
                                active.method_name
                              : "None recorded"}
                          </td>
                          <td className="px-4 py-3">
                            {c.unmet_need_status === "not_assessed"
                              ? "Not assessed"
                              : c.unmet_need_status === "yes"
                                ? "Yes"
                                : "No"}
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">
                              {c.client_status}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedClientId(String(c.id))}
                              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium"
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
                <span className="text-slate-500">
                  Page {page} of {pageCount} · {filteredClients.length}{" "}
                  client(s)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded border px-3 py-1.5 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= pageCount}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded border px-3 py-1.5 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {selectedClient && (
          <section className="space-y-4 rounded-xl border border-teal-200 bg-white p-4 md:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                  Selected FP Client
                </p>
                <h2 className="text-xl font-bold text-slate-900">
                  {fullName(selectedResident) ||
                    `Resident #${selectedClient.resident_id}`}
                </h2>
                <p className="text-sm text-slate-500">
                  {selectedResident?.household_code || "—"} ·{" "}
                  {selectedResident?.barangay_name || "—"} /{" "}
                  {selectedResident?.local_area_name || "—"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => editClient(selectedClient)}
                  className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                >
                  <Edit3 size={15} /> Edit Profile
                </button>
                <button
                  type="button"
                  onClick={() => openVisit()}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white"
                >
                  <Plus size={15} /> Add Visit
                </button>
                <button
                  type="button"
                  onClick={() => openMethod()}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-sm text-teal-800"
                >
                  <Plus size={15} /> Add Method
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedClientId("")}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Reproductive intention</p>
                <p className="font-semibold">
                  {selectedClient.reproductive_intention || "Not assessed"}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Fecundity</p>
                <p className="font-semibold">
                  {selectedClient.fecundity_status || "Not assessed"}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Unmet need assessment</p>
                <p className="font-semibold">
                  {selectedClient.unmet_need_status || "Not assessed"}{" "}
                  {selectedClient.unmet_need_assessed_on
                    ? `· ${selectedClient.unmet_need_assessed_on}`
                    : ""}
                </p>
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <h3 className="mb-3 flex items-center gap-2 font-semibold">
                  <CalendarDays size={16} /> Visit History
                </h3>
                {selectedVisits.length === 0 ? (
                  <p className="text-sm text-slate-500">No visits recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedVisits.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 p-3"
                      >
                        <div>
                          <p className="font-medium text-sm">
                            {v.visit_date} · {v.visit_type.replaceAll("_", " ")}
                          </p>
                          <p className="text-xs text-slate-500">
                            Unmet need: {v.unmet_need_status || "Not assessed"}
                            {v.counseling_provided
                              ? " · Counseling provided"
                              : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openVisit(v)}
                          className="text-xs text-teal-700"
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <h3 className="mb-3 flex items-center gap-2 font-semibold">
                  <Activity size={16} /> Contraceptive Method History
                </h3>
                {selectedMethods.length === 0 ? (
                  <p className="text-sm text-slate-500">No method records.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedMethods.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 p-3"
                      >
                        <div>
                          <p className="font-medium text-sm">
                            {METHOD_LABEL[m.method_code] ||
                              m.method_name ||
                              m.method_code}
                          </p>
                          <p className="text-xs text-slate-500">
                            {m.method_start_date} –{" "}
                            {m.method_end_date || "Present"} ·{" "}
                            {m.acceptance_type} · {m.method_status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openMethod(m)}
                          className="text-xs text-teal-700"
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {showClientForm && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3">
            <form
              onSubmit={saveClient}
              className="max-h-[92vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {editingClientId ? "Edit FP Client" : "Register FP Client"}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowClientForm(false)}
                  className="rounded-lg p-2 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
              {!editingClientId && (
                <Field label="Registered Resident">
                  <div className="space-y-2">
                    <div className="relative">
                      <input
                        className={inputClass}
                        value={residentSearch}
                        onChange={(e) => {
                          setResidentSearch(e.target.value);
                          setShowSuggestions(true);
                          setClientForm((f) => ({ ...f, resident_id: "" }));
                        }}
                        onFocus={() => setShowSuggestions(true)}
                        placeholder="Search resident, household, barangay, purok..."
                        autoComplete="off"
                        required
                      />
                      <Search
                        size={16}
                        className="pointer-events-none absolute right-3 top-3 text-slate-400"
                      />
                      {showSuggestions && (
                        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border bg-white shadow-xl">
                          {filteredResidents.slice(0, 80).map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setClientForm((f) => ({
                                  ...f,
                                  resident_id: String(r.id),
                                }));
                                setResidentSearch(
                                  `${fullName(r)} · ${r.household_code}`,
                                );
                                setShowSuggestions(false);
                              }}
                              className="block w-full border-b px-3 py-2 text-left text-sm hover:bg-teal-50"
                            >
                              <span className="block font-medium">
                                {fullName(r)}
                              </span>
                              <span className="text-xs text-slate-500">
                                {r.household_code} · {r.barangay_name} /{" "}
                                {r.local_area_name}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={openRegistration}
                      className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                    >
                      <UserPlus size={15} /> No household / Register new
                      resident
                    </button>
                    <p className="text-xs text-slate-500">
                      Residents who already have a Family Planning profile are
                      excluded from this list.
                    </p>
                  </div>
                </Field>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Registration Date">
                  <input
                    className={inputClass}
                    type="date"
                    max={today()}
                    value={clientForm.registration_date || today()}
                    onChange={(e) =>
                      setClientForm((f) => ({
                        ...f,
                        registration_date: e.target.value,
                      }))
                    }
                    required
                  />
                </Field>
                <Field label="Client Status">
                  <Select
                    value={clientForm.client_status || "active"}
                    onChange={(v) =>
                      setClientForm((f) => ({ ...f, client_status: v }))
                    }
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="transferred">Transferred</option>
                    <option value="deceased">Deceased</option>
                  </Select>
                </Field>
                <Field label="Reproductive Intention">
                  <Select
                    value={clientForm.reproductive_intention}
                    onChange={(v) =>
                      setClientForm((f) => ({
                        ...f,
                        reproductive_intention: v,
                      }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="wants_to_delay">
                      Wants to delay pregnancy
                    </option>
                    <option value="wants_no_more_children">
                      Wants no more children
                    </option>
                    <option value="wants_pregnancy">Wants pregnancy</option>
                    <option value="undecided">Undecided</option>
                  </Select>
                </Field>
                <Field label="Fecundity Status">
                  <Select
                    value={clientForm.fecundity_status}
                    onChange={(v) =>
                      setClientForm((f) => ({ ...f, fecundity_status: v }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="presumed_fecund">Presumed fecund</option>
                    <option value="infecund">Infecund</option>
                  </Select>
                </Field>
                <Field label="Sexually Active">
                  <Select
                    value={
                      clientForm.sexually_active == null
                        ? ""
                        : String(clientForm.sexually_active)
                    }
                    onChange={(v) =>
                      setClientForm((f) => ({ ...f, sexually_active: v }))
                    }
                  >
                    <option value="">Not recorded</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                </Field>
                <Field label="Postpartum Amenorrheic">
                  <Select
                    value={
                      clientForm.postpartum_amenorrheic == null
                        ? ""
                        : String(clientForm.postpartum_amenorrheic)
                    }
                    onChange={(v) =>
                      setClientForm((f) => ({
                        ...f,
                        postpartum_amenorrheic: v,
                      }))
                    }
                  >
                    <option value="">Not recorded</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                </Field>
                <Field label="Unmet Need Status">
                  <Select
                    value={clientForm.unmet_need_status}
                    onChange={(v) =>
                      setClientForm((f) => ({ ...f, unmet_need_status: v }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </Select>
                </Field>
                <Field label="Assessment Date">
                  <input
                    className={inputClass}
                    type="date"
                    max={today()}
                    value={clientForm.unmet_need_assessed_on || ""}
                    onChange={(e) =>
                      setClientForm((f) => ({
                        ...f,
                        unmet_need_assessed_on: e.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
              <Toggle
                checked={Boolean(clientForm.currently_pregnant)}
                onChange={(v) =>
                  setClientForm((f) => ({ ...f, currently_pregnant: v }))
                }
              >
                Currently pregnant
              </Toggle>
              <Field label="Notes">
                <textarea
                  className={inputClass}
                  rows={3}
                  value={clientForm.notes || ""}
                  onChange={(e) =>
                    setClientForm((f) => ({ ...f, notes: e.target.value }))
                  }
                />
              </Field>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowClientForm(false)}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white"
                >
                  {saving ? "Saving…" : "Save Client"}
                </button>
              </div>
            </form>
          </div>
        )}

        {showRegistration && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-3">
            <form
              onSubmit={saveNewHouseholdResident}
              className="max-h-[94vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Register Resident</h2>
                  <p className="text-xs text-slate-500">
                    Create a resident under an existing household or create a
                    new household first.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRegistration(false)}
                  className="rounded-lg p-2 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
              {registrationError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  {registrationError}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setRegistrationMode("existing")}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${registrationMode === "existing" ? "bg-teal-700 text-white" : "border border-slate-300 text-slate-700"}`}
                >
                  <Home size={15} className="mr-1 inline" /> Existing Household
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegistrationMode("new");
                    setRegistrationField("household_id", "");
                  }}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${registrationMode === "new" ? "bg-teal-700 text-white" : "border border-slate-300 text-slate-700"}`}
                >
                  <Plus size={15} className="mr-1 inline" /> New Household
                </button>
              </div>
              {registrationMode === "existing" ? (
                <Field label="Select Household">
                  <Select
                    value={registration.household_id}
                    onChange={(v) => setRegistrationField("household_id", v)}
                    required
                  >
                    <option value="">Choose household</option>
                    {householdOptions.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.household_code} ·{" "}
                        {h.household_head || "Head not recorded"} ·{" "}
                        {h.barangay_name} / {h.local_area_name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Household Code">
                    <input
                      className={inputClass}
                      value={registration.household_code}
                      onChange={(e) =>
                        setRegistrationField("household_code", e.target.value)
                      }
                      required
                    />
                  </Field>
                  <Field label="Barangay">
                    <Select
                      value={registration.barangay_id}
                      onChange={(v) => {
                        setRegistrationField("barangay_id", v);
                        setRegistrationField("local_area_id", "");
                      }}
                      required
                    >
                      <option value="">Select Barangay</option>
                      {barangays.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Purok / Sitio">
                    <Select
                      value={registration.local_area_id}
                      onChange={(v) => setRegistrationField("local_area_id", v)}
                      required
                    >
                      <option value="">Select Purok/Sitio</option>
                      {localAreas
                        .filter(
                          (a) =>
                            String(a.barangay_id) ===
                            String(registration.barangay_id),
                        )
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field label="Household Head (if different)">
                    <input
                      className={inputClass}
                      value={registration.household_head}
                      onChange={(e) =>
                        setRegistrationField("household_head", e.target.value)
                      }
                    />
                  </Field>
                  <Field label="Household Contact Number">
                    <input
                      className={inputClass}
                      value={registration.household_contact}
                      onChange={(e) =>
                        setRegistrationField(
                          "household_contact",
                          e.target.value,
                        )
                      }
                      placeholder="09XXXXXXXXX"
                    />
                  </Field>
                  <Field label="Household Address">
                    <input
                      className={inputClass}
                      value={registration.address}
                      onChange={(e) =>
                        setRegistrationField("address", e.target.value)
                      }
                    />
                  </Field>
                </div>
              )}
              <div className="border-t pt-3">
                <h3 className="mb-3 font-semibold text-slate-800">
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
                    <Select
                      value={registration.sex}
                      onChange={(v) => setRegistrationField("sex", v)}
                    >
                      <option>Female</option>
                      <option>Male</option>
                    </Select>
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
                    <Select
                      value={registration.civil_status}
                      onChange={(v) => setRegistrationField("civil_status", v)}
                    >
                      <option value="">Not recorded</option>
                      <option>Single</option>
                      <option>Married</option>
                      <option>Widowed</option>
                      <option>Separated</option>
                      <option>Live-in</option>
                    </Select>
                  </Field>
                  <Field label="Relationship to Household Head">
                    <Select
                      value={registration.relationship_to_head}
                      onChange={(v) =>
                        setRegistrationField("relationship_to_head", v)
                      }
                    >
                      <option>Household Head</option>
                      <option>Spouse</option>
                      <option>Child</option>
                      <option>Parent</option>
                      <option>Sibling</option>
                      <option>Other relative</option>
                      <option>Non-relative</option>
                    </Select>
                  </Field>
                  <Field label="Resident Contact Number">
                    <input
                      className={inputClass}
                      value={registration.resident_contact}
                      onChange={(e) =>
                        setRegistrationField("resident_contact", e.target.value)
                      }
                      placeholder="09XXXXXXXXX"
                    />
                  </Field>
                </div>
                <Toggle
                  checked={registration.is_household_head}
                  onChange={(v) => setRegistrationField("is_household_head", v)}
                >
                  This resident is the household head
                </Toggle>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRegistration(false)}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  disabled={registrationSaving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white"
                >
                  {registrationSaving ? "Saving…" : "Save Resident"}
                </button>
              </div>
            </form>
          </div>
        )}

        {showVisitForm && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3">
            <form
              onSubmit={saveVisit}
              className="max-h-[92vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {editingVisitId ? "Edit FP Visit" : "Add FP Visit"}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowVisitForm(false)}
                  className="rounded-lg p-2 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Visit Date">
                  <input
                    className={inputClass}
                    type="date"
                    max={today()}
                    value={visitForm.visit_date}
                    onChange={(e) =>
                      setVisitForm((f) => ({
                        ...f,
                        visit_date: e.target.value,
                      }))
                    }
                    required
                  />
                </Field>
                <Field label="Visit Type">
                  <Select
                    value={visitForm.visit_type}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, visit_type: v }))
                    }
                  >
                    <option value="initial">Initial</option>
                    <option value="follow_up">Follow-up</option>
                    <option value="method_change">Method change</option>
                    <option value="resupply">Resupply</option>
                    <option value="counseling">Counseling</option>
                    <option value="referral">Referral</option>
                    <option value="other">Other</option>
                  </Select>
                </Field>
                <Field label="Visit Location">
                  <Select
                    value={visitForm.visit_location || "facility"}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, visit_location: v }))
                    }
                  >
                    <option value="facility">Health Facility / Clinic</option>
                    <option value="home">Home Visit</option>
                  </Select>
                </Field>
                <Field label="Reproductive Intention">
                  <Select
                    value={visitForm.reproductive_intention}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, reproductive_intention: v }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="wants_to_delay">
                      Wants to delay pregnancy
                    </option>
                    <option value="wants_no_more_children">
                      Wants no more children
                    </option>
                    <option value="wants_pregnancy">Wants pregnancy</option>
                    <option value="undecided">Undecided</option>
                  </Select>
                </Field>
                <Field label="Fecundity">
                  <Select
                    value={visitForm.fecundity_status}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, fecundity_status: v }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="presumed_fecund">Presumed fecund</option>
                    <option value="infecund">Infecund</option>
                  </Select>
                </Field>
                <Field label="Sexually Active">
                  <Select
                    value={visitForm.sexually_active}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, sexually_active: v }))
                    }
                  >
                    <option value="">Not recorded</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                </Field>
                <Field label="Currently Pregnant">
                  <Select
                    value={visitForm.currently_pregnant}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, currently_pregnant: v }))
                    }
                  >
                    <option value="false">No</option>
                    <option value="true">Yes</option>
                    <option value="">Not recorded</option>
                  </Select>
                </Field>
                <Field label="Postpartum Amenorrheic">
                  <Select
                    value={visitForm.postpartum_amenorrheic}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, postpartum_amenorrheic: v }))
                    }
                  >
                    <option value="">Not recorded</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </Select>
                </Field>
                <Field label="Unmet Need Status">
                  <Select
                    value={visitForm.unmet_need_status}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, unmet_need_status: v }))
                    }
                  >
                    <option value="not_assessed">Not assessed</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </Select>
                </Field>
                <Field label="Pregnancy Test">
                  <Select
                    value={visitForm.pregnancy_test_result}
                    onChange={(v) =>
                      setVisitForm((f) => ({ ...f, pregnancy_test_result: v }))
                    }
                  >
                    <option value="not_done">Not done</option>
                    <option value="negative">Negative</option>
                    <option value="positive">Positive</option>
                    <option value="inconclusive">Inconclusive</option>
                  </Select>
                </Field>
                <Field label="Next Visit">
                  <input
                    className={inputClass}
                    type="date"
                    min={visitForm.visit_date}
                    value={visitForm.next_visit_date}
                    onChange={(e) =>
                      setVisitForm((f) => ({
                        ...f,
                        next_visit_date: e.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
              <Toggle
                checked={visitForm.counseling_provided}
                onChange={(v) =>
                  setVisitForm((f) => ({ ...f, counseling_provided: v }))
                }
              >
                Family Planning counseling provided
              </Toggle>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  "Method options",
                  "Effectiveness",
                  "Side effects",
                  "Correct use",
                  "Return schedule",
                  "STI prevention",
                  "Informed choice",
                ].map((topic) => (
                  <Toggle
                    key={topic}
                    checked={visitForm.counseling_topics.includes(topic)}
                    onChange={(v) =>
                      setVisitForm((f) => ({
                        ...f,
                        counseling_topics: v
                          ? [...f.counseling_topics, topic]
                          : f.counseling_topics.filter((x) => x !== topic),
                      }))
                    }
                  >
                    {topic}
                  </Toggle>
                ))}
              </div>
              <Toggle
                checked={visitForm.referred}
                onChange={(v) => setVisitForm((f) => ({ ...f, referred: v }))}
              >
                Referred to another facility/provider
              </Toggle>
              {visitForm.referred && (
                <Field label="Referral Reason">
                  <textarea
                    className={inputClass}
                    value={visitForm.referral_reason}
                    onChange={(e) =>
                      setVisitForm((f) => ({
                        ...f,
                        referral_reason: e.target.value,
                      }))
                    }
                  />
                </Field>
              )}
              <Field label="Notes">
                <textarea
                  className={inputClass}
                  rows={3}
                  value={visitForm.notes}
                  onChange={(e) =>
                    setVisitForm((f) => ({ ...f, notes: e.target.value }))
                  }
                />
              </Field>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVisitForm(false)}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white"
                >
                  {saving ? "Saving…" : "Save Visit"}
                </button>
              </div>
            </form>
          </div>
        )}

        {showMethodForm && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3">
            <form
              onSubmit={saveMethod}
              className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {editingMethodId
                    ? "Edit Method Episode"
                    : "Record Contraceptive Method"}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowMethodForm(false)}
                  className="rounded-lg p-2 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Method">
                  <Select
                    value={methodForm.method_code}
                    onChange={(v) =>
                      setMethodForm((f) => ({ ...f, method_code: v }))
                    }
                    required
                  >
                    <option value="">Select method</option>
                    {METHOD_OPTIONS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Acceptance Type">
                  <Select
                    value={methodForm.acceptance_type}
                    onChange={(v) =>
                      setMethodForm((f) => ({ ...f, acceptance_type: v }))
                    }
                  >
                    <option value="new">New acceptor</option>
                    <option value="other">Other acceptor</option>
                    <option value="continuing">Continuing user</option>
                  </Select>
                </Field>
                <Field label="Start Date">
                  <input
                    className={inputClass}
                    type="date"
                    max={today()}
                    value={methodForm.method_start_date}
                    onChange={(e) =>
                      setMethodForm((f) => ({
                        ...f,
                        method_start_date: e.target.value,
                      }))
                    }
                    required
                  />
                </Field>
                <Field label="Method Status">
                  <Select
                    value={methodForm.method_status}
                    onChange={(v) =>
                      setMethodForm((f) => ({ ...f, method_status: v }))
                    }
                  >
                    <option value="active">Active</option>
                    <option value="discontinued">Discontinued</option>
                    <option value="transferred">Transferred</option>
                    <option value="switched">Switched method</option>
                    <option value="completed">Completed</option>
                  </Select>
                </Field>
                <Field label="End Date">
                  <input
                    className={inputClass}
                    type="date"
                    min={methodForm.method_start_date}
                    value={methodForm.method_end_date}
                    onChange={(e) =>
                      setMethodForm((f) => ({
                        ...f,
                        method_end_date: e.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Dropout Date">
                  <input
                    className={inputClass}
                    type="date"
                    min={methodForm.method_start_date}
                    value={methodForm.dropout_date || ""}
                    onChange={(e) =>
                      setMethodForm((f) => ({
                        ...f,
                        dropout_date: e.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Transfer Date">
                  <input
                    className={inputClass}
                    type="date"
                    min={methodForm.method_start_date}
                    value={methodForm.transfer_date || ""}
                    onChange={(e) =>
                      setMethodForm((f) => ({
                        ...f,
                        transfer_date: e.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label="Transfer Destination">
                  <input
                    className={inputClass}
                    value={methodForm.transfer_destination}
                    onChange={(e) =>
                      setMethodForm((f) => ({
                        ...f,
                        transfer_destination: e.target.value,
                      }))
                    }
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Discontinuation Reason">
                    <input
                      className={inputClass}
                      value={methodForm.discontinuation_reason}
                      onChange={(e) =>
                        setMethodForm((f) => ({
                          ...f,
                          discontinuation_reason: e.target.value,
                        }))
                      }
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Notes">
                    <textarea
                      className={inputClass}
                      rows={2}
                      value={methodForm.notes}
                      onChange={(e) =>
                        setMethodForm((f) => ({ ...f, notes: e.target.value }))
                      }
                    />
                  </Field>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowMethodForm(false)}
                  className="rounded-lg border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white"
                >
                  {saving ? "Saving…" : "Save Method"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
