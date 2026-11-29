import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const text = value => value == null || value === "" ? "-" : String(value);
const name = person => [person?.first_name, person?.middle_name, person?.last_name].filter(Boolean).join(" ");
function age(dob, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || "") || dob > today) return "-";
  const years = Number(today.slice(0,4)) - Number(dob.slice(0,4)) - (today.slice(5) < dob.slice(5) ? 1 : 0);
  return String(years);
}
export async function downloadBhwHouseholdPdf({ user, households, residents, areas }) {
  const pdf = new jsPDF({orientation: "landscape", unit: "mm", format: "a4"});
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const part = type => parts.find(p => p.type === type)?.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const stamp = now.toLocaleString("en-PH", {timeZone:"Asia/Manila"});
  const opts = {margin:{top:25,left:12,right:12,bottom:16}, styles:{fontSize:9,cellPadding:2.5,overflow:"linebreak"},headStyles:{fillColor:[15,118,110]},theme:"grid"};
  let y = 25;
  autoTable(pdf,{...opts,startY:y,head:[["Report summary","Details"]],body:[
    ["Prepared by",text(name(user)||user.username)+" (BHW)"], ["Generated (PH time)",stamp] ]});
  y=pdf.lastAutoTable.finalY+7;
  for (const h of households) {
    const members = residents[String(h.id)] || [];
    const area = h.local_areas || areas.find(a=>String(a.id)===String(h.local_area_id));
    if(y>140){pdf.addPage();y=25;}
    autoTable(pdf,{...opts,startY:y,head:[["Household information",text(h.household_code)]],body:[ ["Household head",text(h.household_head)], ["Purok / Sitio",text(area?.name)], ["Barangay",text(area?.barangays?.name)], ["Address",text(h.address)], ["Contact number",text(h.contact_number)], ["Registered residents",String(members.length)] ]});
    y=pdf.lastAutoTable.finalY+4;
    if (y > 165) { pdf.addPage(); y = 25; }
    autoTable(pdf,{...opts,startY:y,head:[[{content:`Household Members - ${text(h.household_code)}`,colSpan:9}], ["#","Full name","Sex","Birth date","Age (years)","Civil status","Relationship to head","Contact","Head?"]],body:members.length ? members.map((r,i)=>[String(i+1),text(name(r)),text(r.sex),text(r.birth_date),age(r.birth_date,today),text(r.civil_status),text(r.relationship_to_head),text(r.contact_number),r.is_household_head===true?"Yes":r.is_household_head===false?"No":"-"]) : [[{content:"No registered residents.",colSpan:9}]],rowPageBreak:"avoid",showHead:"everyPage"});
    y=pdf.lastAutoTable.finalY+8;
  }
  const pages=pdf.getNumberOfPages();
  for(let i=1;i<=pages;i++){
    pdf.setPage(i);pdf.setFont("helvetica","bold");pdf.setFontSize(12);pdf.setTextColor(15,118,110);pdf.text("MCHMS | Household and Resident Report",148.5,11,{align:"center"});
    pdf.setFont("helvetica","normal");pdf.setFontSize(9);pdf.setTextColor(70);pdf.text("Ormoc City | Confidential - authorized health office use only",148.5,17,{align:"center"});
    pdf.text(`Page ${i} of ${pages}`,285,202,{align:"right"});
  }
  const suffix=households.length===1?String(households[0].household_code||"household").replace(/[^a-zA-Z0-9_-]/g,"_"):"all-households";
  pdf.save(`MCHMS-${suffix}-${today}.pdf`);
}
