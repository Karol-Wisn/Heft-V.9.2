// Grades: average per subject and Halbjahr, with graphs.
import { h, icon, ibtn, dialog, ask, toast, today } from './ui.js';
import { uid, all, save, remove, pref } from './db.js';
import { topBar, courseSelect, field, formEnd } from './home.js';

/* ---------- numbers ---------- */
// First Halbjahr: August to January, second: February to July. Key: "2026-1" = school year 2026/27, first half
export const halfOf = d => { const [y, m] = d.split('-').map(Number); return m >= 8 ? `${y}-1` : m === 1 ? `${y - 1}-1` : `${y - 1}-2`; };
const next = k => { const [y, n] = k.split('-').map(Number); return n === 1 ? `${y}-2` : `${y + 1}-1`; };
const label = (k, short) => { const [y, n] = k.split('-').map(Number), e = String((y + 1) % 100).padStart(2, '0'); return short ? `${n}. Hj ${String(y % 100).padStart(2, '0')}/${e}` : `${n}. Halbjahr ${y}/${e}`; };
// Points and grades convert exactly: 15 points = 1+, 11 points = 2, 0 points = 6
export const convert = (v, from, to) => from === to ? v : to === '15' ? Math.min(15, Math.max(0, 17 - 3 * v)) : Math.min(6, (17 - v) / 3);
const mean = l => { const w = l.reduce((s, g) => s + g.w, 0); return w ? l.reduce((s, g) => s + g.v * g.w, 0) / w : null; };
// written = share of written grades in percent, or nothing when every grade simply counts by its weight
export function average(grades, written, scale) {
  const l = grades.map(g => ({ v: convert(g.value, g.scale, scale), w: g.weight ?? 1, x: g.kind === 'Written' })), a = l.filter(g => g.x), b = l.filter(g => !g.x);
  return written && mean(a) != null && mean(b) != null ? mean(a) * written / 100 + mean(b) * (1 - written / 100) : mean(l);
}
const STEPS = [1, 2, 3, 4, 5].flatMap(n => [[n - 1 / 3, n + '+'], [n, String(n)], [n + 1 / 3, n + '-']]).concat([[6, '6']]);
const near = v => STEPS.reduce((b, s) => Math.abs(s[0] - v) < Math.abs(b[0] - v) ? s : b);
const show = (g, scale) => { const v = convert(g.value, g.scale, scale); return scale === '15' ? `${Math.round(v)} P` : near(v)[1]; };
const num = v => v == null ? '–' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- line graph ---------- */
function graph(title, pts, scale) { // pts: {x: label, v: value or null, tip}
  const box = h('div', { class: 'plot' }), tip = h('div', { class: 'tip', hidden: true }), fig = h('figure', { class: 'graph' }, h('h3', {}, title), box), NS = 'http://www.w3.org/2000/svg';
  const lo = scale === '15' ? 0 : 6, hi = scale === '15' ? 15 : 1, ticks = scale === '15' ? [0, 3, 6, 9, 12, 15] : [1, 2, 3, 4, 5, 6], H = 210, T = 22, B = 30, L = 30, R = 26;
  const draw = () => {
    const W = box.clientWidth; if (!W) return;
    const x = i => pts.length === 1 ? (L + W - R) / 2 : L + 14 + i * (W - L - R - 28) / (pts.length - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    const s = (n, a, ...k) => { const e = document.createElementNS(NS, n); for (const [p, v] of Object.entries(a)) e.setAttribute(p, v); e.append(...k); return e; };
    const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': title + ': ' + pts.filter(p => p.v != null).map(p => p.x + ' ' + num(p.v)).join(', ') });
    for (const t of ticks) svg.append(s('line', { x1: L, x2: W - R + 10, y1: y(t), y2: y(t), class: 'gridl' }), s('text', { x: L - 10, y: y(t) + 5, 'text-anchor': 'end' }, t));
    let run = []; const line = () => { if (run.length > 1) svg.append(s('polyline', { points: run.join(' '), class: 'ln' })); run = []; };
    pts.forEach((p, i) => { if (p.v == null) line(); else run.push(x(i).toFixed(1) + ',' + y(p.v).toFixed(1)); }); line();
    const every = Math.ceil(pts.length * 74 / (W - L - R)), have = pts.filter(p => p.v != null), few = have.length <= 4;
    pts.forEach((p, i) => {
      if ((pts.length - 1 - i) % every === 0) svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }, p.x)); if (p.v == null) return;
      svg.append(s('circle', { cx: x(i), cy: y(p.v), r: 5, class: 'pt' }));
      if (few || p === have.at(-1)) svg.append(s('text', { x: x(i), y: y(p.v) - 11, 'text-anchor': 'middle', class: 'val' }, p.name || num(p.v)));
    });
    svg.append(...pts.map((p, i) => { const w = Math.max(30, (W - L - R) / pts.length), z = s('rect', { x: x(i) - w / 2, y: 0, width: w, height: H, fill: 'transparent' }); if (p.v == null) return z;
      const on = () => { tip.replaceChildren(h('b', {}, p.name || num(p.v)), h('span', {}, p.tip || p.x)); tip.hidden = false; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(i) - tip.offsetWidth / 2)) + 'px'; tip.style.top = (y(p.v) > 80 ? y(p.v) - tip.offsetHeight - 12 : y(p.v) + 14) + 'px'; };
      z.addEventListener('pointerenter', on); z.addEventListener('pointerdown', on); z.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') tip.hidden = true; }); return z; }));
    box.replaceChildren(svg, tip);
  };
  new ResizeObserver(draw).observe(box); return fig;
}

