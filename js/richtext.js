import { h, ibtn } from './ui.js';

// Shared by the screen and the PDF export, so both look the same.
export const TEXT_CSS = `
.rich{font:18px/1.5 system-ui,"Segoe UI",Roboto,sans-serif;color:#17191c;overflow-wrap:anywhere}
.rich>*:first-child{margin-top:0}.rich>*:last-child{margin-bottom:0}
.rich p,.rich div{margin:0 0 .35em}
.rich h1{font-size:1.75em;line-height:1.2;margin:.5em 0 .3em;font-weight:700}
.rich h2{font-size:1.3em;line-height:1.25;margin:.6em 0 .25em;font-weight:700}
.rich ul,.rich ol{margin:.2em 0 .5em;padding-left:1.5em}
.rich ul.check{list-style:none;padding-left:0}
.rich ul.check>li{position:relative;padding-left:1.7em}
.rich ul.check>li::before{content:"";position:absolute;left:.1em;top:.25em;width:.95em;height:.95em;border:2px solid #6b737c;border-radius:4px;box-sizing:border-box}
.rich ul.check>li.done{color:#7b838b;text-decoration:line-through}
.rich ul.check>li.done::before{background:#1c46d6;border-color:#1c46d6}
.rich a[data-note]{color:#1c46d6;font-weight:600;text-decoration:underline;text-underline-offset:.15em}
.rich img{max-width:100%;border-radius:4px}
.rich.dark{color:#eceef0}.rich.dark a[data-note]{color:#8fa9ff}
.rich.dark ul.check>li::before{border-color:#a3abb4}.rich.dark ul.check>li.done{color:#9aa2ab}
.rich.dark ul.check>li.done::before{background:#7d9bff;border-color:#7d9bff}`;

const OK = new Set(['P', 'DIV', 'BR', 'H1', 'H2', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'A', 'IMG', 'SPAN']);
// Keeps only known-safe tags and attributes, also for text from imported backups.
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const walk = n => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1 || ['SCRIPT', 'STYLE', 'TEMPLATE'].includes(c.tagName.toUpperCase())) { c.remove(); continue; }
      walk(c);
      const a = { note: c.getAttribute('data-note'), blob: c.getAttribute('data-blob'), check: c.classList.contains('check'), done: c.classList.contains('done') };
      if (!OK.has(c.tagName) || (c.tagName === 'A' && !a.note) || (c.tagName === 'IMG' && !a.blob)) { c.replaceWith(...c.childNodes); continue; }
      for (const x of [...c.attributes]) c.removeAttribute(x.name);
      if (c.tagName === 'A') { c.setAttribute('data-note', a.note); c.setAttribute('contenteditable', 'false'); }
      if (c.tagName === 'IMG') c.setAttribute('data-blob', a.blob);
      if (c.tagName === 'UL' && a.check) c.className = 'check';
      if (c.tagName === 'LI' && a.done) c.className = 'done';
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
export const plain = html => {
  const d = new DOMParser().parseFromString((html || '').replace(/<(\/p|\/li|\/h\d|br|\/div)[^>]*>/g, ' $&'), 'text/html');
  return d.body.textContent.replace(/\s+/g, ' ').trim();
};
export const linksIn = html => [...(html || '').matchAll(/data-note="([^"]+)"/g)].map(m => m[1]);

const cmd = (c, v) => document.execCommand(c, false, v);
// Chromium paints copied text and background colours onto text it moves around; that made it unreadable
const unpaint = el => el.querySelectorAll('[style]').forEach(e => e.removeAttribute('style'));
export function makeEditable(el, onChange) {
  el.classList.add('rich'); el.contentEditable = 'true'; el.spellcheck = false;
  el.addEventListener('focus', () => { cmd('defaultParagraphSeparator', 'p'); cmd('styleWithCSS', false); });
  el.addEventListener('paste', e => { e.preventDefault(); cmd('insertText', e.clipboardData.getData('text/plain')); });
  el.addEventListener('drop', e => e.preventDefault());
  el.addEventListener('input', e => {
    if (e.inputType === 'insertParagraph') here()?.closest('li.done')?.classList.remove('done');
    unpaint(el); onChange();
  });
  el.addEventListener('click', e => {
    const li = e.target.closest?.('ul.check>li');
    if (li && el.isContentEditable && e.clientX - li.getBoundingClientRect().left < 30 * (li.getBoundingClientRect().width / li.offsetWidth || 1)) {
      li.classList.toggle('done'); if (!li.className) li.removeAttribute('class'); onChange();
    }
  });
}
const here = () => { const n = getSelection().anchorNode; return n?.nodeType === 3 ? n.parentElement : n; };

