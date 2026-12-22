import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "../lib/supabase";

// These are embedded so the report can prepend the attached form without a PDF merge dependency.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const safeText = (value) =>
  value === null || value === undefined || value === "" ? "" : String(value);

const asArray = (value) => Array.isArray(value) ? value : [];

const formatDate = (value) => {
  if (!value) return "";
  const raw = String(value).slice(0, 10);
  const date = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("en-PH", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  });
};

const getName = (record) =>
  [record?.first_name, record?.middle_name, record?.last_name]
    .filter(Boolean)
    .join(" ") || record?.child_name || "";

const inMonth = (value, month, year) => {
  if (!value) return false;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return !Number.isNaN(date.getTime()) &&
    date.getFullYear() === Number(year) &&
    date.getMonth() + 1 === Number(month);
};

const calculateAge = (birthDate, referenceDate) => {
  if (!birthDate) return "";
  const birth = new Date(`${String(birthDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return "";
  let age = referenceDate.getFullYear() - birth.getFullYear();
  if (
    referenceDate.getMonth() < birth.getMonth() ||
    (referenceDate.getMonth() === birth.getMonth() &&
      referenceDate.getDate() < birth.getDate())
  ) age -= 1;
  return age >= 0 ? age : "";
};

const normalizeTrimester = (value) => {
  const text = String(value ?? "").trim().toLowerCase();
  if (/^(1|1st|first)(\\s|$)|first trimester|1st trimester/.test(text)) return "First Trimester";
  if (/^(2|2nd|second)(\\s|$)|second trimester|2nd trimester/.test(text)) return "Second Trimester";
  if (/^(3|3rd|third)(\\s|$)|third trimester|3rd trimester/.test(text)) return "Third Trimester";
  return "";
};

const normalizeVaccine = (record) => {
  const vaccine = String(record?.vaccine_name || "").trim().toLowerCase();
  const dose = String(record?.dose || "").trim().toLowerCase();
  const doseNumber = (() => {
    const combined = `${vaccine} ${dose}`;
    if (/3|third/.test(combined)) return 3;
    if (/2|second/.test(combined)) return 2;
    if (/1|first|birth/.test(combined)) return 1;
    return 1;
  })();

  if (vaccine.includes("bcg")) return "bcg";
  if (vaccine.includes("hepatitis") || vaccine.includes("hep b") || vaccine === "hepb") return "hep_b";
  if (vaccine.includes("penta") || vaccine.includes("pentavalent")) return `penta_${doseNumber}`;
  if (vaccine.includes("opv") || vaccine.includes("oral polio")) return `opv_${doseNumber}`;
  if (vaccine.includes("ipv") || vaccine.includes("inactivated polio")) return `ipv_${doseNumber}`;
  if (vaccine.includes("pcv") || vaccine.includes("pneumococcal")) return `pcv_${doseNumber}`;
  if (vaccine.includes("mcv") || vaccine.includes("measles") || vaccine.includes("mr")) return `mcv_${doseNumber}`;
  return null;
};

async function fetchPaperFormData({ user, month, year }) {
  const { data: assignmentRows, error: assignmentError } = await supabase
    .from("worker_area_assignments")
    .select(`
      id,
      local_area_id,
      local_areas (
        id,
        name,
        type,
        barangays (
          id,
          name,
          district_id,
          districts ( id, name )
        )
      )
    `)
    .eq("worker_id", user.id)
    .eq("is_active", true);

  if (assignmentError) throw new Error(`Unable to load BHW area assignments: ${assignmentError.message}`);

  const assignments = asArray(assignmentRows);
  const areaIds = [...new Set(assignments.map((x) => x.local_area_id).filter(Boolean))];
  const areas = assignments.map((x) => x.local_areas).filter(Boolean);

  const areaNames = [...new Set(areas.map((x) => x.name).filter(Boolean))];
  const barangayNames = [...new Set(areas.map((x) => x.barangays?.name).filter(Boolean))];
  const districtNames = [...new Set(areas.map((x) => x.barangays?.districts?.name).filter(Boolean))];

  if (!areaIds.length) {
    return {
      assignments, areas, areaNames, barangayNames, districtNames,
      pregnancies: [], postpartumRows: [], summaryByArea: [], householdCount: 0,
    };
  }

  const { data: households, error: householdError } = await supabase
    .from("households")
    .select("id, household_code, household_head, address, local_area_id")
    .in("local_area_id", areaIds);
  if (householdError) throw new Error(`Unable to load assigned households: ${householdError.message}`);

  const householdRows = asArray(households);
  const householdIds = householdRows.map((x) => x.id).filter(Boolean);
  if (!householdIds.length) {
    return {
      assignments, areas, areaNames, barangayNames, districtNames,
      pregnancies: [], postpartumRows: [], summaryByArea: [], householdCount: 0,
    };
  }

  const { data: residents, error: residentError } = await supabase
    .from("residents")
    .select("id, household_id, first_name, middle_name, last_name, sex, birth_date, is_archived")
    .in("household_id", householdIds);
  if (residentError) throw new Error(`Unable to load assigned residents: ${residentError.message}`);

  const residentRows = asArray(residents);
  const residentMap = new Map(residentRows.map((x) => [Number(x.id), x]));
  const householdMap = new Map(householdRows.map((x) => [Number(x.id), x]));
  const residentIds = residentRows.map((x) => x.id).filter(Boolean);

  // Count distinct Family Planning clients with an explicitly recorded home
  // visit during the selected reporting month. Facility visits are excluded.
  const { data: fpClientData, error: fpClientError } = residentIds.length
    ? await supabase
        .from("family_planning_clients")
        .select("id,resident_id")
        .in("resident_id", residentIds)
    : { data: [], error: null };
  if (fpClientError) {
    throw new Error(`Unable to load Family Planning clients: ${fpClientError.message}`);
  }

  const fpClients = asArray(fpClientData);
  const fpClientIds = fpClients.map((x) => x.id).filter(Boolean);
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;

  const { data: fpHomeVisitData, error: fpHomeVisitError } = fpClientIds.length
    ? await supabase
        .from("family_planning_visits")
        .select("family_planning_client_id,visit_date,visit_location")
        .in("family_planning_client_id", fpClientIds)
        .eq("visit_location", "home")
        .gte("visit_date", monthStart)
        .lte("visit_date", monthEnd)
    : { data: [], error: null };

  if (fpHomeVisitError) {
    throw new Error(`Unable to load completed FP home visits: ${fpHomeVisitError.message}`);
  }

  const fpHomeVisitClientIds = new Set(
    asArray(fpHomeVisitData)
      .map((row) => Number(row.family_planning_client_id))
      .filter(Number.isFinite),
  );
  const fpClientById = new Map(fpClients.map((row) => [Number(row.id), row]));
  const fpHomeVisitCountByArea = new Map();

  fpHomeVisitClientIds.forEach((clientId) => {
    const client = fpClientById.get(clientId);
    const resident = residentMap.get(Number(client?.resident_id));
    const household = householdMap.get(Number(resident?.household_id));
    const areaId = Number(household?.local_area_id);
    if (!Number.isFinite(areaId)) return;

    if (!fpHomeVisitCountByArea.has(areaId)) {
      fpHomeVisitCountByArea.set(areaId, new Set());
    }
    fpHomeVisitCountByArea.get(areaId).add(clientId);
  });

  if (!residentIds.length) {
    return {
      assignments, areas, areaNames, barangayNames, districtNames,
      pregnancies: [], postpartumRows: [], summaryByArea: [], householdCount: 0,
    };
  }

  const { data: pregnancyRows, error: pregnancyError } = await supabase
    .from("pregnant_women")
    .select("*")
    .in("resident_id", residentIds)
    .lte("date_of_registration", `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`)
    .order("date_of_registration", { ascending: true });
  if (pregnancyError) throw new Error(`Unable to load pregnancy records: ${pregnancyError.message}`);

  const pregnancies = asArray(pregnancyRows);
  const pregnancyIds = pregnancies.map((x) => x.id).filter(Boolean);

  const [ancResult, homeResult, postpartumResult, deliveryResult, pnv4Result, maternalAssessmentResult] = await Promise.all([
    pregnancyIds.length
      ? supabase.from("pregnant_woman_visits").select("*").in("pregnant_woman_id", pregnancyIds).order("visit_date")
      : Promise.resolve({ data: [], error: null }),
    pregnancyIds.length
      ? supabase.from("pregnant_woman_home_visits").select("*").in("pregnant_woman_id", pregnancyIds).order("visit_date")
      : Promise.resolve({ data: [], error: null }),
    pregnancyIds.length
      ? supabase.from("postpartum_visits").select("*").in("pregnant_woman_id", pregnancyIds).order("visit_date")
      : Promise.resolve({ data: [], error: null }),
    pregnancyIds.length
      ? supabase.from("maternal_deliveries").select("*").in("pregnant_woman_id", pregnancyIds)
      : Promise.resolve({ data: [], error: null }),
    pregnancyIds.length
      ? supabase.from("postpartum_supplementations")
          .select("pregnant_woman_id,pnv4_given,pnv4_date")
          .in("pregnant_woman_id", pregnancyIds)
          .eq("pnv4_given", true)
          .gte("pnv4_date", `${year}-${String(month).padStart(2, "0")}-01`)
          .lte("pnv4_date", `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`)
      : Promise.resolve({ data: [], error: null }),
    pregnancyIds.length
      ? supabase.from("maternal_assessments")
          .select("*")
          .in("pregnant_woman_id", pregnancyIds)
          .order("assessment_date")
      : Promise.resolve({ data: [], error: null }),
  ]);

  for (const result of [ancResult, homeResult, postpartumResult, deliveryResult, pnv4Result, maternalAssessmentResult]) {
    if (result.error) throw result.error;
  }

  const ancRows = asArray(ancResult.data);
  const homeRows = asArray(homeResult.data);
  const postpartumVisits = asArray(postpartumResult.data);
  const deliveryRows = asArray(deliveryResult.data);
  const maternalAssessmentRows = asArray(maternalAssessmentResult.data);

  const pregnancyById = new Map(pregnancies.map((x) => [Number(x.id), x]));
  const pregnancyByMother = new Map(pregnancies.map((x) => [Number(x.resident_id), x]));
  const ancByPregnancy = new Map();
  const homeByPregnancy = new Map();
  const postpartumByPregnancy = new Map();
  const maternalAssessmentsByPregnancy = new Map();
  const deliveryByPregnancy = new Map();

  const addGrouped = (map, key, row) => {
    const k = Number(key);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  };

  ancRows.forEach((row) => addGrouped(ancByPregnancy, row.pregnant_woman_id, row));
  homeRows.forEach((row) => addGrouped(homeByPregnancy, row.pregnant_woman_id, row));
  postpartumVisits.forEach((row) => addGrouped(postpartumByPregnancy, row.pregnant_woman_id, row));
  maternalAssessmentRows.forEach((row) => addGrouped(maternalAssessmentsByPregnancy, row.pregnant_woman_id, row));
  deliveryRows.forEach((row) => deliveryByPregnancy.set(Number(row.pregnant_woman_id), row));

  const referenceDate = new Date(Number(year), Number(month), 0);
  const pregnancyDetails = pregnancies.map((pregnancy) => {
    const resident = residentMap.get(Number(pregnancy.resident_id)) || {};
    const household = householdMap.get(Number(resident.household_id)) || {};
    const assignment = assignments.find((a) => Number(a.local_area_id) === Number(household.local_area_id));
    const localArea = assignment?.local_areas || {};
    const home = asArray(homeByPregnancy.get(Number(pregnancy.id))).filter((x) => x.visit_date);
    const anc = asArray(ancByPregnancy.get(Number(pregnancy.id))).filter((x) => x.visit_date);
    const post = asArray(postpartumByPregnancy.get(Number(pregnancy.id))).filter((x) => x.visit_date);
    const maternalAssessments = asArray(maternalAssessmentsByPregnancy.get(Number(pregnancy.id)));
    const delivery = deliveryByPregnancy.get(Number(pregnancy.id)) || null;

    const deliveryDate = delivery?.delivery_date || pregnancy.date_of_delivery || "";
    const activityInMonth =
      inMonth(pregnancy.date_of_registration, month, year) ||
      inMonth(deliveryDate, month, year) ||
      home.some((x) => inMonth(x.visit_date, month, year)) ||
      anc.some((x) => inMonth(x.visit_date, month, year)) ||
      post.some((x) => inMonth(x.visit_date, month, year));

    const ongoing = !pregnancy.is_archived &&
      ["active", "for_review", "high_risk", "referred"].includes(String(pregnancy.status || "").toLowerCase());

    if (!activityInMonth && !ongoing) return null;

    return {
      pregnancy,
      resident,
      household,
      localArea,
      name: getName(resident),
      age: calculateAge(resident.birth_date, referenceDate),
      address: [household.address, localArea.name, localArea.barangays?.name].filter(Boolean).join(", "),
      homeVisits: home,
      ancVisits: anc,
      postpartumVisits: post,
      maternalAssessments,
      delivery,
      deliveryDate,
    };
  }).filter(Boolean);

  // Newborn and immunization records are selected by residents in the BHW's assigned areas.
  const { data: childRows, error: childError } = await supabase
    .from("child_health_records")
    .select("id, resident_id, child_name, date_of_birth, sex, weight_kg, height_cm, date_nbs_done, nbs_result, is_archived")
    .in("resident_id", residentIds);
  if (childError) throw new Error(`Unable to load child health records: ${childError.message}`);

  const children = asArray(childRows);
  const childIds = children.map((x) => x.id).filter(Boolean);

  // Retrieve newborn tracking and immunization records directly.
  // Mother-to-child matching uses child_newborn_tracking.mother_resident_id.
  const [newbornResult, immunizationResult] = await Promise.all([
    childIds.length
      ? supabase
          .from("child_newborn_tracking")
          .select("*")
          .in("child_health_record_id", childIds)
      : Promise.resolve({ data: [], error: null }),
    childIds.length
      ? supabase
          .from("child_immunization")
          .select("*")
          .in("child_health_record_id", childIds)
          .order("vaccination_date")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (newbornResult.error) throw newbornResult.error;
  if (immunizationResult.error) throw immunizationResult.error;

  const childMap = new Map(children.map((x) => [Number(x.id), x]));
  const immunizationsByChild = new Map();

  asArray(immunizationResult.data).forEach((row) =>
    addGrouped(immunizationsByChild, row.child_health_record_id, row)
  );

  const postpartumRows = asArray(newbornResult.data).map((tracking) => {
    const child = childMap.get(Number(tracking.child_health_record_id)) || {};
    const childResident = residentMap.get(Number(child.resident_id)) || {};

    // mother_resident_id references residents.id.
    const motherResidentId = tracking.mother_resident_id || null;
    const motherResident = motherResidentId
      ? residentMap.get(Number(motherResidentId)) || {}
      : {};

    // Match the mother's pregnancy using pregnant_women.resident_id.
    const motherPregnancy = motherResidentId
      ? pregnancyByMother.get(Number(motherResidentId)) || null
      : null;

    const immunizations = asArray(
      immunizationsByChild.get(Number(tracking.child_health_record_id))
    );
    const vaccineDates = {};

    immunizations.forEach((record) => {
      const key = normalizeVaccine(record);
      if (key && record.vaccination_date && !vaccineDates[key]) {
        vaccineDates[key] = record.vaccination_date;
      }
    });

    const hasMonthActivity =
      inMonth(tracking.delivery_date, month, year) ||
      inMonth(tracking.home_visit_24hrs_date, month, year) ||
      inMonth(tracking.home_visit_1week_date, month, year) ||
      inMonth(tracking.home_visit_2_3weeks_date, month, year) ||
      inMonth(tracking.home_visit_4_6weeks_date, month, year) ||
      immunizations.some((x) => inMonth(x.vaccination_date, month, year));

    if (!hasMonthActivity) return null;

    return {
      tracking,
      child,
      childName: child.child_name || getName(childResident),
      childSex: child.sex || childResident.sex || "",
      childBirthDate: child.date_of_birth || childResident.birth_date || "",
      motherName: getName(motherResident),
      motherAge: calculateAge(motherResident.birth_date, referenceDate),
      motherResidentId,
      delivery: motherPregnancy
        ? deliveryByPregnancy.get(Number(motherPregnancy.id)) || null
        : null,
      vaccineDates,
      bcgScar: immunizations.find((x) => x.bcg_scar)?.bcg_scar || "",
      hepbTiming: immunizations.find((x) => x.hepb_timing)?.hepb_timing || "",
      postpartumVisits: motherPregnancy
        ? asArray(postpartumByPregnancy.get(Number(motherPregnancy.id)))
        : [],
      immunizations,
    };
  }).filter(Boolean);

  const hasCompletedPregnancyHomeVisits = (item) => {
    const visitsThisMonth = item.homeVisits.filter((visit) =>
      inMonth(visit.visit_date, month, year)
    );
    return visitsThisMonth.length >= 4;
  };

  const hasCompletedPostpartumHomeVisits = (item) => {
    const tracking = item.tracking || {};
    return Boolean(
      tracking.home_visit_24hrs_date &&
      tracking.home_visit_1week_date &&
      tracking.home_visit_2_3weeks_date &&
      tracking.home_visit_4_6weeks_date
    );
  };

  const getDeliveryPlace = (item) => String(
    item.delivery?.place_of_delivery ||
    item.tracking?.place_of_delivery ||
    item.pregnancy?.place_of_delivery ||
    ""
  ).toLowerCase();

  const summaryByArea = areas.map((area) => {
    const areaPregnancies = pregnancyDetails.filter(
      (x) => Number(x.household.local_area_id) === Number(area.id)
    );
    const areaNewborns = postpartumRows.filter((x) =>
      Number(householdMap.get(Number(
        residentMap.get(Number(x.motherResidentId))?.household_id
      ))?.local_area_id) === Number(area.id)
    );

    const newThisMonth = areaPregnancies.filter((x) =>
      inMonth(x.pregnancy.date_of_registration, month, year)
    );

    const oldThisMonth = areaPregnancies.filter((x) =>
      x.pregnancy.date_of_registration &&
      new Date(`${x.pregnancy.date_of_registration}T00:00:00`) <
        new Date(Number(year), Number(month) - 1, 1) &&
      (!x.deliveryDate ||
        new Date(`${x.deliveryDate}T00:00:00`) >=
          new Date(Number(year), Number(month) - 1, 1))
    );

    const deliveredThisMonth = areaPregnancies.filter((x) =>
      inMonth(x.deliveryDate, month, year)
    );

    const deliveredAtHealthFacility = deliveredThisMonth.filter((item) => {
      const place = getDeliveryPlace(item);
      return /health facilit|hospital|birthing|lying-in|lying in|rural health|health center|health centre|clinic/i.test(place);
    });

    // PNVA is counted only when the saved delivery record explicitly identifies it.
    const deliveredViaPNVA = deliveredThisMonth.filter((item) => {
      const delivery = item.delivery || {};
      const deliveryText = [
        delivery.delivery_attendant,
        delivery.delivery_type,
        delivery.attended_by,
        delivery.delivery_mode,
        delivery.place_of_delivery,
        item.pregnancy.delivery_attendant,
      ].filter(Boolean).join(" ");
      return /PNVA/i.test(deliveryText);
    });

    const deliveredWithFourHomeVisits = deliveredThisMonth.filter(
      hasCompletedPregnancyHomeVisits
    );

    // Carry forward only pregnancies whose expected date of confinement
    // falls in the next month or later, and which have not already delivered
    // before that next-month reporting window.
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

    const trackedNextMonth = areaPregnancies.filter((item) => {
      const status = String(item.pregnancy.status || "active")
        .toLowerCase()
        .replaceAll(" ", "_");
      const edc = String(item.pregnancy.edc || "").slice(0, 10);
      const deliveryDate = String(item.deliveryDate || "").slice(0, 10);

      return !item.pregnancy.is_archived &&
        !excludedPregnancyStatuses.includes(status) &&
        Boolean(edc) &&
        edc >= nextMonthStartISO &&
        (!deliveryDate || deliveryDate >= nextMonthStartISO);
    });

    const homeDeliveries = deliveredThisMonth.filter((item) => {
      const place = getDeliveryPlace(item);
      return place && !/health facilit|hospital|birthing|lying-in|lying in|rural health|health center|health centre|clinic/i.test(place);
    });

    return {
      areaName: area.name || "",
      barangayName: area.barangays?.name || "",
      lastMonth: oldThisMonth.length,
      new: newThisMonth.length,
      total: oldThisMonth.length + newThisMonth.length,
      mcBook: areaPregnancies.filter((x) =>
        Boolean(x.pregnancy.mc_book_number || x.pregnancy.mc_book)
      ).length,
      birthPlan: areaPregnancies.filter((x) =>
        Boolean(x.pregnancy.birth_plan) ||
        x.ancVisits.some((v) => Boolean(v.birth_plan))
      ).length,
      completeHomeVisits: areaPregnancies.filter(hasCompletedPregnancyHomeVisits).length,
      deliveries: deliveredThisMonth.length,
      deliveredAtHealthFacility: deliveredAtHealthFacility.length,
      deliveredViaPNVA: deliveredViaPNVA.length,
      deliveredWithFourHomeVisits: deliveredWithFourHomeVisits.length,
      // Distinct FP clients with a completed (saved) home visit in this area.
      postpartumFPCompleted: fpHomeVisitCountByArea.get(Number(area.id))?.size || 0,
      trackedNextMonth: trackedNextMonth.length,
      homeDeliveries: homeDeliveries.length,
    };
  });

  return {
    assignments, areas, areaNames, barangayNames, districtNames,
    householdCount: householdRows.length,
    pregnancies: pregnancyDetails,
    postpartumRows,
    pnv4Count: new Set(
      asArray(pnv4Result.data)
        .map((row) => Number(row.pregnant_woman_id))
        .filter(Number.isFinite),
    ).size,
    summaryByArea,
  };
}

export async function downloadBhwMonthlyReportPdf({
  report,
  user,
  month,
  year,
  assignedAreas = [],
}) {
  if (!user?.id) throw new Error("BHW user session was not found.");

  const formData = await fetchPaperFormData({ user, month, year });

  // The first two pages reproduce the attached Monthly BHW Report layout
  // using live Supabase records and the current saved report values.
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const portraitWidth = doc.internal.pageSize.getWidth();
  const portraitHeight = doc.internal.pageSize.getHeight();
  const portraitMargin = 7;
  const portraitUsableWidth = portraitWidth - portraitMargin * 2;
  const fullName = [user.first_name, user.middle_name, user.last_name].filter(Boolean).join(" ");
  const monthLabel = `${MONTHS[month - 1]} ${year}`;
  const districtLabel = formData.districtNames.join(", ") || "Not assigned";
  const barangayLabel = formData.barangayNames.join(", ") || "Not assigned";
  const areaLabel = formData.areaNames.join(", ") || assignedAreas.map((x) => x.local_areas?.name).filter(Boolean).join(", ") || "Not assigned";
  const reportData = report || {};
  const reportValue = (value) => value === null || value === undefined ? "" : value;
  const pick = (obj, keys) => {
    for (const key of keys) if (obj?.[key] !== undefined && obj?.[key] !== null && obj?.[key] !== "") return obj[key];
    return "";
  };
  const normalizeResidentSex = (value) => {
    const normalized = String(value ?? "").trim().toLowerCase();
    if (["f", "female", "woman"].includes(normalized)) return "Female";
    if (["m", "male", "man"].includes(normalized)) return "Male";
    return value === null || value === undefined ? "" : String(value).trim();
  };
  // Delivery report weight is the mother's weight recorded at pregnancy registration.
  // Source: pregnant_women.registration_weight_kg (not newborn weight or ANC assessment weight).
  const getMaternalRegistrationWeight = (pregnancy) => {
    const value = pregnancy?.registration_weight_kg;
    if (value === null || value === undefined || String(value).trim() === "") return "";
    const weight = Number(value);
    return Number.isFinite(weight) && weight > 0 ? weight : "";
  };
  const asYesNo = (value) => value === true || String(value).toLowerCase() === "true" || String(value).toLowerCase() === "yes" ? "Yes" : value === false || String(value).toLowerCase() === "false" || String(value).toLowerCase() === "no" ? "No" : "";
  const formHeader = (pageTitle = "") => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text("Republic of the Philippines", portraitWidth / 2, 8, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("CITY HEALTH DEPARTMENT", portraitWidth / 2, 13, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text("Ormoc City", portraitWidth / 2, 17, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    const healthCenterLabel = districtLabel === "Not assigned" ? "District Health Center" : `${districtLabel}${/district/i.test(districtLabel) ? "" : " District"} Health Center`;
    doc.text(healthCenterLabel, portraitWidth / 2, 22, { align: "center" });
    doc.setFontSize(10);
    doc.text(pageTitle || "MONTHLY BHW REPORT", portraitWidth / 2, 28, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.text(`Catchment Area: ${areaLabel}`, portraitWidth / 2, 33, { align: "center" });
    doc.text(`Name: ${fullName || ""}`, portraitMargin, 42);
    doc.text(`Month: ${monthLabel}`, portraitWidth / 2 + 5, 42);
    doc.text(`Barangay: ${barangayLabel}`, portraitMargin, 48);
    doc.text(`Number of Households: ${formData.householdCount ?? ""}`, portraitWidth / 2 + 5, 48);
  };
  const sectionLabel = (label, y) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text(label, portraitMargin, y);
    return y + 3.5;
  };
  const compactTable = (head, body, y, opts = {}) => {
    autoTable(doc, {
      startY: y,
      margin: { left: portraitMargin, right: portraitMargin, top: 5, bottom: 7 },
      head: [head],
      body: body.length ? body : [head.map(() => "")],
      theme: "grid",
      styles: { font: "helvetica", fontSize: opts.fontSize ?? 6, cellPadding: opts.cellPadding ?? 1.05, lineColor: [50, 50, 50], lineWidth: 0.15, textColor: [0, 0, 0], valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: "bold", halign: "center" },
      bodyStyles: { minCellHeight: opts.minCellHeight ?? 5.5 },
      columnStyles: opts.columnStyles || {},
      rowPageBreak: "avoid",
      showHead: "everyPage",
    });
    return doc.lastAutoTable.finalY;
  };
  const addTotalLine = (label, value, y) => {
    // Keep the label and value on one clean baseline with consistent spacing.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    const baseline = y + 2.8;
    doc.text(String(label), portraitMargin + 2, baseline);
    doc.text(String(reportValue(value)), portraitMargin + 27, baseline);
    return y + 8;
  };

  // ---------- PAGE 1: Monthly BHW Report, Sections 1–10 ----------
  formHeader();
  let y = 54;
  const pregnancyItems = asArray(formData.pregnancies);
  const ancForMonth = pregnancyItems.flatMap((item) => asArray(item.ancVisits)
    .filter((visit) => inMonth(visit.visit_date, month, year))
    .map((visit) => ({
      ...visit,
      _woman: item,
      _maternalAssessment: asArray(item.maternalAssessments).find(
        (assessment) => Number(assessment.pregnant_woman_visit_id) === Number(visit.id)
      ),
    })));
  const trimesterForVisit = (visit) => {
    // Prefer the saved maternal-assessment/visit trimester. Fall back to
    // gestational age only when it is genuinely populated.
    const savedTrimester = normalizeTrimester(
      visit._maternalAssessment?.trimester || visit.trimester
    );
    if (savedTrimester) return savedTrimester;

    const rawGa = visit.gestational_age_weeks;
    if (rawGa === null || rawGa === undefined || String(rawGa).trim() === "") return "";
    const ga = Number(rawGa);
    if (!Number.isFinite(ga) || ga <= 0) return "";
    return ga <= 13 ? "First Trimester" : ga <= 27 ? "Second Trimester" : "Third Trimester";
  };

  const trimesterNames = ["First Trimester", "Second Trimester", "Third Trimester"].map((label) =>
    [...new Set(ancForMonth
      .filter((v) => trimesterForVisit(v) === label)
      .map((v) => v._woman.name)
      .filter(Boolean))].join("\\n"));
  const trimesterRows = Array.from(
    { length: Math.max(1, ...trimesterNames.map((v) => v.split("\\n").filter(Boolean).length)) },
    (_, i) => trimesterNames.map((v) => v.split("\\n")[i] || "")
  );
  y = compactTable(["First Trimester", "Second Trimester", "Third Trimester"], trimesterRows, y, { fontSize: 5.9, minCellHeight: 6.2, cellPadding: 1.15 });

  y = sectionLabel("2. Name of 1st trimester pregnant women screened for Nutritional Assessment:", y + 5);

  // Nutritional measurements are stored in maternal_assessments, not
  // necessarily on the ANC visit row. Link by pregnant_woman_id and use the
  // assessment date (or its linked ANC visit date) for the reporting month.
  const ancVisitById = new Map(ancForMonth.map((visit) => [Number(visit.id), visit]));
  const nutritionByWoman = new Map();
  pregnancyItems.forEach((item) => {
    asArray(item.maternalAssessments).forEach((assessment) => {
      const linkedVisit = ancVisitById.get(Number(assessment.pregnant_woman_visit_id));
      const activityDate = assessment.assessment_date || linkedVisit?.visit_date;
      const assessmentTrimester =
        normalizeTrimester(assessment.trimester) ||
        normalizeTrimester(linkedVisit?.trimester) ||
        (linkedVisit ? trimesterForVisit(linkedVisit) : "");
      if (!inMonth(activityDate, month, year) || assessmentTrimester !== "First Trimester") return;

      const weight = Number(pick(assessment, ["weight_kg", "maternal_weight_kg", "weight"]));
      const heightRaw = Number(pick(assessment, ["height_cm", "maternal_height_cm", "height"]));
      const bmiValue = pick(assessment, ["bmi", "BMI", "body_mass_index"]);
      const computedBmi = !bmiValue && weight > 0 && heightRaw > 0
        ? weight / Math.pow(heightRaw > 3 ? heightRaw / 100 : heightRaw, 2)
        : Number(bmiValue);
      const bmi = Number.isFinite(computedBmi) && computedBmi > 0 ? computedBmi.toFixed(1) : bmiValue;
      const classification = String(pick(assessment, ["bmi_category", "bmi_classification", "nutritional_status", "nutrition_status", "bmi_category"])).toLowerCase();
      const low = /low|underweight/.test(classification) || (!classification && Number(bmi) > 0 && Number(bmi) < 18.5);
      const normal = /normal/.test(classification) || (!classification && Number(bmi) >= 18.5 && Number(bmi) <= 22.9);
      const high = /high|overweight|obese/.test(classification) || (!classification && Number(bmi) >= 23);
      if (!(weight > 0 || heightRaw > 0 || (Number.isFinite(Number(bmi)) && Number(bmi) > 0))) return;

      // One row per pregnant woman; the first qualifying first-trimester
      // nutritional assessment in the selected month is shown.
      if (!nutritionByWoman.has(Number(item.pregnancy.id))) {
        nutritionByWoman.set(Number(item.pregnancy.id), [
          item.name, bmi || "", low ? "✓" : "", normal ? "✓" : "", high ? "✓" : ""
        ]);
      }
    });
  });
  const nutritionRows = [...nutritionByWoman.values()];
  y = compactTable(["Name", "BMI (value)", "Low (<18.5)", "Normal (18.5-22.9)", "High (>=23.0)"], nutritionRows, y, { fontSize: 5.6, minCellHeight: 5.8, cellPadding: 1.1 });

  y = sectionLabel("3. Name of Teenage Pregnant Women tracked for the month:", y + 5);
  const teenRows = pregnancyItems
    .filter((item) =>
      item.age !== "" &&
      item.age !== null &&
      item.age !== undefined &&
      Number.isFinite(Number(item.age)) &&
      Number(item.age) < 20 &&
      (item.ancVisits.some((v) => inMonth(v.visit_date, month, year)) ||
        item.homeVisits.some((v) => inMonth(v.visit_date, month, year)) ||
        inMonth(item.pregnancy?.date_of_registration, month, year))
    )
    .map((item) => [item.name, item.age]);
  y = compactTable(["Name", "Age"], teenRows, y, { fontSize: 5.8, minCellHeight: 5.8, cellPadding: 1.1 });

  y = sectionLabel("4. Number of pregnant women given deworming tablet:", y + 4);
  y = addTotalLine("Total:", reportData.pregnant_deworming, y);
  y = sectionLabel("5. Name of postpartum women 1 month given Vitamin A:", y);
  y = addTotalLine("Total:", reportData.postpartum_vitamin_a, y);

  y = sectionLabel("6. Number of Deliveries this month:", y);
  const deliveryItems = pregnancyItems.filter((item) => inMonth(item.deliveryDate || item.delivery?.delivery_date || item.pregnancy?.date_of_delivery, month, year));
  const deliveryRows = deliveryItems.map((item) => {
    const d = item.delivery || {};
    const p = item.pregnancy || {};
    const deliveryDate = item.deliveryDate || d.delivery_date || p.date_of_delivery || "";
    // Use the mother's pregnancy-registration weight directly from pregnant_women.
    const maternalWeight = getMaternalRegistrationWeight(p);
    return [
      item.name,
      item.age,
      normalizeResidentSex(item.resident?.sex),
      maternalWeight,
      formatDate(deliveryDate),
      pick(d, ["delivery_type", "type_of_delivery", "mode_of_delivery"]) || pick(p, ["delivery_type", "type_of_delivery"]),
      pick(d, ["place_of_delivery"]) || p.place_of_delivery || "",
      pick(d, ["delivery_attendant", "attended_by", "attendant"]) || p.attended_by || "",
      pick(d, ["tt_status", "tetanus_status", "tt_immunization_status"]) || pick(p, ["tt_status", "tetanus_toxoid_status"]) || "",
    ];
  });
  y = compactTable(["Name", "Age", "Sex", "Weight", "Date of Delivery", "Type of Delivery", "Place", "Attendant", "TT Status"], deliveryRows, y, { fontSize: 5.0, minCellHeight: 6, cellPadding: 1.0 });
  y = addTotalLine("Total Deliveries:", deliveryItems.length, y + 3);
  y = sectionLabel("7. Number of women initiated breastfeeding:", y);
  const breastfeedingFlags = deliveryItems.map((item) => pick(item.delivery, ["initiated_breastfeeding", "breastfeeding_initiated", "early_initiation_of_breastfeeding", "breastfeeding_started"]) || pick(item.pregnancy, ["initiated_breastfeeding", "breastfeeding_initiated"])).filter((value) => value !== "");
  const breastfeedingInitiated = breastfeedingFlags.length ? breastfeedingFlags.filter((value) => asYesNo(value) === "Yes").length : "";
  y = addTotalLine("Total:", breastfeedingInitiated, y);
  y = sectionLabel("8. Number of infants exclusively breastfed:", y);
  const exclusiveBreastfeeding = reportData.newborn_tracking?.summary?.exclusive_breastfeeding;
  y = addTotalLine("Total:", exclusiveBreastfeeding ?? "", y);

  y = sectionLabel("9. Number of children given immunization for the month:", y);
  const vaccineColumns = [["BCG", "bcg"], ["HEPA B", "hep_b"], ["PENTA 1", "penta_1"], ["PENTA 2", "penta_2"], ["PENTA 3", "penta_3"], ["OPV 1", "opv_1"], ["OPV 2", "opv_2"], ["OPV 3", "opv_3"], ["IPV", "ipv_1"], ["PCV 1", "pcv_1"], ["PCV 2", "pcv_2"], ["PCV 3", "pcv_3"], ["MR 1", "mcv_1"], ["MR 2", "mcv_2"]];
  const vaccineCounts = Object.fromEntries(vaccineColumns.map(([, key]) => [key, new Set()]));
  asArray(formData.postpartumRows).forEach((item) => asArray(item.immunizations).filter((v) => inMonth(v.vaccination_date, month, year)).forEach((v) => {
    const key = normalizeVaccine(v);
    if (key && vaccineCounts[key]) vaccineCounts[key].add(item.child?.id || item.childName);
  }));
  y = compactTable(vaccineColumns.map(([label]) => label), [vaccineColumns.map(([, key]) => vaccineCounts[key]?.size || 0)], y, { fontSize: 5.0, minCellHeight: 6, cellPadding: 1.0 });

  y = sectionLabel("10. FAMILY PLANNING (New Acceptors, Drop-outs and Current Users)", y + 4);
  const fp = reportData.family_planning || {};
  const fpMethodValues = (group) => ["btl", "nsv", "coc", "pop", "iud", "dmpa", "lam", "condom", "implant"].map((k) => group?.[k] ?? 0);
  const fpRows = [["New Acceptors", "15-19 y.o.", fp.new_acceptors?.age_15_19 || 0, ...fpMethodValues(fp.new_acceptors)],
    ["", "20-49 y.o.", fp.new_acceptors?.age_20_49 || 0, ...Array(9).fill("")],
    ["Drop-out", "15-19 y.o.", fp.dropouts?.age_15_19 || 0, ...fpMethodValues(fp.dropouts)],
    ["", "20-49 y.o.", fp.dropouts?.age_20_49 || 0, ...Array(9).fill("")],
    ["Current Users", "15-19 y.o.", fp.current_users?.age_15_19 || 0, ...fpMethodValues(fp.current_users)],
    ["", "20-49 y.o.", fp.current_users?.age_20_49 || 0, ...Array(9).fill("")]];
  y = compactTable(["Category", "Age", "Total", "BTL", "NSV", "Pills COC", "Pills POP", "IUD", "DMPA", "LAM", "Condom", "Implant"], fpRows, y, { fontSize: 5.0, minCellHeight: 5.4, cellPadding: 0.95 });

  // ---------- PAGE 2: Official BHW Report, Sections 11–16 ----------
  doc.addPage("a4", "portrait");
  formHeader();
  y = 56;
  y = sectionLabel("11. Number of WRA given deworming tablet:", y);
  y = addTotalLine("Total:", reportData.women_deworming, y);
  y = sectionLabel("12. Number of patients referred for consultation:", y);
  y = addTotalLine("Total:", reportData.consultation_referrals, y);
  y = sectionLabel("13. IEC:", y);
  const iec = reportData.iec || {};
  y = compactTable(["Individual Health Counseling", "Bench Conference", "Household Study Group", "Care Givers Class"], [[iec.individual_health_counseling ?? 0, iec.bench_conference ?? 0, iec.household_study_group ?? 0, iec.care_giver_class ?? 0]], y, { fontSize: 5.5, minCellHeight: 5 });
  y = sectionLabel("14. Number of patients referred for TB-DOTS:", y + 4);
  y = addTotalLine("Total:", reportData.tb_dots_referrals, y);
  y = sectionLabel("15. Agencies coordinated this month:", y);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  const agencyLines = doc.splitTextToSize(safeText(reportData.agencies_coordinated), portraitUsableWidth - 4);
  doc.text(agencyLines.length ? agencyLines : [""], portraitMargin + 2, y + 4);
  y += Math.max(9, agencyLines.length * 3.5 + 4);
  y = sectionLabel("16. Deaths:", y);
  // mortality_records uses deceased_name, age_at_death_years, and cause_of_death.
  // Keep legacy aliases as fallbacks for reports saved before this mapping was corrected.
  const deathRows = asArray(reportData.deaths).map((d) => {
    const deathDate = String(d.date_of_death || "").slice(0, 10);
    const deathReferenceDate = deathDate
      ? new Date(`${deathDate}T00:00:00`)
      : null;
    const calculatedAge =
      d.date_of_birth && deathReferenceDate &&
      !Number.isNaN(deathReferenceDate.getTime())
        ? calculateAge(d.date_of_birth, deathReferenceDate)
        : "";
    const ageAtDeath =
      d.age_at_death_years !== null && d.age_at_death_years !== undefined
        ? d.age_at_death_years
        : (d.age !== null && d.age !== undefined && d.age !== ""
            ? d.age
            : calculatedAge);

    return [
      d.deceased_name || d.name || getName(d) || "",
      ageAtDeath,
      d.sex || "",
      formatDate(d.date_of_death),
      d.cause_of_death || d.cause || "",
    ];
  });
  y = compactTable(["Name", "Age", "Sex", "Date of Death", "Causes"], deathRows, y, { fontSize: 5.5, minCellHeight: 5 });

  doc.setFont("helvetica", "normal"); doc.setFontSize(7);
  doc.text("Prepared by:", portraitMargin, portraitHeight - 19);
  doc.setFont("helvetica", "bold");
  doc.text(fullName || "____________________________", portraitMargin, portraitHeight - 13);
  doc.setFont("helvetica", "normal");
  doc.text("Barangay Health Worker (BHW)", portraitMargin, portraitHeight - 9);

  // Continue the existing detailed report in landscape A4 starting on page 3.
  doc.addPage("a4", "landscape");

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 8;
  const usableWidth = pageWidth - margin * 2;
  const addHeader = (title, subtitle = "") => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("REPUBLIC OF THE PHILIPPINES", pageWidth / 2, 9, { align: "center" });
    doc.setFontSize(10);
    doc.text("CITY HEALTH DEPARTMENT", pageWidth / 2, 14, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`District: ${districtLabel}    Barangay: ${barangayLabel}`, pageWidth / 2, 19, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(title, pageWidth / 2, 27, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Month: ${monthLabel}     BHW: ${fullName || "Not recorded"}`, margin, 34);
    if (subtitle) doc.text(subtitle, pageWidth - margin, 34, { align: "right" });
  };

  const addFooter = (page, total) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.text(`Prepared by: ${fullName || "________________"}  |  Barangay Health Worker`, margin, pageHeight - 5);
    doc.text(`Page ${page} of ${total}`, pageWidth - margin, pageHeight - 5, { align: "right" });
  };

  const drawTable = (head, body, options = {}) => {
    autoTable(doc, {
      startY: options.startY || 39,
      margin: { left: margin, right: margin, top: 10, bottom: 12 },
      head: [head],
      body: body.length ? body : [head.map(() => "")],
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: options.fontSize ?? 7,
        cellPadding: options.cellPadding ?? 1.3,
        lineColor: [35, 35, 35],
        lineWidth: 0.15,
        textColor: [0, 0, 0],
        valign: "middle",
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: [238, 238, 238],
        textColor: [0, 0, 0],
        fontStyle: "bold",
        halign: "center",
      },
      bodyStyles: { minCellHeight: options.minCellHeight ?? 7 },
      columnStyles: options.columnStyles || {},
      rowPageBreak: "avoid",
      showHead: "everyPage",
      didDrawPage: options.didDrawPage,
    });
    return doc.lastAutoTable.finalY;
  };

  // =====================================================
  // PAGE 3 — INDIVIDUAL PREGNANCY TRACKING FORM
  // Reuse the landscape page opened above; do not add another blank page.
  // =====================================================

  addHeader("PREGNANCY TRACKING FORM", "INDIVIDUAL MATERNAL MONITORING");
  const pregnancyRows = formData.pregnancies.map((item, index) => {
    const home = item.homeVisits.slice(0, 4);
    const anc = item.ancVisits.slice(0, 4);
    return [
      index + 1,
      item.name,
      item.age,
      item.address,
      formatDate(item.pregnancy.lmp),
      formatDate(item.pregnancy.edc),
      item.pregnancy.mc_book_number || "",
      item.pregnancy.birth_plan || anc.some((x) => x.birth_plan) ? "Yes" : "No",
      ...[0, 1, 2, 3].map((i) => formatDate(home[i]?.visit_date)),
      ...[0, 1, 2, 3].map((i) => formatDate(anc[i]?.visit_date)),
      formatDate(item.deliveryDate),
      item.delivery?.pregnancy_outcome || item.pregnancy.pregnancy_outcome || "",
      item.delivery?.delivery_attendant || item.pregnancy.attended_by || "",
    ];
  });

  drawTable(
    [
      "No.", "Name of Pregnant Woman", "Age", "Address", "LMP", "EDC",
      "MC Book No.", "Birth Plan",
      "CHT Home Visit 1", "CHT Home Visit 2", "CHT Home Visit 3", "CHT Home Visit 4",
      "Midwife ANC 1", "Midwife ANC 2", "Midwife ANC 3", "Midwife ANC 4",
      "Date of Delivery", "Outcome", "Attended By",
    ],
    pregnancyRows,
    {
      startY: 40,
      fontSize: 5.2,
      cellPadding: 1,
      minCellHeight: 9,
      columnStyles: {
        0: { cellWidth: 7, halign: "center" },
        1: { cellWidth: 27 },
        2: { cellWidth: 8, halign: "center" },
        3: { cellWidth: 27 },
      },
    },
  );

  // =====================================================
  // PAGE 3 — POSTPARTUM & NEWBORN TRACKING FORM
  // =====================================================

  doc.addPage();
  addHeader("POSTPARTUM & NEWBORN TRACKING FORM", "MATERNAL AND INFANT FOLLOW-UP");
  const vaccineKeys = [
    ["BCG", "bcg"],
    ["HEP B", "hep_b"],
    ["PENTA 1", "penta_1"],
    ["PENTA 2", "penta_2"],
    ["PENTA 3", "penta_3"],
    ["OPV 1", "opv_1"],
    ["OPV 2", "opv_2"],
    ["OPV 3", "opv_3"],
    ["IPV 1", "ipv_1"],
    ["IPV 2", "ipv_2"],
    ["PCV 1", "pcv_1"],
    ["PCV 2", "pcv_2"],
    ["PCV 3", "pcv_3"],
    ["MCV 1", "mcv_1"],
  ];

  const newbornRows = formData.postpartumRows.map((item, index) => {
    const tracking = item.tracking;
    const vaccineDates = item.vaccineDates || {};
    return [
      index + 1,
      item.motherName,
      item.motherAge,
      tracking.place_of_delivery || item.delivery?.place_of_delivery || "",
      formatDate(tracking.delivery_date || item.delivery?.delivery_date),
      formatDate(tracking.home_visit_24hrs_date),
      formatDate(tracking.home_visit_1week_date),
      formatDate(tracking.home_visit_2_3weeks_date),
      formatDate(tracking.home_visit_4_6weeks_date),
      tracking.family_planning_method || "",
      item.childName,
      safeText(tracking.birth_weight_kg ?? item.child.weight_kg),
      item.childSex,
      tracking.newborn_screening_done ? "Yes" : "No",
      formatDate(tracking.newborn_screening_date || item.child.date_nbs_done),
      tracking.newborn_screening_result || item.child.nbs_result || "",
      ...vaccineKeys.map(([, key]) => formatDate(vaccineDates[key])),
    ];
  });

  drawTable(
    [
      "No.", "Name of Mother", "Age", "Place of Delivery", "Date of Delivery",
      "Home Visit 24 hrs", "Home Visit 1 week", "Home Visit 2–3 weeks", "Home Visit 4–6 weeks",
      "FP Method Used", "Name of Child", "Birth Weight (kg)", "Sex",
      "NBS Done", "NBS Date", "NBS Result",
      ...vaccineKeys.map(([label]) => label),
    ],
    newbornRows,
    {
      startY: 40,
      fontSize: 4.5,
      cellPadding: 0.8,
      minCellHeight: 9,
      columnStyles: {
        0: { cellWidth: 6, halign: "center" },
        1: { cellWidth: 22 },
        2: { cellWidth: 7, halign: "center" },
        3: { cellWidth: 18 },
        4: { cellWidth: 15 },
      },
    },
  );

  // Add notes for vaccine columns which store status/timing, not administration dates.
  const noteY = Math.min(doc.lastAutoTable.finalY + 5, pageHeight - 15);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(6);
  doc.text(
    "Note: Immunization columns show recorded vaccination dates from child_immunization. BCG scar and Hepatitis B timing are stored as separate status fields and are not dates.",
    margin,
    noteY,
    { maxWidth: usableWidth },
  );

  // =====================================================
  // FINAL REPORT SECTION — CHT MONTHLY PREGNANCY TRACKING REPORT
  // Reproduces the paper form's 15-column layout and 3-row grouped header.
  // =====================================================

  doc.addPage("a4", "landscape");

  // Use the same official heading format as the preceding BHW report pages.
  addHeader("CHT MONTHLY PREGNANCY TRACKING REPORT", `Reporting Month: ${monthLabel}`);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(`Area(s) of Assignment: ${areaLabel}`, margin, 40);

  const summaryRows = formData.summaryByArea.map((row, index) => [
    index + 1,
    row.areaName,
    row.lastMonth,
    row.new,
    row.total,
    row.mcBook,
    row.birthPlan,
    row.completeHomeVisits,
    row.deliveries,
    row.deliveredAtHealthFacility,
    row.deliveredViaPNVA,
    row.deliveredWithFourHomeVisits,
    row.postpartumFPCompleted,
    row.trackedNextMonth,
    row.homeDeliveries,
  ]);

  const totalKeys = [
    "lastMonth", "new", "total", "mcBook", "birthPlan",
    "completeHomeVisits", "deliveries", "deliveredAtHealthFacility",
    "deliveredViaPNVA", "deliveredWithFourHomeVisits",
    "postpartumFPCompleted", "trackedNextMonth", "homeDeliveries",
  ];

  const totals = formData.summaryByArea.reduce((acc, row) => {
    totalKeys.forEach((key) => {
      acc[key] = (acc[key] || 0) + Number(row[key] || 0);
    });
    return acc;
  }, {});

  const summaryBody = [
    ...summaryRows,
    [
      "", "TOTAL",
      totals.lastMonth || 0,
      totals.new || 0,
      totals.total || 0,
      totals.mcBook || 0,
      totals.birthPlan || 0,
      totals.completeHomeVisits || 0,
      totals.deliveries || 0,
      totals.deliveredAtHealthFacility || 0,
      totals.deliveredViaPNVA || 0,
      totals.deliveredWithFourHomeVisits || 0,
      totals.postpartumFPCompleted || 0,
      totals.trackedNextMonth || 0,
      totals.homeDeliveries || 0,
    ],
  ];

  autoTable(doc, {
    startY: 44,
    margin: { left: margin, right: margin, top: 6, bottom: 12 },
    head: [
      [
        { content: "No.", rowSpan: 3, styles: { valign: "middle" } },
        { content: "Area of Assignment", rowSpan: 3, styles: { valign: "middle" } },
        { content: "PREGNANCY TRACKING", colSpan: 6, styles: { halign: "center" } },
        { content: "DELIVERIES THIS MONTH", colSpan: 4, styles: { halign: "center" } },
        { content: "FAMILY PLANNING\nNo. of FP clients with completed home visit this month", rowSpan: 3, styles: { valign: "middle" } },
        { content: "No. of pregnant women to be tracked next month", rowSpan: 3, styles: { valign: "middle" } },
        { content: "No. of Home Delivery", rowSpan: 3, styles: { valign: "middle" } },
      ],
      [
        { content: "No. of women reached", colSpan: 3, styles: { halign: "center" } },
        { content: "Pregnancy with MC Book", rowSpan: 2, styles: { valign: "middle" } },
        { content: "Pregnancy with recommendation of Birth Plan", rowSpan: 2, styles: { valign: "middle" } },
        { content: "Pregnancy with complete HV this month", rowSpan: 2, styles: { valign: "middle" } },
        { content: "No. of deliveries this month", rowSpan: 2, styles: { valign: "middle" } },
        { content: "No. who delivered at HF", rowSpan: 2, styles: { valign: "middle" } },
        { content: "No. who delivered with delivery via PNVA", rowSpan: 2, styles: { valign: "middle" } },
        { content: "No. who delivered with completed 4HV", rowSpan: 2, styles: { valign: "middle" } },
      ],
      ["Last Month", "New", "Total"],
    ],
    body: summaryBody,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 5.5,
      cellPadding: 1.25,
      lineColor: [35, 35, 35],
      lineWidth: 0.15,
      textColor: [0, 0, 0],
      valign: "middle",
      halign: "center",
      overflow: "linebreak",
      minCellHeight: 11,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
      valign: "middle",
    },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 35, halign: "left" },
      2: { cellWidth: 14 },
      3: { cellWidth: 12 },
      4: { cellWidth: 12 },
      5: { cellWidth: 16 },
      6: { cellWidth: 24 },
      7: { cellWidth: 22 },
      8: { cellWidth: 17 },
      9: { cellWidth: 17 },
      10: { cellWidth: 19 },
      11: { cellWidth: 19 },
      12: { cellWidth: 24 },
      13: { cellWidth: 22 },
      14: { cellWidth: 20 },
    },
    didParseCell(data) {
      if (data.section === "body" && data.row.index === summaryBody.length - 1) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [245, 245, 245];
      }
    },
    rowPageBreak: "avoid",
    showHead: "everyPage",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(`Total assigned areas: ${formData.areas.length}`, margin, Math.min(doc.lastAutoTable.finalY + 7, pageHeight - 7));
  // =====================================================
  // PAGE NUMBERS AND DOWNLOAD
  // =====================================================

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const currentWidth = doc.internal.pageSize.getWidth();
    const currentHeight = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.text(`Page ${page} of ${pageCount}`, currentWidth - 8, currentHeight - 4, { align: "right" });
    if (page >= 3) {
      doc.text(`Prepared by: ${fullName || "________________"} | Barangay Health Worker`, 8, currentHeight - 4);
    }
  }

  const filename = `BHW_Monthly_Report_${MONTHS[month - 1]}_${year}.pdf`;
  doc.save(filename);
}

