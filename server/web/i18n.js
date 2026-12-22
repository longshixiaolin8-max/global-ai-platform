// English text is the key, so a missing translation falls back to readable English.
export const ja = {
  Conversations: 'チャット一覧', Usage: '利用状況', 'Messages used this week': '今週使ったメッセージ数', 'Messages used this month': '今月使ったメッセージ数',
  'Sign in': 'ログイン', 'Create account': 'アカウントを作成', 'Create an account': 'アカウントを作成',
  'I already have an account': 'アカウントをお持ちの方', Email: 'メールアドレス', Password: 'パスワード',
  'At least 12 characters.': '12文字以上で入力してください。',
  'New chat': '新しいチャット', 'New report': '新しいレポート', Reports: 'レポート', Chats: 'チャット',
  'This week': '今週', 'This month': '今月', Files: 'ファイル', Account: 'アカウント', 'Sign out': 'ログアウト',
  Delete: '削除', Close: '閉じる', Model: 'モデル', Send: '送信', Stop: '停止', Copy: 'コピー', Copied: 'コピーしました',
  'Copy failed': 'コピーできませんでした', 'Check again': '再確認', 'Use my files': 'ファイルを使う', 'Ask anything': '何でも聞いてください',
  Message: 'メッセージ', Messages: 'メッセージ一覧', 'Show conversations': 'メニューを表示', 'Close conversations': 'メニューを閉じる',
  'What are you working on?': '今日は何をしますか？', 'Connect a local model': 'ローカルAIを接続してください',
  'Answers come from a model on this computer. Your messages stay here.': '回答はこのパソコン内のAIが作成します。メッセージが外部に送られることはありません。',
  'No model server was found on this computer. Install Ollama, then download a model:': 'このパソコンでAIサーバーが見つかりません。Ollamaをインストールし、モデルをダウンロードしてください。',
  'Thinking…': '考えています…', Answering: '回答中', 'Answer complete': '回答が完了しました', Stopped: '停止しました',
  'Incomplete answer': '途中までの回答', Sources: '出典',
  'The answer cites no source. Passages it was given:': '回答に出典の記載がありません。AIに渡した箇所：',
  'Nothing in your files matched, so this answer does not use them.': '該当する内容がファイルになかったため、この回答では使っていません。',
  'PDF up to 20 MB, and text files such as .txt, .md, .csv or code up to 1 MB. Only the text of a PDF is kept, on this computer.': 'PDF（20MBまで）と、.txt、.md、.csv、コードなどのテキストファイル（1MBまで）。PDFは文字だけを、このパソコンに保存します。',
  'Reading “{0}”…': '「{0}」を読み込んでいます…', 'page {0}': '{0}ページ',
  'added, but {0} of {1} pages have no readable text, so they will not be used.': '追加しましたが、{1}ページ中{0}ページは文字を読み取れなかったため使われません。',
  'No files yet. Add some, then ask questions about them.': 'ファイルはまだありません。追加すると、内容について質問できます。',
  'Add files': 'ファイルを追加', 'Choose files': 'ファイルを選択',
  'Export chats, files and reports': 'チャット・ファイル・レポートを書き出す', 'Delete account': 'アカウントを削除',
  'Permanently deletes your account, chats, files and reports. Export first if you want a copy.': 'アカウント、チャット、ファイル、レポートを完全に削除します。必要な場合は先に書き出してください。',
  Language: '言語',
  'What should the report cover?': 'レポートの内容', 'Start report': '作成を開始',
  'The report uses all your files. Every sentence is checked against them, and unconfirmed sentences are left out.': '登録したすべてのファイルを使います。一文ずつファイルと照合し、確認できない文は本文に載せません。',
  'Uses 10 messages. You can close this page while it runs.': 'メッセージ10件分を使います。作成中はこの画面を閉じても構いません。',
  'Add files first. Reports are written only from your files.': '先にファイルを追加してください。レポートはファイルの内容だけから作成します。',
  'Planning sections': '構成を考えています', 'Writing “{0}”': '「{0}」を書いています', 'Checking “{0}” against your files': '「{0}」をファイルと照合しています',
  'Section {0} of {1}': '{1}項目中{0}項目め', 'Cancel report': '作成を中止', 'Download (.md)': 'ダウンロード（.md）', 'Try again': 'もう一度作成',
  'Nothing written for this section could be confirmed. See “Left out” below.': 'この項目に書いた内容は確認できませんでした。下の「除外した文」をご覧ください。',
  'Nothing in your files matched this section.': 'この項目に該当する内容がファイルにありませんでした。',
  '{0} sentences confirmed, {1} left out': '確認できた文 {0}件、除外した文 {1}件',
  'Your files may not cover this request. Check that this report answers it.': 'ファイルの内容が依頼に合っていない可能性があります。求めた内容になっているか確認してください。',
  'Left out': '除外した文', 'These sentences were written but could not be confirmed in your files.': 'AIが書いたものの、ファイルで確認できなかった文です。',
  'AI checks can be wrong. Verify important facts in the sources.': 'AIの照合が間違うこともあります。重要な内容は出典で確認してください。',
  '{0} / {1} messages': '{0} / {1} 件', 'Week resets {0}': '週の利用枠は{0}に更新', 'line {0}': '{0}行目', 'lines {0}–{1}': '{0}〜{1}行目',
  'Delete “{0}”? This cannot be undone.': '「{0}」を削除しますか？元に戻せません。', '“{0}” has been deleted.': '「{0}」は削除されています。',
  'You have used all your messages for this week. More are available {0}.': '今週の利用枠を使い切りました。{0}から再び使えます。',
  'You have used all your messages for this month. More are available {0}.': '今月の利用枠を使い切りました。{0}から再び使えます。',
  'Something went wrong. Try again.': '問題が発生しました。もう一度お試しください。',
  'Enter a valid email address.': '正しいメールアドレスを入力してください。',
  'Use a password with at least 12 characters.': 'パスワードは12文字以上にしてください。',
  'An account with this email already exists. Sign in instead.': 'このメールアドレスは登録済みです。ログインしてください。',
  'That email and password do not match an account.': 'メールアドレスまたはパスワードが違います。',
  'Too many attempts. Wait 15 minutes, then try again.': '試行回数が多すぎます。15分待ってからお試しください。',
  'This message is too long for the model. Shorten it and send again.': '文章が長すぎます。短くしてもう一度送信してください。',
  'That model is not running. Start your local model server, then send again.': 'モデルが起動していません。AIサーバーを起動してからお試しください。',
  'The local model stopped before finishing. Nothing was counted. Send again to retry.': 'AIが途中で停止しました。利用枠は減っていません。もう一度お試しください。',
  'The model returned an empty answer. Nothing was counted. Try rephrasing your message.': '回答が空でした。利用枠は減っていません。言い方を変えてお試しください。',
  'The model took too long. Nothing was counted. Try a smaller model.': '時間がかかりすぎました。利用枠は減っていません。小さいモデルをお試しください。',
  'This chat is still answering. Wait for it to finish.': '回答中です。完了するまでお待ちください。',
  'Two requests are already in progress. Wait for one to finish.': 'すでに2件を処理中です。どちらかが終わるまでお待ちください。',
  'Cannot reach the server. Check that it is running, then try again.': 'サーバーに接続できません。起動しているか確認してください。',
  'a file with this name is already here. Delete it first to replace it.': '同じ名前のファイルがあります。置き換えるには先に削除してください。',
  'this file type is not supported. Use text files or PDF.': 'この種類のファイルには対応していません。テキストかPDFをお使いください。',
  'this PDF needs a password. Save a copy without one, then add that.': 'パスワード付きのPDFです。パスワードなしの控えを保存して追加してください。',
  'no text was found in this PDF. Scanned pages are pictures and cannot be read yet.': 'PDFに文字が見つかりません。スキャンしたページは画像のため、まだ読み取れません。',
  'this PDF is damaged or cannot be read.': 'PDFが壊れているか、読み取れません。',
  'this PDF has more than 1,000 pages or too much text. Split it first.': '1,000ページを超えるか文字が多すぎます。分割してください。',
  'reading this PDF took too long. Split it and try again.': 'PDFの読み取りに時間がかかりすぎました。分割してお試しください。',
  'PDF support is not installed. Run “npm install” where the server is, then try again.': 'PDF機能が未導入です。サーバー側で「npm install」を実行してからお試しください。',
  'too many PDFs are being read. Try again in a moment.': '多くのPDFを読み込み中です。少し待ってからお試しください。',
  'this file is empty.': 'ファイルが空です。', 'this file is larger than {0} MB.': 'ファイルが{0}MBを超えています。',
  'your file storage is full. Delete a file first.': '保存容量がいっぱいです。先にファイルを削除してください。',
  'the file name contains characters that are not allowed.': 'ファイル名に使えない文字が含まれています。',
  'That password is not correct.': 'パスワードが違います。',
  'A report is already being written. Wait for it to finish or cancel it.': 'レポートを作成中です。完了を待つか、中止してください。',
  'Nothing the model wrote could be confirmed in your files. Nothing was counted. Try a more specific request or a larger model.': 'AIが書いた内容をファイルで確認できませんでした。利用枠は減っていません。依頼を具体的にするか、大きいモデルをお試しください。',
  'The server stopped while this report was being written. Nothing was counted.': '作成中にサーバーが停止しました。利用枠は減っていません。',
  'You cancelled this report. Nothing was counted.': '作成を中止しました。利用枠は減っていません。',
};

const stored = localStorage.getItem('language');
export const language = stored ?? (navigator.language?.startsWith('ja') ? 'ja' : 'en');
export const t = (text, ...values) =>
  ((language === 'ja' && ja[text]) || text).replace(/\{(\d)\}/g, (_, i) => values[i]);
export function setLanguage(value) { localStorage.setItem('language', value); location.reload(); }

/** Translates the static page: text, plus the attributes people read or hear. */
export function translatePage() {
  document.documentElement.lang = language;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, text = node.data.trim().replace(/\s+/g, ' ');
    if (text) node.data = node.data.replace(node.data.trim(), t(text));
  }
  for (const attribute of ['aria-label', 'placeholder'])
    for (const node of document.querySelectorAll(`[${attribute}]`)) node.setAttribute(attribute, t(node.getAttribute(attribute)));
}
