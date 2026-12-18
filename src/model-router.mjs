// Deterministic task routing using trusted server-side prices and measured quality.
// No claim of superior model quality without independently verified evaluation data.
export function routeModel({task, models, remainingBudgetMinor, maxLatencyMs=Infinity, minQualityScore=0}={}) {
 if(typeof task!=="string"||!task||!Array.isArray(models)||!Number.isSafeInteger(remainingBudgetMinor)||remainingBudgetMinor<0||
    !(maxLatencyMs===Infinity||(Number.isFinite(maxLatencyMs)&&maxLatencyMs>=0))||
    !Number.isFinite(minQualityScore)||minQualityScore<0||minQualityScore>1)
   return {ok:false,reason:"invalid_request"};
 const candidates=models.filter(m=>m&&typeof m.id==="string"&&m.id&&Array.isArray(m.tasks)&&m.tasks.includes(task)&&
   Number.isSafeInteger(m.worstCaseCostMinor)&&m.worstCaseCostMinor>0&&
   Number.isFinite(m.estimatedLatencyMs)&&m.estimatedLatencyMs>=0&&
   m.enabled===true&&m.priceVerified===true&&m.worstCaseCostMinor<=remainingBudgetMinor&&m.estimatedLatencyMs<=maxLatencyMs&&
   (minQualityScore===0||(m.qualityVerified===true&&Number.isFinite(m.qualityScore)&&m.qualityScore>=minQualityScore&&m.qualityScore<=1)));
 if(!candidates.length)return {ok:false,reason:"no_safe_model"};
 candidates.sort((a,b)=>a.worstCaseCostMinor-b.worstCaseCostMinor||a.estimatedLatencyMs-b.estimatedLatencyMs||a.id.localeCompare(b.id));
 const m=candidates[0];
 return {ok:true,modelId:m.id,reserveMinor:m.worstCaseCostMinor,reason:"lowest_verified_cost"};
}
