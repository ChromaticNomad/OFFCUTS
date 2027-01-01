// Offcuts, player window.
// Draws the library, plays music, and handles search, shuffle, repeat and the keyboard.
// $ finds an element by its id. api is the bridge to main.js.
const $ = id => document.getElementById(id);
const audio = $('audio'), api = window.offcuts;
// lib: the library to draw. state: sync progress. view: the open project's id, or 'all'. query: the search text.
let lib = { projects: [], state: {} }, state = {}, view = null, query = '';
// queue: what plays, in order. pos: the place in it. now: the current track. triedStream: a fallback was already used.
// playToken: goes up with every track change, so slow answers for an earlier track are ignored.
let queue = [], pos = -1, now = null, triedStream = false, playToken = 0;
// base: the list playback came from, in its own order. baseName: what to call it. anchor: the last song played from it, so
// playback returns to the right place after songs that were added to the queue by hand.
let base = [], baseName = '', anchor = '';
// Remembered choices. If storage is unavailable, defaults are used.
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
// full: the whole library. lib, above, leaves out deleted songs and projects while hideGone is on, so everything that lists songs follows it.
let full = lib, hideGone = store.get('hideGone', false);
let shuffle = store.get('shuffle', false), repeat = store.get('repeat', 'off');
// layout: 'default' lists songs with their waveform, BPM and key. 'covers' shows album covers and song names. ui/layout.js changes it.
// Besides projects, view can be one of these pages. 'home', the wall of covers, only exists in the covers layout.
let layout = store.get('layout', 'default');
const isPage = v => v === 'all' || v === 'new' || v === 'layout' || (v === 'home' && layout === 'covers'), homeOf = () => layout === 'covers' ? 'home' : 'all';

// Build an element with its properties and children. Text is always set as text, never as HTML, so a title cannot run code.
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
// Seconds to 3:07 or 1:02:03.
const clock = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(s % 60).padStart(2, '0'); };
// '1 track', '2 tracks'.
const count = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
// One id for a track within its project, since a track can be in several.
const id = (p, t) => `${p.slug}/${t.id}`;
// The cover's version is in the address, so a new cover is not hidden by the old one.
const coverUrl = p => `offcuts://cover/${encodeURIComponent(p.slug)}?v=${encodeURIComponent(p.cover)}`;
// The framed cover. With no picture, the project's color fills the frame.
function art(p) {
  const n = el('div', { className: 'art' }, p.cover ? el('img', { src: coverUrl(p), alt: '', draggable: false }) : el('div'));
  if (p.color) n.style.setProperty('--c', p.color);
  return n;
}
// frac: how much has played, from 0 to 1. on: draw in the accent color. fill: color in the played part.
// The waveform is one drawn line around the sound. Neighbouring points are averaged so it reads calmly.
function drawWave(cv, wave, frac = 0, on = false, fill = false) {
  const w = cv.clientWidth, h = cv.clientHeight, d = devicePixelRatio || 1;
  if (!w) return;
  // Match the canvas to the screen's real pixels so lines stay sharp.
  if (cv.width !== Math.round(w * d)) cv.width = Math.round(w * d);
  if (cv.height !== Math.round(h * d)) cv.height = Math.round(h * d);
  const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  // n: how many points fit at this width.
  const src = wave && wave.length ? wave : [10, 10], n = Math.max(12, Math.min(src.length, Math.round(w / (fill ? 4.5 : 3.6)))), raw = [];
  for (let i = 0; i <= n; i++) {
    // Combine all the samples behind each point, halfway between their peak and their average.
    const a = Math.min(src.length - 1, Math.floor(i / (n + 1) * src.length)), b = Math.max(a + 1, Math.floor((i + 1) / (n + 1) * src.length));
    let m = 0, sum = 0; for (let j = a; j < b; j++) { m = Math.max(m, src[j]); sum += src[j]; }
    raw.push((m + sum / (b - a)) / 2);
  }
  const top = Math.max(20, ...raw), mid = h / 2;
  // Smooth each point with its neighbours, make the loud parts stand out, and taper both ends.
  const pts = raw.map((v, i) => [1 + i / n * (w - 2), (((raw[i - 1] ?? v) + v * 2 + (raw[i + 1] ?? v)) / 4 / top) ** 1.25 * (mid - 1.5) * Math.min(1, (i + .3) / 3, (n - i + .3) / 3) + .6]);
  // Draw curves through the points. s is -1 for the upper edge and 1 for the lower one.
  const run = (p, s) => { for (let i = 0; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], mid + s * p[i][1], (p[i][0] + p[i + 1][0]) / 2, mid + s * (p[i][1] + p[i + 1][1]) / 2); };
  g.beginPath(); g.moveTo(1, mid); run(pts, -1); g.lineTo(w - 1, mid); run([...pts].reverse(), 1); g.closePath();
  const css = getComputedStyle(document.body), hot = css.getPropertyValue('--tint');
  if (fill && frac > 0) { g.save(); g.clip(); g.fillStyle = hot; g.fillRect(0, 0, w * frac, h); g.restore(); }
  g.lineWidth = 1.2; g.lineJoin = 'round'; g.strokeStyle = on ? hot : css.getPropertyValue('--wave'); g.stroke();
}
// Draw a row's waveform only when it is about to scroll into view, so long lists open quickly.
const seen = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { drawRow(e.target); } }, { rootMargin: '200px' });
function drawRow(cv) { const on = now && cv.dataset.id === now.id; drawWave(cv, cv._wave, 0, on); }
// How far through the current track we are.
const frac = () => { const d = audio.duration || now?.t.duration; return d ? audio.currentTime / d : 0; };

