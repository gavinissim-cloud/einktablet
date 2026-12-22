// Saving. Everything goes into this browser at once, and into the person's own private part of the
// page's database on claude.ai (page pictures: its files), so it is there on their other devices too.
// Items: {id, kind: "doc"|"page"|"writer"|"ink", updated, ...}. The newer copy of an item wins.
"use strict";

const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const store = {
  local: null, db: null, assets: null, uid: null, dirty: new Map(), busy: new Set(), gone: new WeakSet(), unsent: new Map(), wait: 15000, failed: false, onStatus: () => {},

  openLocal() {
    this.local ||= new Promise((ok) => {
      try {
        const r = indexedDB.open("handwriting", 1);
        r.onupgradeneeded = () => { r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("pictures"); };
        r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null);
      } catch { ok(null); }
    });
    return this.local;
  },
  async tx(name, mode, f) {
    const d = await this.openLocal(); if (!d) return undefined;
    return new Promise((ok) => {
      try { const t = d.transaction(name, mode), r = f(t.objectStore(name)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ok(undefined); } catch { ok(undefined); }
    });
  },
  async localItems() { return (await this.tx("items", "readonly", (s) => s.getAll())) || []; },

  /** Connects to the account's storage. Resolves false when there's none in this view. */
  async connect() {
    const use = (n) => window.claude?.use(n).catch(() => null) ?? null;
    const [user, db, assets] = await Promise.all([use("user"), use("db"), use("assets")]);
    const uid = await user?.id();
    if (!uid || !db) return false;
    Object.assign(this, { db, assets, uid });
    return true;
  },
  ref(item) {
    const own = `data/users/${this.uid}/`;
    return this.db.doc(item.kind === "page" ? `${own}${item.doc}/pages/${item.id}` : own + item.id);
  },
  /** Documents and writers saved in the account. */
  accountItems() { return this.list(`data/users/${this.uid}`); },
  accountPages(docId) { return this.list(`data/users/${this.uid}/${docId}/pages`); },
  /** (`cached`: the account couldn't be asked just now; what is there may be newer.) */
  async list(path) {
    let s = await this.db.collection(path).get();
    for (let k = 0; k < 3 && s.metadata?.fromCache; k++) { await new Promise((r) => setTimeout(r, 1500)); s = await this.db.collection(path).get(); }
    const out = s.docs.map((d) => { const i = structuredClone(d.data()); i.sent = i.updated; return i; }); out.cached = !!s.metadata?.fromCache; return out;
  },

  /** Save an item. `sent` on it is the time of the copy the account has, so that what was made here
   *  while the account couldn't be reached is sent later. */
  save(item) {
    if (this.gone.has(item)) return;
    item.updated = Math.max(Date.now(), (item.updated || 0) + 1);
    this.dirty.set(item.id, item);
    this.onStatus("saving");
    clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 700);
  },
  keepLocal(item) { return this.tx("items", "readwrite", (s) => s.put(structuredClone(item))); },
  async flush() {
    clearTimeout(this.timer);
    const items = [...this.dirty.values()]; this.dirty.clear();
    await Promise.all(items.map((i) => this.keepLocal(i)));
    if (this.db) { const some = async () => { for (let i; (i = items.shift()); ) await this.push(i); }; await Promise.all([some(), some(), some()]); } // not too many writes at once
    if (!this.dirty.size && !this.busy.size) this.onStatus(this.failed ? "local" : this.db ? "saved" : "local");
  },
  /** One write at a time for each item; what changed meanwhile goes in the next one. */
  async push(item) {
    if (this.gone.has(item)) return;
    const soon = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no({ code: "timeout" }), 60000); })]).finally(() => clearTimeout(t)); }; // an answer that never comes mustn't hold up later saves
    if (this.busy.has(item.id)) { this.dirty.set(item.id, item); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 700); return; }
    this.busy.add(item.id);
    try {
      const body = JSON.parse(JSON.stringify(item)); delete body.sent;
      try { await soon(this.ref(item).set(body)); } catch (e) { if (e?.code !== "unavailable") throw e; await new Promise((r) => setTimeout(r, 800 + Math.random() * 800)); await soon(this.ref(item).set(body)); }
      if (this.gone.has(item)) await this.ref(item).delete(); // deleted while it was being saved
      else { this.failed = false; this.wait = 15000; this.unsent.delete(item.id); item.sent = body.updated; await this.keepLocal(item); }
    } catch (e) {
      console.warn("Not saved to the account:", e?.code, e?.message); this.failed = true;
      if (e?.code !== "invalid_argument") { this.unsent.set(item.id, item); clearTimeout(this.again); this.again = setTimeout(() => this.resend(), (this.wait = Math.min(300000, this.wait * 2))); }
    }
    this.busy.delete(item.id);
  },
  /** Tries again, now and then, what the account didn't take. */
  async resend() {
    const items = [...this.unsent.values()]; this.unsent.clear();
    for (const i of items) await this.push(i);
    if (!this.dirty.size) this.onStatus(this.failed ? "local" : "saved");
  },
  async forgetHere(item) {
    this.gone.add(item); this.dirty.delete(item.id); this.unsent.delete(item.id);
    await this.tx("items", "readwrite", (s) => s.delete(item.id)); await this.tx("pictures", "readwrite", (s) => s.delete(item.id));
  },
  async forget(item) {
    await this.forgetHere(item);
    if (this.db) await this.ref(item).delete().catch(() => {});
    if (this.assets && item.asset) await this.assets.delete(item.asset).catch(() => {});
  },

  // Page pictures
  async savePicture(page, blob) {
    await this.tx("pictures", "readwrite", (s) => s.put(blob, page.id));
    this.uploadPicture(page, blob); // reading doesn't wait for it
  },
  async uploadPicture(page, blob) {
    if (!this.assets || page.asset) return;
    const now = (this.sending ||= new WeakMap()); now.set(page, blob);
    try {
      const { id } = await this.assets.upload(blob, { type: "image/jpeg" });
      if (this.gone.has(page) || now.get(page) !== blob) await this.assets.delete(id).catch(() => {}); // deleted, or another picture took its place, meanwhile
      else { page.asset = id; this.save(page); }
    } catch (e) { console.warn("Picture not saved to the account:", e?.code, e?.message); }
    if (now.get(page) === blob) now.delete(page);
  },
  async picture(page) {
    const b = await this.tx("pictures", "readonly", (s) => s.get(page.id));
    if (b) { if (!page.asset && !this.sending?.has(page)) this.uploadPicture(page, b); return b; }
    if (!page.asset) return null;
    try {
      const r = await fetch("/_blob/" + page.asset); if (!r.ok) return null;
      const blob = await r.blob(); this.tx("pictures", "readwrite", (s) => s.put(blob, page.id)); return blob;
    } catch { return null; }
  },
};
