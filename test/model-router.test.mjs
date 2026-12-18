import test from "node:test";
import assert from "node:assert/strict";
import {routeModel} from "../src/model-router.mjs";
const models=[
 {id:"premium",tasks:["chat","code"],worstCaseCostMinor:90,estimatedLatencyMs:200,enabled:true,priceVerified:true},
 {id:"economy",tasks:["chat"],worstCaseCostMinor:10,estimatedLatencyMs:80,enabled:true,priceVerified:true},
 {id:"unverified",tasks:["chat"],worstCaseCostMinor:1,estimatedLatencyMs:10,enabled:true,priceVerified:false}
];
test("routes chat to cheapest verified safe model",()=>{
 assert.deepEqual(routeModel({task:"chat",models,remainingBudgetMinor:100}),
 {ok:true,modelId:"economy",reserveMinor:10,reason:"lowest_verified_cost"});
});
test("routes coding only to capable model",()=>{
 assert.equal(routeModel({task:"code",models,remainingBudgetMinor:100}).modelId,"premium");
});
test("fails closed if cost ceiling cannot be met",()=>{
 assert.equal(routeModel({task:"code",models,remainingBudgetMinor:50}).reason,"no_safe_model");
});
test("never selects unverified price",()=>{
 assert.equal(routeModel({task:"chat",models,remainingBudgetMinor:5}).ok,false);
});
test("enforces latency cap",()=>{
 assert.equal(routeModel({task:"chat",models,remainingBudgetMinor:100,maxLatencyMs:50}).ok,false);
});