// The tracks to list: search results, everything newest first, or one project.
function shown() {
  if (view === 'new' && !query.trim()) return freshRows().filter(x => x.t);
  const q = query.trim().toLowerCase();
  if (q) return lib.projects.flatMap(p => p.tracks.filter(t => `${t.title} ${t.artist} ${t.version} ${p.title} ${p.artist}`.toLowerCase().includes(q)).map(t => ({ p, t })));
  if (view === 'all') return lib.projects.flatMap(p => p.tracks.map(t => ({ p, t }))).sort((a, b) => b.t.added - a.t.added);
  const p = lib.projects.find(x => x.slug === view);
  return p ? p.tracks.map(t => ({ p, t })) : [];
}
// A track can play if it is saved here or still online.
const playable = x => x.t.saved || !x.t.gone;

/* New music: songs and versions that arrived since the library was first brought over, until they are played.
   sync.js decides what is new. 'song' is a song that was not there before, and 'version' is a replacement for one that was. */
const isFresh = t => !!t.fresh && !t.gone;
const dot = () => { const d = el('i', { className: 'dot', title: 'New' }); d.setAttribute('role', 'img'); d.setAttribute('aria-label', 'New'); return d; };
// kept: songs played while the New music page is open. They stay listed until it closes, so rows don't jump away under the pointer.
const kept = new Map();
// The lines of the page, newest first. A project that arrived whole is one line, so a big one doesn't bury everything else.
function freshRows(stay = view === 'new') {
  const out = [];
  for (const p of lib.projects) {
    const ts = p.tracks.filter(t => isFresh(t) || (stay && kept.has(id(p, t))));
    if (p.arrived && ts.length > 1) out.push({ p, n: p.tracks.filter(isFresh).length, at: Math.max(...ts.map(t => t.freshAt || kept.get(id(p, t)).at)) });
    else for (const t of ts) out.push({ p, t, kind: t.fresh || kept.get(id(p, t)).kind, at: t.freshAt || kept.get(id(p, t)).at });
  }
  return out.sort((a, b) => b.at - a.at);
}
// 'today', 'yesterday', 'Tuesday' or '3 December'.
function dayOf(ms) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return days < 1 ? 'today' : days < 2 ? 'yesterday' : new Date(ms).toLocaleDateString([], days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' });
}
// The line under the heading.
function newLine() { const left = freshRows(false), day = left.length && dayOf(Math.min(...left.map(x => x.at))); return left.length ? `${count(left.length, 'change')} ${day === 'today' ? 'today' : `since ${day}`}` : "You've heard everything new"; }
// A small cover, for lists that mix projects.
function mini(p) { const n = el('span', { className: 'mini' }, p.cover ? el('img', { src: coverUrl(p), alt: '', draggable: false }) : null); if (p.color) n.style.background = p.color; return n; }
function newPage() {
  const items = freshRows(), songs = items.filter(x => x.t), n = freshRows(false).length;
  const kids = [el('div', { className: 'head' }, el('div', {}, el('h1', { textContent: 'New music' }), el('p', { textContent: newLine() })))];
  for (const x of items) {
    const { p, t } = x, pic = mini(p);
    // A whole project opens. A song plays, and the rest of the new songs follow it.
    if (!t) { kids.push(el('button', { className: 'row fresh', onclick: () => openView(p.slug), oncontextmenu: e => queueView.open(e, queueView.project(p)) }, pic, el('span', { className: 'name' }, el('b', {}, p.title, x.n ? dot() : null), el('small', { textContent: `${p.artist ? p.artist + ', ' : ''}${count(p.tracks.length, 'song')}` })), el('span', { className: 'kind', textContent: 'New project' }))); continue; }
    const cv = el('canvas'), i = songs.indexOf(x); cv._wave = t.wave; cv.dataset.id = id(p, t);
    const r = el('button', { className: 'row fresh' + (now?.id === cv.dataset.id ? ' on' : ''), draggable: t.saved, title: clock(t.duration) + (t.saved ? '. Drag into your DAW.' : ''), onclick: () => start(songs, i), oncontextmenu: e => queueView.open(e, queueView.song(x, { rows: songs, i })), ondragstart: e => { e.preventDefault(); api.drag(p.slug, t.id); } },
      pic, el('span', { className: 'name' }, el('b', {}, t.title, isFresh(t) ? dot() : null), el('small', { textContent: [p.title, t.version].filter(Boolean).join(', ') })), layout === 'covers' ? null : cv, el('span', { className: 'kind', textContent: x.kind === 'version' ? 'New version' : 'New song' }));
    r.dataset.id = cv.dataset.id; kids.push(r); seen.observe(cv);
  }
  if (n) kids.push(el('button', { className: 'quiet heard', textContent: 'Mark all as heard', onclick: allHeard }));
  return kids;
}
// A new song started playing. Take its dots away without redrawing the list the user is in.
function heard(p, t) {
  const real = full.projects.find(x => x.slug === p.slug)?.tracks.find(x => x.id === t.id) || t; if (!real.fresh) return;
  if (view === 'new') kept.set(id(p, t), { kind: real.fresh, at: real.freshAt });
  real.fresh = t.fresh = ''; api.heard(p.slug, t.id); document.querySelectorAll('.row').forEach(r => { if (r.dataset.id === id(p, t)) r.querySelector('.dot')?.remove(); });
  renderShelf(); const line = view === 'new' && !query && document.querySelector('.head p'); if (line) { line.textContent = newLine(); if (!freshRows(false).length) document.querySelector('.heard')?.remove(); }
}
function allHeard() { for (const p of full.projects) for (const t of p.tracks) t.fresh = ''; kept.clear(); api.heard(); render(); }
// Say when something new arrives while the app is open. told holds what is known already. The message waits for the sync to
// finish, so ten new songs make one message.
let told = null;
function greet() {
  const all = lib.projects.flatMap(p => p.tracks.filter(isFresh).map(t => ({ p, t, key: `${id(p, t)}/${t.freshAt}` })));
  if (!told) { told = new Set(all.map(x => x.key)); return; }
  if (state.phase === 'reading' || state.phase === 'downloading') return;
  const next = all.filter(x => !told.has(x.key)); if (!next.length) return; for (const x of next) told.add(x.key);
  const x = next[0], one = new Set(next.map(y => y.p.slug)).size === 1;
  window.queueView?.toast(next.length === 1 ? `New ${x.t.fresh === 'version' ? 'version of' : 'song:'} ${x.t.title} in ${x.p.title}` : one && x.p.arrived ? `New project: ${x.p.title}` : `${next.length} new songs${one ? ` in ${x.p.title}` : ''}`, 6000);
}

