/* Customize layout: the page where the user chooses how the library looks, plus their own background.
   Three parts: the layout (Default or Covers), the background (an image, a GIF or a short video), and whether a visualizer
   also runs behind the library. app.js draws the layouts, and viz.js runs the visualizer. */
window.layoutView = (() => {
const wall = $('wall'), root = document.documentElement, body = document.body, LOOP = 30; // Videos play their first 30 seconds, over and over.
// file: the background in use, as main.js describes it. dim: how much it is darkened, from 0 to 95. vizDim: the same for the visualizer.
let file = {}, awake = true, dim = store.get('backDim', 55), vizDim = store.get('vizDim', 78), busy = false, page = null;
const urlOf = f => `offcuts://back/${encodeURIComponent(f.name)}`;

/* ---------- Background ---------- */
// Both kinds of background are darkened by a layer in the theme's own background color.
function shade() { root.style.setProperty('--fade', dim / 100); root.style.setProperty('--vizFade', (themeName === 'Paper' ? Math.max(85, vizDim) : vizDim) / 100); document.querySelectorAll('.fade').forEach(i => i.value = dim); document.querySelectorAll('.vizFade').forEach(i => i.value = vizDim); }
// Quiet text and waveforms get brighter over a picture, so they stay readable.
function lift() {
  const css = getComputedStyle(root), v = n => css.getPropertyValue(n).trim(); root.style.setProperty('--dimUp', blend(v('--dim'), v('--ink'), .45)); root.style.setProperty('--waveUp', blend(v('--wave'), v('--ink'), .4));
  document.querySelectorAll('.fadeName').forEach(n => n.textContent = themeName === 'Paper' ? 'Lighten' : 'Darken'); shade();
}
addEventListener('themechange', lift, { capture: true }); // Before app.js redraws the waveforms with these colors.
// Make a picture or a silent video for a background file. The video never touches the song that is playing.
function media(f) {
  if (!f.video) return el('img', { alt: '', crossOrigin: 'anonymous', draggable: false, src: urlOf(f) });
  const v = el('video', { muted: true, loop: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous', disableRemotePlayback: true, src: urlOf(f) });
  v.ontimeupdate = () => { if (v.currentTime >= LOOP) v.currentTime = 0; }; return v;
}
// Let go of a picture or video at once. Otherwise every background ever tried would stay in memory for a long time.
function drop(m) { if (!m) return; m.onerror = m.onload = null; if (m.pause) m.pause(); m.removeAttribute('src'); m.load?.(); }
// Play the video, or show the GIF, only while it can be seen.
function run() {
  const seen = !!file.name && awake && !body.classList.contains('viz'); wall.hidden = !seen;
  const v = wall.querySelector('video'); if (v) seen ? v.play().catch(() => {}) : v.pause();
}
// Put the background up, or take it down.
function hang(f) {
  file = f?.name ? f : {}; drop(wall.firstElementChild);
  wall.replaceChildren(...file.name ? [media(file)] : []); update(); run();
}
// 'walled' clears the way for whatever is behind the page, and 'moving' (set by viz.js) means that a visualizer is.
function update() {
  const on = !!file.name || !!window.viz?.behind.on; if (body.classList.contains('walled') !== on) { body.classList.toggle('walled', on); setTheme(themeName); }
  $('backPick').textContent = file.name ? 'Change' : 'Choose'; $('backOff').hidden = $('backDim').hidden = !file.name; fill();
}
// Open the file, then work out how dark it has to be for the quiet text to stand out from its brightest areas.
async function measure(f) {
  const late = new Promise((_, no) => setTimeout(() => no(new Error('slow')), 15000));
  const light = [], add = d => { for (let i = 0; i < d.length; i += 4) light.push((d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255); };
  if (!f.video) add(await Promise.race([pixels(urlOf(f), 40), late]));
  else {
    const m = media(f); m.loop = false; m.ontimeupdate = null;
    const ready = ok => Promise.race([new Promise((y, n) => { m[ok] = y; m.onerror = () => n(new Error('unreadable')); }), late]), g = new OffscreenCanvas(40, 40).getContext('2d', { willReadFrequently: true });
    const look = () => { g.drawImage(m, 0, 0, 40, 40); add(g.getImageData(0, 0, 40, 40).data); };
    try {
      m.load(); await ready('onloadeddata'); if (!m.videoWidth) throw new Error('no picture'); look();
      // A video can start on black, so look at two later moments too.
      for (const k of [.35, .75]) { const end = Math.min(LOOP, m.duration || 0); if (!isFinite(end) || end < .5) break; m.currentTime = end * k; await ready('onseeked'); look(); }
    } finally { drop(m); }
  }
  // Compare the brightest tenth with the text, and darken a step at a time until the difference is enough.
  light.sort((a, b) => a - b); const paper = themeName === 'Paper', high = light[Math.floor(light.length * (paper ? .1 : .9))], css = getComputedStyle(root), grey = h => { const c = rgbOf(h); return (c[0] * .2126 + c[1] * .7152 + c[2] * .0722) / 255; };
  const lum = v => (v <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) + .05, text = lum(grey(css.getPropertyValue('--dimUp').trim())), bg = grey(css.getPropertyValue('--bg').trim());
  let a = .3; while (a < .92) { const b = lum(high * (1 - a) + bg * a); if (Math.max(text / b, b / text) >= 5) break; a += .02; } return Math.round(a * 100);
}
function tell(t) { document.querySelectorAll('#backNote, .backNote').forEach(n => { n.textContent = t; n.hidden = !t; }); }
async function choose() {
  if (busy) return; busy = true; tell('');
  try {
    const f = await api.background('pick'); if (f.error) return tell(f.error); if (!f.name) return;
    let need; try { need = await measure(f); } catch { await api.background('drop'); return tell(f.video ? "This video won't open here. Try an MP4 made with H.264." : "This picture won't open. Try a JPG, PNG or GIF."); }
    dim = need; store.set('backDim', dim); shade(); hang(await api.background('keep', f.name));
  } catch { tell("That file couldn't be used."); } finally { busy = false; }
}
async function remove() { tell(''); hang({}); await api.background('remove'); }
function setDim(v) { dim = +v; store.set('backDim', dim); shade(); }
function setVizDim(v) { vizDim = +v; store.set('vizDim', vizDim); shade(); }

/* ---------- Layout ---------- */
function setLayout(name) {
  layout = name; store.set('layout', name); body.classList.toggle('covers', name === 'covers');
  // The covers layout opens on its wall of covers. The default one has no such page, so it opens on All tracks.
  if (name === 'covers') store.set('view', 'home'); else if (store.get('view') === 'home') store.set('view', 'all');
  renderShelf(); fill();
}

/* ---------- The page ---------- */
// Small drawings of the two layouts. Covers uses the user's own.
const line = '<svg viewBox="0 0 80 12" preserveAspectRatio="none"><path d="M0 6q3-5 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0h8"/></svg>';
function rowsPic() { const n = el('span', { className: 'pic' }); n.innerHTML = `<span class="pr"><u></u>${line}<s></s><s></s></span>`.repeat(5); return n; }
function coversPic() {
  const ps = [...lib.projects].sort((a, b) => !!b.cover - !!a.cover).slice(0, 8);
  return el('span', { className: 'pic' }, el('span', { className: 'pg' }, ...Array.from({ length: 8 }, (_, i) => { const p = ps[i], c = el('i'); if (p?.color) c.style.background = p.color; if (p?.cover) c.append(el('img', { src: coverUrl(p), alt: '', draggable: false })); return c; })));
}
const slider = (cls, max, value, oninput) => { const i = el('input', { type: 'range', className: cls, oninput: e => oninput(e.target.value) }); i.min = 0; i.max = max; i.value = value; return i; };
function build() {
  const option = (key, name, text, pic) => { const b = el('button', { onclick: () => setLayout(key) }, pic, el('b', { textContent: name }), el('small', { textContent: text })); b.dataset.layout = key; return b; };
  const side = (on, text) => { const b = el('button', { textContent: text, onclick: () => { viz.setBehind(on); update(); } }); b.dataset.behind = on; return b; };
  const which = el('select', { onchange: e => { viz.setBehind(true, e.target.value); update(); } }, ...viz.names.map(([value, textContent]) => el('option', { value, textContent })));
  const group = (label, cls, ...kids) => { const n = el('div', { className: cls }, ...kids); n.setAttribute('role', 'group'); n.setAttribute('aria-label', label); return n; };
  page = el('div', { id: 'custom' }, el('h1', { className: 'top', textContent: 'Customize layout' }),
    el('h2', { textContent: 'Layout' }), group('Layout', 'opts', option('default', 'Default', 'Waveform, BPM and key', rowsPic()), option('covers', 'Covers', 'Album covers and song names', coversPic())),
    el('h2', { textContent: 'Background' }), el('div', { className: 'bg' }, el('span', { className: 'thumb' }), el('div', {}, el('button', { className: 'go pickBack', onclick: choose }), el('button', { className: 'go offBack', textContent: 'Remove', onclick: remove }), el('p', { className: 'backHelp', textContent: 'An image, a GIF or a video. Videos play their first 30 seconds on a loop, with no sound.' }), el('label', { className: 'backLevel' }, el('span', { className: 'fadeName' }), slider('fade', 95, dim, setDim)), el('p', { className: 'backNote', hidden: true }))),
    el('h2', { textContent: 'Visualizers' }), group('Where visualizers show', 'seg', side(false, 'Only in Visuals'), side(true, 'Behind the main layout too')),
    el('div', { className: 'vrow' }, el('label', {}, 'Visualizer', which), el('label', {}, el('span', { className: 'fadeName' }), slider('vizFade', 95, vizDim, setVizDim))), el('p', { className: 'vizHelp', textContent: 'While this is on, the visualizer keeps using memory and your graphics card, even when the music is paused. It stops when you minimize Offcuts. It also takes the place of your background.' }));
  page.querySelector('.backNote').setAttribute('role', 'status');
}
// Bring the page in line with the choices.
function fill() {
  if (!page) return; const b = window.viz?.behind || {};
  page.querySelectorAll('[data-layout]').forEach(n => n.setAttribute('aria-pressed', n.dataset.layout === layout)); page.querySelectorAll('[data-behind]').forEach(n => n.setAttribute('aria-pressed', n.dataset.behind === String(!!b.on)));
  page.querySelector('.vrow').hidden = page.querySelector('.vizHelp').hidden = !b.on; page.querySelector('select').value = b.name;
  const has = !!file.name, thumb = page.querySelector('.thumb'); page.querySelector('.pickBack').textContent = has ? 'Change' : 'Choose a file'; for (const c of ['.offBack', '.backLevel']) page.querySelector(c).hidden = !has; page.querySelector('.backHelp').hidden = has; thumb.hidden = !has;
  if (thumb._name !== file.name) { thumb._name = file.name; const m = has ? media(file) : null; if (m && file.video) { m.preload = 'metadata'; m.ontimeupdate = null; } drop(thumb.firstElementChild); thumb.replaceChildren(...m ? [m] : []); }
}
// Show the page in the main list. app.js calls this on every redraw, so a page that is already up is left alone.
function show(box) { if (page && box.firstChild === page) return; build(); box.replaceChildren(page); fill(); lift(); }

$('backPick').onclick = choose; $('backOff').onclick = remove; $('backDim').querySelector('input').oninput = e => setDim(e.target.value);
api.onShown(v => { awake = v; run(); });
// The background rests while the visuals or an Analyze page cover it.
new MutationObserver(run).observe(body, { attributeFilter: ['class'] });
body.classList.toggle('covers', layout === 'covers'); lift(); update();
api.background().then(hang).catch(() => {});
return { page: show, _debug: { measure, get file() { return file; }, get dim() { return dim; } } };
})();
