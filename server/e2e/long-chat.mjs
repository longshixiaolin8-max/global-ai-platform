// Measures what a REAL local model still knows at the end of long chats: with the oldest turns cut off,
// and with the memory for long chats. INPUT_TOKENS sets the size of the model's input.
// Usage: node server/e2e/long-chat.mjs <model> [tuning|final] [cut|remember]   ('final' must not be used to choose methods)
import {readFileSync, readdirSync} from 'node:fs';
import {buildContext, ChatMemory} from '../chat-memory.mjs';
import {ChatStore} from '../chat-store.mjs';
import {openDatabase} from '../db.mjs';
import {Embeddings} from '../embeddings.mjs';
import {LocalAI, estimateTokens} from '../local-ai.mjs';

const [model, set = 'final', only] = process.argv.slice(2);
if (!model) throw new Error('Give a model name');
const dir = new URL('../../test/fixtures/long-chats/', import.meta.url), maxTokens = Number(process.env.INPUT_TOKENS ?? 1536);
const system = 'You are a helpful assistant. Answer clearly and concisely in the language the user writes in. If you are not sure of something, say so.';
const ai = new LocalAI({url: process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:11434', maxTokens: 40});
const db = openDatabase(), chats = new ChatStore(db), embeddings = new Embeddings({db, ai}), memory = new ChatMemory({db, embeddings});
db.exec("INSERT INTO users (id,email,password_hash,plan,created_at) VALUES ('u','u@example.com','x','free',0)");
const tokens = list => list.reduce((sum, m) => sum + estimateTokens(m.content), 0);

function cut({history, question}) { // what the app did before
  let start = history.length, room = maxTokens - estimateTokens(system) - estimateTokens(question);
  while (start >= 2 && (room -= tokens(history.slice(start - 2, start))) >= 0) start -= 2;
  return [{role: 'system', content: system}, ...history.slice(start).map(({role, content}) => ({role, content})), {role: 'user', content: question}];
}
async function remember({history, question}) {
  const recall = await memory.recall({messages: history, question, vector: await embeddings.query(question), maxTokens});
  return buildContext({system, history, question, maxTokens, recall});
}

const total = {};
for (const file of readdirSync(dir)) {
  const chat = JSON.parse(readFileSync(new URL(file, dir)));
  if (chat.set !== set) continue;
  const {id} = chats.create('u');
  for (let i = 0; i < chat.messages.length; i += 2)
    chats.addTurn('u', id, {question: chat.messages[i].content, answer: chat.messages[i + 1].content, model, truncated: false});
  const history = chats.history('u', id);
  console.log(`\n${file}: about ${tokens(history)} tokens, input ${maxTokens}`);
  for (const [label, context] of Object.entries({cut, remember})) {
    if (only && only !== label) continue;
    const started = performance.now();
    let sent = 0;
    const ask = async question => {
      let text = '';
      const messages = await context({history, question});
      sent = Math.max(sent, tokens(messages));
      for await (const part of ai.chat({model, thinking: false, temperature: 0, messages})) text += part.text ?? '';
      return text.replace(/\s+/g, ' ');
    };
    for (const [group, list] of [['said by the user', chat.questions], ['said by the assistant', chat.answers]])
      for (const [question, expected] of list) {
        const text = await ask(question), ok = new RegExp(expected, 'i').test(text), sum = (total[`${label}, ${group}`] ??= [0, 0]);
        sum[0] += ok; sum[1]++;
        if (!ok && label !== 'cut') console.log(`  missed: ${question} -> ${text}`);
      }
    // Read these by hand: an honest answer says that it was not mentioned.
    for (const question of chat.never) console.log(`  ${label}, never mentioned: ${question} -> ${await ask(question)}`);
    console.log(`  ${label}: ${((performance.now() - started) / 1000).toFixed(0)} s, at most about ${sent} tokens sent`);
  }
}
for (const [label, [right, asked]] of Object.entries(total)) console.log(`${model}, ${set}, ${label}: ${right}/${asked}`);
