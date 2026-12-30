// Turns a photo of a worksheet into a straight page: drag the corners, fix the
// perspective, clean the shadows, and optionally cut a double page in two.
import { h, dialog, ibtn, toast } from './ui.js';
import { canvasToPages } from './pdf.js';
import { findSheet } from './detect.js';
import { VERSION } from './version.js';

export function solve(m) { // Gaussian elimination
  const n = m.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let k = i; k <= n; k++) m[r][k] -= f * m[i][k]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}
// Small sheets are enlarged up to twice their size, so that sharpening has finer pixels to work with
export function outputSize(q, max = 3600, paper = true) {
  const d = (a, b) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]);
  let w = (d(0, 1) + d(3, 2)) / 2, H = (d(0, 3) + d(1, 2)) / 2;
  // Photos taken at an angle distort the shape slightly: snap to real A4/A5 paper
  const long = Math.max(w, H), ratio = long / Math.min(w, H);
  if (paper && Math.abs(ratio - Math.SQRT2) < .13) { if (w > H) H = w / Math.SQRT2; else w = H / Math.SQRT2; }
  const k = Math.min(2, max / long);
  return [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(H * k))];
}
// Weights for bicubic sampling, which keeps thin lines crisp where plain blending of neighbours blurs them
export const CUBIC = new Float32Array(257 * 4);
for (let i = 0; i <= 256; i++) { const t = i / 256; CUBIC.set([((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, (t - 1) * t * t / 2], i * 4); }
export function warp(src, q, paper) {
  const [W, H] = outputSize(q, undefined, paper), sw = src.width, sh = src.height;
  const to = [[0, 0], [W, 0], [W, H], [0, H]], m = [];
  to.forEach(([x, y], i) => { const [u, v] = q[i]; m.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]); });
  const [a, b, c, d, e, f, g, i] = solve(m);
  const S = src.getContext('2d').getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d'), img = ctx.createImageData(W, H), D = img.data;
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const px = x + .5, py = y + .5, z = g * px + i * py + 1;
    const u = Math.min(sw - 1.001, Math.max(0, (a * px + b * py + c) / z - .5)), v = Math.min(sh - 1.001, Math.max(0, (d * px + e * py + f) / z - .5));
    const x0 = u | 0, y0 = v | 0, i0 = Math.round((u - x0) * 256) * 4, j0 = Math.round((v - y0) * 256) * 4;
    const xa = (x0 ? x0 - 1 : 0) * 4, xb = x0 * 4, xc = Math.min(sw - 1, x0 + 1) * 4, xd = Math.min(sw - 1, x0 + 2) * 4;
    const wa = CUBIC[i0], wb = CUBIC[i0 + 1], wc = CUBIC[i0 + 2], wd = CUBIC[i0 + 3];
    let R = 0, G = 0, B = 0;
    for (let j = 0; j < 4; j++) {
      const s = Math.min(sh - 1, Math.max(0, y0 + j - 1)) * sw * 4, w = CUBIC[j0 + j], A = s + xa, Q = s + xb, C = s + xc, E = s + xd;
      R += w * (S[A] * wa + S[Q] * wb + S[C] * wc + S[E] * wd);
      G += w * (S[A + 1] * wa + S[Q + 1] * wb + S[C + 1] * wc + S[E + 1] * wd);
      B += w * (S[A + 2] * wa + S[Q + 2] * wb + S[C + 2] * wc + S[E + 2] * wd);
    }
    D[o] = R; D[o + 1] = G; D[o + 2] = B; D[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
// Soft blur of brightness values, reach = distance between the five samples in each direction
function blur(src, W, H, reach) {
  const row = new Uint16Array(src.length), out = new Uint16Array(src.length);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const a = Math.min(x, reach), b = Math.min(W - 1 - x, reach), c = Math.min(x, 2 * reach), d = Math.min(W - 1 - x, 2 * reach);
    row[i] = (src[i - c] + src[i + d] + 4 * (src[i - a] + src[i + b]) + 6 * src[i] + 8) >> 4;
  }
  for (let y = 0, i = 0; y < H; y++) {
    const a = Math.min(y, reach) * W, b = Math.min(H - 1 - y, reach) * W, c = Math.min(y, 2 * reach) * W, d = Math.min(H - 1 - y, 2 * reach) * W;
    for (let x = 0; x < W; x++, i++) out[i] = (row[i - c] + row[i + d] + 4 * (row[i - a] + row[i + b]) + 6 * row[i] + 8) >> 4;
  }
  return out;
}
// Typical difference between two versions. Most of a sheet is empty paper, so the middle value is the camera's grain
function grain(p, q) {
  const hist = new Uint32Array(4096); let n = 0, k = 0;
  for (let i = 0; i < p.length; i += 7, n++) hist[Math.min(4095, Math.abs(p[i] - q[i]))]++;
  for (let sum = hist[0]; sum < n / 2;) sum += hist[++k];
  return k / 16;
}
// Makes soft edges crisp. Photos taken in dim light are grainy: there the grain is smoothed and only real lines are sharpened
// It only looks at close neighbours, also in enlarged photos: anything wider smears small letters
// zoom = how much the photo was enlarged
export function sharpen(c, zoom = 1) {
  const W = c.width, H = c.height, ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, W, H), D = img.data;
  const Y = new Uint16Array(W * H); // brightness times 16
  for (let i = 0, o = 0; i < Y.length; i++, o += 4) Y[i] = D[o] * 4.8 + D[o + 1] * 9.44 + D[o + 2] * 1.76;
  const near = blur(Y, W, H, 1), g = grain(Y, near), dim = Math.min(1, Math.max(0, (g - 1) / 1.5));
  const far = dim || zoom > 1.35 ? blur(near, W, H, 2) : near, t = Math.max(2, g * 4.5) ** 2, t2 = Math.max(1.5, far !== near && grain(near, far) * 4.5) ** 2;
  // Enlarged photos are soft. Step by step this looks for the picture that, when blurred, gives the photo we have (Richardson-Lucy)
  let est = null;
  if (zoom > 1.35) {
    est = near; const rate = new Uint16Array(Y.length);
    for (let n = 0; n < 4; n++) {
      const again = blur(blur(est, W, H, 1), W, H, 2); for (let i = 0; i < Y.length; i++) rate[i] = Math.min(4095, near[i] / Math.max(16, again[i]) * 512);
      const back = blur(rate, W, H, 1), next = new Uint16Array(Y.length); for (let i = 0; i < Y.length; i++) next[i] = Math.min(4095, est[i] * back[i] / 512); est = next;
    }
  }
  // Grain also makes coloured specks. Colour needs no fine detail, so in grainy photos it is taken from a small soft copy
  const cw = Math.ceil(W / 4) + 1, ch = Math.ceil(H / 4) + 1, tint = [0, 2].map(k => {
    if (!dim) return null; let c = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let t = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const p = Math.min(H - 1, y * 4 + j) * W + Math.min(W - 1, x * 4 + i); t += D[p * 4 + k] - Y[p] / 16; } c[y * cw + x] = t / 16; }
    for (let n = 0; n < 2; n++) { const o = new Float32Array(c.length); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let t = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) t += c[Math.min(ch - 1, Math.max(0, y + j)) * cw + Math.min(cw - 1, Math.max(0, x + i))]; o[y * cw + x] = t / 9; } c = o; }
    return c;
  });
  for (let i = 0, o = 0; i < Y.length; i++, o += 4) {
    const d = (Y[i] - near[i]) / 16; let add = 1.6 * d * d * d / (d * d + t);
    if (dim) { const e = (near[i] - far[i]) / 16, smooth = (far[i] - Y[i]) / 16 + 2.5 * e * e * e / (e * e + t2); add += (smooth - add) * dim; }
    if (est) { const e = (near[i] - far[i]) / 16, k = e * e / (e * e + t2 * .4); add += ((est[i] - Y[i]) / 16 - add) * k; } // only on letters and lines, not on empty paper
    let r = D[o], g = D[o + 1], b = D[o + 2];
    if (dim) {
      const x = i % W, y = i / W | 0, u = Math.max(0, x / 4 - .375), v = Math.max(0, y / 4 - .375), x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, p = y0 * cw + x0, l = Y[i] / 16;
      const at = t => (t[p] * (1 - fx) + t[p + 1] * fx) * (1 - fy) + (t[p + cw] * (1 - fx) + t[p + cw + 1] * fx) * fy, cr = at(tint[0]), cb = at(tint[1]);
      r += (l + cr - r) * dim; b += (l + cb - b) * dim; g += (l - (cr * .3 + cb * .11) / .59 - g) * dim;
    }
    D[o] = r + add; D[o + 1] = g + add; D[o + 2] = b + add;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
// Divides by the local paper brightness: grey shadows turn white, ink stays dark
export function clean(c) {
  const W = c.width, H = c.height, ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, W, H), D = img.data;
  const B = Math.max(24, Math.round(Math.max(W, H) / 92)), gw = Math.ceil(W / B), gh = Math.ceil(H / B), g = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const v = [];
    for (let y = gy * B; y < Math.min(H, gy * B + B); y += 3) for (let x = gx * B; x < Math.min(W, gx * B + B); x += 3) { const o = (y * W + x) * 4; v.push(D[o] * .3 + D[o + 1] * .59 + D[o + 2] * .11); }
    v.sort((a, b) => a - b); g[gy * gw + gx] = v[Math.floor(v.length * .85)];
  }
  const R = 3, s = new Float32Array(g.length);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { // brightest neighbourhood, so solid pictures aren't bleached
    let t = 0, n = 0;
    for (let j = Math.max(0, y - R); j <= Math.min(gh - 1, y + R); j++) for (let i = Math.max(0, x - R); i <= Math.min(gw - 1, x + R); i++) { const q = g[j * gw + i]; t += q * q * q; n += q * q; }
    s[y * gw + x] = Math.max(70, n ? t / n : 255);
  }
  // The colour of the light on the paper. A lamp may tint only one side, so it is a smooth surface over the page:
  // that follows the light, but not a coloured box or picture. Wood around the sheet and really coloured paper are left out
  const least = [], spots = [];
  for (let y = 3; y < H; y += 23) for (let x = 3; x < W; x += 23) { const o = (y * W + x) * 4; least.push(Math.min(D[o], D[o + 1], D[o + 2])); }
  const white = least.sort((a, b) => a - b)[least.length * .9 | 0] * .4, basis = (x, y) => [1, x, y, x * x, x * y, y * y];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const c = [0, 0, 0], lim = .93 * Math.max(g[gy * gw + gx], .8 * s[gy * gw + gx]); let sum = 0;
    for (let y = gy * B; y < Math.min(H, gy * B + B); y += 5) for (let x = gx * B; x < Math.min(W, gx * B + B); x += 5) { const o = (y * W + x) * 4, l = D[o] * .3 + D[o + 1] * .59 + D[o + 2] * .11; if (l > lim) { sum += l; for (let k = 0; k < 3; k++) c[k] += D[o + k]; } }
    if (sum && Math.min(...c) / sum * g[gy * gw + gx] > white && Math.min(...c) / Math.max(...c) > .62) spots.push({ b: basis(gx / gw, gy / gh), c: c.map(v => v / sum) });
  }
  let fit = null;
  for (let round = 0, use = spots; round < 4 && use.length > 30; round++) {
    fit = [0, 1, 2].map(k => solve(basis(0, 0).map((_, i) => [...basis(0, 0).map((_, j) => use.reduce((t, p) => t + p.b[i] * p.b[j], i === j ? 1e-3 : 0)), use.reduce((t, p) => t + p.b[i] * p.c[k], 0)])));
    const off = p => Math.max(...fit.map((f, k) => Math.abs(p.c[k] - f.reduce((t, v, i) => t + v * p.b[i], 0)))), all = spots.map(off), lim = Math.max(.02, [...all].sort((a, b) => a - b)[all.length >> 1] * 2.5);
    use = spots.filter((_, i) => all[i] <= lim);
  }
  const bgs = [0, 1, 2].map(k => s.map((v, i) => { const p = basis((i % gw) / gw, (i / gw | 0) / gh); return v * (fit ? Math.min(1.35, Math.max(.65, fit[k].reduce((t, f, j) => t + f * p[j], 0))) : 1); }));
  // Soft photos turn thin black letters grey: how dark is the ink really? Dark parts of dim photos are grainy: there white starts earlier
  const dark = new Uint32Array(256), rough = new Uint32Array(256); let all = 0;
  for (let y = 0; y < H; y += 5) for (let x = 0; x < W - 2; x += 5) { const o = (y * W + x) * 4, l = D[o] * .3 + D[o + 1] * .59 + D[o + 2] * .11, m = D[o + 8] * .3 + D[o + 9] * .59 + D[o + 10] * .11; dark[Math.min(255, l / s[(y / B | 0) * gw + (x / B | 0)] * 200) | 0]++; rough[Math.min(255, Math.abs(l - m) * 8) | 0]++; all++; }
  const rank = (h, part) => { let i = 0; for (let t = h[0]; t < all * part && i < 255;) t += h[++i]; return i; }, lo = Math.min(.42, Math.max(.15, rank(dark, .03) / 200 - .12)), noise = rank(rough, .5) / 8 * 2.6;
  for (let y = 0, o = 0; y < H; y++) {
    const fy = Math.min(gh - 1.001, Math.max(0, y / B - .5)), y0 = fy | 0, wy = fy - y0, y1 = Math.min(gh - 1, y0 + 1);
    for (let x = 0; x < W; x++, o += 4) {
      const fx = Math.min(gw - 1.001, Math.max(0, x / B - .5)), x0 = fx | 0, wx = fx - x0, x1 = Math.min(gw - 1, x0 + 1);
      const a = y0 * gw + x0, b = y0 * gw + x1, c = y1 * gw + x0, d = y1 * gw + x1, here = (s[a] * (1 - wx) + s[b] * wx) * (1 - wy) + (s[c] * (1 - wx) + s[d] * wx) * wy, span = .91 - Math.min(.16, Math.max(0, noise / here - .06)) - lo;
      for (let k = 0; k < 3; k++) { const s = bgs[k], n = D[o + k] / ((s[a] * (1 - wx) + s[b] * wx) * (1 - wy) + (s[c] * (1 - wx) + s[d] * wx) * wy); D[o + k] = 255 * Math.min(1, Math.max(0, (n - lo) / span)) ** 1.3; }
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function fileToCanvas(file, max = 3000, area = Infinity) {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(b.width, b.height), Math.sqrt(area / (b.width * b.height)));
  const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); c.full = `${b.width} × ${b.height}`; b.close();
  return c;
}
function turn(c) {
  const r = document.createElement('canvas'); r.width = c.height; r.height = c.width;
  const x = r.getContext('2d', { willReadFrequently: true }); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return r;
}

