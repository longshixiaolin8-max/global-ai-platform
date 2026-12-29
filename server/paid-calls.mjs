// Lets a report, or the choice of a calculation, use a cloud model at the customer's cost. Every call is held and settled on its own:
// a crash can cost one call at most, and switching paid AI off stops a report that is running.
import {setTimeout as wait} from 'node:timers/promises';

const CALL_MS = 240_000, HOLD_MS = 300_000; // a call must end before its hold does
const PAUSES_MS = [2_000, 8_000]; // after "too many requests" and the like, which cost nothing
// More calls than a report of five sections makes unless its sentences are unusually many and short.
const CALLS = 70, WRITING = 17, WRITING_TOKENS = 600, SHORT_TOKENS = 16, PROMPT_TOKENS = 1_000;

/** Tokens of file text a report may send with one call; twice this is the outline and the passages together. */
export const reportInputTokens = model => Math.min(model.contextTokens - model.maxAnswerTokens, 4_000);

/** The most one report may cost. No call is started that could go above it. textTokens: all the text of the files, if one call can hold it; no call sends more. */
export function reportLimit(model, textTokens = Infinity) {
  const input = CALLS * (Math.min(reportInputTokens(model) / 2, textTokens) + PROMPT_TOKENS), output = WRITING * WRITING_TOKENS + CALLS * SHORT_TOKENS;
  return Math.ceil(input * model.inputUsdPerMillion + output * model.outputUsdPerMillion);
}

const stop = code => Object.assign(new Error(code), {code});

/** Has the chat() of LocalAI, for createCaller(). Request ids are "<id>:<number>", so that ledger.costOf() finds them. */
export function paidCalls({cloud, ledger, accountId, id, model, plan, limitMicroUsd, pausesMs = PAUSES_MS}) {
  let spent = 0, count = 0;
  const allowed = {...plan, maxConcurrent: plan.maxConcurrent + 2}; // a report and a picture next to the calculations of all chats

  async function* once(request) {
    const maxCostMicroUsd = cloud.maxCost(model, request.messages, request.maxTokens), requestId = `${id}:${++count}`;
    if (spent + maxCostMicroUsd > (typeof limitMicroUsd === 'function' ? limitMicroUsd() : limitMicroUsd)) throw stop('report_cost_limit');
    request.signal.throwIfAborted();
    const hold = ledger.reserve({accountId, requestId, maxCostMicroUsd, model: model.name, plan: allowed, ttlMs: HOLD_MS});
    if (!hold.ok) throw stop(hold.reason);
    if (!ledger.markDispatched(accountId, requestId)) throw new Error('The hold for this call is gone');
    const timer = AbortSignal.timeout(CALL_MS); // named, so that it lives as long as the call
    const most = input => cloud.mostCost(model, input, maxCostMicroUsd, request.maxTokens);
    let cost = maxCostMicroUsd, end = {}; // what is not known counts as the most it can be
    const onInput = input => { end = input; cost = most(input); };
    try {
      for await (const part of cloud.chat({...request, model, onInput, signal: AbortSignal.any([request.signal, timer])})) {
        if (part.done) { end = part; cost = cloud.cost(model, part) ?? most(part); }
        if (part.finishReason === 'refusal') throw stop('report_declined'); // half a sentence is no answer
        yield part;
      }
    } catch (error) {
      if (error.refused) cost = 0;
      throw error;
    } finally {
      spent += cost;
      ledger.settle(accountId, requestId, {actualCostMicroUsd: cost, inputTokens: end.inputTokens ?? null, outputTokens: end.outputTokens ?? null});
    }
  }

  return {billed: true, get costMicroUsd() { return spent; }, async *chat({messages, signal, maxTokens, schema}) {
    const request = {signal, maxTokens: Math.min(Math.max(maxTokens, SHORT_TOKENS), model.maxAnswerTokens),
      // Providers differ in what else they accept, so the format is asked for in words; createCaller() checks it.
      messages: schema ? [...messages, {role: 'user', content: `Answer only with JSON that fits this JSON schema, without any other text:\n${JSON.stringify(schema)}`}] : messages};
    for (let attempt = 0; ; attempt++) {
      try { return yield* once(request); } catch (error) {
        if (!error.refused || attempt >= pausesMs.length || signal.aborted) throw error;
        await wait(pausesMs[attempt], null, {signal});
      }
    }
  }};
}
