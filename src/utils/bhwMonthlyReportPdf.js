import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "../lib/supabase";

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
      pregnancies: [], postpartumRows: [], summaryByArea: [],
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
      pregnancies: [], postpartumRows: [], summaryByArea: [],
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

  if (!residentIds.length) {
    return {
      assignments, areas, areaNames, barangayNames, districtNames,
      pregnancies: [], postpartumRows: [], summaryByArea: [],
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

  const [ancResult, homeResult, postpartumResult, deliveryResult] = await Promise.all([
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
  ]);

  for (const result of [ancResult, homeResult, postpartumResult, deliveryResult]) {
    if (result.error) throw result.error;
  }

  const ancRows = asArray(ancResult.data);
  const homeRows = asArray(homeResult.data);
  const postpartumVisits = asArray(postpartumResult.data);
  const deliveryRows = asArray(deliveryResult.data);

  const pregnancyById = new Map(pregnancies.map((x) => [Number(x.id), x]));
  const pregnancyByMother = new Map(pregnancies.map((x) => [Number(x.resident_id), x]));
  const ancByPregnancy = new Map();
  const homeByPregnancy = new Map();
  const postpartumByPregnancy = new Map();
  const deliveryByPregnancy = new Map();

  const addGrouped = (map, key, row) => {
    const k = Number(key);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  };

  ancRows.forEach((row) => addGrouped(ancByPregnancy, row.pregnant_woman_id, row));
  homeRows.forEach((row) => addGrouped(homeByPregnancy, row.pregnant_woman_id, row));
  postpartumVisits.forEach((row) => addGrouped(postpartumByPregnancy, row.pregnant_woman_id, row));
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

    const postpartumWithFPAndCompletedVisits = areaNewborns.filter((item) =>
      Boolean(item.tracking?.family_planning_method) &&
      hasCompletedPostpartumHomeVisits(item)
    );

    const trackedNextMonth = areaPregnancies.filter((item) => {
      const status = String(item.pregnancy.status || "").toLowerCase();
      const isActive = !item.pregnancy.is_archived &&
        !["delivered", "completed", "closed", "miscarriage", "aborted"].includes(status);
      return isActive && (
        !item.deliveryDate ||
        new Date(`${item.deliveryDate}T00:00:00`) >= new Date(Number(year), Number(month), 1)
      );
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
      postpartumFPCompleted: postpartumWithFPAndCompletedVisits.length,
      trackedNextMonth: trackedNextMonth.length,
      homeDeliveries: homeDeliveries.length,
    };
  });

  return {
    assignments, areas, areaNames, barangayNames, districtNames,
    pregnancies: pregnancyDetails,
    postpartumRows,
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

  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 8;
  const usableWidth = pageWidth - margin * 2;
  const fullName = [user.first_name, user.middle_name, user.last_name].filter(Boolean).join(" ");
  const monthLabel = `${MONTHS[month - 1]} ${year}`;
  const districtLabel = formData.districtNames.join(", ") || "Not assigned";
  const barangayLabel = formData.barangayNames.join(", ") || "Not assigned";
  const areaLabel = formData.areaNames.join(", ") || assignedAreas.map((x) => x.local_areas?.name).filter(Boolean).join(", ") || "Not assigned";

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
  // PAGE 1 — CHT MONTHLY PREGNANCY TRACKING REPORT
  // Matches the 15-column paper form and grouped headings.
  // =====================================================

  addHeader("CHT MONTHLY PREGNANCY TRACKING REPORT", "SUMMARY BY AREA OF ASSIGNMENT");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(`Area(s) of Assignment: ${areaLabel}`, margin, 38);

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
    startY: 43,
    margin: { left: margin, right: margin, top: 10, bottom: 12 },
    head: [
      [
        { content: "No.", rowSpan: 3, styles: { valign: "middle" } },
        { content: "Area of Assignment", rowSpan: 3, styles: { valign: "middle" } },
        { content: "PREGNANT TRACKING", colSpan: 6, styles: { halign: "center" } },
        { content: "DELIVERIES THIS MONTH", colSpan: 4, styles: { halign: "center" } },
        { content: "POST PARTUM", rowSpan: 3, styles: { valign: "middle" } },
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
        { content: "No. who delivered via PNVA", rowSpan: 2, styles: { valign: "middle" } },
        { content: "No. who delivered with completed 4HV", rowSpan: 2, styles: { valign: "middle" } },
      ],
      ["Last Month", "New", "Total"],
    ],
    body: summaryBody,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 5.8,
      cellPadding: 1.5,
      lineColor: [35, 35, 35],
      lineWidth: 0.15,
      textColor: [0, 0, 0],
      valign: "middle",
      halign: "center",
      overflow: "linebreak",
      minCellHeight: 10,
    },
    headStyles: {
      fillColor: [238, 238, 238],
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
  doc.setFontSize(8);
  doc.text(`Total assigned areas: ${formData.areas.length}`, margin, doc.lastAutoTable.finalY + 9);
  doc.text(`Reporting period: ${monthLabel}`, pageWidth - margin, doc.lastAutoTable.finalY + 9, { align: "right" });

  // =====================================================
  // PAGE 2 — INDIVIDUAL PREGNANCY TRACKING FORM
  // =====================================================

  doc.addPage();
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
  // PAGE NUMBERS AND DOWNLOAD
  // =====================================================

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    addFooter(page, pageCount);
  }

  const filename = `BHW_Monthly_Report_${MONTHS[month - 1]}_${year}.pdf`;
  doc.save(filename);
}

