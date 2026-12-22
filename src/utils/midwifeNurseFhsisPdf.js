import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

/* =========================================================
   CONSTANTS
========================================================= */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const HEAD_FILL = [229, 234, 232];
const SUB_FILL = [214, 221, 218];

const TITLE_STYLE = {
  halign: "center",
  fontSize: 9,
  fillColor: [255, 255, 255],
  textColor: 0,
};

const SUB_STYLE = {
  halign: "left",
  fontStyle: "bold",
  fillColor: SUB_FILL,
};

/* =========================================================
   FORM ROW DEFINITIONS (transcribed from the official A1 form)

   R(label, indentLevel, sourcePath)
     sourcePath = path into bhwTotals (e.g. ["deliveries","total"]).
     null  -> the system does not capture this indicator, so the
              cell is left blank exactly like an unfilled form.
   S(text)  -> sub-section row (B1., C1., E2., ...)

   To fill more rows later, only change the sourcePath here.
   Rows marked VERIFY had text cut off in the scanned copy.
========================================================= */

const R = (l, i = 0, src = null) => ({ l, i, src });
const S = (sub) => ({ sub });

/* ---------- Section A ---------- */

const A1_ROWS = [
  "1. Proportion of WRA with unmet need for modern FP",
  "1.1 Number of WRA with unmet need for MFP - Total",
  "1.2 Total No. of Estimated WRA (Total Population x 25.65%)",
];

// [label, indent, contraceptive method keys summed, or null, or "ALL"]
const FP_ROWS = [
  ["a. BTL - Total", 0, ["btl"]],
  ["b. NSV - Total", 0, ["nsv"]],
  ["c. Condom - Total", 0, ["condom"]],
  ["d. Pills - Total", 0, ["pop", "coc"]],
  ["d.1 Pills-POP - Total", 1, ["pop"]],
  ["d.2 Pills-COC - Total", 1, ["coc"]],
  ["e. Injectables (DMPA/POD) - Total", 0, ["dmpa"]],
  ["f. Implant - Total", 0, ["implant"]],
  ["g. IUD (IUD-I and IUD-PP) - Total", 0, ["iud_i", "iud_pp", "iud"]],
  ["g.1 IUD-I - Total", 1, ["iud_i"]],
  ["g.2 IUD-PP - Total", 1, ["iud_pp"]],
  ["h. NFP-LAM - Total", 0, ["lam"]],
  ["i. NFP-BBT - Total", 0, ["bbt"]],
  ["j. NFP-CMM - Total", 0, ["cmm"]],
  ["k. NFP-STM - Total", 0, ["stm"]],
  ["l. NFP-SDM - Total", 0, ["sdm"]],
  ["m. Total Current Users", 0, "ALL"],
];

const ALL_FP_METHODS = [
  "btl",
  "nsv",
  "condom",
  "pop",
  "coc",
  "dmpa",
  "implant",
  "iud",
  "iud_i",
  "iud_pp",
  "lam",
  "bbt",
  "cmm",
  "stm",
  "sdm",
];

// Column group index inside the A2 table -> BHW family_planning group
const FP_GROUP_COLUMN = {
  dropouts: 3, // Drop-outs (Present Quarter)
  current_users: 4, // Current Users (End of Quarter)
  new_acceptors: 5, // New Acceptors (Last Month of Present Qtr)
};

/* ---------- Section B ---------- */

const B1_ROWS = [
  S("B1. Prenatal Care"),
  R(
    "1. No. of pregnant women w/ at least 4 prenatal check-ups - Total",
    0,
    ["maternal", "women_with_4_anc_visits"],
  ),
  R(
    "2. No. of pregnant women assessed of their nutritional status during the 1st trimester - Total",
    0,
    ["maternal", "first_trimester_assessed"],
  ),
  R(
    "a. Number of pregnant women seen in the first trimester",
    1,
    ["maternal", "first_trimester_seen"],
  ),
  R(
    "b. No. of pregnant women seen in the first trimester who have normal BMI - Total",
    1,
    ["maternal", "first_trimester_normal_bmi"],
  ),
  R(
    "c. No. of pregnant women seen in the first trimester who have low BMI - Total",
    1,
    ["maternal", "first_trimester_low_bmi"],
  ),
  R(
    "d. No. of pregnant women seen in the first trimester who have high BMI - Total",
    1,
    ["maternal", "first_trimester_high_bmi"],
  ),
  R(
    "3. No. of pregnant women for the first time given at least 2 doses of Td - Total",
    0,
    ["maternal", "first_pregnancy_td2"],
  ),
  R(
    "4. No. of pregnant women for the 2nd or more times given at least 3 doses of Td - Total",
    0,
    ["maternal", "subsequent_pregnancy_td3"],
  ),
  // Completion indicators intentionally remain blank: the source schema stores
  // whether supplementation was given and tablet quantities, but no approved
  // completion threshold/dose schedule is defined in this application.
  R(
    "5. No. of pregnant women who completed the dose of iron with folic acid supplementation - Total",
  ),
  R("6. No. of pregnant women who completed doses of calcium carbonate"),
  R("7. No. of pregnant women given iodine capsules - Total", 0, ["maternal", "iodine_given"]),
  R(
    "8. No. of pregnant women given one dose of deworming tablet - Total",
    0,
    ["maternal", "deworming_given"],
  ),
  R("9. No. of pregnant women screened for syphilis - Total", 0, ["maternal", "syphilis_screened"]),
  R("10. No. of pregnant women tested positive for syphilis - Total", 0, ["maternal", "syphilis_positive"]),
  R("11. No. of pregnant women screened for Hepatitis B - Total", 0, ["maternal", "hepatitis_b_screened"]),
  R("12. No. of pregnant women tested positive for Hepatitis B - Total", 0, ["maternal", "hepatitis_b_positive"]),
  R("13. No. of pregnant women screened for HIV - Total", 0, ["maternal", "hiv_screened"]),
  R("14. No. of pregnant women tested for CBC or Hgb&Hct count - Total", 0, ["maternal", "cbc_done"]),
  R(
    "15. No. of pregnant women tested for CBC or Hgb&Hct count diagnosed with anemia - Total",
    0,
    ["maternal", "anemia_diagnosed"],
  ),
  R("16. No. of pregnant women screened for gestational diabetes - Total", 0, ["maternal", "gestational_diabetes_screened"]),
  R(
    "17. No. of pregnant women tested positive for gestational diabetes - Total",
    0,
    ["maternal", "gestational_diabetes_positive"],
  ),
];

