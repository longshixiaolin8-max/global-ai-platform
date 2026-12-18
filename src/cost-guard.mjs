// Pure admission policy. Not a substitute for transactional server-side reservations.
export function evaluateAdmission(input) {
  const { authenticated, verifiedPayment, balanceMinor, reserveMinor,
    platformRemainingMinor, tenantRemainingMinor, priceVerified, paidProvider } = input ?? {};
  if (authenticated !== true) return { allowed: false, reason: "unauthenticated" };
  if (priceVerified !== true) return { allowed: false, reason: "unverified_price" };
  if (paidProvider === true && verifiedPayment !== true) return { allowed: false, reason: "payment_not_verified" };
  const values = [balanceMinor, reserveMinor, platformRemainingMinor, tenantRemainingMinor];
  if (!values.every(v => Number.isSafeInteger(v) && v >= 0)) return { allowed: false, reason: "invalid_budget" };
  if (reserveMinor === 0) return { allowed: false, reason: "zero_reservation" };
  if (reserveMinor > balanceMinor) return { allowed: false, reason: "insufficient_credit" };
  if (reserveMinor > tenantRemainingMinor) return { allowed: false, reason: "tenant_limit" };
  if (reserveMinor > platformRemainingMinor) return { allowed: false, reason: "platform_limit" };
  return { allowed: true, reason: "eligible_for_atomic_reservation" };
}