// Show a project, 'new' or 'all'. This also clears the search.
function openView(v) { if (v !== view) kept.clear(); view = isPage(v) || lib.projects.some(p => p.slug === v) ? v : homeOf(); query = $('search').value = ''; document.body.classList.remove('browse'); if (view !== 'new' && view !== 'layout') store.set('view', view); $('list').scrollTop = 0; render(); }
// Projects by [untitled] folder. Projects without a folder come first.
function grouped() {
  const groups = new Map();
  for (const p of lib.projects) { const g = p.gone ? 'No longer in your [untitled] library' : p.folder; groups.has(g) ? groups.get(g).push(p) : groups.set(g, [p]); }
  return [...groups].sort((a, b) => (a[0] !== '') - (b[0] !== ''));
}
// Draw the project list, keeping its scroll position.
function renderShelf() {
  const top = $('shelf').scrollTop, kids = [];
  if (lib.projects.length) {
    const pick = v => () => openView(v);
    const all = el('button', { className: 'proj', onclick: pick('all'), textContent: 'All tracks' });
    all.setAttribute('aria-current', view === 'all' && !query);
    // New music sits first, and only while there is some. It stays while its page is open.
    const n = freshRows(false).length;
    if (n || view === 'new') { const b = el('button', { className: 'proj has', onclick: pick('new') }, el('span', { textContent: 'New music' }), n ? el('b', { textContent: n }) : null); b.setAttribute('aria-current', view === 'new' && !query); kids.push(b); }
    if (layout === 'covers') { const b = el('button', { className: 'proj', onclick: pick('home'), textContent: 'All projects' }); b.setAttribute('aria-current', view === 'home' && !query); kids.push(b); }
    kids.push(all);
    for (const [g, ps] of grouped()) {
      // The covers layout has no sidebar. Its top bar shows the pages only, because the covers already are the project list.
      if (layout === 'covers') break;
      if (g) kids.push(el('h2', { textContent: g }));
      for (const p of ps) {
        const b = el('button', { className: 'proj', onclick: pick(p.slug), oncontextmenu: e => queueView.open(e, queueView.project(p)), title: p.title }, el('span', { textContent: p.title }), p.tracks.some(isFresh) ? dot() : null);
        b.classList.toggle('has', p.tracks.some(isFresh)); b.setAttribute('aria-current', view === p.slug && !query); kids.push(b);
      }
    }
  }
  $('shelf').replaceChildren(...kids); $('shelf').scrollTop = top;
}
// The short note under a title. Empty when there is nothing the user needs to know.
function note(p, t) {
  if (t.gone) return 'Removed from [untitled], kept here';
  if (t.error && !t.saved) return "Didn't download";
  if (!t.canDownload) return 'Streams only, downloads are off';
  if (!t.saved) return 'Waiting to download';
  return '';
}
// The wall of covers. It is only rebuilt when something on it changed, so a sync in progress doesn't make the pictures blink.
function homePage(box) {
  const key = JSON.stringify(lib.projects.map(p => [p.slug, p.title, p.artist, p.cover, p.color, p.folder, p.gone, p.tracks.length, p.tracks.some(isFresh)])); if (box.firstChild?._key === key) return markTiles();
  const kids = [];
  for (const [g, ps] of grouped()) {
    if (g) kids.push(el('h2', { className: 'group', textContent: g }));
    kids.push(el('div', { className: 'grid' }, ...ps.map(p => {
      const pic = el('span', { className: 'cover' }, p.cover ? el('img', { src: coverUrl(p), alt: '', loading: 'lazy', decoding: 'async', draggable: false }) : null); if (p.color) pic.style.background = p.color;
      const b = el('button', { className: 'tile', title: p.title, onclick: () => openView(p.slug), oncontextmenu: e => queueView.open(e, queueView.project(p)) }, pic, el('b', {}, p.title, p.tracks.some(isFresh) ? dot() : null), el('small', { textContent: `${p.artist ? p.artist + ', ' : ''}${count(p.tracks.length, 'track')}` }));
      b.dataset.slug = p.slug; return b;
    })));
  }
  kids[0]._key = key; box.replaceChildren(...kids); markTiles();
}
// Color the name of the project that is playing.
function markTiles() { document.querySelectorAll('.tile').forEach(b => b.classList.toggle('on', now?.p.slug === b.dataset.slug)); }
// Draw the main list, keeping its scroll position.
function renderList() {
  const box = $('list'), top = box.scrollTop, kids = [];
  // The Customize layout page looks after itself. Redrawing it could pull a slider out from under the pointer.
  if (view === 'layout' && !query.trim()) { layoutView.page(box); return; }
  seen.disconnect();
  if (!lib.projects.length) { box.replaceChildren(empty()); return; }
  if (view === 'new' && !query.trim()) { box.replaceChildren(...newPage()); box.scrollTop = top; return; }
  if (view === 'home' && !query.trim()) { homePage(box); box.scrollTop = top; return; }
  const rows = shown(), q = query.trim(), covers = layout === 'covers', p = !q && lib.projects.find(x => x.slug === view);
  const total = rows.reduce((s, x) => s + x.t.duration, 0), text = `${count(rows.length, 'track')}, ${clock(total)}`;
  // The heading: cover, title, then artist and totals.
  if (covers && p) kids.push(el('div', { className: 'side' }, art(p), el('h1', { textContent: p.title }), el('p', { textContent: p.artist ? `${p.artist}, ${text}` : text })));
  else kids.push(el('div', { className: 'head' }, p ? art(p) : null, el('div', {}, el('h1', { className: (p ? p.title : q).length > 26 ? 'long' : '', textContent: q ? `Results for “${q}”` : p ? p.title : 'All tracks' }), el('p', { textContent: p && p.artist ? `${p.artist}, ${text}` : text }))));
  if (!rows.length) kids.push(el('p', { textContent: q ? 'Nothing matches. Try part of a title or an artist name.' : 'This project has no tracks yet.' }));
  // One row per track: name, waveform, BPM and key. The covers layout leaves out the last three.
  rows.forEach((x, i) => {
    const { p: pr, t } = x, sub = [note(pr, t), p ? t.artist !== pr.artist && t.artist : pr.title, t.version].filter(Boolean).join(', ');
    const cv = el('canvas'); cv._wave = t.wave; cv.dataset.id = id(pr, t);
    const r = el('button', { className: 'row' + (now?.id === cv.dataset.id ? ' on' : ''), draggable: t.saved, title: clock(t.duration) + (t.saved ? '. Drag into your DAW.' : ''),
      onclick: () => start(rows, i), oncontextmenu: e => queueView.open(e, queueView.song(x, { rows, i })), ondragstart: e => { e.preventDefault(); api.drag(pr.slug, t.id); } },
      covers ? p ? el('span', { className: 'no', textContent: i + 1 }) : mini(pr) : null,
      el('span', { className: 'name' }, el('b', {}, t.title, isFresh(t) ? dot() : null), sub ? el('small', { textContent: sub }) : null),
      ...covers ? [] : [cv, el('span', { className: 'nums' }, el('span', { textContent: t.bpm || '', title: 'BPM' }), el('span', { textContent: t.key, title: 'Key' }))]);
    r.dataset.id = cv.dataset.id; kids.push(r); if (!covers) seen.observe(cv);
  });
  // In the covers layout, a project puts its big cover beside the songs.
  if (covers && p) box.replaceChildren(el('div', { className: 'big' }, kids[0], el('div', { className: 'songs' }, ...kids.slice(1)))); else box.replaceChildren(...kids);
  box.scrollTop = top;
}
// What to show when there are no projects yet, depending on why.
function empty() {
  const go = (label, fn) => el('button', { className: 'go', textContent: label, onclick: fn });
  const card = (h, t, b) => el('div', { className: 'empty' }, el('h1', { textContent: h }), el('p', { textContent: t }), b);
  if (full.projects.length) return card('Only deleted projects are left', 'They are gone from [untitled] and hidden here. The files are still on this computer.', go('Show deleted songs', toggleGone));
  if (state.phase === 'signedout') return card('Sign in to bring your library over', 'Your projects download to this computer and play from here, online or off. Email, phone and QR code are the most reliable ways to sign in.', go('Sign in to [untitled]', api.signin));
  if (state.phase === 'error') return card("The library didn't load", state.message, go('Sync', api.sync));
  if (state.phase === 'idle' && lib.syncedAt) return card('Your [untitled] library is empty', 'Add or save a project there, then sync.', go('Sync', api.sync));
  return card('Reading your library', 'Projects appear here as soon as they are found.', null);
}
// The status line at the lower left. Hidden when all is well.
function renderStatus() {
  const s = state, busy = s.phase === 'reading' || s.phase === 'downloading';
  let t = '';
  if (s.phase === 'reading') t = s.projects ? `Reading project ${s.read} of ${s.projects}` : 'Checking [untitled]';
  else if (s.phase === 'downloading') t = s.total ? `Downloading ${Math.min(s.done + 1, s.total)} of ${s.total} (${(s.bytes / 1048576).toFixed(0)} MB)` : 'Up to date';
  else if (s.phase === 'signedout') t = lib.projects.length ? 'Signed out. Sign in to sync.' : '';
  else if (s.message) t = s.message;
  $('status').textContent = t; $('status').hidden = !t || t === 'Up to date';
  $('sync').title = lib.syncedAt ? `Last synced ${new Date(lib.syncedAt).toLocaleString()}` : '';
  $('sync').textContent = busy ? 'Stop' : s.phase === 'signedout' ? 'Sign in' : 'Sync';
  $('root').textContent = lib.root || '';
}
// Redraw everything after the library or the view changes.
function render() { renderShelf(); renderList(); renderStatus(); follow(); }
// Tell Match which cover to follow: the playing song's, or else the open project's, or else the first with a color.
function follow() { const p = (now && lib.projects.find(x => x.slug === now.p.slug)) || lib.projects.find(x => x.slug === view) || lib.projects.find(x => x.cover || x.color); if (p) matchCover(`${p.slug}/${p.cover}/${p.color}`, p.cover && coverUrl(p), p.color); }

