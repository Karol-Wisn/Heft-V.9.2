// Draws pages: paper, worksheet background, images, ink. Used by the editor and by PDF export.
import { get } from './db.js';
import { TEXT_CSS, sanitize } from './richtext.js';
import { inkOn, isDark, mix, pageColor } from './color.js';

export const A4 = { w: 794, h: 1123 }; // page units: 96 per inch
const paths = new WeakMap(), boxes = new WeakMap();

// A stroke is {t:'s', c:colour, w:width, hl:highlighter, p:[x,y,pressure, ...]}
export function strokePath(s) {
  let path = paths.get(s);
  if (!path) paths.set(s, path = buildPath(s));
  return path;
}
export function buildPath(s) {
  const p = s.p, n = p.length / 3, path = new Path2D(), half = s.w / 2;
  const rad = i => s.hl ? half : half * (0.35 + 1.3 * p[i * 3 + 2]);
  const dot = i => { const x = p[i * 3], y = p[i * 3 + 1], r = rad(i); path.moveTo(x + r, y); path.arc(x, y, r, 0, Math.PI * 2, true); };
  if (n < 2) { if (n) dot(0); return path; }
  const L = [], R = []; let nx = 0, ny = 1;
  dot(0); dot(n - 1);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), x = p[i * 3], y = p[i * 3 + 1];
    const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], d = Math.hypot(dx, dy);
    if (d > 1e-6) { nx = -dy / d; ny = dx / d; }
    if (i && i < n - 1) {
      const ax = x - p[a * 3], ay = y - p[a * 3 + 1], bx = p[b * 3] - x, by = p[b * 3 + 1] - y;
      if (ax * bx + ay * by < 0.5 * Math.hypot(ax, ay) * Math.hypot(bx, by)) dot(i);
    }
    const r = rad(i);
    L.push(x + nx * r, y + ny * r); R.push(x - nx * r, y - ny * r);
  }
  const side = a => {
    const m = a.length / 2;
    for (let i = 1; i < m - 1; i++)
      path.quadraticCurveTo(a[i * 2], a[i * 2 + 1], (a[i * 2] + a[i * 2 + 2]) / 2, (a[i * 2 + 1] + a[i * 2 + 3]) / 2);
    path.lineTo(a[m * 2 - 2], a[m * 2 - 1]);
  };
  const back = []; for (let i = R.length - 2; i >= 0; i -= 2) back.push(R[i], R[i + 1]);
  path.moveTo(L[0], L[1]); side(L); path.lineTo(back[0], back[1]); side(back); path.closePath();
  return path;
}

export function bounds(it) {
  if (it.t === 'i') return [it.x, it.y, it.x + it.w, it.y + it.h];
  if (it.t === 't') return [it.x, it.y, it.x + it.w, it.y + (it.h || 30)];
  let b = boxes.get(it);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < it.p.length; i += 3) {
      b[0] = Math.min(b[0], it.p[i]); b[1] = Math.min(b[1], it.p[i + 1]);
      b[2] = Math.max(b[2], it.p[i]); b[3] = Math.max(b[3], it.p[i + 1]);
    }
    b = [b[0] - it.w, b[1] - it.w, b[2] + it.w, b[3] + it.w];
    boxes.set(it, b);
  }
  return b;
}

// Decoded images, limited so long PDFs don't fill up the tablet's memory
const bmps = new Map(), loading = new Map();
export function loadBmp(id) {
  if (bmps.has(id)) { const b = bmps.get(id); bmps.delete(id); bmps.set(id, b); return Promise.resolve(b); }
  if (!loading.has(id)) loading.set(id, (async () => {
    try {
      const rec = await get('blobs', id);
      const b = rec ? await createImageBitmap(rec.data) : null;
      bmps.set(id, b);
      let px = 0; for (const m of bmps.values()) px += m ? m.width * m.height : 0;
      while (bmps.size > 18 || (px > 72e6 && bmps.size > 8)) { const [k, m] = bmps.entries().next().value; px -= m ? m.width * m.height : 0; bmps.delete(k); }
      return b;
    } catch (e) { console.error(e); bmps.set(id, null); return null; }
    finally { loading.delete(id); }
  })());
  return loading.get(id);
}
function bmp(id, ready) {
  if (bmps.has(id)) { const b = bmps.get(id); bmps.delete(id); bmps.set(id, b); return b; }
  loadBmp(id).then(ready);
}

