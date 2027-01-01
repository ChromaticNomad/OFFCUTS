/* Analyze: views for checking and comparing songs.
   Report and Compare measure whole songs, and only when asked. Loudness, Spectrum, Width and Pitches follow the sound live.
   viz.js opens and closes them, and lends them its canvas and the sound. */
window.analysis = (() => {
const panel = $('study');
// Results are kept, so a song is measured once per version. Songs that only stream can change unseen, so theirs last until the app closes.
let saved = store.get('songs', {}); const brief = new Map(), KEEP = 400;
const keyOf = x => `${id(x.p, x.t)}@${x.t.rev}`, resultOf = x => (x.t.saved ? saved[keyOf(x)] : brief.get(keyOf(x))) || null;
function keep(x, m) {
  if (!x.t.saved) { brief.set(keyOf(x), m); return; }
  for (const k of Object.keys(saved)) if (k.startsWith(id(x.p, x.t) + '@')) delete saved[k]; // Forget the older version.
  saved[keyOf(x)] = m; const ks = Object.keys(saved); while (ks.length > KEEP) delete saved[ks.shift()]; store.set('songs', saved);
}

/* ---------- Measuring ---------- */
// The file's own sample rate, read from its header. Decoding at another rate would hide clipping.
function rateOf(buf) {
  const d = new DataView(buf), b = new Uint8Array(buf), tag = i => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]); let r = 0;
  if (tag(0) === 'RIFF') { for (let i = 12; i + 16 < b.length; i += 8 + d.getUint32(i + 4, true) + (d.getUint32(i + 4, true) & 1)) if (tag(i) === 'fmt ') { r = d.getUint32(i + 12, true); break; } }
  else if (tag(0) === 'fLaC') r = b[18] << 12 | b[19] << 4 | b[20] >> 4;
  else if (tag(4) === 'ftyp') { for (let i = 8; i + 34 < b.length; i++) if (b[i] === 109 && tag(i) === 'mp4a' && d.getUint16(i + 28)) { r = d.getUint16(i + 28); break; } }
  else { let i = tag(0).startsWith('ID3') ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0; for (const end = Math.min(b.length - 3, i + 65536); i < end; i++) if (b[i] === 255 && b[i + 1] >> 5 === 7 && (b[i + 2] >> 2 & 3) < 3) { r = [44100, 48000, 32000][b[i + 2] >> 2 & 3] / ({ 3: 1, 2: 2, 0: 4 }[b[i + 1] >> 3 & 3] || 1); break; } }
  return r >= 8000 && r <= 192000 ? r : 44100;
}
// Fetch, decode and measure one song. tell gets progress from 0 to 1. The song is only read, never changed.
async function measureSong(x, tell) {
  if (x.t.duration > 1200) throw new Error('Songs over 20 minutes are too long to measure.');
  const url = x.t.saved ? `offcuts://track/${encodeURIComponent(x.p.slug)}/${encodeURIComponent(x.t.id)}?v=${x.t.rev}` : await api.stream(x.p.slug, x.t.id).catch(() => { throw new Error("Couldn't stream it. Check your connection and sign-in."); });
  const r = await fetch(url).catch(() => null); if (!r?.ok) throw new Error("Couldn't open the file.");
  const buf = await r.arrayBuffer(); tell(.1); let a;
  try { a = await new OfflineAudioContext(2, 1, rateOf(buf)).decodeAudioData(buf); } catch { throw new Error("This file type can't be measured."); }
  const chans = Array.from({ length: Math.min(2, a.numberOfChannels) }, (_, i) => a.getChannelData(i).slice()), fs = a.sampleRate; tell(.3);
  const m = await new Promise((ok, no) => {
    const w = new Worker('measure.js'), end = f => v => { w.terminate(); f(v); };
    w.onmessage = e => e.data.done ? end(ok)(e.data.done) : e.data.error ? end(no)(new Error(e.data.error)) : tell(.3 + e.data.p * .7);
    w.onerror = e => { e.preventDefault(); end(no)(new Error("Measuring didn't finish.")); };
    w.postMessage({ chans, fs }, chans.map(c => c.buffer));
  });
  keep(x, m); return m;
}

