// The pages a service on sale has to show: terms, privacy policy and who sells it. They are made from the operator's settings,
// the plans and what the app really does, so that a changed price cannot leave an old one here.
// DRAFTS: nobody with legal training has read them. docs/LAUNCH.md says what has to be checked before they are used.

const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 500;
const escape = v => String(v).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
const PAGES = ['terms', 'privacy', 'seller'];

/**
 * Checks the operator's `service` settings: {name, operator, email, country, serverCountry, termsDate: 'YYYY-MM-DD', refundDays, backupDays,
 * providers: [{name, does, doesJa, country}], representative, address, phone}. The last three are optional.
 */
export function serviceSettings(config) {
  if (config == null) return null;
  for (const name of ['name', 'operator', 'email', 'country', 'serverCountry']) if (!text(config[name])) throw new Error(`service.${name} is missing`);
  for (const name of ['representative', 'address', 'phone']) if (config[name] != null && !text(config[name])) throw new Error(`service.${name} must be a text, or null`);
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(config.email)) throw new Error('service.email must be an email address');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(config.termsDate) || Number.isNaN(Date.parse(config.termsDate))) throw new Error('service.termsDate must be a date such as 2027-01-31');
  for (const [name, most] of [['refundDays', 365], ['backupDays', 365]])
    if (!Number.isSafeInteger(config[name]) || config[name] < 1 || config[name] > most) throw new Error(`service.${name} must be a whole number from 1 to ${most}`);
  if (!Array.isArray(config.providers) || !config.providers.length || !config.providers.every(p => text(p?.name) && text(p.does) && text(p.doesJa) && text(p.country)))
    throw new Error('service.providers must name every company that gets data of customers: name, does, doesJa, country');
  return config;
}

/** Settings that still hold the words of the example. */
export const unfilled = (value, path = '') => value && typeof value === 'object'
  ? Object.entries(value).flatMap(([k, v]) => unfilled(v, path ? `${path}.${k}` : k))
  : typeof value === 'string' && /REPLACE|\.example\b|example\.com|test_replace|everyday-model-id|strong-model-id/i.test(value) ? [path] : [];

const usd = cents => `US$${(cents / 100).toFixed(2)}`;

