const I = {
  light: 'M13 3L5 14h6l-1 7 9-12h-6z',
  cut: 'M7 3.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM7 15.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM9 7.5l11 9.5M9 16.5L20 7', scratch: 'M4 15L9 6l1 11 4-11 1 11 5-9',
  out: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', in: 'M12 4v11M8 11l4 4 4-4M5 13v7h14v-7', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  palette: 'M12 4a8 8 0 100 16c1.500 0 2-1 1.500-2.200-.6-1.500.3-2.800 2-2.800H18c1.500 0 2-1.200 2-3 0-4.500-3.600-8-8-8zM8 11h.01M11 8h.01M15 9h.01M8 15h.01',
  split: 'M4 5h16v14H4zM12 5v14', swap: 'M7 5L4 8l3 3M4 8h15M17 13l3 3-3 3M20 16H5', down2: 'M7 10l5 5 5-5', minus: 'M5 12h14',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', unlock: 'M6 11h12v9H6zM8 11V7a4 4 0 017.5-2',
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3',
  pen: 'M4 20l1-5L16 4l4 4L9 19l-5 1zM13.5 6.5l4 4', marker: 'M9 14l-3 3v2h5l2-2M9 14l8-10 4 3.5L13 17zM3 21h10',
  eraser: 'M8 19l-4-4a1.5 1.5 0 010-2l8.5-8.500a1.5 1.5 0 012 0l5 5a1.5 1.5 0 010 2L12 19zM8.5 8.500l7 7M7 19h13',
  lasso: 'M7 16.500C4.5 15.5 3 13.5 3 11c0-4 4-7 9-7s9 3 9 7-4 7-9 7c-.8 0-1.5 0-2.2-.2M7 14.500a2 2 0 110 4 2 2 0 010-4zM7 18.500c0 1.5-.5 2.5-2 3',
  text: 'M5 7V5h14v2M12 5v14M9 19h6', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  hand: 'M8 13V6.500a1.5 1.5 0 013 0V11M11 11V4.500a1.5 1.5 0 013 0V11M14 11V6a1.5 1.5 0 013 0v7.500c0 4-2.5 6.5-6 6.5-3 0-4.5-1.5-6-4l-2-3.500c-.8-1.5 1-2.5 2-1.300L8 13',
  finger: 'M10 12V5.500a1.5 1.5 0 013 0V11l4.5 1c1 .3 1.5 1 1.5 2l-1 6h-7l-4-5c-.8-1.2.8-2.6 2-1.600zM4 6c2-3 4-3 5-3',
  link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  more: 'M5 12h.01M12 12h.01M19 12h.01', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', camera: 'M4 8h4l1.5-3h5L16 8h4v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', pages: 'M8 4h11v13H8zM5 8v12h11', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', paste: 'M8 5H5v15h14V5h-3M9 3h6v4H9z', gear: 'M4 7h10M18 7h2M16 5v4M4 17h2M10 17h10M8 15v4',
  rotate: 'M19 12a7 7 0 11-2-5M19 3v5h-5', ul: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  ol: 'M10 6h10M10 12h10M10 18h10M4 4.500l1.5-.5v5M4 15h2.500L4 19h2.5', check: 'M4 5h6v6H4zM5.5 8l1.2 1.200L9 6.500M13 8h7M4 14h6v6H4zM13 17h7'
};
const NS = 'http://www.w3.org/2000/svg';
export function icon(name) {
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', I[name]); s.append(p);
  return s;
}

// h('button', {class:'x', onclick:fn}, 'text', childNode)
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (k in e && !['list', 'style', 'type', 'class'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
export const ibtn = (ic, label, onclick, props = {}) =>
  h('button', { type: 'button', class: 'ib', title: label, 'aria-label': label, onclick, ...props }, icon(ic));

let toastTimer;
export function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) document.body.append(t = h('div', { class: 'toast', role: 'status' }));
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}

// Opens a dialog. build(close) returns its content; resolves with close(value).
export function dialog(title, build, cls = '') {
  return new Promise(res => {
    let value;
    const d = h('dialog', { class: 'dlg ' + cls });
    const close = v => { value = v; d.close(); };
    d.append(h('header', {}, h('h2', {}, title), ibtn('close', 'Close', () => close())), h('div', { class: 'body' }, build(close)));
    d.addEventListener('close', () => { d.remove(); res(value); });
    d.addEventListener('pointerdown', e => { if (e.target === d && !cls.includes('full')) close(); });
    document.body.append(d); d.showModal();
  });
}
// A small panel right below a button. Tapping anywhere else closes it, and that tap still counts.
// The button carries data-pop=id; find() returns it, because toolbars are redrawn while the panel is open.
let pop = null;
export const closePop = () => pop?.close();
export function popup(id, find, label, ...kids) {
  const same = pop?.id === id; closePop(); if (same) return;
  const el = h('div', { class: 'pop', role: 'group', 'aria-label': label }, ...kids);
  const away = e => { if (!el.contains(e.target) && !e.target.closest?.(`[data-pop="${id}"]`)) closePop(); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); find()?.focus(); } };
  const on = [['pointerdown', away], ['keydown', esc], ['resize', () => closePop()]];
  for (const [n, f] of on) addEventListener(n, f, true);
  pop = { id, close() { pop = null; el.remove(); for (const [n, f] of on) removeEventListener(n, f, true); } };
  document.body.append(el);
  const r = find().getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.left + r.width / 2 - el.offsetWidth / 2)) + 'px';
  el.style.top = r.bottom + 6 + 'px';
}
export const ask = (title, text, yes, danger) => dialog(title, close => [
  h('p', {}, text),
  h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => close(false) }, 'Cancel'),
    h('button', { class: 'btn ' + (danger ? 'danger' : 'main'), onclick: () => close(true) }, yes))
]);
export const menu = (title, items) => dialog(title, close => h('div', { class: 'menu' }, items.filter(Boolean).map(([ic, label, val, hint]) =>
  h('button', { onclick: () => close(val) }, icon(ic), h('span', {}, label, hint && h('small', {}, hint))))));

export function pickFiles(accept, { multiple = false, camera = false } = {}) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept, multiple, hidden: true });
    if (camera) i.setAttribute('capture', 'environment');
    i.onchange = () => { res([...i.files]); i.remove(); };
    i.oncancel = () => { res([]); i.remove(); };
    document.body.append(i); i.click();
  });
}
export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|]+/g, '-') });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const debounce = (fn, ms) => {
  let t; const d = () => { clearTimeout(t); t = setTimeout(() => { t = 0; fn(); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = 0; return fn(); } };
  return d;
};
export const today = () => localDate(new Date());
export const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
