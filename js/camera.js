// The camera screen: outlines the sheet live, focuses on it and takes a photo at full size.
import { h, dialog, ibtn, icon, pickFiles, toast } from './ui.js';
import { findSheet } from './detect.js';
import { pref } from './db.js';
import { merge } from './merge.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const inTime = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('camera took too long'); })]);

// Size and crispness of a picture, to keep the best of several
async function inspect(blob) {
  const b = await createImageBitmap(blob), long = Math.max(b.width, b.height), n = Math.min(1200, b.width, b.height), c = h('canvas', { width: n, height: n }), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(b, (n - b.width) / 2, (n - b.height) / 2); b.close();
  const D = x.getImageData(0, 0, n, n).data, hist = new Uint32Array(1024); let s = 0, m = 0, k = 0;
  for (let y = 2; y < n - 2; y += 2) for (let i = 2; i < n - 2; i++) { const o = (y * n + i) * 4 + 1, d = 2 * D[o] - D[o - 8] - D[o + 8]; s += d * d; hist[Math.abs(d)]++; m++; }
  for (let t = hist[0]; t < m / 2;) t += hist[++k]; // the middle value comes from empty paper, so it is the grain
  // Grain looks like fine detail too. Its share (the middle value, measured between whole steps) is taken off, so a grainy photo can't pass as a crisp one
  let below = 0; for (let i = 0; i < k; i++) below += hist[i]; const mid = Math.max(0, k - .5 + (m / 2 - below) / hist[k]);
  return { blob, long, crisp: Math.max(0, s / m - 6 * (mid / 1.65) ** 2), grain: k / 1.65 };
}

