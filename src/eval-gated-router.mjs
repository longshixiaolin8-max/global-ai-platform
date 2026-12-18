import {routeModel} from "./model-router.mjs";

// Only measured, adequately sampled, same-task quality evidence may satisfy a quality floor.
// Confidence is a conservative Wilson 95% lower bound for binomial task outcomes.
export function wilsonLowerBound(passed,total,z=1.96){
 if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(passed)||passed<0||passed>total)throw new RangeError("invalid_sample");
 const p=passed/total,z2=z*z,denom=1+z2/total;
 return Math.max(0,(p+z2/(2*total)-z*Math.sqrt((p*(1-p)+z2/(4*total))/total))/denom);
}
export function routeWithEvidence({task,models,evaluations,remainingBudgetMinor,
 maxLatencyMs=Infinity,minPassLowerBound=0.5,minSamples=30}={}){
 if(!Array.isArray(evaluations)||!Number.isSafeInteger(minSamples)||minSamples<1||
    !Number.isFinite(minPassLowerBound)||minPassLowerBound<0||minPassLowerBound>1)
   return {ok:false,reason:"invalid_evidence"};
 const eligible=models?.filter(m=>{
  const e=evaluations.find(x=>x.modelId===m.id&&x.task===task&&x.protocolVersion===m.protocolVersion);
  if(!e||!Number.isSafeInteger(e.passed)||!Number.isSafeInteger(e.total)||e.total<minSamples)return false;
  try{return wilsonLowerBound(e.passed,e.total)>=minPassLowerBound;}catch{return false;}
 })??[];
 const result=routeModel({task,models:eligible,remainingBudgetMinor,maxLatencyMs});
 return result.ok?{...result,reason:"evidence_gated_lowest_cost"}:
 {ok:false,reason:"no_evidence_qualified_model"};
}
