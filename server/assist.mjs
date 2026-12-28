// Help for people who do not want to write prompts: the model asks for what is missing, or names
// a skill the user described. The user sees and approves the result before anything uses it.
import {createCaller, detectLanguage} from './report.mjs';

const MAX_QUESTIONS = 3, MAX_OPTIONS = 4;
const TEXT = {type: 'string'};
const object = properties => ({type: 'object', additionalProperties: false, required: Object.keys(properties), properties});
// Ollama 0.40 made models write the fields in alphabetical order, so the question must sort before its replies.
const QUESTIONS = object({questions: {type: 'array', maxItems: MAX_QUESTIONS, items: object({question: TEXT, replies: {type: 'array', minItems: 2, maxItems: MAX_OPTIONS, items: TEXT}})}});
const SKILL = object({description: TEXT, name: TEXT});
const clean = text => text.replace(/\s+/g, ' ').trim();
const ANSWER_TOKENS = 400, PROMPT_BYTES = 2500; // the longest answer; the longest instructions with their format
/** What the calls for one request can cost together: its language, then the answer, which is asked for again if its format is broken. */
export const assistLimit = (maxCost, requestBytes) => {
  const call = maxTokens => maxCost([{content: 'x'.repeat(requestBytes + PROMPT_BYTES)}], maxTokens);
  return call(16) + 2 * call(ANSWER_TOKENS);
};
const isText = value => typeof value === 'string' && value.trim() !== '';

/** Up to three questions with answers to pick from. notes: what the user has already told (memories.mjs). */
export async function askBack({ai, model, signal, request, notes = []}) {
  const caller = createCaller(ai, model, signal), language = await detectLanguage(caller, request);
  // Without the example, models put more questions where the answers belong.
  const {questions} = await caller.json(`A person asks for this:\n<request>\n${request}\n</request>\n` +
    (notes.length ? `\nAlready known about the person:\n${notes.map(n => `- ${n}`).join('\n')}\n` : '') +
    `\nBefore the work starts, ask the person up to ${MAX_QUESTIONS} short questions about facts that only this person knows and that ` +
    'change the result most. Begin with what the work cannot be done without, such as what or whom it is about. ' +
    'Do not ask about anything the request already says. ' +
    'With each question give 2 to 4 replies to pick from: a few words each, the way the person would reply.\n' +
    'Example for the request "Help me paint my room": {"question": "How big is the room?", "replies": ["Small bedroom", "Large living room", "One wall only"]}\n' +
    `Write in ${language}.`, QUESTIONS,
  v => Array.isArray(v?.questions) && v.questions.every(q => isText(q?.question) && Array.isArray(q.replies) && q.replies.every(o => typeof o === 'string')), ANSWER_TOKENS);
  const seen = new Set();
  return questions.map(q => ({question: clean(q.question).slice(0, 300),
    options: [...new Set(q.replies.map(clean).filter(o => o && o.length <= 80 && !/[?？]$/.test(o)))].slice(0, MAX_OPTIONS)}))
    .filter(q => !seen.has(q.question) && seen.add(q.question)).slice(0, MAX_QUESTIONS);
}

/**
 * A name and a description for instructions the user wrote. The instructions themselves stay in the user's
 * words: when a model rewrote them, wishes such as opening hours went missing.
 */
export async function describeSkill({ai, model, signal, instructions}) {
  const caller = createCaller(ai, model, signal), language = await detectLanguage(caller, instructions);
  const {name, description} = await caller.json(`Instructions for one kind of task:\n<instructions>\n${instructions}\n</instructions>\n\n` +
    'Fill in a card that helps to recognise this task later.\n' +
    '- description: what the user sends and what to make from it, in one short sentence.\n- name: two to four words.\n' +
    'Example for "Mark my essays, at most 5 comments": {"description": "Mark an essay the user sends.", "name": "Essay marking"}\n' +
    `Write both in ${language}.`, SKILL, v => isText(v?.name) && isText(v.description), 150);
  return {name: clean(name).slice(0, 64), description: clean(description).slice(0, 300)};
}
