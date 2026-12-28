// What a stopped cloud answer costs is only told at its end, and no provider's documents were found to say what a closed connection
// costs. So the customer's answer stops at once, while the app reads on unseen until the provider reports the real use.

/** The parts of `reply` until `signal` stops them. `onRest` then gets a promise, which never fails, of how the reply ended: {end, error}. */
export async function* untilStopped(reply, signal, onRest) {
  const parts = reply[Symbol.asyncIterator]();
  let stop, next, open = true;
  const stopped = new Promise((_, reject) => { stop = () => reject(signal.reason); });
  stopped.catch(() => {});
  signal.addEventListener('abort', stop, {once: true});
  if (signal.aborted) stop();
  try {
    while (open) {
      next = parts.next();
      const {done, value} = await Promise.race([next, stopped]);
      if (done) open = false;
      else yield value;
    }
  } catch (error) {
    open = false;
    if (signal.aborted) onRest(toEnd(parts, next));
    throw error;
  } finally {
    signal.removeEventListener('abort', stop);
    if (open) await parts.return();
  }
}

async function toEnd(parts, next) {
  let end = null;
  try {
    for (;; next = parts.next()) {
      const {done, value} = await next;
      if (done) return {end, error: null};
      if (value.done) end = value;
    }
  } catch (error) { return {end, error}; }
}
