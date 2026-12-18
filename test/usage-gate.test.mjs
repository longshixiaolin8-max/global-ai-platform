import test from "node:test";
import assert from "node:assert/strict";
import {evaluateUsageGate} from "../src/usage-gate.mjs";
const financial={collectedMinor:200000,paymentFeeMinor:8000,taxReserveMinor:20000,
 refundReserveMinor:10000,fixedCostAllocationMinor:12000,supportReserveMinor:10000,
 targetProfitMinor:60000,targetMarginBps:3000};
const buckets=[{id:"weekly",cadence:"calendar_week",limitUnits:3,unitsPerRequest:1},
 {id:"monthly",cadence:"calendar_month",limitUnits:10,unitsPerRequest:2}];
const base={at:"2026-12-18T00:00:00Z",events:[],buckets,financial,estimatedCostMinor:100};
test("allows within weekly monthly and profit budgets",()=>{
 assert.equal(evaluateUsageGate(base).allowed,true);
});
test("weekly exhaustion blocks even when monthly has room",()=>{
 const events=[0,1,2].map(i=>({bucketId:"weekly",at:"2026-12-17T00:00:00Z",units:1}));
 assert.equal(evaluateUsageGate({...base,events}).bucketId,"weekly");
});
test("monthly exhaustion blocks even when weekly has room",()=>{
 const events=[{bucketId:"monthly",at:"2026-12-01T00:00:00Z",units:9}];
 assert.equal(evaluateUsageGate({...base,events}).bucketId,"monthly");
});
test("new week resets weekly but not monthly allowance",()=>{
 const events=[...Array.from({length:3},()=>({bucketId:"weekly",at:"2026-12-18T00:00:00Z",units:1})),
 {bucketId:"monthly",at:"2026-12-18T00:00:00Z",units:9}];
 const r=evaluateUsageGate({...base,at:"2026-12-21T00:00:00Z",events});
 assert.equal(r.bucketId,"monthly");
 assert.equal(r.summaries.find(s=>s.id==="weekly").usedUnits,0);
});
test("profit budget blocks expensive requests",()=>{
 assert.equal(evaluateUsageGate({...base,estimatedCostMinor:80001}).reason,"profit_floor_exceeded");
});
test("fails closed on missing configuration",()=>{
 assert.equal(evaluateUsageGate({...base,buckets:[]}).allowed,false);
});