/* ---------- screen ---------- */
export async function openGrades(root) {
  let half = halfOf(today()), subject = '', off = false; const body = h('div', { class: 'grades' });
  root.replaceChildren(topBar('Grades', h('span', { class: 'gap' }), ibtn('gear', 'Grading scale', scaleDialog), h('button', { class: 'btn main', onclick: () => edit() }, icon('plus'), 'Add grade')), body);
  async function scaleDialog() {
    const s = pref.get('scale', '6'); const v = await dialog('Grading scale', close => h('div', { class: 'menu' }, ...[['6', 'Grades 1 to 6', '1 is the best'], ['15', 'Points 0 to 15', '15 is the best, as in the Oberstufe']].map(([k, l, t]) => h('button', { 'aria-pressed': String(k === s), onclick: () => close(k) }, h('span', {}, l + (k === s ? ' (used now)' : ''), h('small', {}, t))))));
    if (v) { pref.set('scale', v); toast('Grades you already saved are converted automatically'); draw(); }
  }
  async function edit(g) {
    const courses = (await all('courses')).sort((a, b) => a.name.localeCompare(b.name)); if (!courses.length) return toast('Add a course on the Notes page first. Courses are your subjects here');
    const isNew = !g, scale = pref.get('scale', '6'); g ??= { id: uid(), title: '', courseId: subject || courses[0].id, kind: 'Written', weight: 1, date: today(), half: null, scale, value: null };
    const cur = g.value == null ? null : convert(g.value, g.scale, scale);
    const r = await dialog(isNew ? 'Add grade' : 'Edit grade', close => {
      const c = courseSelect(courses, g.courseId); c.options[0].remove(); if (!courses.some(x => x.id === g.courseId)) c.selectedIndex = 0;
      const opts = scale === '15' ? Array.from({ length: 16 }, (_, i) => [15 - i, `${15 - i} points`]) : STEPS, best = cur == null ? null : opts.reduce((b, o) => Math.abs(o[0] - cur) < Math.abs(b[0] - cur) ? o : b);
      const v = h('select', { required: true }, h('option', { value: '' }, 'Choose'), ...opts.map(o => h('option', { value: o[0], selected: o === best }, o[1]))), t = h('input', { value: g.title, placeholder: 'For example Klassenarbeit 1' });
      const k = h('select', {}, ...[['Written', 'Written exam'], ['Oral', 'Oral or participation'], ['Other', 'Test or other']].map(([a, b]) => h('option', { value: a, selected: a === g.kind }, b)));
      const w = h('select', {}, ...[...new Set([.5, 1, 1.5, 2, 3, g.weight])].sort((a, b) => a - b).map(x => h('option', { value: x, selected: x === g.weight }, x === 1 ? 'Once' : x === .5 ? 'Half' : x === 2 ? 'Twice' : x + ' times')));
      const d = h('input', { type: 'date', required: true, value: g.date, onchange: () => { if (d.value) fill(halfOf(d.value)); } }), hj = h('select', {});
      const fill = pick => { const y = +pick.split('-')[0], l = []; for (let q = y - 2; q <= y + 1; q++) l.push(`${q}-1`, `${q}-2`); hj.replaceChildren(...l.map(q => h('option', { value: q, selected: q === pick }, label(q)))); }; fill(g.half || halfOf(g.date));
      return h('form', { onsubmit: async e => { e.preventDefault(); const picked = +v.value; if (isNew || !best || picked !== best[0]) Object.assign(g, { value: picked, scale });
        await save('grades', Object.assign(g, { courseId: c.value, title: t.value.trim(), kind: k.value, weight: +w.value, date: d.value, half: hj.value })); half = g.half; close('ok'); } },
        h('div', { class: 'pair' }, field('Subject', c), field('Grade', v)), field('Title (optional)', t), h('div', { class: 'pair' }, field('Type', k), field('Counts', w)), h('div', { class: 'pair' }, field('Date', d), field('Halbjahr', hj)),
        formEnd(close, isNew ? 'Add grade' : 'Save', !isNew && h('button', { type: 'button', class: 'btn danger left', onclick: () => close('del') }, 'Delete')));
    });
    if (r === 'del' && await ask('Delete this grade?', 'This cannot be undone.', 'Delete grade', true)) await remove('grades', g.id);
    draw();
  }
  async function draw() {
    const [courses, grades] = await Promise.all([all('courses'), all('grades')]); if (off) return;
    const scale = pref.get('scale', '6'), by = new Map(courses.map(c => [c.id, c])), top = scale === '15' ? 15 : 1, low = scale === '15' ? 0 : 6;
    const list = grades.filter(g => by.has(g.courseId)), used = courses.filter(c => list.some(g => g.courseId === c.id)).sort((a, b) => a.name.localeCompare(b.name)); if (subject && !used.some(c => c.id === subject)) subject = '';
    const avg = (c, k) => average(list.filter(g => g.courseId === c.id && g.half === k), c.written, scale), total = k => { const l = used.map(c => avg(c, k)).filter(v => v != null); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; };
    const known = [...new Set([...list.map(g => g.half), halfOf(today())])].sort(), halves = []; for (let k = known[0]; k <= known.at(-1); k = next(k)) halves.push(k); if (!halves.includes(half)) half = halves.at(-1);
    if (!list.length) { body.replaceChildren(h('div', { class: 'none' }, h('h2', {}, 'No grades yet'), h('p', {}, 'Add your first grade. Heft then works out the average of each subject and Halbjahr and draws the graphs.'), h('button', { class: 'btn main', onclick: () => edit() }, icon('plus'), 'Add grade'))); return; }
    const c = by.get(subject), rows = used.map(x => [x, avg(x, half)]), mine = list.filter(g => g.half === half && (!subject || g.courseId === subject)).sort((a, b) => b.date.localeCompare(a.date));
    const day = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    body.replaceChildren(
      h('nav', { class: 'chips', 'aria-label': 'Halbjahr' }, ...halves.map(k => h('button', { class: 'chip', style: { '--c': 'var(--ink)', '--on': 'var(--bg)' }, 'aria-pressed': String(k === half), onclick: () => { half = k; draw(); } }, label(k)))),
      h('section', { class: 'panel subjects' }, h('div', { class: 'hero' }, h('strong', {}, num(total(half))), h('span', {}, 'Average of all subjects', h('small', {}, label(half) + ', every subject counts the same'))),
        h('div', { class: 'bars' }, ...rows.map(([x, v]) => h('button', { class: 'barrow', 'aria-pressed': String(x.id === subject), onclick: () => { subject = subject === x.id ? '' : x.id; draw(); } }, h('i', { class: 'dot', style: { '--c': x.color } }), h('span', { class: 'bname' }, x.name), h('span', { class: 'track' }, v != null && h('i', { style: { width: Math.max(1.5, (v - low) / (top - low) * 100) + '%' } })), h('b', {}, num(v))))),
        h('p', { class: 'quiet' }, scale === '15' ? 'Longer bars are better, up to 15 points. Tap a subject for its graphs.' : 'Longer bars are better, up to grade 1. Tap a subject for its graphs.')),
      h('section', { class: 'panel' }, graph((c ? c.name : 'All subjects') + ', average per Halbjahr', halves.map(k => ({ x: label(k, true), v: c ? avg(c, k) : total(k), tip: label(k) })), scale),
        c && mine.length > 0 && graph(c.name + ', every grade in this Halbjahr', [...mine].reverse().map(g => ({ x: day(g.date), v: convert(g.value, g.scale, scale), name: show(g, scale), tip: (g.title || g.kind) + ', ' + day(g.date) })), scale)),
      h('section', { class: 'panel glist' }, h('div', { class: 'shead' }, h('h2', {}, c ? c.name : 'All grades'), c && h('button', { class: 'plainbtn', onclick: () => { subject = ''; draw(); } }, 'Show all subjects')),
        c && h('label', { class: 'share' }, 'Written exams count', h('select', { onchange: async e => { c.written = +e.target.value || null; await save('courses', c); draw(); } }, ...[['', 'like every other grade'], ...[25, 30, 40, 50, 60, 70, 75].map(p => [p, p + '% of the average'])].map(([p, l]) => h('option', { value: p, selected: (c.written || '') === p }, l)))),
        ...mine.map(g => h('button', { class: 'grow', onclick: () => edit(g) }, h('strong', {}, show(g, scale)), h('span', {}, h('b', {}, g.title || { Written: 'Written exam', Oral: 'Oral', Other: 'Test' }[g.kind]), h('small', {}, [!c && by.get(g.courseId).name, { Written: 'Written', Oral: 'Oral', Other: 'Other' }[g.kind], g.weight !== 1 && 'counts ×' + g.weight].filter(Boolean).join(', '))), h('time', {}, day(g.date)))),
        !mine.length && h('p', { class: 'quiet' }, 'No grades in this Halbjahr.')),
      h('details', { class: 'panel gtable' }, h('summary', {}, 'All averages as a table'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Subject'), ...halves.map(k => h('th', {}, label(k, true))))), h('tbody', {}, ...used.map(x => h('tr', {}, h('th', {}, x.name), ...halves.map(k => h('td', {}, num(avg(x, k)))))), h('tr', { class: 'sum' }, h('th', {}, 'All subjects'), ...halves.map(k => h('td', {}, num(total(k))))))))));
  }
  await draw(); return { close() { off = true; } };
}