// Chromium puts new lists inside the paragraph and moves the cursor to the start; undo both.
function toggleList(kind) {
  const cur = here()?.closest('ul,ol'), want = kind === 'insertOrderedList' ? 'ol' : 'ul';
  if (cur && cur.tagName.toLowerCase() !== want) { // change the whole list, keep the cursor where it is
    const g = getSelection(), at = [g.anchorNode, g.anchorOffset, g.focusNode, g.focusOffset], next = document.createElement(want);
    cur.querySelectorAll('li.done').forEach(l => l.removeAttribute('class'));
    next.append(...cur.childNodes); cur.replaceWith(next); if (at[0].isConnected && at[2].isConnected) g.setBaseAndExtent(...at); return;
  }
  const s = getSelection(), block = here()?.closest('li,p,h1,h2,div'); let at = null;
  if (s.isCollapsed && block) { const r = document.createRange(); r.selectNodeContents(block); r.setEnd(s.anchorNode, s.anchorOffset); at = r.toString().length; }
  cmd(kind);
  const li = here()?.closest('li'), list = li?.parentElement, box = list?.parentElement;
  if (box?.tagName === 'P') box.replaceWith(...box.childNodes);
  if (at == null) return;
  const home = li || here()?.closest('p,h1,h2') || here(); if (!home) return;
  const w = document.createTreeWalker(home, NodeFilter.SHOW_TEXT); let n, last = null;
  while ((n = w.nextNode())) { last = n; if (at <= n.length) break; at -= n.length; }
  if (last) s.collapse(last, Math.min(at, last.length));
}
// target() returns the element being edited; pickNote() lets the user choose a note to link.
export function formatBar(target, onChange, pickNote, onImage) {
  const run = fn => () => { const t = target(); if (!t) return; if (!t.contains(getSelection().anchorNode)) t.focus(); fn(); unpaint(t); onChange(); };
  const block = tag => run(() => cmd('formatBlock', here()?.closest(tag) ? 'p' : tag));
  const t = (label, title, fn, cls = '') => h('button', { type: 'button', class: 'ib tx ' + cls, title, 'aria-label': title, onclick: fn }, label);
  const check = run(() => {
    const ul = here()?.closest('ul');
    if (ul && !ul.classList.contains('check')) { ul.classList.add('check'); return; }
    toggleList('insertUnorderedList');
    if (!ul) here()?.closest('ul')?.classList.add('check');
  });
  const bullets = run(() => {
    const ul = here()?.closest('ul.check');
    if (ul) ul.removeAttribute('class'); else toggleList('insertUnorderedList');
  });
  const link = async () => {
    const el = target(); if (!el) return;
    const s = getSelection(); let r = s.rangeCount && el.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    const n = await pickNote(); if (!n) return;
    el.focus();
    if (!r) { r = document.createRange(); r.selectNodeContents(el); r.collapse(false); }
    r.deleteContents();
    const a = h('a', {}, n.title || 'Untitled'), sp = document.createTextNode('\u00a0');
    a.setAttribute('data-note', n.id); a.setAttribute('contenteditable', 'false');
    r.insertNode(sp); r.insertNode(a);
    s.removeAllRanges(); const e = document.createRange(); e.setStartAfter(sp); s.addRange(e);
    onChange();
  };
  return h('div', { class: 'fmt', onpointerdown: e => e.preventDefault(), onmousedown: e => e.preventDefault() },
    t('H1', 'Big heading', block('h1')), t('H2', 'Small heading', block('h2')),
    t('B', 'Bold', run(() => cmd('bold')), 'b'), t('I', 'Italic', run(() => cmd('italic')), 'i'), t('U', 'Underline', run(() => cmd('underline')), 'u'),
    ibtn('ul', 'Bullet list', bullets), ibtn('ol', 'Numbered list', run(() => toggleList('insertOrderedList'))), ibtn('check', 'Checklist', check),
    ibtn('link', 'Link to another note', link), onImage && ibtn('image', 'Insert image', onImage));
}
