// Offcuts, song measuring.
// Pure math on decoded audio: loudness, peaks, tone, stereo and structure. It runs in the background as a worker, so the
// player never freezes. Loudness follows ITU-R BS.1770, the standard streaming services use, and range follows EBU 3342.
const LUFS = p => p > 0 ? -0.691 + 10 * Math.log10(p) : -99;
const dBp = p => p > 0 ? 10 * Math.log10(p) : -99;

// The two standard filters that make a meter hear like a person: a lift for highs, then a cut for deep lows.
function kFilters(fs) {
  let K = Math.tan(Math.PI * 1681.974450955533 / fs), Q = 0.7071752369554196; const Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416; let a0 = 1 + K / Q + K * K;
  const shelf = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan(Math.PI * 38.13547087602444 / fs); Q = 0.5003270373238773; a0 = 1 + K / Q + K * K;
  return [shelf, [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]];
}
// Plain low-pass and high-pass filters, for looking at one part of the sound.
function pass(fs, hz, high) {
  const K = Math.tan(Math.PI * hz / fs), Q = Math.SQRT1_2, a0 = 1 + K / Q + K * K, b = high ? 1 / a0 : K * K / a0;
  return [b, high ? -2 * b : 2 * b, b, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
}
// Run one filter over a whole signal.
function run(x, [b0, b1, b2, a1, a2], out = new Float32Array(x.length)) {
  let z1 = 0, z2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; out[i] = y; } return out;
}
// Power in steps of a tenth of a second.
function steps(x, n) { const o = new Float64Array(Math.floor(x.length / n)); for (let k = 0; k < o.length; k++) { let s = 0; for (let i = k * n; i < (k + 1) * n; i++) s += x[i] * x[i]; o[k] = s / n; } return o; }
// Average over the last w steps, at every step.
function slide(p, w) { const o = []; let s = 0; for (let i = 0; i < p.length; i++) { s += p[i]; if (i >= w) s -= p[i - w]; if (i >= w - 1) o.push(Math.max(0, s / w)); } return o; }
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
// Whole-song loudness. Silence and very quiet passages are left out, as the standard asks.
function gated(blocks) { let b = blocks.filter(p => LUFS(p) > -70); if (!b.length) return -99; const cut = LUFS(mean(b)) - 10; b = b.filter(p => LUFS(p) > cut); return LUFS(mean(b)); }
// Loudness range: the gap between the quiet parts and the loud parts, ignoring extremes.
function range(short) { let b = short.filter(p => LUFS(p) > -70); if (b.length < 2) return 0; const cut = LUFS(mean(b)) - 20; b = b.map(LUFS).filter(v => v > cut).sort((x, y) => x - y); return b[Math.round((b.length - 1) * .95)] - b[Math.round((b.length - 1) * .1)]; }