// Resolves with page parts [{w,h,bg}], or undefined when cancelled
export async function scan(file) {
  let src;
  try { src = await fileToCanvas(file, 4600, 16e6); } catch { toast('This picture could not be opened'); return; }
  const pixels = src.full;
  let q, cut = .5, two = false, tidy = true, drag = null;
  const whole = () => { q = [[0, 0], [src.width, 0], [src.width, src.height], [0, src.height]]; };
  const reset = () => { whole(); try { const f = findSheet(src, src.width, src.height, true); if (f.q) q = f.q; return !!f.q; } catch (e) { console.error(e); return false; } };
  const found = reset(), full = () => q.every(p => (p[0] === 0 || p[0] === src.width) && (p[1] === 0 || p[1] === src.height));
  tidy = found; // a picture with the desk around the sheet must not be whitened
  return dialog('Worksheet', close => {
    const cv = h('canvas', { class: 'scan' }), wrap = h('div', { class: 'scanwrap' }, cv);
    let k = 1, ox = 0, oy = 0;
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], scr = p => [p[0] * k + ox, p[1] * k + oy];
    const paint = () => {
      const r = wrap.getBoundingClientRect(), dpr = devicePixelRatio || 1; if (!r.width) return;
      cv.width = r.width * dpr; cv.height = r.height * dpr;
      const x = cv.getContext('2d'); x.scale(dpr, dpr); x.imageSmoothingQuality = 'high';
      k = Math.min((r.width - 48) / src.width, (r.height - 48) / src.height); ox = (r.width - src.width * k) / 2; oy = (r.height - src.height * k) / 2;
      x.drawImage(src, ox, oy, src.width * k, src.height * k);
      const s = q.map(scr);
      x.fillStyle = 'rgba(10,12,16,.55)'; x.beginPath(); x.rect(0, 0, r.width, r.height); s.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...p)); x.closePath(); x.fill('evenodd');
      x.strokeStyle = '#5b83ff'; x.lineWidth = 2.5; x.beginPath(); s.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](...p)); x.closePath(); x.stroke();
      const knob = (p, r2) => { x.beginPath(); x.arc(...p, r2, 0, 7); x.fillStyle = '#fff'; x.fill(); x.stroke(); };
      if (two) { const a = scr(mix(q[0], q[1], cut)), b = scr(mix(q[3], q[2], cut)); x.setLineDash([8, 6]); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); x.setLineDash([]); knob(mix(a, b, .5), 11); }
      s.forEach(p => knob(p, 11));
    };
    const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.onpointerdown = e => {
      const m = at(e), near = q.map((p, i) => [Math.hypot(scr(p)[0] - m[0], scr(p)[1] - m[1]), i]);
      if (two) { const c = scr(mix(mix(q[0], q[1], cut), mix(q[3], q[2], cut), .5)); near.push([Math.hypot(c[0] - m[0], c[1] - m[1]), 'cut']); }
      near.sort((a, b) => a[0] - b[0]);
      if (near[0][0] < 60) { setTidy(true); drag = near[0][1]; try { cv.setPointerCapture(e.pointerId); } catch {} }
    };
    cv.onpointermove = e => {
      if (drag == null) return;
      const m = at(e), p = [Math.min(src.width, Math.max(0, (m[0] - ox) / k)), Math.min(src.height, Math.max(0, (m[1] - oy) / k))];
      if (drag === 'cut') { const a = mix(q[0], q[3], .5), b = mix(q[1], q[2], .5); cut = Math.min(.85, Math.max(.15, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2))); }
      else q[drag] = p;
      paint();
    };
    cv.onpointerup = cv.onpointercancel = () => { drag = null; };
    new ResizeObserver(paint).observe(wrap);
    const tick = h('input', { type: 'checkbox', checked: tidy, onchange: e => { tidy = e.target.checked; } }), setTidy = v => { tick.checked = tidy = v; };
    const seg = h('div', { class: 'seg' }), opt = (label, v) => h('button', { type: 'button', 'aria-pressed': String(two === v), onclick: e => { two = v; [...seg.children].forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); paint(); } }, label);
    seg.append(opt('One page', false), opt('Split in two', true));
    const done = h('button', { class: 'btn main', onclick: async () => {
      const [a, b] = outputSize(q, undefined, !full());
      if (Math.min(a, b) < 40) return toast('Drag the four corners to the edges of the sheet');
      done.disabled = true; done.textContent = 'Working…';
      await new Promise(r => setTimeout(r, 30));
      try { const long = Math.max(...q.map((p, i) => Math.hypot(p[0] - q[(i + 1) % 4][0], p[1] - q[(i + 1) % 4][1]))), c = sharpen(warp(src, q, !full()), Math.max(a, b) / long); if (tidy) clean(c); close((await canvasToPages(c, two ? cut : 0, .93)).map(p => ({ ...p, src: `${file.how || 'Picture'} ${pixels}` }))); }
      catch (e) { console.error(e); toast('Something went wrong while making the page'); done.disabled = false; done.textContent = 'Add page'; }
    } }, 'Add page');
    return [wrap, h('div', { class: 'scanbar' }, h('p', {}, found ? 'The sheet was found. If the outline is off, drag the corners.' : 'Drag the corners to the edges of the sheet. The page gets exactly that shape.', h('br'), h('small', {}, `Photo: ${pixels} pixels${Math.max(...pixels.split(' × ')) < 2600 && file.how ? '. That is few, so small letters look soft. Photograph a worksheet uses your camera app and gets more' : ''} (Heft ${VERSION})`)),
      ibtn('rotate', 'Rotate', () => { src = turn(src); setTidy(reset()); paint(); }), h('button', { type: 'button', class: 'btn', onclick: () => { whole(); setTidy(false); paint(); } }, 'Whole picture'), seg,
      h('label', { class: 'tick' }, tick, 'Remove shadows'), done)];
  }, 'full');
}
