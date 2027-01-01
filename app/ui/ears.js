/* One pair of ears for every visualizer. Feed it the newest 2048 samples of sound once a frame and it finds the drums:
   kick, snare and hat (how hard each was hit, rising at once and then falling away), and hitK, hitS and hitH for the exact
   frame a drum lands. A drum is heard by how much louder its own pitches just became, compared with its recent hits, so a
   loud master and a quiet demo work the same, and a long bass note isn't mistaken for a kick. */
window.ears = (() => {
const N = 2048, TAU = Math.PI * 2;
// The window leans towards the newest sound, so a hit shows up sooner than it would in the middle of a normal one.
const LEAN = .72, WIN = Float32Array.from({ length: N }, (_, i) => { const x = i / N; return x < LEAN ? .5 - .5 * Math.cos(Math.PI * x / LEAN) : .5 + .5 * Math.cos(Math.PI * (x - LEAN) / (1 - LEAN)); });
const COS = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(TAU * i / N)), SIN = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin(TAU * i / N));
// Sound below this is never turned up any further, or the hiss in a silent gap would look like drums.
const QUIET = .01;
// Split the sound into frequencies.
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
  for (let L = 2; L <= N; L <<= 1) { const h = L >> 1, st = N / L; for (let i = 0; i < N; i += L) for (let j = 0; j < h; j++) { const c = COS[j * st], s = SIN[j * st], p = i + j, q = p + h, a = re[q] * c - im[q] * s, b = re[q] * s + im[q] * c; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } }
}
/* What to listen for in each drum.
   at     the pitches it lives in, in Hz, and how much each part counts
   soft   how strongly quiet sound is lifted before comparing
   floor  how big a jump has to be, next to this drum's biggest recent jump
   over   and how many times bigger than the last moment's average
   keep   how slowly the biggest jump is forgotten, per 60th of a second
   gap    the shortest time between two hits, in seconds
   fall   how quickly the movement dies away after a hit, in seconds */
const DRUMS = {
  kick: { at: [[100, 300, 1], [35, 90, .25]], soft: 10, floor: .5, over: 2, keep: .997, gap: .07, fall: .15 },
  snare: { at: [[1500, 7000, 1]], soft: 10, floor: .4, over: 1.5, keep: .997, gap: .06, fall: .1 },
  hat: { at: [[8000, 14000, 1]], soft: 300, floor: .3, over: 1.3, keep: .996, gap: .05, fall: .05 },
};
function ears() {
  const re = new Float32Array(N), im = new Float32Array(N), D = Object.entries(DRUMS).map(([name, c]) => ({ name, c, was: [], big: 0, odf: 0, past: [], last: -9, age: 9, env: 0, hard: 0 }));
  const out = { kick: 0, snare: 0, hat: 0, hitK: false, hitS: false, hitH: false }; let t = 0, loud = QUIET;
  // L and R: the newest samples on each side. sens: 1 is normal, higher lets quieter hits through, lower only the biggest.
  function hear(L, R, rate, dt, sens = 1) {
    t += dt; const hz = rate / N, steps = dt * 60; let top = 0; for (let i = 0; i < N; i++) { const v = (L[i] + R[i]) * .5; top = Math.max(top, v, -v); re[i] = v * WIN[i]; im[i] = 0; } fft(re, im);
    // Turn quiet sound up to full, going by the loudest recent moment, so another app playing at low volume moves the visuals just as much.
    loud = Math.max(top, QUIET, loud * Math.exp(-dt / 20)); const up = 1 / Math.min(1, loud);
    const mag = i => Math.hypot(re[i], im[i]) * 4 / N * up;
    for (const d of D) {
      const { c } = d; let jump = 0, k = 0;
      // Compare with the sound 14 to 36 thousandths of a second ago, whatever the screen's refresh rate, so a 165 Hz screen hears the
      // same drums as a 60 Hz one. Older moments are dropped, and their lists are used again.
      let now = null; while (d.was.length > 1 && t - d.was[0].t > .036) now = d.was.shift().v; now ||= []; const then = d.was.filter(w => t - w.t > .0138); if (!then.length && d.was.length) then.push(d.was[0]); const first = !d.was.length;
      // Add up how much louder each pitch is than it was a moment ago. Getting quieter doesn't count.
      for (const [lo, hi, w] of c.at) { let s = 0, n = 0; for (let i = Math.max(1, Math.round(lo / hz)); i <= Math.round(hi / hz); i++, k++, n++) { const v = Math.log1p(c.soft * mag(i)); let low = v; for (const w of then) if (w.v[k] < low) low = w.v[k]; s += v - low; now[k] = v; } jump += w * s / n; }
      d.was.push({ t, v: now }); if (first) jump = 0;
      d.big = Math.max(jump, d.big * c.keep ** steps, .02);
      // The average of the last fifth of a second.
      while (d.past.length && t - d.past[0][0] > .208) d.past.shift(); let mean = 0; for (const p of d.past) mean += p[1] / d.past.length;
      const need = Math.min(Math.max(c.floor * d.big, c.over * mean) / (sens > 1 ? Math.sqrt(sens) : sens), Math.max(.92 * d.big, c.over * mean)), hit = jump >= need && jump > d.odf && t - d.last >= c.gap && d.ready !== false;
      // One hit spreads over a few frames. The next one only counts after this one has dropped back.
      if (hit) { d.last = t; d.age = 0; d.hard = 0; d.ready = false; } else if (jump < need * .8 || jump < d.odf * .7) d.ready = true;
      // Keep measuring for a moment after the hit, so it gets its full strength.
      if (d.age < .04) d.hard = Math.max(d.hard, Math.min(1, jump / d.big)); d.age += dt;
      d.env = Math.max(d.age <= .05 ? d.hard : 0, d.env * Math.exp(-dt / c.fall)); d.odf = jump; d.past.push([t, jump]);
      d.hit = hit;
    }
    const [a, b, h] = D; Object.assign(out, { kick: a.env, snare: b.env, hat: h.env, hitK: a.hit, hitS: b.hit, hitH: h.hit });
    return out;
  }
  return { hear, out };
}
return ears;
})();
