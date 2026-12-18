import test from "node:test";
import assert from "node:assert/strict";
import {usagePeriod,usageSummary} from "../src/usage-periods.mjs";
test("calendar week resets Monday UTC",()=>{
 assert.deepEqual(usagePeriod("2026-12-20T23:59:59Z","calendar_week"),
 {start:"2026-12-14T00:00:00.000Z",endExclusive:"2026-12-21T00:00:00.000Z",cadence:"calendar_week"});
 assert.equal(usagePeriod("2026-12-21T00:00:00Z","calendar_week").start,"2026-12-21T00:00:00.000Z");
});
test("calendar month reset",()=>{
 assert.equal(usagePeriod("2026-12-31","calendar_month").endExclusive,"2027-01-01T00:00:00.000Z");
});
test("rolling week anchored to signup",()=>{
 const p=usagePeriod("2026-12-18T12:00:00Z","rolling_week",{anchor:"2026-12-11T12:00:00Z"});
 assert.equal(p.start,"2026-12-18T12:00:00.000Z");
});
test("billing month clamps day 31 in February",()=>{
 const p=usagePeriod("2027-02-28T13:00:00Z","billing_month",{anchor:"2027-01-31T12:00:00Z"});
 assert.equal(p.start,"2027-02-28T12:00:00.000Z");
 assert.equal(p.endExclusive,"2027-03-31T12:00:00.000Z");
});
test("usage excludes end boundary and displays remaining",()=>{
 const events=[{at:"2026-12-14T00:00:00Z",units:3},{at:"2026-12-21T00:00:00Z",units:7}];
 const s=usageSummary(events,"2026-12-20T12:00:00Z",{cadence:"calendar_week",limitUnits:10});
 assert.equal(s.usedUnits,3);assert.equal(s.remainingUnits,7);assert.equal(s.utilizationPercent,30);
});
test("invalid usage and config fail closed",()=>{
 assert.throws(()=>usageSummary([{at:"2026-12-18",units:-1}],"2026-12-18",{cadence:"calendar_week",limitUnits:10}));
 assert.throws(()=>usagePeriod("2026-12-18","rolling_week",{}));
});
