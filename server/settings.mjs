// From the operator's settings file and the keys in the environment to the options of createApp(). Used by the server and by "operator.mjs ready",
// so that what the check accepts is what the server starts with.
import {CloudAI} from './cloud-ai.mjs';
import {WebSearch} from './web-search.mjs';
import {ImageAI} from './images.mjs';
import {Mailer} from './mail.mjs';
import {messagePlans} from './billing.mjs';

export const paidOptions = (paid, env) => ({
  cloud: new CloudAI(paid.ai, env.PAID_AI_KEY),
  billing: {config: {...paid.billing, plans: paid.plans.paid}, secret: env.STRIPE_WEBHOOK_SECRET}, trial: paid.trial,
  ...(paid.search && {web: new WebSearch(paid.search, env.WEB_SEARCH_KEY)}),
  ...(paid.images && {images: new ImageAI(paid.images, env.IMAGE_AI_KEY)}),
  service: paid.service ?? null,
  ...(paid.mail && {mailer: new Mailer(paid.mail, env.MAIL_KEY, {replyTo: paid.service?.email})}),
  plans: messagePlans(paid.plans),
});
