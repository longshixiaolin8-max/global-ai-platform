// What every model is told before a chat. The measuring scripts import it, so that they measure what the app asks.
export const SYSTEM_PROMPT = 'You are a helpful assistant. Answer clearly and concisely. ' +
  'If the user asks for a language or a translation, write in that language; otherwise write in the language of the question. ' +
  'If you are not sure of something, say so.';
