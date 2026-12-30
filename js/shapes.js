// Turns a hand-drawn stroke into the perfect shape it resembles.
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toSeg = (p, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0; return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y); };
const length = p => p.reduce((s, q, i) => i ? s + dist(q, p[i - 1]) : 0, 0);
function resample(p, n) {
  const step = length(p) / (n - 1), out = [p[0]]; let need = step, last = p[0];
  for (let i = 1; i < p.length;) { const d = dist(last, p[i]); if (d >= need && d > 0) { const t = need / d; last = [last[0] + (p[i][0] - last[0]) * t, last[1] + (p[i][1] - last[1]) * t]; out.push(last); need = step; } else { need -= d; last = p[i++]; } }
  if (out.length < n) out.push(p.at(-1)); return out;
}
function simplify(p, eps) { // Ramer-Douglas-Peucker
  let k = 0, m = 0; for (let i = 1; i < p.length - 1; i++) { const d = toSeg(p[i], p[0], p.at(-1)); if (d > m) { m = d; k = i; } }
  return m > eps ? [...simplify(p.slice(0, k + 1), eps).slice(0, -1), ...simplify(p.slice(k), eps)] : [p[0], p.at(-1)];
}
const turn = (a, b, c) => { const x = Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]), d = Math.abs(x) % (2 * Math.PI); return (d > Math.PI ? 2 * Math.PI - d : d) * 180 / Math.PI; };
function corners(p, diag) {
  const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]);
  const far = f => p.reduce((b, q, i) => dist(q, f) > dist(p[b], f) ? i : b, 0), a = far(c), r = [...p.slice(a), ...p.slice(0, a), p[a]];
  const m = r.reduce((b, q, i) => dist(q, r[0]) > dist(r[b], r[0]) ? i : b, 0);
  let v = [...simplify(r.slice(0, m + 1), diag * .05).slice(0, -1), ...simplify(r.slice(m), diag * .05).slice(0, -1)];
  for (let again = true; again && v.length > 3;) {
    again = false;
    for (let i = 0; i < v.length && v.length > 3; i++) {
      const n = (i + 1) % v.length, b = (i + v.length - 1) % v.length;
      if (dist(v[i], v[n]) < diag * .11) { v[i] = [(v[i][0] + v[n][0]) / 2, (v[i][1] + v[n][1]) / 2]; v.splice(n, 1); again = true; break; }
      if (turn(v[b], v[i], v[n]) > 155) { v.splice(i, 1); again = true; break; }
    }
  }
  return v;
}
// Edges that are almost level or upright become exactly so
function level(v, closed) {
  v = v.map(q => [...q]);
  for (let i = 0; i < v.length - (closed ? 0 : 1); i++) {
    const a = v[i], b = v[(i + 1) % v.length], g = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 180;
    if (Math.min(g, 180 - g) < 6) a[1] = b[1] = (a[1] + b[1]) / 2; else if (Math.abs(g - 90) < 6) a[0] = b[0] = (a[0] + b[0]) / 2;
  }
  return v;
}
function quad(v, diag) {
  const box = v.every((q, i) => Math.abs(turn(v[(i + 3) % 4], q, v[(i + 1) % 4]) - 90) < 20);
  if (!box) {
    const d = [0, 1].map(k => (v[0][k] - v[1][k] + v[2][k] - v[3][k]) / 4);
    if (Math.hypot(...d) < diag * .07) v = v.map((q, i) => q.map((x, k) => x + (i % 2 ? d[k] : -d[k]))); // parallelogram or diamond
    return level(v, true);
  }
  let sx = 0, sy = 0; v.forEach((q, i) => { const n = v[(i + 1) % 4], a = Math.atan2(n[1] - q[1], n[0] - q[0]) * 4, l = dist(q, n); sx += Math.cos(a) * l; sy += Math.sin(a) * l; });
  let a = Math.atan2(sy, sx) / 4; if (Math.abs(a) < .18) a = 0;
  const c = Math.cos(a), s = Math.sin(a), r = v.map(([x, y]) => [x * c + y * s, y * c - x * s]), mid = k => { const o = r.map(q => q[k]).sort((m, n) => m - n); return [(o[0] + o[1]) / 2, (o[2] + o[3]) / 2]; };
  let [x0, x1] = mid(0), [y0, y1] = mid(1); const w = x1 - x0, h = y1 - y0;
  if (Math.min(w, h) / Math.max(w, h) > .88) { const e = (w + h) / 4, mx = (x0 + x1) / 2, my = (y0 + y1) / 2; x0 = mx - e; x1 = mx + e; y0 = my - e; y1 = my + e; }
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
}
function ellipse(p) { // from the area the outline encloses
  const o = p[0]; let A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0;
  p.forEach((q, i) => { const n = p[(i + 1) % p.length], x = q[0] - o[0], y = q[1] - o[1], u = n[0] - o[0], v = n[1] - o[1], k = x * v - u * y; A += k / 2; cx += (x + u) * k / 6; cy += (y + v) * k / 6; xx += (x * x + x * u + u * u) * k / 12; yy += (y * y + y * v + v * v) * k / 12; xy += (x * v + 2 * x * y + 2 * u * v + u * y) * k / 24; });
  if (Math.abs(A) < 1) return null;
  cx /= A; cy /= A; xx = xx / A - cx * cx; yy = yy / A - cy * cy; xy = xy / A - cx * cy;
  const m = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy); if (m - d <= 0) return null;
  let a = 2 * Math.sqrt(m + d), b = 2 * Math.sqrt(m - d), t = Math.atan2(2 * xy, xx - yy) / 2; const c = [cx + o[0], cy + o[1]];
  const err = p.reduce((s, q) => { const x = q[0] - c[0], y = q[1] - c[1], r = Math.hypot((x * Math.cos(t) + y * Math.sin(t)) / a, (y * Math.cos(t) - x * Math.sin(t)) / b) || 1; return s + Math.hypot(x, y) * Math.abs(1 - 1 / r); }, 0) / p.length;
  const round = b / a > .85; if (round) a = b = Math.sqrt(a * b); else { const q = Math.round(t / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(t - q) < .2) t = q; }
  return { err, kind: round ? 'circle' : 'ellipse', pts: Array.from({ length: 73 }, (_, i) => { const f = i / 72 * 2 * Math.PI, x = a * Math.cos(f), y = b * Math.sin(f); return [c[0] + x * Math.cos(t) - y * Math.sin(t), c[1] + x * Math.sin(t) + y * Math.cos(t)]; }) };
}
// Points close to every corner keep the corner sharp when the ink is smoothed
function edges(v, closed) {
  const out = [], all = closed ? [...v, v[0]] : v;
  for (let i = 0; i < all.length - 1; i++) { const a = all[i], b = all[i + 1], l = dist(a, b), at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push(a); if (l > 3) { out.push(at(.5 / l)); for (let d = 14; d < l - 8; d += 14) out.push(at(d / l)); out.push(at(1 - .5 / l)); } }
  out.push(all.at(-1)); return out;
}
const polyErr = (p, v, closed) => p.reduce((s, q) => { let m = Infinity; for (let i = 0; i < v.length - (closed ? 0 : 1); i++) m = Math.min(m, toSeg(q, v[i], v[(i + 1) % v.length])); return s + m; }, 0) / p.length;

