import {usageSummary} from "./usage-periods.mjs";
import {calculateProfitBudget} from "./profit-policy.mjs";
import {routeModel} from "./model-router.mjs";

// Pure decision engine: caller MUST provide authenticated, trusted server-side state.
// Production must reserve monetary budget and quota units atomically in a database.
export function decideAdmission({at,events,buckets,financial,actualSpentMinor,reservedMinor,models,task,
  maxLatencyMs=Infinity,minQualityScore=0}={}) {
 if(!Array.isArray(events)||!Array.isArray(buckets)||!buckets.length||
    !Number.isSafeInteger(actualSpentMinor)||actualSpentMinor<0||
    !Number.isSafeInteger(reservedMinor)||reservedMinor<0)
   return {allowed:false,reason:"invalid_state"};
 const financialBase=calculateProfitBudget({...financial,projectedVariableCostMinor:0});
 if(!financialBase.allowed)return {allowed:false,reason:financialBase.reason};
 const remainingMinor=financialBase.spendableMinor-actualSpentMinor-reservedMinor;
 if(remainingMinor<=0)return {allowed:false,reason:"monthly_cost_budget_exhausted"};
 const summaries=[];
 try {
  const ids=new Set();
  for(const bucket of buckets) {
   if(!bucket||typeof bucket.id!=="string"||!bucket.id||ids.has(bucket.id)||
      !Number.isSafeInteger(bucket.unitsPerRequest)||bucket.unitsPerRequest<=0)
     throw Error("invalid_bucket");
   ids.add(bucket.id);
   const summary=usageSummary(events.filter(e=>e.bucketId===bucket.id),at,
    {cadence:bucket.cadence,anchor:bucket.anchor,limitUnits:bucket.limitUnits});
   summaries.push({id:bucket.id,unitsPerRequest:bucket.unitsPerRequest,...summary});
  }
 } catch {return {allowed:false,reason:"invalid_quota_state"};}
 const blocked=summaries.find(s=>s.usedUnits+s.unitsPerRequest>s.limitUnits);
 if(blocked)return {allowed:false,reason:"quota_exceeded",bucketId:blocked.id,summaries};
 const chosen=routeModel({task,models,remainingBudgetMinor:remainingMinor,maxLatencyMs,minQualityScore});
 if(!chosen.ok)return {allowed:false,reason:chosen.reason,summaries,remainingMinor};
 return {allowed:true,reason:"eligible_for_atomic_reservation",modelId:chosen.modelId,
  reserveMinor:chosen.reserveMinor,remainingMinor,summaries};
}