function english(s, offer) {
  const prices = offer.plans.map(p => `${p.name}: ${usd(p.priceCents)} a month`);
  const address = s.address ?? `Given without delay to anybody who asks at ${s.email}.`, phone = s.phone ?? `Given without delay to anybody who asks at ${s.email}.`;
  return {
    terms: ['Terms of service', [
      ['1. Who we are', `${s.name} is run by ${s.operator}, ${s.country} (“we”). You reach us at ${s.email}. These terms apply between you and us when you use the service.`],
      ['2. Who may use it', 'You must be at least 18 years old. If you use the service for a company, you must be allowed to accept these terms for it.',
        'Give an email address that is yours, keep your password to yourself, and tell us if somebody else may have used your account.'],
      ['3. Answers come from AI', 'You write with a computer program, not with a person. AI can be wrong, out of date or incomplete, even when it sounds certain and even when the app shows a check or a source.',
        'Check facts yourself before you rely on them. The answers are not medical, legal, tax, financial or other professional advice. Do not use them as the only basis for decisions about people.'],
      ['4. Your content', 'What you write and upload stays yours, and as far as the law allows, so do the answers. We use your content only to run the service for you. We do not train AI with it and do not sell it.',
        'You must have the right to use what you upload. Others may get similar answers to similar questions.'],
      ['5. What is not allowed', ['breaking the law or the rights of others', 'sexual content about minors, threats, harassment, fraud, malware or help with weapons', 'pretending that a person wrote an answer in order to deceive others',
        'getting around limits, opening many accounts for the free trial, attacking or overloading the service', 'selling access to the service, or using answers to train an AI that competes with the providers of the models',
        'anything that the usage policies of the providers named in our privacy policy forbid'], 'If you break these rules we may stop your account. Unless it is urgent or the law forbids it, we tell you first and give you time to put it right.'],
      ...(offer.plans.length ? [['6. Prices and credit', prices, 'Prices are in US dollars and include the taxes that we have to pay on them. Your bank may add fees of its own.',
        'Each payment brings the credit that is shown beside the plan before you pay. Credit pays the actual cost of the AI you use. When it is used up, the AI stops; you never owe more. Credit cannot be sold, passed on or changed into money, except as section 8 says.',
        'A plan is paid at once and then every month until you cancel. If a price for you rises, we tell you by email at least 30 days before, and you can cancel until then.'],
      ['7. Cancelling', 'You can cancel at any time in the app under “Plan”, then “Manage or cancel”. No further payment is then taken. Your plan runs until the end of the month that is paid, and credit that is left stays usable after that.',
        'Deleting your account does not cancel the payments. Cancel first. Credit that is left is lost when you delete the account.'],
      ['8. Refunds', `Write to ${s.email} within ${s.refundDays} days after a payment and we give back the share of it whose credit you have not used. Credit that you have used is not refunded, because we have paid the providers of the AI for it.`,
        `If the law of your country gives you more, it stays yours. In the EU and the United Kingdom you can withdraw from a purchase within 14 days without a reason, by email to ${s.email}. You ask us to begin at once, so you then pay for what you have used until that moment.`,
        'If a fault of ours keeps you from using what you paid for, tell us, and we repair it or give the money back.']] : []),
      ['9. Changes and end of the service', 'We may change models and functions, for example when a provider stops a model. We do not promise that the service always works. Keep your own copy of what matters to you; you can export everything under “Account”.',
        'If we end the service, we tell you by email at least 30 days before and pay back credit that is left.', 'If we change these terms to your disadvantage, we tell you at least 30 days before. If you do not agree, you can cancel and delete your account until then.'],
      ['10. Liability', 'We are fully liable for harm that we cause on purpose or by gross negligence, for harm to life and health, and wherever the law does not allow a limit.',
        'For harm that we cause by slight negligence, we are liable up to the amount you paid us in the 12 months before it.'],
      ['11. Law', `The law of ${s.country} applies. If you are a consumer, you keep the protection of the law of the country where you live, and you can go to the courts there.`,
        'If one part of these terms is not valid, the rest stays valid.']]],
    privacy: ['Privacy policy', [
      ['Who is responsible', `${s.operator}, ${s.country}. For everything about your data: ${s.email}.`],
      ['What we store', ['your email address and a scrambled form of your password, from which it cannot be read', 'your chats, files, reports, notes, skills, projects, tasks and pictures', 'how much AI you used, when, with which model and what it cost',
        'which payments came from you, with their amounts and the customer number of the payment service. We never see your card', 'when you accepted which version of the terms'],
        'Your network address is used for some minutes, up to a day, to slow down people who guess passwords or open many accounts. It is kept in memory only, not stored.'],
      ['Why', 'To run the service you asked for (contract), to keep records that tax and accounting law asks for (legal duty), and to protect the service from abuse (legitimate interest). No advertising, no analysis of your behaviour, no sale of data, no training of AI with your content.'],
      ['Who else gets data', 'When you use a function, what it needs is sent to the company that does it:', s.providers.map(p => `${p.name} (${p.country}): ${p.does}`),
        `The server is in ${s.serverCountry}. Some of these companies are in countries whose data protection differs from yours. By using a function you ask us to send what it needs there.`,
        'For a cloud model that is the chat so far, your saved notes and the passages of your files that fit the question. Your email address is not sent to it. We give data to authorities only if the law forces us to.'],
      ['How long', 'Until you delete it. You can delete single chats, files and notes at any time, and your whole account under “Account”. It is then gone from the database within minutes. A temporary chat is deleted after a day at the latest.',
        `Backups are kept for ${s.backupDays} days, so deleted content can remain in them that long. The records of payments and of used credit stay as long as tax and accounting law asks, without your email address and without content.`],
      ['Cookies', 'One cookie that keeps you signed in, for 30 days at most. The browser also remembers settings such as the language. Nothing follows you to other sites, so there is no cookie banner.'],
      ['Your rights', 'You can see and export your data under “Account”, correct it, and delete it. You can also ask us for that, object to a use, or ask us to limit it. We answer within a month.', 'You can complain to the data protection authority of the place where you live.'],
      ['Children', 'The service is not for people under 18. If you learn that a child has an account, tell us and we delete it.'],
      ['Changes', 'If we change this policy in a way that matters to you, the app tells you before it applies.']]],
    seller: ['Seller', [
      ['Legal notice under the Japanese Act on Specified Commercial Transactions'],
      ['Seller', s.operator], ...(s.representative ? [['Person responsible', s.representative]] : []), ['Address', address], ['Telephone', phone], ['Email', s.email],
      ...(offer.plans.length ? [['Prices', [...prices, ...(offer.topUp ? [`Extra credit for subscribers: ${usd(offer.topUp.priceCents)}, paid once`] : [])], 'Taxes are included.'],
        ['Other costs', 'Your internet connection, and fees of your bank for payments in US dollars.'], ['How to pay', 'By card and the other ways shown on the payment page of Stripe.'],
        ['When you pay', 'A plan: at once, then every month on the same day until you cancel. Extra credit: once.'], ['When you get it', 'As soon as the payment is confirmed, normally within a minute.'],
        ['Cancelling and refunds', `Cancel at any time in the app under “Plan”, before the next payment. Within ${s.refundDays} days after a payment we refund the share whose credit is not used. Used credit is not refunded, except where the law gives you that right.`]] : []),
      ['What you need', 'A current version of Chrome, Edge, Firefox or Safari and an internet connection.']]],
  };
}

