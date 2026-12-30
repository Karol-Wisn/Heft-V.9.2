// The handwriting editor: pen, highlighter, eraser, lasso, text boxes, images.
import { h, icon, ibtn, toast, dialog, ask, menu, popup, closePop, pickFiles, debounce } from './ui.js';
import { uid, save, saveBlob, pagesOf, remove, pref } from './db.js';
import { hits, rub, isScratch, scratchOut } from './ink.js';
import { exportNote } from './share.js';
import { drawPage, drawStroke, buildPath, bounds, pageToCanvas, A4 } from './render.js';
import { makeEditable, formatBar, sanitize } from './richtext.js';
import { openPdf, pdfIsLandscape, pdfToPages } from './pdf.js';
import { scan, fileToCanvas } from './scan.js';
import { photograph } from './camera.js';
import { perfect } from './shapes.js';
import { inkOn, isDark, pageColor } from './color.js';

const INKS = ['#17191c', '#1c46d6', '#d3322b', '#1e8a4c', '#8a3fc0'], MARKS = ['#ffe45c', '#a8f08a', '#9fdcff', '#ffb8d9', '#ffc98a'];
const PENW = [1.6, 2.8, 5], MARKW = [12, 20, 32], RUBW = [5, 11, 22], GAP = 22;
// Own sizes in millimetres: smallest, largest, step. The eraser is stored as a radius, the pens as a width
const SIZES = { pen: [.1, 3, .05], hl: [1, 12, .5], eraser: [1, 15, .5] }, unit = t => 96 / 25.4 / (t === 'eraser' ? 2 : 1);
const mm = (t, w) => (w / unit(t)).toFixed(t === 'pen' ? 2 : 1) + ' mm';
const spots = new Map(); // where each note was last read, kept while the app is open

// Both halves of the screen use the same tools, so what you pick counts for both
const both = {
  tool: 'pen', finger: pref.get('finger', true), locked: pref.get('lock', false), scratch: pref.get('scratch', true), clip: null, penDown: false, lastPen: 0,
  set: { pen: { c: INKS[0], w: PENW[1] }, hl: { c: MARKS[0], w: MARKW[1] }, eraser: { w: RUBW[1], whole: false }, ...pref.get('tools', {}) }
};
const tell = (what, detail) => dispatchEvent(new CustomEvent('heft-' + what, { detail }));

// One copy of each open note. If a note is open in both halves they share pages and undo steps.
const docs = new Map();
async function openDoc(note) {
  let d = docs.get(note.id);
  if (!d) {
    d = { note, users: 0, recs: new Map(), undo: [], redo: [], dirty: new Set() };
    d.saveNote = debounce(() => save('notes', note), 500);
    d.savePages = debounce(async () => { const l = [...d.dirty]; d.dirty.clear(); for (const r of l) await save('pages', r); await save('notes', note); }, 500);
    d.ready = pagesOf(note.id).then(l => { for (const p of l) if (!p.deleted) d.recs.set(p.id, p); });
    docs.set(note.id, d);
  }
  d.users++; await d.ready; return d;
}

export const PAPERS = [['lined', 'Lined'], ['grid', 'Squared'], ['dots', 'Dotted'], ['blank', 'Blank']];
export const newPage = (noteId, part = {}) => ({ id: uid(), noteId, ...A4, paper: 'lined', bg: null, items: [], ...part });

