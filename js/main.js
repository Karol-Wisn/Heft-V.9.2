import { get, pref } from './db.js';
import { h, icon, ibtn, toast } from './ui.js';
import { TEXT_CSS } from './richtext.js';
import { openHome, noteInfo, pickNote, pickBeside, pageLook, applyTheme, emptyOldTrash, showLinks } from './home.js';
import { openCalendar } from './calendar.js';
import { openGrades } from './grades.js';
import { openInk } from './editor.js';
import { openTyped } from './typed.js';

document.head.append(Object.assign(document.createElement('style'), { textContent: TEXT_CSS }));
const root = document.getElementById('app');
let page = null; // home, calendar or grades
let main = null, side = null, active = null, nextSide = null, busy = Promise.resolve();
// Everything that opens or closes a note runs one after the other
const run = fn => (busy = busy.then(fn).catch(e => { console.error(e); toast('Something went wrong. Reload the app.'); }));

/* ---------- the frame: tools on top, one or two notes below ---------- */
const slot = h('div', { class: 'slot' }), work = h('div', { class: 'work' }), frame = h('div', { class: 'editor' }, slot, work);
const grip = h('div', { class: 'grip', role: 'separator', 'aria-label': 'Drag to resize, double tap to swap sides' });
const goto = id => { location.hash = '#/note/' + id; };

function setActive(half) { // the tools on top always belong to the half you touched last
  if (!half || active === half) return; active = half;
  slot.replaceChildren(half.view.head);
  for (const x of [main, side]) x?.el.classList.toggle('active', x === half);
  document.title = (half.view.note.title || 'Untitled') + ' · Heft';
}
async function makeHalf(note, isSide) {
  const half = { id: note.id };
  half.view = await (note.kind === 'text' ? openTyped : openInk)(note, {
    pageLook, pickNote: () => pickNote([note.id]), beside: () => choose(false), leave: () => { location.hash = '#/'; },
    showLinks: n => showLinks(n, openSide, id => openIn(half, id)),
    // called before a note goes to the trash: close it, then return what happens afterwards
    noteInfo: n => noteInfo(n, async () => { if (half === side && main.id !== n.id) { await run(closeSide); return; } await run(closeAll); return () => { location.hash = '#/'; }; })
  });
  half.name = h('span', {}, half.view.note.title || 'Untitled');
  half.el = h('section', { class: 'half' + (isSide ? ' side' : ''), 'aria-label': isSide ? 'Second note' : 'Note' }, h('div', { class: 'strip' },
    h('button', { class: 'sidename', title: 'Show something else here', onclick: () => choose(half === main) }, half.name, icon('down2')),
    ibtn('swap', 'Swap sides', swap), ibtn('close', 'Close this half', () => shut(half))), half.view.pane);
  half.el.addEventListener('pointerdown', () => setActive(half), true); half.el.addEventListener('focusin', () => setActive(half));
  return half;
}
const openIn = (half, id) => half === side ? openSide(id) : goto(id);
const openSide = id => run(() => showSide(id));
async function showSide(id) {
  if (!id || !main) return;
  const note = await get('notes', id); if (!note || note.trashed) return toast(note ? 'This note is in the trash' : 'This note no longer exists');
  if (note.kind === 'text' && id === main.id) return toast('This note is already open here');
  await closeSide(); side = await makeHalf(note, true);
  work.append(side.el, grip); arrange(); side.view.ready(); setActive(main); slot.replaceChildren(main.view.head);
}
function arrange() {
  frame.classList.toggle('two', !!side); work.classList.toggle('right', pref.get('sideRight', false)); work.style.setProperty('--s', pref.get('sideSize', .5) * 100 + '%');
}
const swap = () => { pref.set('sideRight', !pref.get('sideRight', false)); arrange(); };
async function closeSide() {
  const s = side; side = null; if (!s) return;
  if (active === s) { active = null; setActive(main); }
  s.el.remove(); grip.remove(); arrange(); await s.view.close();
}
async function closeAll() { await closeSide(); const m = main; main = active = null; if (m) { m.el.remove(); await m.view.close(); } }
// Closes one half; the other one gets the whole screen
function shut(half) {
  if (half === side) return run(closeSide);
  const id = side?.id; if (!id) return; if (id === main.id) return run(closeSide); goto(id); run(closeSide);
}
async function choose(forMain) {
  if (!main) return; const other = forMain ? side : main, id = await pickBeside(other.view.note); if (id) forMain ? goto(id) : openSide(id);
}
addEventListener('heft-title', ({ detail: n }) => { for (const x of [main, side]) if (x?.view.note === n) x.name.textContent = n.title || 'Untitled'; });

