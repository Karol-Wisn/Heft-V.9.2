// Finds the sheet of paper in a photo or camera picture. Works on edges: four long straight
// lines, each brighter on the inside, that together enclose as much as possible.
const small = document.createElement('canvas'), big = document.createElement('canvas');

// The darkest of red, green and blue: white paper stays bright, wood and coloured desks turn dark
function grey(src, sw, sh, max, cv) {
  const k = Math.min(1, max / Math.max(sw, sh)), w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const x = cv.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  const D = x.getImageData(0, 0, w, h).data, V = new Float32Array(w * h); let light = 0;
  for (let i = 0, o = 0; i < V.length; i++, o += 4) { V[i] = Math.min(D[o], D[o + 1], D[o + 2]); light += D[o + 1]; }
  return { V, w, h, k, light: light / V.length };
}
function soften(V, w, h) {
  const O = new Float32Array(V.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0; for (let j = -1; j < 2; j++) { const r = Math.min(h - 1, Math.max(0, y + j)) * w; s += V[r + Math.max(0, x - 1)] + V[r + x] + V[r + Math.min(w - 1, x + 1)]; }
    O[y * w + x] = s / 9;
  }
  return O;
}
const cross = (l, m) => { const d = l.c * m.s - l.s * m.c; return Math.abs(d) < .2 ? null : [(l.r * m.s - m.r * l.s) / d, (m.r * l.c - l.r * m.c) / d]; };
const areaOf = q => Math.abs(q.reduce((a, p, i) => { const n = q[(i + 1) % 4]; return a + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;

// exact = measure the corners in a larger copy; the live camera uses a smaller one to stay quick.
// Splits the picture into bright and dark at the most natural level
function level(V) {
  const H = new Float64Array(256); for (const v of V) H[Math.min(255, v | 0)]++;
  let all = 0; H.forEach((n, i) => { all += n * i; }); let n0 = 0, s0 = 0, best = -1, at = 128;
  for (let i = 0; i < 255; i++) { n0 += H[i]; s0 += H[i] * i; const n1 = V.length - n0; if (!n0 || !n1) continue; const d = n0 * n1 * (s0 / n0 - (all - s0) / n1) ** 2; if (d > best) { best = d; at = i; } }
  return at;
}
// For sheets with torn, folded or wavy edges: takes the large bright area and lays the tightest four-sided shape around it
function areaSheet(V, w, h, cut) {
  const seen = new Uint8Array(w * h); let spot = null;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || V[i] <= cut) continue; const list = [i]; seen[i] = 1;
    for (let n = 0; n < list.length; n++) { const p = list[n], x = p % w; for (const m of [x && p - 1, x < w - 1 && p + 1, p - w, p + w]) if (m > 0 && m < seen.length && !seen[m] && V[m] > cut) { seen[m] = 1; list.push(m); } }
    if (!spot || list.length > spot.length) spot = list;
  }
  if (!spot || spot.length < w * h * .1) return null;
  const lo = new Int32Array(h).fill(w), hi = new Int32Array(h).fill(-1); for (const p of spot) { const y = p / w | 0, x = p % w; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x; }
  const pts = []; for (let y = 0; y < h; y++) if (hi[y] >= 0) pts.push([lo[y], y], [hi[y] + 1, y]);
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), half = l => { const o = []; for (const p of l) { while (o.length > 1 && turn(o.at(-2), o.at(-1), p) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let q = [...half(pts), ...half([...pts].reverse())]; const full = areaOf(q);
  while (q.length > 4) { // leave out the side that changes the shape least
    let least = Infinity, next = null;
    for (let i = 0; i < q.length; i++) {
      const n = q.length, a = q[(i + n - 1) % n], b = q[i], c = q[(i + 1) % n], d = q[(i + 2) % n], den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(den) < 1e-6) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], add = Math.abs(turn(b, p, c)) / 2;
      if (t > 1 && add < least && p[0] > -w * .1 && p[0] < w * 1.1 && p[1] > -h * .1 && p[1] < h * 1.1) { least = add; next = [i, p]; }
    }
    if (!next) return null; const [i, p] = next; if (i === q.length - 1) { q.shift(); q[q.length - 1] = p; } else q.splice(i, 2, p);
  }
  if (q.length < 4 || spot.length / Math.max(areaOf(q), full) < .72 || areaOf(q) > w * h * .97) return null;
  let s = 0; q.forEach((p, i) => { if (p[0] + p[1] < q[s][0] + q[s][1]) s = i; });
  return q.map((_, i) => q[(s + i) % 4]).map(p => [p[0] - w / 2, p[1] - h / 2]);
}

// Returns { q: four corners from top left clockwise (or null), area: share of the picture, light: 0-255 }
export function findSheet(src, sw = src.width, sh = src.height, exact = false) {
  const g = grey(src, sw, sh, 320, small), { w, h } = g, V = soften(soften(g.V, w, h), w, h), none = { q: null, area: 0, light: g.light };
  const GX = new Float32Array(w * h), GY = new Float32Array(w * h), M = new Float32Array(w * h), all = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, a = (V[i + 1 - w] + 2 * V[i + 1] + V[i + 1 + w] - V[i - 1 - w] - 2 * V[i - 1] - V[i - 1 + w]) / 8, b = (V[i + w - 1] + 2 * V[i + w] + V[i + w + 1] - V[i - w - 1] - 2 * V[i - w] - V[i - w + 1]) / 8;
    GX[i] = a; GY[i] = b; M[i] = Math.hypot(a, b); if (!(i % 5)) all.push(M[i]);
  }
  all.sort((a, b) => a - b); const low = Math.max(1.3, Math.min(5, all[all.length * .6 | 0] * 2.2));
  // Every edge point votes for the lines through it. The angle points towards the brighter side
  const T = 180, R = Math.ceil(Math.hypot(w, h) / 2) + 2, rows = R + 1, votes = new Float32Array(T * rows), C = [], N = [], mx = w / 2, my = h / 2;
  for (let t = 0; t < T; t++) { C[t] = Math.cos(t * Math.PI / 90); N[t] = Math.sin(t * Math.PI / 90); }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = M[i]; if (m < low) continue;
    const sx = Math.abs(GX[i]) > .38 * m ? Math.sign(GX[i]) : 0, sy = Math.abs(GY[i]) > .38 * m ? Math.sign(GY[i]) : 0;
    if (m < M[i + sx + sy * w] || m < M[i - sx - sy * w]) continue;
    const mid = Math.round(Math.atan2(GY[i], GX[i]) * 90 / Math.PI), v = Math.min(1, m / 6) * .6 + .4;
    for (let d = -4; d <= 4; d++) { const t = (mid + d + 2 * T) % T, r = (x - mx) * C[t] + (y - my) * N[t]; votes[t * rows + Math.round((r + R) / 2)] += v; }
  }
  // The best lines for the left, top, right and bottom side
  const sides = [0, 45, 90, 135].map(at => {
    const c = [];
    for (let d = -19; d <= 19; d++) { const t = (at + d + T) % T; for (let r = 1; r < rows - 1; r++) { const v = votes[t * rows + r] + .5 * (votes[t * rows + r - 1] + votes[t * rows + r + 1]); if (v > Math.min(w, h) * .13) c.push([v, t, r, d]); } }
    c.sort((a, b) => b[0] - a[0]); const keep = [];
    for (const l of c) { if (keep.length > 11) break; if (keep.every(k => Math.abs(k[3] - l[3]) > 3 || Math.abs(k[2] - l[2]) > 2)) keep.push(l); }
    return keep.map(([, t, r]) => {
      const l = { c: C[t], s: N[t], r: r * 2 - R, sum: new Uint16Array(2 * R + 2) }; // sum = how much of the line is really an edge
      for (let u = -R; u <= R; u++) {
        let ok = 0;
        for (let o = -2; o <= 2 && !ok; o++) { const x = Math.round(mx + l.c * (l.r + o) - l.s * u), y = Math.round(my + l.s * (l.r + o) + l.c * u); if (x > 0 && y > 0 && x < w - 1 && y < h - 1) { const i = y * w + x; if (M[i] >= low * .8 && GX[i] * l.c + GY[i] * l.s > .85 * M[i]) ok = 1; } }
        l.sum[u + R + 1] = l.sum[u + R] + ok;
      }
      return l;
    });
  });
  const share = (l, p, q) => {
    const at = z => Math.min(R, Math.max(-R, Math.round(z[1] * l.c - z[0] * l.s))), a = at(p), b = at(q), lo = Math.min(a, b), hi = Math.max(a, b);
    return hi - lo < 8 ? 0 : (l.sum[hi + R + 1] - l.sum[lo + R]) / (hi - lo + 1);
  };
  // A sheet may run out of the picture on one side. That side is then the picture's own edge, where it shows paper
  const cut = level(V), frame = [[1, 0, 1 - mx], [0, 1, 1 - my], [-1, 0, 1 - mx], [0, -1, 1 - my]];
  frame.forEach(([c, s, r], n) => {
    const l = { c, s, r, sum: new Uint16Array(2 * R + 2), out: 1 };
    for (let u = -R; u <= R; u++) { const x = Math.round(mx + c * (r + 2) - s * u), y = Math.round(my + s * (r + 2) + c * u); l.sum[u + R + 1] = l.sum[u + R] + (x >= 0 && y >= 0 && x < w && y < h && V[y * w + x] > cut ? 1 : 0); }
    sides[n].push(l);
  });
  // Printed lines have paper on both sides, the edge of the sheet does not
  const edgy = (l, p, q) => {
    if (l.out) return .8; let a = 0, b = 0;
    for (let i = 1; i < 16; i++) { const x = mx + p[0] + (q[0] - p[0]) * i / 16, y = my + p[1] + (q[1] - p[1]) * i / 16, see = o => V[Math.min(h - 1, Math.max(0, Math.round(y + l.s * o))) * w + Math.min(w - 1, Math.max(0, Math.round(x + l.c * o)))]; a += see(7); b += see(-7); }
    return .6 + .4 * Math.min(1, Math.max(0, (1 - b / (a + 1)) / .12));
  };
  const inside = p => p && Math.abs(p[0]) < mx * 1.04 && Math.abs(p[1]) < my * 1.04;
  let best = null, top = 0;
  for (const L of sides[0]) for (const U of sides[1]) {
    const a = cross(L, U); if (!inside(a)) continue;
    for (const Q of sides[2]) {
      const b = cross(Q, U); if (!inside(b) || b[0] - a[0] < w * .2) continue; const s1 = share(U, a, b); if (s1 < .45) continue;
      for (const B of sides[3]) {
        const c = cross(Q, B), d = cross(L, B); if (!inside(c) || !inside(d) || d[1] - a[1] < h * .2 || c[1] - b[1] < h * .2 || c[0] - d[0] < w * .2) continue;
        const s2 = share(Q, b, c), s3 = share(B, d, c), s4 = share(L, a, d), least = Math.min(s1, s2, s3, s4); if (least < .45) continue;
        const q = [a, b, c, d], len = (m, n) => Math.hypot(m[0] - n[0], m[1] - n[1]), r1 = len(a, b) / len(d, c), r2 = len(a, d) / len(b, c);
        if (r1 < .5 || r1 > 2 || r2 < .5 || r2 > 2) continue;
        const size = areaOf(q) / (w * h), real = (s1 + s2 + s3 + s4) / 8 + least / 2; if (size < .1 || real < .6) continue;
        let score = real * real * Math.sqrt(size); if (score <= top || !!L.out + !!U.out + !!Q.out + !!B.out > 1) continue;
        score *= edgy(L, a, d) * edgy(U, a, b) * edgy(Q, b, c) * edgy(B, d, c); if (score > top) { top = score; best = q; }
      }
    }
  }
  best ||= areaSheet(V, w, h, cut); if (!best) return none;
  let q = best.map(p => [Math.min(sw, Math.max(0, (p[0] + mx) / g.k)), Math.min(sh, Math.max(0, (p[1] + my) / g.k))]);
  q = refine(src, sw, sh, q, exact ? 1400 : 640);
  return { q, area: areaOf(q) / (sw * sh), light: g.light };
}