export async function openInk(asked, { pickNote, showLinks, noteInfo, pageLook, leave, beside }) {
  const doc = await openDoc(asked), { note, recs, undo, redo, saveNote, savePages } = doc;
  const look = () => ({ color: note.color, line: note.line, tint: note.tint });
  const wrap = rec => ({ rec, y: 0, cache: null, layer: null, els: new Map() });
  let pages = note.pageIds.map(id => recs.get(id)).filter(Boolean).map(wrap), total = 0;
  if (!pages.length) { const p = newPage(note.id, { paper: note.paper, ...look() }); await save('pages', p); recs.set(p.id, p); pages = [wrap(p)]; note.pageIds = [p.id]; await save('notes', note); }

  const set = both.set;
  let locked = both.locked, tool = both.tool, finger = both.finger, fit = true;
  let z = 1, cx = 0, cy = 0, vw = 0, vh = 0, dpr = 1;
  let act = null, sel = null, skip = null, closed = false;
  const touches = new Map();

  /* ---------- screen ---------- */
  const base = h('canvas'), live = h('canvas', { class: 'live' }), texts = h('div', { class: 'texts' });
  const box = () => { const e = document.activeElement?.closest?.('.tb'); return e && stage.contains(e) ? e : null; }; // text box being edited here
  const count = h('button', { class: 'count', onclick: () => overview() }), selbar = h('div', { class: 'selbar', hidden: true }), pastebar = h('div', { class: 'selbar', hidden: true });
  const zText = h('button', { class: 'zval', title: 'Choose zoom', onclick: zoomMenu });
  const zOut = ibtn('minus', 'Zoom out', () => setZoom((Math.ceil(z * 10 - 1e-6) - 1) / 10)), zIn = ibtn('plus', 'Zoom in', () => setZoom((Math.floor(z * 10 + 1e-6) + 1) / 10));
  const zLock = h('button', { type: 'button', class: 'ib', onclick: () => {
    both.locked = !locked; pref.set('lock', both.locked); if (both.locked) pref.set('zoom', z); tell('tools', {});
    toast(locked ? `Zoom locked at ${Math.round(z * 100)}% for all notes` : 'Zoom unlocked');
  } });
  const zoomBox = h('div', { class: 'zoom' }, zOut, zText, zIn, zLock);
  const stage = h('div', { class: 'stage' }, base, texts, live, selbar, pastebar, zoomBox, count);
  const bx = base.getContext('2d'), lx = live.getContext('2d');
  const title = h('input', { class: 'title', value: note.title, placeholder: 'Untitled', 'aria-label': 'Title', oninput: () => { note.title = title.value; saveNote(); tell('title', note); } });
  const bUndo = ibtn('undo', 'Undo', () => step(undo, redo, 'a')), bRedo = ibtn('redo', 'Redo', () => step(redo, undo, 'b'));
  const tools = h('div', { class: 'tools' });
  const fmt = formatBar(() => box() || lastBox, () => lastBox?.dispatchEvent(new Event('input')), pickNote);
  let lastBox = null;
  const head = h('div', { class: 'head' },
    h('div', { class: 'bar' }, ibtn('back', 'Back to notes', leave), title, bUndo, bRedo,
      ibtn('plus', 'Add page', addMenu), ibtn('split', 'Split screen', beside), ibtn('link', 'Links', () => showLinks(note)), ibtn('more', 'More', moreMenu)),
    tools, fmt);

  function drawZoom() {
    zText.textContent = Math.round(z * 100) + '%'; zOut.disabled = zIn.disabled = zText.disabled = locked;
    zLock.replaceChildren(icon(locked ? 'lock' : 'unlock')); zLock.title = locked ? 'Unlock zoom' : 'Lock zoom';
    zLock.setAttribute('aria-label', zLock.title); zLock.setAttribute('aria-pressed', String(locked));
  }
  function setZoom(n) { fit = false; zoomAt(vw / 2, vh / 2, n / z); paint(); }
  const fitZoom = () => Math.max(.1, Math.min(1.5, (vw - 32) / Math.max(...pages.map(p => p.rec.w))));
  async function zoomMenu() {
    const v = await menu('Zoom', [['pages', 'Fit to width', 'fit'], ...[50, 70, 80, 100, 120, 150, 200].map(n => ['search', n + '%', n])]);
    if (v === 'fit') { setZoom(fitZoom()); fit = true; } else if (v) setZoom(v / 100);
  }

  const TOOLS = [['pen', 'pen', 'Pen (P)'], ['hl', 'marker', 'Highlighter (H)'], ['eraser', 'eraser', 'Eraser (E)'], ['lasso', 'lasso', 'Select (L)'], ['text', 'text', 'Text (T)'], ['hand', 'hand', 'Move and read (V)']];
  const changeTool = (t, o) => { Object.assign(set[t], o); pref.set('tools', set); tell('tools', {}); };
  const under = id => () => tools.querySelector(`[data-pop="${id}"]`);
  function eraserPop() {
    popup('eraser', under('eraser'), 'Eraser', h('div', { class: 'menu' }, [['Precise', false, 'Erases only what you touch'], ['Whole stroke', true, 'Erases every line you touch completely']].map(([l, whole, t]) =>
      h('button', { type: 'button', 'aria-pressed': String(set.eraser.whole === whole), onclick: () => { changeTool('eraser', { whole }); closePop(); } }, h('span', {}, l, h('small', {}, t))))));
  }
  function sizePop(t) {
    const [min, max, step] = SIZES[t], now = () => set[t].w / unit(t), dot = h('i'), val = h('b');
    const put = v => { changeTool(t, { w: r2(Math.min(max, Math.max(min, v)) * unit(t)) }); show(); };
    const slide = h('input', { type: 'range', min, max, step, 'aria-label': 'Size', oninput: () => put(+slide.value) });
    const show = () => { // the sample is as thick as the real thing at the current zoom
      const d = t === 'eraser' ? set[t].w * 2 : set[t].w * z; val.textContent = mm(t, set[t].w); slide.value = now(); slide.setAttribute('aria-valuetext', val.textContent);
      dot.style.cssText = `height:${d}px;` + (t === 'eraser' ? `width:${d}px;border-radius:50%;border:1.5px solid ${inkOn('#17191c', note.color || '#ffffff')}` : `width:70%;border-radius:${t === 'pen' ? d : 0}px;background:${t === 'pen' ? inkOn(set[t].c, note.color || '#ffffff') : set[t].c}`);
    };
    show();
    popup('size', under('size'), 'Size', h('div', { class: 'sample', style: { background: note.color || '#ffffff' } }, dot),
      h('div', { class: 'sizer' }, ibtn('minus', 'Thinner', () => put((Math.ceil(now() / step - .01) - 1) * step)), slide, ibtn('plus', 'Thicker', () => put((Math.floor(now() / step + .01) + 1) * step))), val);
  }
  function drawTools() {
    const er = tool === 'eraser', s = set[tool], ink = tool === 'pen' ? INKS : MARKS, wid = er ? RUBW : tool === 'pen' ? PENW : MARKW;
    const change = o => changeTool(tool, o);
    tools.replaceChildren(...TOOLS.map(([id, ic, label]) => ibtn(ic, label, () => { if (id !== 'eraser' || tool !== id) setTool(id); if (id === 'eraser') eraserPop(); }, { 'aria-pressed': String(tool === id), 'data-pop': id })),
      ibtn('image', 'Insert image', addImage),
      ibtn('finger', finger ? 'Finger draws. Tap so that only the pen draws' : 'Only the pen draws. Tap to draw with a finger', () => { both.finger = !finger; pref.set('finger', both.finger); pref.set('fingerChosen', true); toast(both.finger ? 'Your finger draws; use two fingers to scroll' : 'Only the pen draws; use one finger to scroll'); tell('tools', {}); }, { 'aria-pressed': String(finger), class: 'ib touchonly' }),
      ...(er ? [h('i', { class: 'sep' }),
        ibtn('scratch', both.scratch ? 'Scratching out with the pen erases. Tap to turn off' : 'Scratching out is off. Tap to turn on', () => { both.scratch = !both.scratch; pref.set('scratch', both.scratch); toast(both.scratch ? 'Scratch over ink with the pen to erase it' : 'Scratching out is off'); tell('tools', {}); }, { 'aria-pressed': String(both.scratch) })] : []),
      ...(s && !er ? [h('i', { class: 'sep' }),
        ...ink.map(c => h('button', { class: 'sw', style: { '--c': tool === 'pen' ? inkOn(c, note.color || '#ffffff') : c }, 'aria-label': 'Colour ' + c, 'aria-pressed': String(s.c === c), onclick: () => change({ c }) })),
        h('label', { class: 'sw any', title: 'Own colour', style: { '--c': ink.includes(s.c) ? 'transparent' : s.c }, 'aria-pressed': String(!ink.includes(s.c)) }, h('input', { type: 'color', value: s.c, 'aria-label': 'Own colour', onchange: e => change({ c: e.target.value }) }))] : []),
      ...(s ? [h('i', { class: 'sep' }),
        ...wid.map((w, i) => h('button', { class: 'wd', 'aria-label': ['Thin', 'Medium', 'Thick'][i], 'aria-pressed': String(s.w === w), onclick: () => change({ w }) }, h('i', { style: { '--w': [4, 8, 13][i] + 'px' } }))),
        h('button', { type: 'button', class: 'size', 'data-pop': 'size', title: 'Set your own size', 'aria-label': `Size ${mm(tool, s.w)}. Set your own size`, 'aria-pressed': String(!wid.includes(s.w)), onclick: () => sizePop(tool) }, mm(tool, s.w), icon('down2'))] : []),
      ...(tool === 'lasso' && both.clip ? [h('i', { class: 'sep' }), ibtn('paste', 'Paste', () => paste())] : []));
    fmt.hidden = tool !== 'text'; stage.dataset.tool = tool; undoState();
  }
  const undoState = () => { bUndo.disabled = !undo.length; bRedo.disabled = !redo.length; };
  const setTool = t => { both.tool = t; tell('tools', { changed: true }); };
  function onTools({ detail }) { // sent to both halves
    finger = both.finger; const l = locked; locked = both.locked;
    if (locked && !l && vw) { const k = pref.get('zoom', 1); if (Math.abs(k - z) > 1e-6) setZoom(k); }
    if (detail.changed) {
      closePop();
      box()?.blur(); tool = both.tool; lastBox = null; pastebar.hidden = true; select(null);
      for (const p of pages) for (const e of p.els.values()) e.contentEditable = String(tool === 'text');
    }
    drawTools(); drawZoom();
  }

  /* ---------- saving ---------- */
  const mark = p => { doc.dirty.add(p.rec); savePages(); tell('page', { rec: p.rec, from: stage }); };
  function setItems(p, items, { record = true } = {}) {
    if (record) { undo.push({ rec: p.rec, a: p.rec.items, b: items }); if (undo.length > 200) undo.shift(); redo.length = 0; undoState(); }
    p.rec.items = items; p.cache = null; mark(p); syncTexts(p);
  }
  function step(from, to, key) {
    box()?.blur();
    const o = from.pop(), p = o && pages.find(p => p.rec === o.rec); if (!p) return undoState();
    select(null); to.push(o); setItems(p, o[key], { record: false }); undoState(); paint();
  }

  /* ---------- layout and painting ---------- */
  function layout() { let y = 0; for (const p of pages) { p.y = y; y += p.rec.h + GAP; } total = y - GAP; }
  function clamp() {
    const w = Math.max(...pages.map(p => p.rec.w)) * z, m = 16;
    cx = w + 2 * m <= vw ? vw / 2 : Math.min(w / 2 + m, Math.max(vw - w / 2 - m, cx));
    const hh = total * z;
    cy = hh + 2 * m <= vh ? m : Math.min(m, Math.max(vh - hh - 90, cy));
  }
  const left = p => cx - p.rec.w / 2 * z, top = p => cy + p.y * z;
  const visible = p => top(p) < vh && top(p) + p.rec.h * z > 0;
  const enter = (c, p) => c.setTransform(z * dpr, 0, 0, z * dpr, left(p) * dpr, top(p) * dpr);
  let settle = 0, queued = false;
  function moving() { // cheap picture while scrolling and zooming, sharp one right after
    clearTimeout(settle); settle = setTimeout(paint, 110);
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!closed) { clamp(); render(true); } }); }
  }
  let paintQ = false;
  function paint() { if (!paintQ) { paintQ = true; requestAnimationFrame(() => { paintQ = false; if (!closed) { clamp(); render(false); } }); } }
  function render(fast) {
    bx.setTransform(1, 0, 0, 1, 0, 0); bx.clearRect(0, 0, base.width, base.height);
    let cur = 0, best = -1;
    pages.forEach((p, i) => {
      const see = Math.min(vh, top(p) + p.rec.h * z) - Math.max(0, top(p)); if (see > best) { best = see; cur = i; }
      if (visible(p)) {
        enter(bx, p);
        if (fast && !skip) {
          if (!p.cache) {
            const s = Math.min(Math.max(1, z * dpr), Math.sqrt(4e6 / (p.rec.w * p.rec.h))), c = document.createElement('canvas');
            c.width = p.rec.w * s; c.height = p.rec.h * s; const x = c.getContext('2d'); x.scale(s, s);
            drawPage(x, p.rec, { ready: () => { p.cache = null; paint(); } }); p.cache = c;
          }
          bx.drawImage(p.cache, 0, 0, p.rec.w, p.rec.h);
        } else drawPage(bx, p.rec, { skip, ready: () => { p.cache = null; paint(); }, clip: [-left(p) / z, -top(p) / z, (vw - left(p)) / z, (vh - top(p)) / z] });
      } else if (top(p) > vh * 2.5 || top(p) + p.rec.h * z < -vh * 1.5) p.cache = null;
      placeLayer(p);
    });
    count.textContent = `${cur + 1} / ${pages.length}`; count.dataset.i = cur; zText.textContent = Math.round(z * 100) + '%';
    drawLive();
  }
  const current = () => +count.dataset.i || 0;
  function resize() {
    const r = stage.getBoundingClientRect(); if (!r.width) return;
    const first = !vw, mid = vw ? (vh / 2 - cy) / z : 0; vw = r.width; vh = r.height; dpr = Math.min(devicePixelRatio || 1, 3);
    for (const c of [base, live]) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); }
    if (first) { z = locked ? pref.get('zoom', 1) : fitZoom(); const at = spots.get(note.id); cy = at == null ? 16 : vh / 2 - at * z; }
    else if (fit && !locked) { z = fitZoom(); cy = vh / 2 - mid * z; }
    else if (!box()) cy = vh / 2 - mid * z;
    clamp(); render(false); keepInView();
  }
  function keepInView() { // the on-screen keyboard must not cover the text box
    const el = box(); if (!el) return;
    const s = getSelection(), rr = s.rangeCount && s.getRangeAt(0).getClientRects()[0], r = rr || el.getBoundingClientRect(), st = stage.getBoundingClientRect();
    if (r.bottom > st.bottom - 20 || r.top < st.top) { cy += st.top + vh * .4 - r.top; paint(); }
  }
  function zoomAt(x, y, k) { const n = Math.min(6, Math.max(.2, z * k)); k = n / z; cx = x + (cx - x) * k; cy = y + (cy - y) * k; z = n; }

  /* ---------- text boxes ---------- */
  function placeLayer(p) {
    if (!p.els.size) return;
    p.layer.hidden = !visible(p);
    p.layer.style.transform = `translate(${left(p)}px,${top(p)}px) scale(${z})`;
  }
  function syncTexts(p) {
    const want = new Map(p.rec.items.filter(i => i.t === 't').map(i => [i.id, i]));
    for (const [id, e] of p.els) if (!want.has(id)) { p.els.delete(id); e.remove(); }
    if (want.size && !p.layer) texts.append(p.layer = h('div', { class: 'layer' }));
    for (const [id, it] of want) {
      let e = p.els.get(id);
      if (!e) {
        e = h('div', { class: 'tb' }); p.els.set(id, e); p.layer.append(e);
        const store = debounce(() => {
          const old = p.rec.items.find(i => i.id === id); if (!old) return;
          const html = sanitize(e.innerHTML); if (html === old.html && old.h === e.offsetHeight) return;
          setItems(p, p.rec.items.map(i => i === old ? { ...old, html, h: e.offsetHeight } : i), { record: html !== old.html });
          if (!old.html && html) undo.at(-1).a = undo.at(-1).a.filter(i => i.id !== id);
        }, 350);
        makeEditable(e, () => { store(); keepInView(); });
        e.contentEditable = String(tool === 'text');
        e.addEventListener('focus', () => { lastBox = e; });
        e.addEventListener('blur', () => {
          store.flush();
          if (!e.textContent.trim() && !e.querySelector('li')) { const it = p.rec.items.find(i => i.id === id); if (it) setItems(p, p.rec.items.filter(i => i !== it), { record: !!it.html }); }
        });
      }
      if (document.activeElement !== e && e._html !== it.html) { e.innerHTML = sanitize(it.html); }
      e._html = it.html; e.classList.toggle('dark', isDark(pageColor(p.rec)));
      e.style.cssText = `left:${it.x}px;top:${it.y}px;width:${it.w}px`;
    }
    placeLayer(p);
  }
  function addText(p, x, y) {
    x = Math.max(4, Math.min(x, p.rec.w - 90));
    const it = { t: 't', id: uid(), x, y: y - 14, w: Math.min(460, p.rec.w - x - 12), h: 30, html: '' };
    setItems(p, [...p.rec.items, it], { record: false });
    const e = p.els.get(it.id); e.focus(); keepInView();
  }

  /* ---------- selection ---------- */
  function select(p, ids) {
    const had = sel; sel = null;
    if (p && ids?.length) { sel = { p, ids: new Set(ids) }; measure(); }
    if (had || sel) drawLive();
    placeSelbar();
  }
  const chosen = () => sel.p.rec.items.filter(i => sel.ids.has(i.id));
  function measure() {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const i of chosen()) { const c = bounds(i); b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[2]); b[3] = Math.max(b[3], c[3]); }
    sel.b = b;
  }
  function placeSelbar() {
    selbar.hidden = !sel || !!act; if (selbar.hidden) return;
    const ink = chosen().some(i => i.t === 's');
    selbar.replaceChildren(...(ink ? INKS.map(c => h('button', { class: 'sw', style: { '--c': inkOn(c, pageColor(sel.p.rec)) }, 'aria-label': 'Colour ' + c, onclick: () => { edit(i => i.t === 's' ? { ...i, c } : i); } })) : []),
      ibtn('cut', 'Cut', () => { copy('Cut'); drop(); }), ibtn('copy', 'Copy', () => copy()), ibtn('trash', 'Delete', drop));
    const x = left(sel.p) + (sel.b[0] + sel.b[2]) / 2 * z, y = top(sel.p) + sel.b[1] * z - 60;
    selbar.style.left = Math.max(8, Math.min(vw - selbar.offsetWidth - 8, x - selbar.offsetWidth / 2)) + 'px';
    selbar.style.top = (y > 6 ? y : Math.min(vh - 64, top(sel.p) + sel.b[3] * z + 16)) + 'px';
  }
  function edit(fn) { const s = sel; setItems(s.p, s.p.rec.items.map(i => s.ids.has(i.id) ? fn(i) : i)); measure(); paint(); placeSelbar(); }
  function drop() { const s = sel; if (!s) return; select(null); setItems(s.p, s.p.rec.items.filter(i => !s.ids.has(i.id))); paint(); }
  function copy(word = 'Copied') { if (!sel) return; both.clip = { items: chosen(), b: sel.b }; tell('tools', {}); toast(word + '. Tap the page where you want to paste it'); }
  // Offers "Paste" at the place that was tapped or held
  function offerPaste(x, y) {
    if (!both.clip) return false;
    const p = pageAt(y), q = inPage(p, x, y); if (q[0] < 0 || q[1] < 0 || q[0] > p.rec.w || q[1] > p.rec.h) return false;
    pastebar.replaceChildren(h('button', { class: 'pastebtn', onclick: () => { pastebar.hidden = true; paste(p, q); } }, icon('paste'), 'Paste'));
    pastebar.hidden = false; pastebar.style.left = Math.max(8, Math.min(vw - pastebar.offsetWidth - 8, x - pastebar.offsetWidth / 2)) + 'px'; pastebar.style.top = (y > 70 ? y - 62 : y + 16) + 'px';
    return true;
  }
  function paste(p = pages[current()], at = inPage(p, vw / 2, vh / 2)) {
    if (!both.clip) return;
    const b = both.clip.b, w = b[2] - b[0], hh = b[3] - b[1];
    const x = Math.max(8, Math.min(p.rec.w - w - 8, at[0] - w / 2)), y = Math.max(8, Math.min(p.rec.h - hh - 8, at[1] - hh / 2));
    const items = both.clip.items.map(i => ({ ...shift(i, x - b[0], y - b[1]), id: uid() }));
    if (tool !== 'lasso') setTool('lasso');
    setItems(p, [...p.rec.items, ...items]); select(p, items.map(i => i.id)); paint();
  }
  const r2 = n => Math.round(n * 100) / 100;
  const shift = (i, dx, dy) => i.t === 's' ? { ...i, p: i.p.map((v, k) => k % 3 === 0 ? r2(v + dx) : k % 3 === 1 ? r2(v + dy) : v) } : { ...i, x: i.x + dx, y: i.y + dy };
  const scale = (i, k, ox, oy) => i.t === 's' ? { ...i, w: i.w * k, p: i.p.map((v, n) => n % 3 === 0 ? r2(ox + (v - ox) * k) : n % 3 === 1 ? r2(oy + (v - oy) * k) : v) }
    : { ...i, x: ox + (i.x - ox) * k, y: oy + (i.y - oy) * k, w: Math.max(60, i.w * k), ...(i.t === 'i' ? { w: i.w * k, h: i.h * k } : {}) };

  /* ---------- the layer above the page: current stroke and selection ---------- */
  function drawLive() {
    lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, live.width, live.height);
    if (act?.s) {
      const s = act.s, more = act.ahead?.length ? { ...s, p: [...s.p, ...act.ahead] } : s;
      enter(lx, act.p); lx.save(); lx.beginPath(); lx.rect(0, 0, act.p.rec.w, act.p.rec.h); lx.clip();
      if (s.hl) lx.globalAlpha = isDark(pageColor(act.p.rec)) ? .4 : .55; lx.fillStyle = s.hl ? s.c : inkOn(s.c, pageColor(act.p.rec)); lx.fill(buildPath(more)); lx.restore();
    }
    if (act?.loop) {
      enter(lx, act.p); lx.beginPath(); act.loop.forEach(([x, y], i) => lx[i ? 'lineTo' : 'moveTo'](x, y));
      lx.strokeStyle = '#1c46d6'; lx.lineWidth = 1.5 / z; lx.setLineDash([6 / z, 5 / z]); lx.stroke(); lx.setLineDash([]);
    }
    if (act?.rub) { enter(lx, act.p); lx.beginPath(); lx.arc(act.at[0], act.at[1], act.rub, 0, 7); lx.strokeStyle = '#6b737c'; lx.lineWidth = 1.2 / z; lx.stroke(); }
    if (sel) {
      const m = act?.m || { dx: 0, dy: 0, k: 1 }, [a, b, c, d] = sel.b;
      enter(lx, sel.p); lx.translate(m.dx, m.dy); lx.translate(a, b); lx.scale(m.k, m.k); lx.translate(-a, -b);
      if (skip) drawItems(lx);
      const o = 6 / z / m.k; lx.strokeStyle = '#1c46d6'; lx.lineWidth = 1.5 / z / m.k; lx.setLineDash([6 / z / m.k, 4 / z / m.k]); lx.strokeRect(a - o, b - o, c - a + 2 * o, d - b + 2 * o); lx.setLineDash([]);
      lx.beginPath(); lx.arc(c + o, d + o, 8 / z / m.k, 0, 7); lx.fillStyle = '#fff'; lx.fill(); lx.stroke();
    }
  }
  function drawItems(c) {
    const t = { w: 1e5, h: 1e5, items: chosen() };
    for (const i of t.items) if (i.t === 's') drawStroke(c, i, sel.p.rec);
    const im = t.items.filter(i => i.t === 'i'); if (im.length) act.pics?.forEach(([i, b]) => b && c.drawImage(b, i.x, i.y, i.w, i.h));
  }

  /* ---------- pen, finger and mouse ---------- */
  const pos = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const inPage = (p, x, y) => [(x - left(p)) / z, (y - top(p)) / z];
  function pageAt(y) { return pages.find(p => y < top(p) + (p.rec.h + GAP / 2) * z) || pages.at(-1); }

  function inkAct(e, p) {
    const s = { t: 's', id: uid(), c: set[tool].c, w: set[tool].w, ...(tool === 'hl' ? { hl: 1 } : {}), p: [] };
    let fx, fy, fp, still, hold = 0, line = false, shape = null; const pen = e.pointerType === 'pen';
    const pr = ev => pen ? ev.pressure || .3 : .5;
    const add = ev => {
      const [x, y] = inPage(p, ...pos(ev));
      if (fx == null) { fx = x; fy = y; fp = pr(ev); s.p.push(r2(x), r2(y), r2(fp)); return; }
      fx += (x - fx) * .7; fy += (y - fy) * .7; fp += (pr(ev) - fp) * .35;
      const n = s.p.length; if (Math.hypot(fx - s.p[n - 3], fy - s.p[n - 2]) * z >= 1.1) s.p.push(r2(fx), r2(fy), r2(fp));
    };
    const straighten = () => { // hold the pen still at the end: the drawing becomes a perfect shape
      const r = perfect(s.p); if (!r) return;
      line = true; a.ahead = null; s.p = r.pts.flatMap(([x, y]) => [r2(x), r2(y), .5]);
      if (r.kind !== 'line') {
        const xs = r.pts.map(q => q[0]), ys = r.pts.map(q => q[1]), c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], g = inPage(p, ...still);
        shape = { pts: r.pts, c, g, d: Math.hypot(g[0] - c[0], g[1] - c[1]) || 1 };
      }
      drawLive();
    };
    const pull = (x, y) => { // still holding: a line follows the pen, a shape grows or shrinks
      if (!shape) {
        const g = Math.atan2(y - s.p[1], x - s.p[0]) * 180 / Math.PI, q = Math.round(g / 90) * 90; if (Math.abs(g - q) < 2.5) { if (q % 180) x = s.p[0]; else y = s.p[1]; }
        s.p = [s.p[0], s.p[1], .5, r2(x), r2(y), .5]; return;
      }
      if (Math.hypot(x - shape.g[0], y - shape.g[1]) * z < 8) return;
      const k = Math.max(.2, Math.min(6, Math.hypot(x - shape.c[0], y - shape.c[1]) / shape.d));
      s.p = shape.pts.flatMap(q => [r2(shape.c[0] + (q[0] - shape.c[0]) * k), r2(shape.c[1] + (q[1] - shape.c[1]) * k), .5]);
    };
    const a = {
      s, p, ahead: null, move(ev) {
        const [mx, my] = pos(ev);
        if (!still || Math.hypot(mx - still[0], my - still[1]) > 5) { still = [mx, my]; clearTimeout(hold); if (!line) hold = setTimeout(straighten, 550); }
        if (line) pull(...inPage(p, mx, my));
        else {
          const l = ev.getCoalescedEvents?.() || []; (l.length ? l : [ev]).forEach(add);
          a.ahead = [...inPage(p, mx, my), fp]; const f = ev.getPredictedEvents?.()[0]; if (f && pen) a.ahead.push(...inPage(p, ...pos(f)), fp);
        }
        drawLive();
      },
      up(ev) {
        clearTimeout(hold); if (!line && a.ahead) { const [x, y] = inPage(p, ...pos(ev)); s.p.push(r2(x), r2(y), r2(fp)); }
        a.ahead = null;
        const rest = both.scratch && !line && !s.hl && isScratch(s.p, 14 / z) && scratchOut(p.rec.items, s.p);
        if (rest) { setItems(p, rest); paint(); return; }
        const c = p.cache; setItems(p, [...p.rec.items, s]);
        enter(bx, p); bx.save(); bx.beginPath(); bx.rect(0, 0, p.rec.w, p.rec.h); bx.clip(); drawStroke(bx, s, p.rec); bx.restore();
        if (c) { const x = c.getContext('2d'); drawStroke(x, s, p.rec); p.cache = c; }
      },
      cancel() { clearTimeout(hold); }
    };
    add(e); return a;
  }
  function eraseAct(e, p) {
    const start = p.rec.items, whole = set.eraser.whole; let last = inPage(p, ...pos(e));
    const a = {
      p, at: last, rub: set.eraser.w / z, move(ev) {
        const l = ev.getCoalescedEvents?.() || []; let hit = false;
        for (const c of l.length ? l : [ev]) {
          const q = inPage(p, ...pos(c)); let some = false;
          const keep = p.rec.items.flatMap(i => { const r = whole ? hits(i, last, q, a.rub) && [] : rub(i, last, q, a.rub); if (r) some = true; return r || [i]; });
          if (some) { p.rec.items = keep; hit = true; } last = a.at = q;
        }
        if (hit) { p.cache = null; paint(); } else drawLive();
      },
      up() { if (p.rec.items !== start) { const now = p.rec.items; p.rec.items = start; setItems(p, now); } paint(); },
      cancel() { p.rec.items = start; p.cache = null; paint(); }
    };
    a.move(e); return a;
  }
  function lassoAct(e, p0) {
    const at = pos(e);
    if (sel) {
      const q = inPage(sel.p, ...at), [a, b, c, d] = sel.b, o = 6 / z, grip = Math.hypot(q[0] - c - o, q[1] - d - o) * z < 26;
      if (grip || (q[0] > a - o && q[0] < c + o && q[1] > b - o && q[1] < d + o)) return moveAct(q, grip);
      select(null);
    }
    const p = p0, loop = [inPage(p, ...at)]; let held = false;
    const t = setTimeout(() => { if (loop.every(q => Math.hypot(q[0] - loop[0][0], q[1] - loop[0][1]) * z < 10)) held = offerPaste(...at); }, 480);
    return {
      p, loop, move(ev) { loop.push(inPage(p, ...pos(ev))); drawLive(); },
      up() {
        clearTimeout(t); if (held) return;
        const xs = loop.map(l => l[0]), ys = loop.map(l => l[1]), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * z;
        if (size < 10) {
          const [x, y] = loop[0], hit = [...p.rec.items].reverse().find(i => { const b = bounds(i); return i.t === 's' ? hits(i, [x, y], [x, y], 8 / z) : x > b[0] && x < b[2] && y > b[1] && y < b[3]; });
          act = null; select(p, hit && [hit.id]); if (!hit) offerPaste(...at); return;
        }
        const inside = (x, y) => { let r = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [a, b] = loop[i], [c, d] = loop[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
        const ids = p.rec.items.filter(i => {
          if (i.t !== 's') { const b = bounds(i); return inside((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); }
          let n = 0; for (let k = 0; k < i.p.length; k += 3) n += inside(i.p[k], i.p[k + 1]); return n > i.p.length / 6;
        }).map(i => i.id);
        act = null; select(p, ids);
      }, cancel() { clearTimeout(t); }
    };
  }
  function moveAct(q0, grip) {
    const p = sel.p, b = sel.b, items = chosen(), m = { dx: 0, dy: 0, k: 1 }, one = items.length === 1 && items[0].t === 't';
    let started = false;
    const end = () => { skip = null; for (const i of items) { const e = p.els.get(i.id); if (e) e.style.translate = ''; } };
    const a = {
      p, m, pics: null, move(ev) {
        const q = inPage(p, ...pos(ev));
        if (!started) {
          if (Math.hypot(q[0] - q0[0], q[1] - q0[1]) * z < 4) return;
          started = true; skip = sel.ids;
          import('./render.js').then(async r => { a.pics = []; for (const i of items) if (i.t === 'i') a.pics.push([i, await r.loadBmp(i.blob)]); if (act === a) drawLive(); });
          paint();
        }
        if (grip) { const w = b[2] - b[0], hh = b[3] - b[1]; m.k = one ? Math.max(60 / w, (q[0] - b[0]) / w) : Math.max(.1, ((q[0] - b[0]) * w + (q[1] - b[1]) * hh) / (w * w + hh * hh)); }
        else { m.dx = q[0] - q0[0]; m.dy = q[1] - q0[1]; for (const i of items) { const e = p.els.get(i.id); if (e) e.style.translate = `${m.dx}px ${m.dy}px`; } }
        drawLive();
      },
      up() {
        end(); if (!started) return;
        const s = sel; setItems(p, p.rec.items.map(i => !s.ids.has(i.id) ? i : grip ? scale(i, m.k, b[0], b[1]) : shift(i, m.dx, m.dy)));
        p.rec.items = p.rec.items.map(i => i.t === 't' && s.ids.has(i.id) ? { ...i, h: p.els.get(i.id).offsetHeight } : i); undo.at(-1).b = p.rec.items;
        act = null; measure(); paint();
      },
      cancel() { end(); paint(); }
    };
    return a;
  }
  let glide = 0;
  function panAct(e, onTap) {
    let last = pos(e), t = performance.now(), vx = 0, vy = 0, far = 0, held = false; const p = pageAt(last[1]), from = last;
    const wait = setTimeout(() => { if (far < 8) held = offerPaste(...from); }, 480); // hold a finger on the page to paste there
    return {
      p, pan: true, move(ev) {
        const q = pos(ev), n = performance.now(), dt = Math.max(1, n - t), dx = q[0] - last[0], dy = q[1] - last[1]; far += Math.hypot(dx, dy);
        vx = vx * .6 + dx / dt * .4; vy = vy * .6 + dy / dt * .4; t = n; last = q; cx += dx; cy += dy; moving(); if (sel) placeSelbar();
      },
      up() {
        clearTimeout(wait); if (held) return; if (far < 8) return onTap?.(); if (performance.now() - t > 60) return;
        let then = performance.now(); const run = n => { const dt = Math.min(40, n - then); then = n; cx += vx * dt; cy += vy * dt; const f = Math.exp(-dt / 325); vx *= f; vy *= f; moving(); if (Math.hypot(vx, vy) > .02 && !closed) glide = requestAnimationFrame(run); };
        glide = requestAnimationFrame(run);
      }, cancel() { clearTimeout(wait); }
    };
  }
  function textAct(e, p, canPan) {
    const at = pos(e), was = !!box();
    const tap = () => { if (was) document.activeElement?.blur?.(); else { const q = inPage(p, ...at); if (q[0] > 0 && q[0] < p.rec.w && q[1] > 0 && q[1] < p.rec.h) addText(p, ...q); } };
    if (canPan) return panAct(e, tap);
    return { p, move() {}, up: tap, cancel() {} };
  }
  function pinchAct() {
    const read = () => { const [a, b] = [...touches.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))]; };
    let l = read(); return { pinch: true, move() { const n = read(); cx += n[0] - l[0]; cy += n[1] - l[1]; if (!locked) { fit = false; zoomAt(n[0], n[1], n[2] / l[2]); } l = n; moving(); }, up() { paint(); }, cancel() { paint(); } };
  }

  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('.selbar,.count,.zoom,a[data-note]') || (tool === 'text' && e.target.closest('.tb'))) return;
    pastebar.hidden = true;
    const touch = e.pointerType === 'touch';
    if (e.pointerType === 'pen') {
      both.lastPen = performance.now(); both.penDown = true; touches.clear(); tell('pen', stage);
      if (finger && !pref.get('fingerChosen', false)) { both.finger = false; pref.set('finger', false); pref.set('fingerChosen', true); tell('tools', {}); toast('Pen found: your hand can rest on the screen, and one finger scrolls'); }
      if (act) { act.cancel(); act = null; }
    }
    if (touch) {
      if (both.penDown || performance.now() - both.lastPen < 350) return; // resting palm, also in the other half
      touches.set(e.pointerId, pos(e));
      if (touches.size > 2) return;
      if (touches.size === 2) { cancelAnimationFrame(glide); act?.cancel(); act = pinchAct(); drawLive(); return; }
    }
    if (act) return;
    cancelAnimationFrame(glide);
    try { stage.setPointerCapture(e.pointerId); } catch {}
    if (tool !== 'text') e.preventDefault();
    const p = pageAt(pos(e)[1]), rub = e.pointerType === 'pen' && (e.buttons & 34);
    if (e.button === 1 || tool === 'hand' || (touch && !finger && tool !== 'text')) act = panAct(e);
    else if (e.button === 2 && !rub) return;
    else act = rub || tool === 'eraser' ? eraseAct(e, p) : tool === 'lasso' ? lassoAct(e, p) : tool === 'text' ? textAct(e, p, touch) : inkAct(e, p);
    act.id = e.pointerId; act.pen = e.pointerType === 'pen';
    selbar.hidden = true; drawLive();
  });
  stage.addEventListener('pointermove', e => {
    if (e.pointerType === 'pen') both.lastPen = performance.now();
    if (touches.has(e.pointerId)) touches.set(e.pointerId, pos(e));
    if (act?.pinch ? touches.has(e.pointerId) && touches.size > 1 : act?.id === e.pointerId) act.move(e);
  });
  const end = (e, ok) => {
    if (e.pointerType === 'pen') { both.lastPen = performance.now(); both.penDown = false; }
    const t = touches.delete(e.pointerId);
    if (!act || (act.pinch ? !t : act.id !== e.pointerId)) return;
    const a = act; if (ok) a.up(e); else a.cancel();
    act = null; requestAnimationFrame(() => { if (!closed) drawLive(); }); placeSelbar();
  };
  stage.addEventListener('pointerup', e => end(e, true));
  stage.addEventListener('pointercancel', e => end(e, false));
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('wheel', e => {
    e.preventDefault(); const k = e.deltaMode ? 20 : 1;
    if (e.ctrlKey) { if (!locked) { fit = false; zoomAt(...pos(e), Math.exp(-e.deltaY * k * .0022)); } } else if (e.shiftKey) cx -= e.deltaY * k; else { cx -= e.deltaX * k; cy -= e.deltaY * k; }
    pastebar.hidden = true; moving(); placeSelbar();
  }, { passive: false });

  function key(e) {
    const typing = e.target.closest?.('input,[contenteditable=true]'), c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape') { document.activeElement?.blur?.(); return select(null); }
    if (typing) return;
    if (c && k === 'z') { e.preventDefault(); step(...(e.shiftKey ? [redo, undo, 'b'] : [undo, redo, 'a'])); }
    else if (c && k === 'y') { e.preventDefault(); step(redo, undo, 'b'); }
    else if (c && k === 'c') copy(); else if (c && k === 'x') { if (sel) { copy('Cut'); drop(); } } else if (c && k === 'v') paste();
    else if (c) return;
    else if (k === 'delete' || k === 'backspace') drop();
    else { const t = { p: 'pen', h: 'hl', e: 'eraser', l: 'lasso', t: 'text', v: 'hand' }[k]; if (t) { e.preventDefault(); setTool(t); } }
  }

  /* ---------- pages, images, menus ---------- */
  async function insert(parts, at = current() + 1) {
    const fresh = parts.map(x => wrap(newPage(note.id, { ...look(), ...x })));
    for (const p of fresh) { await save('pages', p.rec); recs.set(p.rec.id, p.rec); }
    pages.splice(at, 0, ...fresh); await order(); go(at);
  }
  async function order() { note.pageIds = pages.map(p => p.rec.id); await save('notes', note); select(null); layout(); paint(); tell('order', { id: note.id, from: stage }); }
  function go(i) { cancelAnimationFrame(glide); cy = 16 - pages[i].y * z; paint(); }
  async function addMenu() {
    const v = await menu('Add page', [['camera', 'Photograph a worksheet', 'cam', 'Best quality: your camera app takes the photo, Heft finds the sheet'], ['light', 'Quick scan', 'live', 'Shows the outline of the sheet live'], ['image', 'Worksheet from a picture', 'pic'], ['pdf', 'Import a PDF', 'pdf'], ['plus', 'Empty page', 'p'], ['rotate', 'Empty page, landscape', 'l']]);
    const paper = note.paper || 'lined';
    if (v === 'p') insert([{ paper }]); if (v === 'l') insert([{ paper, w: A4.h, h: A4.w }]);
    if (['cam', 'live', 'pic'].includes(v)) for (const f of v === 'live' ? await photograph() : await pickFiles('image/*', { camera: v === 'cam', multiple: v === 'pic' })) { const parts = await scan(f); if (parts) await insert(parts); }
    if (v === 'pdf') { const [f] = await pickFiles('application/pdf,.pdf'); if (f) { const parts = await importPdf(f); if (parts) await insert(parts); } }
  }
  async function addImage() {
    const [f] = await pickFiles('image/*'); if (!f) return;
    try {
      const c = await fileToCanvas(f, 1800), png = f.type === 'image/png', blob = await new Promise(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', .9));
      const p = pages[current()], k = Math.min(1, p.rec.w * .6 / c.width, p.rec.h * .5 / c.height), w = c.width * k, hh = c.height * k;
      const y = Math.max(10, Math.min(p.rec.h - hh - 10, (vh / 2 - top(p)) / z - hh / 2)), it = { t: 'i', id: uid(), blob: await saveBlob(blob), x: (p.rec.w - w) / 2, y, w, h: hh };
      setTool('lasso'); setItems(p, [...p.rec.items, it]); select(p, [it.id]); paint();
    } catch (e) { console.error(e); toast('This picture could not be opened'); }
  }
  async function moreMenu() {
    const v = await menu(note.title || 'Untitled', [['out', 'Export', 'out', 'As a PDF or as a Heft file'], ['pages', 'Pages: reorder or delete', 'pages'], ['palette', 'Paper and colours', 'look', 'Page colour, line colour, ruling'], ['gear', 'Note details', 'info', 'Title, course, delete']]);
    if (v === 'pages') overview();
    if (v === 'out') { await flush(); await exportNote(note); }
    if (v === 'info' && !await noteInfo(note)) { title.value = note.title; tell('title', note); }
    if (v === 'look' && await pageLook(note)) {
      for (const p of pages) { Object.assign(p.rec, look()); if (!p.rec.bg) p.rec.paper = note.paper; p.cache = p.thumb = null; syncTexts(p); mark(p); }
      drawTools(); paint();
    }
  }
  function overview() {
    return dialog('Pages', close => {
      const grid = h('div', { class: 'thumbs' });
      const draw = () => grid.replaceChildren(...pages.map((p, i) => {
        const im = h('button', { class: 'thumb', 'aria-label': 'Go to page ' + (i + 1), onclick: () => { close(); go(i); } });
        if (p.thumb?.of === p.rec.items) im.append(p.thumb.c); else pageToCanvas(p.rec, 300).then(c => { p.thumb = { of: p.rec.items, c }; im.append(c); });
        const move = d => () => { pages.splice(i + d, 0, pages.splice(i, 1)[0]); order(); draw(); };
        return h('figure', {}, im, h('figcaption', {}, h('b', {}, i + 1), ibtn('up', 'Move earlier', move(-1), { disabled: !i }), ibtn('down', 'Move later', move(1), { disabled: i === pages.length - 1 }),
          ibtn('trash', 'Delete page', async () => {
            if (!await ask('Delete page ' + (i + 1) + '?', 'This cannot be undone.', 'Delete page', true)) return;
            const [x] = pages.splice(i, 1); x.layer?.remove(); for (const s of [undo, redo]) for (let k = s.length; k--;) if (s[k].rec === x.rec) s.splice(k, 1);
            recs.delete(x.rec.id); doc.dirty.delete(x.rec); await remove('pages', x.rec.id); await order(); drawTools(); draw();
          }, { disabled: pages.length < 2 })));
      }));
      draw(); return grid;
    }, 'wide');
  }

  // The same note open in the other half: follow what is written there, but redraw only in pauses
  const later = debounce(() => { if (!closed) paint(); }, 350);
  const onPage = ({ detail: d }) => {
    if (d.from === stage) return; const p = pages.find(p => p.rec === d.rec); if (!p) return;
    p.cache = null; if (sel?.p === p && !act) select(null); syncTexts(p); undoState(); later();
  };
  const onOrder = ({ detail: d }) => {
    if (d.id !== note.id || d.from === stage) return;
    const old = new Map(pages.map(p => [p.rec.id, p])); pages = note.pageIds.map(id => old.get(id) || (recs.has(id) && wrap(recs.get(id)))).filter(Boolean);
    for (const p of old.values()) if (!pages.includes(p)) p.layer?.remove();
    select(null); pages.forEach(syncTexts); layout(); undoState(); paint();
  };
  const onPen = ({ detail }) => { if (detail !== stage) { touches.clear(); if (act) { act.cancel(); act = null; drawLive(); } } };
  const onTitle = ({ detail: n }) => { if (n === note && title.value !== n.title) title.value = n.title; };
  const ears = [['heft-page', onPage], ['heft-order', onOrder], ['heft-tools', onTools], ['heft-pen', onPen], ['heft-title', onTitle]];
  for (const [n, f] of ears) addEventListener(n, f);

  layout(); pages.forEach(syncTexts); drawTools(); drawZoom();
  const ro = new ResizeObserver(resize); ro.observe(stage);
  const flush = async () => { box()?.blur(); await saveNote.flush(); await savePages.flush(); };
  return { note, head, pane: stage, key, flush, ready: resize, async close() {
    closePop(); await flush(); closed = true; both.penDown = false; if (vw) spots.set(note.id, (vh / 2 - cy) / z);
    for (const [n, f] of ears) removeEventListener(n, f);
    clearTimeout(settle); cancelAnimationFrame(glide); ro.disconnect(); stage.remove(); if (!--doc.users) docs.delete(note.id); } };
}

// Opens a PDF and asks about landscape pages that hold two sheets side by side
export async function importPdf(file) {
  try {
    toast('Opening the PDF…'); const doc = await openPdf(file); let split = false;
    if (await pdfIsLandscape(doc)) {
      const v = await menu('This PDF has landscape pages', [['pdf', 'Keep them as they are', 'keep', 'The page is as wide as the sheet, with no empty borders'], ['pages', 'Cut each one into two pages', 'split', 'For sheets with two pages side by side']]);
      if (!v) { doc.destroy(); return; } split = v === 'split';
    }
    const out = await pdfToPages(doc, split, (i, n) => toast(`Importing page ${i} of ${n}…`)); doc.destroy(); toast('PDF imported'); return out;
  } catch (e) { console.error(e); toast(e?.name === 'PasswordException' ? 'This PDF is protected with a password' : 'This PDF could not be opened'); }
}