function japanese(s, offer) {
  const prices = offer.plans.map(p => `${p.name}：月額 ${usd(p.priceCents)}`);
  const ask = `ご請求があれば遅滞なくお知らせします。${s.email} へご連絡ください。`;
  return {
    terms: ['利用規約', [
      ['1. 運営者', `${s.name}は、${s.operator}（${s.country}。以下「当方」）が運営します。連絡先は ${s.email} です。この規約は、本サービスの利用について、お客様と当方の間に適用されます。`],
      ['2. 利用できる方', '18歳以上の方に限ります。会社などのために使う場合は、その会社に代わって同意する権限が必要です。', 'ご自身のメールアドレスを登録し、パスワードを他人に教えないでください。他人に使われた疑いがあるときは、ご連絡ください。'],
      ['3. 回答はAIが書きます', 'お客様の相手は人ではなく、コンピューターのプログラムです。AIは、自信がありそうに見えても、また確認や出典が表示されていても、間違い、古い情報、抜けを含むことがあります。',
        '事実は、頼りにする前にご自身で確かめてください。回答は、医療・法律・税務・金融などの専門的な助言ではありません。人に関する決定を、回答だけにもとづいて行わないでください。'],
      ['4. お客様の内容', 'お客様が書いたもの、入れたファイルの権利は、お客様のものです。回答の権利も、法律が認める範囲でお客様のものです。当方は、サービスを提供するためだけに使います。AIの学習には使わず、販売もしません。',
        '使う権利のあるものだけを入れてください。似た質問をした他の方に、似た回答が出ることがあります。'],
      ['5. 禁止すること', ['法律に違反すること、他人の権利を侵すこと', '未成年者に関する性的な内容、脅迫、嫌がらせ、詐欺、不正なプログラム、武器に関する手助け', '人をだます目的で、回答を人が書いたように見せること', '制限を避けること、無料のお試しのために多数のアカウントを作ること、サービスを攻撃したり過度な負担をかけたりすること',
        '本サービスの利用権を販売すること、回答をモデル提供元と競合するAIの学習に使うこと', 'プライバシーポリシーに記載した提供元の利用方針が禁止していること'],
        '違反があった場合、アカウントを停止することがあります。緊急の場合や法律が禁じる場合を除き、事前に知らせ、直す時間を設けます。'],
      ...(offer.plans.length ? [['6. 料金とクレジット', prices, '料金は米ドルで、当方が納める税を含みます。お客様の銀行やカード会社が、別に手数料を加えることがあります。',
        '支払いごとに、支払い前にプランの横へ表示した額のクレジットが付きます。クレジットは、使ったAIの実際の費用に充てます。使い切るとAIは止まり、それ以上の請求はありません。クレジットは、8に定める場合を除き、売ること、譲ること、お金に換えることができません。',
        'プランの料金は、申込み時に支払い、その後は解約するまで毎月支払います。お客様の料金を上げるときは、30日以上前にメールで知らせます。それまでに解約できます。'],
      ['7. 解約', 'アプリの「プラン」にある「契約の確認・解約」から、いつでも解約できます。解約後は、次の支払いはありません。支払い済みの1か月が終わるまでプランを使え、残ったクレジットはその後も使えます。',
        'アカウントを削除しても、支払いは止まりません。先に解約してください。アカウントを削除すると、残ったクレジットは失われます。'],
      ['8. 返金', `支払いから${s.refundDays}日以内に ${s.email} へご連絡いただければ、使っていないクレジットの割合に応じて返金します。使ったクレジットは、すでにAIの提供元へ費用を支払っているため、返金しません。`,
        `お住まいの国の法律がこれより有利な権利を認める場合は、その権利が優先します。EUと英国のお客様は、14日以内であれば理由なく ${s.email} への連絡で購入を撤回できます。お客様はすぐに提供を始めるよう求めているため、それまでに使った分はご負担いただきます。`,
        '当方の不具合のために、支払った内容を使えないときは、ご連絡ください。直すか、返金します。']] : []),
      ['9. 変更と終了', '提供元がモデルを終了した場合などに、モデルや機能を変更することがあります。常に使えることは保証しません。大切なものは、ご自身でも保存してください。「アカウント」からすべて書き出せます。',
        'サービスを終了するときは、30日以上前にメールで知らせ、残ったクレジットを払い戻します。', 'この規約をお客様に不利に変えるときは、30日以上前に知らせます。同意しない場合は、それまでに解約してアカウントを削除できます。'],
      ['10. 責任', '当方の故意または重大な過失による損害、生命や身体への損害、および法律が責任の制限を認めない場合については、当方は責任の全部を負います。', '当方の軽い過失による損害については、その前の12か月間にお客様が当方へ支払った額を上限として責任を負います。'],
      ['11. 法律', `${s.country}の法律を適用します。消費者のお客様は、お住まいの国の法律による保護を失わず、その国の裁判所も利用できます。`, 'この規約の一部が無効でも、残りは有効です。']]],
    privacy: ['プライバシーポリシー', [
      ['責任者', `${s.operator}（${s.country}）。データに関するご連絡は ${s.email} へお願いします。`],
      ['保存するもの', ['メールアドレスと、元に戻せない形に変えたパスワード', 'チャット、ファイル、レポート、記憶のメモ、スキル、プロジェクト、予定、画像', '使ったAIの量、日時、モデル、費用', 'お客様の支払いと金額、決済サービスのお客様番号。カード番号は当方には届きません', 'どの版の規約に、いつ同意したか'],
        'ネットワークのアドレスは、パスワードを推測する人や、多数のアカウントを作る人を防ぐために、数分から最長1日使います。メモリーに置くだけで、保存はしません。'],
      ['目的', 'お客様が求めたサービスの提供（契約）、税務・会計の法律が求める記録（法律上の義務）、不正利用の防止（正当な利益）のためです。広告、行動の分析、データの販売、お客様の内容を使ったAIの学習は行いません。'],
      ['データを受け取る会社', '機能を使うと、その機能に必要なものが、次の会社へ送られます。', s.providers.map(p => `${p.name}（${p.country}）：${p.doesJa}`),
        `サーバーは${s.serverCountry}にあります。お住まいの国とデータ保護の制度が異なる国の会社も含まれます。機能を使うことで、必要なものをそこへ送ることを当方に求めることになります。`,
        'クラウドのモデルには、それまでのチャット、保存したメモ、質問に合うファイルの部分を送ります。メールアドレスは送りません。公的機関には、法律上の義務がある場合だけ提供します。'],
      ['保存する期間', 'お客様が削除するまでです。チャット、ファイル、メモは1つずついつでも、アカウント全体は「アカウント」から削除できます。数分以内にデータベースから消えます。一時チャットは、遅くとも1日後に消えます。',
        `バックアップは${s.backupDays}日間保管するため、削除した内容がその間残ることがあります。支払いと使ったクレジットの記録は、メールアドレスや内容を含まない形で、税務・会計の法律が求める期間保管します。`],
      ['Cookie', 'ログインを続けるためのCookieを1つ、最長30日使います。ブラウザーは、言語などの設定も覚えます。ほかのサイトでお客様を追跡するものはありません。'],
      ['お客様の権利', '「アカウント」からデータの確認、書き出し、訂正、削除ができます。当方に求めることもできます。利用への反対や制限を求めることもできます。1か月以内にお答えします。', 'お住まいの地域のデータ保護機関に申し立てることもできます。'],
      ['お子様', '18歳未満の方は利用できません。お子様のアカウントに気づいたときは、ご連絡ください。削除します。'],
      ['変更', 'お客様に大切な変更をするときは、適用の前にアプリで知らせます。']]],
    seller: ['特定商取引法に基づく表記', [
      ['販売業者', s.operator], ...(s.representative ? [['運営責任者', s.representative]] : []), ['所在地', s.address ?? ask], ['電話番号', s.phone ?? ask], ['メールアドレス', s.email],
      ...(offer.plans.length ? [['販売価格', [...prices, ...(offer.topUp ? [`契約中の方の追加クレジット：${usd(offer.topUp.priceCents)}（1回払い）`] : [])], '税を含みます。'],
        ['価格以外の費用', 'インターネットの通信料と、米ドルの支払いに対するカード会社などの手数料。'], ['支払方法', 'クレジットカードと、Stripeの支払いページに表示される方法。'],
        ['支払時期', 'プランは申込み時、その後は解約するまで毎月同じ日。追加クレジットは1回だけです。'], ['提供時期', '支払いの確認後すぐ。通常は1分以内です。'],
        ['解約と返金', `アプリの「プラン」から、次の支払いの前にいつでも解約できます。支払いから${s.refundDays}日以内は、使っていないクレジットの割合に応じて返金します。使ったクレジットは、法律が認める場合を除き返金しません。`]] : []),
      ['動作環境', 'Chrome、Edge、Firefox、Safariの現在の版と、インターネット接続。']]],
  };
}

