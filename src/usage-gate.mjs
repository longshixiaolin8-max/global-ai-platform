import {usageSummary} from "./usage-periods.mjs";
import {calculateProfitBudget} from "./profit-policy.mjs";

// Pure preflight check. Events and plan must be trusted server-side data.
// This is not an atomic reservation or production payment authorization.
export function evaluateUsageGate({at, events, buckets, financial, estimatedCostMinor}={}) {
 if (!Array.isArray(events)||!Array.isArray(buckets)||buckets.length===0)
   return {allowed:false,reason:"invalid_usage_configuration"};
 if (!Number.isSafeInteger(estimatedCostMinor)||estimatedCostMinor<=0)
   return {allowed:false,reason:"invalid_cost_estimate"};
 let summaries;
 try {
   summaries=buckets.map(b=>{
     if(!b||typeof b.id!=="string"||!b.id||!Number.isSafeInteger(b.unitsPerRequest)||b.unitsPerRequest<=0)
       throw Error("invalid_bucket");
     const filtered=events.filter(e=>e.bucketId===b.id);
     return {id:b.id,unitsPerRequest:b.unitsPerRequest,
       ...usageSummary(filtered,at,{cadence:b.cadence,anchor:b.anchor,limitUnits:b.limitUnits})};
   });
   if(new Set(summaries.map(s=>s.id)).size!==summaries.length)throw Error("duplicate_bucket");
 } catch {return {allowed:false,reason:"invalid_usage_configuration"};}
 const exhausted=summaries.find(s=>s.usedUnits+s.unitsPerRequest>s.limitUnits);
 if(exhausted)return {allowed:false,reason:"quota_exceeded",bucketId:exhausted.id,summaries};
 const profit=calculateProfitBudget({...financial,projectedVariableCostMinor:estimatedCostMinor});
 if(!profit.allowed)return {allowed:false,reason:profit.reason,summaries,profit};
 return {allowed:true,reason:"eligible_for_atomic_reservation",summaries,profit};
}
