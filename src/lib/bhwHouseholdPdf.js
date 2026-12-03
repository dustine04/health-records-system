import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

/* =========================================================
   PDF CONFIGURATION
========================================================= */

const PAGE = {
  width: 210,
  height: 297,
  margin: 12,
  top: 48,
  bottom: 18,
};

const COLORS = {
  black: [30, 30, 30],
  gray: [100, 100, 100],
  border: [150, 150, 150],
  light: [240, 240, 240],
  white: [255, 255, 255],
};

/* =========================================================
   GENERAL HELPERS
========================================================= */

function text(value, fallback = "-") {
  return value == null || String(value).trim() === ""
    ? fallback
    : String(value).trim();
}

function fullName(person) {
  return [
    person?.first_name,
    person?.middle_name,
    person?.last_name,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
}

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function getManilaDate() {
  const now = new Date();

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const part = (type) =>
    parts.find((item) => item.type === type)?.value;

  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatDate(value) {
  if (!value) return "-";

  const match = String(value).match(
    /^(\d{4})-(\d{2})-(\d{2})$/,
  );

  if (!match) return "-";

  const [, year, month, day] = match;

  return `${month}/${day}/${year}`;
}

function formatReportDate(value) {
  const date = new Date(`${value}T00:00:00+08:00`);

  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/* =========================================================
   AGE CALCULATION
========================================================= */

function calculateAge(dob, today) {
  if (!dob || !today) return null;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    return null;
  }

  if (dob > today) return null;

  const [birthYear, birthMonth, birthDay] = dob
    .split("-")
    .map(Number);

  const [currentYear, currentMonth, currentDay] = today
    .split("-")
    .map(Number);

  const birthDate = new Date(
    Date.UTC(birthYear, birthMonth - 1, birthDay),
  );

  if (
    birthDate.getUTCFullYear() !== birthYear ||
    birthDate.getUTCMonth() !== birthMonth - 1 ||
    birthDate.getUTCDate() !== birthDay
  ) {
    return null;
  }

  let years = currentYear - birthYear;

  if (
    currentMonth < birthMonth ||
    (currentMonth === birthMonth &&
      currentDay < birthDay)
  ) {
    years--;
  }

  return years >= 0 ? years : null;
}

function calculateAgeMonths(dob, today) {
  if (calculateAge(dob, today) === null) {
    return null;
  }

  const [birthYear, birthMonth, birthDay] = dob
    .split("-")
    .map(Number);

  const [currentYear, currentMonth, currentDay] = today
    .split("-")
    .map(Number);

  let months =
    (currentYear - birthYear) * 12 +
    (currentMonth - birthMonth);

  if (currentDay < birthDay) {
    months--;
  }

  return Math.max(0, months);
}

function displayAge(dob, today) {
  const years = calculateAge(dob, today);

  if (years === null) return "-";

  // Infants below one year are displayed in months.
  if (years === 0) {
    const months = calculateAgeMonths(dob, today);

    return `${months}m`;
  }

  return String(years);
}

/* =========================================================
   GENDER AND CIVIL STATUS
========================================================= */

function genderCode(value) {
  const gender = normalize(value);

  if (gender === "male" || gender === "m") {
    return "M";
  }

  if (gender === "female" || gender === "f") {
    return "F";
  }

  return text(value);
}

function civilStatusCode(value) {
  const status = normalize(value);

  const codes = {
    "common law": "CL",
    single: "S",
    s: "S",

    married: "M",
    m: "M",

    widowed: "W",
    widow: "W",
    widower: "W",
    w: "W",

    separated: "SEP",
    sep: "SEP",

    divorced: "D",
    d: "D",

    "solo parent": "SP",
    "single parent": "SP",
    sp: "SP",

    "live-in": "LI",
    "live in": "LI",
    "living together": "LI",
    cohabiting: "LI",
    li: "LI",
  };

  return codes[status] || text(value);
}

function getRemarks(resident) {
  // Use actual recorded remarks only.
  return text(resident?.remarks, "");
}

/* =========================================================
   AREA HELPERS
========================================================= */

function unwrapRelation(value) {
  return Array.isArray(value) ? value[0] : value;
}

function getArea(household, areas) {
  const assignedArea = areas.find(
    (area) =>
      String(area.id) ===
      String(household.local_area_id),
  );

  const relatedArea = unwrapRelation(
    household.local_areas,
  );

  return {
    ...(assignedArea || {}),
    ...(relatedArea || {}),
    barangays:
      relatedArea?.barangays ||
      assignedArea?.barangays,
  };
}

function getBarangayName(area, user) {
  const barangay = unwrapRelation(area?.barangays);

  return text(
    barangay?.name ||
      area?.barangay_name ||
      unwrapRelation(user?.barangays)?.name ||
      user?.barangay_name,
    "Not specified",
  );
}

function getPurokName(area) {
  return text(area?.name, "Not specified");
}

/* =========================================================
   GROUP HOUSEHOLDS BY PUROK / SITIO
========================================================= */

function groupHouseholds(households, areas, user) {
  const groups = new Map();

  for (const household of households) {
    const area = getArea(household, areas);

    const key = String(
      household.local_area_id ??
        area?.id ??
        "unknown-area",
    );

    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        purok: getPurokName(area),
        barangay: getBarangayName(area, user),
        households: [],
      });
    }

    groups.get(key).households.push(household);
  }

  return Array.from(groups.values()).sort((a, b) =>
    a.purok.localeCompare(b.purok, undefined, {
      numeric: true,
    }),
  );
}

