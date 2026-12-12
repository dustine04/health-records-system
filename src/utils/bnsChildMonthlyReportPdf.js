
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "../lib/supabase";

/* =========================================================
   CONSTANTS
========================================================= */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const MONITORING_SECTIONS = [
  {
    key: "newborn",
    title: "Newborn Tracking",
    columns: [
      ["child_name", "Child"],
      ["delivery_date", "Delivery Date"],
      ["place_of_delivery", "Place of Delivery"],
      ["birth_weight_kg", "Birth Weight (kg)"],
      ["newborn_screening_done", "Screening Done"],
      ["newborn_screening_date", "Screening Date"],
      ["newborn_screening_result", "Screening Result"],
      ["exclusive_breastfeeding", "Exclusive Breastfeeding"],
      ["remarks", "Remarks"],
    ],
  },
  {
    key: "growth",
    title: "Growth Monitoring",
    columns: [
      ["child_name", "Child"],
      ["monitoring_date", "Date"],
      ["weight_kg", "Weight (kg)"],
      ["height_cm", "Height (cm)"],
      ["muac_cm", "MUAC (cm)"],
    ],
  },
  {
    key: "immunization",
    title: "Immunization",
    columns: [
      ["child_name", "Child"],
      ["vaccination_date", "Date"],
      ["vaccine_name", "Vaccine"],
      ["dose", "Dose"],
      ["facility", "Facility"],
      ["remarks", "Remarks"],
    ],
  },
  {
    key: "feeding",
    title: "Breastfeeding and Complementary Feeding",
    columns: [
      ["child_name", "Child"],
      ["record_date", "Date"],
      ["breastfeeding_status", "Breastfeeding"],
      ["complementary_feeding_status", "Complementary Feeding"],
      ["feeding_notes", "Notes"],
    ],
  },
  {
    key: "micronutrients",
    title: "Micronutrient Supplementation",
    columns: [
      ["child_name", "Child"],
      ["supplementation_date", "Date"],
      ["supplement_name", "Supplement"],
      ["dosage", "Dosage"],
      ["status", "Status"],
      ["remarks", "Remarks"],
    ],
  },
  {
    key: "deworming",
    title: "Deworming",
    columns: [
      ["child_name", "Child"],
      ["deworming_date", "Date"],
      ["medicine", "Medicine"],
      ["dosage", "Dosage"],
      ["status", "Status"],
      ["remarks", "Remarks"],
    ],
  },
  {
    key: "sick",
    title: "Sick Child Consultation & Management",
    columns: [
      ["child_name", "Child"],
      ["consultation_date", "Consultation Date"],
      ["consultation_type", "Consultation Type"],
      ["diagnosis", "Diagnosis"],
      ["other_diagnosis", "Other Diagnosis"],
      ["vitamin_a_given", "Vitamin A Given"],
      ["vitamin_a_dosage", "Vitamin A Dosage"],
      ["ors_given", "ORS Given"],
      ["zinc_given", "Zinc Given"],
      ["pneumonia_treatment_status", "Pneumonia Treatment Status"],
      ["treatment_completion_date", "Treatment Completion Date"],
      ["referral", "Referral"],
      ["notes", "Notes"],
    ],
  },
  {
    key: "followups",
    title: "SOAP / Follow-up",
    columns: [
      ["child_name", "Child"],
      ["followup_date", "Date"],
      ["subjective", "Subjective"],
      ["objective", "Objective"],
      ["assessment", "Assessment"],
      ["plan", "Plan"],
      ["referral", "Referral"],
      ["remarks", "Remarks"],
    ],
  },
];

const POPULATION_CATEGORIES = [
  ["age_0_11", "0-11 months old"],
  ["age_0_12", "0-12 months old"],
  ["age_13_23", "13-23 months old"],
  ["age_24_59", "24-59 months old"],
];

/* =========================================================
   HELPERS
========================================================= */

function asObject(value) {
  if (Array.isArray(value)) {
    return value[0] || null;
  }
  return value || null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") {
    return "";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}

function formatDate(value) {
  if (!value) return "";

  const raw = String(value);

  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return formatValue(value);
  }

  const [year, month, day] = raw.slice(0, 10).split("-").map(Number);
  const date = new Date(year, month - 1, day);

  if (Number.isNaN(date.getTime())) {
    return raw;
  }

  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getFullName(user) {
  return [
    user?.first_name,
    user?.middle_name,
    user?.last_name,
  ]
    .filter(Boolean)
    .join(" ") || user?.name || user?.username || "Not specified";
}