/* ---------- What the numbers mean ---------- */
const BANDS = ['Sub', 'Bass', 'Low mids', 'Mids', 'Presence', 'Air'], ROLE = ['rumble', 'kick and bass', 'body, or mud', 'voices and snares', 'clarity and bite', 'shine'];
const num = (v, d = 1) => v.toFixed(d).replace('-', '−').replace(/^−(0(\.0+)?)$/, '$1'), more = v => (v > 0 ? '+' : '') + num(v), median = a => { a = [...a].sort((x, y) => x - y); const n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
// Turn a measurement into plain findings. look is true when it is worth a second listen or a question to the artist.
function findings(m) {
  const over = m.loud + 14, cap = m.loud > -14 ? -2 : -1, out = [], add = (name, value, look, text) => out.push({ name, value, look, text });
  add('Loudness', `${num(m.loud)} LUFS`, m.loud > -6 || m.loud < -16, over > .5 ? `Spotify will turn it down about ${num(over, 0)} dB, to its level of −14, and YouTube turns loud songs down too.${m.loud > -6 ? ' This is very loud. Check that it still hits instead of sounding flat.' : ' Making it louder won’t help there.'}` : m.loud < -16 ? 'Quieter than the −14 that Spotify aims for, so it can sound small next to other songs. Ask for a louder export.' : 'Close to the −14 that Spotify aims for.');
  add('Peaks', `${num(m.peak)} dBTP`, m.peak > cap, m.peak > cap ? `Spotify suggests staying under ${num(cap, 0)} for a song this ${cap === -2 ? 'loud' : 'quiet'}, or streaming can add distortion. Ask for an export with lower peaks.` : 'Leaves enough room for streaming.');
  add('Clipping', m.clip.n ? `${m.clip.seconds} s of ${clock(m.dur)}` : 'None', m.clip.n > 0, m.clip.n ? `Some waves are cut flat at the ceiling, first at ${clock(m.clip.first)}. That can be on purpose, so ask the artist.` : 'No waves are cut flat at the ceiling.');
  add('One speaker', m.mono < -20 ? 'Almost silent' : `${num(m.mono)} dB`, m.mono < -3, m.mono1 ? 'The file is mono, so it sounds the same on one speaker.' : m.mono < -3 ? 'Loses a lot when left and right are combined, as on many phones and club systems. Parts may vanish.' : 'Holds up when left and right are combined, as on many phones and club systems.');
  const bassy = Math.max(m.bands[0], m.bands[1]) > -12; add('Low end', bassy ? m.lowSame < 0 ? 'Sides cancel' : `${Math.round(m.lowSame * 100)}% shared` : 'Little bass', bassy && m.lowSame < .5, !bassy ? 'There isn’t much below 150 Hz.' : m.lowSame < .5 ? 'The bass differs between left and right, so it can weaken on big systems. Ask for it to be centered.' : 'The bass is centered, which is what big systems need.');
  add('Phone speaker', `${num(m.phone)} dB`, m.phone < -8, m.phone < -8 ? 'Most of its weight is bass that phones barely play. Before posting it, check that it works on a phone.' : 'Keeps enough above the bass to come through on a phone.');
  add('Movement', `${num(m.range)} LU`, false, m.range < 3 ? 'Stays at nearly one level throughout.' : m.range < 8 ? 'Has some rise and fall between sections.' : 'Moves a lot between quiet and loud sections.');
  add('Silence', `${num(m.lead)} s, ${num(m.tail)} s`, m.lead > 1 || m.tail > 4, m.lead > 1 || m.tail > 4 ? 'There’s a gap at the start or the end. Trim it before posting.' : 'Starts and ends cleanly.');
  return out;
}
// Every other measured song, one entry each, for comparing tone.
const others = x => lib.projects.flatMap(p => p.tracks.map(t => ({ p, t }))).filter(y => id(y.p, y.t) !== id(x.p, x.t)).map(resultOf).filter(Boolean);
function toneWords(x, m) {
  const o = others(x); if (o.length < 3) return 'Measure three more songs to see how this one’s tone compares with them.';
  const gap = m.bands.map((b, i) => b - median(o.map(y => y.bands[i]))), big = gap.map((g, i) => [g, i]).filter(([g]) => Math.abs(g) >= 3).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).slice(0, 2);
  return `Next to your ${o.length} other measured songs, this has ${big.length ? big.map(([g, i]) => `${num(Math.abs(g), 0)} dB ${g > 0 ? 'more' : 'less'} ${BANDS[i].toLowerCase()} (${ROLE[i]})`).join(' and ') : 'a similar balance'}.`;
}
function asText(x, m) {
  return [`${x.t.title}, ${x.t.artist || x.p.artist || x.p.title}`, [x.t.version, clock(m.dur), x.t.bpm && `${x.t.bpm} BPM`, x.t.key].filter(Boolean).join(', '), '', ...findings(m).map(f => `${f.look ? 'Check: ' : ''}${f.name}, ${f.value}. ${f.text}`),
    '', `Tone against its own average, in dB: ${BANDS.map((b, i) => `${b} ${more(m.bands[i])}`).join(', ')}`, toneWords(x, m), m.best != null ? `Strongest 20 seconds: ${clock(m.best)} to ${clock(m.best + 20)}` : ''].join('\n').trim();
}
async function copy(b, text) { const was = b.textContent; try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = "Couldn't copy"; } setTimeout(() => { b.textContent = was; }, 1600); }

