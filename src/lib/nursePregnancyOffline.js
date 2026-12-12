import Dexie from "dexie";
import { supabase } from "./supabase";
const db = new Dexie("mchms-nurse-pregnancy-v1");
db.version(1).stores({ snapshots: "key", queue: "++id,owner,createdAt" });
const owner = u => { if (!u?.id || !u?.district_id || u.role !== "nurse") throw new Error("A Nurse with an assigned district is required."); return `${u.id}:${u.district_id}`; };
const key = (u,k,id="") => `${owner(u)}:${k}:${id}`;
export async function readPregnancyCache(u,k,id="") { return await db.snapshots.get(key(u,k,id)) || null; }
export async function writePregnancyCache(u,k,data,id="") { await db.snapshots.put({key:key(u,k,id),data,cachedAt:Date.now()}); }
export async function getPendingPregnancyActions(u) { return db.queue.where("owner").equals(owner(u)).sortBy("createdAt"); }
const allowed = {
 pregnant_women: "status pregnancy_outcome birth_status date_of_delivery place_of_delivery facility_name attended_by",
 pregnancy_referrals: "status midwife_notes reviewed_by reviewed_at",
 pregnant_woman_visits: "vaginal_bleeding severe_headache blurred_vision severe_abdominal_pain fetal_movement multiple_pregnancy presentation transverse_or_breech family_planning_counseled preeclampsia_check anemia_tiredness anemia_shortness_of_breath anemia_pallor no_fetal_movement ruptured_membranes fever_or_burning_urination vaginal_discharge coughing_or_breathing_difficulty taking_anti_tb_drugs smoking_alcohol_drug_use history_of_violence signs_of_sti_hiv hiv_counseling hiv_test_result infant_feeding_counseling tetanus_toxoid iron_folate_given oral_care_done overall_assessment next_visit_date assessed_by updated_at"
};
function validate(table,id,changes) { if (!Object.hasOwn(allowed,table) || !id || !changes || !Object.keys(changes).length || Object.keys(changes).some(k=>!allowed[table].split(" ").includes(k))) throw new Error("Unsupported offline update. Changes retained for review."); }
export async function queuePregnancyUpdate(u,table,recordId,changes) {
 validate(table,recordId,changes);
 await db.transaction("rw",db.queue,async()=>{ const pending=await getPendingPregnancyActions(u); if(pending.some(a=>a.table===table && String(a.recordId)===String(recordId))) throw new Error("This record already has an unsynchronized change."); await db.queue.add({owner:owner(u),table,recordId,changes,createdAt:Date.now()}); });
}
async function verifyAccess(u) {
 const {data:account,error:e}=await supabase.from("users").select("id").eq("id",u.id).eq("role","nurse").eq("district_id",u.district_id).eq("is_active",true).eq("is_retired",false).maybeSingle(); if(e) throw e; if(!account) throw new Error("Nurse account unavailable. Sync blocked.");
 const {data,error}=await supabase.from("pregnancy_monitoring_access").select("id").eq("nurse_id",u.id).eq("district_id",u.district_id).eq("is_active",true).limit(1); if(error) throw error; if(!data?.length) throw new Error("Midwife authorization is no longer active. Sync blocked.");
}
async function scope(u,a) {
 let id=a.recordId;
 if(a.table!=="pregnant_women") { const {data,error}=await supabase.from(a.table).select("pregnant_woman_id").eq("id",id).maybeSingle(); if(error) throw error; if(!data) return null; id=data.pregnant_woman_id; }
 const {data,error}=await supabase.from("pregnant_women").select("id,residents!inner(households!inner(local_areas!inner(barangays!inner(district_id))))").eq("id",id).eq("is_archived",false).eq("residents.households.local_areas.barangays.district_id",u.district_id).maybeSingle(); if(error) throw error; if(!data) throw new Error("Pregnancy archived, unavailable or outside authorized district. Sync blocked."); return id;
}
const locks=new Map();
export async function syncPregnancyActions(u) {
 const o=owner(u); if(!navigator.onLine) throw new Error("Offline: changes remain on this device."); if(locks.has(o)) return locks.get(o);
 const job=(async()=>{ let count=0; for(const a of await getPendingPregnancyActions(u)) {
 await verifyAccess(u); validate(a.table,a.recordId,a.changes); const id=await scope(u,a);
 if(id==null) { const conflict="Record no longer available; it may have been deleted. Pending edit retained for IT review."; await db.queue.update(a.id,{conflict}); throw new Error(conflict); }
 let q=supabase.from(a.table).update(a.changes).eq("id",a.recordId); q=a.table==="pregnant_women"?q.eq("is_archived",false):q.eq("pregnant_woman_id",id);
 const {data,error}=await q.select("id").maybeSingle(); if(error) throw error; if(!data) { const conflict="Update not confirmed; record may have been removed or access changed. Edit retained."; await db.queue.update(a.id,{conflict}); throw new Error(conflict); } await db.queue.delete(a.id); count++;
 } return count; })(); locks.set(o,job); try{return await job;}finally{locks.delete(o);}
}
export async function clearNursePregnancyOffline(u) { const o=owner(u); if(locks.has(o)) throw new Error("Wait for synchronization to finish."); await db.transaction("rw",db.snapshots,db.queue,async()=>{ if((await getPendingPregnancyActions(u)).length) throw new Error("Pending changes must be reconciled before clearing offline data."); const rows=await db.snapshots.toArray(); await db.snapshots.bulkDelete(rows.filter(r=>r.key.startsWith(`${o}:`)).map(r=>r.key)); }); }