/* =========================================================
   HOUSEHOLD MEMBERS
========================================================= */

function getMembers(household, residents) {
  const members = residents[String(household.id)];

  if (!Array.isArray(members)) {
    return [];
  }

  // Display the household head first.
  return members.filter(r => !r.is_archived).sort((a, b) => {
    const aHead = a.is_household_head === true ? 1 : 0;
    const bHead = b.is_household_head === true ? 1 : 0;

    return bHead - aHead;
  });
}

/* =========================================================
   POPULATION SUMMARY
========================================================= */

function calculatePopulationSummary(
  households,
  residents,
  today,
) {
  const summary = {
    population: 0,
    households: households.length,
    families: null,

    male: 0,
    female: 0,
    unspecifiedSex: 0,

    underFive: 0,
    seniorCitizens: 0,

    mwra: 0,
    wra: 0,

    unknownAge: 0,
  };

  let totalFamilies = 0;
  let completeFamilyData = true;

  for (const household of households) {
    const rawFamilyCount = household.family_count;

    const familyCount = Number(rawFamilyCount);

    if (
      rawFamilyCount != null &&
      String(rawFamilyCount).trim() !== "" &&
      Number.isInteger(familyCount) &&
      familyCount >= 1
    ) {
      totalFamilies += familyCount;
    } else {
      completeFamilyData = false;
    }

    const members = getMembers(household, residents);

    for (const resident of members) {
      summary.population++;

      const sex = genderCode(resident.sex);

      const age = calculateAge(
        resident.birth_date,
        today,
      );

      const status = civilStatusCode(
        resident.civil_status,
      );

      /* Gender totals */

      if (sex === "M") {
        summary.male++;
      } else if (sex === "F") {
        summary.female++;
      } else {
        summary.unspecifiedSex++;
      }

      /* Invalid or missing birth date */

      if (age === null) {
        summary.unknownAge++;
        continue;
      }

      /* Children below five years old */

      if (age < 5) {
        summary.underFive++;
      }

      /* Senior citizens */

      if (age >= 60) {
        summary.seniorCitizens++;
      }

      /* Women of reproductive age: 10–49 */

      if (
        sex === "F" &&
        age >= 10 &&
        age <= 49
      ) {
        summary.wra++;
      }

      /* Married women of reproductive age: 15–49 */

      if (
        sex === "F" &&
        status === "M" &&
        age >= 15 &&
        age <= 49
      ) {
        summary.mwra++;
      }
    }
  }

  summary.families = completeFamilyData
    ? totalFamilies
    : null;

  return summary;
}

/* =========================================================
   COMMON TABLE OPTIONS
========================================================= */

function tableOptions() {
  return {
    theme: "grid",

    margin: {
      top: PAGE.top,
      left: PAGE.margin,
      right: PAGE.margin,
      bottom: PAGE.bottom,
    },

    styles: {
      font: "helvetica",
      fontSize: 9,
      cellPadding: 2.5,
      overflow: "linebreak",
      valign: "middle",
      textColor: COLORS.black,
      lineColor: COLORS.border,
      lineWidth: 0.15,
    },

    headStyles: {
      fillColor: COLORS.light,
      textColor: COLORS.black,
      fontStyle: "bold",
      halign: "center",
      lineColor: COLORS.border,
      lineWidth: 0.2,
    },

    bodyStyles: {
      fillColor: COLORS.white,
    },

    alternateRowStyles: {
      fillColor: COLORS.white,
    },

    rowPageBreak: "avoid",
    showHead: "everyPage",
  };
}

/* =========================================================
   REPORT HEADER
========================================================= */

