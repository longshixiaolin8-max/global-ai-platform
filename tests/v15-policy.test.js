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