let drag = null, tapped = 0;
grip.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, k: null, out: '' }; try { grip.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); };
grip.onpointermove = e => {
  if (!drag || (drag.k == null && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7)) return; const r = work.getBoundingClientRect(), col = getComputedStyle(work).flexDirection.startsWith('column');
  let k = col ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; if (pref.get('sideRight', false)) k = 1 - k;
  drag.k = k = Math.min(.95, Math.max(.05, k)); work.dataset.out = drag.out = k < .14 ? 'side' : k > .86 ? 'main' : ''; work.style.setProperty('--s', k * 100 + '%');
};
grip.onpointerup = () => {
  const d = drag; drag = null; if (!d) return; work.dataset.out = '';
  if (d.k == null) { const now = performance.now(); if (now - tapped < 420) { tapped = 0; swap(); } else tapped = now; return; } // two quick taps swap the sides
  if (d.out) return shut(d.out === 'side' ? side : main); // dragged to the edge: that half closes
  pref.set('sideSize', Math.min(.8, Math.max(.2, d.k))); arrange();
};
grip.onpointercancel = () => { drag = null; work.dataset.out = ''; arrange(); };

/* ---------- which screen ---------- */
async function show() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (page) { page.close(); page = null; }
  const id = location.hash.match(/^#\/note\/([\w-]+)$/)?.[1], found = id && await get('notes', id), note = found?.trashed ? null : found;
  if (id && !note) { toast(found ? 'This note is in the trash' : 'This note no longer exists'); history.replaceState(null, '', '#/'); }
  const want = nextSide; nextSide = null;
  if (!note) {
    await closeAll(); if (fresh) { location.reload(); return; } document.title = 'Heft';
    const open = { '#/calendar': openCalendar, '#/grades': openGrades }[location.hash] || openHome;
    page = await open(root, { openPair: (a, b) => { nextSide = b; goto(a); } }); return;
  }
  if (main?.id === id && !want) return;
  if (want || (side?.id === id && note.kind === 'text')) await closeSide();
  const old = main, next = await makeHalf(note, false);
  if (old) { old.el.remove(); await old.view.close(); }
  main = next; active = null; work.prepend(main.el); if (!frame.isConnected) root.replaceChildren(frame);
  arrange(); setActive(main); main.view.ready();
  if (want) await showSide(want);
}
// A new version was loaded in the background: start it now, or when the open note is closed
let fresh = false;
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = true; if (!main && !document.querySelector('dialog[open]')) location.reload(); else toast('Heft was updated. Go back to your notes to start the new version'); });
const route = () => run(show);
const flush = () => { main?.view.flush(); side?.view.flush(); };
addEventListener('hashchange', route);
document.addEventListener('keydown', e => { if (active && !document.querySelector('dialog[open]')) active.view.key(e); });
document.addEventListener('click', e => { const a = e.target.closest?.('a[data-note]'); if (a) { e.preventDefault(); openIn(a.closest('.side') ? side : main, a.dataset.note); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}); });
addEventListener('pagehide', flush);
applyTheme(); emptyOldTrash().catch(e => console.error(e)); route();
navigator.storage?.persist?.(); // ask the browser never to clear the notes
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline mode unavailable', e));