/* Playback */
// Clicking a row plays it and queues the rest of that list. Clicking the playing row pauses it.
function start(rows, i) {
  if (now && now.id === id(rows[i].p, rows[i].t)) return toggle();
  playFrom(rows, rows[i], query.trim() ? 'search results' : view === 'new' ? 'New music' : view === 'all' ? 'All tracks' : rows[i].p.title);
}
// The queue gets its own copies, so marking an entry there never changes the list it came from.
const fromBase = () => base.map(x => ({ ...x }));
// Play one song and line up the rest of its list. Songs the user added by hand still come first.
function playFrom(rows, target, name) {
  if (!playable(target)) return;
  const mine = queue.slice(pos + 1).filter(x => x.added); base = rows.filter(playable).map(({ p, t }) => ({ p, t })); baseName = name; queue = fromBase(); target = queue.find(x => id(x.p, x.t) === id(target.p, target.t));
  // Shuffle the others and put the chosen track first.
  if (shuffle) { queue = queue.filter(x => x !== target).map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]); queue.unshift(target); }
  pos = queue.indexOf(target); queue.splice(pos + 1, 0, ...mine); load();
}
// Load the track at the current place in the queue.
async function load(autoplay = true) {
  const { p, t } = queue[pos], token = ++playToken;
  now = { id: id(p, t), p, t }; triedStream = !t.saved; if (!queue[pos].added) anchor = now.id; window.queueView?.draw(); window.notesView?.refresh();
  $('deck').hidden = false; $('nowTitle').textContent = t.title; $('nowSub').textContent = t.artist || p.artist || p.title;
  
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('on', r.dataset.id === now.id)); markTiles();
  document.querySelectorAll('.row canvas').forEach(drawRow);
  // Update Windows' media controls, the visualizer and Match.
  media(p, t, token); window.viz?.track(); follow();
  // The version in the address makes a newly synced file load instead of the old one.
  if (t.saved) audio.src = `offcuts://track/${encodeURIComponent(p.slug)}/${encodeURIComponent(t.id)}?v=${t.rev}`;
  else if (!(await stream(token))) return;
  if (token !== playToken) return;
  if (autoplay) audio.play().catch(() => {});
  tick();
}
// Play straight from [untitled]. Used for tracks that may not be saved, and when a saved file will not open.
async function stream(token) {
  try { const url = await api.stream(now.p.slug, now.t.id); if (token !== playToken) return false; audio.src = url; return true; }
  catch { if (token === playToken) { audio.removeAttribute('src'); audio.load(); $('nowSub').textContent = "Can't stream this right now. Check your connection and sign-in."; tick(); } return false; }
}
// If a saved file will not play, try the online version once.
audio.onerror = async () => {
  if (!now || !audio.getAttribute('src')) return;
  if (triedStream) { $('nowSub').textContent = "This file won't play."; return; }
  triedStream = true; const token = playToken; if (await stream(token)) audio.play().catch(() => {});
};
// Title, artist and cover for Windows' media controls and keyboard media keys.
async function media(p, t, token) {
  let artwork = [];
  if (p.cover) try {
    const b = await fetch(coverUrl(p)).then(r => r.blob()); const url = URL.createObjectURL(b);
    // Free the previous cover's memory.
    if (media.url) URL.revokeObjectURL(media.url); media.url = url; artwork = [{ src: url }];
  } catch {}
  if (token === playToken) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || p.artist, album: p.title, artwork });
}
function toggle() { if (!now) return; audio.paused ? audio.play().catch(() => {}) : audio.pause(); }
// Move d places in the queue. ended is true when the track finished by itself.
function step(d, ended) {
  if (!queue.length) return;
  if (ended && repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
  // Previous goes back to the start unless the track has only just begun.
  if (d < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
  const n = pos + d;
  // At the end, stop unless repeat is on. The next button always wraps around.
  if (n < 0 || n >= queue.length) { if (repeat !== 'all' && ended) return;
    // Starting over: songs added by hand have had their turn.
    if (n > 0 && queue.some(x => !x.added)) queue = queue.filter(x => !x.added); pos = n > 0 ? 0 : queue.length - 1; } else pos = n;
  load();
}
// Update the times and the big waveform.
function tick() {
  if (!now) return;
  const d = audio.duration || now.t.duration, s = $('scrub');
  $('cur').textContent = clock(audio.currentTime); $('dur').textContent = clock(d);
  // The same information for screen readers.
  s.setAttribute('aria-valuemax', Math.round(d || 0)); s.setAttribute('aria-valuenow', Math.round(audio.currentTime)); s.setAttribute('aria-valuetext', `${clock(audio.currentTime)} of ${clock(d)}`);
  drawWave(s, now.t.wave, frac(), true, true);
}
// Redraw ten times a second while playing, and not at all when hidden.
let raf; const loop = () => { if (!document.hidden) tick(); raf = setTimeout(loop, 100); };
// Swap the play and pause icons.
audio.onplaying = () => { if (now) heard(now.p, now.t); };
audio.onplay = () => { clearTimeout(raf); loop(); $('playIcon').setAttribute('d', 'M5 3h3.4v14H5zM11.6 3H15v14h-3.4z'); $('play').setAttribute('aria-label', 'Pause'); };
audio.onpause = () => { clearTimeout(raf); tick(); $('playIcon').setAttribute('d', 'M5.5 3l11 7-11 7z'); $('play').setAttribute('aria-label', 'Play'); };
audio.onseeked = tick; audio.onloadedmetadata = tick; audio.onended = () => step(1, true);
// Jump to a time, staying just inside the track.
const seekTo = s => { const d = audio.duration; if (d) audio.currentTime = Math.min(d - .05, Math.max(0, s)); };

// Click or drag on the big waveform to seek.
const scrub = $('scrub'), at = e => { const r = scrub.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width * audio.duration); };
scrub.onpointerdown = e => { scrub.setPointerCapture(e.pointerId); at(e); };
scrub.onpointermove = e => { if (scrub.hasPointerCapture(e.pointerId)) at(e); };
// Redraw the waveforms when the window changes size.
new ResizeObserver(() => { tick(); document.querySelectorAll('.row canvas').forEach(c => c.clientWidth && drawRow(c)); }).observe($('list'));
$('play').onclick = toggle; $('next').onclick = () => step(1); $('prev').onclick = () => step(-1);
// Show the shuffle and repeat settings.
const modes = () => { $('shuffle').setAttribute('aria-pressed', shuffle); $('shuffle').textContent = shuffle ? 'Shuffle on' : 'Shuffle off'; $('repeat').textContent = `Repeat ${repeat}`; $('repeat').setAttribute('aria-pressed', repeat !== 'off'); };
$('shuffle').onclick = () => {
  shuffle = !shuffle; store.set('shuffle', shuffle); modes();
  if (!now) return;
  // Shuffle keeps the current track playing and reorders what follows. Turning it off goes back to the list's own order.
  // Songs added by hand stay next either way.
  const cur = queue[pos], mine = queue.slice(pos + 1).filter(x => x.added), at = base.findIndex(x => id(x.p, x.t) === anchor);
  if (shuffle) { const rest = fromBase().filter((x, i) => i !== at).map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]); queue = [cur, ...mine, ...rest]; pos = 0; }
  else { queue = fromBase(); if (cur.added) { pos = at + 1; queue.splice(pos, 0, cur, ...mine); } else { pos = Math.max(0, at); queue.splice(pos, 1, cur, ...mine); } }
  window.queueView?.draw();
};
$('repeat').onclick = () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; store.set('repeat', repeat); modes(); window.queueView?.draw(); };
// Once the visualizers have opened they control the volume, so it goes through them.
$('vol').value = audio.volume = Math.max(0, Math.min(1, +store.get('vol', .9))) || (store.get('vol', .9) === 0 ? 0 : .9); $('vol').oninput = e => { const v = +e.target.value; window.viz ? viz.setVolume(v) : audio.volume = v; store.set('vol', v); };
// Buttons in Windows' media controls and on the keyboard.
const ms = navigator.mediaSession;
for (const [k, f] of Object.entries({ play: toggle, pause: toggle, nexttrack: () => step(1), previoustrack: () => step(-1), seekto: e => seekTo(e.seekTime) })) ms.setActionHandler(k, f);