// Follows each side of the sheet in a larger copy, so that the corners fit to about a millimetre
function refine(src, sw, sh, q0, size) {
  const { V, w, h, k } = grey(src, sw, sh, size, big), q = q0.map(p => [p[0] * k, p[1] * k]), reach = Math.round(Math.max(w, h) / 320 * 3), lines = [];
  const at = (x, y) => V[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, nx = -ty, ny = tx; // n points inwards
    let pts = [];
    for (let s = 0; s < 60; s++) {
      const u = L * (.04 + .92 * s / 59), prof = [];
      for (let o = -reach - 3; o <= reach + 3; o++) { let v = 0; for (let e = -4; e <= 4; e++) v += at(a[0] + tx * (u + e) + nx * o, a[1] + ty * (u + e) + ny * o); prof.push(v / 9); }
      let m = 0, where = 0; for (let j = 3; j < prof.length - 3; j++) { const d = prof[j + 1] + prof[j + 2] + prof[j + 3] - prof[j - 1] - prof[j - 2] - prof[j - 3]; if (d > m) { m = d; where = j - reach - 3; } }
      if (m > 6) pts.push([u, where]);
    }
    if (pts.length < 20) { lines.push(null); continue; }
    let m = 0, c = 0;
    for (let round = 0; round < 4; round++) {
      const n = pts.length, mu = pts.reduce((z, p) => z + p[0], 0) / n, mo = pts.reduce((z, p) => z + p[1], 0) / n;
      m = pts.reduce((z, p) => z + (p[0] - mu) * (p[1] - mo), 0) / (pts.reduce((z, p) => z + (p[0] - mu) ** 2, 0) || 1); c = mo - m * mu;
      const off = pts.map(p => Math.abs(p[1] - m * p[0] - c)), lim = Math.max(1.5, [...off].sort((x, y) => x - y)[n >> 1] * 2.5), next = pts.filter((_, j) => off[j] <= lim); if (next.length < 15 || next.length === n) break; pts = next;
    }
    c += 1; // a hair inside the edge, so no strip of the desk remains
    lines.push([[a[0] + nx * c, a[1] + ny * c], [a[0] + tx * L + nx * (c + m * L), a[1] + ty * L + ny * (c + m * L)]]);
  }
  return q.map((p, i) => {
    const l = lines[(i + 3) % 4] || [q[(i + 3) % 4], p], n = lines[i] || [p, q[(i + 1) % 4]];
    const [[x1, y1], [x2, y2]] = l, [[x3, y3], [x4, y4]] = n, d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4); if (Math.abs(d) < 1e-3) return [p[0] / k, p[1] / k];
    const A = x1 * y2 - y1 * x2, B = x3 * y4 - y3 * x4, r = [(A * (x3 - x4) - (x1 - x2) * B) / d, (A * (y3 - y4) - (y1 - y2) * B) / d];
    const c = Math.hypot(r[0] - p[0], r[1] - p[1]) > reach * 3 ? p : r; return [Math.min(sw, Math.max(0, c[0] / k)), Math.min(sh, Math.max(0, c[1] / k))];
  });
}
