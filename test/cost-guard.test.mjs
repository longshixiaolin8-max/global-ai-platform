import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAdmission } from "../src/cost-guard.mjs";

const valid = {authenticated:true,verifiedPayment:true,balanceMinor:1000,reserveMinor:100,
  platformRemainingMinor:1000,tenantRemainingMinor:1000,priceVerified:true,paidProvider:true};
test("accepts eligible request for subsequent atomic reservation", () => {
  assert.equal(evaluateAdmission(valid).allowed,true);
});
for (const [change,reason] of [
  [{authenticated:false},"unauthenticated"],
  [{priceVerified:false},"unverified_price"],
  [{verifiedPayment:false},"payment_not_verified"],
  [{balanceMinor:99},"insufficient_credit"],
  [{tenantRemainingMinor:99},"tenant_limit"],
  [{platformRemainingMinor:99},"platform_limit"],
  [{reserveMinor:0},"zero_reservation"],
  [{balanceMinor:NaN},"invalid_budget"],
  [{balanceMinor:-1},"invalid_budget"],
  [{balanceMinor:1.5},"invalid_budget"]
]) test(reason, () => assert.equal(evaluateAdmission({...valid,...change}).reason,reason));
