import test from "node:test";
import assert from "node:assert/strict";
import {scoreRuns,comparable} from "../src/benchmark-score.mjs";
test("scores actual supplied observations without invented comparisons",()=>{
 const s=scoreRuns([{system:"ours",taskId:"a",category:"code",passed:true,durationMs:20,costMinor:2},
 {system:"ours",taskId:"b",category:"code",passed:false,durationMs:40,costMinor:3}])[0];
 assert.deepEqual(s,{system:"ours",category:"code",sampleSize:2,passRate:0.5,medianMs:30,totalCostMinor:5});
});
test("rejects duplicate tasks and invalid measurements",()=>{
 assert.throws(()=>scoreRuns([{system:"x",taskId:"a",passed:true,durationMs:1,costMinor:0},
 {system:"x",taskId:"a",passed:true,durationMs:2,costMinor:0}]));
 assert.throws(()=>scoreRuns([{system:"x",taskId:"a",passed:true,durationMs:-1,costMinor:0}]));
});
test("requires matched sample size and category",()=>{
 assert.equal(comparable({category:"code",sampleSize:10},{category:"code",sampleSize:10}),true);
 assert.equal(comparable({category:"code",sampleSize:10},{category:"research",sampleSize:10}),false);
});