// split = true -> row has separate M / F cells (sex of baby)
const B2_ROWS = [
  S("B2. Intrapartum Care and Delivery Outcome"),
  { ...R("18. No. of deliveries - Total", 0, ["maternalDelivery", "deliveries", "total"]), ageKey: "deliveries" },
  { ...R("19. No. of live births - Total", 0, ["maternalDelivery", "births", "live"]), split: true, ageKey: "live_births" },
  { ...R("a. No. of live births with normal birth weight - Total", 1, ["maternalDelivery", "births", "normal_weight"]), split: true, ageKey: "normal_weight" },
  { ...R("b. No. of live births with low birth weight - Total", 1, ["maternalDelivery", "births", "low_weight"]), split: true, ageKey: "low_weight" },
  { ...R("c. No. of live births with unknown birth weight - Total", 1, ["maternalDelivery", "births", "unknown_weight"]), split: true, ageKey: "unknown_weight" },
  { ...R("20. No. of deliveries attended by skilled health professionals - Total", 0, ["maternalDelivery", "deliveries", "skilled"]), ageKey: "skilled" },
  { ...R("a. No. of deliveries attended by a doctor - Total", 1, ["maternalDelivery", "deliveries", "doctor"]), ageKey: "doctor" },
  { ...R("b. No. of deliveries attended by a nurse - Total", 1, ["maternalDelivery", "deliveries", "nurse"]), ageKey: "nurse" },
  { ...R("c. No. of deliveries attended by midwives - Total", 1, ["maternalDelivery", "deliveries", "midwife"]), ageKey: "midwife" },
  { ...R("21. No. of health facility-based deliveries - Total", 0, ["maternalDelivery", "deliveries", "facility"]), ageKey: "facility" },
  { ...R("a. No. of deliveries in public health facility - Total", 1, ["maternalDelivery", "deliveries", "public_facility"]), ageKey: "public_facility" },
  { ...R("b. No. of deliveries in private health facility - Total", 1, ["maternalDelivery", "deliveries", "private_facility"]), ageKey: "private_facility" },
  { ...R("22. No. of non-facility-based deliveries - Total", 0, ["maternalDelivery", "deliveries", "non_facility"]), ageKey: "non_facility" },
  { ...R("23a. No. of vaginal deliveries - Total", 0, ["maternalDelivery", "deliveries", "vaginal"]), ageKey: "vaginal" },
  { ...R("23b. No. of deliveries by cesarean section - Total", 0, ["maternalDelivery", "deliveries", "cesarean"]), ageKey: "cesarean" },
  { ...R("24a. No. of full-term births - Total", 0, ["maternalDelivery", "births", "full_term"]), ageKey: "full_term" },
  { ...R("24b. No. of pre-term births - Total", 0, ["maternalDelivery", "births", "preterm"]), ageKey: "preterm" },
  { ...R("24c. No. of fetal deaths - Total", 0, ["maternalDelivery", "births", "fetal_death"]), ageKey: "fetal_death" },
  { ...R("24d. No. of abortion/miscarriage - Total", 0, ["maternalDelivery", "deliveries", "miscarriage_abortion"]), ageKey: "miscarriage_abortion" },
  S("B3. Postpartum and Newborn Care"),
  { ...R("25. No. of postpartum women together with their newborn who completed at least 2 postpartum check-ups - Total", 0, ["maternalDelivery", "postpartum", "women_with_2_checkups"]), ageKey: "postpartum_2_checkups" },
  // Postpartum IFA completion also remains blank until an official completion
  // threshold is configured; a single recorded administration is not completion.
  R("26. No. of postpartum women who completed iron with folic acid supplementation - Total"),
  { ...R("27. No. of postpartum women with Vitamin A supplementation - Total", 0, ["maternalDelivery", "postpartum", "vitamin_a_given"]), ageKey: "postpartum_vitamin_a" },
];

/* ---------- Section C ---------- */

