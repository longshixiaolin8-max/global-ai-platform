// Which language a text is written in, as far as a program can tell for sure. Used to name the language to a
// small model, which otherwise goes on in the language of the chat or of the file (docs/EXPERIMENTS.md).
export const SCRIPT_LANGUAGES = [[/[\p{Script=Hiragana}\p{Script=Katakana}]/u, 'Japanese'], [/\p{Script=Hangul}/u, 'Korean'],
  [/\p{Script=Han}/u, 'Chinese'], [/\p{Script=Thai}/u, 'Thai'], [/\p{Script=Hebrew}/u, 'Hebrew'], [/\p{Script=Greek}/u, 'Greek']];

// Short, frequent words. A word that several languages share counts for each of them.
const WORDS = Object.entries({
  English: 'the and is are was you your my we i it to of for with can could do does did have has how what when where who why which should would will not this that there be in on at an from if',
  German: 'der die das um und ist sind war ich du sie wir ihr mein meine ein eine einen nicht mit zu für auf den dem im von wie was wann wo wer warum welche kann muss soll habe hat es wird bei am zum oder',
  French: 'le la les et est sont je tu vous nous mon ma mes un une des du de pas avec pour dans sur que qui quoi quand où comment pourquoi quel quelle peut dois ce cette il elle au aux ai combien',
  Spanish: 'el la los las y es son yo tú mi mis un una unos de del no con para en por que qué quién cuándo dónde cómo cuál cuánto puedo puedes puede debo hay se me lo su al está cuántos',
  Portuguese: 'o a os as e é são eu você meu minha um uma de do da dos das não com para em no na por que quem quando onde como qual quanto posso pode devo há se me ao está isso',
  Italian: 'il lo la i gli le e è sono io tu mio mia un una di del della non con per in che chi quando dove come perché quale quanto posso può devo si mi al questo cosa nel',
  Dutch: 'de het een en is zijn ik je jij u wij mijn niet met voor op van in wat wie wanneer waar hoe waarom welke kan moet heb heeft er te dat dit aan om',
  Swedish: 'och är jag du vi min mitt en ett inte med för på av i vad vem när var hur varför vilken kan ska måste har det den som att till om',
  Polish: 'i jest są ja ty mój moja nie z do na w o co kto kiedy gdzie jak dlaczego który która mogę można muszę mam ma się to że czy dla od po ile',
  Turkish: 've bir bu ne nasıl nerede kim neden hangi için ile mi mı mu mü ben sen benim var yok değil çok daha kaç zaman olarak da de',
  Indonesian: 'dan yang di ke dari untuk dengan saya anda kamu ini itu apa siapa kapan bagaimana mengapa berapa bisa tidak ada adalah akan pada atau harus',
}).map(([language, words]) => [language, new Set(words.split(' '))]);
const MAX_READ = 2000, MAX_QUESTION = 500;

/** The English name of the language, or null when it is not clear. */
export function languageOf(text) {
  text = text.slice(0, MAX_READ).normalize('NFC');
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  // A Japanese sentence can have few kana among many Chinese characters.
  if (SCRIPT_LANGUAGES[0][0].test(text) && text.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu).length > letters * 0.5) return 'Japanese';
  for (const [script, language] of SCRIPT_LANGUAGES) if ((text.match(new RegExp(script, 'gu'))?.length ?? 0) > letters * 0.2)
    return language === 'Chinese' && !/[的吗嗎么麼们們这這你您哪怎]/.test(text) ? null : language; // Japanese headings have no kana either
  if (/[¿¡]/.test(text)) return 'Spanish';
  if ((text.match(/\p{Script=Latin}/gu)?.length ?? 0) < letters * 0.8) return null;
  const words = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const [best, second] = WORDS.map(([language, known]) => [language, words.filter(w => known.has(w)).length]).sort((a, b) => b[1] - a[1]);
  return best[1] >= 2 && best[1] > second[1] && best[1] >= words.length * 0.12 ? best[0] : null;
}

// Names of languages in many languages: whoever names one may want the answer in it.
const LANGUAGE_NAMES = new Set(), JOINED = [];
const IDS = 'en de fr es pt it nl sv da nb fi pl cs ro hu tr el ru uk id vi hi ja ko zh ar he th fa bn ta ur bg hr sr sk la'.split(' ');
for (const shown of IDS) {
  const names = new Intl.DisplayNames(shown, {type: 'language'});
  for (const id of IDS) {
    const name = names.of(id).normalize('NFC').toLowerCase();
    if (/[\p{Script=Han}\p{Script=Thai}]/u.test(name)) JOINED.push(name); // written without spaces
    else LANGUAGE_NAMES.add(name.split(' ').at(-1));
  }
}
export const isLanguageName = word => LANGUAGE_NAMES.has(word);
/** In languages written without spaces. */
export const withoutLanguageNames = (text, mark) => [...JOINED].sort((a, b) => b.length - a.length).reduce((t, name) => t.replaceAll(name, mark), text).replace(/(?:[英中日法德韩韓俄][语語文])/g, mark);
const namesLanguage = text => (text = text.slice(0, MAX_READ), JOINED.some(name => text.includes(name)) || (text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []).some(word => LANGUAGE_NAMES.has(word)) || /translat|übersetz|tradu|vertal|訳|译/i.test(text));

/**
 * The question for the model, with the language to answer in where that helps: only if the question's language is clear
 * and what came before, the last answer or the passages, is not in it. said: the user's earlier words and notes;
 * whoever has named a language there may have asked for answers in it, so then nothing is added.
 */
export function withLanguage(text, question, before, said = []) {
  if (question.length > MAX_QUESTION) return text;
  // A question with a pasted text in another language has two; which one the answer needs is for the model to see.
  const found = new Set(question.split(/[\n:："“”„«»「」]/).map(languageOf).filter(Boolean));
  const language = found.size === 1 ? languageOf(question) : null;
  return language && before.some(old => old && languageOf(old) !== language) && ![question, ...said].some(namesLanguage) ? `${text}\n\n(Answer in ${language}.)` : text;
}
