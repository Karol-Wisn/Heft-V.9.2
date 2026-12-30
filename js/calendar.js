// Month calendar with homework, exams and events.
import { h, ibtn, today, localDate } from './ui.js';
import { all, save } from './db.js';
import { topBar, editDeadline, occurs, addDays } from './home.js';

export async function openCalendar(root) {
  let day = today(), month = day.slice(0, 7), off = false; const body = h('div', { class: 'cal' });
  const add = async () => { await editDeadline(null, await all('courses'), null, day); draw(); };
  root.replaceChildren(topBar('Calendar', h('span', { class: 'gap' }), h('button', { class: 'btn main', onclick: add }, 'New entry')), body);
  const pick = d => { day = d; month = d.slice(0, 7); draw(); };
  const turn = n => { const [y, m] = month.split('-').map(Number), first = localDate(new Date(y, m - 1 + n, 1, 12)); pick(first.slice(0, 7) === today().slice(0, 7) ? today() : first); };
  async function draw() {
    const [courses, list] = await Promise.all([all('courses'), all('deadlines')]); if (off) return;
    const by = new Map(courses.map(c => [c.id, c])), on = d => list.filter(e => occurs(e, d)).sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title));
    const color = e => by.get(e.courseId)?.color || '#6b737c', first = month + '-01', start = addDays(first, -((new Date(first + 'T12:00').getDay() + 6) % 7));
    const long = (d, o) => new Date(d + 'T12:00').toLocaleDateString('en-GB', o), cells = []; for (let i = 0; i < 42; i++) { const d = addDays(start, i); if (i % 7 === 0 && i > 27 && d.slice(0, 7) !== month) break; cells.push(d); }
    const mine = on(day);
    body.replaceChildren(
      h('section', { class: 'month' }, h('div', { class: 'mhead' }, h('h2', {}, long(first, { month: 'long', year: 'numeric' })), h('button', { class: 'btn', onclick: () => pick(today()) }, 'Today'), ibtn('left', 'Previous month', () => turn(-1)), ibtn('right', 'Next month', () => turn(1))),
        h('div', { class: 'days names' }, ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => h('span', {}, x))),
        h('div', { class: 'days' }, ...cells.map(d => { const l = on(d); return h('button', { class: 'day' + (d.slice(0, 7) !== month ? ' other' : '') + (d === today() ? ' now' : ''), 'aria-pressed': String(d === day), 'aria-label': long(d, { day: 'numeric', month: 'long' }) + (l.length ? ', ' + l.length + (l.length === 1 ? ' entry' : ' entries') : ''), onclick: () => pick(d) },
          h('b', {}, +d.slice(8)), ...l.slice(0, l.length > 3 ? 2 : 3).map(e => h('span', { class: 'ev' + (e.done ? ' done' : ''), style: { '--c': color(e) } }, e.title)), l.length > 3 && h('small', { class: 'plus' }, `+${l.length - 2} more`)); }))),
      h('section', { class: 'due agenda' }, h('div', { class: 'shead' }, h('h2', {}, long(day, { weekday: 'long', day: 'numeric', month: 'long' })), ibtn('plus', 'Add on this day', add)),
        ...mine.map(e => h('div', { class: 'dl' + (e.done ? ' done' : ''), style: { '--c': color(e) } }, e.type === 'Event' ? h('i', { class: 'dot' }) : h('input', { type: 'checkbox', checked: e.done, 'aria-label': 'Done: ' + e.title, onchange: async x => { e.done = x.target.checked; await save('deadlines', e); draw(); } }),
          h('button', { onclick: async () => { await editDeadline(e, courses); draw(); } }, h('b', {}, e.title), h('small', {}, [by.get(e.courseId)?.name, e.type, e.repeat && 'repeats'].filter(Boolean).join(', '))), e.time && h('time', {}, e.time))),
        !mine.length && h('p', { class: 'quiet' }, 'Nothing on this day.')));
  }
  await draw(); return { close() { off = true; } };
}