// raw = [x, y, pressure, ...]; returns {kind, pts} or null when it looks like nothing in particular
export function perfect(raw) {
  let p = []; for (let i = 0; i < raw.length; i += 3) p.push([raw[i], raw[i + 1]]);
  if (p.length < 2) return null;
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), len = length(p);
  if (diag < 24) return null;
  const chord = dist(p[0], p.at(-1));
  if (chord > diag * .8 && len < chord * 1.35 && p.every(q => toSeg(q, p[0], p.at(-1)) < chord * .09)) return { kind: 'line', pts: level([p[0], p.at(-1)], false) };
  p = resample(p, 96);
  // cut off ends that overshoot, then check whether the outline closes
  let best = [0, p.length - 1], m = Infinity;
  for (let i = 0; i < 14; i++) for (let j = p.length - 14; j < p.length; j++) { const d = dist(p[i], p[j]) + (i + p.length - 1 - j) * diag * .002; if (d < m) { m = d; best = [i, j]; } }
  if (m < diag * .25 && len > diag * 1.7) {
    const q = resample([...p.slice(best[0], best[1] + 1), p[best[0]]], 97).slice(0, 96), e = ellipse(q); let v = corners(q, diag), kind = null;
    if (v.length === 3) { v = level(v, true); kind = 'triangle'; } else if (v.length === 4) { v = quad(v, diag); kind = 'quad'; } else if (v.length < 7) kind = 'polygon';
    const pe = kind ? polyErr(q, v, true) : Infinity, ee = e ? e.err : Infinity;
    if (Math.min(pe, ee) > diag * .06) return null;
    return pe < ee ? { kind, pts: edges(v, true) } : { kind: e.kind, pts: e.pts };
  }
  const v = simplify(p, diag * .06);
  if (v.length > 2 && v.length < 6 && v.every((q, i) => !i || dist(q, v[i - 1]) > diag * .14) && polyErr(p, v, false) < diag * .02) { const l = level(v, false); return { kind: 'path', pts: edges(l, false) }; }
  return null;
}
