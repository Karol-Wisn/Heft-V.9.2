// Typed notes: one long sheet with formatting, for phone and PC keyboards.
import { h, ibtn, toast, menu, pickFiles, debounce } from './ui.js';
import { save, saveBlob, get } from './db.js';
import { makeEditable, formatBar, sanitize } from './richtext.js';
import { fileToCanvas } from './scan.js';
import { isDark } from './color.js';
import { exportNote } from './share.js';

function paint(note, paper, text) {
  paper.style.background = note.color || '';
  text.classList.toggle('dark', !!note.color && isDark(note.color)); text.classList.toggle('light', !!note.color && !isDark(note.color));
}

export async function openTyped(note, { pickNote, showLinks, noteInfo, pageLook, leave, beside }) {
  const urls = [];
  const store = debounce(() => { note.html = sanitize(ed.innerHTML); return save('notes', note); }, 400);
  const ed = h('div', { class: 'sheet', 'data-hint': 'Start writing…', 'aria-label': 'Note text' });
  const hint = () => ed.classList.toggle('empty', !ed.textContent.trim() && !ed.querySelector('img,li'));
  const changed = () => { hint(); store(); };
  ed.innerHTML = sanitize(note.html); makeEditable(ed, changed);
  const show = async () => { for (const i of ed.querySelectorAll('img[data-blob]')) if (!i.src) { const b = await get('blobs', i.dataset.blob); if (b) { i.src = URL.createObjectURL(b.data); urls.push(i.src); } } };
  const image = async () => {
    const s = getSelection(), r = s.rangeCount && ed.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    const [f] = await pickFiles('image/*'); if (!f) return;
    try {
      const c = await fileToCanvas(f, 1600), blob = await new Promise(ok => c.toBlob(ok, f.type === 'image/png' ? 'image/png' : 'image/jpeg', .88));
      const im = h('img', { 'data-blob': await saveBlob(blob) }), p = h('p', {}, im), after = h('p', {}, h('br'));
      let at = r && (r.endContainer.nodeType === 3 ? r.endContainer.parentElement : r.endContainer); while (at && at !== ed && at.parentElement !== ed) at = at.parentElement;
      if (at && at !== ed) at.after(p, after); else ed.append(p, after);
      await show(); changed();
    } catch (e) { console.error(e); toast('This picture could not be opened'); }
  };
  const title = h('input', { class: 'title', value: note.title, placeholder: 'Untitled', 'aria-label': 'Title', oninput: () => { note.title = title.value; store(); dispatchEvent(new CustomEvent('heft-title', { detail: note })); } });
  const ptitle = h('h1', { class: 'printtitle' }), pane = h('div', { class: 'paper', onclick: e => { if (e.target === e.currentTarget) ed.focus(); } }, ptitle, ed);
  const head = h('div', { class: 'head' },
    h('div', { class: 'bar' }, ibtn('back', 'Back to notes', leave), title,
      ibtn('undo', 'Undo', () => { ed.focus(); document.execCommand('undo'); }), ibtn('redo', 'Redo', () => { ed.focus(); document.execCommand('redo'); }),
      ibtn('split', 'Split screen', beside), ibtn('link', 'Links', () => showLinks(note)),
      ibtn('more', 'More', async () => {
        const v = await menu(note.title || 'Untitled', [['pdf', 'Print or save as PDF', 'pdf'], ['out', 'Export', 'out', 'As a text file or as a Heft file'], ['palette', 'Page colour', 'look'], ['gear', 'Note details', 'info', 'Title, course, delete']]);
        if (v === 'look' && await pageLook(note)) paint(note, pane, ed);
        if (v === 'out') { await store.flush(); await exportNote(note); }
        if (v === 'pdf') setTimeout(() => print(), 100); if (v === 'info' && !await noteInfo(note)) { title.value = note.title; dispatchEvent(new CustomEvent('heft-title', { detail: note })); }
      })),
    formatBar(() => ed, changed, pickNote, image));
  paint(note, pane, ed);
  const before = () => { ptitle.textContent = note.title; }; addEventListener('beforeprint', before);
  hint(); show();
  return { note, head, pane, key() {}, ready() { if (!note.html) (note.title ? ed : title).focus(); }, flush: () => store.flush(), async close() { await store.flush(); pane.remove(); urls.forEach(u => URL.revokeObjectURL(u)); removeEventListener('beforeprint', before); } };
}