// Resolves with the photo as a list of files (empty when cancelled), just like pickFiles
export async function photograph() {
  const other = async () => (await pickFiles('image/*', { camera: true })).map(f => Object.assign(f, { how: 'Camera app' }));
  if (!navigator.mediaDevices?.getUserMedia) return other();
  const still = 'ImageCapture' in window; // without it the photo is a frame of the video, so the video must be as large as possible
  const SMALL = { width: { ideal: 1920 }, height: { ideal: 1440 } }, LARGE = { width: { ideal: 4096 }, height: { ideal: 3072 } };
  let stream, closed = false, large = !still || pref.get('largeVideo', false); // some browsers only give small photos; there the video itself is opened at full size
  const stop = () => stream?.getTracks().forEach(t => t.stop());
  const video = h('video', { muted: true, playsInline: true, autoplay: true }), over = h('canvas'), hint = h('p', { role: 'status' }, 'Starting the camera…');
  const shot = await dialog('Quick scan', close => {
    const wrap = h('div', { class: 'scanwrap cam' }, video, over);
    const light = ibtn('light', 'Light', () => { lamp = !lamp; tune(); light.setAttribute('aria-pressed', String(lamp)); }, { hidden: true, 'aria-pressed': 'false' });
    const fire = h('button', { type: 'button', class: 'shutter', 'aria-label': 'Take photo', disabled: true, onclick: take });
    let track, caps = {}, lamp = false, spot = null, tuned = null, quad = null, seen = 0, lost = 0, busy = false, quick = null, aim = 'continuous'; // aim = how the camera focuses at the moment

    // All camera settings go in one call, because each call replaces the one before
    async function tune() {
      const o = {};
      if (caps.focusMode?.includes(aim)) o.focusMode = aim;
      if (spot && navigator.mediaDevices.getSupportedConstraints().pointsOfInterest) o.pointsOfInterest = [spot];
      if (caps.torch) o.torch = lamp;
      Object.assign(o, quick || (caps.exposureMode?.includes('continuous') ? { exposureMode: 'continuous' } : {}));
      if (Object.keys(o).length) try { await inTime(track.applyConstraints({ advanced: [o] }), 1500); } catch (e) { console.warn('camera setting', e); }
    }
    // In weak light the camera exposes so long that a shaking hand blurs the letters: ask for a shorter time and more sensitivity.
    // That gives more grain, which combining several photos takes away again
    async function shorten() {
      const s = track.getSettings?.() || {}, LONGEST = 200, MOST = 2.5; // 1/50 s in units of 0.1 ms, and how much more sensitive the camera may get
      if (lamp || !caps.exposureMode?.includes('manual') || !(s.exposureTime > LONGEST) || !s.iso || !caps.iso?.max) return;
      const most = Math.min(s.exposureTime / LONGEST, caps.iso.max / s.iso, MOST), time = Math.ceil(s.exposureTime / most / 100) * 100, k = s.exposureTime / time; // whole 1/100 s, or lamps leave stripes
      const before = findSheet(video, video.videoWidth, video.videoHeight).light; if (k < 1.2) return;
      quick = { exposureMode: 'manual', exposureTime: Math.max(caps.exposureTime?.min || 1, time), iso: Math.min(caps.iso.max, Math.round(s.iso * k)) };
      await tune(); await wait(500); if (findSheet(video, video.videoWidth, video.videoHeight).light < before * .75) { quick = null; await tune(); await wait(500); } // too dark: the camera knows better
    }
    async function open() {
      stop(); stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, ...(large ? LARGE : SMALL) } });
      if (closed) return stop();
      track = stream.getVideoTracks()[0]; caps = track.getCapabilities?.() || {}; video.srcObject = stream; try { await video.play(); } catch {}
    }
    async function start() {
      try { await open(); }
      catch (e) { console.warn(e); hint.textContent = e.name === 'NotAllowedError' ? 'Heft may not use the camera. Allow it in the browser settings, or use the camera app.' : 'The camera could not be started. Use the camera app instead.'; return; }
      if (closed) return; light.hidden = !caps.torch;
      fire.disabled = false; tune(); look();
    }
    function draw() {
      const r = wrap.getBoundingClientRect(), dpr = devicePixelRatio || 1, x = over.getContext('2d'); over.width = r.width * dpr; over.height = r.height * dpr; if (!quad) return;
      const k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight), ox = (r.width - video.videoWidth * k) / 2, oy = (r.height - video.videoHeight * k) / 2, ready = seen > 3;
      x.scale(dpr, dpr); x.beginPath(); quad.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] * k + ox, p[1] * k + oy)); x.closePath();
      x.fillStyle = ready ? 'rgba(60,200,110,.16)' : 'rgba(91,131,255,.14)'; x.fill(); x.lineWidth = 4; x.lineJoin = 'round'; x.strokeStyle = ready ? '#3cc86e' : '#5b83ff'; x.stroke();
    }
    async function look() {
      while (!closed) {
        if (!busy && video.videoWidth) {
          const W = video.videoWidth, H = video.videoHeight, f = findSheet(video, W, H);
          if (f.q) {
            const far = quad ? Math.max(...f.q.map((p, i) => Math.hypot(p[0] - quad[i][0], p[1] - quad[i][1]))) / Math.max(W, H) : 1;
            quad = far < .06 ? quad.map((p, i) => [p[0] + (f.q[i][0] - p[0]) * .5, p[1] + (f.q[i][1] - p[1]) * .5]) : f.q; seen = far < .06 ? seen + 1 : 0; lost = 0;
            spot = { x: quad.reduce((s, p) => s + p[0], 0) / 4 / W, y: quad.reduce((s, p) => s + p[1], 0) / 4 / H };
            if (seen === 3 && (!tuned || Math.hypot(spot.x - tuned.x, spot.y - tuned.y) > .12)) { tuned = spot; tune(); } // focus on the sheet, not on the desk
          } else if (++lost > 4) { quad = null; seen = 0; }
          hint.textContent = f.light < 60 ? (caps.torch && !lamp ? 'It is dark here. The light button gives the sharpest photo.' : 'It is dark here. More light makes the photo sharper.')
            : !quad ? 'Point the camera at the whole sheet' : f.area < .4 ? 'Move closer, so the sheet fills the picture' : seen > 3 ? 'Sheet found. Hold still and take the photo' : 'Hold still';
          draw();
        }
        await wait(110);
      }
    }
    async function frame() {
      const c = h('canvas', { width: video.videoWidth, height: video.videoHeight }); c.getContext('2d').drawImage(video, 0, 0);
      return new Promise(r => c.toBlob(r, 'image/jpeg', .96));
    }
    // Focusing comes last: every later change of the settings could make the camera search for focus again
    async function take() {
      if (busy) return; busy = true; fire.disabled = true; hint.textContent = 'Focusing. Hold still…';
      try {
        const full = () => Math.min(4096, Math.max(caps.width?.max || 0, caps.height?.max || 0));
        const focus = async () => { if (caps.focusMode?.includes('single-shot')) { aim = 'single-shot'; await tune(); await wait(1000); } };
        const frames = async () => { for (let i = 0; i < 6; i++) { shots.push(await inspect(await frame())); await wait(120); } };
        await shorten(); await focus(); hint.textContent = 'Taking the photo. Hold still…'; const shots = [];
        if (large) await frames();
        else try {
          const cam = new ImageCapture(track), can = await inTime(cam.getPhotoCapabilities(), 3000).catch(() => ({})), big = {};
          if (can.imageWidth?.max && can.imageHeight?.max) { big.imageWidth = can.imageWidth.max; big.imageHeight = can.imageHeight.max; }
          for (let i = 0; i < 2 || (i < 5 && shots[0].grain > 1.5 && shots[0].long >= full() * .85); i++) { // grainy, so weak light: take more to combine
            if (i > 1) hint.textContent = `Weak light: taking photo ${i + 1} of 5. Hold still…`; shots.push(await inspect(await inTime(cam.takePhoto(big), 8000)));
          }
        } catch (e) { console.warn('photo', e); }
        const got = Math.max(0, ...shots.map(s => s.long)), can = full();
        if (!large && !closed && (got < can * .85 || (got < 3000 && !pref.get('largeTried', false)))) try { // the photo is smaller than the camera can do: take it from the video at full size
          hint.textContent = 'Getting a larger photo. Hold still…'; large = true; aim = 'continuous'; await inTime(open(), 6000); await tune(); await wait(1200); await focus();
          if (!closed) await frames(); pref.set('largeTried', true); if (Math.max(...shots.map(s => s.long)) > got * 1.1) pref.set('largeVideo', true); else large = false;
        } catch (e) { console.warn('larger video', e); }
        if (closed) return; if (!shots.length) throw new Error('no photo');
        const long = Math.max(...shots.map(s => s.long)), good = shots.filter(s => s.long > long * .9).sort((a, b) => b.crisp - a.crisp); // most pixels first, then the crispest
        let best = good[0].blob, joined = 1; const more = good.filter(s => s.crisp > good[0].crisp * .7).slice(0, 4);
        if (good[0].grain > 1.5 && more.length > 1) try { ({ blob: best, used: joined } = await merge(more.map(s => s.blob), good[0].grain, (i, n) => { hint.textContent = `You can move again. Combining photo ${i} of ${n}…`; })); } catch (e) { console.error('combining', e); }
        if (closed) return;
        close(Object.assign(new File([best], 'photo.jpg', { type: best.type || 'image/jpeg' }), { how: `Quick scan, ${joined} combined, ${large ? 'video' : 'photo'}` }));
      } catch (e) { console.error(e); toast('The photo did not work. Try again or use the camera app'); busy = false; fire.disabled = false; quick = null; aim = 'continuous'; tune(); }
    }
    new ResizeObserver(() => draw()).observe(wrap); start();
    return [wrap, h('div', { class: 'scanbar cambar' }, hint, h('div', { class: 'camkeys' }, h('div', {}, light), fire, h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => close('app') }, icon('camera'), 'Camera app'))))];
  }, 'full');
  closed = true; stop(); video.srcObject = null;
  return shot === 'app' ? other() : shot ? [shot] : [];
}
