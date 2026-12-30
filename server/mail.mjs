// Sends the few letters the service has to send: confirming an address, a forgotten password, and what the operator must know.
// Speaks the JSON interface of Resend (fields as in its library 6.51.2). Text only, no pictures and nothing that reports the reading.
const DAY = 86_400_000;

export class Mailer {
  #url; #from; #replyTo; #key; #perDay; #timeoutMs; #sent = {day: 0, count: 0};

  /** config: {url, from, perDay}. perDay is the most the plan of the mail service allows, so that nobody can run up costs by signing up. */
  constructor(config, key, {replyTo = null, timeoutMs = 10_000} = {}) {
    const url = new URL(config?.url ?? '');
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw new Error('mail.url must use https');
    if (typeof config.from !== 'string' || !/^(?:[^<>"\r\n]+ )?<?[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+>?$/.test(config.from)) throw new Error('mail.from must be an address, or a name with an address in <>');
    if (!Number.isSafeInteger(config.perDay) || config.perDay < 1) throw new Error('mail.perDay must be a whole number, 1 or more');
    if (typeof key !== 'string' || !key) throw new Error('The key of the mail service is missing (MAIL_KEY)');
    this.#url = url.href; this.#from = config.from; this.#replyTo = replyTo; this.#key = key; this.#perDay = config.perDay; this.#timeoutMs = timeoutMs;
  }

  /** Throws when the letter was not taken. canWait: leaves the last quarter of the day's letters to people who cannot sign in. */
  async send({to, subject, text, canWait = false}, now = Date.now()) {
    // An address is one address: signs that a mail service could read as a list or a name are refused.
    if (!/^[^\s@<>",;:\\()[\]]+@[^\s@<>",;:\\()[\]]+\.[^\s@<>",;:\\()[\]]+$/.test(to)) throw new Error('This address cannot be written to');
    const day = Math.floor(now / DAY);
    if (this.#sent.day !== day) this.#sent = {day, count: 0};
    if (this.#sent.count >= Math.ceil(this.#perDay * (canWait ? 0.75 : 1))) throw new Error(`No more mail today: mail.perDay is ${this.#perDay}`);
    this.#sent.count++;
    const response = await fetch(this.#url, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(this.#timeoutMs),
      headers: {authorization: `Bearer ${this.#key}`, 'content-type': 'application/json'},
      body: JSON.stringify({from: this.#from, to: [to], subject, text, ...(this.#replyTo && {reply_to: this.#replyTo})})});
    await response.body?.cancel();
    if (!response.ok) throw new Error(`The mail service answered ${response.status}`);
  }
}

/** The letters. `kind` is confirm or reset; the token stands behind #, which browsers do not send to any server. */
export function letter(kind, {origin, token, name, language}) {
  const link = `${origin}/#${kind}=${token}`;
  if (language === 'ja') return kind === 'confirm'
    ? {subject: `${name}：メールアドレスの確認`, text: `${name}にご登録いただき、ありがとうございます。\n\n次のリンクを開くと、このメールアドレスの確認が終わります。\n${link}\n\nリンクは3日間使えます。登録した覚えがない場合は、このメールを無視してください。`}
    : {subject: `${name}：新しいパスワードの設定`, text: `次のリンクから、新しいパスワードを設定できます。\n${link}\n\nリンクは1時間、1回だけ使えます。設定すると、すべての端末からログアウトします。\n\nご自身で求めていない場合は、このメールを無視してください。パスワードは変わりません。`};
  return kind === 'confirm'
    ? {subject: `${name}: confirm your email address`, text: `Thank you for signing up to ${name}.\n\nOpen this link to confirm that this address is yours:\n${link}\n\nIt works for three days. If you did not sign up, you can ignore this message.`}
    : {subject: `${name}: set a new password`, text: `Open this link to set a new password:\n${link}\n\nIt works once, within an hour. You are then signed out on all devices.\n\nIf you did not ask for this, ignore this message. Your password stays as it is.`};
}
