// Night mode: lines up several photos of the same sheet and averages them. Real lines are in every
// photo at the same place, the grain is different each time, so the grain fades and the lines stay.
import { CUBIC, solve } from './scan.js';

const pause = () => new Promise(r => setTimeout(r));
async function load(blob, w, h) {
  const b = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = w || b.width; c.height = h || b.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return x.getImageData(0, 0, c.width, c.height);
}
// Brightness, shrunk by a whole number
function grey({ data: D, width: W, height: H }, by) {
  const w = Math.floor(W / by), h = Math.floor(H / by), V = new Float32Array(w * h), n = by * by;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < by; j++) for (let i = 0, o = ((y * by + j) * W + x * by) * 4; i < by; i++, o += 4) s += D[o] + 2 * D[o + 1] + D[o + 2]; V[y * w + x] = s / n / 4; }
  return { V, w, h };
}
const terms = (x, y) => [1, x, y, x * x, x * y, y * y], value = (f, x, y) => f[0] + f[1] * x + f[2] * y + f[3] * x * x + f[4] * x * y + f[5] * y * y;

// Finds by how much a small square around (cx, cy) of a has moved in b, starting from the guess (gx, gy)
function shift(a, b, cx, cy, half, step, gx, gy, reach) {
  const x0 = Math.max(half, Math.min(a.w - half - 1, cx)), y0 = Math.max(half, Math.min(a.h - half - 1, cy)), n = 2 * reach + 1, cost = new Float64Array(n * n);
  if (x0 + gx - half - reach < 0 || y0 + gy - half - reach < 0 || x0 + gx + half + reach >= b.w || y0 + gy + half + reach >= b.h) return null;
  let ma = 0, mb = 0, k = 0; for (let y = -half; y <= half; y += step) for (let x = -half; x <= half; x += step, k++) { ma += a.V[(y0 + y) * a.w + x0 + x]; mb += b.V[(y0 + gy + y) * b.w + x0 + gx + x]; }
  const off = (mb - ma) / k; let best = 0, sum = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0; for (let y = -half; y <= half; y += step) { let p = (y0 + y) * a.w + x0 - half, q = (y0 + gy + j - reach + y) * b.w + x0 + gx + i - reach - half; for (let x = -half; x <= half; x += step, p += step, q += step) { const d = b.V[q] - a.V[p] - off; s += d * d; } }
    cost[j * n + i] = s; sum += s; if (s < cost[best]) best = j * n + i;
  }
  const i = best % n, j = best / n | 0; if (!i || !j || i === n - 1 || j === n - 1) return null;
  const mid = cost[best], fine = (l, r) => (l - r) / (2 * (l + r - 2 * mid) || 1), clear = Math.min(cost[best - 1] + cost[best + 1], cost[best - n] + cost[best + n]) / 2 - mid;
  return { x: x0, y: y0, dx: gx + i - reach + fine(cost[best - 1], cost[best + 1]), dy: gy + j - reach + fine(cost[best - n], cost[best + n]), sure: clear / (sum / n / n + 1e-6) };
}
// A sheet is flat, so the movement between two photos is a smooth curve over the picture
function curve(list, w, h) {
  let use = list.filter(m => m && m.sure > .02), fit = null; if (use.length < 12) return null; const all = use;
  for (let round = 0; round < 5; round++) {
    const b = use.map(m => terms(m.x / w, m.y / h));
    fit = ['dx', 'dy'].map(k => solve([0, 1, 2, 3, 4, 5].map(i => [...[0, 1, 2, 3, 4, 5].map(j => b.reduce((t, p) => t + p[i] * p[j], i === j ? 1e-4 : 0)), b.reduce((t, p, n) => t + p[i] * use[n][k], 0)])));
    const off = m => Math.hypot(m.dx - value(fit[0], m.x / w, m.y / h), m.dy - value(fit[1], m.x / w, m.y / h)), d = all.map(off), mid = [...d].sort((a, b) => a - b)[d.length >> 1];
    const next = all.filter((_, i) => d[i] <= Math.max(.25, mid * 2.5)); fit.error = mid; if (next.length < 10) return null; use = next;
  }
  return fit;
}
function align(A, B) { // A, B = the same picture at three sizes: full, a quarter, a sixteenth
  const whole = shift(A[2], B[2], A[2].w >> 1, A[2].h >> 1, Math.floor(Math.min(A[2].w, A[2].h) * .34), 1, 0, 0, Math.floor(Math.min(A[2].w, A[2].h) * .1)); if (!whole) return null;
  const tiles = (l, half, step, reach, guess) => { const m = []; for (let j = 0; j < 9; j++) for (let i = 0; i < 12; i++) { const x = Math.round((i + .5) / 12 * A[l].w), y = Math.round((j + .5) / 9 * A[l].h), [gx, gy] = guess(x, y); m.push(shift(A[l], B[l], x, y, half, step, Math.round(gx), Math.round(gy), reach)); } return curve(m, A[l].w, A[l].h); };
  const rough = tiles(1, 24, 1, 7, () => [whole.dx * 4, whole.dy * 4]); if (!rough) return null;
  const at = f => (x, y) => [value(f[0], x / A[0].w, y / A[0].h), value(f[1], x / A[0].w, y / A[0].h)], big = [rough[0].map(v => v * 4), rough[1].map(v => v * 4)];
  const f = tiles(0, 48, 2, 4, at(big)); return f && f.error < 1 ? f : null;
}