function drawHeader(pdf, group, user, today, pending) {
  const center = PAGE.width / 2;

  pdf.setTextColor(...COLORS.black);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);

  pdf.text(
    "REPUBLIC OF THE PHILIPPINES",
    center,
    9,
    { align: "center" },
  );

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);

  const barangayName = text(group.barangay, "Not specified");
  const barangayHeader = normalize(barangayName) === "not specified"
    ? "BARANGAY NOT SPECIFIED"
    : (/^barangay\s/i.test(barangayName)
        ? barangayName
        : `Barangay ${barangayName}`).toUpperCase();

  while (pdf.getTextWidth(barangayHeader) > PAGE.width - PAGE.margin * 2 && pdf.getFontSize() > 7) {
    pdf.setFontSize(pdf.getFontSize() - 0.5);
  }

  pdf.text(barangayHeader, center, 14, {
    align: "center",
  });

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);

  pdf.text("Ormoc City", center, 19, {
    align: "center",
  });

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);

  pdf.text("HOUSEHOLD MASTER LIST", center, 26, {
    align: "center",
  });

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);

  const bhwName = text(
    fullName(user) || user?.username,
  );

  pdf.text(
    `Barangay: ${group.barangay}`,
    PAGE.margin,
    33,
    { maxWidth: 105 },
  );

  pdf.text(
    `Purok/Sitio: ${group.purok}`,
    PAGE.width - PAGE.margin,
    33,
    {
      align: "right",
      maxWidth: 78,
    },
  );

  pdf.text(
    `Name of BHW: ${bhwName}`,
    PAGE.margin,
    39,
    { maxWidth: 105 },
  );

  pdf.text(
    `Date: ${formatReportDate(today)}`,
    PAGE.width - PAGE.margin,
    39,
    { align: "right" },
  );

  pdf.setFontSize(7);

  if (Number(pending) > 0) {
    pdf.setTextColor(160, 80, 0);

    pdf.text(
      "Local records may include unsynchronized changes.",
      PAGE.margin,
      44,
    );
  }

  pdf.setDrawColor(...COLORS.border);
  pdf.setLineWidth(0.3);

  pdf.line(
    PAGE.margin,
    46,
    PAGE.width - PAGE.margin,
    46,
  );

  pdf.setTextColor(...COLORS.black);
}

/* =========================================================
   REPORT FOOTER
========================================================= */

function drawFooter(pdf, pageNumber, totalPages) {
  const y = PAGE.height - 12;

  pdf.setDrawColor(...COLORS.border);
  pdf.setLineWidth(0.2);

  pdf.line(
    PAGE.margin,
    y - 4,
    PAGE.width - PAGE.margin,
    y - 4,
  );

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7);
  pdf.setTextColor(...COLORS.gray);

  pdf.text(
    "MCHMS | Confidential - Authorized health office use only",
    PAGE.margin,
    y,
  );

  pdf.text(
    `Page ${pageNumber} of ${totalPages}`,
    PAGE.width - PAGE.margin,
    y,
    { align: "right" },
  );
}

/* =========================================================
   HOUSEHOLD MASTER LIST ROWS
========================================================= */

function buildMasterListRows(
  households,
  residents,
  today,
) {
  const body = [];

  households.forEach((household, householdIndex) => {
    const members = getMembers(household, residents);

    const householdNumber = String(
      householdIndex + 1,
    );

    if (!members.length) {
      body.push([
        {
          content: householdNumber,
          styles: {
            fontStyle: "bold",
            halign: "center",
          },
        },
        {
          content: "No registered residents",
          colSpan: 6,
          styles: {
            fontStyle: "italic",
            textColor: COLORS.gray,
          },
        },
      ]);
    } else {
      members.forEach((resident, index) => {
        body.push([
          {
            content:
              index === 0 ? householdNumber : "",
            styles: {
              fontStyle: "bold",
              halign: "center",
            },
          },

          {
            content: text(fullName(resident)),
            styles: {
              fontStyle:
                resident.is_household_head === true
                  ? "bold"
                  : "normal",
            },
          },

          formatDate(resident.birth_date),

          displayAge(resident.birth_date, today),

          genderCode(resident.sex),

          civilStatusCode(resident.civil_status),

          getRemarks(resident),
        ]);
      });
    }

    // Blank separator between households,
    // similar to the handwritten master list.
    if (householdIndex < households.length - 1) {
      body.push([
        {
          content: "",
          colSpan: 7,
          styles: {
            minCellHeight: 3,
            cellPadding: 0,
            fillColor: COLORS.light,
          },
        },
      ]);
    }
  });

  return body;
}