/* ---------- Report ---------- */
// job: what is being measured now. Only one song at a time, to keep memory low.
let job = null, view2 = '', fail = '';
const button = (label, fn, main) => el('button', { className: main ? 'go' : 'quiet', textContent: label, onclick: e => fn(e.currentTarget) });
async function analyzeNow() {
  if (!now || job) return; const x = now; fail = ''; job = { x, p: 0, only: true }; render();
  try { await measureSong(x, p => { job.p = p; progress(); }); } catch (e) { fail = e.message; } job = null; render();
}
function progress() { const b = panel.querySelector('progress'); if (b && job) b.value = job.only ? job.p : (job.done + job.p) / job.total; }
function report() {
  if (!now) return [el('h1', { textContent: 'Play a song to check it' }), el('p', { textContent: 'Close this, start a song, then come back here.' })];
  const x = now, m = resultOf(x), head = el('header', {}, el('h1', { textContent: x.t.title }), el('p', { textContent: [x.t.artist || x.p.artist, x.t.version, x.t.bpm && `${x.t.bpm} BPM`, x.t.key].filter(Boolean).join(', ') }));
  if (job) return [head, el('p', { textContent: job.only ? `Measuring ${job.x.t.title}` : 'Compare is still measuring songs. This one can start when it finishes.' }), el('progress', { max: 1, value: 0 })];
  if (!m) return [head, el('p', { textContent: fail || 'Measures loudness, peaks, tone and stereo for the whole song, then says what to check.' }), button(fail ? 'Try again' : 'Analyze this song', analyzeNow, true)];
  const f = findings(m), look = f.filter(a => a.look), cv = el('canvas', { id: 'loudLine', title: 'Click to jump there' });
  cv.onclick = e => { const r = cv.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width * m.dur); };
  const row = a => el('li', { className: a.look ? 'look' : '' }, el('b', { textContent: a.name }), el('span', { textContent: a.value }), el('p', { textContent: a.text }));
  const top = Math.max(...m.bands.map(Math.abs), 12), bars = el('div', { className: 'tone' }, ...BANDS.map((b, i) => { const n = el('div', { title: ROLE[i] }, el('i'), el('b', { textContent: b }), el('span', { textContent: `${more(m.bands[i])} dB` })); n.style.setProperty('--v', m.bands[i] / top); return n; }));
  head.append(el('div', { className: 'acts' }, m.best != null ? button(`Play strongest 20 seconds, ${clock(m.best)}`, () => { seekTo(m.best); if (audio.paused) toggle(); }) : null, button('Copy report', b => copy(b, asText(x, m))), button('Measure again', analyzeNow)));
  return [head, cv, el('h2', { textContent: look.length ? `${look.length} ${look.length === 1 ? 'thing' : 'things'} to check` : 'Nothing stands out' }), el('ul', { className: 'finds' }, ...look.map(row)),
    look.length < f.length ? el('h2', { textContent: 'Looks fine' }) : null, el('ul', { className: 'finds' }, ...f.filter(a => !a.look).map(row)), el('h2', { textContent: 'Tone' }), bars, el('p', { textContent: toneWords(x, m) })].filter(Boolean);
}
// The song's loudness from start to end, with the strongest part marked and a line where it is playing.
function drawLine() {
  const cv = $('loudLine'), m = now && resultOf(now); if (!cv || !m) return; const w = cv.clientWidth, h = cv.clientHeight, d = devicePixelRatio || 1; if (!w) return;
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } const g = cv.getContext('2d'), c = colors(); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  const hi = Math.max(-6, m.top + 1), lo = Math.min(-24, m.loud - 12), y = v => h - 4 - (Math.max(lo, v) - lo) / (hi - lo) * (h - 10), xs = t => t / m.dur * w;
  if (m.best != null) { g.fillStyle = c.soft; g.fillRect(xs(m.best), 0, xs(20), h); }
  g.beginPath(); m.curve.forEach((v, i) => { const x = xs(1.5 + i / Math.max(1, m.curve.length - 1) * Math.max(0, m.dur - 3)); i ? g.lineTo(x, y(v)) : g.moveTo(x, y(v)); }); g.lineWidth = 1.6; g.lineJoin = 'round'; g.strokeStyle = c.tint; g.stroke();
  g.setLineDash([3, 5]); g.strokeStyle = c.line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y(-14)); g.lineTo(w, y(-14)); g.stroke(); g.setLineDash([]); g.fillStyle = c.dim; g.font = '12px Hanken'; g.textAlign = 'right'; g.fillText('−14, Spotify’s level', w - 2, h - 6);
  g.fillStyle = c.ink; g.fillRect(xs(audio.currentTime) - .75, 0, 1.5, h);
}

