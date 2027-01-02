/* Visualizers. Everything here is drawn from the audio that is playing right now. */
// Everything sits inside one function, so its names do not clash with the rest of the player.
(() => {
// stage: the full-window layer. flat: the canvas for 2D scenes. deep: the canvas for graphics card scenes.
const stage = $('stage'), flat = $('flat'), deep = $('deep'), g = flat.getContext('2d');
// calm lowers movement when Windows is set to show fewer animations.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : 1;
// BANDS: slices of the sound from bass to treble. HIST: moments of history kept. WAVE: waveform points sent to the graphics card.
const BANDS = 96, HIST = 256, WAVE = 1024;
// The saved choices, and when auto-change last switched scene.
// scene: the one being drawn. front: the one the full window opens with.
let open = false, scene = store.get('scene', 'bars'), front = scene, colour = store.get('colour', 'Cover'), auto = store.get('auto', false), autoAt = 0;
// W and H: the size of the window. wake: the timer that hides the controls. coverPal: colors taken from the cover.
let W = 0, H = 0, last = 0, raf = 0, wake = 0, cover = null, coverPal = null;

/* ---------- Audio ---------- */
// The parts of the audio engine:
//   pre        whichever source is chosen goes in here, only to be measured
//   mono       measures frequencies
//   left/right measure the waveform on each side
//   gain       the volume, for this player's own sound
//   bins       where each of the 96 bands starts in the frequency data
let ctx, gain, pre, elSrc, mono, left, right, dB, bins;
// late and heard: the same sound held back until the speakers play it, for the visualizers in pulse.js.
let late, heard; const HL = new Float32Array(2048), HR = new Float32Array(2048);
// What every scene draws from, updated each frame: band levels, the waveform on each side, overall bass, mids and highs,
// kick and snare pulses that start at how hard the drum was hit and then fade, hitK and hitS for the exact frame of a hit, and flow, a clock that runs faster
// when the music is busy.
const A = { bands: new Float32Array(BANDS), L: new Float32Array(2048), R: new Float32Array(2048), low: 0, mid: 0, high: 0, kick: 0, snare: 0, hitK: false, hitS: false, flow: 0, t: 0, dt: 0, level: 0 };
// The loudest recent moment, used for automatic gain.
const ref = { peak: 0.5 };
// The drum listeners (ears.js). ear listens for most scenes. earLate hears what the speakers are playing at this moment, for the
// scenes in pulse.js.
const ear = ears(), earLate = ears();
// Build the audio engine the first time it is needed.
// asleep: get everything ready but leave the speakers alone. Nothing sounds until the next call wakes it.
function setup(asleep) {
  if (ctx) { if (!asleep) ctx.resume(); return; }
  ctx = new AudioContext({ latencyHint: 'playback' });
  if (sink) ctx.setSinkId(sink).catch(() => {}); // Stay on the chosen output once visuals take over the sound.
  // Upmix so that mono sources still feed both sides.
  pre = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
  mono = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0 });
  left = new AnalyserNode(ctx, { fftSize: 2048 }); right = new AnalyserNode(ctx, { fftSize: 2048 });
  const split = ctx.createChannelSplitter(2);
  pre.connect(mono); pre.connect(split); split.connect(left, 0); split.connect(right, 1);
  late = new DelayNode(ctx, { maxDelayTime: 1, channelCount: 2, channelCountMode: 'explicit' }); const split2 = ctx.createChannelSplitter(2); pre.connect(late); late.connect(split2);
  heard = [0, 1].map(k => { const a = new AnalyserNode(ctx, { fftSize: 2048 }); split2.connect(a, k); return a; });
  analysis.attach(ctx, pre);
  dB = new Float32Array(mono.frequencyBinCount);
  // Space the bands the way we hear: each covers the same musical distance, from 32 Hz to 16 kHz.
  const top = Math.min(16000, ctx.sampleRate * 0.45), hz = ctx.sampleRate / mono.fftSize;
  bins = Array.from({ length: BANDS + 1 }, (_, i) => 32 * (top / 32) ** (i / BANDS) / hz);
  asleep ? ctx.suspend() : ctx.resume();
}
/* Source: 'app' is this player, 'system' is everything the computer plays, anything else is an input's device id.
   Outside sources are only analysed. They are never recorded or played back. */
// chosen is the source picked for the full window. Behind the library it is always this player.
let source = store.get('source', 'app'), chosen = source, tap = null, stream = null, turn = 0;
// live: is the chosen source making sound? say: show a message in the toolbar.
const live = () => source === 'app' ? !audio.paused : !!stream;
const say = t => { $('vizNote').textContent = t; };
// Disconnect the current source and release the microphone or system audio.
function unplug() { tap?.disconnect(pre); tap = null; stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; }
// Switch to another source. turn makes sure only the latest request counts.
// keep: remember this as the user's choice.
async function plug(want, keep = true) {
  const mine = ++turn; setup(); unplug(); say(''); source = want;
  if (want !== 'app') try {
    // Turn off call-style processing, which would distort music.
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    // Windows offers system sound through screen sharing. The picture is stopped at once and never used.
    const s = want === 'system' ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: plain })
      : await navigator.mediaDevices.getUserMedia({ audio: { ...plain, channelCount: { ideal: 2 }, deviceId: { exact: want } } });
    s.getVideoTracks().forEach(t => t.stop());
    // The user may have switched again or closed the visuals while Windows was asking.
    if (mine !== turn || !open) { s.getTracks().forEach(t => t.stop()); return; }
    if (!s.getAudioTracks().length) throw new Error('no audio');
    stream = new MediaStream(s.getAudioTracks()); tap = ctx.createMediaStreamSource(stream); tap.connect(pre);
    stream.getAudioTracks()[0].onended = () => { plug('app'); say('That source was disconnected, so visuals are following Offcuts again.'); };
  } catch (e) {
    if (mine !== turn) return; console.warn('source: ' + e.message); source = 'app';
    say(want === 'system' ? "Couldn't listen to this computer's audio. Visuals are following Offcuts." : "Couldn't open that input. Check that it's connected and that Windows lets desktop apps use the microphone.");
  }
  // This player's own sound. It has to be routed through the engine from now on, so it is connected to the speakers too.
  if (source === 'app') {
    if (!elSrc) { elSrc = ctx.createMediaElementSource(audio); gain = ctx.createGain(); elSrc.connect(gain); gain.connect(ctx.destination); setVolume(volume); }
    tap = elSrc; tap.connect(pre);
  }
  analysis.reset(); if (keep) store.set('source', chosen = source); ref.peak = .5; listSources();
}
// Fill the Source menu.
async function listSources() {
  let ins = []; try { ins = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId)); } catch {}
  const opts = [['app', 'Offcuts'], ['system', 'Everything on this computer'], ...ins.map((d, i) => [d.deviceId, d.label || `Input ${i + 1}`])];
  $('source').replaceChildren(...opts.map(([value, textContent]) => el('option', { value, textContent }))); $('source').value = source;
}
// Volume sits after the analysers, so turning it down doesn't shrink the visuals.
let sink = '';
async function setSink(id) { sink = id; if (ctx && ctx.sinkId !== id) await ctx.setSinkId(id); }
let volume = audio.volume;
function setVolume(v) { volume = v; if (gain) { audio.volume = 1; gain.gain.value = v; } else audio.volume = v; }

// Loudness at a point between two frequency steps.
function dbAt(x) { const i = Math.floor(x), f = x - i; return dB[i] * (1 - f) + dB[Math.min(i + 1, dB.length - 1)] * f; }
// Measure the sound once per frame. dt is the time since the last frame.
// A faulty file can hold samples that aren't numbers. The visuals carry each moment into the next, so one would freeze them for good.
function sound(b, quiet) { for (let i = 0; i < b.length; i++) if (Number.isNaN(b[i]) || b[i] === Infinity) b[i] = quiet; }
function listen(dt) {
  mono.getFloatFrequencyData(dB); left.getFloatTimeDomainData(A.L); right.getFloatTimeDomainData(A.R); sound(dB, -Infinity); sound(A.L, 0); sound(A.R, 0);
  let max = 0;
  for (let i = 0; i < BANDS; i++) {
    // Take the loudest frequency inside each band.
    const a = bins[i], b = bins[i + 1]; let v = dbAt((a + b) / 2);
    for (let j = Math.ceil(a); j < b; j++) v = Math.max(v, dB[j]);
    if (!isFinite(v)) v = -160;
    // Turn decibels into a 0 to 1 level, with a small lift for the treble, which is naturally quieter.
    v = Math.max(0, Math.min(1.2, (v + 88 + i * 0.14) / 68));
    max = Math.max(max, v);
    // Rise quickly, fall slowly.
    const n = Math.min(1, v / ref.peak) ** 1.7;
    A.bands[i] += (n - A.bands[i]) * (1 - Math.exp(-dt * (n > A.bands[i] ? 45 : 9)));
  }
  // Slow automatic gain keeps quiet demos and loud masters equally lively.
  ref.peak += (Math.max(0.35, max) - ref.peak) * (1 - Math.exp(-dt * (max > ref.peak ? 8 : 0.25)));
  const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += A.bands[i]; return s / (b - a); };
  A.low = avg(2, 22); A.mid = avg(22, 60); A.high = avg(60, 94); A.level = (A.low + A.mid + A.high) / 3;
  A.t += dt; A.dt = dt; A.flow += dt * (0.12 + A.low * 0.9 + A.mid * 0.5) * calm;
  // The drums. Each hit keeps its own strength, so a ghost note moves less than a big snare.
  const e = ear.hear(A.L, A.R, ctx.sampleRate, dt); A.hitK = e.hitK; A.hitS = e.hitS; A.kick = e.kick; A.snare = e.snare;
}

