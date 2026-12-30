// Messages that no file and no web page can help with: thanks, greetings, and "shorter, please" about the last answer. A search for them
// takes seconds and is paid from the customer's credit. A search too many costs a little, one that is missing costs the answer, so only
// a message counts that consists of nothing but the phrases below. "OK" is not among them: it can be the reply to an offer to look. Nor is the Danish "tak", which is "yes" in Polish.
import {isLanguageName, withoutLanguageNames} from './languages.mjs';

const MAX_LENGTH = 80;
const any = phrases => phrases.trim().split(/\s*\|\s*/).join('|');

const TALK = any(`thanks|thank you|thank u|thx|many thanks|hello|hi|hi there|hey|good morning|good afternoon|good evening|good night|goodbye|bye
  |gracias|muchas gracias|mil gracias|hola|buenos días|buenas tardes|buenas noches|adiós
  |merci|merci beaucoup|bonjour|bonsoir|salut|au revoir|danke|danke schön|danke sehr|vielen dank|hallo|guten morgen|guten tag|guten abend|tschüss
  |obrigado|obrigada|muito obrigado|muito obrigada|olá|bom dia|boa tarde|boa noite|grazie|grazie mille|ciao|buongiorno|buonasera|arrivederci
  |dank je|dank je wel|dank u|dank u wel|bedankt|hartelijk dank|goedemorgen|tack|tack så mycket|hej|mange tak|takk|tusen takk|kiitos
  |dziękuję|dzięki|cześć|dzień dobry|teşekkürler|teşekkür ederim|sağ ol|merhaba|terima kasih|makasih|halo|selamat pagi|cảm ơn|cảm ơn bạn|xin chào
  |спасибо|спасибо большое|большое спасибо|привет|здравствуйте|дякую|привіт|شكرا|شكرا جزيلا|مرحبا|السلام عليكم|धन्यवाद|शुक्रिया|नमस्ते
  |감사합니다|고맙습니다|고마워|고마워요|안녕하세요|안녕`);
const TALK_JOINED = any('ありがとうございました|ありがとうございます|ありがとう|どうもありがとう|助かりました|こんにちは|こんばんは|おはようございます|おはよう|さようなら|おやすみなさい|谢谢你|谢谢您|谢谢|多谢|謝謝你|謝謝您|謝謝|多謝|你好|您好|早上好|再见|再見|ขอบคุณครับ|ขอบคุณค่ะ|ขอบคุณ|สวัสดีครับ|สวัสดีค่ะ|สวัสดี');
/** What may stand beside those, but says nothing alone. */
const BESIDE = any(`ok|okay|great|perfect|nice|cool|awesome|wonderful|excellent|super|a lot|so much|very much|again|for your help|for the help|that helps|that helped|vale|genial|perfecto|parfait|super|perfekt|toll
  |ottimo|perfetto|perfeito|ótimo|хорошо|отлично`);
const BESIDE_JOINED = any('とても|本当に|大変|どうも|なるほど|了解です|好的|太好了');
const piece = (spaced, joined) => `(?:(?:${spaced})(?![\\p{L}\\p{M}])|(?:${joined}))\\s*`;
const HAS_TALK = new RegExp(`^(?:${piece(BESIDE, BESIDE_JOINED)})*${piece(TALK, TALK_JOINED)}(?:${piece(`${TALK}|${BESIDE}`, `${TALK_JOINED}|${BESIDE_JOINED}`)})*$`, 'u');

// "@" stands for the name of a language. "This" is left out on purpose: it can be a file that was just added.
const IT = '(?:it|that|the answer|your answer)', PLEASE = {
  before: '(?:(?:please|now|and|can you|could you|por favor|bitte|и) )*',
  after: '(?: (?:please|thanks|thank you|por favor|gracias|s\'il te plaît|s\'il vous plaît|svp|stp|merci|bitte|danke|per favore|grazie|obrigado|obrigada|alstublieft|graag|пожалуйста))*'};
const AGAIN = new RegExp(`^${PLEASE.before}(?:${[
  `(?:make ${IT} )?(?:(?:a )?(?:bit|little|lot|much) )?(?:shorter|simpler|friendlier|more formal|less formal|more polite)`, `(?:shorten|simplify|rephrase) ${IT}`,
  `(?:(?:translate|write|say|rewrite) ${IT} |(?:the )?same )?(?:in|into) @`, `translate ${IT} to @`, '@ please',
  '(?:hazlo )?(?:un poco )?m[aá]s (?:corto|breve|sencillo|simple|formal)', '(?:trad[uú]celo )?(?:en|al) @',
  '(?:un peu )?plus (?:court|simple|formel)', '(?:traduis-(?:le|la) )?en @',
  '(?:mach es |mache es )?(?:etwas )?(?:kürzer|einfacher|formeller|förmlicher)', 'auf @', '(?:übersetze? es )?ins @',
  '(?:um pouco )?mais (?:curto|breve|simples|formal)', 'em @', '(?:traduz|traduza) para (?:o )?@',
  '(?:un po\' )?più (?:corto|breve|semplice|formale)', '(?:traducilo )?in @',
  '(?:iets )?(?:korter|eenvoudiger|formeler)', '(?:vertaal het naar|in) het @',
  '(?:короче|покороче|проще|попроще)', '(?:переведи |переведите )?на @', 'по-\\p{L}+ски',
  '더 (?:짧게|간단하게|정중하게|공손하게)(?: 해 ?(?:줘|주세요))?', '@로(?: (?:번역)?해 ?(?:줘|주세요))?',
  '(?:もっと|もう少し|少し)?(?:短く|簡単に|簡潔に|丁寧に)(?:して|書いて|直して|お願いします)(?:ください)?', '@(?:で|に(?:して|訳して|翻訳して))(?:書いて|お願いします)?(?:ください)?',
  '[请請]?(?:再|更)?(?:短|简短|簡短|简单|簡單|正式)(?:一?[点點])', '[请請]?(?:用|(?:翻)?[译譯]成|翻[译譯]成|改成)@(?:说|說|写|寫|回答)?',
].join('|')})${PLEASE.after}$`, 'u');

/**
 * 'talk' for thanks and greetings, 'again' if only the last answer is wanted in other words, or null: then it has to be searched.
 * last: the answer before, if there is one. After a question of the model even "thanks" can mean yes.
 */
export function needsNoSearch(content, last = '') {
  if (content.length > MAX_LENGTH || /[?？؟]/.test(last.slice(-300)) || /[?？؟]/.test(content)) return null;
  const text = content.normalize('NFKC').toLowerCase().replaceAll('’', "'").replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f.,!¡;:~…。、·〜ー-]+(?=\s|$)|[,.!¡。、\p{Extended_Pictographic}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (HAS_TALK.test(text)) return 'talk';
  if (!last) return null;
  const named = withoutLanguageNames(text.split(' ').map(word => isLanguageName(word) || isLanguageName(word.replace(/e$/, '')) ? '@' : word.endsWith('로') && isLanguageName(word.slice(0, -1)) ? '@로' : word).join(' '), '@');
  return AGAIN.test(named) ? 'again' : null;
}
