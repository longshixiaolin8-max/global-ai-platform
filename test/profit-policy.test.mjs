import test from "node:test";
import assert from "node:assert/strict";
import {calculateProfitBudget} from "../src/profit-policy.mjs";
const base = {collectedMinor:200000,paymentFeeMinor:8000,taxReserveMinor:20000,
  refundReserveMinor:10000,fixedCostAllocationMinor:12000,supportReserveMinor:10000,
  targetProfitMinor:60000,targetMarginBps:3000,projectedVariableCostMinor:50000};
test("protects profit before allocating AI spend",()=>{
  const r=calculateProfitBudget(base);
  assert.equal(r.allowed,true);
  assert.equal(r.protectedProfitMinor,60000);
  assert.equal(r.spendableMinor,80000);
  assert.equal(r.remainingVariableBudgetMinor,30000);
});
test("blocks spend that eats target profit",()=>{
  assert.equal(calculateProfitBudget({...base,projectedVariableCostMinor:80001}).reason,"profit_floor_exceeded");
});
test("blocks economically nonviable plans",()=>{
  assert.equal(calculateProfitBudget({...base,paymentFeeMinor:150000}).reason,"nonviable_plan");
});
test("rejects invalid inputs",()=>{
  for(const value of [-1,1.5,NaN,Infinity])
    assert.equal(calculateProfitBudget({...base,collectedMinor:value}).reason,"invalid_financial_inputs");
  assert.equal(calculateProfitBudget({...base,targetMarginBps:10001}).allowed,false);
});
test("margin floor supersedes nominal target",()=>{
  assert.equal(calculateProfitBudget({...base,targetProfitMinor:1000,targetMarginBps:4000}).protectedProfitMinor,80000);
});