// Search, toolbar and menu.
$('search').oninput = e => { query = e.target.value; document.body.classList.remove('browse'); renderShelf(); renderList(); };
$('find').onclick = () => $('search').focus();
$('status').onclick = () => state.phase === 'signedout' && api.signin();
addEventListener('themechange', () => { tick(); document.querySelectorAll('.row canvas').forEach(c => c.clientWidth && drawRow(c)); });
// A cover that can't be read is taken away, which leaves the project's plain color.
addEventListener('error', e => { if (e.target.tagName === 'IMG' && /^offcuts:\/\/cover/.test(e.target.src)) e.target.remove(); }, true);
$('back').onclick = () => { document.body.classList.add('browse'); };
$('sync').onclick = () => state.phase === 'signedout' ? api.signin() : state.phase === 'reading' || state.phase === 'downloading' ? api.stop() : api.sync();
$('menu').onclick = async e => {
  const a = e.target.dataset.do; if (a || ['sync', 'visualsTop', 'analyzeTop'].includes(e.target.id)) $('menu').hidePopover(); if (!a) return;
  if (a === 'discord') openDiscord(); if (a === 'news') news.open();
  if (a === 'layout') openView('layout');
  if (a === 'folder') api.reveal(); if (a === 'signout') { window.viz?.close(); api.signout(); }
  if (a === 'move') { const r = await api.chooseFolder(); if (r?.error) { $('status').textContent = r.error; $('status').hidden = false; } }
};
// Keyboard: Space plays or pauses, the arrows seek, Ctrl with an arrow changes track, Ctrl+F or / searches,
// N adds a note, and Escape leaves the search. The visualizers handle their own keys first.
document.onkeydown = e => {
  if ($('discord').open || $('news').open) return;
  const typing = e.target === $('search');
  if (e.key === 'Escape' && window.notesView?.isOpen && !document.querySelector('[popover=auto]:popover-open')) { e.preventDefault(); notesView.hide(); return; }
  if (e.key === 'Escape' && window.queueView?.isOpen && !document.querySelector('[popover=auto]:popover-open')) { e.preventDefault(); queueView.hide(); return; }
  if (e.target.closest('[popover]') || (e.key === 'Escape' && document.querySelector('[popover=auto]:popover-open'))) return; // The browser closes an open menu itself.
  if ((e.ctrlKey && e.key === 'f') || (e.key === '/' && !typing)) { e.preventDefault(); $('search').select(); return; }
  if (typing) { if (e.key === 'Escape') { query = e.target.value = ''; e.target.blur(); render(); } return; }
  if (e.key.toLowerCase() === 'n' && now && e.target.tagName !== 'SELECT' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); notesView.write(now); return; }
  // Sliders, lists and buttons on the Customize layout page keep their own keys.
  if (e.target.closest('#custom') && (e.key === ' ' || e.target.matches('input, select'))) return;
  if (window.viz?.key(e)) { e.preventDefault(); return; }
  if (e.key === ' ' && now) { e.preventDefault(); toggle(); }
  if (e.target === $('vol') || !now) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); e.ctrlKey ? step(1) : seekTo(audio.currentTime + 5); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); e.ctrlKey ? step(-1) : seekTo(audio.currentTime - 5); }
};
// Space on a focused row would also click it; the key handler above already acts.
document.onkeyup = e => { if (e.key === ' ' && now && !e.target.closest('#custom') && e.target !== $('search') && !$('discord').open && !$('news').open) e.preventDefault(); };