/** The pages by address, ready to be sent. offer: {plans: [{name, priceCents}], topUp}. They name the language in the address, so that a link always shows the same. */
export function legalPages(settings, offer) {
  const service = serviceSettings(settings), pages = new Map();
  if (!service) return pages;
  const contact = `<a href="mailto:${escape(service.email)}">${escape(service.email)}</a>`;
  const line = v => escape(v).replaceAll(escape(service.email), contact);
  for (const [lang, all] of [['en', english(service, offer)], ['ja', japanese(service, offer)]]) for (const name of PAGES) {
    const [title, sections] = all[name], other = lang === 'en' ? 'ja' : 'en';
    const path = (page, l) => l === 'ja' ? `/${page}/ja` : `/${page}`;
    const body = sections.map(([heading, ...parts]) => `<h2>${escape(heading)}</h2>\n${parts.map(p => Array.isArray(p) ? `<ul>${p.map(i => `<li>${line(i)}</li>`).join('')}</ul>` : `<p>${line(p)}</p>`).join('\n')}`).join('\n');
    pages.set(path(name, lang), `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} – ${escape(service.name)}</title>
<link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/styles.css"></head>
<body><main class="legal">
<nav><a href="/">${escape(service.name)}</a> ${PAGES.map(page => `<a href="${path(page, lang)}"${page === name ? ' aria-current="page"' : ''}>${escape(all[page][0])}</a>`).join(' ')} <a href="${path(name, other)}" lang="${other}" hreflang="${other}">${other === 'ja' ? '日本語' : 'English'}</a></nav>
<h1>${escape(title)}</h1>
<p class="hint">${lang === 'ja' ? `${escape(service.termsDate)} から有効` : `In force from ${escape(service.termsDate)}`}</p>
${body}
</main></body></html>
`);
  }
  return pages;
}
