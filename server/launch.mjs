// What is still missing before real customers can be served. Nothing here calls a provider or costs anything.
import {readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {createApp} from './app.mjs';
import {openDatabase} from './db.mjs';
import {unfilled} from './legal.mjs';
import {paidOptions} from './settings.mjs';

/** What no program can know. The operator writes the day on which it was done under `confirmed` in the settings. */
export const CONFIRMED = {
  providerAllowsIt: 'The provider of the AI allows this service. Terms can forbid selling its service on or competing with it, so ask in writing',
  termsReviewed: 'A lawyer has read the terms, the privacy policy and the page about the seller',
  pricesChecked: 'The prices of the models, the search and the pictures in the settings are the ones on the providers\' price lists',
  paymentTried: 'A payment, a renewal, a refund and a cancellation were tried in Stripe\'s test mode',
  backupElsewhere: 'Copies of the backups go to another computer every day, and one was opened',
};
const DAY = 86_400_000;

/** When the newest copy in this folder was made, 0 if there is none. */
export function newestBackup(folder) {
  try { return Math.max(0, ...readdirSync(folder).filter(name => name.endsWith('.sqlite')).map(name => statSync(join(folder, name)).mtimeMs)); } catch { return 0; }
}

/** [{ok, text}]. settings: the settings file, or null. control: Ledger.spendControl(). backups: the folder with the copies. */
export function launchChecks({settings, env, control, backups, freeBytes, now = Date.now()}) {
  const checks = [], check = (ok, text) => { checks.push({ok: Boolean(ok), text}); };
  check(settings, 'The settings file is there (PAID_CONFIG)');
  if (!settings) return checks;
  const {confirmed = {}, ...rest} = settings, words = unfilled(rest);
  check(!words.length, `The settings hold no words of the example${words.length ? `: ${words.join(', ')}` : ''}`);
  check(settings.service, 'The seller is named (service)');
  check(settings.mail, 'Letters can be sent (mail), or nobody can confirm an address or set a new password');
  check(settings.billing?.testMode === false, 'Real payments are switched on (billing.testMode is false)');
  const links = [settings.billing?.portalLink, settings.billing?.topUp?.paymentLink, ...(settings.plans?.paid ?? []).map(p => p.paymentLink)].filter(Boolean);
  check(links.length > 1 && !links.some(link => link.includes('/test_')), 'The payment links are not those of the test mode');
  let origin = null;
  try { origin = new URL(env.PUBLIC_ORIGIN); } catch { /* said below */ }
  check(origin?.protocol === 'https:' && origin.origin === env.PUBLIC_ORIGIN, 'PUBLIC_ORIGIN is the address of the service, such as https://ai.your-domain.com');
  let problem = null;
  try {
    createApp({db: openDatabase(), ai: {models: async () => [], embeddingModel: async () => null}, publicOrigin: env.PUBLIC_ORIGIN, log() {}, ...paidOptions(settings, env)});
  } catch (error) { problem = error.message; }
  check(!problem, `The server accepts the settings and keys${problem ? `: ${problem}` : ''}`);
  check(control.paidEnabled && control.monthlyLimitMicroUsd > 0, 'Paid AI is on, with a limit for the month ("on <dollars>")');
  check(now - newestBackup(backups) < 2 * DAY, `There is a backup of the last two days in ${backups}`);
  check(freeBytes > 5e9, 'At least 5 GB of the disk are free');
  for (const [name, text] of Object.entries(CONFIRMED))
    check(/^\d{4}-\d{2}-\d{2}$/.test(confirmed[name] ?? '') && Date.parse(confirmed[name]) <= now, `Only you can know this; write the day under confirmed.${name}: ${text}`);
  return checks;
}