export function drawPaper(ctx, rec) {
  const page = rec.color || '#ffffff', auto = t => rec.line || (page === '#ffffff' ? null : mix(page, isDark(page) ? '#cfe0f2' : '#3b5b7d', t));
  ctx.fillStyle = page; ctx.fillRect(0, 0, rec.w, rec.h);
  if (rec.bg || !rec.paper || rec.paper === 'blank') return;
  const step = rec.paper === 'lined' ? 32 : 18.9;
  ctx.beginPath();
  if (rec.paper === 'dots') {
    ctx.fillStyle = auto(.4) || '#aebccb';
    for (let y = step; y < rec.h; y += step) for (let x = step; x < rec.w; x += step) ctx.rect(x - .8, y - .8, 1.6, 1.6);
    ctx.fill(); return;
  }
  for (let y = rec.paper === 'lined' ? 96 : step; y < rec.h; y += step) { ctx.moveTo(0, y); ctx.lineTo(rec.w, y); }
  if (rec.paper === 'grid') for (let x = step; x < rec.w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, rec.h); }
  ctx.strokeStyle = auto(rec.paper === 'grid' ? .2 : .26) || (rec.paper === 'grid' ? '#d3dfeb' : '#c3d2e2'); ctx.lineWidth = .8; ctx.stroke();
}
export function drawStroke(ctx, s, rec, path = strokePath(s)) {
  const page = pageColor(rec), dark = isDark(page);
  if (s.hl && dark) ctx.globalAlpha = .4; else if (s.hl) ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = s.hl ? s.c : inkOn(s.c, page); ctx.fill(path);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
// Gives a worksheet the page colour: white paper is tinted, or turned dark with light writing
function tintSheet(ctx, rec) {
  const c = rec.color || '#ffffff', fill = (op, f) => { ctx.globalCompositeOperation = op; ctx.fillStyle = f; ctx.fillRect(0, 0, rec.w, rec.h); };
  if (!rec.tint || c === '#ffffff') return;
  if (isDark(c)) { fill('difference', '#ffffff'); fill('lighten', c); } else fill('multiply', c);
  ctx.globalCompositeOperation = 'source-over';
}
// clip = visible part in page units; skip = Set of item ids to leave out
export function drawPage(ctx, rec, { clip, skip, ready = () => {} } = {}) {
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, rec.w, rec.h); ctx.clip();
  drawPaper(ctx, rec);
  ctx.imageSmoothingQuality = 'high';
  if (rec.bg) { const b = bmp(rec.bg, ready); if (b) { ctx.drawImage(b, 0, 0, rec.w, rec.h); tintSheet(ctx, rec); } }
  for (const pass of ['i', 's']) for (const it of rec.items) {
    if (it.t !== pass || skip?.has(it.id)) continue;
    const b = bounds(it);
    if (clip && (b[2] < clip[0] || b[3] < clip[1] || b[0] > clip[2] || b[1] > clip[3])) continue;
    if (pass === 's') drawStroke(ctx, it, rec);
    else { const im = bmp(it.blob, ready); if (im) ctx.drawImage(im, it.x, it.y, it.w, it.h); }
  }
  ctx.restore();
}

async function drawText(ctx, it, scale, rec) {
  const div = document.createElement('div');
  div.className = 'rich' + (isDark(pageColor(rec)) ? ' dark' : ''); div.style.cssText = `position:fixed;left:-9999px;top:0;width:${it.w}px`;
  div.innerHTML = sanitize(it.html); document.body.append(div);
  const H = Math.ceil(div.offsetHeight) + 6;
  div.removeAttribute('style');
  const xml = new XMLSerializer().serializeToString(div); div.remove();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${it.w * scale}" height="${H * scale}" viewBox="0 0 ${it.w} ${H}"><foreignObject width="${it.w}" height="${H}"><style xmlns="http://www.w3.org/1999/xhtml">${TEXT_CSS.replace(/>/g, '&gt;')}</style>${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  ctx.drawImage(img, it.x, it.y, it.w, H);
}

export async function pageToCanvas(rec, maxSide) {
  const scale = maxSide / Math.max(rec.w, rec.h), c = document.createElement('canvas');
  c.width = Math.round(rec.w * scale); c.height = Math.round(rec.h * scale);
  const ctx = c.getContext('2d');
  for (const id of [rec.bg, ...rec.items.filter(i => i.t === 'i').map(i => i.blob)]) if (id) await loadBmp(id);
  ctx.setTransform(c.width / rec.w, 0, 0, c.height / rec.h, 0, 0);
  drawPage(ctx, rec);
  for (const it of rec.items) if (it.t === 't') { try { await drawText(ctx, it, scale, rec); } catch (e) { console.error('text export', e); } }
  return c;
}
export const toJpeg = (c, q = .88) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