function getUnique(values) {
  return [
    ...new Set(
      values
        .filter((value) => value !== null && value !== undefined)
        .map(String)
    ),
  ];
}

function safeFilename(value) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function getCategoryValue(reportData, category, field) {
  return Number(reportData?.[category]?.[field] || 0);
}

/* =========================================================
   FETCH BNS AREA, DISTRICT, AND HOUSEHOLD COUNT
========================================================= */

async function getBnsReportLocation({
  userId,
  barangayId,
}) {
  const { data: assignments, error: assignmentError } =
    await supabase
      .from("worker_area_assignments")
      .select(`
        local_area_id,
        local_areas (
          id,
          name,
          type,
          barangays (
            id,
            name,
            district_id,
            districts (
              id,
              name
            )
          )
        )
      `)
      .eq("worker_id", userId)
      .eq("is_active", true);

  if (assignmentError) {
    throw new Error(
      `Unable to retrieve assigned areas: ${assignmentError.message}`
    );
  }

  const selectedAssignments = asArray(assignments).filter((assignment) => {
    const localArea = asObject(assignment.local_areas);
    const barangay = asObject(localArea?.barangays);

    return String(barangay?.id) === String(barangayId);
  });

  const areaIds = getUnique(
    selectedAssignments.map((assignment) => assignment.local_area_id)
  );

  const areaNames = getUnique(
    selectedAssignments.map((assignment) => {
      const area = asObject(assignment.local_areas);

      if (!area?.name) return null;

      return area.type
        ? `${area.type}: ${area.name}`
        : area.name;
    })
  );

  const barangayNames = getUnique(
    selectedAssignments.map((assignment) => {
      const area = asObject(assignment.local_areas);
      const barangay = asObject(area?.barangays);
      return barangay?.name;
    })
  );

  const districtNames = getUnique(
    selectedAssignments.map((assignment) => {
      const area = asObject(assignment.local_areas);
      const barangay = asObject(area?.barangays);
      const district = asObject(barangay?.districts);
      return district?.name;
    })
  );

  let householdCount = 0;

  if (areaIds.length > 0) {
    const { count, error: householdError } =
      await supabase
        .from("households")
        .select("id", {
          count: "exact",
          head: true,
        })
        .in("local_area_id", areaIds);

    if (householdError) {
      throw new Error(
        `Unable to retrieve household count: ${householdError.message}`
      );
    }

    householdCount = count ?? 0;
  }

  const assignedAreas = selectedAssignments
    .map((assignment) => {
      const area = asObject(assignment.local_areas);
      if (!assignment.local_area_id || !area?.name) return null;
      return {
        id: String(assignment.local_area_id),
        name: area.type ? `${area.type}: ${area.name}` : area.name,
      };
    })
    .filter(Boolean)
    .filter((area, index, list) =>
      list.findIndex((item) => item.id === area.id) === index
    );

  return {
    districtName: districtNames.join(", ") || "Not assigned",
    barangayName: barangayNames.join(", ") || "Not assigned",
    catchmentArea: areaNames.join(", ") || "Not assigned",
    householdCount,
    assignedAreas,
  };
}

/* =========================================================
   MAIN PDF GENERATOR
========================================================= */