const C_ROWS = [
  S("C1. Immunization Services for Newborns, Infants and School-Aged Children/Adolescents"),
  R("1. CPAB - Total"),
  R("2. BCG - Total", 0, ["childCare", "immunization", "bcg", "total"]),
  R("3. HepB, within 24 hours - Total", 0, ["childCare", "immunization", "hepb_24h", "total"]),
  R("4. DPT-HiB-HepB 1 - Total", 0, ["childCare", "immunization", "pentavalent_1", "total"]),
  R("5. DPT-HiB-HepB 2 - Total", 0, ["childCare", "immunization", "pentavalent_2", "total"]),
  R("6. DPT-HiB-HepB 3 - Total", 0, ["childCare", "immunization", "pentavalent_3", "total"]),
  R("7. OPV 1 - Total", 0, ["childCare", "immunization", "opv_1", "total"]),
  R("8. OPV 2 - Total", 0, ["childCare", "immunization", "opv_2", "total"]),
  R("9. OPV 3 - Total", 0, ["childCare", "immunization", "opv_3", "total"]),
  R("10. IPV - Total", 0, ["childCare", "immunization", "ipv_1", "total"]), // labels and numbering as printed on the form
  R("10. IPV 2 - Total", 0, ["childCare", "immunization", "ipv_2", "total"]),
  R("11. PCV 1 - Total", 0, ["childCare", "immunization", "pcv_1", "total"]),
  R("12. PCV 2 - Total", 0, ["childCare", "immunization", "pcv_2", "total"]),
  R("13. PCV 3 - Total", 0, ["childCare", "immunization", "pcv_3", "total"]),
  R("14. MCV 1 - Total", 0, ["childCare", "immunization", "mcv_1", "total"]),
  R("15. MCV 2 - Total", 0, ["childCare", "immunization", "mcv_2", "total"]),
  R("16. FIC - Total", 0, ["bns", "immunization", "fic"]),
  R("17. CIC - Total", 0, ["bns", "immunization", "cic"]),
  // School-aged immunization totals are supplied by the report component.
  // Each indicator object must contain { male, female, total }.
  R(
    "18. Td, Grade 1 ({REPORTING_MONTH}) - Total",
    0,
    ["childCare", "school_immunization", "td_grade_1", "total"],
  ),
  R(
    "19. MR, Grade 1 ({REPORTING_MONTH}) - Total",
    0,
    ["childCare", "school_immunization", "mr_grade_1", "total"],
  ),
  R(
    "20. Td, Grade 7 ({REPORTING_MONTH}) - Total",
    0,
    ["childCare", "school_immunization", "td_grade_7", "total"],
  ),
  R(
    "21. MR, Grade 7 ({REPORTING_MONTH}) - Total",
    0,
    ["childCare", "school_immunization", "mr_grade_7", "total"],
  ),
  S("C2. Nutrition Services for Infants and Children"),
  // Blank: the current source tables do not store breastfeeding initiation time.
  R("22. Newborns initiated on breastfeeding immediately after birth lasting to 90 minutes - Total", 0, ["childCare", "nutrition", "breastfeeding_within_90_minutes"]),
  R("23. Preterm/LBW infants given iron supplementation - Total", 0, ["childCare", "nutrition", "preterm_lbw_iron"]),
  // Blank: a single breastfeeding status does not verify exclusive breastfeeding
  // continuously through the sixth month.
  R("24. Infants exclusively breastfed until 6th month - Total", 0, ["childCare", "nutrition", "exclusive_breastfeeding_6_months"]),
  R("25. Infants 6 mos. old initiated to comp. feeding w/ continued breastfeeding - Total", 0, ["childCare", "nutrition", "complementary_with_breastfeeding"]),
  R("26. Infants 6 mos. old initiated to complementary feeding but no longer or never been breastfed - Total", 0, ["childCare", "nutrition", "complementary_without_breastfeeding"]),
  R("27. Infants 6-11 mos. given 1 dose of Vit. A 100,000 I.U. - Total", 0, ["childCare", "nutrition", "vitamin_a_6_11"]),
  R("28. Children 12-59 mos. old given 2 doses of Vit. A 200,000 I.U. - Total", 0, ["childCare", "nutrition", "vitamin_a_12_59_two_doses"]),
  R("29. Infant 6-11 months old who completed MNP supplementation - Total", 0, ["childCare", "nutrition", "mnp_6_11_completed"]),
  R("30. Children 12-23 mos. who completed MNP supplementation - Total", 0, ["childCare", "nutrition", "mnp_12_23_completed"]),
  S("C3. Deworming Services for Infants, Children and Adolescents"),
  R("31. 1-19 y/o given 2 doses of deworming drug - Total", 0, ["childCare", "deworming", "total", "total"]),
  R("a. PSAC, 1-4 y.o. dewormed (2 doses) - Total", 1, ["childCare", "deworming", "psac", "total"]),
  R("b. SAC, 5-9 y.o. dewormed (2 doses) - Total", 1, ["childCare", "deworming", "sac", "total"]),
  R("c. Adolescents, 10-19 y.o. dewormed (2 doses) - Total", 1, ["childCare", "deworming", "adolescents", "total"]),
  S("C4. Management of Sick Infants and Children"),
  R("32. Sick Infants 6-11 mos. old seen - Total", 0, ["childCare", "sick_child", "sick_infants_6_11_seen", "total"]),
  R("33. Sick Infants 6-11 mos. old received Vitamin A - Total", 0, ["childCare", "sick_child", "sick_infants_6_11_vitamin_a", "total"]),
  R("34. Sick Children 12-59 mos. old seen - Total", 0, ["childCare", "sick_child", "sick_children_12_59_seen", "total"]),
  R("35. Sick Children 12-59 mos. old received Vitamin A - Total", 0, ["childCare", "sick_child", "sick_children_12_59_vitamin_a", "total"]),
  R("36. Diarrhea cases 0-59 months old seen - Total", 0, ["childCare", "sick_child", "diarrhea_0_59_seen", "total"]),
  R("37. Diarrhea cases 0-59 months old received ORS - Total", 0, ["childCare", "sick_child", "diarrhea_0_59_ors", "total"]),
  R("38. Diarrhea cases 0-59 months old received ORS w/ zinc - Total", 0, ["childCare", "sick_child", "diarrhea_0_59_ors_zinc", "total"]),
  R("39. Pneumonia cases 0-59 mos. seen - Total", 0, ["childCare", "sick_child", "pneumonia_0_59_seen", "total"]),
  R("40. Pneumonia cases 0-59 mos. old completed treatment - Total", 0, ["childCare", "sick_child", "pneumonia_0_59_completed_treatment", "total"]),
];

/* ---------- Section D ---------- */

const D_ROWS = [
  // VERIFY: start of item 1 was cut off in the scan
  R(
    "1. Clients 5 years old and above with oral examination plus orally fit after rehabilitation - Total",
    0,
    ["oralHealth", "exam_fit"],
  ),
  R("2. Clients 5 years old and above and with cases of DMFT - Total", 0, ["oralHealth", "dmft"]),
  R("3. Infants 0-11 months old who received BOHC - Total", 0, ["oralHealth", "bohc_infants"]),
  R("4. Children 1-4 years old (12-59 mos.) who received BOHC - Total", 0, ["oralHealth", "bohc_children_1_4"]),
  R("5. Children 5-9 years old who received BOHC - Total", 0, ["oralHealth", "bohc_children_5_9"]),
  R("6. Adolescents who received BOHC - Total", 0, ["oralHealth", "bohc_adolescents"]),
  R("a. Adolescents 10-14 years old who received BOHC - Total", 1, ["oralHealth", "bohc_adolescents_10_14"]),
  R("b. Adolescents 15-19 years old who received BOHC - Total", 1, ["oralHealth", "bohc_adolescents_15_19"]),
  R("7. Adults 20-59 years old who received BOHC - Total", 0, ["oralHealth", "bohc_adults_20_59"]),
  R("8. Senior citizens 60 years old and above who received BOHC - Total", 0, ["oralHealth", "bohc_seniors_60_plus"]),
];

