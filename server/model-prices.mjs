// Remembers at which prices a customer has used a cloud model, so that nobody finds out afterwards that it has become dearer.
const pricesOf = ({inputUsdPerMillion: input, outputUsdPerMillion: output, longPrompt: long}) =>
  [input, output, long?.inputUsdPerMillion ?? input, long?.outputUsdPerMillion ?? output];

export class ModelPrices {
  #db;
  constructor(db) { this.#db = db; }

  #known(userId, id) {
    const row = this.#db.prepare('SELECT input, output, long_input, long_output FROM model_prices WHERE user_id=? AND model=?').get(userId, id);
    return row && [row.input, row.output, row.long_input, row.long_output];
  }

  #keep(userId, id, prices) {
    this.#db.prepare(`INSERT INTO model_prices (user_id,model,input,output,long_input,long_output) VALUES (?,?,?,?,?,?)
      ON CONFLICT DO UPDATE SET input=excluded.input, output=excluded.output, long_input=excluded.long_input, long_output=excluded.long_output`).run(userId, id, ...prices);
  }

  /** The model is used now. A lower price counts from now on; a higher one only once the customer has read of it. */
  used(userId, id, model) {
    const known = this.#known(userId, id), now = pricesOf(model);
    this.#keep(userId, id, known ? now.map((price, i) => Math.min(price, known[i])) : now);
  }

  /** The customer has read what the model costs now. */
  read(userId, id, model) { if (this.#known(userId, id)) this.#keep(userId, id, pricesOf(model)); }

  /** By how many percent a message can cost more than the customer knows; 0 if nothing is dearer or the model was never used. */
  dearer(userId, id, model) {
    const known = this.#known(userId, id);
    return known ? Math.max(0, ...pricesOf(model).map((price, i) => Math.ceil(100 * (price / known[i] - 1) - 1e-6))) : 0;
  }
}
