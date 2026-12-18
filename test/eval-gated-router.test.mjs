import test from "node:test";
import assert from "node:assert/strict";
import {wilsonLowerBound,routeWithEvidence} from "../src/eval-gated-router.mjs";
const models=[{id:"small",tasks:["code"],worstCaseCostMinor:10,estimatedLatencyMs:50,enabled:true,priceVerified:true,protocolVersion:"v1"},
{id:"large",tasks:["code"],worstCaseCostMinor:100,estimatedLatencyMs:150,enabled:true,priceVerified:true,protocolVersion:"v1"}];
test("Wilson lower bound is conservative",()=>{assert.ok(wilsonLowerBound(90,100)<0.9);assert.ok(wilsonLowerBound(90,100)>0.8);});
test("insufficient evidence cannot qualify",()=>{assert.equal(routeWithEvidence({task:"code",models,evaluations:[{modelId:"small",task:"code",protocolVersion:"v1",passed:10,total:10}],remainingBudgetMinor:100}).ok,false);});
test("measured quality threshold excludes cheap weak model",()=>{
 const r=routeWithEvidence({task:"code",models,evaluations:[
 {modelId:"small",task:"code",protocolVersion:"v1",passed:50,total:100},
 {modelId:"large",task:"code",protocolVersion:"v1",passed:95,total:100}],remainingBudgetMinor:100,minPassLowerBound:0.8});
 assert.equal(r.modelId,"large");
});
test("refuses unmeasured protocol version",()=>{assert.equal(routeWithEvidence({task:"code",models,evaluations:[{modelId:"large",task:"code",protocolVersion:"old",passed:100,total:100}],remainingBudgetMinor:100}).ok,false);});
test("rejects invalid samples",()=>{assert.throws(()=>wilsonLowerBound(101,100));});
