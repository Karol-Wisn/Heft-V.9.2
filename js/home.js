import { h, icon, ibtn, dialog, ask, menu, toast, pickFiles, today, localDate } from './ui.js';
import { uid, all, save, remove, removeNote, pref } from './db.js';
import { plain, linksIn } from './richtext.js';
import { newPage, PAPERS, importPdf } from './editor.js';
import { scan } from './scan.js';
import { photograph } from './camera.js';
import { VERSION } from './version.js';
import { saveBackup, loadBackup, openHeftFile } from './backup.js';
import { exportNote } from './share.js';
import { drawPage } from './render.js';
import { onColor } from './color.js';

export const COLORS = ['#c8372d', '#e07b12', '#1e7f52', '#1c6fb5', '#5146b8', '#b83a78', '#7a5c43', '#30353d'];
const KEEP = 30; // days in the trash
const liveNotes = async () => (await all('notes')).filter(n => !n.trashed);
async function trashNote(n) { n.trashed = Date.now(); await save('notes', n); toast('Moved to the trash. You can get it back for ' + KEEP + ' days'); }
export async function emptyOldTrash() { for (const n of await all('notes')) if (n.trashed && Date.now() - n.trashed > KEEP * 864e5) await removeNote(n); }
export const applyTheme = () => { document.documentElement.style.colorScheme = pref.get('theme', '') || 'light dark'; };
// A row of colours with a free choice at the end. auto = label of the "automatic" choice
function swatches(list, value, pick, auto) {
  const row = h('div', { class: 'colors' }), mark = b => { for (const x of row.children) x.setAttribute('aria-pressed', String(x === b)); };
  if (auto) row.append(h('button', { type: 'button', class: 'btn autoc', 'aria-pressed': String(!value), onclick: e => { mark(e.currentTarget); pick(null); } }, auto));
  row.append(...list.map(([c, name]) => h('button', { type: 'button', class: 'sw', style: { '--c': c }, title: name, 'aria-label': name, 'aria-pressed': String(c === value), onclick: e => { mark(e.currentTarget); pick(c); } })));
  const own = !!value && !list.some(([c]) => c === value), any = h('label', { class: 'sw any', title: 'Own colour', style: { '--c': own ? value : 'transparent' }, 'aria-pressed': String(own) },
    h('input', { type: 'color', value: value || '#808080', 'aria-label': 'Own colour', oninput: e => { any.style.setProperty('--c', e.target.value); mark(any); pick(e.target.value); } }));
  row.append(any); return row;
}
const PAGES = [['#ffffff', 'White'], ['#fbf1d9', 'Cream'], ['#e2e5e7', 'Grey'], ['#e1eee0', 'Pale green'], ['#2a2e33', 'Dark grey'], ['#15181b', 'Almost black'], ['#000000', 'Black']];
const RULES = [['#c3d2e2', 'Pale blue'], ['#9aa3ad', 'Grey'], ['#e3a9a4', 'Pale red'], ['#4a5159', 'Dark grey'], ['#34507a', 'Dark blue']];
// Page colour, line colour and ruling. Resolves true when something was saved.
export function pageLook(note) {
  const ink = note.kind === 'ink', v = { paper: note.paper || 'lined', color: note.color || (ink ? '#ffffff' : null), line: note.line || null, tint: note.tint ?? true };
  return dialog(ink ? 'Paper and colours' : 'Page colour', close => {
    const cv = h('canvas', { class: 'preview', width: 840, height: 260 }), wave = (y, c, hl) => ({ t: 's', c, w: hl ? 18 : 3, hl, p: Array.from({ length: 40 }, (_, i) => [40 + i * 5, y + (hl ? 0 : 9 * Math.sin(i / 1.7)), .5]).flat() });
    const draw = () => { const x = cv.getContext('2d'); x.setTransform(2, 0, 0, 2, 0, 0); drawPage(x, { w: 420, h: 130, paper: ink ? v.paper : 'blank', color: v.color, line: v.line, items: [wave(80, '#ffe45c', 1), wave(48, '#17191c'), wave(80, '#1c46d6')] }); };
    const every = h('input', { type: 'checkbox' }), tint = h('input', { type: 'checkbox', checked: v.tint, onchange: e => { v.tint = e.target.checked; } });
    draw();
    return h('form', { onsubmit: async e => {
      e.preventDefault(); Object.assign(note, v); await save('notes', note);
      if (every.checked) { if (ink) { pref.set('paper', v.paper); pref.set('look', { color: v.color, line: v.line, tint: v.tint }); } else pref.set('typedColor', v.color); } close(true);
    } }, cv, h('div', { class: 'field' }, h('span', {}, 'Page'), swatches(PAGES, v.color, c => { v.color = c; draw(); }, !ink && 'Automatic')),
      ink && h('div', { class: 'field' }, h('span', {}, 'Lines'), swatches(RULES, v.line, c => { v.line = c; draw(); }, 'Automatic')),
      ink && field('Ruling', h('select', { onchange: e => { v.paper = e.target.value; draw(); } }, ...PAPERS.map(([k, l]) => h('option', { value: k, selected: k === v.paper }, l)))),
      ink && h('label', { class: 'tick' }, tint, h('span', {}, 'Colour worksheets and PDFs too', h('small', {}, 'On dark pages, their pictures look like negatives'))),
      h('label', { class: 'tick' }, every, ink ? 'Use for all new notebooks' : 'Use for all new typed notes'), formEnd(close, 'Save'));
  });
}
function trash(redraw) {
  return dialog('Trash', close => {
    const box = h('div');
    const draw = async () => {
      const list = (await all('notes')).filter(n => n.trashed).sort((a, b) => b.trashed - a.trashed);
      box.replaceChildren(h('p', { class: 'quiet' }, list.length ? `Notes are deleted for good after ${KEEP} days here.` : 'The trash is empty. Deleted notes stay here for ' + KEEP + ' days.'),
        ...list.map(n => { const left = Math.max(1, KEEP - Math.floor((Date.now() - n.trashed) / 864e5)); return h('div', { class: 'lrow trow' }, h('span', {}, h('b', {}, n.title || 'Untitled'), h('small', {}, `${left} ${left === 1 ? 'day' : 'days'} left`)),
          h('button', { class: 'btn', onclick: async () => { delete n.trashed; await save('notes', n); toast('Note is back'); draw(); redraw(); } }, 'Restore'),
          ibtn('trash', 'Delete for good', async () => { if (await ask('Delete for good?', `“${n.title || 'Untitled'}” cannot be brought back after this.`, 'Delete for good', true)) { await removeNote(n); draw(); } })); }),
        list.length > 1 ? h('div', { class: 'row end' }, h('button', { class: 'btn danger', onclick: async () => { if (await ask('Empty the trash?', `${list.length} notes will be deleted for good. They cannot be brought back.`, 'Empty trash', true)) { for (const n of list) await removeNote(n); draw(); } } }, 'Empty trash')) : '');
    };
    draw(); return box;
  });
}
// Runs fn after a long press, or a right click with the mouse
function onHold(el, fn) {
  let t = 0, at = null, held = 0; const stop = () => { clearTimeout(t); t = 0; };
  const fire = () => { stop(); if (performance.now() - held < 900 && held) return; held = performance.now(); navigator.userActivation?.hasBeenActive && navigator.vibrate?.(12); fn(); };
  el.addEventListener('pointerdown', e => { held = 0; if (e.button) return; at = [e.clientX, e.clientY]; stop(); t = setTimeout(fire, 480); });
  el.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 10) stop(); });
  for (const x of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(x, stop);
  el.addEventListener('contextmenu', e => { e.preventDefault(); fire(); });
  el.addEventListener('click', e => { if (held) { e.preventDefault(); e.stopImmediatePropagation(); held = 0; } }, true);
}
const go = id => { location.hash = '#/note/' + id; };
export const courseSelect = (courses, value) => h('select', {}, h('option', { value: '' }, 'No course'), ...courses.map(c => h('option', { value: c.id, selected: c.id === value }, c.name)));
export const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
export const formEnd = (close, label, extra) => h('div', { class: 'row end' }, extra, h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn main' }, label));

/* ---------- notes ---------- */
async function createNote(courseId) {
  const kind = await menu('New note', [['pen', 'Handwritten notebook', 'ink', 'Pages for the pen, with text boxes and pictures'], ['text', 'Typed note', 'text', 'Headings, lists, checkboxes and pictures'], ['camera', 'Photograph a worksheet', 'cam', 'Best quality: your camera app takes the photo, Heft finds the sheet'], ['light', 'Quick scan', 'live', 'Shows the outline of the sheet live'], ['image', 'Worksheet from a picture', 'pic'], ['in', 'Import', 'in', 'PDF, picture, text or a Heft file']]);
  if (!kind) return; if (kind === 'in') return importFiles(courseId);
  let parts = [{ paper: pref.get('paper', 'lined') }], title = '';
  if (['cam', 'live', 'pic'].includes(kind)) { const [f] = kind === 'live' ? await photograph() : await pickFiles('image/*', { camera: kind === 'cam' }); parts = f && await scan(f); title = 'Worksheet ' + new Date().toLocaleDateString(); }
  if (!parts) return;
  go((await addNote(kind === 'text' ? 'text' : 'ink', title, courseId, parts)).id);
}
// Plain text or simple Markdown becomes a typed note
function textToHtml(t) {
  const box = h('div'); let list = null;
  for (const l of t.replace(/\r/g, '').slice(0, 2e6).split('\n')) {
    const m = l.match(/^(#{1,2}) +(.*)$/), c = l.match(/^\s*(?:[-*] )?\[( |x|X)\] +(.*)$/), u = !c && l.match(/^\s*[-*•] +(.*)$/), o = l.match(/^\s*\d+[.)] +(.*)$/);
    const kind = c ? 'check' : u ? 'ul' : o ? 'ol' : ''; if (!kind) list = null; else if (list?.kind !== kind) { list = { kind, el: h(kind === 'ol' ? 'ol' : 'ul', { class: kind === 'check' && 'check' }) }; box.append(list.el); }
    if (kind) list.el.append(h('li', { class: c && c[1] !== ' ' && 'done' }, (c?.[2] ?? u?.[1] ?? o?.[1]))); else if (m) box.append(h('h' + m[1].length, {}, m[2])); else if (l.trim()) box.append(h('p', {}, l));
  }
  return box.innerHTML;
}
async function importFiles(courseId) {
  const files = await pickFiles('', { multiple: true }); let last = null, n = 0;
  for (const f of files) {
    const name = f.name.replace(/\.[^.]+$/, ''), ext = f.name.split('.').pop().toLowerCase(); let note = null;
    try {
      if (ext === 'pdf' || f.type === 'application/pdf') { const parts = await importPdf(f); if (parts) note = await addNote('ink', name, courseId, parts); }
      else if (f.type.startsWith('image/')) { const parts = await scan(f); if (parts) note = await addNote('ink', name, courseId, parts); }
      else if (['txt', 'md', 'markdown'].includes(ext)) { note = await addNote('text', name, courseId, []); note.html = textToHtml(await f.text()); await save('notes', note); }
      else { const r = await openHeftFile(f); note = r.note; if (!note) { toast(`Backup loaded: ${r.count} items were new or newer`); n += 2; } }
    } catch (e) { console.error(e); toast(`“${f.name}” could not be imported`); }
    if (note) { last = note; n++; }
  }
  if (n === 1) go(last.id); else if (n) { if (last) toast(`${n} notes imported`); dispatchEvent(new Event('hashchange')); }
}
async function addNote(kind, title, courseId, parts) {
  const n = { id: uid(), title, courseId: courseId || null, kind, paper: pref.get('paper', 'lined'), ...(kind === 'ink' ? pref.get('look', {}) : { color: pref.get('typedColor', null) }), pageIds: [], links: [], created: Date.now() };
  if (n.kind === 'ink') for (const x of parts) { const p = newPage(n.id, { color: n.color, line: n.line, tint: n.tint, ...x }); await save('pages', p); n.pageIds.push(p.id); } else n.html = '';
  await save('notes', n); return n;
}
// Asks what to show in the other half of the screen; resolves with a note id
export async function pickBeside(note) {
  const v = await menu('Show beside this note', [['pages', 'Another note', 'note', 'From any course'], note.kind === 'ink' && ['copy', 'This note a second time', 'same', 'Two places of the same note at once'], ['pdf', 'Open a PDF', 'pdf', 'It is also saved as a note in this course']]);
  if (v === 'same') return note.id;
  if (v === 'note') return (await pickNote([note.id], 'Show beside this note'))?.id;
  if (v === 'pdf') { const [f] = await pickFiles('application/pdf,.pdf'), parts = f && await importPdf(f); if (parts) return (await addNote('ink', f.name.replace(/\.pdf$/i, ''), note.courseId, parts)).id; }
}
// Title, course, delete. Resolves true when the note was moved to the trash.
export async function noteInfo(note, leave) {
  const courses = await all('courses');
  const r = await dialog('Note details', close => {
    const t = h('input', { value: note.title, placeholder: 'Untitled' }), c = courseSelect(courses, note.courseId), day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    return h('form', { onsubmit: async e => { e.preventDefault(); note.title = t.value.trim(); note.courseId = c.value || null; await save('notes', note); close('ok'); } },
      field('Title', t), field('Course', c), h('p', { class: 'quiet' }, [note.kind === 'ink' ? note.pageIds.length + (note.pageIds.length === 1 ? ' page' : ' pages') : 'Typed note', note.created > 1 && 'created ' + day(note.created), 'changed ' + day(note.updated)].filter(Boolean).join(', ')),
      formEnd(close, 'Save', h('button', { type: 'button', class: 'btn danger left', onclick: () => close('del') }, 'Delete')));
  });
  if (r === 'del') { const after = await leave?.(); await trashNote(note); after?.(); return true; }
}
export async function pickNote(except, heading = 'Link to a note') {
  const notes = (await liveNotes()).filter(n => !except?.includes(n.id)).sort((a, b) => b.updated - a.updated), courses = new Map((await all('courses')).map(c => [c.id, c]));
  const used = [...courses.values()].filter(c => notes.some(n => n.courseId === c.id)).sort((a, b) => a.name.localeCompare(b.name)); let only = '';
  return dialog(heading, close => {
    const chips = h('div', { class: 'chips' }), chip = (id, name, c) => h('button', { class: 'chip', style: { '--c': c, '--on': c[0] === '#' ? onColor(c) : 'var(--bg)' }, 'aria-pressed': String(only === id), onclick: () => { only = id; draw(); } }, name);
    const list = h('div', { class: 'menu' }), q = h('input', { type: 'search', placeholder: 'Search by title or course', 'aria-label': 'Search notes', oninput: () => draw() });
    const draw = () => {
      const s = q.value.toLowerCase(), hit = notes.filter(n => (n.title + ' ' + (courses.get(n.courseId)?.name || '')).toLowerCase().includes(s) && (!only || n.courseId === only)).slice(0, 60);
      chips.replaceChildren(chip('', 'All', 'var(--ink)'), ...used.map(c => chip(c.id, c.name, c.color)));
      list.replaceChildren(...hit.map(n => h('button', { onclick: () => close(n) }, icon(n.kind === 'ink' ? 'pen' : 'text'), h('span', {}, n.title || 'Untitled', h('small', {}, courses.get(n.courseId)?.name || 'No course')))), hit.length ? '' : h('p', { class: 'quiet' }, 'No other notes found.'));
    };
    draw(); return [q, used.length > 0 && chips, list].filter(Boolean);
  });
}
export function showLinks(note, openBeside, open) {
  return dialog('Links', close => {
    const box = h('div', { class: 'links' });
    const draw = async () => {
      const notes = await liveNotes(), pages = await all('pages'), by = new Map(notes.map(n => [n.id, n]));
      const out = new Map(notes.map(n => [n.id, new Set([...(n.links || []), ...linksIn(n.html)])]));
      for (const p of pages) for (const i of p.items) if (i.html) linksIn(i.html).forEach(l => out.get(p.noteId)?.add(l));
      const row = (n, own) => h('div', { class: 'lrow' }, h('button', { class: 'golink', onclick: () => { close(); open(n.id); } }, icon(n.kind === 'ink' ? 'pen' : 'text'), n.title || 'Untitled'),
        ibtn('split', 'Open beside this note', () => { close(); openBeside(n.id); }),
        own && ibtn('close', 'Remove link', async () => { note.links = note.links.filter(l => l !== n.id); await save('notes', note); draw(); }));
      const mine = [...new Set([...(note.links || []), ...(out.get(note.id) || [])])].filter(id => by.has(id) && id !== note.id), back = notes.filter(n => n.id !== note.id && out.get(n.id).has(note.id));
      box.replaceChildren(h('h3', {}, 'This note links to'), ...(mine.length ? mine.map(id => row(by.get(id), note.links?.includes(id))) : [h('p', { class: 'quiet' }, 'Nothing yet. Connect notes on the same topic to jump between them.')]),
        h('button', { class: 'btn', onclick: async () => { const n = await pickNote([note.id, ...(note.links || [])]); if (n) { note.links = [...(note.links || []), n.id]; await save('notes', note); draw(); } } }, icon('plus'), 'Add link'),
        ...(back.length ? [h('h3', {}, 'Notes that link here'), ...back.map(n => row(n))] : []));
    };
    draw(); return box;
  });
}

/* ---------- courses and deadlines ---------- */
async function editCourse(c, count) {
  const isNew = !c; c ??= { id: uid(), name: '', color: COLORS[count % COLORS.length] };
  const r = await dialog(isNew ? 'New course' : 'Edit course', close => {
    const name = h('input', { value: c.name, placeholder: 'For example Maths', required: true, maxLength: 60 }); let color = c.color;
    const sw = h('div', { class: 'colors' }, COLORS.map(x => h('button', { type: 'button', class: 'sw', style: { '--c': x }, 'aria-label': 'Colour ' + x, 'aria-pressed': String(x === color), onclick: e => { color = x; for (const b of sw.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } })));
    const own = !COLORS.includes(color), any = h('label', { class: 'sw any', title: 'Own colour', style: { '--c': own ? color : 'transparent' }, 'aria-pressed': String(own) }, h('input', { type: 'color', value: color, 'aria-label': 'Own colour', oninput: e => { color = e.target.value; any.style.setProperty('--c', color); for (const b of sw.children) b.setAttribute('aria-pressed', String(b === any)); } }));
    sw.append(any);
    return h('form', { onsubmit: async e => { e.preventDefault(); await save('courses', Object.assign(c, { name: name.value.trim(), color })); close('ok'); } },
      field('Name', name), sw, formEnd(close, isNew ? 'Add course' : 'Save', !isNew && h('button', { type: 'button', class: 'btn danger left', onclick: () => close('del') }, 'Delete')));
  });
  if (r === 'del' && await ask(`Delete “${c.name}”?`, 'Its notes and deadlines stay, but without a course.', 'Delete course', true)) await remove('courses', c.id);
}
export async function editDeadline(d, courses, courseId, day) {
  const isNew = !d; d ??= { id: uid(), title: '', type: 'Homework', courseId: courseId || null, date: day || today(), done: false };
  const r = await dialog(isNew ? 'New entry' : 'Edit entry', close => {
    const time = h('input', { type: 'time', value: d.time || '' }), rep = h('select', {}, ...[['', 'Never'], ['1', 'Every week'], ['2', 'Every 2 weeks']].map(([v, l]) => h('option', { value: v, selected: v === String(d.repeat || '') }, l))), until = h('input', { type: 'date', value: d.until || '' });
    const extra = h('div', {}, field('Repeats', rep), field('Last day (optional)', until)), sync = () => { extra.hidden = ty.value !== 'Event'; };
    const t = h('input', { value: d.title, required: true, placeholder: 'For example Worksheet 4, exercises 1–3' }), c = courseSelect(courses, d.courseId), date = h('input', { type: 'date', required: true, value: d.date });
    const ty = h('select', { onchange: () => sync() }, ...['Homework', 'Exam', 'Event', 'Project', 'Other'].map(x => h('option', { value: x, selected: x === d.type }, x)));
    sync();
    return h('form', { onsubmit: async e => { e.preventDefault(); const ev = ty.value === 'Event'; if (ev && until.value && until.value < date.value) return toast('The last day is before the first day');
      await save('deadlines', Object.assign(d, { title: t.value.trim(), courseId: c.value || null, date: date.value, type: ty.value, time: time.value || null, repeat: ev && +rep.value || null, until: ev && until.value || null })); close('ok'); } },
      field('What', t), field('Type', ty), field('Course', c), h('div', { class: 'pair' }, field('Date', date), field('Time (optional)', time)), extra, formEnd(close, isNew ? 'Add' : 'Save', !isNew && h('button', { type: 'button', class: 'btn danger left', onclick: () => close('del') }, 'Delete')));
  });
  if (r === 'del') await remove('deadlines', d.id);
}
export const addDays = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return localDate(x); };
const between = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
// Does an entry fall on this day? Events can last several days or repeat weekly
export function occurs(d, day) {
  if (day < d.date) return false; if (!d.repeat) return day === d.date || (!!d.until && day <= d.until);
  return (!d.until || day <= d.until) && between(d.date, day) % (7 * d.repeat) === 0;
}
// The day to show in "Coming up", or null once an exam or event is over
function nextDay(d) {
  const t = today(); if (d.type !== 'Event') return d.type === 'Exam' && d.date < t ? null : d.date;
  if (d.date >= t) return d.date; for (let i = 0; i < 14; i++) { const x = addDays(t, i); if (occurs(d, x)) return x; } return null;
}
const days = d => Math.round((new Date(d + 'T12:00') - new Date(today() + 'T12:00')) / 864e5);
const when = d => { const n = days(d); return n < -1 ? `${-n} days late` : n === -1 ? 'Yesterday' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 7 ? new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }) : new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

function settings(redraw) {
  return dialog('Backup and settings', close => {
    const last = pref.get('backup');
    return [h('p', {}, 'Your notes are stored only on this device. Save a backup regularly, and open the same file on another device to bring your notes there. When both have changes, the newer version of each page is kept.'),
      h('p', { class: 'quiet' }, last ? 'Last backup on this device: ' + localDate(new Date(last)) : 'No backup made on this device yet.', h('br'), 'Heft version ' + VERSION),
      h('div', { class: 'row' }, h('button', { class: 'btn main', onclick: () => saveBackup().catch(e => { console.error(e); toast('The backup could not be made'); }) }, 'Save backup'),
        h('button', { class: 'btn', onclick: async () => { const [f] = await pickFiles(''); if (!f) return; toast('Loading the backup…'); try { const n = await loadBackup(f); close(); toast(n ? `Backup loaded: ${n} items were new or newer` : 'Everything was already up to date'); redraw(); } catch (e) { console.error(e); toast('This file is not a readable Heft backup'); } } }, 'Load backup')),
      h('div', { class: 'field themef' }, h('span', {}, 'App colours'), h('select', { 'aria-label': 'App colours', onchange: e => { pref.set('theme', e.target.value); applyTheme(); } }, ...[['', 'Same as the device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => h('option', { value: k, selected: k === pref.get('theme', '') }, l))))];
  });
}

/* ---------- screen ---------- */
// The bar on top of notes, calendar and grades
export const topBar = (tab, ...more) => h('header', { class: 'top' }, h('h1', {}, 'Heft'), h('nav', { class: 'tabs', 'aria-label': 'Areas' }, ...[['Notes', '#/'], ['Calendar', '#/calendar'], ['Grades', '#/grades']].map(([l, to]) => h('button', { 'aria-current': tab === l && 'page', onclick: () => { location.hash = to; } }, l))), ...more);
export async function openHome(root, { openPair }) {
  let filter = pref.get('course', ''), query = '', showDone = false, off = false;
  const search = h('input', { type: 'search', placeholder: 'Search notes', 'aria-label': 'Search notes', oninput: () => { query = search.value; draw(); } });
  const body = h('div', { class: 'home' });
  root.replaceChildren(topBar('Notes', h('div', { class: 'search' }, icon('search'), search), ibtn('trash', 'Trash', () => trash(draw)), ibtn('gear', 'Backup and settings', () => settings(draw)), h('button', { class: 'btn main', onclick: () => createNote(filter) }, icon('plus'), 'New note')), body);
  async function draw() {
    const [courses, notes, deadlines] = await Promise.all([all('courses'), liveNotes(), all('deadlines')]); if (off) return;
    const texts = new Map(); if (query.trim()) for (const p of await all('pages')) for (const i of p.items) if (i.html) texts.set(p.noteId, (texts.get(p.noteId) || '') + ' ' + plain(i.html));
    courses.sort((a, b) => a.name.localeCompare(b.name)); const by = new Map(courses.map(c => [c.id, c])); if (filter && !by.has(filter)) filter = '';
    const pick = id => { filter = id; pref.set('course', id); draw(); }, words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = notes.filter(n => (!filter || n.courseId === filter) && (() => { const t = [n.title, by.get(n.courseId)?.name, n.html && plain(n.html), texts.get(n.id)].join(' ').toLowerCase(); return words.every(w => t.includes(w)); })()).sort((a, b) => b.updated - a.updated);
    const soon = new Map(deadlines.map(d => [d, d.done ? d.date : nextDay(d)]));
    const dl = deadlines.filter(d => soon.get(d) && (!filter || d.courseId === filter) && (showDone || !d.done)).sort((a, b) => a.done - b.done || (soon.get(a) + (a.time || '')).localeCompare(soon.get(b) + (b.time || '')));
    const chip = (id, name, color) => h('button', { class: 'chip', style: { '--c': color, '--on': color[0] === '#' ? onColor(color) : 'var(--bg)' }, 'aria-pressed': String(filter === id), onclick: () => pick(id) }, name);
    body.replaceChildren(
      h('nav', { class: 'chips', 'aria-label': 'Courses' }, chip('', 'All', 'var(--ink)'), ...courses.map(c => chip(c.id, c.name, c.color)), filter && ibtn('gear', 'Edit this course', async () => { await editCourse(by.get(filter)); draw(); }), h('button', { class: 'chip add', onclick: async () => { await editCourse(null, courses.length); draw(); } }, icon('plus'), 'Course')),
      h('section', { class: 'due' }, h('div', { class: 'shead' }, h('h2', {}, 'Coming up'), ibtn('plus', 'New entry', async () => { await editDeadline(null, courses, filter); draw(); })),
        ...dl.map(d => h('div', { class: 'dl' + (d.done ? ' done' : days(soon.get(d)) < 0 ? ' late' : days(soon.get(d)) < 3 ? ' soon' : ''), style: { '--c': by.get(d.courseId)?.color || '#8a9199' } }, d.type === 'Event' ? h('i', { class: 'dot' }) : h('input', { type: 'checkbox', checked: d.done, 'aria-label': 'Done: ' + d.title, onchange: async e => { d.done = e.target.checked; await save('deadlines', d); draw(); } }),
          h('button', { onclick: async () => { await editDeadline(d, courses); draw(); } }, h('b', {}, d.title), h('small', {}, [by.get(d.courseId)?.name, d.type, d.time].filter(Boolean).join(', '))), h('time', { dateTime: soon.get(d) }, when(soon.get(d))))),
        !dl.length && h('p', { class: 'quiet' }, 'No homework or exams entered.'),
        deadlines.some(d => d.done) && h('button', { class: 'plainbtn', onclick: () => { showDone = !showDone; draw(); } }, showDone ? 'Hide finished' : 'Show finished')),
      h('section', { class: 'shelf' }, ...list.map(n => {
        const c = by.get(n.courseId), typed = n.kind === 'text';
        const book = h('button', { class: 'book' + (typed ? ' loose' : ''), style: { '--c': c?.color || '#6b737c', '--on': onColor(c?.color || '#6b737c') }, onclick: () => go(n.id) },
          h('span', { class: 'label' }, h('b', {}, n.title || 'Untitled'), h('small', {}, c?.name || 'No course')), typed && h('span', { class: 'peek' }, plain(n.html).slice(0, 160)),
          h('span', { class: 'foot' }, typed ? 'Typed' : n.pageIds.length + (n.pageIds.length === 1 ? ' page' : ' pages'), h('time', {}, new Date(n.updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))));
        onHold(book, async () => {
          const v = await menu(n.title || 'Untitled', [['pen', 'Open', 'open'], ['split', 'Split screen with another note', 'split', 'You can write in both'], ['out', 'Export', 'out', 'As a file or PDF'], ['gear', 'Note details', 'info', 'Title, course, dates'], ['trash', 'Delete', 'del', 'Stays in the trash for ' + KEEP + ' days']]);
          if (v === 'open') go(n.id);
          if (v === 'split') { const o = await pickNote([n.id], 'Show beside “' + (n.title || 'Untitled') + '”'); if (o) openPair(n.id, o.id); }
          if (v === 'out') await exportNote(n);
          if (v === 'info') { await noteInfo(n); draw(); }
          if (v === 'del') { await trashNote(n); draw(); }
        });
        return book;
      }), !list.length && h('div', { class: 'none' }, h('h2', {}, words.length ? 'Nothing found' : 'Your first exercise book'), h('p', {}, words.length ? 'Search looks at titles, courses and typed text. It cannot read handwriting.' : 'Start a handwritten notebook, type a note, or photograph a worksheet.'), !words.length && h('button', { class: 'btn main', onclick: () => createNote(filter) }, icon('plus'), 'New note'))));
  }
  await draw();
  return { flush() {}, close() { off = true; } };
}
