// Geometry for rubbing out: hit tests, cutting strokes, and spotting a scratch-out.
import { uid } from './db.js';
import { bounds } from './render.js';

const toSeg = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
const apart = (a, b, k, r) => Math.max(a[0], b[0]) < k[0] - r || Math.min(a[0], b[0]) > k[2] + r || Math.max(a[1], b[1]) < k[1] - r || Math.min(a[1], b[1]) > k[3] + r;

// Does the eraser path a→b (radius r) touch stroke i?
export function hits(i, a, b, r) {
  if (i.t !== 's' || apart(a, b, bounds(i), r)) return false;
  const R = r + i.w / 2, P = i.p, cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  if (P.length === 3) return toSeg(P[0], P[1], ...a, ...b) < R;
  for (let n = 3; n < P.length; n += 3) {
    const c = [P[n - 3], P[n - 2]], d = [P[n], P[n + 1]];
    if (toSeg(...a, ...c, ...d) < R || toSeg(...b, ...c, ...d) < R || toSeg(...c, ...a, ...b) < R || toSeg(...d, ...a, ...b) < R) return true;
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  }
  return false;
}

// Removes the part of a stroke where gone(x, y) is true. Returns the remaining pieces, or null when nothing changed.
// box = area outside which nothing is removed, so long strokes stay fast.
export function cutWhere(i, gone, box) {
  const P = i.p, out = []; let cur = [], changed = false;
  const stop = () => { if (cur.length > 3) out.push(cur); cur = []; };
  if (P.length === 3) return gone(P[0], P[1]) ? [] : null;
  if (gone(P[0], P[1])) changed = true; else cur.push(P[0], P[1], P[2]);
  for (let n = 3; n < P.length; n += 3) {
    const [ax, ay, ap, bx, by, bp] = P.slice(n - 3, n + 3);
    if (apart([ax, ay], [bx, by], box, 0)) { if (!cur.length) cur.push(ax, ay, ap); cur.push(bx, by, bp); continue; }
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / .7)); let held = null;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, q = [ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t].map(v => Math.round(v * 100) / 100);
      if (gone(q[0], q[1])) { changed = true; if (held && cur.length) cur.push(...held); held = null; stop(); }
      else if (!cur.length) { cur.push(...q); held = null; } else held = q;
    }
    if (held) cur.push(...held);
  }
  stop(); if (!changed) return null;
  const len = p => { let l = 0; for (let k = 3; k < p.length; k += 3) l += Math.hypot(p[k] - p[k - 3], p[k + 1] - p[k - 2]); return l; };
  return out.filter(p => len(p) > 1.2).map(p => ({ ...i, id: uid(), p }));
}
// Precise eraser: only the ink under the path a→b disappears
export function rub(i, a, b, r) {
  if (i.t !== 's' || apart(a, b, bounds(i), r)) return null; const R = r + i.w / 2;
  return cutWhere(i, (x, y) => toSeg(x, y, ...a, ...b) < R, [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R]);
}

// Counts how often the pen swept back and forth along one direction
function sweeps(u, share) {
  const lo = Math.min(...u), hi = Math.max(...u), need = (hi - lo) * share; let n = 0, dir = 0, ext = u[0];
  for (const v of u) {
    if (dir >= 0 && v > ext || dir <= 0 && v < ext) { if (!dir && Math.abs(v - u[0]) > need) { dir = Math.sign(v - u[0]); n = 1; } if (dir) ext = v; }
    else if (dir && Math.abs(v - ext) > need) { dir = -dir; n++; ext = v; }
  }
  return n;
}
// p = [x, y, pressure, ...]. Is this a quick zigzag as if scratching something out?
export function isScratch(p, minSize) {
  const n = p.length / 3; if (n < 12) return false; let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += p[i * 3] / n; my += p[i * 3 + 1] / n; }
  let xx = 0, yy = 0, xy = 0; for (let i = 0; i < n; i++) { const x = p[i * 3] - mx, y = p[i * 3 + 1] - my; xx += x * x; yy += y * y; xy += x * y; }
  const t = Math.atan2(2 * xy, xx - yy) / 2, c = Math.cos(t), s = Math.sin(t), u = [], v = []; let turn = 0, last = null;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3] - mx, y = p[i * 3 + 1] - my; u.push(x * c + y * s); v.push(y * c - x * s);
    if (i > 1 && i % 2 === 0) { const a = Math.atan2(p[i * 3 + 1] - p[i * 3 - 5], p[i * 3] - p[i * 3 - 6]); if (last != null) { let d = a - last; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; turn += d; } last = a; }
  }
  const U = Math.max(...u) - Math.min(...u), V = Math.max(...v) - Math.min(...v); if (U < minSize) return false;
  if (V > U * .45 && Math.abs(turn) > 3.5 * Math.PI) return false; // circling something is not scratching it out
  return sweeps(u, .4) >= 5 || (V > minSize * .5 && sweeps(v, .4) >= 7);
}
// What a scratch-out removes: strokes that are mostly covered, or else only the covered parts.
// Returns the new list of items, or null when the scratch hit nothing.
export function scratchOut(items, p) {
  const box = [Infinity, Infinity, -Infinity, -Infinity]; let len = 0;
  for (let i = 0; i < p.length; i += 3) { box[0] = Math.min(box[0], p[i]); box[1] = Math.min(box[1], p[i + 1]); box[2] = Math.max(box[2], p[i]); box[3] = Math.max(box[3], p[i + 1]); if (i) len += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]); }
  const tol = Math.max(4, Math.min(14, (box[2] - box[0]) * (box[3] - box[1]) / len * 1.3)), B = [box[0] - tol, box[1] - tol, box[2] + tol, box[3] + tol];
  const near = (x, y) => { if (x < B[0] || y < B[1] || x > B[2] || y > B[3]) return false; for (let i = 3; i < p.length; i += 3) if (toSeg(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) < tol) return true; return false; };
  const cover = new Map();
  for (const i of items) {
    if (i.t !== 's' || apart([B[0], B[1]], [B[2], B[3]], bounds(i), 0)) continue; let all = 0, in_ = 0;
    for (let k = 0; k < i.p.length; k += 3) { // measured along the stroke, so straight lines with few points count fairly
      const m = k ? Math.max(1, Math.ceil(Math.hypot(i.p[k] - i.p[k - 3], i.p[k + 1] - i.p[k - 2]) / 4)) : 1;
      for (let s = 1; s <= m; s++) { all++; const f = s / m, x = k ? i.p[k - 3] + (i.p[k] - i.p[k - 3]) * f : i.p[0], y = k ? i.p[k - 2] + (i.p[k + 1] - i.p[k - 2]) * f : i.p[1]; if (near(x, y)) in_++; }
    }
    cover.set(i, in_ / all);
  }
  if ([...cover.values()].some(c => c >= .5)) return items.filter(i => !(cover.get(i) >= .5));
  let hit = false; const rest = items.flatMap(i => { const q = cover.get(i) > .04 && cutWhere(i, near, B); if (!q) return [i]; hit = true; return q; });
  return hit ? rest : null;
}
