// Saving. Everything goes into this browser at once, and into the person's own private part of the
// page's database on claude.ai (page pictures: its files), so it is there on their other devices too.
// Items: {id, kind: "doc"|"page"|"writer", updated, ...}. The newer copy of an item wins.
"use strict";

const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const store = {
  local: null, db: null, assets: null, uid: null, dirty: new Map(), busy: new Set(), failed: false, onStatus: () => {},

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
  async list(path) { return (await this.db.collection(path).get()).docs.map((d) => { const i = structuredClone(d.data()); i.sent = i.updated; return i; }); },

  /** Save an item. `sent` on it is the time of the copy the account has, so that what was made here
   *  while the account couldn't be reached is sent later. */
  save(item) {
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
    if (this.db) await Promise.all(items.map((i) => this.push(i)));
    if (!this.dirty.size && !this.busy.size) this.onStatus(this.failed ? "local" : this.db ? "saved" : "local");
  },
  /** One write at a time for each item; what changed meanwhile goes in the next one. */
  async push(item) {
    if (this.busy.has(item.id)) { this.dirty.set(item.id, item); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 700); return; }
    this.busy.add(item.id);
    try {
      const body = JSON.parse(JSON.stringify(item)); delete body.sent;
      try { await this.ref(item).set(body); } catch (e) { if (e?.code !== "unavailable") throw e; await new Promise((r) => setTimeout(r, 800 + Math.random() * 800)); await this.ref(item).set(body); }
      this.failed = false; item.sent = body.updated; await this.keepLocal(item);
    } catch (e) { console.warn("Not saved to the account:", e?.code, e?.message); this.failed = true; }
    this.busy.delete(item.id);
  },
  async forget(item) {
    this.dirty.delete(item.id);
    await this.tx("items", "readwrite", (s) => s.delete(item.id)); await this.tx("pictures", "readwrite", (s) => s.delete(item.id));
    if (this.db) await this.ref(item).delete().catch(() => {});
    if (this.assets && item.asset) await this.assets.delete(item.asset).catch(() => {});
  },

  // Page pictures
  async savePicture(page, blob) {
    await this.tx("pictures", "readwrite", (s) => s.put(blob, page.id));
    await this.uploadPicture(page, blob);
  },
  async uploadPicture(page, blob) {
    if (!this.assets || page.asset) return;
    try { page.asset = (await this.assets.upload(blob, { type: "image/jpeg" })).id; this.save(page); } catch (e) { console.warn("Picture not saved to the account:", e?.code, e?.message); }
  },
  async picture(page) {
    const b = await this.tx("pictures", "readonly", (s) => s.get(page.id));
    if (b) { if (!page.asset) this.uploadPicture(page, b); return b; }
    if (!page.asset) return null;
    try {
      const r = await fetch("/_blob/" + page.asset); if (!r.ok) return null;
      const blob = await r.blob(); this.tx("pictures", "readwrite", (s) => s.put(blob, page.id)); return blob;
    } catch { return null; }
  },
};