/* ---------- Compare ---------- */
let scope = store.get('scope', '');
const scopeSongs = () => scope === 'all' ? lib.projects.flatMap(p => p.tracks.map(t => ({ p, t }))).filter(resultOf) : (lib.projects.find(p => p.slug === scope)?.tracks || []).map(t => ({ p: lib.projects.find(p => p.slug === scope), t })).filter(playable);
const thirds = m => [0, 2, 4].map(i => (m.bands[i] + m.bands[i + 1]) / 2);
// Say how a song differs from the middle of the group. A few dB is normal, so only clear gaps are named.
function standsOut(m, mid) {
  const o = [], l = m.loud - mid.loud, t = thirds(m); if (Math.abs(l) >= 2) o.push(`${num(Math.abs(l), 0)} dB ${l > 0 ? 'louder' : 'quieter'}`);
  if (t[0] - mid.t[0] >= 4) o.push('more bass'); if (t[0] - mid.t[0] <= -4) o.push('less bass'); if (t[2] - mid.t[2] >= 4) o.push('brighter'); if (t[2] - mid.t[2] <= -4) o.push('darker'); if (m.mono < -3) o.push('weak on one speaker'); if (m.clip.n) o.push('clips'); return o;
}
async function analyzeAll() {
  if (job) return; const list = scopeSongs().filter(x => !resultOf(x)); fail = ''; job = { total: list.length, done: 0, p: 0 }; let missed = 0; render();
  for (const x of list) { if (job.stop) break; job.x = x; job.p = 0; render(); try { await measureSong(x, p => { job.p = p; progress(); }); } catch (e) { missed++; fail = `${x.t.title}: ${e.message}`; } job.done++; }
  if (missed > 1) fail = `${missed} songs couldn't be measured. The last was ${fail}`; job = null; render();
}
function compare() {
  if (scope !== 'all' && !lib.projects.some(p => p.slug === scope)) scope = now?.p.slug || (lib.projects.some(p => p.slug === view) ? view : lib.projects[0]?.slug) || 'all';
  const list = scopeSongs(), got = list.map(x => ({ x, m: resultOf(x) })).filter(a => a.m), left = list.length - got.length;
  const pick = el('select', { ariaLabel: 'Songs to compare', onchange: e => { scope = e.target.value; store.set('scope', scope); fail = ''; render(); } }, ...lib.projects.map(p => el('option', { value: p.slug, textContent: p.title })), el('option', { value: 'all', textContent: 'Every measured song' })); pick.value = scope;
  const mid = got.length && { loud: median(got.map(a => a.m.loud)), t: [0, 1, 2].map(i => median(got.map(a => thirds(a.m)[i]))) }, cells = ({ x, m }) => { const t = thirds(m); return [x.t.title, num(m.loud), num(m.peak), ...t.map(v => more(v)), num(m.mono), got.length > 2 ? standsOut(m, mid).join(', ') : '']; };
  const names = ['Song', 'Loudness', 'Peak', 'Bass', 'Mids', 'Highs', 'One speaker', 'Stands out'], hints = ['', 'LUFS, whole song. Higher is louder', 'Highest true peak, in dBTP', '20 to 150 Hz, against the song’s own average, in dB', '150 Hz to 2 kHz', '2 to 16 kHz', 'dB lost when left and right are combined', 'Against the middle of this list'];
  const head = el('header', {}, el('h1', { textContent: 'Compare songs' }), pick, el('div', { className: 'acts' }, job ? (job.only ? null : button('Stop', () => { job.stop = true; }, true)) : left ? button(`Analyze ${count(left, 'song')}`, analyzeAll, true) : null, got.length ? button('Copy table', b => copy(b, [names, ...got.map(cells)].map(r => r.join('\t')).join('\n'))) : null));
  const say = job ? (job.only ? `Measuring ${job.x.t.title}` : `Measuring ${Math.min(job.done + 1, job.total)} of ${job.total}${job.x ? `, ${job.x.t.title}` : ''}`) : fail || (!list.length ? (scope === 'all' ? 'No songs have been measured yet. Choose a project.' : 'This project has no songs.') : !got.length ? 'Measures every song in this project, so you can see which ones sit louder, darker or thinner than the rest.' : got.length < 3 ? 'With three or more songs, the last column says which ones stand out.' : `Middle loudness is ${num(mid.loud)} LUFS. Click a song to play it and see its report.`);
  const rows = got.map(a => el('tr', { onclick: () => { playFrom(list, a.x, scope === 'all' ? 'measured songs' : a.x.p.title); viz.pick('report'); } }, ...cells(a).map((v, i) => i ? el('td', { textContent: v }) : el('th', { scope: 'row' }, el('button', { textContent: v })))));
  return [head, el('p', { textContent: say }), job ? el('progress', { max: 1, value: 0 }) : null, got.length ? el('table', {}, el('thead', {}, el('tr', {}, ...names.map((n, i) => el('th', { scope: 'col', textContent: n, title: hints[i] })))), el('tbody', {}, ...rows)) : null].filter(Boolean);
}
function render() { if (view2 !== 'report' && view2 !== 'compare') return; const t = panel.scrollTop; panel.replaceChildren(...(view2 === 'report' ? report() : compare())); panel.scrollTop = t; progress(); drawLine(); }

