// Development-only in-memory ledger. Never use as a production balance store.
// Serial operations within one JS process; NOT safe across processes or restarts.
export class ReservationLedger {
  #accounts = new Map();
  #reservations = new Map();
  createAccount(id, creditMinor, limitMinor) {
    if (typeof id !== "string" || !id || !Number.isSafeInteger(creditMinor) || creditMinor < 0 ||
        !Number.isSafeInteger(limitMinor) || limitMinor < 0 || this.#accounts.has(id)) throw Error("invalid_account");
    this.#accounts.set(id, {creditMinor, limitMinor, spentMinor:0, reservedMinor:0});
  }
  snapshot(id) { const a=this.#accounts.get(id); return a ? {...a} : null; }
  reserve(accountId, requestId, maxCostMinor) {
    if (typeof requestId !== "string" || !requestId || !Number.isSafeInteger(maxCostMinor) || maxCostMinor <= 0)
      return {ok:false,reason:"invalid_reservation"};
    const key=accountId+"\u0000"+requestId;
    const previous=this.#reservations.get(key);
    if (previous) return {ok:previous.state==="reserved",reason:"duplicate_request",reservation:{...previous}};
    const a=this.#accounts.get(accountId);
    if (!a) return {ok:false,reason:"unknown_account"};
    if (maxCostMinor > a.creditMinor-a.reservedMinor) return {ok:false,reason:"insufficient_credit"};
    if (maxCostMinor > a.limitMinor-a.spentMinor-a.reservedMinor) return {ok:false,reason:"limit_exceeded"};
    a.reservedMinor+=maxCostMinor;
    const reservation={accountId,requestId,maxCostMinor,state:"reserved"};
    this.#reservations.set(key,reservation);
    return {ok:true,reason:"reserved",reservation:{...reservation}};
  }
  settle(accountId,requestId,actualCostMinor) {
    const key=accountId+"\u0000"+requestId;
    const r=this.#reservations.get(key);
    if (!r) return {ok:false,reason:"unknown_reservation"};
    if (r.state==="settled") return {ok:true,reason:"already_settled",actualCostMinor:r.actualCostMinor};
    if (r.state!=="reserved") return {ok:false,reason:"not_reserved"};
    if (!Number.isSafeInteger(actualCostMinor) || actualCostMinor<0 || actualCostMinor>r.maxCostMinor)
      return {ok:false,reason:"invalid_actual_cost"};
    const a=this.#accounts.get(accountId);
    a.reservedMinor-=r.maxCostMinor;
    a.creditMinor-=actualCostMinor;
    a.spentMinor+=actualCostMinor;
    r.actualCostMinor=actualCostMinor;
    r.state="settled";
    return {ok:true,reason:"settled",actualCostMinor};
  }
  cancel(accountId,requestId) {
    const r=this.#reservations.get(accountId+"\u0000"+requestId);
    if (!r || r.state!=="reserved") return {ok:false,reason:"not_reserved"};
    this.#accounts.get(accountId).reservedMinor-=r.maxCostMinor;
    r.state="cancelled";
    return {ok:true,reason:"cancelled"};
  }
}