/* ---------- Colour ---------- */
// Three-step color sets: dark, main, bright.
const PALS = { Cover: null, White: [[90, 90, 96], [190, 190, 196], [255, 255, 255]], Aqua: [[0, 84, 96], [0, 238, 208], [255, 255, 255]], Heat: [[120, 14, 60], [255, 84, 30], [255, 226, 130]], Ultraviolet: [[60, 30, 200], [222, 50, 220], [150, 235, 255]] };
// The colors in use now. The cover's colors only make sense for this player's own songs.
const pal = () => PALS[colour] || (source !== 'app' ? PALS.Ultraviolet : coverPal || PALS.White);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// A color from the set, from 0 (dark) to 1 (bright), and the same as text for the canvas.
function rgb(t) { const p = pal(); t = Math.max(0, Math.min(1, t)); return t < .5 ? mix(p[0], p[1], t * 2) : mix(p[1], p[2], t * 2 - 1); }
const css = (t, a = 1) => { const c = rgb(t); return `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0} / ${a})`; };
// Convert between red-green-blue and hue-saturation-lightness.
function hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2; let h = 0; if (d) h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l]; }
function toRgb(h, s, l) { const f = n => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; }
// Take the strongest hue in the cover, plus a second one that is clearly different, if there is one.
function readCover(d) {
  const hue = Array.from({ length: 24 }, () => ({ n: 0, h: 0, s: 0 }));
  for (let i = 0; i < d.length; i += 4) { const [h, s, l] = hsl(d[i], d[i + 1], d[i + 2]), w = s * (1 - Math.abs(2 * l - 1)); const b = hue[Math.floor(h / 15) % 24]; b.n += w; b.h += h * w; b.s += s * w; }
  const best = hue.filter(b => b.n > 6).sort((a, b) => b.n - a.n);
  if (!best.length) return null;
  const a = best[0], h1 = a.h / a.n, s1 = Math.max(.45, a.s / a.n);
  const far = best.find(b => { const x = Math.abs(b.h / b.n - h1); return Math.min(x, 360 - x) > 40; }), h2 = far ? far.h / far.n : h1;
  return [toRgb(h2, far ? .7 : s1, .3), toRgb(h1, s1, .58), toRgb(h1, Math.min(.8, s1), .88)];
}
// Make a color set from a single color, for covers with little color.
const shades = hex => /^#/.test(hex) ? [rgbOf(hex).map(v => v * .36), rgbOf(hex), rgbOf(blend(hex, '#ffffff', .72))] : null;
// Called on every track change. The project's plain color is used until the cover has loaded.
function track() {
  analysis.reset(); if (open) analysis.changed();
  cover = null; const p = now?.p; coverPal = p?.color ? shades(lively(rgbOf(p.color))) : null; if (!p?.cover) return;
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => { if (now?.p.slug === p.slug) cover = img; };
  // The colors come from a small copy, see pixels() in theme.js.
  Promise.all([pixels(coverUrl(p), 32), pixels(coverUrl(p), 48)]).then(([a, b]) => { if (now?.p.slug === p.slug) coverPal = readCover(a) || shades(coverColor(b)); }).catch(() => {});
  img.src = coverUrl(p);
}