/* ---------- Live views ---------- */
let S = null, ctx = null, pointer = null; const X0 = 20, X1 = 20000;
// Two extra listeners: what left and right share (mid) and where they differ (side), plus the loudness filters on each side.
function attach(c, pre) {
  ctx = c; const split = c.createChannelSplitter(2), an = (n = 16384) => new AnalyserNode(c, { fftSize: n, smoothingTimeConstant: 0 }), to = (ch, v, dest) => { const n = new GainNode(c, { gain: v }); split.connect(n, ch); n.connect(dest); }; pre.connect(split);
  const mid = an(), side = an(); to(0, .5, mid); to(1, .5, mid); to(0, .5, side); to(1, -.5, side);
  const fs = c.sampleRate, coef = kWeight(fs), old = [], hearing = () => old.splice(0).forEach(f => split.disconnect(f)) || [0, 1].map(ch => { const a = an(32768); let n = split; coef.forEach((k, i) => { const f = c.createIIRFilter(k.slice(0, 3), [1, k[3], k[4]]); i ? n.connect(f) : (n.connect(f, ch), old.push(f)); n = f; }); n.connect(a); return a; }), ear = hearing();
  S = { mid, side, ear, hearing, m: new Float32Array(mid.frequencyBinCount), s: new Float32Array(mid.frequencyBinCount), b: new Float32Array(32768), at: c.currentTime }; reset();
}
// The same loudness filters as measure.js, needed here for the live meter.
function kWeight(fs) {
  let K = Math.tan(Math.PI * 1681.974450955533 / fs), Q = 0.7071752369554196; const h = 10 ** (3.999843853973347 / 20), b = h ** 0.4996667741545416; let a = 1 + K / Q + K * K; const one = [(h + b * K / Q + K * K) / a, 2 * (K * K - h) / a, (h - b * K / Q + K * K) / a, 2 * (K * K - 1) / a, (1 - K / Q + K * K) / a];
  K = Math.tan(Math.PI * 38.13547087602444 / fs); Q = 0.5003270373238773; a = 1 + K / Q + K * K; return [one, [1, -2, 1, 2 * (K * K - 1) / a, (1 - K / Q + K * K) / a]];
}
const lufs = p => p > 0 ? -0.691 + 10 * Math.log10(p) : -99, avg = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
// Start the live averages again, on a new song or source.
const N = 240, L = { steps: [], acc: 0, n: 0, whole: -99, peak: -99 }, F = { now: new Float32Array(N), avg: new Float64Array(N), cnt: 0, hold: new Float32Array(N).fill(-120) }, Wd = Array.from({ length: 36 }, () => ({ m: 0, s: 0 })), K12 = new Float32Array(60);
function reset() { Object.assign(L, { steps: [], acc: 0, n: 0, whole: -99, peak: -99 }); F.avg.fill(0); F.cnt = 0; F.hold.fill(-120); Wd.forEach(w => { w.m = w.s = 0; }); K12.fill(0); if (S) S.at = S.mid.context.currentTime; }
const colors = () => { const c = getComputedStyle(document.body), v = n => c.getPropertyValue(n).trim(); return { ink: v('--ink'), dim: v('--dim'), line: v('--line'), soft: v('--soft'), tint: v('--tint'), well: v('--well') }; };
// The free space between the toolbar and the player bar.
function box(W, H) { const t = $('vizBar').offsetHeight + 26, b = $('deck').hidden ? 0 : $('deck').offsetHeight, x = Math.max(24, W * .05); return { x, y: t, w: W - x * 2, h: Math.max(160, H - t - b - 30) }; }
// Take in the sound that is new since the last frame, in steps of a tenth of a second.
function hear(A) {
  const t = ctx.currentTime, fs = ctx.sampleRate, n = Math.min(32768, Math.round((t - S.at) * fs)), step = Math.round(fs / 10); S.at = t; if (n <= 0) return; const p = new Float32Array(n);
  for (const a of S.ear) { a.getFloatTimeDomainData(S.b); for (let i = 0; i < n; i++) p[i] += S.b[32768 - n + i] ** 2; }
  // One sample that isn't a number leaves the filters stuck for good. Start with new ones, and skip this moment.
  if (!p.every(Number.isFinite)) { S.ear = S.hearing(); return; }
  for (const v of p) { L.acc += v; if (++L.n === step) { L.steps.push(L.acc / step); L.acc = L.n = 0; if (L.steps.length > 36000) L.steps.shift(); if (L.steps.length % 5 === 0) L.whole = wholeNow(); } }
  let k = 0; for (const v of A.L) k = Math.max(k, Math.abs(v)); for (const v of A.R) k = Math.max(k, Math.abs(v)); L.peak = Math.max(L.peak, 20 * Math.log10(k + 1e-9));
}
function wholeNow() { const b = []; for (let i = 3; i < L.steps.length; i++) { const p = (L.steps[i] + L.steps[i - 1] + L.steps[i - 2] + L.steps[i - 3]) / 4; if (lufs(p) > -70) b.push(p); } if (!b.length) return -99; const cut = lufs(avg(b)) - 10; return lufs(avg(b.filter(p => lufs(p) > cut))); }
const last = n => L.steps.length >= n ? lufs(avg(L.steps.slice(-n))) : -99, put = v => v < -70 ? 'Silent' : num(v);
// Loudness: three readings and the last minute as a line.
function loudness(g, W, H, A, on) {
  if (on) hear(A); else S.at = ctx.currentTime; const b = box(W, H), c = colors(), narrow = b.w < 640, big = Math.min(76, b.w / 9, b.h / 5), cells = [['Right now', last(4)], ['Last 3 seconds', last(30)], ['Since it started', L.whole], ['Highest peak, dB', L.peak]]; g.textAlign = 'left';
  cells.forEach(([n, v], i) => { const x = b.x + (narrow ? i % 2 : i) * b.w / (narrow ? 2 : 4), y = b.y + (narrow ? Math.floor(i / 2) * (big + 44) : 0); g.fillStyle = c.dim; g.font = '15px Hanken'; g.fillText(n, x, y + 14); g.fillStyle = i === 2 ? c.tint : c.ink; g.font = `650 ${v < -70 ? big * .6 : big}px Hanken`; g.fillText(put(v), x, y + 24 + big * .8); });
  const y0 = b.y + (narrow ? 2 : 1) * (big + 44) + 26, h = b.y + b.h - y0 - 24, y = v => y0 + h - (Math.max(-36, Math.min(0, v)) + 36) / 36 * h, n = 600; g.font = '13px Hanken'; g.lineWidth = 1;
  for (const v of [0, -6, -14, -24, -36]) { g.strokeStyle = v === -14 ? c.line : c.soft; g.setLineDash(v === -14 ? [4, 6] : []); g.beginPath(); g.moveTo(b.x + 34, y(v)); g.lineTo(b.x + b.w, y(v)); g.stroke(); g.fillStyle = c.dim; g.fillText(num(v, 0), b.x, y(v) + 4); } g.setLineDash([]); g.textAlign = 'right'; g.fillText('Spotify’s level', b.x + b.w, y(-14) - 7); g.fillText('Last minute, LUFS', b.x + b.w, y0 + h + 21);
  const s = L.steps.slice(-n - 30); g.beginPath(); let r = 0, first = true; s.forEach((v, i) => { r += v; if (i >= 30) r -= s[i - 30]; if (i < 29) return; const x = b.x + b.w - (s.length - 1 - i) / n * (b.w - 34); first ? g.moveTo(x, y(lufs(r / 30))) : g.lineTo(x, y(lufs(r / 30))); first = false; }); g.strokeStyle = c.tint; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
}
// Read both listeners. Adding 13.6 makes a full-strength tone read 0 dB.
function read() { S.mid.getFloatFrequencyData(S.m); S.side.getFloatFrequencyData(S.s); }
const pw = v => isFinite(v) ? 10 ** ((v + 13.6) / 10) : 0, hzAt = f => X0 * (X1 / X0) ** f, atHz = h => Math.log(h / X0) / Math.log(X1 / X0);
// Strongest power between two frequencies. Below one step wide, blend the two nearest.
function strongest(arr, a, z) { const hz = ctx.sampleRate / 16384, i = a / hz, j = Math.min(arr.length - 2, z / hz); let m = 0; for (let k = Math.ceil(i); k <= j; k++) m = Math.max(m, pw(arr[k])); if (!m) { const c = Math.min(arr.length - 2, (i + j) / 2), k = Math.floor(c); m = pw(arr[k]) * (1 - c + k) + pw(arr[k + 1]) * (c - k); } return m; }
// Names and dividers for the six parts of the sound.
const EDGE = [20, 60, 150, 500, 2000, 6000, 20000];
function parts(g, b, c, say) { g.textAlign = 'center'; for (let i = 0; i < 6; i++) { const x0 = b.x + atHz(EDGE[i]) * b.w, x1 = b.x + atHz(EDGE[i + 1]) * b.w, x = (x0 + x1) / 2; if (i) { g.strokeStyle = c.soft; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, b.y); g.lineTo(x0, b.y + b.h); g.stroke(); } g.fillStyle = c.ink; g.font = `600 ${b.w < 640 ? 12 : 15}px Hanken`; g.fillText(BANDS[i], x, b.y + 14); if (b.w >= 760) { g.font = '13px Hanken'; g.fillStyle = c.dim; g.fillText(say ? say(i) : ROLE[i], x, b.y + 32); } } }
const NOTE = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
// Spectrum: live level, the song's average so far, and recent peaks. Tilted 4.5 dB per octave, so an even mix looks level.
function spectrum(g, W, H, A, on) {
  const b = box(W, H), c = colors(), top = b.y + 48, h = b.h - 72, dt = A.dt, y = v => top + h - (Math.max(-72, Math.min(0, v)) + 72) / 72 * h; if (on) { read(); F.cnt++; }
  for (let i = 0; i < N; i++) { const f0 = hzAt((i - .5) / N), f1 = hzAt((i + .5) / N), tilt = 4.5 * Math.log2(hzAt(i / N) / 1000); if (on) { const p = strongest(S.m, f0, f1) + strongest(S.s, f0, f1), v = 10 * Math.log10(p + 1e-12) + tilt; F.now[i] += (v - F.now[i]) * (1 - Math.exp(-dt * (v > F.now[i] ? 40 : 10))); F.avg[i] += p; F.hold[i] = Math.max(v, F.hold[i] - 5 * dt); } }
  parts(g, b, c); const xs = i => b.x + i / N * b.w, line = (f, style, w) => { g.beginPath(); for (let i = 0; i < N; i++) { const v = f(i); i ? g.lineTo(xs(i), y(v)) : g.moveTo(xs(i), y(v)); } g.strokeStyle = style; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); };
  g.beginPath(); g.moveTo(b.x, top + h); for (let i = 0; i < N; i++) g.lineTo(xs(i), y(F.now[i])); g.lineTo(xs(N - 1), top + h); g.closePath(); g.globalAlpha = .28; g.fillStyle = c.tint; g.fill(); g.globalAlpha = 1;
  line(i => F.hold[i], c.line, 1); if (F.cnt) line(i => 10 * Math.log10(F.avg[i] / F.cnt + 1e-12) + 4.5 * Math.log2(hzAt(i / N) / 1000), c.ink, 2.2);
  g.font = '13px Hanken'; g.fillStyle = c.dim; g.textAlign = 'center'; for (const [f, n] of [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']]) g.fillText(n, b.x + atHz(f) * b.w, top + h + 20);
  g.textAlign = 'left'; g.fillStyle = c.ink; g.fillText('White: average so far', b.x, b.y + b.h + 16); g.fillStyle = c.tint; g.fillText('Filled: right now', b.x + 150, b.y + b.h + 16); g.fillStyle = c.dim; g.fillText('Thin: recent peaks', b.x + 268, b.y + b.h + 16);
  if (pointer && pointer.x > b.x && pointer.x < b.x + b.w && pointer.y > top && pointer.y < top + h) { // Name the pitch under the pointer.
    const f = (pointer.x - b.x) / b.w, hz = hzAt(f), n = Math.round(69 + 12 * Math.log2(hz / 440)), t = `${hz < 1000 ? Math.round(hz) + ' Hz' : (hz / 1000).toFixed(1) + ' kHz'}, ${NOTE[(n % 12 + 12) % 12]}${Math.floor(n / 12) - 1}`; g.strokeStyle = c.dim; g.lineWidth = 1; g.beginPath(); g.moveTo(pointer.x, top); g.lineTo(pointer.x, top + h); g.stroke(); g.font = '600 15px Hanken'; g.fillStyle = c.ink; g.textAlign = f > .8 ? 'right' : 'left'; g.fillText(t, pointer.x + (f > .8 ? -10 : 10), Math.max(top + 18, pointer.y - 10)); }
}
// Width: upwards is what both sides share, downwards is what differs. One speaker only plays the upper half.
function width(g, W, H, A, on) {
  const b = box(W, H), c = colors(), n = Wd.length, k = 1 - Math.exp(-A.dt * 2.5), top = b.y + 52, h = b.h - 62, cy = top + h * .58; if (on) { read(); const hz = ctx.sampleRate / 16384; Wd.forEach((w, i) => { let m = 0, s = 0; for (let j = Math.max(1, Math.round(hzAt(i / n) / hz)); j <= Math.min(S.m.length - 1, Math.max(Math.round(hzAt(i / n) / hz), Math.round(hzAt((i + 1) / n) / hz) - 1)); j++) { m += pw(S.m[j]); s += pw(S.s[j]); } w.m += (m - w.m) * k; w.s += (s - w.s) * k; }); }
  const share = i => { let m = 1e-12, s = 0; Wd.forEach((w, j) => { const f = hzAt((j + .5) / n); if (f >= EDGE[i] && f < EDGE[i + 1]) { m += w.m; s += w.s; } }); return m + s < 1e-7 ? -1 : s / (m + s); };
  parts(g, b, c, i => { const s = share(i); return s < 0 ? 'silent' : s < .1 ? 'centered' : s < .5 ? 'wide' : 'too wide'; });
  const tall = (p, i, room) => Math.max(0, Math.min(1, (10 * Math.log10(p + 1e-12) + 3 * Math.log2(hzAt((i + .5) / n) / 1000) + 62) / 62)) * room, w = b.w / n;
  Wd.forEach((v, i) => { const x = b.x + i * w + w * .12, lost = v.s > v.m && v.s > 1e-7; g.fillStyle = c.ink; g.globalAlpha = .8; const u = tall(v.m, i, h * .56); g.fillRect(x, cy - 1 - u, w * .76, u); g.globalAlpha = 1; g.fillStyle = lost ? '#ff7a5c' : c.tint; g.fillRect(x, cy + 1, w * .76, tall(v.s, i, h * .4)); });
  g.font = '13px Hanken'; g.textAlign = 'left'; g.fillStyle = c.ink; g.fillText('Up: the same on both sides', b.x, b.y + b.h + 12); g.fillStyle = c.tint; g.fillText('Down: different on each side', b.x + 180, b.y + b.h + 12); g.fillStyle = '#ff7a5c'; g.fillText('Red: mostly lost on one speaker', b.x + 366, b.y + b.h + 12);
}
// The notes of a listed key such as F#m, as numbers from 0 (C) to 11 (B).
function scaleOf(key) { const m = /^([A-G])([#♯b♭]?)(m?)$/.exec(key || ''); if (!m) return null; const root = ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? 11 : 0)) % 12; return (m[3] ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(v => (v + root) % 12); }
// Pitches: which musical notes have been sounding over the last few seconds, against the key listed in [untitled].
function notes(g, W, H, A, on, own) {
  const b = box(W, H), c = colors(), key = own && now ? now.t.key : '', scale = scaleOf(key); if (on) { read(); const k = 1 - Math.exp(-A.dt / 2.5); for (let i = 0; i < 60; i++) { const f = 440 * 2 ** ((i + 36 - 69) / 12), at = Math.sqrt(strongest(S.m, f * .985, f * 1.015)), lowSide = Math.sqrt(strongest(S.m, f * .955, f * .968)), hiSide = Math.sqrt(strongest(S.m, f * 1.033, f * 1.047)); K12[i] += (Math.max(0, at - (lowSide + hiSide) / 2) - K12[i]) * k; } }
  const sum = Array(12).fill(0); K12.forEach((v, i) => { sum[i % 12] += v; }); const top = Math.max(1e-4, ...sum), all = sum.reduce((x, y) => x + y, 0), w = b.w / 12, keysH = Math.min(90, b.h * .2), h = b.h - keysH - 122, y0 = b.y + 66;
  g.textAlign = 'left'; g.font = '600 18px Hanken'; g.fillStyle = c.ink; g.fillText(scale ? `Listed as ${key}` : 'No key is listed for this sound', b.x, b.y + 14); if (scale && all > 2e-3) { const p = Math.round(scale.reduce((s, n) => s + sum[n], 0) / all * 100); g.font = '15px Hanken'; g.fillStyle = c.dim; g.fillText(`${p}% of the notes from the last few seconds fit that key.${p < 65 ? ' The label may be wrong, or this part is mostly noise and drums.' : ''}`, b.x, b.y + 36); }
  sum.forEach((v, i) => { const fits = !scale || scale.includes(i), x = b.x + i * w, u = v / top * h * (all > 2e-3 ? 1 : 0); g.fillStyle = fits ? c.tint : c.line; g.fillRect(x + w * .14, y0 + h - u, w * .72, u); g.fillStyle = fits ? c.ink : c.dim; g.textAlign = 'center'; g.font = `${fits ? 650 : 400} ${Math.min(24, w * .34)}px Hanken`; g.fillText(NOTE[i], x + w / 2, y0 + h + 30); });
  const kw = b.w / 60, ky = b.y + b.h - keysH, m2 = Math.max(1e-4, ...K12); for (let i = 0; i < 60; i++) { const black = [1, 3, 6, 8, 10].includes(i % 12); g.fillStyle = c.well; g.fillRect(b.x + i * kw + .5, ky, kw - 1, black ? keysH * .62 : keysH); g.globalAlpha = Math.min(1, K12[i] / m2) * (all > 2e-3 ? 1 : 0); g.fillStyle = c.tint; g.fillRect(b.x + i * kw + .5, ky, kw - 1, black ? keysH * .62 : keysH); g.globalAlpha = 1; } g.font = '13px Hanken'; g.fillStyle = c.dim; g.textAlign = 'left'; for (let o = 0; o < 5; o++) g.fillText(`C${o + 2}`, b.x + o * 12 * kw + 2, b.y + b.h + 16);
}
addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; });
const page = f => { f.page = true; return f; };
return {
  attach, reset, measureNow: analyzeNow, setScope(s) { scope = s; store.set('scope', s); fail = ''; },
  // Which views there are. page marks the ones made of text instead of drawing.
  views: { report: ['Report', page(() => drawLine())], compare: ['Compare', page(() => {})], loudness: ['Loudness', loudness], spectrum: ['Spectrum', spectrum], width: ['Width', width], notes: ['Pitches', notes] },
  show(name) { view2 = name; const text = name === 'report' || name === 'compare'; panel.hidden = !text; if (text) { panel.scrollTop = 0; render(); } }, changed() { fail = ''; render(); }, _debug: { L, Wd, sum: () => K12, findings, resultOf, F },
};
})();
