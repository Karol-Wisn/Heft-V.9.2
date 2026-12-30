// Export of single notes: PDF, plain text, or a Heft file that can be imported again.
import { menu, toast, download } from './ui.js';
import { pagesOf } from './db.js';
import { exportPdf } from './pdf.js';
import { noteFile } from './backup.js';

function asText(html) {
  const d = new DOMParser().parseFromString(html || '', 'text/html');
  d.querySelectorAll('li').forEach(l => { const p = l.parentElement, ol = p.tagName === 'OL'; l.prepend(p.classList.contains('check') ? (l.classList.contains('done') ? '[x] ' : '[ ] ') : ol ? [...p.children].indexOf(l) + 1 + '. ' : '- '); });
  d.querySelectorAll('br').forEach(b => b.replaceWith('\n')); d.querySelectorAll('p,li,h1,h2,div').forEach(b => b.append('\n'));
  return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
export async function exportNote(note) {
  const name = note.title || 'Untitled', ink = note.kind === 'ink';
  const v = await menu('Export “' + name + '”', [ink ? ['pdf', 'PDF', 'pdf', 'For printing, sending or handing in'] : ['text', 'Text file', 'txt', 'Opens everywhere, without formatting'], ['out', 'Heft file', 'heft', 'Keeps everything editable. Open it with Import on another device']]);
  if (!v) return;
  try {
    if (v === 'txt') download(new Blob([asText(note.html)], { type: 'text/plain' }), name + '.txt');
    if (v === 'heft') download(await noteFile(note), name + '.heft');
    if (v === 'pdf') {
      const by = new Map((await pagesOf(note.id)).map(p => [p.id, p])); let recs = note.pageIds.map(id => by.get(id)).filter(p => p && !p.deleted);
      if (recs.some(r => r.color && r.color !== '#ffffff')) {
        const w = await menu('Which colours should the PDF have?', [['palette', 'As on the screen', 'same'], ['pdf', 'White paper', 'white', 'Better for printing and handing in']]); if (!w) return;
        if (w === 'white') recs = recs.map(r => ({ ...r, color: null, line: null, tint: false }));
      }
      toast('Making the PDF…'); download(await exportPdf(recs, i => toast(`Making the PDF… page ${i} of ${recs.length}`)), name + '.pdf');
    }
    toast('Saved to your downloads');
  } catch (e) { console.error(e); toast('This note could not be exported'); }
}
