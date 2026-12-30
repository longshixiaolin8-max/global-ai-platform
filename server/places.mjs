/** Lets only some run at the same time. take() resolves to false when too many are waiting already; who got true calls free(). */
export function places(running, waiting) {
  const queue = [];
  let busy = 0;
  return {
    async take() {
      if (busy < running) { busy++; return true; }
      if (queue.length >= waiting) return false;
      await new Promise(resolve => queue.push(resolve)); // the one that ends hands over its place
      return true;
    },
    free() {
      const next = queue.shift();
      if (next) next(); else busy--;
    },
  };
}
