import Dexie from "dexie";
import { supabase } from "./supabase";
const db = new Dexie("mchms-midwife-child-monitoring-v1");
db.version(1).stores({ snapshots: "key", queue: "++id, owner, createdAt", drafts: "key" });
const owner = u => `${u.id}:${u.role}:${u.district_id}`;
const key = (u,t,id="all") => `${owner(u)}:${t}:${id}`;
export const monitorableChild = c => c?.is_archived === false && c?.household?.is_archived === false && (!c.health_record || c.health_record.is_archived === false);
export async function readChildMonitoringCache(u,t,id) {
 const data = (await db.snapshots.get(key(u,t,id)))?.data ?? null;
 return t === "children" && Array.isArray(data) ? data.filter(monitorableChild) : data;
}
export async function writeChildMonitoringCache(u,t,id,data) {
 await db.snapshots.put({key:key(u,t,id),data:t === "children" ? data.filter(monitorableChild):data,savedAt:new Date().toISOString()});
}
export async function readChildMonitoringDraft(u,c,s,r) { return (await db.drafts.get(key(u,`draft:${s}:${r}`,c)))?.data ?? null; }
export async function writeChildMonitoringDraft(u,c,s,r,data) { await db.drafts.put({key:key(u,`draft:${s}:${r}`,c),data,savedAt:new Date().toISOString()}); }
export async function deleteChildMonitoringDraft(u,c,s,r) { await db.drafts.delete(key(u,`draft:${s}:${r}`,c)); }
export async function pendingChildMonitoringChanges(u) { return db.queue.where("owner").equals(owner(u)).sortBy("createdAt"); }
export const TABLES = {newborn:"child_newborn_tracking",monitoring:"child_monitoring",immunization:"child_immunization",feeding:"child_feeding",micronutrients:"child_micronutrients",deworming:"child_deworming",followup:"child_followups"};
function validateUser(u) { if(!u?.id || !u?.district_id || !["midwife","nurse"].includes(u.role)) throw new Error("Valid district-assigned session required."); }
export async function verifyChildMonitoringActor(u) {
 validateUser(u);
 const {data,error}=await supabase.from("users").select("id,role,district_id,is_active,is_retired").eq("id",u.id).single();
 if(error) throw error;
 if(data.is_active!==true || data.is_retired!==false || data.role!==u.role || String(data.district_id)!==String(u.district_id)) throw new Error("Account is inactive, retired or outside its assigned district.");
 if(u.role==="nurse") {
 const {data,error}=await supabase.from("child_monitoring_access").select("id").eq("nurse_id",u.id).eq("district_id",u.district_id).eq("is_active",true).limit(1);
 if(error) throw error; if(!data?.length) throw new Error("Nurse monitoring authorization is not active.");
 }
}
export async function verifyChildMonitoringScope(u,id) {
 await verifyChildMonitoringActor(u);
 const {data:child,error:ce}=await supabase.from("child_health_records").select("id,resident_id,is_archived").eq("id",id).single(); if(ce) throw ce; if(child.is_archived!==false) throw new Error("Child health record is archived.");
 const {data:r,error:re}=await supabase.from("residents").select("is_archived,households(is_archived,local_areas(barangays(district_id)))").eq("id",child.resident_id).single(); if(re) throw re;
 if(String(r?.households?.local_areas?.barangays?.district_id)!==String(u.district_id)) throw new Error("Child is outside your district.");
 if(r.is_archived!==false || r.households?.is_archived!==false) throw new Error("Child or household is archived or archive status is unavailable.");
}
function validateOperation(o) {
 if(!["insert","update","delete"].includes(o.method)||!Object.values(TABLES).includes(o.table)||!o.childHealthRecordId||(o.method!=="insert"&&o.rowId==null)) throw new Error("Invalid monitoring operation.");
 if(o.method!=="delete" && String(o.payload?.child_health_record_id)!==String(o.childHealthRecordId)) throw new Error("Child record mismatch.");
}
export async function queueChildMonitoringChange(u,o) {
 validateUser(u); validateOperation(o);
 if(o.method==="delete") throw new Error("Permanent deletion requires the online deletion dialog.");
 if(navigator.onLine) await verifyChildMonitoringScope(u,o.childHealthRecordId);
 else { const children=await readChildMonitoringCache(u,"children","district"); if(!children?.some(c=>String(c.health_record?.id)===String(o.childHealthRecordId))) throw new Error("Child archive status unavailable offline. Refresh online."); }
 return db.queue.add({...o,owner:owner(u),createdAt:new Date().toISOString()});
}
const locks=new Set();
export async function syncChildMonitoringChanges(u) {
 validateUser(u); if(!navigator.onLine) throw new Error("Connect to the internet to synchronize.");
 const k=owner(u); if(locks.has(k)) throw new Error("Synchronization already running."); locks.add(k);
 try {
 const entries=await pendingChildMonitoringChanges(u); let completed=0;
 for(const item of entries) {
 validateOperation(item); if(item.method==="delete") throw new Error("Legacy queued deletion requires IT review; retained locally."); await verifyChildMonitoringScope(u,item.childHealthRecordId);
 let request=supabase.from(item.table);
 if(item.method==="insert") request=request.insert(item.payload);
 else { request=item.method==="update"?request.update(item.payload):request.delete(); request=request.eq("id",item.rowId).eq("child_health_record_id",item.childHealthRecordId); }
 const {data,error}=await request.select("id"); if(error) throw error;
 if(!data?.length) throw new Error("Server did not confirm the change; synchronization stopped.");
 await db.queue.delete(item.id); completed++;
 } return completed;
 } finally { locks.delete(k); }
}