const D9_ROWS = [
  { ...R("9. Pregnant women who received BOHC - Total", 0, ["oralHealth", "pregnant_bohc"]), oralAge: true },
];

/* ---------- Section E ---------- */

const E_ROWS = [
  S("E3. Soil Transmitted Helminthiasis Prevention and Control (other age groups reflected under Child Care and Maternal Care)"),
  // Blank until the source captures completion of two distinct doses for WRA.
  R("1. No. of WRA, 20-49 years old, who completed 2 doses of deworming tablet - Total"),
  S("E4. HIV-AIDS/STI Prevention and Control (reflected under Maternal Care)"),
  S("Maternal HIV, syphilis, and Hepatitis B screening results are reported in Section B1; they are not counted again here."),
  S("E1-E2 and E5-E8 are outside the scope of this maternal and child monitoring system and are not generated here."),
];

/* ---------- Section F ---------- */

const F_ROWS = [
  R("1. No. of adults risk-assessed using PhilPEN - Total"),
  R("2. Current smokers - Total"),
  R("3. Alcohol binge drinkers - Total"),
  R("4. Overweight/Obese - Total"),
  R("5. No. of adult women screened for Cervical Cancer using VIA/Pap Smear - Total"),
  R(
    "6. No. of adult women found positive/suspect for Cervical Cancer using VIA/Pap Smear - Total",
  ),
  R("7. No. of adult women screened for breast mass - Total"),
  R("8. No. of adult women with suspicious breast mass - Total"),
  R("9. No. of newly-identified hypertensive adults - Total"),
  R("10. No. of newly-identified adults with Type 2 DM - Total"),
  R("11. No. of senior citizens screened for visual acuity - Total"),
  R("12. No. of senior citizens diagnosed with eye disease - Total"),
  R(
    "13. No. of senior citizens who received one (1) dose of pneumococcal vaccine - Total",
  ),
  R("14. No. of senior citizens who received one (1) dose of influenza vaccine - Total"),
];

/* ---------- Section G ---------- */

const G_ROWS = [
  R("1. No. of HHs with access to basic safe water supply - Total"),
  R("a. No. of HHs with Level I - Total", 1),
  R("b. No. of HHs with Level II - Total", 1),
  R("c. No. of HHs with Level III - Total", 1),
  R("2. No. of HHs using safely managed drinking-water services - Total"),
  R("3. No. of HHs with basic sanitation facility - Total"),
  R("a. No. of HHs with pour/flush toilet connected to septic tank", 1),
  R("b. No. of HHs with pour/flush toilet connected to community sewer/sewerage", 1),
  R("c. No. of HHs with ventilated improved pit latrine (VIP) - Total", 1),
  R("4. No. of HHs using safely managed sanitation services - Total"),
  R("5. No. of industrial establishments issued with sanitary permit"),
  R("6. No. of barangays declared ZOD - Total"),
];

/* ---------- Section H and I ---------- */

const H_ROWS = [
  R("1. Total Deaths", 0, ["mortality", "total", "total"]),
  R("2. Maternal Deaths - Total", 0, ["mortality", "maternal", "total"]),
  R("3. Under-five Deaths - Total", 0, ["mortality", "under_five", "total"]),
  R("4. Infant Deaths - Total", 0, ["mortality", "infant", "total"]),
  R("5. Neonatal Deaths - Total", 0, ["mortality", "neonatal", "total"]),
  R("6. Fetal Deaths - Total", 0, ["maternalDelivery", "births", "fetal_death"]),
  R("7. Early Neonatal Deaths - Total", 0, ["mortality", "early_neonatal", "total"]),
  R("8. Perinatal Deaths - Total", 0, ["mortality", "perinatal", "total"]),
];

const I_ROWS = [
  R("1. Livebirths - Total", 0, ["maternalDelivery", "births", "live"]),
  R("a. Livebirths among 15-19 y/o women - Total", 1, ["maternalDelivery", "age_sex", "live_births", "age_15_19", "female"]),
];

/* =========================================================
   HELPERS
========================================================= */

const count = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

const fmt = (value) =>
  Number(value).toLocaleString("en-PH", { maximumFractionDigits: 2 });

const safe = (value) =>
  String(value || "District").replace(/[^a-z0-9_-]+/gi, "_");

const widths = (list) =>
  Object.fromEntries(list.map((w, i) => [i, { cellWidth: w }]));

const lbl = (text, indent = 0) => ({
  content: text,
  styles: {
    halign: "left",
    cellPadding: { top: 1.3, bottom: 1.3, right: 1.3, left: 1.3 + indent * 4 },
  },
});

const subRow = (text, cols) => [
  { content: text, colSpan: cols, styles: SUB_STYLE },
];

/* =========================================================
   LOAD HEADER ICON

   Place header_icon.png in:
   public/header_icon.png
========================================================= */

