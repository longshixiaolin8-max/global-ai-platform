import test from 'node:test';
import assert from 'node:assert/strict';
import {qualityLowerBound,selectModel,policyPreview,v15Capabilities} from '../src/v15-policy.js';
const models=[
 {id:'cheap',tasks:['code'],enabled:true,priceVerified:true,maximumCostMicroUsd:100,latencyMs:100,protocolVersion:'1',evaluation:{task:'code',protocolVersion:'1',verified:true,passed:50,total:100}},
 {id:'good',tasks:['code'],enabled:true,priceVerified:true,maximumCostMicroUsd:200,latencyMs:200,protocolVersion:'1',evaluation:{task:'code',protocolVersion:'1',verified:true,passed:95,total:100}},
];
test('Wilson quality is conservative',()=>assert.ok(qualityLowerBound(95,100)<0.95));
test('quality-gated routing prefers qualified evidence',()=>assert.equal(selectModel({task:'code',models,remainingMicroUsd:300,minQuality:0.8}).modelId,'good'));
test('budget exhaustion fails closed',()=>assert.equal(selectModel({task:'code',models,remainingMicroUsd:50}).ok,false));
test('quality cannot be forged without verification',()=>assert.equal(selectModel({task:'code',models:[{...models[1],evaluation:{...models[1].evaluation,verified:false}}],remainingMicroUsd:300,minQuality:0.8}).ok,false));
test('unknown quotas fail closed',()=>assert.equal(policyPreview({task:'code',models,remainingMicroUsd:300}).reason,'quota_unavailable'));
test('policy never authorizes production inference',()=>assert.equal(policyPreview({task:'code',models,remainingMicroUsd:300,weekly:{used:0,limit:10,perRequest:1},monthly:{used:0,limit:10,perRequest:1}}).allowed,false));
test('capabilities are explicit about simulation',()=>assert.equal(v15Capabilities().productionDispatch,false));

test('near-safe-integer quota arithmetic never overflows into approval',()=>{
 const max=Number.MAX_SAFE_INTEGER;
 const q={used:max-1,limit:max,perRequest:2};
 const result=policyPreview({task:'code',models,remainingMicroUsd:300,weekly:q,monthly:q});
 assert.equal(result.reason,'quota_exceeded');
 assert.equal(result.allowed,false);
});
test('already exceeded quota fails closed even with small per-request cost',()=>{
 const q={used:11,limit:10,perRequest:1};
 assert.equal(policyPreview({task:'code',models,remainingMicroUsd:300,weekly:q,monthly:q}).reason,'quota_exceeded');
});

test('duplicate model IDs fail closed regardless of candidate ordering',()=>{
 const duplicate=[models[0],{...models[0],maximumCostMicroUsd:1}];
 assert.deepEqual(selectModel({task:'code',models:duplicate,remainingMicroUsd:300}),{ok:false,reason:'invalid_model_registry'});
});
test('malformed model registry IDs fail closed',()=>{
 assert.equal(selectModel({task:'code',models:[{...models[0],id:'  '}],remainingMicroUsd:300}).reason,'invalid_model_registry');
});
