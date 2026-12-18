import test from "node:test";
import assert from "node:assert/strict";
import {ReservationLedger} from "../src/reservation-ledger.mjs";
test("reserves, settles and returns unused budget",()=>{
 const l=new ReservationLedger(); l.createAccount("tenant",800,800);
 assert.equal(l.reserve("tenant","r1",500).ok,true);
 assert.equal(l.reserve("tenant","r2",400).reason,"insufficient_credit");
 assert.equal(l.settle("tenant","r1",300).ok,true);
 assert.deepEqual(l.snapshot("tenant"),{creditMinor:500,limitMinor:800,spentMinor:300,reservedMinor:0});
 assert.equal(l.settle("tenant","r1",300).reason,"already_settled");
 assert.equal(l.reserve("tenant","r1",100).reason,"duplicate_request");
});
test("cannot settle above reservation",()=>{
 const l=new ReservationLedger();l.createAccount("a",100,100);l.reserve("a","x",40);
 assert.equal(l.settle("a","x",41).reason,"invalid_actual_cost");
 assert.equal(l.snapshot("a").reservedMinor,40);
 assert.equal(l.cancel("a","x").ok,true);
 assert.equal(l.snapshot("a").reservedMinor,0);
});
test("many concurrent admissions never exceed balance within one process",async()=>{
 const l=new ReservationLedger();l.createAccount("a",1000,1000);
 const results=await Promise.all(Array.from({length:100},(_,i)=>Promise.resolve().then(()=>l.reserve("a","r"+i,25))));
 assert.equal(results.filter(r=>r.ok).length,40);
 assert.equal(l.snapshot("a").reservedMinor,1000);
});
test("tenant limit is independent of remaining credit",()=>{
 const l=new ReservationLedger();l.createAccount("a",1000,100);
 assert.equal(l.reserve("a","r1",101).reason,"limit_exceeded");
});