async function getHeaderImage() {
  const url = `${import.meta.env?.BASE_URL || "/"}header_icon.png`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Cannot load ${url}. Put header_icon.png in public/header_icon.png.`,
    );
  }

  const blob = await response.blob();

  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read header_icon.png"));
    reader.readAsDataURL(blob);
  });
}

/* =========================================================
   MAIN PDF GENERATOR
========================================================= */

export async function downloadMidwifeNurseFhsisPdf({
  month,
  year,
  districtName,
  midwifeName,
  nurseName,
  bnsTotals,
  bhwTotals,
  maternalTotals = {},
  maternalDeliveryTotals = {},
  childCareTotals = {},
  mortalityTotals = {},
  oralHealthTotals = {},
  bnsCount = 0,
  bhwCount = 0,
  reportLabel = "Consolidation",
  retiredBnsCount = null,
  retiredBhwCount = null,
  coverageWarningCount = 0,
  // Printed on the official form header. Pass your own values if needed.
  provinceName = "Leyte",
  cityName = "Ormoc City",
  barangayName = "",
  projectedPopulation = null,
  familyPlanningTotals = null,
}) {
  const iconData = await getHeaderImage();

  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();

  const left = 12;
  const right = 12;
  const contentW = W - left - right;
  const TOP = 45;

  const monthName = MONTHS[Number(month) - 1] || String(month);

  const tableMargin = { left, right, top: TOP, bottom: 15 };

  let y = TOP;

  /* -------------------------------------------------------
     DATA ACCESS
  ------------------------------------------------------- */

  const fromPath = (path) => {
    if (!path) return undefined;
    if (path[0] === "bns") {
      return path.slice(1).reduce((o, k) => o?.[k], bnsTotals);
    }
    if (path[0] === "maternal") {
      return path.slice(1).reduce((o, k) => o?.[k], maternalTotals);
    }
    if (path[0] === "maternalDelivery") {
      return path.slice(1).reduce((o, k) => o?.[k], maternalDeliveryTotals);
    }
    if (path[0] === "childCare") {
      return path.slice(1).reduce((o, k) => o?.[k], childCareTotals);
    }
    if (path[0] === "oralHealth") {
      return path.slice(1).reduce((o, k) => o?.[k], oralHealthTotals);
    }
    if (path[0] === "mortality") {
      return path.slice(1).reduce((o, k) => o?.[k], mortalityTotals);
    }
    return path.reduce((o, k) => o?.[k], bhwTotals);
  };

  // Mapped indicator -> number text. Unmapped -> blank cell.
  const cellVal = (path) => {
    if (!path) return "";
    const value = fromPath(path);
    // Missing/null source data means "not available", not a measured zero.
    // Preserve an actual numeric 0 as "0".
    if (value === null || value === undefined || value === "") return "";
    return fmt(count(value));
  };

  /* -------------------------------------------------------
     PAGE HEADERS
  ------------------------------------------------------- */

  const headerField = (label, value, yy, underline) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(0);
    pdf.text(label, 42, yy);

    const x0 = 42 + pdf.getTextWidth(label) + 2;
    const valueX = x0 + 1;
    // Leave room for the right-side reporting-period/A1 block. Multiple
    // assigned barangay names are kept on one line with a fitted font so
    // they do not overlap the city/province fields below.
    const maxValueWidth = Math.max(24, W - 48 - valueX);
    const displayValue = value == null ? "" : String(value);
    if (displayValue) {
      let valueFontSize = 8.5;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(valueFontSize);
      while (pdf.getTextWidth(displayValue) > maxValueWidth && valueFontSize > 5) {
        valueFontSize -= 0.25;
        pdf.setFontSize(valueFontSize);
      }
      pdf.text(displayValue, valueX, yy - 0.3, { maxWidth: maxValueWidth });
    }

    if (underline) {
      pdf.setLineWidth(0.2);
      pdf.line(x0, yy + 0.9, Math.min(x0 + 75, W - 45), yy + 0.9);
    }
  };

  const drawFormHeader = () => {
    pdf.setDrawColor(40);
    pdf.setLineWidth(0.3);
    pdf.rect(10, 8, W - 20, 29);
    pdf.line(W - 40, 8, W - 40, 37);

    pdf.addImage(iconData, "PNG", 13, 10.5, 24, 24);

    headerField("FHSIS REPORT for the YEAR:", year, 15, false);
    headerField("Name of Barangay:", barangayName || districtName, 20, true);
    headerField("Name of City/Municipality:", cityName || "Ormoc City", 25, true);
    headerField("Name of Province:", provinceName, 30, true);
    headerField("Projected Population of the Year:", projectedPopulation == null ? "PENDING OFFICIAL FIGURE" : fmt(projectedPopulation), 35, true);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    const qStartMonth = Math.floor((Number(month) - 1) / 3) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    const qStart = `${year}-${String(qStartMonth).padStart(2, "0")}-01`;
    const qEnd = `${year}-${String(qEndMonth).padStart(2, "0")}-${String(new Date(Number(year), qEndMonth, 0).getDate()).padStart(2, "0")}`;
    pdf.text(`Reporting period: ${monthName} ${year} | FP quarter: ${qStart} to ${qEnd}`, W - 42, 15, {
      align: "right",
    });

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(34);
    pdf.text("A1", W - 25, 29, { align: "center" });

    pdf.setFont("helvetica", "bolditalic");
    pdf.setFontSize(9);
    pdf.text("For submission to PHO/CHO", W / 2, 41.5, { align: "center" });
  };

  /* -------------------------------------------------------
     TABLE DRAWER
  ------------------------------------------------------- */

  const drawTable = ({
    head,
    body,
    colWidths,
    fontSize = 6.5,
    headFontSize = 6.3,
    minRow = 6.5,
  }) => {
    if (y > H - 40) {
      pdf.addPage();
      y = TOP;
    }

    autoTable(pdf, {
      startY: y,
      head,
      body,
      theme: "grid",
      margin: tableMargin,
      tableWidth: contentW,
      styles: {
        font: "helvetica",
        fontSize,
        cellPadding: 1.3,
        textColor: 20,
        lineColor: 70,
        lineWidth: 0.15,
        overflow: "linebreak",
        valign: "middle",
      },
      headStyles: {
        fillColor: HEAD_FILL,
        textColor: 15,
        fontStyle: "bold",
        halign: "center",
        valign: "middle",
        fontSize: headFontSize,
      },
      bodyStyles: { minCellHeight: minRow },
      columnStyles: colWidths ? widths(colWidths) : {},
      rowPageBreak: "avoid",
      showHead: "everyPage",
      didParseCell: (d) => {
        if (d.section !== "body" || d.column.index === 0) return;
        const raw = d.cell.raw;
        if (raw && typeof raw === "object" && raw.styles?.halign) return;
        d.cell.styles.halign = "center";
      },
    });

    y = (pdf.lastAutoTable?.finalY || y) + 4;
  };

  /* -------------------------------------------------------
     SECTION A. FAMILY PLANNING
  ------------------------------------------------------- */

  drawTable({
    head: [
      [
        {
          content:
            "Section A. Family Planning Services and Deworming for Women of Reproductive Age",
          colSpan: 7,
          styles: TITLE_STYLE,
        },
      ],
      [
        { content: "A1. Modern FP Unmet Need\n(Col. 1)", rowSpan: 2 },
        { content: "Age\n(Col. 2)", colSpan: 3 },
        { content: "Total for WRA 15-49 y/o\n(Col. 3)", rowSpan: 2 },
        { content: "Interpretation\n(Col. 4)", rowSpan: 2 },
        { content: "Recommendation / Action\n(Col. 5)", rowSpan: 2 },
      ],
      ["10-14 y/o", "15-19 y/o", "20-49 y/o"],
    ],
    body: A1_ROWS.map((text, index) => {
      const a1 = familyPlanningTotals?.a1 || {};
      const unmet = a1.unmet_need || {};
      const residents = a1.residents || {};
      const estimatedWra = Number.isFinite(Number(projectedPopulation)) && Number(projectedPopulation) > 0
        ? Math.round(Number(projectedPopulation) * 0.2565)
        : null;
      if (index === 0) {
        const rate = estimatedWra ? (Number(unmet.total_wra_15_49 || 0) / estimatedWra) * 100 : null;
        return [lbl(text), "", "", "", rate == null ? "" : `${rate.toFixed(2)}%`, "", ""];
      }
      if (index === 1) {
        return [lbl(text), fmt(count(unmet.age_10_14)), fmt(count(unmet.age_15_19)), fmt(count(unmet.age_20_49)), fmt(count(unmet.total_wra_15_49)), "", ""];
      }
      return [lbl(text), "", "", "", estimatedWra == null ? "" : fmt(estimatedWra), "", ""];
    }),
    colWidths: [100, 17, 17, 17, 25, 45, 52],
  });

  /* A2. Use of FP methods (24 numeric columns) */

  const AGE4 = ["10-14", "15-19", "20-49", "Total"].map((content) => ({
    content,
    styles: { cellPadding: 0.2, fontSize: 4.3 },
  }));

  const a2Head = [
    [
      { content: "A2. Use of FP methods\n(Col. 1)", rowSpan: 3 },
      {
        content: "Current Users\n(Beginning of Qtr)\n(Col. 2)",
        colSpan: 4,
        rowSpan: 2,
      },
      { content: "Acceptors", colSpan: 8 },
      {
        content: "Drop-outs\n(Present Quarter)\n(Col. 5)",
        colSpan: 4,
        rowSpan: 2,
      },
      {
        content: "Current Users\n(End of Quarter)\n(Col. 6)",
        colSpan: 4,
        rowSpan: 2,
      },
      {
        content: "New Acceptors\n(Last Month of Present Qtr)\n(Col. 7)",
        colSpan: 4,
        rowSpan: 2,
      },
      { content: "CPR\n(Col. 8)\nCol. 6/TP x 25.65%", rowSpan: 3 },
      { content: "Interpretation\n(Col. 9)", rowSpan: 3 },
      { content: "Recommendations / Actions to be Taken\n(Col. 10)", rowSpan: 3 },
    ],
    [
      { content: "New (end of Qtr)\n(Col. 3)", colSpan: 4 },
      { content: "Other (end of Qtr)\n(Col. 4)", colSpan: 4 },
    ],
    Array.from({ length: 6 }).flatMap(() => AGE4),
  ];

  const fpGroups = familyPlanningTotals || bhwTotals?.family_planning || {};
  const a2Groups = [
    "current_users_beginning", "new_acceptors", "other_acceptors",
    "dropouts", "current_users_end", "new_acceptors_last_month",
  ];
  const a2AgeKeys = ["age_10_14", "age_15_19", "age_20_49"];

  const a2Body = FP_ROWS.map(([label, indent, methods]) => {
    const cells = Array(28).fill("");
    cells[0] = lbl(label, indent);
    a2Groups.forEach((group, groupIndex) => {
      const data = fpGroups[group] || {};
      const base = 1 + groupIndex * 4;
      if (Array.isArray(methods)) {
        a2AgeKeys.forEach((ageKey, ageIndex) => {
          cells[base + ageIndex] = String(methods.reduce((sum, method) => sum + count(data[`${method}_${ageKey}`]), 0));
        });
        cells[base + 3] = String(methods.reduce((sum, method) => sum + count(data[method]), 0));
      } else if (methods === "ALL") {
        a2AgeKeys.forEach((ageKey, ageIndex) => {
          cells[base + ageIndex] = String(count(data[ageKey]));
        });
        cells[base + 3] = String(ALL_FP_METHODS.reduce((sum, method) => sum + count(data[method]), 0));
      }
      if (group === "current_users_end") {
        const population = Number(projectedPopulation);
        const estimatedWra = Number.isFinite(population) && population > 0 ? population * 0.2565 : 0;
        const currentUsers = Array.isArray(methods)
          ? methods.reduce((sum, method) => sum + count(data[method]), 0)
          : methods === "ALL" ? ALL_FP_METHODS.reduce((sum, method) => sum + count(data[method]), 0) : 0;
        cells[25] = estimatedWra > 0 ? `${((currentUsers / estimatedWra) * 100).toFixed(2)}%` : "";
      }
    });
    return cells;
  });

  drawTable({
    head: a2Head,
    body: a2Body,
    colWidths: [38, ...Array(24).fill(6.6), 10, 28, 37.6],
    fontSize: 5.6,
    headFontSize: 4.8,
    minRow: 6,
  });

  if (familyPlanningTotals?.quarter?.end) {
    const quarterEndDate = new Date(`${familyPlanningTotals.quarter.end}T00:00:00`);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    if (quarterEndDate > today) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(6);
      pdf.setTextColor(90);
      pdf.text(`Note: Family Planning quarterly figures are provisional as of ${familyPlanningTotals.quarter.as_of || "the current date"}; the selected quarter has not yet ended.`, left, y + 1);
      y += 4;
    }
  }


  /* -------------------------------------------------------
     SECTION B. MATERNAL CARE AND SERVICES
  ------------------------------------------------------- */

  const bHead = (title, sub) => {
    const rows = [];

    if (title) {
      rows.push([{ content: title, colSpan: 12, styles: TITLE_STYLE }]);
    }

    rows.push([
      { content: "Indicators\n(Col. 1)", rowSpan: 3 },
      { content: "Eligible Population\n(Col. 2)", rowSpan: 3 },
      {
        content: "Age of Pregnant/Postpartum Women\n(Col. 3)",
        colSpan: 8,
      },
      { content: "Interpretation\n(Col. 4)", rowSpan: 3 },
      { content: "Recommendations /\nActions to be Taken\n(Col. 5)", rowSpan: 3 },
    ]);

    rows.push([
      { content: "10-14", colSpan: 2 },
      { content: "15-19", colSpan: 2 },
      { content: "20-49", colSpan: 2 },
      { content: "Total", colSpan: 2 },
    ]);

    rows.push(Array.from({ length: 4 }).flatMap(() => sub));

    return rows;
  };

  const b1Body = B1_ROWS.map((r) => {
    if (r.sub) return subRow(r.sub, 12);
    const row = [lbl(r.l, r.i), "", "", "", "", "", "", "", cellVal(r.src), "", "", ""];
    if (r.src?.[0] === "maternal") {
      const breakdown = maternalTotals?.age_breakdown?.[r.src[1]] || {};
      row[2] = fmt(count(breakdown.age_10_14));
      row[4] = fmt(count(breakdown.age_15_19));
      row[6] = fmt(count(breakdown.age_20_49));
      // Percentage columns remain blank because the eligible-population denominators
      // are not available in the confirmed source tables.
    }
    return row;
  });

  drawTable({
    head: bHead("Section B. Maternal Care and Services", ["No.", "%"]),
    body: b1Body,
    colWidths: [85, 20, ...Array(8).fill(11), 35, 45],
  });

  const mergedPair = (content = "") => ({ content, colSpan: 2 });

  const b2Body = B2_ROWS.map((r) => {
    if (r.sub) return subRow(r.sub, 12);
    if (!maternalDeliveryTotals?.source_counts) {
      return [lbl(r.l, r.i), "", "", "", "", "", "", "", "", "", "", ""];
    }
    if (r.split) {
      const byAge = maternalDeliveryTotals?.age_sex?.[r.ageKey] || {};
      const cell = (group, sex) => fmt(count(byAge?.[group]?.[sex]));
      return [lbl(r.l, r.i), "", cell("age_10_14", "male"), cell("age_10_14", "female"), cell("age_15_19", "male"), cell("age_15_19", "female"), cell("age_20_49", "male"), cell("age_20_49", "female"), cell("total", "male"), cell("total", "female"), "", ""];
    }
    const indicatorKey = r.ageKey || r.src?.[2];
    const byAge = indicatorKey ? maternalDeliveryTotals?.age_sex?.[indicatorKey] : null;
    if (byAge) {
      const cell = (group) => ({ content: fmt(count(byAge?.[group]?.female)), colSpan: 2 });
      // Fetal-death total is sourced from the outcome records directly.
      // Keep the age/sex breakdown based only on classifiable records, but
      // show the verified overall count in the Total column even when the
      // mother's age or fetal sex is missing. This makes B2 item 24c
      // reconcile with Section H item 6 without inventing a sex/age category.
      const totalCell =
        r.ageKey === "fetal_death"
          ? { content: cellVal(r.src), colSpan: 2 }
          : cell("total");
      return [lbl(r.l, r.i), "", cell("age_10_14"), cell("age_15_19"), cell("age_20_49"), totalCell, "", ""];
    }
    return [lbl(r.l, r.i), "", mergedPair(), mergedPair(), mergedPair(), mergedPair(cellVal(r.src)), "", ""];
  });

  drawTable({
    head: bHead(null, ["M", "F"]),
    body: b2Body,
    colWidths: [85, 20, ...Array(8).fill(11), 35, 45],
  });

  // Explain the deliberately blank supplementation-completion cells.
  // Do not convert "given" or tablet quantity into "completed" without an
  // approved clinical/reporting threshold.
  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(6);
  pdf.setTextColor(75);
  const completionNote =
    "Note: B1 items 5-6 and B3 item 26 are left blank because the source records administrations/quantities but no approved completion threshold is configured.";
  const noteLines = pdf.splitTextToSize(completionNote, contentW);
  if (y + noteLines.length * 2.8 > H - 16) {
    pdf.addPage();
    y = TOP;
  }
  pdf.text(noteLines, left, y + 1);
  y += noteLines.length * 2.8 + 3;

  /* -------------------------------------------------------
     COUNT-STYLE SECTIONS (C, D, E, F, H, I)
  ------------------------------------------------------- */

  const COUNT_WIDTHS = [100, 22, 16, 16, 16, 20, 33, 50];

  const countHead = ({ title, denom, pct, rate = false }) => {
    const rows = [];

    if (title) {
      rows.push([{ content: title, colSpan: 8, styles: TITLE_STYLE }]);
    }

    rows.push([
      { content: "Indicators\n(Col. 1)", rowSpan: 2 },
      { content: `${denom}\n(Col. 2)`, rowSpan: 2 },
      { content: "Counts", colSpan: 3 },
      { content: `${pct}\n(Col. 6)`, rowSpan: 2 },
      { content: "Interpretation\n(Col. 7)", rowSpan: 2 },
      { content: "Recommendations /\nActions to be Taken\n(Col. 8)", rowSpan: 2 },
    ]);

    rows.push(["Male\n(Col. 3)", "Female\n(Col. 4)", "Total\n(Col. 5)"]);

    return rows;
  };

  const countBody = (rows) =>
    rows.map((r) => {
      if (r.sub) return subRow(r.sub, 8);
      if (r.src?.[0] === "childCare") {
        const base = r.src.slice(0, -1);
        const label = String(r.l || "").replaceAll("{REPORTING_MONTH}", monthName);
        return [
          lbl(label, r.i),
          "",
          cellVal([...base, "male"]),
          cellVal([...base, "female"]),
          cellVal(r.src),
          "",
          "",
          "",
        ];
      }
      if (r.src?.[0] === "oralHealth") {
        const base = r.src;
        return [
          lbl(r.l, r.i),
          "",
          cellVal([...base, "male"]),
          cellVal([...base, "female"]),
          cellVal([...base, "total"]),
          "",
          "",
          "",
        ];
      }
      return [lbl(String(r.l || "").replaceAll("{REPORTING_MONTH}", monthName), r.i), "", "", "", cellVal(r.src), "", "", ""];
    });

  const countSection = (rows, headOptions) =>
    drawTable({
      head: countHead(headOptions),
      body: countBody(rows),
      colWidths: COUNT_WIDTHS,
    });

  // Section C2 uses dated feeding and micronutrient records plus linked newborn outcomes.
  // Indicators without an explicit source value remain blank rather than being treated as zero.
  // Section C
  countSection(C_ROWS, {
    title: "Section C. Child Care and Services",
    denom: "Eligible Population",
    pct: "%\n(Col. 5/E. Pop x 100)",
  });

  // Section D
  countSection(D_ROWS, {
    title: "Section D. Oral Health Care and Services",
    denom: "Eligible Population",
    pct: "%\n(Col. 5/E. Pop x 100)",
  });

  // Section D, item 9 (age-based columns)
  drawTable({
    head: [
      [
        { content: "Indicators\n(Col. 1)", rowSpan: 2 },
        { content: "Eligible Population\n(Col. 2)", rowSpan: 2 },
        { content: "Counts", colSpan: 4 },
        { content: "%\n(Col. 6/E. Pop x 100)\n(Col. 7)", rowSpan: 2 },
        { content: "Interpretation\n(Col. 8)", rowSpan: 2 },
        { content: "Recommendations /\nActions to be Taken\n(Col. 9)", rowSpan: 2 },
      ],
      [
        "10-14 y/o\n(Col. 3)",
        "15-19 y/o\n(Col. 4)",
        "20-49 y/o\n(Col. 5)",
        "Total\n(Col. 6)",
      ],
    ],
    body: D9_ROWS.map((r) => r.oralAge
      ? [
          lbl(r.l, r.i),
          "",
          oralHealthTotals?.pregnant_bohc ? fmt(count(oralHealthTotals.pregnant_bohc.age_10_14)) : "",
          oralHealthTotals?.pregnant_bohc ? fmt(count(oralHealthTotals.pregnant_bohc.age_15_19)) : "",
          oralHealthTotals?.pregnant_bohc ? fmt(count(oralHealthTotals.pregnant_bohc.age_20_49)) : "",
          oralHealthTotals?.pregnant_bohc ? fmt(count(oralHealthTotals.pregnant_bohc.total)) : "",
          "",
          "",
          "",
        ]
      : [lbl(r.l, r.i), "", "", "", "", "", "", "", ""]),
    colWidths: [90, 22, 14, 14, 14, 16, 22, 35, 46],
  });

  // Section E
  countSection(E_ROWS, {
    title: "Section E. Infectious Disease Prevention and Control Services",
    denom: "Denominator",
    pct: "%\n(Col. 5/Denominator x 100)",
  });

  // Section F
  countSection(F_ROWS, {
    title: "Section F. Non-Communicable Disease Prevention and Control Services",
    denom: "Eligible Population/Denominator",
    pct: "%\n(Col. 5/Denominator x 100)",
  });

  // Section G
  drawTable({
    head: [
      [
        {
          content: "Section G. Environmental Health and Sanitation Services",
          colSpan: 6,
          styles: TITLE_STYLE,
        },
      ],
      [
        "Indicators\n(Col. 1)",
        "Target/Denominator\n(Col. 2)",
        "Total\n(Col. 3)",
        "%\n(Col. 3/Target x 100)\n(Col. 4)",
        "Interpretation\n(Col. 5)",
        "Recommendations /\nActions to be Taken\n(Col. 6)",
      ],
    ],
    body: G_ROWS.map((r) => [lbl(r.l, r.i), "", cellVal(r.src), "", "", ""]),
    colWidths: [110, 28, 22, 25, 38, 50],
  });

  // Section H
  countSection(H_ROWS, {
    title: "Section H. Mortality",
    denom: "Denominator",
    pct: "Ratio/Rate",
  });

  // Section I
  countSection(I_ROWS, {
    title: "Section I. Natality",
    denom: "Denominator",
    pct: "Ratio/Rate",
  });

  if (y > H - 20) {
    pdf.addPage();
    y = TOP;
  }

  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(7);
  pdf.setTextColor(60);
  pdf.text(
    "Blank cells indicate that the corresponding A1 indicator is not available in the submitted source data.",
    left,
    y + 2,
  );

  /* =======================================================
     REPEAT HEADER AND FOOTER ON EVERY PAGE
  ======================================================= */

  const pages = pdf.internal.getNumberOfPages();

  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);

    drawFormHeader();

    pdf.setDrawColor(130);
    pdf.setLineWidth(0.2);
    pdf.line(left, H - 11, W - right, H - 11);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(80);

    pdf.text(`MCHMS | ${monthName} ${year}`, left, H - 7);

    pdf.text(`Page ${i} of ${pages}`, W - right, H - 7, {
      align: "right",
    });
  }

  /* =======================================================
     DOWNLOAD PDF
  ======================================================= */

  const reportingBarangays = barangayName || districtName;
  pdf.save(
    `FHSIS_A1_${safe(reportingBarangays)}_${monthName}_${year}_${safe(reportLabel)}.pdf`,
  );
}
