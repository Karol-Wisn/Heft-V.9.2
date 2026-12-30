// A backup is one file with one record per line. Loading one merges it: for each
// note page, course and deadline the newer version wins, nothing else is lost.
import { STORES, all, allRaw, getRaw, putRaw, keys, erase, pagesOf, uid, pref } from './db.js';
import { download, today, toast } from './ui.js';
import { sanitize } from './richtext.js';

const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });

const blobLine = async r => new Blob([JSON.stringify({ s: 'blobs', r: { id: r.id, updated: r.updated, type: r.data.type }, d: await b64(r.data) }) + '\n']);
function toBlob(o) {
  if (!/^image\/(jpeg|png|webp)$/.test(o.r.type)) return null;
  const bin = atob(o.d), a = new Uint8Array(bin.length); for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], { type: o.r.type });
}
// Calls line(object) for every line; the first one must be a Heft header
async function readLines(file, line) {
  const rd = file.stream().pipeThrough(new TextDecoderStream()).getReader(); let buf = [], first = true;
  const one = async t => { if (!t.trim()) return; const o = JSON.parse(t); if (first) { if (!o.heft) throw new Error('not a Heft file'); first = false; } await line(o); };
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    const bits = value.split('\n'); buf.push(bits[0]);
    for (let i = 1; i < bits.length; i++) { await one(buf.join('')); buf = [bits[i]]; }
  }
  await one(buf.join('')); if (first) throw new Error('not a Heft file');
}
const pictures = r => [r.bg, ...(r.items || []).map(i => i.blob), ...[...(r.html || '').matchAll(/data-blob="([^"]+)"/g)].map(m => m[1])].filter(Boolean);

// One note with its pages, pictures and course, to pass on or to move to another device
export async function noteFile(note) {
  const parts = [JSON.stringify({ heft: 1, note: note.id }) + '\n'], used = new Set(), add = (s, r) => { parts.push(JSON.stringify({ s, r }) + '\n'); pictures(r).forEach(b => used.add(b)); };
  const c = note.courseId && await getRaw('courses', note.courseId); if (c && !c.deleted) add('courses', c);
  add('notes', note); for (const p of await pagesOf(note.id)) if (!p.deleted) add('pages', p);
  for (const id of used) { const b = await getRaw('blobs', id); if (b?.data) parts.push(await blobLine(b)); }
  return new Blob(parts, { type: 'application/octet-stream' });
}
// Reads a Heft file. A single note comes in as a new note and never overwrites one that is there.
// Resolves with {note} or, for a complete backup, {count}.
export async function openHeftFile(file) {
  let head; await readLines(file, o => { head ??= o; });
  if (!head.note) return { count: await loadBackup(file) };
  const got = { courses: [], notes: [], pages: [] }, blobs = new Map();
  await readLines(file, async o => {
    if (o.s === 'blobs') { const data = toBlob(o); if (data) { const id = uid(); await putRaw('blobs', { id, updated: Date.now(), data }); blobs.set(o.r.id, id); } }
    else if (o.r && got[o.s]) got[o.s].push(o.r);
  });
  const src = got.notes[0]; if (!src) throw new Error('no note inside');
  const hex = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : null, html = t => sanitize(t || '').replace(/data-blob="([^"]+)"/g, (_, b) => `data-blob="${blobs.get(b) || ''}"`);
  let courseId = null; const c = got.courses[0];
  if (c?.name) { // same course, or one with the same name, otherwise a new one
    const have = await all('courses'), same = have.find(x => x.id === c.id) || have.find(x => x.name.trim().toLowerCase() === String(c.name).trim().toLowerCase()); courseId = same?.id || uid();
    if (!same) await putRaw('courses', { id: courseId, name: String(c.name).slice(0, 60), color: hex(c.color) || '#6b737c', updated: Date.now() });
  }
  const free = !await getRaw('notes', src.id) && /^[\w-]{8,64}$/.test(src.id), id = free ? src.id : uid(), look = r => ({ color: hex(r.color), line: hex(r.line), tint: !!r.tint });
  const order = new Map((src.pageIds || []).map((p, i) => [p, i])), pages = got.pages.filter(p => p.w > 0 && p.h > 0 && Array.isArray(p.items)).sort((a, b) => order.get(a.id) - order.get(b.id)).map(p => ({
    id: uid(), noteId: id, w: +p.w, h: +p.h, paper: String(p.paper || 'lined'), ...look(p), bg: blobs.get(p.bg) || null, updated: Date.now(),
    items: p.items.filter(i => i.t === 's' ? hex(i.c) && Array.isArray(i.p) && i.p.every(Number.isFinite) : i.t === 't' || (i.t === 'i' && blobs.has(i.blob))).map(i => ({ ...i, id: uid(), ...(i.t === 't' ? { html: html(i.html) } : i.t === 'i' ? { blob: blobs.get(i.blob) } : {}) }))
  }));
  const note = { id, title: String(src.title || ''), courseId, kind: src.kind === 'text' ? 'text' : 'ink', paper: String(src.paper || 'lined'), ...look(src), links: (src.links || []).filter(l => typeof l === 'string'), pageIds: pages.map(p => p.id), created: src.created > 1 ? src.created : Date.now(), updated: Date.now(), ...(src.kind === 'text' ? { html: html(src.html) } : {}) };
  for (const p of pages) await putRaw('pages', p); await putRaw('notes', note);
  return { note };
}

export async function makeBackup() {
  const parts = [JSON.stringify({ heft: 1, made: Date.now() }) + '\n'], used = new Set();
  for (const s of STORES) {
    if (s === 'blobs') continue;
    for (const r of await allRaw(s)) {
      if (r.deleted && Date.now() - r.updated > 3e10) { await erase(s, r.id); continue; }
      parts.push(JSON.stringify({ s, r }) + '\n');
      pictures(r).forEach(b => used.add(b));
    }
  }
  for (const id of await keys('blobs')) {
    if (!used.has(id)) { await erase('blobs', id); continue; } // pictures no page uses any more
    parts.push(await blobLine(await getRaw('blobs', id)));
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}
export async function saveBackup() {
  toast('Making the backup…'); download(await makeBackup(), `Heft backup ${today()}.heft`);
  pref.set('backup', Date.now()); toast('Backup saved to your downloads');
}
export async function loadBackup(file) {
  let n = 0;
  await readLines(file, async o => {
    if (!STORES.includes(o.s) || typeof o.r?.id !== 'string') return;
    const old = o.s === 'blobs' ? (await keys('blobs')).includes(o.r.id) : await getRaw(o.s, o.r.id);
    if (old === true || (old && old.updated >= o.r.updated)) return;
    if (o.s === 'blobs') {
      const data = toBlob(o); if (!data) return;
      await putRaw('blobs', { id: o.r.id, updated: o.r.updated, data });
    } else { if (o.r.html) o.r.html = sanitize(o.r.html); await putRaw(o.s, o.r); }
    n++;
  });
  return n;
}
