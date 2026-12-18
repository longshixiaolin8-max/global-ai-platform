import test from "node:test";
import assert from "node:assert/strict";
import {decideAdmission} from "../src/admission-engine.mjs";
const financial={collectedMinor:200000,paymentFeeMinor:8000,taxReserveMinor:20000,
 refundReserveMinor:10000,fixedCostAllocationMinor:12000,supportReserveMinor:10000,
 targetProfitMinor:60000,targetMarginBps:3000};
const models=[{id:"fast",tasks:["chat"],worstCaseCostMinor:100,estimatedLatencyMs:100,
 enabled:true,priceVerified:true,qualityVerified:true,qualityScore:0.8}];
const buckets=[{id:"week",cadence:"calendar_week",limitUnits:10,unitsPerRequest:1},
 {id:"month",cadence:"calendar_month",limitUnits:20,unitsPerRequest:1}];
const base={at:"2026-12-18T00:00:00Z",events:[],buckets,financial,actualSpentMinor:0,
 reservedMinor:0,models,task:"chat"};
test("allows budgeted and quota-compliant model",()=>{
 const r=decideAdmission(base);assert.equal(r.allowed,true);assert.equal(r.reserveMinor,100);
});
test("existing spend and holds protect the profit floor",()=>{
 assert.equal(decideAdmission({...base,actualSpentMinor:79900,reservedMinor:1}).reason,"no_safe_model");
 assert.equal(decideAdmission({...base,actualSpentMinor:80000}).reason,"monthly_cost_budget_exhausted");
});
test("weekly reset does not reset monthly quota",()=>{
 const events=Array.from({length:20},()=>({bucketId:"month",at:"2026-12-18T00:00:00Z",units:1}));
 const r=decideAdmission({...base,at:"2026-12-21T00:00:00Z",events});
 assert.equal(r.reason,"quota_exceeded");assert.equal(r.bucketId,"month");
});
test("blocks unverified quality if minimum quality required",()=>{
 assert.equal(decideAdmission({...base,minQualityScore:0.9}).reason,"no_safe_model");
});
test("fails closed for corrupt financial state",()=>{
 assert.equal(decideAdmission({...base,actualSpentMinor:-1}).reason,"invalid_state");
});
