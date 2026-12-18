// V15 fail-closed policy preview. Not an authorization to dispatch or charge.
const whole = x => Number.isSafeInteger(x) && x >= 0;
export function qualityLowerBound(passed,total) {
  if (!whole(passed)||!whole(total)||!total||passed>total) throw Error('Invalid evaluation');
  const p=passed/total,z=1.96,z2=z*z;
  return Math.max(0,(p+z2/(2*total)-z*Math.sqrt(p*(1-p)/total+z2/(4*total*total)))/(1+z2/total));
}
export function selectModel({task,models,remainingMicroUsd,minQuality=0,minSamples=30,maxLatencyMs=Infinity}={}) {
  if(typeof task!=='string'||!task||!Array.isArray(models)||!whole(remainingMicroUsd)||
     !Number.isFinite(minQuality)||minQuality<0||minQuality>1||!whole(minSamples)||minSamples<1||
     !(maxLatencyMs===Infinity||(Number.isFinite(maxLatencyMs)&&maxLatencyMs>=0)))
    return {ok:false,reason:'invalid_policy'};
  // Duplicate model IDs are ambiguous: reject the whole registry, not one entry.
  const ids=models.map(m=>m?.id);
  if(ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)
    return {ok:false,reason:'invalid_model_registry'};
  const candidates=models.filter(m=>{
    if(!m||typeof m.id!=='string'||!m.id||!Array.isArray(m.tasks)||!m.tasks.includes(task)||
       m.enabled!==true||m.priceVerified!==true||!whole(m.maximumCostMicroUsd)||
       m.maximumCostMicroUsd===0||m.maximumCostMicroUsd>remainingMicroUsd||
       !Number.isFinite(m.latencyMs)||m.latencyMs<0||m.latencyMs>maxLatencyMs)return false;
    if(minQuality===0)return true;
    const e=m.evaluation;
    if(!e||e.task!==task||e.protocolVersion!==m.protocolVersion||e.verified!==true||
       !whole(e.total)||e.total<minSamples||!whole(e.passed)||e.passed>e.total)return false;
    return qualityLowerBound(e.passed,e.total)>=minQuality;
  });
  candidates.sort((a,b)=>a.maximumCostMicroUsd-b.maximumCostMicroUsd||a.latencyMs-b.latencyMs||a.id.localeCompare(b.id));
  return candidates.length?{ok:true,modelId:candidates[0].id,maximumCostMicroUsd:candidates[0].maximumCostMicroUsd,reason:'quality_and_budget_qualified'}:{ok:false,reason:'no_verified_model'};
}
export function policyPreview({task,models,remainingMicroUsd,weekly,monthly,minQuality=0}={}) {
  if(![weekly,monthly].every(b=>b&&whole(b.used)&&whole(b.limit)&&whole(b.perRequest)&&b.perRequest>0))
    return {allowed:false,reason:'quota_unavailable',simulation:true};
  if([weekly,monthly].some(b=>b.used>b.limit || b.perRequest>b.limit-b.used))
    return {allowed:false,reason:'quota_exceeded',simulation:true};
  return {allowed:false,reason:'production_dispatch_disabled',simulation:true,
    candidate:selectModel({task,models,remainingMicroUsd,minQuality})};
}
export function v15Capabilities(){
  return {version:'15-integration',simulation:true,paidAI:false,modelRouting:'policy-only',
    qualityEvidence:'not-collected',quotas:'not-tracked',
    atomicReservation:'existing-synthetic-ledger-only',productionDispatch:false};
}