/* =========================================================
   DRAW HOUSEHOLD MASTER LIST
========================================================= */

function drawMasterList(
  pdf,
  group,
  residents,
  today,
) {
  const body = buildMasterListRows(
    group.households,
    residents,
    today,
  );

  autoTable(pdf, {
    ...tableOptions(),

    startY: PAGE.top,

    head: [
      [
        "HH #",
        "NAME",
        "B-DAY",
        "AGE",
        "G",
        "STATUS",
        "REMARKS",
      ],
    ],

    body,

    columnStyles: {
      0: {
        cellWidth: 12,
        halign: "center",
      },

      1: {
        cellWidth: 63,
      },

      2: {
        cellWidth: 25,
        halign: "center",
      },

      3: {
        cellWidth: 13,
        halign: "center",
      },

      4: {
        cellWidth: 10,
        halign: "center",
      },

      5: {
        cellWidth: 18,
        halign: "center",
      },

      6: {
        cellWidth: 45,
      },
    },
  });

  return pdf.lastAutoTable.finalY;
}

/* =========================================================
   POPULATION SUMMARY TABLE
========================================================= */

function drawPopulationSummary(
  pdf,
  summary,
  startY,
  user,
) {
  let y = startY + 12;

  // Keep the summary and signature together
  // whenever possible.
  if (y + 110 > PAGE.height - PAGE.bottom) {
    pdf.addPage();
    y = PAGE.top + 4;
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(...COLORS.black);

  pdf.text(
    "POPULATION SUMMARY",
    PAGE.width / 2,
    y,
    { align: "center" },
  );

  y += 5;

  autoTable(pdf, {
    ...tableOptions(),

    startY: y,

    head: [
      [
        "POPULATION INDICATOR",
        "TOTAL",
        "POPULATION INDICATOR",
        "TOTAL",
      ],
    ],

    body: [
      [
        "Population",
        String(summary.population),
        "Male",
        String(summary.male),
      ],

      [
        "Households",
        String(summary.households),
        "Female",
        String(summary.female),
      ],

      [
        "Families",
        summary.families === null
          ? "Not recorded"
          : String(summary.families),
        "Under-five children",
        String(summary.underFive),
      ],

      [
        "MWRA (15-49 years)",
        String(summary.mwra),
        "Senior citizens",
        String(summary.seniorCitizens),
      ],

      [
        "WRA (10-49 years)",
        String(summary.wra),
        "Unspecified sex",
        String(summary.unspecifiedSex),
      ],
    ],

    styles: {
      ...tableOptions().styles,
      fontSize: 9,
      cellPadding: 3,
    },

    columnStyles: {
      0: {
        cellWidth: 61,
      },

      1: {
        cellWidth: 32,
        halign: "center",
        fontStyle: "bold",
      },

      2: {
        cellWidth: 61,
      },

      3: {
        cellWidth: 32,
        halign: "center",
        fontStyle: "bold",
      },
    },
  });

  y = pdf.lastAutoTable.finalY + 5;

  /* =====================================================
     SUMMARY NOTES
  ===================================================== */

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.gray);

  const notes = [
    "MWRA: Married Women of Reproductive Age (15-49 years).",
    "WRA: Women of Reproductive Age (10-49 years).",
    "Age is calculated as of the report date. Infants below one year are shown in months.",
  ];

  if (summary.families === null) {
    notes.push(
      "Family count is unavailable or incomplete in the household records.",
    );
  }

  if (summary.unknownAge > 0) {
    notes.push(
      `${summary.unknownAge} resident(s) have missing or invalid birth dates and are excluded from age-based indicators.`,
    );
  }

  for (const note of notes) {
    const lines = pdf.splitTextToSize(
      note,
      PAGE.width - PAGE.margin * 2,
    );

    pdf.text(lines, PAGE.margin, y);

    y += lines.length * 3.5;
  }

  /* =====================================================
     LEGEND
  ===================================================== */

  y += 3;

  const legend =
    "Legend: G = Gender; M = Male/Married; F = Female; " +
    "S = Single; W = Widowed; SEP = Separated; " +
    "D = Divorced; SP = Solo Parent; LI = Live-in.";

  const legendLines = pdf.splitTextToSize(
    legend,
    PAGE.width - PAGE.margin * 2,
  );

  pdf.text(legendLines, PAGE.margin, y);

  y += legendLines.length * 3.5;

  /* =====================================================
     PREPARED BY / SIGNATURE
  ===================================================== */

  y += 10;

  if (y + 22 > PAGE.height - PAGE.bottom) {
    pdf.addPage();
    y = PAGE.top + 8;
  }

  pdf.setTextColor(...COLORS.black);
  pdf.setFontSize(9);
  pdf.setFont("helvetica", "normal");

  pdf.text("Prepared by:", PAGE.margin, y);

  y += 12;

  const signatureX = PAGE.margin + 40;

  pdf.setDrawColor(...COLORS.black);

  pdf.line(
    PAGE.margin,
    y,
    PAGE.margin + 80,
    y,
  );

  pdf.setFont("helvetica", "bold");

  pdf.text(
    text(fullName(user) || user?.username)
      .toUpperCase(),
    signatureX,
    y + 4,
    {
      align: "center",
      maxWidth: 80,
    },
  );

  pdf.setFont("helvetica", "normal");

  pdf.text(
    "Barangay Health Worker (BHW)",
    signatureX,
    y + 9,
    { align: "center" },
  );
}