export async function downloadBnsChildMonthlyReportPdf({
  user,
  reportData,
  displayData,
  monitoringData,
  reportMonth,
  reportYear,
  selectedBarangayId,
  status = "draft",
}) {
  if (!user?.id) {
    throw new Error("Unable to identify the logged-in BNS.");
  }

  if (
    selectedBarangayId === null ||
    selectedBarangayId === undefined ||
    String(selectedBarangayId).trim() === ""
  ) {
    throw new Error(
      "Barangay ID was not provided to the PDF generator."
    );
  }

  const month = Number(reportMonth);
  const year = Number(reportYear);

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Invalid reporting month.");
  }

  if (!Number.isInteger(year)) {
    throw new Error("Invalid reporting year.");
  }

  const location = await getBnsReportLocation({
    userId: user.id,
    barangayId: selectedBarangayId,
  });

  const population = displayData || reportData || {};

  const monitoring =
    monitoringData ||
    reportData?.child_monitoring ||
    {};

  /* =======================================================
     INITIALIZE PDF
  ======================================================= */

  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a3",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const marginLeft = 12;
  const marginRight = 12;
  const marginBottom = 17;

  const contentWidth = pageWidth - marginLeft - marginRight;

  let y = 12;

  /* =======================================================
     PDF HELPERS
========================================================= */

  function ensureSpace(requiredHeight = 12) {
    if (y + requiredHeight > pageHeight - marginBottom) {
      doc.addPage();
      y = 15;
    }
  }

  function drawSectionTitle(title) {
    ensureSpace(12);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);

    const lines = doc.splitTextToSize(title, contentWidth);

    doc.text(lines, marginLeft, y);

    y += lines.length * 4.5 + 3;
  }

  function drawTable(headers, rows, options = {}) {
    ensureSpace(16);

    autoTable(doc, {
      startY: y,
      head: [headers],
      body: rows.length
        ? rows
        : [headers.map(() => "")],
      theme: "grid",
      margin: {
        left: marginLeft,
        right: marginRight,
        top: 15,
        bottom: marginBottom,
      },
      styles: {
        font: "helvetica",
        fontSize: options.fontSize || 6.7,
        textColor: [0, 0, 0],
        cellPadding: 1.7,
        lineColor: [65, 65, 65],
        lineWidth: 0.12,
        valign: "middle",
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: [243, 243, 243],
        textColor: [0, 0, 0],
        fontStyle: "bold",
        halign: "center",
      },
      alternateRowStyles: {
        fillColor: [255, 255, 255],
      },
      rowPageBreak: "avoid",
      ...options,
    });

    y = (doc.lastAutoTable?.finalY || y) + 7;
  }

  function drawHeaderField(label, value, x, maxWidth) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);

    const lines = doc.splitTextToSize(
      `${label}: ${formatValue(value)}`,
      maxWidth
    );

    doc.text(lines, x, y);

    return lines.length * 4.2;
  }

  /* =======================================================
     OFFICIAL HEADER
========================================================= */

  doc.setFont("times", "normal");
  doc.setFontSize(10);

  doc.text(
    "Republic of the Philippines",
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += 5;

  doc.setFont("times", "bold");

  doc.text(
    "CITY HEALTH DEPARTMENT",
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += 5;

  doc.setFont("times", "normal");

  doc.text(
    "Ormoc City",
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += 8;

  doc.setFont("times", "bold");
  doc.setFontSize(9);

  const districtLines = doc.splitTextToSize(
    location.districtName,
    contentWidth
  );

  doc.text(
    districtLines,
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += districtLines.length * 4 + 2;

  doc.setFont("times", "bold");
  doc.setFontSize(10);

  doc.text(
    "BNS CHILD MONTHLY MONITORING REPORT",
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += 6;

  doc.setFont("times", "normal");
  doc.setFontSize(8);

  const catchmentLines = doc.splitTextToSize(
    `Catchment Area: ${location.catchmentArea}`,
    contentWidth
  );

  doc.text(
    catchmentLines,
    pageWidth / 2,
    y,
    { align: "center" }
  );

  y += catchmentLines.length * 4 + 6;

  /* =======================================================
     BNS INFORMATION
========================================================= */

  const leftColumnWidth = 95;
  const rightColumnX = 114;
  const rightColumnWidth = pageWidth - marginRight - rightColumnX;

  let leftHeight = drawHeaderField(
    "Name",
    getFullName(user),
    marginLeft,
    leftColumnWidth
  );

  let rightHeight = drawHeaderField(
    "Month",
    `${MONTHS[month - 1]} ${year}`,
    rightColumnX,
    rightColumnWidth
  );

  y += Math.max(leftHeight, rightHeight) + 2;

  leftHeight = drawHeaderField(
    "Barangay",
    location.barangayName,
    marginLeft,
    leftColumnWidth
  );

  rightHeight = drawHeaderField(
    "Number of Households",
    location.householdCount,
    rightColumnX,
    rightColumnWidth
  );

  y += Math.max(leftHeight, rightHeight) + 3;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);

  doc.text(
    `Report Status: ${String(status).toUpperCase()}`,
    marginLeft,
    y
  );

  y += 5;

  doc.setDrawColor(90, 90, 90);
  doc.setLineWidth(0.25);

  doc.line(
    marginLeft,
    y,
    pageWidth - marginRight,
    y
  );

  y += 8;

  /* =======================================================
     SECTION I - ACTUAL CHILD POPULATION
========================================================= */

  drawSectionTitle("ACTUAL POPULATION " + year);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);

  doc.text(
    `Month: ${MONTHS[month - 1]} ${year}`,
    marginLeft,
    y
  );

  doc.text(
    `Barangay: ${location.barangayName}`,
    marginLeft + 65,
    y
  );

  y += 5;

  const populationGroups = [
    ["0-11 mos old", "age_0_11"],
    ["0-12 mos old", "age_0_12"],
    ["13-23 mos old", "age_13_23"],
    ["24-59 mos old", "age_24_59"],
  ];

  const populationHead1 = [
    {
      content: "MONTH",
      rowSpan: 2,
      styles: { valign: "middle", halign: "center" },
    },
    {
      content: "BARANGAY",
      rowSpan: 2,
      styles: { valign: "middle", halign: "center" },
    },
  ];

  const populationHead2 = [];

  const populationBody = [[
    MONTHS[month - 1],
    location.barangayName,
  ]];

  populationGroups.forEach(([label, category]) => {
    populationHead1.push({
      content: label,
      colSpan: 6,
      styles: { halign: "center", valign: "middle" },
    });

    populationHead2.push(
      "Male",
      "Female",
      "Trans-out M",
      "Trans-out F",
      "Deceased M",
      "Deceased F"
    );

    populationBody[0].push(
      getCategoryValue(population, category, "male"),
      getCategoryValue(population, category, "female"),
      getCategoryValue(population, category, "trans_out_male"),
      getCategoryValue(population, category, "trans_out_female"),
      getCategoryValue(population, category, "deceased_male"),
      getCategoryValue(population, category, "deceased_female")
    );
  });

  autoTable(doc, {
    startY: y,
    head: [populationHead1, populationHead2],
    body: populationBody,
    theme: "grid",
    margin: {
      left: marginLeft,
      right: marginRight,
      top: 12,
      bottom: marginBottom,
    },
    styles: {
      font: "helvetica",
      fontSize: 6.2,
      cellPadding: 1.8,
      lineColor: [55, 55, 55],
      lineWidth: 0.15,
      textColor: [0, 0, 0],
      halign: "center",
      valign: "middle",
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [238, 238, 238],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 32 },
    },
    rowPageBreak: "avoid",
  });

  y = (doc.lastAutoTable?.finalY || y) + 7;

  doc.setFont("helvetica", "italic");
  doc.setFontSize(7);

  doc.text(
    "Note: The 0-11 and 0-12 month age groups overlap and should not be added together.",
    marginLeft,
    y
  );

  y += 9;

  /* =======================================================
     BNS MONTHLY CHILD TRACKING & IMMUNIZATION SUMMARY
     Layout follows the user-provided BNS register.
     Only counts supported by the report's actual records
     are populated; unavailable historical values remain blank.
  ========================================================= */

  doc.addPage();
  y = 12;

  drawSectionTitle("BNS MONTHLY CHILD TRACKING AND IMMUNIZATION REPORT");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(`Month: ${MONTHS[month - 1]} ${year}`, marginLeft, y);
  doc.text(`Barangay: ${location.barangayName}`, marginLeft + 55, y);
  y += 7;

  // Resolve every child in the BNS's assigned areas. This supplies both
  // the 12-month-old cohort and the complete immunization history, not only
  // children who happened to have a monitoring entry this month.
  const assignedAreas = asArray(location.assignedAreas);
  const assignedAreaIds = assignedAreas.map((area) => String(area.id));
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEndDate = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;

  // Column definitions are shared by the per-area vaccine counters,
  // row construction, and the two-level PDF table header. Keep this
  // declaration before areaStats so vaccineCounts can be initialized.
  const vaccineColumns = [
    ["bcg", "BCG"],
    ["hepb", "Hep B"],
    ["pentavalent_1", "Penta 1"],
    ["pentavalent_2", "Penta 2"],
    ["pentavalent_3", "Penta 3"],
    ["opv_1", "OPV 1"],
    ["opv_2", "OPV 2"],
    ["opv_3", "OPV 3"],
    ["ipv_1", "IPV 1"],
    ["ipv_2", "IPV 2"],
    ["pcv_1", "PCV 1"],
    ["pcv_2", "PCV 2"],
    ["mcv_1", "MCV1\n(9 mos)"],
    ["mcv_2", "MCV2\n(12 mos)"],
  ];

  const previousDate = new Date(year, month - 2, 1);
  const previousMonth = previousDate.getMonth() + 1;
  const previousYear = previousDate.getFullYear();

  function completedAgeMonths(birthDate, asOfYear, asOfMonth) {
    if (!birthDate) return null;
    const [by, bm, bd] = String(birthDate).slice(0, 10).split("-").map(Number);
    if (!by || !bm || !bd) return null;
    const lastDay = new Date(asOfYear, asOfMonth, 0).getDate();
    let age = (asOfYear - by) * 12 + (asOfMonth - bm);
    if (lastDay < bd) age -= 1;
    return age < 0 ? null : age;
  }

  function isPresentAtReportEnd(row, endDate) {
    if (row?.is_archived === false || row?.is_archived == null) return true;
    if (row?.is_archived !== true || !row?.archived_at) return false;
    const archived = new Date(row.archived_at);
    if (Number.isNaN(archived.getTime())) return false;
    const archivedLocal = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(archived);
    return archivedLocal > endDate;
  }

  const areaStats = new Map(assignedAreas.map((area) => [String(area.id), {
    trackedIds: new Set(),
    vaccineCounts: Object.fromEntries(vaccineColumns.map(([key]) => [key, 0])),
    twelveMonthIds: new Set(),
    twelveMonthVaccines: { bcg: new Set(), hepb: new Set(), opv: new Set() },
  }]));

  // First gather the current month's unique tracked children from the
  // submitted/current report data.
  const allMonthlyRecords = [
    ...asArray(monitoring?.newborn),
    ...asArray(monitoring?.growth),
    ...asArray(monitoring?.immunization),
    ...asArray(monitoring?.feeding),
    ...asArray(monitoring?.micronutrients),
    ...asArray(monitoring?.deworming),
    ...asArray(monitoring?.sick),
    ...asArray(monitoring?.followups),
  ];
  const currentTrackedIds = [...new Set(allMonthlyRecords
    .map((record) => record?.child_health_record_id)
    .filter((id) => id !== null && id !== undefined && String(id).trim() !== "")
    .map(String))];

  // Get all households and residents for the assigned areas so 12-month
  // cohort counts include children even when they had no monthly visit.
  let householdRows = [];
  if (assignedAreaIds.length) {
    const { data, error } = await supabase
      .from("households")
      .select("id, local_area_id, is_archived, archived_at")
      .in("local_area_id", assignedAreaIds);
    if (error) throw new Error(`Unable to retrieve assigned-area households: ${error.message}`);
    householdRows = asArray(data);
  }
  const householdById = new Map(householdRows.map((row) => [String(row.id), row]));
  const householdIds = householdRows.map((row) => row.id).filter(Boolean);
  let residentRows = [];
  if (householdIds.length) {
    const { data, error } = await supabase
      .from("residents")
      .select("id, household_id, birth_date, is_archived, archived_at")
      .in("household_id", householdIds);
    if (error) throw new Error(`Unable to retrieve assigned-area residents: ${error.message}`);
    residentRows = asArray(data);
  }
  const residentById = new Map(residentRows.map((row) => [String(row.id), row]));
  const residentIds = residentRows.map((row) => row.id).filter(Boolean);
  let childLinks = [];
  if (residentIds.length) {
    const { data, error } = await supabase
      .from("child_health_records")
      .select("id, resident_id")
      .in("resident_id", residentIds);
    if (error) throw new Error(`Unable to retrieve child health records: ${error.message}`);
    childLinks = asArray(data);
  }

  const areaByHealthRecordId = new Map();
  const birthDateByHealthRecordId = new Map();
  childLinks.forEach((link) => {
    const resident = residentById.get(String(link.resident_id));
    const household = householdById.get(String(resident?.household_id));
    if (!link?.id || !resident || !household) return;
    areaByHealthRecordId.set(String(link.id), String(household.local_area_id));
    birthDateByHealthRecordId.set(String(link.id), resident.birth_date || null);
  });

  // Count children who are exactly 12 completed months old at the end of
  // the reporting month, grouped by their assigned local area.
  for (const [healthRecordId, birthDate] of birthDateByHealthRecordId.entries()) {
    const residentId = childLinks.find((row) => String(row.id) === healthRecordId)?.resident_id;
    const resident = residentById.get(String(residentId));
    const household = householdById.get(String(resident?.household_id));
    const areaId = areaByHealthRecordId.get(healthRecordId);
    const stats = areaStats.get(String(areaId));
    if (!stats || !resident || !household) continue;
    if (!isPresentAtReportEnd(resident, monthEndDate) || !isPresentAtReportEnd(household, monthEndDate)) continue;
    if (completedAgeMonths(birthDate, year, month) === 12) stats.twelveMonthIds.add(healthRecordId);
  }

  // Resolve prior month's report snapshot for Last Month / New / Total.
  const { data: previousReport, error: previousReportError } = await supabase
    .from("bns_child_monthly_reports")
    .select("id, status, report_data")
    .eq("bns_id", user.id)
    .eq("barangay_id", selectedBarangayId)
    .eq("report_month", previousMonth)
    .eq("report_year", previousYear)
    .maybeSingle();
  if (previousReportError) throw new Error(`Unable to retrieve previous month's BNS report: ${previousReportError.message}`);

  const previousMonitoring = previousReport?.report_data?.child_monitoring || {};
  const previousMonthlyRecords = [
    ...asArray(previousMonitoring.newborn),
    ...asArray(previousMonitoring.growth),
    ...asArray(previousMonitoring.immunization),
    ...asArray(previousMonitoring.feeding),
    ...asArray(previousMonitoring.micronutrients),
    ...asArray(previousMonitoring.deworming),
    ...asArray(previousMonitoring.sick),
    ...asArray(previousMonitoring.followups),
  ];
  const previousTrackedIdsByArea = new Map(assignedAreas.map((area) => [String(area.id), new Set()]));
  previousMonthlyRecords.forEach((record) => {
    const childId = String(record?.child_health_record_id || "");
    const areaId = areaByHealthRecordId.get(childId);
    const areaSet = previousTrackedIdsByArea.get(String(areaId || ""));
    if (childId && areaSet) areaSet.add(childId);
  });

  const currentTrackedIdsByArea = new Map(assignedAreas.map((area) => [String(area.id), new Set()]));
  currentTrackedIds.forEach((childId) => {
    const areaId = areaByHealthRecordId.get(childId);
    const areaSet = currentTrackedIdsByArea.get(String(areaId || ""));
    if (areaSet) areaSet.add(childId);
  });

  // Fetch all recorded immunizations for children in these areas. The
  // selected-month columns count doses administered in the report month;
  // the 12-month-old BCG/Hep B/OPV columns indicate whether a dose is on file
  // up to the report end date for children in that age cohort.
  const allHealthRecordIds = childLinks.map((row) => row.id).filter(Boolean);
  let immunizationRecords = [];
  if (allHealthRecordIds.length) {
    const { data, error } = await supabase
      .from("child_immunization")
      .select("id, child_health_record_id, vaccination_date, vaccine_name, dose")
      .in("child_health_record_id", allHealthRecordIds)
      .not("vaccination_date", "is", null)
      .lte("vaccination_date", monthEndDate)
      .order("vaccination_date", { ascending: true });
    if (error) throw new Error(`Unable to retrieve immunization history: ${error.message}`);
    immunizationRecords = asArray(data);
  }

  function getVaccineKey(record) {
    const name = String(record?.vaccine_name || "").toLowerCase()
      .replace(/[_./()-]+/g, " ").replace(/\s+/g, " ").trim();
    const doseText = String(record?.dose || "").toLowerCase()
      .replace(/[_./()-]+/g, " ").replace(/\s+/g, " ").trim();
    const combined = `${name} ${doseText}`;
    if (/\bbcg\b|bacillus calmette/.test(name)) return "bcg";
    if (/hepatitis\s*b|\bhep\s*b\b|\bhepb\b/.test(name)) return "hepb";
    const doseMatch = combined.match(/\b(1st|first|dose\s*1|1|2nd|second|dose\s*2|2|3rd|third|dose\s*3|3)\b/);
    let dose = null;
    if (doseMatch) {
      const token = doseMatch[1];
      if (/^(1st|first|dose\s*1|1)$/.test(token)) dose = 1;
      else if (/^(2nd|second|dose\s*2|2)$/.test(token)) dose = 2;
      else if (/^(3rd|third|dose\s*3|3)$/.test(token)) dose = 3;
    }
    if (/pentavalent|\bpenta\b|dpt.*(?:hib|hepb)/.test(name)) return dose ? `pentavalent_${dose}` : null;
    if (/\bopv\b|oral polio/.test(name)) return dose ? `opv_${dose}` : "opv_1";
    if (/\bipv\b|inactivated polio/.test(name)) return dose ? `ipv_${dose}` : null;
    if (/\bpcv\b|pneumococcal/.test(name)) return dose ? `pcv_${dose}` : null;
    if (/\bmcv\b|measles|mmr/.test(name)) return dose ? `mcv_${dose}` : "mcv_1";
    return null;
  }

  const currentMonthImmunizations = immunizationRecords.filter((record) => {
    const date = String(record?.vaccination_date || "").slice(0, 10);
    return date >= monthStart && date <= monthEndDate;
  });
  currentMonthImmunizations.forEach((record) => {
    const childId = String(record?.child_health_record_id || "");
    const areaId = areaByHealthRecordId.get(childId);
    const stats = areaStats.get(String(areaId || ""));
    const key = getVaccineKey(record);
    if (stats && key && Object.prototype.hasOwnProperty.call(stats.vaccineCounts, key)) {
      stats.vaccineCounts[key] += 1;
    }
  });

  immunizationRecords.forEach((record) => {
    const childId = String(record?.child_health_record_id || "");
    const areaId = areaByHealthRecordId.get(childId);
    const stats = areaStats.get(String(areaId || ""));
    if (!stats || !stats.twelveMonthIds.has(childId)) return;
    const key = getVaccineKey(record);
    if (key === "bcg") stats.twelveMonthVaccines.bcg.add(childId);
    if (key === "hepb") stats.twelveMonthVaccines.hepb.add(childId);
    if (key?.startsWith("opv_")) stats.twelveMonthVaccines.opv.add(childId);
  });

  const assignmentRows = assignedAreas.map((area) => {
    const areaId = String(area.id);
    const stats = areaStats.get(areaId);
    const currentSet = currentTrackedIdsByArea.get(areaId) || new Set();
    const previousSet = previousTrackedIdsByArea.get(areaId) || new Set();
    const newCount = [...currentSet].filter((id) => !previousSet.has(id)).length;
    const lastMonthCount = previousReport ? previousSet.size : "";
    const totalTracked = previousReport ? previousSet.size + newCount : currentSet.size;
    return [
      area.name || "Assigned area",
      lastMonthCount,
      previousReport ? newCount : "",
      totalTracked,
      ...vaccineColumns.map(([key]) => stats?.vaccineCounts[key] || 0),
      stats?.twelveMonthIds.size || 0,
      stats?.twelveMonthVaccines.bcg.size || 0,
      stats?.twelveMonthVaccines.hepb.size || 0,
      stats?.twelveMonthVaccines.opv.size || 0,
      "", // Next-month follow-up requires a scheduled tracking list / next-visit source.
      "", // Remarks are for BNS-entered notes; no remarks source exists in this summary.
    ];
  });

  const summaryHeadTop = [
    { content: "Name of Assignment", rowSpan: 2, styles: { valign: "middle" } },
    { content: "No. of Children Tracked", colSpan: 3, styles: { halign: "center" } },
    { content: "Immunization Given", colSpan: vaccineColumns.length, styles: { halign: "center" } },
    { content: "No. of 12-Month-Old Children", colSpan: 4, styles: { halign: "center" } },
    { content: "No. of Children to be Tracked Next Month", rowSpan: 2, styles: { valign: "middle" } },
    { content: "Remarks", rowSpan: 2, styles: { valign: "middle" } },
  ];

  const summaryHeadBottom = [
    "Last Month", "New", "Total",
    ...vaccineColumns.map(([, label]) => label),
    "This Month", "BCG", "Hep B", "OPV",
  ];

  // Spread all columns across the printable page width. The previous fixed
  // widths totaled far less than the available A3 landscape width.
  const totalColumns = 1 + 3 + vaccineColumns.length + 4 + 2;
  const firstColumnWidth = contentWidth * 0.15;
  const remainingWidth = contentWidth - firstColumnWidth;
  const equalColumnWidth = remainingWidth / (totalColumns - 1);

  const summaryColumnStyles = {
    0: { cellWidth: firstColumnWidth, halign: "left" },
  };
  for (let columnIndex = 1; columnIndex < totalColumns; columnIndex += 1) {
    summaryColumnStyles[columnIndex] = { cellWidth: equalColumnWidth };
  }

  autoTable(doc, {
    startY: y,
    head: [summaryHeadTop, summaryHeadBottom],
    body: assignmentRows.length
      ? assignmentRows
      : [["No assigned areas", ...Array(totalColumns - 1).fill("")]],
    theme: "grid",
    tableWidth: contentWidth,
    margin: {
      left: marginLeft,
      right: marginRight,
      top: 12,
      bottom: marginBottom,
    },
    styles: {
      font: "helvetica",
      fontSize: 7,
      cellPadding: 2.2,
      lineColor: [55, 55, 55],
      lineWidth: 0.15,
      textColor: [0, 0, 0],
      halign: "center",
      valign: "middle",
      overflow: "linebreak",
      minCellHeight: 9,
    },
    headStyles: {
      fillColor: [238, 238, 238],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
      valign: "middle",
    },
    columnStyles: summaryColumnStyles,
    rowPageBreak: "avoid",
    showHead: "everyPage",
  });

  y = (doc.lastAutoTable?.finalY || y) + 5;

  doc.setFont("helvetica", "italic");
  doc.setFontSize(6.5);
  doc.text(
    "Note: Immunization Given counts doses recorded during this month. The 12-month-old cohort is children aged exactly 12 completed months at month-end; BCG, Hep B, and OPV show children in that cohort with a recorded dose on or before month-end. Last Month/New are based on the previous BNS report snapshot; if no previous report exists, those historical fields are left blank.",
    marginLeft,
    y,
    { maxWidth: contentWidth }
  );

  y += 8;

  /* =======================================================
     SECTION II - CHILD MONITORING ACTIVITIES

     Start on a fresh page so the monitoring tables
     are not crowded beneath the newborn form.
  ======================================================= */

  doc.addPage();
  y = 15;

  drawSectionTitle("II. CHILD MONITORING ACTIVITIES");

  MONITORING_SECTIONS.forEach((section, index) => {
    const records = asArray(monitoring?.[section.key]);

    drawSectionTitle(
      `${index + 1}. ${section.title} (${records.length} ${
        records.length === 1 ? "record" : "records"
      })`
    );

    if (records.length === 0) {
      ensureSpace(9);

      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);

      doc.text(
        "No records for the selected reporting month.",
        marginLeft + 2,
        y
      );

      y += 9;
      return;
    }

    const headers = section.columns.map(([, label]) => label);

    const rows = records.map((record) =>
      section.columns.map(([field]) => {
        const value = record?.[field];

        return field.endsWith("_date")
          ? formatDate(value)
          : formatValue(value);
      })
    );

    drawTable(headers, rows, {
      fontSize:
        section.columns.length >= 8
          ? 5.3
          : section.columns.length >= 6
            ? 5.8
            : 6.5,
    });
  });

  /* =======================================================
     PREPARED BY
  ======================================================= */

  ensureSpace(28);

  y += 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);

  doc.text(
    "Prepared by:",
    marginLeft,
    y
  );

  y += 11;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);

  doc.text(
    getFullName(user),
    marginLeft,
    y
  );

  y += 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);

  doc.text(
    "Barangay Nutrition Scholar (BNS)",
    marginLeft,
    y
  );

  /* =======================================================
     PAGE NUMBERS
  ======================================================= */

  const totalPages = doc.internal.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 100, 100);

    doc.text(
      `Page ${page} of ${totalPages}`,
      pageWidth - marginRight,
      pageHeight - 8,
      { align: "right" }
    );
  }

  /* =======================================================
     DOWNLOAD PDF
  ======================================================= */

  const filename = [
    "BNS_Child_Monthly_Report",
    safeFilename(location.barangayName),
    MONTHS[month - 1],
    year,
  ].join("_") + ".pdf";

  doc.save(filename);
}
