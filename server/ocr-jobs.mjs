// Reads scanned pages in the background, one file at a time. The file is kept in the database until all its
// pages are done, so a restart continues where it stopped; then it is deleted and only the text stays.
import {isPicture, ocrLanguages, readPictures} from './ocr.mjs';
import {tx} from './db.mjs';

const MAX_WAITING_PER_USER = 10;

export class OcrJobs {
  #db; #knowledge; #onText; #log; #read; #languages;
  #current = null; // {documentId, controller, finished}
  #stopped = false;

  /** onText: called after each page with text. read and languages can be replaced in tests. */
  constructor({db, knowledge, onText = () => {}, log = console.error, read = readPictures, languages = ocrLanguages}) {
    this.#db = db; this.#knowledge = knowledge; this.#onText = onText; this.#log = log; this.#read = read; this.#languages = languages;
  }

  /** Whether scanned pages can be read at all. */
  get available() { return this.#languages().length > 0; }

  full(userId) {
    return this.#db.prepare(`SELECT COUNT(*) AS n FROM scans s JOIN documents d ON d.id=s.document_id
      WHERE d.user_id=? AND s.file IS NOT NULL`).get(userId).n >= MAX_WAITING_PER_USER;
  }

  /** Call inside the transaction that stores the document. pages: numbers of the pages without text. */
  add(documentId, bytes, pages) {
    this.#db.prepare('INSERT INTO scans (document_id,file,waiting,total) VALUES (?,?,?,?)')
      .run(documentId, bytes, JSON.stringify(pages), pages.length);
  }

  start() {
    if (this.#current || this.#stopped || !this.available) return;
    const next = this.#db.prepare('SELECT document_id AS documentId, file, waiting FROM scans WHERE file IS NOT NULL ORDER BY rowid LIMIT 1').get();
    if (!next) return;
    const controller = new AbortController();
    const finished = this.#run(next, controller.signal).catch(error => { if (!controller.signal.aborted) this.#log(error); return true; })
      .then(failed => {
        this.#current = null;
        // An unexpected failure must not repeat forever.
        if (failed && !controller.signal.aborted) this.#finish(next.documentId);
        this.start();
      });
    this.#current = {documentId: next.documentId, controller, finished};
  }

  async #run({documentId, file, waiting}, signal) {
    const bytes = Buffer.from(file.buffer, file.byteOffset, file.length);
    let pages = JSON.parse(waiting);
    const pictureOnly = isPicture(bytes);
    while (pages.length) {
      for await (const {page, text} of this.#read(bytes, pages, {signal})) {
        signal.throwIfAborted();
        pages = pages.filter(p => p !== page);
        this.#save(documentId, pages, {page: pictureOnly ? null : page, text});
      }
      signal.throwIfAborted();
      // The reader stopped or took too long at the first waiting page: go on with the others.
      if (pages.length) this.#save(documentId, pages = pages.slice(1), {text: ''});
    }
    this.#finish(documentId);
  }

  #save(documentId, pages, {page, text}) {
    const added = tx(this.#db, () => {
      const stored = text ? this.#knowledge.append(documentId, text, page) : false;
      this.#db.prepare('UPDATE scans SET waiting=?, found=found+? WHERE document_id=?').run(JSON.stringify(pages), Number(stored), documentId);
      return stored;
    });
    if (added) this.#onText();
  }

  #finish(documentId) { this.#db.prepare("UPDATE scans SET file=NULL, waiting='[]' WHERE document_id=?").run(documentId); }

  /** documentId -> {total, waiting, found}: scanned pages of the user's files. */
  status(userId) {
    return new Map(this.#db.prepare(`SELECT s.document_id AS id, s.total, json_array_length(s.waiting) AS waiting, s.found
      FROM scans s JOIN documents d ON d.id=s.document_id WHERE d.user_id=?`).all(userId).map(({id, ...counts}) => [id, counts]));
  }

  /** Call after files were deleted: stops reading one that is gone. */
  prune() {
    const {documentId, controller} = this.#current ?? {};
    if (documentId && !this.#db.prepare('SELECT 1 FROM scans WHERE document_id=?').get(documentId)) controller.abort();
  }

  async stop() {
    this.#stopped = true;
    this.#current?.controller.abort();
    await this.#current?.finished;
  }
}
