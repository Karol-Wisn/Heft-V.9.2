// Page colours, and ink that stays readable on them.
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = a => '#' + a.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const lum = c => { const [r, g, b] = rgb(c).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
export const mix = (a, b, t) => { const y = rgb(b); return hex(rgb(a).map((v, i) => v + (y[i] - v) * t)); };
export const isDark = c => lum(c) < .18;
export const onColor = c => lum(c) > .36 ? '#17191c' : '#ffffff';
// What a page really looks like: worksheets stay white unless they are coloured too
export const pageColor = rec => rec.bg && !rec.tint ? '#ffffff' : rec.color || '#ffffff';

const known = new Map();
// Dark ink becomes light on a dark page, and white ink dark on a white page. The saved colour never changes.
export function inkOn(c, page) {
  const key = c + page; let r = known.get(key); if (r) return r;
  r = c; const dark = isDark(page), k = contrast(c, page);
  // Black, grey and white ink gets strong contrast; coloured ink only as much as it needs, to keep its colour
  const v = rgb(c), goal = Math.max(...v) - Math.min(...v) < 30 ? 13 : 5;
  if (dark ? k < 3 : k < 1.15) for (let t = .1; t <= 1 && contrast(r, page) < goal; t += .05) r = mix(c, dark ? '#f1f3f5' : '#17191c', t);
  known.set(key, r); return r;
}