/* ---------- 2D scenes ---------- */
// fade leaves a trail by darkening the last frame. The amount depends on time, so it looks the same at any frame rate.
const fade = a => { g.globalCompositeOperation = 'source-over'; g.fillStyle = `rgb(0 0 0 / ${1 - Math.pow(1 - a, A.dt * 60)})`; g.fillRect(0, 0, W, H); };
const clear = () => { g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); };
const font = (px, w = 500) => { g.font = `${w} ${px}px Hanken, sans-serif`; };
// Bars: one per band, each with a cap that hangs for a moment, then falls.
const caps = new Float32Array(BANDS), capV = new Float32Array(BANDS);
function bars() {
  clear();
  const n = W < 700 ? 48 : BANDS, k = BANDS / n, pad = W * .05, step = (W - pad * 2) / n, w = step * .72, base = H * .82, tall = H * .68;
  for (let i = 0; i < n; i++) {
    let v = 0; for (let j = 0; j < k; j++) v = Math.max(v, A.bands[i * k + j]);
    if (v >= caps[i]) { caps[i] = v; capV[i] = 0; } else { capV[i] += A.dt * 1.4; caps[i] = Math.max(0, caps[i] - capV[i] * A.dt); }
    const x = pad + i * step, h = Math.max(2, v * tall);
    g.fillStyle = css(.18 + v * .75); g.fillRect(x, base - h, w, h);
    g.fillStyle = css(.3 + v * .5, .16); g.fillRect(x, base + 5, w, h * .22);
    g.fillStyle = css(1); g.fillRect(x, base - caps[i] * tall - 6, w, 2);
  }
}
// Draw one waveform line across the window.
function trace(buf, y, amp, width, style) {
  let s = 0; for (let i = 1; i < 900; i++) if (buf[i - 1] < 0 && buf[i] >= 0) { s = i; break; } // Start on a rising edge so the picture holds still.
  const n = 1100; g.beginPath();
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * W, v = y - buf[s + i] * amp; i ? g.lineTo(x, v) : g.moveTo(x, v); }
  g.lineWidth = width; g.strokeStyle = style; g.lineJoin = 'round'; g.stroke();
}
// Waveform: the right side faint behind, the left bright in front, scaled to stay a readable size.
function scope() {
  fade(.28); g.globalCompositeOperation = 'lighter';
  let m = .12; for (const v of A.L) m = Math.max(m, Math.abs(v)); scope.m = Math.max(m, (scope.m || .3) * Math.exp(-A.dt * 2.2));
  const amp = H * .36 / scope.m;
  trace(A.R, H / 2, amp, 2, css(.12, .8));
  trace(A.L, H / 2, amp, 9 + A.kick * 10, css(.5, .16)); trace(A.L, H / 2, amp, 2.5, css(.9));
}
// Spectrogram: time runs left to right, pitch upwards, and brighter means louder. Only the newest column is drawn each frame.
let fall, fallX = 0, fallT = 0; const ROWS = 320;
function waterfall() {
  if (!fall) { fall = new OffscreenCanvas(900, ROWS).getContext('2d'); fall.fillStyle = '#000'; fall.fillRect(0, 0, 900, ROWS); }
  // Work out how many columns this much time is worth.
  fallT += A.dt * 90; const cols = Math.min(12, Math.floor(fallT)); fallT -= Math.floor(fallT);
  if (cols && live()) {
    const im = fall.createImageData(1, ROWS), hz = ctx.sampleRate / mono.fftSize;
    for (let y = 0; y < ROWS; y++) {
      const f = 32 * 500 ** (1 - y / ROWS), v = Math.max(0, Math.min(1, ((Math.max(-160, dbAt(Math.min(dB.length - 2, f / hz))) + 92 + (1 - y / ROWS) * 20) / 72) / Math.max(.6, ref.peak))) ** 1.8;
      const c = rgb(v), k = Math.min(1, v * 2.2); im.data.set([c[0] * k, c[1] * k, c[2] * k, 255], y * 4);
    }
    for (let i = 0; i < cols; i++) { fall.putImageData(im, fallX, 0); fallX = (fallX + 1) % 900; }
  }
  clear(); g.imageSmoothingEnabled = true;
  // The picture wraps around like a loop of tape, so it is drawn in two pieces.
  const s = W / 900; g.drawImage(fall.canvas, fallX, 0, 900 - fallX, ROWS, 0, 0, (900 - fallX) * s, H); if (fallX) g.drawImage(fall.canvas, 0, 0, fallX, ROWS, (900 - fallX) * s - .5, 0, fallX * s + .5, H);
  font(13); g.textAlign = 'left'; g.fillStyle = '#fff';
  // Frequency labels, each on a dark backing so it reads over loud parts.
  for (const [f, n] of [[100, '100 Hz'], [1000, '1 kHz'], [10000, '10 kHz']]) { const y = H * (1 - Math.log(f / 32) / Math.log(500)); g.fillStyle = '#000b'; g.fillRect(8, y - 11, g.measureText(n).width + 12, 21); g.fillStyle = '#eee'; g.fillText(n, 14, y + 4); }
}
// Meters: a needle for average loudness, and a bar with a held marker for peaks. One set per side.
const M = [{ rms: -60, peak: -60, hold: -60, at: 0, clip: -9 }, { rms: -60, peak: -60, hold: -60, at: 0, clip: -9 }];
function meters() {
  clear();
  [A.L, A.R].forEach((b, c) => {
    const m = M[c]; let sum = 0, pk = 0; for (const v of b) { sum += v * v; pk = Math.max(pk, Math.abs(v)); }
    // Average and peak level, in decibels.
    const r = Math.max(-60, 10 * Math.log10(sum / b.length + 1e-9)), p = Math.max(-60, 20 * Math.log10(pk + 1e-9));
    m.rms += (r - m.rms) * (1 - Math.exp(-A.dt / .13)); m.peak = p > m.peak ? p : Math.max(-60, m.peak - 24 * A.dt);
    if (p > m.hold || A.t - m.at > 1.6) { m.hold = p; m.at = A.t; } if (pk >= .999) m.clip = A.t;
    // Side by side in a wide window, stacked in a tall one.
    const side = W > H * 1.05, cw = side ? W / 2 : W, ch = side ? H : H / 2, ox = side ? c * cw : 0, oy = side ? 0 : c * ch;
    const R = Math.min(cw * .42, ch * .52), cx = ox + cw / 2, cy = oy + ch * .5 + R * .42;
    // Angle on the dial for a level.
    const ang = d => (-.25 + .5 * Math.max(0, (d + 48) / 48) ** 1.5) * Math.PI - Math.PI / 2;
    // The scale, with the last 6 dB drawn thicker, then its marks and numbers.
    g.lineWidth = 3; g.strokeStyle = css(.45); g.beginPath(); g.arc(cx, cy, R, ang(-48), ang(-6)); g.stroke();
    g.lineWidth = 9; g.strokeStyle = css(1); g.beginPath(); g.arc(cx, cy, R + 3, ang(-6), ang(0)); g.stroke();
    g.fillStyle = '#ddd'; g.textAlign = 'center'; font(Math.max(11, R * .06));
    for (const d of [-48, -30, -20, -14, -10, -6, -3, 0]) { const a = ang(d), x = Math.cos(a), y = Math.sin(a); g.lineWidth = 2; g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(cx + x * R, cy + y * R); g.lineTo(cx + x * R * .95, cy + y * R * .95); g.stroke(); g.fillText(d, cx + x * (R * 1.09), cy + y * (R * 1.09) + 4); }
    // The needle.
    const a = ang(m.rms); g.lineCap = 'round'; g.lineWidth = 3; g.strokeStyle = css(.95); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * .92, cy + Math.sin(a) * R * .92); g.stroke(); g.lineCap = 'butt';
    g.fillStyle = css(.6); g.beginPath(); g.arc(cx, cy, R * .045, 0, 7); g.fill();
    // The peak bar and its label.
    const bx = cx - R * .9, by = cy + R * .2, bw = R * 1.8, bh = R * .08, at = d => (d + 60) / 60 * bw;
    g.fillStyle = '#1f1f1f'; g.fillRect(bx, by, bw, bh); g.fillStyle = css(.55); g.fillRect(bx, by, at(m.peak), bh); if (m.hold > -60) { g.fillStyle = '#fff'; g.fillRect(bx + at(m.hold) - 2, by, 3, bh); }
    font(Math.max(12, R * .065)); g.fillStyle = '#bbb'; g.fillText(`${c ? 'Right' : 'Left'}, peak ${m.hold <= -60 ? 'silent' : m.hold.toFixed(1) + ' dB'}${A.t - m.clip < 1.5 ? ', at full scale' : ''}`, cx, by + bh + R * .12);
  });
}
// Stereo: left against right. Sound in the middle makes a vertical line, and wide sound spreads out.
function stereo() {
  fade(.13); g.globalCompositeOperation = 'lighter';
  let m = .1, lr = 0, ll = 1e-9, rr = 1e-9; for (let i = 0; i < 2048; i++) { const l = A.L[i], r = A.R[i]; m = Math.max(m, Math.abs(l), Math.abs(r)); lr += l * r; ll += l * l; rr += r * r; }
  // stereo.c: how alike the two sides are, from -1 (opposite) to 1 (the same).
  stereo.m = Math.max(m, (stereo.m || .3) * Math.exp(-A.dt * .8)); stereo.c = (stereo.c || 0) + (lr / Math.sqrt(ll * rr) - (stereo.c || 0)) * Math.min(1, A.dt * 6);
  const cx = W / 2, cy = H * .47, s = Math.min(W, H) * .36 / stereo.m; g.lineWidth = 1.3;
  // Drawn in eight parts, from dim to bright, so the direction can be seen.
  for (let k = 0; k < 8; k++) { g.beginPath(); g.strokeStyle = css(.3 + k * .09, .6); for (let i = k * 256; i <= Math.min(2047, k * 256 + 256); i++) { const l = A.L[i], r = A.R[i], x = cx + (r - l) * .7071 * s, y = cy - (l + r) * .7071 * s; i === k * 256 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  g.globalCompositeOperation = 'source-over'; const bw = Math.min(360, W * .5), bx = cx - bw / 2, by = H * .9;
  g.fillStyle = '#000'; g.fillRect(bx - 70, by - 16, bw + 140, 32); g.fillStyle = '#333'; g.fillRect(bx, by, bw, 3); g.fillStyle = css(.8); g.fillRect(cx + stereo.c * bw / 2 - 3, by - 7, 6, 17);
  font(13); g.fillStyle = '#aaa'; g.textAlign = 'right'; g.fillText('Wide', bx - 12, by + 6); g.textAlign = 'left'; g.fillText('Mono', bx + bw + 12, by + 6);
}
// Ring: the bands wrapped around the cover, mirrored so the two halves match.
function ring() {
  fade(.45); const cx = W / 2, cy = H / 2, base = Math.min(W, H) * (.2 + A.kick * .018 * calm), n = 180, spin = A.flow * .15;
  for (let i = 0; i < n; i++) {
    const m = i < n / 2 ? i : n - 1 - i, v = A.bands[Math.floor(m / (n / 2) * 88)], a = i / n * Math.PI * 2 + Math.PI / 2 + spin, h = 3 + v * Math.min(W, H) * .25, x = Math.cos(a), y = Math.sin(a);
    g.strokeStyle = css(.2 + v * .8); g.lineWidth = base * Math.PI * 2 / n * .62; g.beginPath(); g.moveTo(cx + x * (base + 8), cy + y * (base + 8)); g.lineTo(cx + x * (base + 8 + h), cy + y * (base + 8 + h)); g.stroke();
  }
  // The cover, cut to a circle.
  g.save(); g.beginPath(); g.arc(cx, cy, base, 0, 7); g.clip();
  if (cover && source === 'app') { const k = Math.max(base * 2 / cover.width, base * 2 / cover.height); g.drawImage(cover, cx - cover.width * k / 2, cy - cover.height * k / 2, cover.width * k, cover.height * k); } else { g.fillStyle = css(.3); g.fillRect(cx - base, cy - base, base * 2, base * 2); }
  g.restore();
}

// These run on the graphics card. A vertex shader decides where points go and a fragment shader decides their color.
// Both are short programs written in GLSL, stored here as text.
/* ---------- GPU scenes ---------- */
// HEAD goes at the top of every shader: the inputs, and helpers for colors, band levels and natural-looking noise.
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec2 res; uniform float time, flow, low, mid, high, kick, snare, head, zoom, twist, sides; uniform vec3 c1, c2, c3; uniform sampler2D spec, wave, hist, prev;
vec3 pal(float t){ t=clamp(t,0.,1.); return t<.5?mix(c1,c2,t*2.):mix(c2,c3,t*2.-1.); }
float band(float x){ return texture(spec, vec2(clamp(x,.005,.995),.5)).r; }
float past(float x, float ago){ return texture(hist, vec2(clamp(x,.005,.995), (head-ago*${HIST - 4}.+.5)/${HIST}.)).r; }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;
// QUAD covers the window with one large triangle. FRAG is the start of a color program. CAM is a simple camera.
const QUAD = HEAD + `out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;
const FRAG = HEAD + `in vec2 uv; out vec4 o;\n`;
const CAM = `vec4 cam(vec3 p, vec3 eye, float tilt, float turn){ p-=eye; float c=cos(turn),s=sin(turn); p.xz=mat2(c,-s,s,c)*p.xz; c=cos(tilt); s=sin(tilt); p.yz=mat2(c,-s,s,c)*p.yz; float f=1.5; return vec4(p.x*f*min(1.,res.y/res.x)*1.25, p.y*f*min(1.,res.x/res.y)*1.25, (-p.z*1.002-.1), -p.z); }\n`;
// The size of the terrain grid.
const COLS = 95, ROWZ = 110;
const SRC = {
  // Terrain: a grid whose height is the sound's recent history, so new sound appears at the front and moves away.
  terrain: [HEAD + CAM + `out vec2 q; out float h; out float far;
    void main(){ int c=gl_VertexID/6, k=gl_VertexID%6; vec2 cell=vec2(c%${COLS}, c/${COLS}); vec2 o=k==0?vec2(0):k==1||k==3?vec2(1,0):k==2||k==5?vec2(0,1):vec2(1);
      q=cell+o; float x=q.x/${COLS}., z=q.y/${ROWZ}.; float b=abs(x*2.-1.); h=past(b*.92,z*.85)*(.35+.65*smoothstep(0.,.25,b)); far=z;
      vec3 p=vec3((x-.5)*24., h*1.7*(1.-z*.3), -z*11.); gl_Position=cam(p, vec3(sin(flow*.3)*.6,1.55,1.3), -.06, sin(flow*.21)*.12); }`,
    FRAG.replace('in vec2 uv;', 'in vec2 q; in float h; in float far;') + `void main(){ vec2 f=abs(fract(q-.5)-.5)/fwidth(q); float line=1.-min(min(f.x,f.y),1.); vec3 c=pal(.12+h*.95); o=vec4((c*line*(.55+h)+c*h*h*.35)*pow(1.-far,1.2)*1.5,1); }`],
  // The sky and sun behind the terrain.
  sky: [QUAD, FRAG + `void main(){ vec2 p=uv; float y=p.y-.56; float sun=length((uv-vec2(.5,.7))*vec2(res.x/res.y,1.)); float r=.13+low*.04; float d=smoothstep(r+.004,r,sun)*step(.0,sin((p.y)*170.)+smoothstep(.58,.82,p.y)*2.4); o=vec4(pal(.4+(p.y-.58)*2.2)*d*.9+pal(.3)*exp(-abs(y)*9.)*(.16+low*.3)+pal(.5)*exp(-sun*5.)*.14,1); }`],
  // Tunnel: every pixel gets an angle and a depth, and the walls show older sound further in.
  tunnel: [QUAD, FRAG + `void main(){ vec2 p=(uv*2.-1.)*vec2(res.x/res.y,1.); p+=vec2(sin(flow*.7),cos(flow*.53))*.22; float r=length(p)+1e-4; float a=atan(p.y,p.x)+.35*sin(flow*.4)+.25/(r+.3); float z=.32/r; float m=abs(fract(a/6.28318*2.)*2.-1.);
    float v=past(m*.92, clamp(z*.16,0.,.95)); float t=z*3.+flow*4.; vec2 q=vec2(a/6.28318*36., t); vec2 f=abs(fract(q)-.5)/fwidth(q); f.x=f.x; float line=1.-min(min(f.x,f.y)*.6,1.); float cell=hash(floor(q)+7.);
    vec3 c=pal(.15+v*.9)*(v*v*1.25*(.45+.55*cell)+line*(.12+v*.8)); c*=smoothstep(.0,.28,r)*(1.+.25*kick); c+=pal(.85)*exp(-r*9.)*(.25+low*.8); o=vec4(c,1); }`],
  // Galaxy: 60,000 stars. One in four forms the core, and the rest lie along three spiral arms.
  galaxy: [HEAD + CAM + `out vec3 c; float h1(uint k){ uint n=uint(gl_VertexID)*7u+k; n=(n^61u)^(n>>16u); n*=9u; n^=n>>4u; n*=0x27d4eb2du; n^=n>>15u; return float(n)/4294967295.; }
    float bell(uint k){ return (h1(k)+h1(k+1u)+h1(k+2u))/1.5-1.; }
    void main(){ float id=float(gl_VertexID); bool core=gl_VertexID%4==0; float r=core?pow(h1(6u),1.6)*.34:.08+.95*pow(h1(6u),.8); float v=band(r*.9);
      float g1=bell(0u), g2=bell(3u); float arm=floor(h1(5u)*3.)*2.0944; float a=core?h1(5u)*6.28318:arm+r*4.6+g1*(.5+.35*(1.-r)); a+=flow*(.5-.34*r);
      float y=g2*(core?.5*(1.-r/.36):.09)*(1.+v*(core?.8:4.)); float R=r*3.3*(1.+.06*kick*(1.-r)); vec3 p=vec3(cos(a)*R,y,sin(a)*R);
      gl_Position=cam(p, vec3(0,2.6,4.6), -.51+.05*sin(flow*.17), 0.); float s=h1(4u); float big=pow(s,24.); gl_PointSize=clamp((1.7+v*2.6*s+big*9.)*res.y/760.*4.6/gl_Position.w,1.5,26.);
      c=pal(.2+(1.-r)*.6+v*.3)*(.2+v*.8+.2*(1.-r)+big*.5)*(.75+.25*sin(time*2.+id)); }`,
    FRAG.replace('in vec2 uv;', 'in vec3 c;') + `void main(){ float d=length(gl_PointCoord-.5)*2.; float f=max(0.,1.-d); o=vec4(c*(f*.6+f*f*f*1.2),1); }`],
  // Melt: each frame is the last one slightly zoomed, twisted and dimmed, with a new line drawn from the waveform.
  melt: [QUAD, FRAG + `void main(){ vec2 asp=vec2(res.x/res.y,1.); vec2 p=(uv*2.-1.)*asp; float r=length(p); float a=atan(p.y,p.x);
      float an=twist*(.018+.03*mid)*(1.-r*.4)+.012*sin(r*7.-flow*2.); float z=1.-zoom*(.012+.026*low+.012*kick); mat2 m=mat2(cos(an),-sin(an),sin(an),cos(an)); vec2 q=m*p*z; q+=.006*vec2(sin(p.y*4.+flow*1.7),cos(p.x*4.-flow*1.3))*(1.+mid*2.);
      vec2 s=q/asp*.5+.5; vec2 px=1./res; vec3 b=texture(prev,s).rgb*.6+.1*(texture(prev,s+px*vec2(1,0)).rgb+texture(prev,s-px*vec2(1,0)).rgb+texture(prev,s+px*vec2(0,1)).rgb+texture(prev,s-px*vec2(0,1)).rgb);
      b=max(b*mix(vec3(1.),c2/max(max(c2.r,c2.g),max(c2.b,.01)),.05)*.972-.0035,0.); float k=fract(a/6.28318*sides+flow*.05); k=abs(k*2.-1.); float w=texture(wave,vec2(k,.5)).r-.5; float R=.42+w*1.1+.1*low; float l=smoothstep(.022+.02*kick,0.,abs(r-R)); float e=band(k*.8); float l2=smoothstep(.012,0.,abs(r-.16-e*.2))*e;
      vec3 c=b+pal(.45+.5*sin(flow*.6+a))*l*(.35+low*.7)+pal(.95)*l2*.7; o=vec4(min(c,vec3(1.)),1); }`],
  // A cloud of points that takes on simple shapes, mirrored left to right and top to bottom.
  dust: [HEAD + CAM + `uniform float sa, sb, ia, ib, morph, imorph, scatter, spin, size, ox, oy, idle, rest; out float glow; out float tone;
    // Number scramblers: each point always gets the same random-looking values.
    float hs(uint n){ n=(n^61u)^(n>>16u); n*=9u; n^=n>>4u; n*=0x27d4eb2du; n^=n>>15u; return float(n)/4294967295.; }
    float h1(uint k){ return hs(uint(gl_VertexID)*11u+k); }
    float bell(uint k){ return (h1(k)+h1(k+1u)+h1(k+2u))/1.5-1.; }
    // At rest the cloud condenses into a few thousand dots. Each swirls around its own spot, out of step with
    // its neighbours, so they bunch into a rippling ring that keeps closing in on the center.
    // pcg is a stronger scrambler. The simpler one made the resting dots line up.
    float pcg(uint n){ n=n*747796405u+2891336453u; n=((n>>((n>>28u)+4u))^n)*277803737u; return float((n>>22u)^n)/4294967295.; }
    float sn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y)-.5; }
    // ph sets how far each dot is along its loop. It depends on the distance from the center, which makes the ring.
    vec3 resting(uint g){ float r=sqrt(pcg(g*3u)), a=6.28318*pcg(g*3u+1u); vec2 q=r*vec2(cos(a),sin(a)); float ph=6.28318*(rest+r*.95);
      vec2 u=vec2(cos(ph),sin(ph)), k=q*2.1+u*.5+vec2(rest*.021,-rest*.017); vec2 d=vec2(sn(k+11.3),sn(k+47.9)); q+=d*.34*smoothstep(0.,.3,r); q+=q/max(r,.05)*u.x*.085*smoothstep(0.,.25,r)+vec2(-q.y,q.x)*u.y*.1;
      float R=length(q); return vec3(q, smoothstep(.05,.5,R)*smoothstep(1.04,.62,R)*(.55+.45*pcg(g*3u+2u))); }
    // A box: most points on its edges, some on its faces.
    vec3 boxy(float e, float a, float b, vec3 s){ vec3 q; float k=floor(e*12.); float g=mod(k,4.); vec2 c=vec2(mod(g,2.),floor(g/2.))*2.-1.; float t=a*2.-1.;
      if(e<.999 && b<.72){ q=k<4.?vec3(t,c):k<8.?vec3(c.x,t,c.y):vec3(c,t); } else { float f=floor(e*6.), sg=mod(f,2.)*2.-1.; vec2 w=vec2(t,fract(b*37.)*2.-1.); q=f<2.?vec3(sg,w):f<4.?vec3(w.x,sg,w.y):vec3(w,sg); } return q*s; }
    // The eight shapes, chosen by id: 0 box, 1 sphere, 2 dome, 3 bowl, 4 slab, 5 columns, 6 tube, 7 ring.
    vec3 form(float id, float e, float a, float b){ float t=a*6.28318;
      if(id<.5) return boxy(e,a,b,vec3(1.,.72,.6));
      if(id<1.5){ if(b<.5){ float k=floor(e*4.); float w=k*.7854; vec3 q=vec3(cos(t),sin(t),0.); return k>2.5?vec3(cos(t),0.,sin(t)):vec3(q.x*cos(w),q.y,q.x*sin(w)); } float z=e*2.-1.; float r=sqrt(1.-z*z); return vec3(r*cos(t),z,r*sin(t)); }
      if(id<2.5){ float z=(e<.5?-1.:1.)*.3; if(b<.62) return vec3(cos(t*.5),sin(t*.5)*1.05-.5,z); if(b<.86) return vec3(a*2.-1.,-.5,z); float x=floor(fract(b*41.)*4.)/3.*1.1-.55; return vec3(x,-.5+a*sqrt(1.-x*x)*1.05,z); }
      if(id<3.5){ float x=a*2.-1.; float z=(e<.5?-1.:1.)*.28; float up=.34*x*x, dn=-.55*(1.-x*x)+.34*x*x; if(b<.8) return vec3(x*1.1,(b<.4?up:dn)-.05,z); float cx=floor(fract(b*43.)*4.)/3.-.5; return vec3(cx,mix(-.55*(1.-cx*cx),0.,a)+.34*cx*cx-.05,z); }
      if(id<4.5) return boxy(e,a,b,vec3(1.15,.12,.45));
      if(id<5.5){ float x=(floor(e*4.)/3.-.5)*1.1; return vec3(x,(a*2.-1.)*1.05,(b<.5?-1.:1.)*.22); }
      if(id<6.5){ if(b<.66) return vec3((e<.5?-1.:1.)*.95,cos(t)*.55,sin(t)*.55); float k=floor(e*8.)*.7854; return vec3((a*2.-1.)*.95,cos(k)*.55,sin(k)*.55); }
      float u=b<.6?floor(e*7.)*.8976:e*6.28318; return vec3(cos(t)*(.75+.28*cos(u)),.28*sin(u),sin(t)*(.75+.28*cos(u))); }
    // About a quarter of the points form the smaller inner shape. sg picks which mirrored corner a point belongs to.
    void main(){ float e=h1(0u), a=h1(1u), b=h1(2u); bool inner=h1(3u)<.24; vec2 sg=vec2(h1(4u)<.5?-1.:1., h1(5u)<.5?-1.:1.);
      // Points set off at slightly different moments, so a change of shape looks loose.
      float m=inner?imorph:morph; float lag=h1(6u)*.35; m=smoothstep(lag,lag+.65,m);
      vec3 p=mix(form(inner?ia:sa,e,a,b), form(inner?ib:sb,e,a,b), m); if(inner) p*=vec3(.42,.95,.5);
      // The sound pushes the shape outward a little.
      float v=band(abs(p.x)*.55+.04); p*=1.+.12*v*(inner?.4:1.); p.y+=(texture(wave,vec2(a,.5)).r-.5)*.07*mid;
      // n: a random direction. w: how far this point flies. Most stay close and a few go a long way.
      float w=pow(h1(7u),2.5); vec3 n=vec3(bell(12u),bell(15u),bell(18u));
      p+=n*(scatter*(.07+.5*w)+high*.05*w+4.*morph*(1.-morph)*.05);
      // Turn, resize, mirror, and widen for wide windows.
      float c=cos(spin), s=sin(spin); p.xz=mat2(c,-s,s,c)*p.xz; p*=size; p.xy=sg*(p.xy+vec2(ox,oy))*vec2(mix(1.1,1.55,smoothstep(.8,1.55,res.x/res.y)),1.24); 
      vec4 P=cam(p, vec3(0,1.15,5.2), -.218, 0.); float px=res.y/760.; gl_Position=P; gl_PointSize=max(1.,1.15*px*5.2/P.w*(1.+.6*w*scatter)); glow=(.21+.12*v)/(1.+.75*scatter); tone=.62+.38*(1.-w)+.2*v;
      // With no music, slide each point from its place in the shape to its resting dot.
      if(idle>0.){ float L=h1(9u)*.45, z=smoothstep(L,L+.55,idle); vec3 q=resting(uint(gl_VertexID)%4600u); vec2 at=q.xy*.93*vec2(min(1.,res.y/res.x),min(1.,res.x/res.y)); vec2 from=P.xy/P.w;
        gl_Position=vec4(mix(from,at,z),0.,1.); float dot2=clamp(min(res.x,res.y)/540.*1.9,1.5,4.); gl_PointSize=mix(gl_PointSize,dot2,z); glow=mix(glow,q.z/36.,z); tone=mix(tone,1.,z); } }`,
    FRAG.replace('in vec2 uv;', 'in float glow; in float tone;') + `void main(){ o=vec4(pal(tone)*glow,1); }`],
  // Copies a finished picture to the screen.
  copy: [QUAD, FRAG + `void main(){ vec3 c=texture(prev,uv).rgb; o=vec4(c,1); }`],
  // Kaleidoscope: slow, cloud-like noise folded into mirrored slices.
  mirror: [QUAD, FRAG + `void main(){ vec2 p=(uv*2.-1.)*vec2(res.x/res.y,1.); float r=length(p); float a=atan(p.y,p.x)+flow*.12; float n=6.28318/sides; a=abs(mod(a,n)-n*.5); p=vec2(cos(a),sin(a))*r*(1.7-.18*low);
      vec2 q=vec2(fbm(p+flow*.25),fbm(p+vec2(5.2,1.3)-flow*.2)); vec2 s=vec2(fbm(p+3.*q+vec2(1.7,9.2)+flow*.15),fbm(p+3.*q+vec2(8.3,2.8)-flow*.12)); float f=fbm(p+(2.6+mid*1.6)*s);
      float v=band(clamp(r*.55,0.,.95)); float ridge=1.-abs(2.*f-1.); vec3 c=pal(f*1.35-.1+v*.25)*(pow(ridge,3.)*.75+.12)+pal(.9)*pow(ridge,22.)*(.25+high*1.6); c*=(.45+v*1.1+.2*kick)*(1.15-.35*r); c+=pal(1.)*pow(length(q),6.)*.5*snare; o=vec4(c,1); }`],
};
// The graphics card objects, and the settings for Melt and Kaleidoscope.
let gl, prog, tex, fbo, histRow = 0, histT = 0, face = 0, kicks = 0, mood = { zoom: 1, twist: 1, sides: 1 }, want = { ...mood };
// Compile the shaders and make the textures. Runs the first time a graphics card scene is opened.
function build() {
  gl = deep.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' }); if (!gl) return false;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  prog = {}; for (const [k, f] of Object.entries(ribbons.programs)) SRC[k] = [QUAD, f];
  for (const [k, [v, f]] of Object.entries(SRC)) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + gl.getProgramInfoLog(p)); prog[k] = { p, u: {} }; }
  // Three small textures carry the sound: the bands now, the waveform now, and the bands over the last few seconds.
  const mk = (w, h, wrapT) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(w * h)); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, wrapT]]) gl.texParameteri(gl.TEXTURE_2D, a, b); return t; };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.bindVertexArray(gl.createVertexArray());
  tex = { spec: mk(BANDS, 1, gl.CLAMP_TO_EDGE), wave: mk(WAVE, 1, gl.CLAMP_TO_EDGE), hist: mk(BANDS, HIST, gl.REPEAT), trail: gl.createTexture() };
  // The sound of the last seconds for Silk and Halo. They blend between moments themselves, so no smoothing here.
  gl.bindTexture(gl.TEXTURE_2D, tex.trail); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
  fbo = null; return true;
}
// Two pictures the size of the window. Melt reads one while drawing the other, then swaps them.
function targets() {
  if (fbo && fbo.w === deep.width && fbo.h === deep.height) return;
  if (fbo) for (const f of fbo.f) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.b); }
  fbo = { w: deep.width, h: deep.height, f: [0, 1].map(() => { const t = gl.createTexture(), b = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, deep.width, deep.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); for (const a of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, a, gl.LINEAR); for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, a, gl.MIRRORED_REPEAT); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return { t, b }; }) };
}
const u8 = new Uint8Array(BANDS), w8 = new Uint8Array(WAVE);
// Send this frame's sound to the graphics card.
function feed() {
  for (let i = 0; i < BANDS; i++) u8[i] = Math.min(255, A.bands[i] * 255);
  gl.bindTexture(gl.TEXTURE_2D, tex.spec); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, 1, gl.RED, gl.UNSIGNED_BYTE, u8);
  // History moves at 60 rows a second, whatever the screen's refresh rate.
  histT += A.dt * 60; const n = Math.min(8, Math.floor(histT)); histT -= Math.floor(histT); gl.bindTexture(gl.TEXTURE_2D, tex.hist);
  for (let i = 0; i < n; i++) { histRow = (histRow + 1) % HIST; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, histRow, BANDS, 1, gl.RED, gl.UNSIGNED_BYTE, u8); }
  const k = .5 / Math.max(.25, ref.peak); for (let i = 0; i < WAVE; i++) w8[i] = Math.max(0, Math.min(255, 128 + (A.L[i] + A.R[i]) * 40 * k)); // Even out loudness between tracks.
  gl.bindTexture(gl.TEXTURE_2D, tex.wave); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WAVE, 1, gl.RED, gl.UNSIGNED_BYTE, w8);
}
// Select a shader and give it all its inputs.
function use(name, prev, extra) {
  const { p, u } = prog[name]; gl.useProgram(p); const U = n => u[n] ??= gl.getUniformLocation(p, n);
  gl.uniform2f(U('res'), deep.width, deep.height);
  for (const [k, v] of Object.entries({ time: A.t % 1000, flow: A.flow, low: A.low, mid: A.mid, high: A.high, kick: A.kick * calm, snare: A.snare * calm, head: histRow, ...mood, ...extra })) gl.uniform1f(U(k), v);
  pal().forEach((c, i) => gl.uniform3f(U('c' + (i + 1)), c[0] / 255, c[1] / 255, c[2] / 255));
  [['spec', tex.spec], ['wave', tex.wave], ['hist', tex.hist], ['prev', prev]].forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t || null); gl.uniform1i(U(n), i); }); gl.activeTexture(gl.TEXTURE0);
}
// Start a frame: new sound in, clean screen.
function begin() { gl.activeTexture(gl.TEXTURE0); feed(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, deep.width, deep.height); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
// quad draws a full-window shader. The next two scenes draw a mesh and points.
const quad = n => { begin(); use(n); gl.drawArrays(gl.TRIANGLES, 0, 3); };
function terrain() { quad('sky'); gl.enable(gl.DEPTH_TEST); use('terrain'); gl.drawArrays(gl.TRIANGLES, 0, COLS * ROWZ * 6); }
// Overlapping stars add up, so crowded areas glow.
function galaxy() { begin(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use('galaxy'); gl.drawArrays(gl.POINTS, 0, 60000); }
// Particles. D: the current shape, its size and spread. goal: what it is easing towards.
// lastForm: when the shape last changed. hush: how long it has been silent.
const D = { sa: 0, sb: 0, ia: 5, ib: 5, morph: 1, imorph: 1, scatter: 0, spin: 0, size: 1, ox: 0, oy: .8, idle: 1, rest: 0 }, goal = { ox: 0, oy: .8, spin: 0, size: 1 }; let lastForm = 0, hush = 9;
// Ways to place the mirrored copies: across, up, size.
const LAYOUTS = [[0, .8, 1.05], [.78, .8, .88], [.62, .62, .95], [0, 0, 1.55], [.85, 0, 1.2], [0, 1, 1.1]];
// A random choice that is never the same twice in a row.
const other = (n, not) => { let k; do k = Math.floor(Math.random() * n); while (k === not); return k; };
function dust() {
  // The gap limits how often the shape can change, so fast breaks do not turn into flicker.
  const quiet = A.t - lastForm, gap = .2 / calm;
  if ((A.hitK && quiet > gap) || (live() && quiet > 2.6)) { // A kick snaps the cloud to its next shape.
    lastForm = A.t; D.sa = D.sb; D.sb = other(8, D.sa); D.morph = 0; D.scatter = Math.max(D.scatter, .55 * calm + A.low * .35 * calm);
    if (Math.random() < .55) [goal.ox, goal.oy, goal.size] = LAYOUTS[other(LAYOUTS.length, -1)];
  }
  if (A.hitS) { // A snare throws dust and swaps the inner shape.
    D.scatter = Math.max(D.scatter, .8 * calm); if (D.imorph >= 1) { D.ia = D.ib; D.ib = other(8, D.ia); D.imorph = 0; } if (Math.random() < .4) goal.spin += (Math.random() < .5 ? -1 : 1) * .7854;
  }
  // Move everything smoothly towards its goal. The dust settles by itself.
  const near = k => 1 - Math.exp(-A.dt * k); D.morph = Math.min(1, D.morph + A.dt * 7); D.imorph = Math.min(1, D.imorph + A.dt * 6); D.scatter *= Math.exp(-A.dt * 5.5);
  goal.spin += A.dt * .1 * calm; D.spin += (goal.spin - D.spin) * near(9); D.ox += (goal.ox - D.ox) * near(13); D.oy += (goal.oy - D.oy) * near(13); D.size += (goal.size * (1 + A.low * .1 + A.kick * .06 * calm) - D.size) * near(16);
  // Silence for half a second lets the cloud settle. The first sound wakes it.
  let loud = 0; for (let i = 0; i < 2048; i += 4) loud = Math.max(loud, Math.abs(A.L[i]), Math.abs(A.R[i])); hush = loud > .0015 ? 0 : hush + A.dt;
  D.idle = Math.max(0, Math.min(1, D.idle + (hush > .5 ? A.dt / 1.6 : -A.dt / .3))); D.rest = (D.rest + A.dt / 1.7 * calm) % 1000;
  begin(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use('dust', null, D); gl.drawArrays(gl.POINTS, 0, 210000);
}
function drift(sideset) { // Every 16 kicks the pattern picks a new shape and eases into it.
  if (A.hitK && ++kicks % 16 === 0) { want = { zoom: Math.random() < .25 ? -.7 : .6 + Math.random() * .9, twist: (Math.random() - .5) * 4, sides: 0 }; mood.sides = sideset[Math.floor(Math.random() * sideset.length)]; }
  if (!sideset.includes(mood.sides)) mood.sides = sideset[0]; const e = 1 - Math.exp(-A.dt * .9); mood.zoom += (want.zoom - mood.zoom) * e; mood.twist += (want.twist - mood.twist) * e;
}
let meltT = 0;
function melt() {
  drift([2, 3, 4, 6]); begin(); targets(); meltT = Math.min(3, meltT + A.dt * 60); // Fixed steps, so it looks the same on a 60 Hz or 240 Hz screen.
  // Draw into one picture while reading the other.
  while (meltT >= 1) { meltT--; const a = fbo.f[face], b = fbo.f[face ^= 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.b); use('melt', a.t); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); use('copy', fbo.f[face].t); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function mirror() { drift([6, 4, 8, 5, 10]); quad('mirror'); }

// Silk and Halo come from ribbons.js. It follows the bass, mids and highs itself, and is given the kick.
function ribbon(name) {
  const r = ribbons.hear(A.bands, A.dt * (calm === 1 ? 1 : .5), A.kick * calm); begin(); gl.bindTexture(gl.TEXTURE_2D, tex.trail);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ribbons.LONG, 1, 0, gl.RGBA, gl.FLOAT, ribbons.trail); use(name, tex.trail, r); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
/* Sail, Burn, Reactor, Plume, Shatter, Orbit, Strand and Magnet come from pulse.js. It follows the pitches and the wave itself, and is given the drums.
   sens holds the sensitivity chosen for each one in the right-click menu. 1 is normal.
   sharp lowers the resolution a step at a time when the graphics card can't keep up, and pace is the recent time per frame. */
const PULSE = { sail: 'Sail', burn: 'Burn', reactor: 'Reactor', plume: 'Plume', shatter: 'Shatter', orbit: 'Orbit', strand: 'Strand', magnet: 'Magnet', wire: 'Wire body' }, sens = { ...store.get('sens', {}) }; let kit = null, sharp = 1, pace = .012;
// One kit for all of these. Wire body has a file of its own (wire.js), so it is built when it is picked and cleared away after.
function kits() {
  const dust = pulse(gl); let body = null; const drop = () => { body?.free(); body = null; };
  return { ready(name) { if (name === 'wire') body ||= wire(gl); else drop(); }, free() { dust.free(); drop(); }, get S() { return body ? body.S : dust.S; },
    draw(name, o) { if (!body) return dust.draw(name, o); body.draw({ ...o, sens: o.sens / calm, calm }); } };
}
const sensOf = k => { const v = +sens[k]; return v >= .25 && v <= 3 ? v : 1; };
function pulseScene(name) {
  // Bluetooth headphones play late. Hold the picture back by the same amount, but only for sound that Offcuts itself plays.
  const wait = source === 'app' ? Math.min(.6, ctx.outputLatency || 0) : 0; if (Math.abs(late.delayTime.value - wait) > .02) late.delayTime.value = wait;
  heard[0].getFloatTimeDomainData(HL); heard[1].getFloatTimeDomainData(HR); sound(HL, 0); sound(HR, 0);
  pace += (gone - pace) * .03; if (pace > .0215 && sharp > .65 && A.t - autoAt > 2) { sharp -= .1; pace = .012; size(); }
  const drums = earLate.hear(HL, HR, ctx.sampleRate, A.dt, sensOf(name) * calm);
  kit.draw(name, { drums, dt: A.dt, L: HL, R: HR, on: live(), rate: ctx.sampleRate, sens: sensOf(name) * calm, colors: pal(), w: deep.width, h: deep.height });
}
// Every scene: its name in the toolbar and its function. A 1 means it needs the graphics card.
const SCENES = { bars: ['Bars', bars], scope: ['Waveform', scope], ring: ['Ring', ring], particles: ['Particles', dust, 1], terrain: ['Terrain', terrain, 1], tunnel: ['Tunnel', () => quad('tunnel'), 1], galaxy: ['Galaxy', galaxy, 1], melt: ['Melt', melt, 1], mirror: ['Kaleidoscope', mirror, 1],
  silk: ['Silk', () => ribbon('silk'), 1], halo: ['Halo', () => ribbon('halo'), 1] };
for (const [k, n] of Object.entries(PULSE)) SCENES[k] = [n, () => pulseScene(k), 1];
// The Analyze views join the list, with their own group in the toolbar.
for (const [k, [n, draw]] of Object.entries(analysis.views)) SCENES[k] = [n, () => { clear(); draw(g, W, H, A, live(), source === 'app'); }, 0, draw];
// Analyze keeps its controls on screen, so draw a full-window view in the space between the toolbar and the player.
// keep leaves the last frame in place, for views that fade it out themselves to leave a trail.
function between(draw, keep) {
  if (!keep) clear(); const all = H, top = $('vizBar').offsetHeight, bottom = $('deck').hidden ? 0 : $('deck').offsetHeight;
  H = Math.max(160, all - top - bottom); g.save(); g.translate(0, top);
  try { draw(); } finally { g.restore(); H = all; }
}
// Stereo, Spectrogram and Meters are drawn in this file, but they are for studying a song, so they sit with the Analyze views.
for (const [k, n, draw] of [['stereo', 'Stereo', stereo], ['waterfall', 'Spectrogram', waterfall], ['meters', 'Meters', meters]]) SCENES[k] = [n, () => between(draw, draw === stereo), 0, draw];
const studying = k => !!SCENES[k]?.[3], lastOf = { study: store.get('study', 'report'), show: store.get('show', 'bars') };
// The last visualizer used may since have moved to Analyze or been taken out.
if (!SCENES[lastOf.show] || studying(lastOf.show)) lastOf.show = 'bars';

/* ---------- Sensitivity ---------- */
// Right-click one of these to set how strongly it reacts. The slider works while the music plays, and each one keeps its own setting.
const tune = $('tune'), dial = $('sens');
function showSens() { const v = sensOf(scene); dial.value = v * 100; $('sensAt').textContent = Math.round(v * 100) + '%'; dial.setAttribute('aria-valuetext', $('sensAt').textContent); $('sensBack').disabled = v === 1; }
function setSens(v) { sens[scene] = v; store.set('sens', sens); showSens(); }
dial.oninput = () => setSens(dial.value / 100); $('sensBack').onclick = () => { setSens(1); dial.focus(); };
document.addEventListener('contextmenu', e => {
  if (!open || !PULSE[scene] || e.target.closest('#vizBar, #deck, [popover]')) return; e.preventDefault();
  $('tuneName').textContent = PULSE[scene]; showSens(); if (!tune.matches(':popover-open')) tune.showPopover();
  // Open at the pointer, or in the middle from the keyboard, and always inside the window.
  const x = e.clientX || W / 2, y = e.clientY || H / 2; tune.style.left = Math.max(8, Math.min(x, W - tune.offsetWidth - 8)) + 'px'; tune.style.top = Math.max(8, Math.min(y, H - tune.offsetHeight - 8)) + 'px'; dial.focus({ focusVisible: false }); stir();
});
// Keys belong to the slider while it is open, so arrows don't skip songs or change the visualizer.
tune.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); tune.hidePopover(); } }; tune.oncontextmenu = e => e.preventDefault();

/* ---------- Stage ---------- */
// Fit both canvases to the window. Very sharp screens are limited to 1.5x to save work.
function size() { const d = under ? 1 : Math.min(devicePixelRatio || 1, 1.5); W = innerWidth; H = innerHeight; flat.width = W * d; flat.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); 
  // The pulse.js ones do more work per dot, so on big screens they are drawn at up to about 1080p and scaled up.
  // Behind the library everything is darkened, so a softer picture looks the same and costs far less.
  const k = under ? Math.min(1, Math.sqrt(.8e6 / (W * H))) * sharp : PULSE[scene] ? d * Math.min(1, Math.sqrt(2.1e6 / (W * d * H * d))) * sharp : d; deep.width = W * k; deep.height = H * k; clear(); }
// Get a scene ready to draw. If the graphics card cannot run it, explain and fall back to Bars.
function mount(name) {
  if (!SCENES[name]) name = 'bars';
  if (SCENES[name][2] && !gl) { let ok = false; try { ok = build(); } catch (e) { console.error(e); gl = null; } if (!ok) { $('vizNote').textContent = "This one needs a graphics card with WebGL 2, and it isn't available."; name = 'bars'; } }
  if (PULSE[name]) try { kit ||= kits(); kit.free(); kit.ready(name); } catch (e) { console.error(e); $('vizNote').textContent = "This one needs a newer graphics card."; name = 'bars'; }
  if (!PULSE[name]) kit?.free();
  scene = name; pace = .012; size(); flat.hidden = !!SCENES[name][2]; deep.hidden = !flat.hidden; clear(); return name;
}
// Switch scene in the full window.
function pick(name, byHand = true) {
  const follow = byHand || onPage(scene); name = mount(name);
  front = name; store.set('scene', name); if (byHand) autoAt = A.t; if (tune.matches(':popover-open')) tune.hidePopover();
  // Only the group in use shows its buttons. The Analyze views keep the controls on screen, because people click in them.
  const s = studying(name); lastOf[s ? 'study' : 'show'] = name; store.set(s ? 'study' : 'show', name); document.body.classList.toggle('study', s); analysis.show(name);
  document.querySelectorAll('#scenes [data-s]').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === name)); paginate(follow ? name : null); $('toStudy').setAttribute('aria-pressed', s); $('toShow').setAttribute('aria-pressed', !s);
  // Auto-change leaves hidden controls hidden. Only the user's own pick brings them up.
  if (byHand || !document.body.classList.contains('still')) stir();
}
/* The list of views is split into pages. A page ends at PER_PAGE buttons, or sooner when the window is too narrow for them.
   New views need no work here: add one to SCENES and a new page, with its arrow, appears when it is needed.
   The arrow after the list loads the next page. On the last page it flips and goes back. */
const PER_PAGE = 10, flip = el('button', { id: 'flip', className: 'icon', onclick: () => turnPage(page === pages.length - 1 ? -1 : 1) }), back = el('button', { id: 'flipBack', className: 'icon', onclick: () => turnPage(-1) }), wide = {};
for (const b of [flip, back]) b.innerHTML = '<svg viewBox="0 0 20 20"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg>';
let pages = [[]], page = 0;
const onPage = name => !!pages[page]?.includes(name);
// Work out the pages, then show the one holding name. Without a name, stay on the page that is open.
function paginate(name) {
  const all = [...document.querySelectorAll('#scenes [data-s]')].filter(b => studying(b.dataset.s) === studying(scene)), css = getComputedStyle($('vizBar')), room = $('vizBar').clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight), arrows = 76, first = pages[page]?.[0];
  for (const b of document.querySelectorAll('#scenes [data-s]')) b.hidden = !all.includes(b); for (const b of all) if (b.offsetWidth) wide[b.dataset.s] = b.offsetWidth + 2;
  const size = b => wide[b.dataset.s] || 90, total = all.reduce((s, b) => s + size(b), 0); pages = [[]]; let used = 0;
  if (all.length <= PER_PAGE && total <= room) pages = [all.map(b => b.dataset.s)];
  else for (const b of all) { let p = pages.at(-1); if (p.length && (p.length === PER_PAGE || used + size(b) > room - arrows)) { pages.push(p = []); used = 0; } p.push(b.dataset.s); used += size(b); }
  page = Math.max(0, pages.findIndex(p => p.includes(name || first))); showPage();
}
function showPage() {
  for (const b of document.querySelectorAll('#scenes [data-s]')) b.hidden = !onPage(b.dataset.s); const last = page === pages.length - 1, what = studying(scene) ? 'views' : 'visualizers';
  flip.hidden = pages.length < 2; back.hidden = page === 0 || last; flip.classList.toggle('back', last); flip.title = last ? `Previous ${what}` : `More ${what}`; back.title = `Previous ${what}`; for (const b of [flip, back]) b.setAttribute('aria-label', b.title);
}
function turnPage(d) { page = Math.max(0, Math.min(pages.length - 1, page + d)); showPage(); if (document.activeElement === document.body) flip.focus({ focusVisible: false }); stir(); }
addEventListener('resize', () => { if (open) paginate(); });
// Go to the next or previous scene.
const cycle = (d, byHand) => { const k = Object.keys(SCENES).filter(x => studying(x) === studying(scene)); pick(k[(k.indexOf(scene) + d + k.length) % k.length], byHand); };
// One frame: measure the sound, change scene if auto-change is due, then draw.
let gone = 0;
function frame(t) {
  if (!open && !under) return; raf = requestAnimationFrame(frame);
  // The first frame after opening can carry a time from just before it. Time must never run backwards here, so use a normal step.
  gone = (t - last) / 1000; if (!(gone > 0)) gone = .016; gone = Math.min(.1, gone); const dt = Math.min(.05, gone); last = t; listen(dt);
  // Wait up to four extra seconds for a kick, so the change lands on the beat.
  if (open && auto && !studying(scene) && A.t - autoAt > 30 && (A.hitK || A.t - autoAt > 34)) { autoAt = A.t; cycle(1, false); }
  if (SCENES[scene][2] && !gl || PULSE[scene] && !kit) return;
  SCENES[scene][1]();
}
// Show the controls and cursor, then hide them after 2.6 seconds without movement.
// While the three-dot menu is open they stay put.
function stir() { document.body.classList.remove('still'); clearTimeout(wake); wake = setTimeout(() => { if (open && ($('menu').matches(':popover-open') || tune.matches(':popover-open') || window.notesView?.writing || window.notesView?.isOpen)) return stir(); if (open && !studying(scene) && !$('vizBar').matches(':focus-within:has(:focus-visible)')) document.body.classList.add('still'); }, 2600); }
/* Behind the library: the same scenes, drawn under the main layout. The stage moves behind the page instead of over it.
   With no music it keeps its idle motion. It only stops when the window is minimized or the visuals are open.
   backOn: the choice on the Customize layout page. under: it is running now. awake: the window is not minimized. */
let under = false, backOn = store.get('vizBehind', false), backName = store.get('vizBack', 'sail'), awake = true;
if (!SCENES[backName] || studying(backName)) backName = 'sail';
function behind() {
  const want = backOn && awake && !open; if (!want) return leave();
  // Here it always follows this player. The sound engine stays asleep until a song plays.
  source = 'app'; if (audio.paused) setup(true); else if (!tap) plug('app', false); else setup();
  if (!under) {
    under = true; sharp = 1; stage.hidden = false; stage.classList.add('behind'); document.body.classList.add('moving'); mount(backName); last = performance.now(); raf = requestAnimationFrame(frame);
    stage.offsetWidth; stage.classList.add('lit'); // Fade in.
  }
}
// Stop drawing behind the library.
function leave() { if (!under) return; under = false; cancelAnimationFrame(raf); kit?.free(); stage.hidden = true; stage.classList.remove('behind', 'lit'); document.body.classList.remove('moving'); }
function setBehind(on, name = backName) { backOn = on; store.set('vizBehind', on); if (name !== backName) { backName = name; store.set('vizBack', name); if (under) mount(name); } behind(); }
audio.addEventListener('play', behind);
// At launch, let the library appear first. Being ready before the first song also means that the song doesn't have to wait.
addEventListener('load', () => setTimeout(behind, 400));
api.onShown(v => { awake = v; behind(); });
// Open the visuals.
function show() {
  if (open) return; leave(); open = true; sharp = 1; plug(chosen); listSources(); stage.hidden = false; document.body.classList.add('viz'); size(); pick(front); autoAt = A.t; last = performance.now(); raf = requestAnimationFrame(frame); stir();
}
// Close them. The microphone or system audio is released as well.
function hide() { if (!open) return; open = false; turn++; if (tune.matches(':popover-open')) tune.hidePopover(); kit?.free(); if (source !== 'app') unplug(); cancelAnimationFrame(raf); clearTimeout(wake); if (document.fullscreenElement) document.exitFullscreen(); stage.hidden = true; document.body.classList.remove('viz', 'still', 'study'); behind(); $('more').focus({ focusVisible: false }); }
const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

// Build the toolbar and connect its buttons.
for (const [k, [n]] of Object.entries(SCENES)) { const b = el('button', { className: 'quiet', textContent: n, onclick: () => pick(k) }); b.dataset.s = k; $('scenes').append(b); }
$('scenes').append(back, flip);
for (const n of Object.keys(PALS)) $('colour').append(el('option', { textContent: n, selected: n === colour }));
$('colour').onchange = e => { colour = e.target.value; store.set('colour', colour); e.target.blur(); };
const showAuto = () => { $('auto').setAttribute('aria-pressed', auto); $('auto').textContent = `Auto-change ${auto ? 'on' : 'off'}`; }; showAuto();
$('auto').onclick = () => { auto = !auto; autoAt = A.t; store.set('auto', auto); showAuto(); };
// Closing the menu leaves the dots focused, which would keep the controls on screen. Moving the mouse lets go of them.
stage.addEventListener('pointermove', () => { if (document.activeElement === $('moreViz') && !$('menu').matches(':popover-open')) $('moreViz').blur(); }, true);
$('full').onclick = full; $('vizClose').onclick = hide; $('visuals').onclick = () => open ? hide() : show();
// The menu can open either group. Asking for an analysis starts it straight away if the song has none yet.
const go = name => { front = name; open ? pick(name) : show(); };
$('visualsTop').onclick = () => go(lastOf.show); $('analyzeTop').onclick = () => { go('report'); if (now && !analysis._debug.resultOf(now)) analysis.measureNow(); };
$('toStudy').onclick = () => pick(lastOf.study); $('toShow').onclick = () => pick(lastOf.show);
$('source').onchange = e => { plug(e.target.value); e.target.blur(); };
navigator.mediaDevices.addEventListener('devicechange', () => open && listSources()); stage.ondblclick = e => { if (!e.target.closest('#vizBar, #study')) full(); };
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });
addEventListener('resize', () => (open || under) && size()); addEventListener('pointermove', () => open && stir()); addEventListener('keydown', () => open && stir());
// The graphics card can reset, for example after sleep. Rebuild when it comes back.
deep.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = kit = null; }); deep.addEventListener('webglcontextrestored', () => { try { build(); if (PULSE[scene]) { kit = kits(); kit.ready(scene); } } catch {} });
// What the rest of the player can use. _debug is only for testing.
window.viz = {
  setVolume, setSink, track, pick, go, close: hide, wake: stir, setBehind, get behind() { return { on: backOn, name: backName, running: under }; },
  get names() { return Object.keys(SCENES).filter(k => !studying(k)).map(k => [k, SCENES[k][0]]); }, get open() { return open; },
  key(e) { // Returns true when the key was used here.
    if (e.ctrlKey || e.altKey || e.metaKey) return false; const k = e.key.toLowerCase();
    if (k === 'v') { open ? hide() : show(); return true; } if (!open) return false;
    if (k === 'f') full(); else if (e.key === 'Escape') hide(); else if (e.target.tagName === 'SELECT' || SCENES[scene][3]?.page) return false; // Arrows scroll the text pages.
    else if (e.key === 'ArrowDown') cycle(1, true); else if (e.key === 'ArrowUp') cycle(-1, true); else return false; return true;
  },
  _debug: { A, D, get kit() { return kit; }, sensOf, get sharp() { return sharp; }, pick, get sink() { return ctx?.sinkId; }, get source() { return [source, !!stream, !!tap]; }, get gl() { return gl; } },
};
// A song may already be playing when this file loads.
if (now) track();
})();