// Take in a new copy of the library, and keep the open project and the queue pointing at the right things.
// Deleted means gone from [untitled] but still on this computer. Hiding only changes what is listed. No file is touched.
const deleted = () => full.projects.reduce((n, p) => n + (p.gone ? p.tracks.length : p.tracks.filter(t => t.gone).length), 0);
const tidy = v => hideGone ? { ...v, projects: v.projects.filter(p => !p.gone).map(p => p.tracks.some(t => t.gone) ? { ...p, tracks: p.tracks.filter(t => !t.gone) } : p) } : v;
function showGone() { const b = $('hideGone'), n = deleted(); b.setAttribute('aria-pressed', hideGone); b.textContent = `Deleted songs ${hideGone ? 'hidden' : 'shown'}${n ? ` (${n})` : ''}`; b.title = 'Songs and projects removed from [untitled] but still on this computer. Files are never deleted.'; }
function toggleGone() { hideGone = !hideGone; store.set('hideGone', hideGone); setLib(full); }
$('hideGone').onclick = toggleGone;
function setLib(v) {
  full = v; lib = tidy(v); showGone(); state = v.state || state;
  if (!isPage(view) && !lib.projects.some(p => p.slug === view)) view = lib.projects.length ? store.get('view', homeOf()) : null;
  if (view && !isPage(view) && !lib.projects.some(p => p.slug === view)) view = homeOf();
  // Point the queue at fresh track objects so newly saved files are used.
  // This looks through everything, so a song that was just hidden keeps playing.
  const map = new Map(full.projects.flatMap(p => p.tracks.map(t => [id(p, t), { p, t }])));
  const fresh = x => { const y = map.get(id(x.p, x.t)); return y ? { ...y, added: x.added } : x; }; queue = queue.map(fresh); base = base.map(fresh); window.queueView?.draw();
  render(); window.notesView?.refresh(); greet();
}
api.onLibrary(setLib);
// A new sync state only needs the status line, unless the empty screen has to change its message.
api.onState(s => { const flip = s.phase !== state.phase; state = s; flip && !lib.projects.length ? render() : renderStatus(); });
// Start: show the saved choices, then ask for the library.
modes(); api.library().then(setLib);
