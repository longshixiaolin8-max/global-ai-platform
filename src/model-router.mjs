// Pure, deterministic routing policy. Prices are trusted server-side estimates in minor units.
// Never accept client-provided prices or assume a selected model guarantees cost control.
export function routeModel({task, models, remainingBudgetMinor, maxLatencyMs=Infinity}={}) {
 if(typeof task!=="string"||!Array.isArray(models)||!Number.isSafeInteger(remainingBudgetMinor)||remainingBudgetMinor<0||
    !(maxLatencyMs===Infinity||(Number.isFinite(maxLatencyMs)&&maxLatencyMs>=0)))
   return {ok:false,reason:"invalid_request"};
 const candidates=models.filter(m=>m&&typeof m.id==="string"&&m.id&&Array.isArray(m.tasks)&&m.tasks.includes(task)&&
   Number.isSafeInteger(m.worstCaseCostMinor)&&m.worstCaseCostMinor>0&&
   Number.isFinite(m.estimatedLatencyMs)&&m.estimatedLatencyMs>=0&&
   m.enabled===true&&m.priceVerified===true&&m.worstCaseCostMinor<=remainingBudgetMinor&&m.estimatedLatencyMs<=maxLatencyMs);
 if(!candidates.length)return {ok:false,reason:"no_safe_model"};
 candidates.sort((a,b)=>a.worstCaseCostMinor-b.worstCaseCostMinor||a.estimatedLatencyMs-b.estimatedLatencyMs||a.id.localeCompare(b.id));
 const m=candidates[0];
 return {ok:true,modelId:m.id,reserveMinor:m.worstCaseCostMinor,reason:"lowest_verified_cost"};
}