/* =========================================================
   MAIN PDF EXPORT FUNCTION
========================================================= */

export async function downloadBhwHouseholdPdf({
  user,
  households = [],
  residents = {},
  areas = [],
  pending = 0,
  cachedAt = null,
}) {
  /* =====================================================
     VALIDATION
  ===================================================== */

  if (!user || user.role !== "bhw") {
    throw new Error(
      "A valid BHW account is required.",
    );
  }

  households = Array.isArray(households) ? households.filter(h => !h.is_archived) : [];
  if (!Array.isArray(households) || !households.length) {
    throw new Error(
      "No households available for PDF export.",
    );
  }

  // Avoid generating an incomplete population summary
  // when resident records are missing from the cache.
  for (const household of households) {
    const members = residents[String(household.id)];

    const knownEmpty =
      household.resident_count != null &&
      String(household.resident_count).trim() !== "" &&
      Number(household.resident_count) === 0;

    if (!Array.isArray(members) && !knownEmpty) {
      throw new Error(
        "Resident data is unavailable. Refresh households before exporting.",
      );
    }
  }

  /* =====================================================
     CREATE PDF
  ===================================================== */

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const today = getManilaDate();

  pdf.setProperties({
    title: "Household Master List",
    subject: "Household and Population Profiling",
    author: fullName(user) || user.username || "BHW",
    creator: "MCHMS",
  });

  /* =====================================================
     GROUP HOUSEHOLDS
  ===================================================== */

  const groups = groupHouseholds(
    households,
    areas,
    user,
  );

  const pageGroups = new Map();

  /* =====================================================
     GENERATE REPORT FOR EACH PUROK
  ===================================================== */

  groups.forEach((group, index) => {
    if (index > 0) {
      pdf.addPage();
    }

    const firstPage = pdf.getNumberOfPages();

    // Household master list.
    const finalY = drawMasterList(
      pdf,
      group,
      residents,
      today,
    );

    // Calculate population totals.
    const summary = calculatePopulationSummary(
      group.households,
      residents,
      today,
    );

    // Display summary after the master list.
    drawPopulationSummary(
      pdf,
      summary,
      finalY,
      user,
    );

    const lastPage = pdf.getNumberOfPages();

    // Remember the purok associated with each page.
    for (
      let page = firstPage;
      page <= lastPage;
      page++
    ) {
      pageGroups.set(page, group);
    }
  });

  /* =====================================================
     ADD HEADER AND FOOTER TO EVERY PAGE
  ===================================================== */

  const totalPages = pdf.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    pdf.setPage(page);

    const group = pageGroups.get(page);

    if (group) {
      drawHeader(
        pdf,
        group,
        user,
        today,
        pending,
      );
    }

    drawFooter(pdf, page, totalPages);

    if (cachedAt) {
      const cacheDate = new Date(cachedAt);

      if (!Number.isNaN(cacheDate.getTime())) {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(6.5);
        pdf.setTextColor(...COLORS.gray);

        pdf.text(
          `Cache updated: ${cacheDate.toLocaleString(
            "en-PH",
            {
              timeZone: "Asia/Manila",
            },
          )}`,
          PAGE.margin,
          PAGE.height - 7,
        );
      }
    }
  }

  /* =====================================================
     FILE NAME
  ===================================================== */

  let suffix = "All-Assigned-Puroks";

  if (households.length === 1) {
    suffix =
      households[0].household_code ||
      "Household";
  } else if (groups.length === 1) {
    suffix = groups[0].purok;
  }

  suffix = String(suffix).replace(
    /[^a-zA-Z0-9_-]/g,
    "_",
  );

  pdf.save(
    `MCHMS-Household-Master-List-${suffix}-${today}.pdf`,
  );
}