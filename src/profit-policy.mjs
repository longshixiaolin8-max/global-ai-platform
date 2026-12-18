// Integer minor currency units only. Inputs must come from trusted server-side records.
// Conservative planning, not a substitute for accounting, tax advice, or actual cost metering.
function nonnegative(v) { return Number.isSafeInteger(v) && v >= 0; }
export function calculateProfitBudget(input) {
  const { collectedMinor, paymentFeeMinor, taxReserveMinor, refundReserveMinor,
    fixedCostAllocationMinor, supportReserveMinor, targetProfitMinor,
    targetMarginBps, projectedVariableCostMinor = 0 } = input ?? {};
  const values = [collectedMinor,paymentFeeMinor,taxReserveMinor,refundReserveMinor,
    fixedCostAllocationMinor,supportReserveMinor,targetProfitMinor,targetMarginBps,projectedVariableCostMinor];
  if (!values.every(nonnegative) || targetMarginBps > 10000)
    return {allowed:false,reason:"invalid_financial_inputs"};
  const marginFloorMinor = Math.ceil(collectedMinor * targetMarginBps / 10000);
  const protectedProfitMinor = Math.max(targetProfitMinor, marginFloorMinor);
  const deductions = [paymentFeeMinor,taxReserveMinor,refundReserveMinor,
    fixedCostAllocationMinor,supportReserveMinor,protectedProfitMinor];
  const reservedMinor = deductions.reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(reservedMinor)) return {allowed:false,reason:"overflow"};
  const spendableMinor = Math.max(0,collectedMinor-reservedMinor);
  if (collectedMinor <= reservedMinor) return {allowed:false,reason:"nonviable_plan",
    spendableMinor:0,protectedProfitMinor};
  if (projectedVariableCostMinor > spendableMinor)
    return {allowed:false,reason:"profit_floor_exceeded",spendableMinor,protectedProfitMinor};
  return {allowed:true,reason:"within_profit_budget",spendableMinor,
    remainingVariableBudgetMinor:spendableMinor-projectedVariableCostMinor,
    protectedProfitMinor};
}