// The real peak can fall between two samples, so check three extra points in each gap. Only loud spots need it.
const TAPS = 24, PHASES = [1, 2, 3].map(p => { const h = Array.from({ length: TAPS }, (_, i) => { const t = i - TAPS / 2 + 1 - p / 4, w = .5 + .5 * Math.cos(Math.PI * t / (TAPS / 2)); return Math.sin(Math.PI * t) / (Math.PI * t) * w; }), s = h.reduce((a, b) => a + b); return h.map(v => v / s); });
function truePeak(x) {
  let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i])); let top = m; const near = m * .6;
  for (let i = TAPS; i < x.length - TAPS; i++) if (Math.abs(x[i]) > near) for (const h of PHASES) { let s = 0; for (let j = 0; j < TAPS; j++) s += x[i + j - TAPS / 2 + 1] * h[j]; s = Math.abs(s); if (s > top) top = s; }
  return top;
}
// Clipping: three or more samples in a row stuck at full scale, which is a flattened wave.
function clips(chans, fs) {
  const at = []; let n = 0; for (const x of chans) { let run = 0; for (let i = 0; i <= x.length; i++) { if (i < x.length && Math.abs(x[i]) >= .9995) run++; else { if (run >= 3) { n++; if (at.length < 4000) at.push(i / fs); } run = 0; } } }
  return { n, seconds: [...new Set(at.map(Math.floor))].length, first: at.length ? Math.min(...at) : null };
}
// A standard fast Fourier transform, which splits sound into frequencies.
function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]];[im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const p = i + j, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
// Average tone of the song: 60 points from 20 Hz to 20 kHz. Left and right share one transform to halve the work.
const EDGES = [20, 60, 150, 500, 2000, 6000, 16000], POINTS = 60;
function tone(l, r, fs) {
  const N = 4096, win = Float64Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)), pw = new Float64Array(N / 2), hop = Math.max(N, Math.floor(l.length / 3000)), re = new Float64Array(N), im = new Float64Array(N); let count = 0;
  for (let s = 0; s + N <= l.length; s += hop) { for (let i = 0; i < N; i++) { re[i] = l[s + i] * win[i]; im[i] = r[s + i] * win[i]; } fft(re, im); for (let k = 1; k < N / 2; k++) pw[k] += re[k] ** 2 + im[k] ** 2 + re[N - k] ** 2 + im[N - k] ** 2; count++; }
  const hz = fs / N, sum = (a, b) => { let s = 0; const x = a / hz, y = Math.min(N / 2 - 1, b / hz); for (let k = Math.max(1, Math.floor(x)); k <= y; k++) s += pw[k] * Math.max(0, Math.min(k + 1, y) - Math.max(k, x)); return s / (count || 1); };
  // Level per octave, so wide and narrow bands compare fairly. Each band is shown against the song's own average.
  const bands = EDGES.slice(1).map((b, i) => dBp(sum(EDGES[i], b) / Math.log2(b / EDGES[i]))), all = mean(bands), step = 1000 ** (1 / POINTS);
  const curve = Array.from({ length: POINTS }, (_, i) => dBp(sum(20 * step ** i, 20 * step ** (i + 1)) / Math.log2(step)) - all);
  return { bands: bands.map(b => b - all), curve };
}
// Measure a whole song. chans is one or two channels of samples.
function measure(chans, fs, tell = () => {}) {
  // A faulty export can hold samples that aren't numbers. One of them would spoil every result, so count them as silence.
  for (const c of chans) for (let i = 0; i < c.length; i++) if (!Number.isFinite(c[i])) c[i] = 0;
  const l = chans[0], r = chans[1] || chans[0], one = chans.length === 1, n = Math.round(fs / 10), dur = l.length / fs, [k1, k2] = kFilters(fs);
  tell(.05); const kl = run(l, k1); run(kl, k2, kl); const kr = one ? kl : run(r, k1); if (!one) run(kr, k2, kr); tell(.25);
  const pl = steps(kl, n), pr = one ? pl : steps(kr, n), power = pl.map((v, i) => one ? v : v + pr[i]), moment = slide(power, 4), short = slide(power, 30), loud = gated(moment);
  // Fold to mono the way one speaker does, then compare. A big drop means the two sides cancel.
  const km = new Float32Array(l.length); for (let i = 0; i < km.length; i++) km[i] = (kl[i] + kr[i]) / 2; const pm = steps(km, n), stereo = mean(pl.map((v, i) => v + pr[i])), mono = one ? 0 : dBp(2 * mean(pm)) - dBp(stereo); tell(.4);
  // A phone speaker plays little below 250 Hz. How much quieter is the song without it?
  const hp = pass(fs, 250, true), ph = run(km, hp); run(ph, hp, ph); const phone = dBp(mean(steps(ph, n))) - dBp(mean(pm)); tell(.5);
  // Are the lows the same on both sides? 1 is identical, 0 unrelated, below 0 they cancel.
  const lp = pass(fs, 120), ll = run(l, lp), lr = run(r, lp); let ab = 0, aa = 1e-12, bb = 1e-12; for (let i = 0; i < ll.length; i++) { ab += ll[i] * lr[i]; aa += ll[i] ** 2; bb += lr[i] ** 2; } const lowSame = one ? 1 : ab / Math.sqrt(aa * bb); tell(.6);
  const peak = Math.max(truePeak(l), one ? 0 : truePeak(r)); tell(.75); const clip = clips(chans, fs), t = tone(l, r, fs); tell(.95);
  // Silence before the first sound and after the last one, below -60 dB.
  let a = 0, z = l.length - 1; while (a < z && Math.abs(l[a]) < .001 && Math.abs(r[a]) < .001) a++; while (z > a && Math.abs(l[z]) < .001 && Math.abs(r[z]) < .001) z--;
  // The loudest 20 seconds in a row, a good starting point for a short clip.
  let best = null; if (dur > 30) { const w = slide(power, 200); let m = 0; w.forEach((v, i) => { if (v > w[m]) m = i; }); best = m / 10; }
  const C = Math.min(300, short.length), curve = Array.from({ length: C }, (_, i) => +LUFS(short[Math.floor(i / C * short.length)]).toFixed(1));
  const top = short.length ? Math.max(...short) : 0, f1 = v => +v.toFixed(1);
  return { v: 1, dur: f1(dur), fs, mono1: one, loud: f1(loud), top: f1(LUFS(top)), range: f1(range(short)), peak: f1(20 * Math.log10(peak + 1e-9)), clip, mono: f1(mono), phone: f1(phone), lowSame: +lowSame.toFixed(2), bands: t.bands.map(f1), tone: t.curve.map(f1), lead: f1(a / fs), tail: f1((l.length - 1 - z) / fs), best, curve };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) onmessage = e => { try { postMessage({ done: measure(e.data.chans, e.data.fs, p => postMessage({ p })) }); } catch (x) { postMessage({ error: x.message }); } };
if (typeof module !== 'undefined') module.exports = { measure, kFilters, LUFS, gated, range, slide };