// blobs: the crispest photo first. Resolves with the combined photo and how many photos went into it
export async function merge(blobs, grain, progress = () => {}) {
  const base = await load(blobs[0]), W = base.width, H = base.height, D = base.data, sizes = i => [grey(i, 1), grey(i, 4), grey(i, 16)], A = sizes(base), T = Math.max(14, grain * 9) ** 2; let used = 1;
  for (let n = 1; n < blobs.length; n++) {
    progress(n + 1, blobs.length); await pause();
    const next = await load(blobs[n], W, H), f = align(A, sizes(next)); await pause(); if (!f) continue;
    const S = next.data, [p, q] = f, share = 1 / ++used;
    for (let y = 0, o = 0; y < H; y++) {
      const Y = y / H, a0 = p[0] + p[2] * Y + p[5] * Y * Y, a1 = p[1] + p[4] * Y, b0 = q[0] + q[2] * Y + q[5] * Y * Y, b1 = q[1] + q[4] * Y;
      for (let x = 0; x < W; x++, o += 4) {
        const X = x / W, u = x + a0 + (a1 + p[3] * X) * X, v = y + b0 + (b1 + q[3] * X) * X, x0 = Math.floor(u), y0 = Math.floor(v); if (x0 < 1 || y0 < 1 || x0 > W - 3 || y0 > H - 3) continue;
        const i0 = Math.round((u - x0) * 256) * 4, j0 = Math.round((v - y0) * 256) * 4, wa = CUBIC[i0], wb = CUBIC[i0 + 1], wc = CUBIC[i0 + 2], wd = CUBIC[i0 + 3]; let r = 0, g = 0, b = 0;
        for (let j = 0, s = ((y0 - 1) * W + x0 - 1) * 4; j < 4; j++, s += W * 4) { const w = CUBIC[j0 + j]; r += w * (S[s] * wa + S[s + 4] * wb + S[s + 8] * wc + S[s + 12] * wd); g += w * (S[s + 1] * wa + S[s + 5] * wb + S[s + 9] * wc + S[s + 13] * wd); b += w * (S[s + 2] * wa + S[s + 6] * wb + S[s + 10] * wc + S[s + 14] * wd); }
        const e = (r - D[o] + 2 * (g - D[o + 1]) + b - D[o + 2]) / 4, k = share * T / (T + e * e); // things that moved, like a hand's shadow, count less
        D[o] += (r - D[o]) * k; D[o + 1] += (g - D[o + 1]) * k; D[o + 2] += (b - D[o + 2]) * k;
      }
    }
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(base, 0, 0);
  return { blob: await new Promise(r => c.toBlob(r, 'image/jpeg', .96)), used };
}
