// Local storage on this device (IndexedDB). Deleted records stay as small
// "tombstones" so that a deletion also wins when backups are merged.
export const STORES = ['courses', 'notes', 'pages', 'blobs', 'deadlines', 'grades'];
let opening;

function open() {
  return opening ??= new Promise((res, rej) => {
    const r = indexedDB.open('heft', 2);
    r.onupgradeneeded = () => {
      for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) {
        const o = r.result.createObjectStore(s, { keyPath: 'id' });
        if (s === 'pages') o.createIndex('note', 'noteId');
      }
    };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; res(r.result); }; // lets a newer version of the app take over
    r.onerror = () => rej(r.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r?.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export const uid = () => crypto.randomUUID?.() ??
  [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

export const get = async (s, id) => {
  const r = await tx(s, 'readonly', o => o.get(id));
  return r && !r.deleted ? r : undefined;
};
export const getRaw = (s, id) => tx(s, 'readonly', o => o.get(id));
export const allRaw = s => tx(s, 'readonly', o => o.getAll());
export const keys = s => tx(s, 'readonly', o => o.getAllKeys());
export const all = async s => (await allRaw(s)).filter(r => !r.deleted);
export const putRaw = (s, rec) => tx(s, 'readwrite', o => o.put(rec));
export const save = (s, rec) => { rec.updated = Date.now(); return putRaw(s, rec); };
export const remove = (s, id) => putRaw(s, { id, deleted: true, updated: Date.now() });
export const erase = (s, id) => tx(s, 'readwrite', o => o.delete(id));
export const pagesOf = noteId => tx('pages', 'readonly', o => o.index('note').getAll(noteId));

export async function saveBlob(data) {
  const id = uid();
  await save('blobs', { id, data });
  return id;
}

export async function removeNote(note) {
  for (const p of await pagesOf(note.id)) await remove('pages', p.id);
  await remove('notes', note.id);
}

// Small per-device preferences
export const pref = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('heft.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('heft.' + k, JSON.stringify(v)); }
};
