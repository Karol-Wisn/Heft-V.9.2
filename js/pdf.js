import { pageToCanvas, toJpeg, loadBmp, A4 } from './render.js';
import { saveBlob } from './db.js';
import { VERSION } from './version.js';

// Writes a PDF where every page has exactly the size of the note page,
// so landscape worksheets never get white borders.
export async function exportPdf(pages, progress = () => {}) {
  const enc = new TextEncoder(), parts = [], offs = []; let pos = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };
  const obj = (id, ...body) => { offs[id] = pos; add(`${id} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  for (let i = 0; i < pages.length; i++) {
    progress(i + 1);
    const bg = pages[i].bg && await loadBmp(pages[i].bg), side = Math.max(2200, bg?.width || 0, bg?.height || 0); // worksheets keep their full sharpness
    const c = await pageToCanvas(pages[i], side), jpg = new Uint8Array(await (await toJpeg(c)).arrayBuffer());
    const w = (pages[i].w * .75).toFixed(2), hh = (pages[i].h * .75).toFixed(2), id = 3 + i * 3, draw = `${w} 0 0 ${hh} 0 0 cm /I Do`;
    obj(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${hh}]/Resources<</XObject<</I ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`);
    obj(id + 1, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
    obj(id + 2, `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`, jpg, '\nendstream');
  }
  const about = [...new Set(pages.map(p => p.src).filter(Boolean))].slice(0, 8).join('; ').replace(/×/g, 'x').replace(/[^\w ,;.:-]/g, ''), info = offs.length;
  obj(info, `<</Producer(Heft ${VERSION})/Subject(${about})>>`); // tells which version and which photo a page came from
  const start = pos, n = offs.length;
  add(`xref\n0 ${n}\n0000000000 65535 f \n${offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
  add(`trailer\n<</Size ${n}/Root 1 0 R/Info ${info} 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

// Fits any shape so that its long side equals the long side of A4
export function pageSize(w, h) {
  const k = A4.h / Math.max(w, h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export async function openPdf(file) {
  const lib = await import('../vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  return lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
}
export async function pdfIsLandscape(doc) {
  for (let i = 1; i <= doc.numPages; i++) { const v = (await doc.getPage(i)).getViewport({ scale: 1 }); if (v.width > v.height * 1.15) return true; }
  return false;
}
// Returns page parts {w,h,bg}; split = cut landscape pages in the middle
export async function pdfToPages(doc, split, progress = () => {}) {
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    progress(i, doc.numPages);
    const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 });
    const v = pg.getViewport({ scale: 2000 / Math.max(v1.width, v1.height) });
    const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    await pg.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff' }).promise;
    pg.cleanup();
    out.push(...await canvasToPages(c, split && v.width > v.height * 1.15 ? .5 : 0));
  }
  return out;
}
export async function canvasToPages(c, cut, quality = .9) {
  const halves = cut ? [[0, Math.round(c.width * cut)], [Math.round(c.width * cut), c.width]] : [[0, c.width]], out = [];
  for (const [a, b] of halves) {
    const p = document.createElement('canvas'); p.width = b - a; p.height = c.height;
    p.getContext('2d').drawImage(c, -a, 0);
    out.push({ ...pageSize(p.width, p.height), bg: await saveBlob(await toJpeg(p, quality)) });
  }
  return out;
}
