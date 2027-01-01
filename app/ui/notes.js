/* Notes: short comments tied to a moment in a song. N adds one, dots on the waveform mark them, and the right-click menu
   and the notes panel list them. notes.js in the app folder keeps them on disk. */
(() => {
const box = $('noteBox'), field = $('noteText'), panel = $('notes'), marks = $('noteMarks');
// all: every note, by song. about: the song and moment the box is writing for. shown: the song listed in the panel.
let all = {}, about = null, shown = null;
const song = x => id(x.p, x.t), of = x => all[song(x)] || [], when = n => n.at === null ? 'Song' : clock(n.at);
// The mix may have changed since a note was written, so its time might not line up any more.
const older = (x, n) => !!(n.ver && x.t.ver && n.ver !== x.t.ver);
const sorted = list => [...list].sort((a, b) => (a.at ?? -1) - (b.at ?? -1) || a.made - b.made);
async function save(x, list) {
  // notes.js keeps 500 for each song. Say so, instead of losing the newest one without a word.
  if (list.length > 500) { queueView.toast('This song already has 500 notes. Delete one first.', 4000); return false; }
  try { const r = await api.saveNotes(song(x), sorted(list)); if (r.length) all[song(x)] = r; else delete all[song(x)]; refresh(); return true; }
  catch { queueView.toast("Couldn't save the note. Check that your disk isn't full.", 4000); return false; }
}

/* ---------- Writing a note ---------- */
// For the playing song the note belongs to this moment. For any other song it is about the song as a whole.
function write(x) {
  const on = now?.id === song(x); if (!box.matches(':popover-open')) { about = { x, at: on ? audio.currentTime : null }; field.value = ''; box.showPopover(); }
  $('noteWhen').textContent = about.at === null ? about.x.t.title : clock(about.at); place(); field.focus(); if (window.viz?.open) viz.wake();
}
// The field lets go of the keyboard first, so a quick N right after closing starts a new note.
const close = () => { about = null; field.blur(); box.hidePopover(); };
let saving = false;
box.onsubmit = async e => { e.preventDefault(); const text = field.value.trim(); if (saving || !about) return; if (!text) return close(); const { x, at } = about; saving = true; const ok = await save(x, [...of(x), { at, text, ver: x.t.ver, made: Date.now() }]); saving = false; if (ok) { close(); queueView.toast('Note added'); } };
box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(); } };
$('noteCancel').onclick = close;

/* ---------- Showing notes ---------- */
// Play a song from a note. If the song has to load first, jump once it is ready.
function play(x, n, start) {
  const go = () => { if (n.at !== null) seekTo(n.at); if (audio.paused) audio.play().catch(() => {}); };
  if (now?.id === song(x) && audio.readyState) return go(); if (now?.id !== song(x)) start(); const token = playToken;
  audio.addEventListener('loadedmetadata', () => { if (token === playToken) go(); }, { once: true });
}
const starter = x => () => playFrom([x], x, x.p.title);
// Dots above the waveform. Hollow ones were written about an older version.
function dots() {
  const d = now && (now.t.duration || audio.duration); marks.replaceChildren(...(d ? of(now) : []).filter(n => n.at !== null && n.at <= d).map(n => {
    const b = el('button', { tabIndex: -1, className: older(now, n) ? 'old' : '', title: `${when(n)} ${n.text}${older(now, n) ? ' (older version)' : ''}`, ariaLabel: `Note at ${when(n)}: ${n.text}`, onclick: () => seekTo(n.at) }); b.style.left = n.at / d * 100 + '%'; return b; }));
}
function asText(x) { return [[x.t.title, x.t.artist || x.p.artist].filter(Boolean).join(', '), ...of(x).map(n => `${n.at === null ? '' : clock(n.at) + ' '}${n.text}${older(x, n) ? ' (older version)' : ''}`)].join('\n'); }
function list() {
  if (!panel.matches(':popover-open') || !shown) return; const x = shown, body = panel.querySelector('div'), top = body.scrollTop, mine = of(x);
  const row = n => el('li', {}, el('button', { className: 'pick', title: n.at === null ? 'Play' : 'Play from here', disabled: !playable(x), onclick: () => play(x, n, starter(x)) }, el('i', { textContent: when(n) }), el('b', {}, n.text, older(x, n) ? el('small', { textContent: 'Older version' }) : null)),
    el('button', { className: 'drop', ariaLabel: `Delete note: ${n.text}`, title: 'Delete', textContent: '×', onclick: () => save(x, of(x).filter(m => m !== n)) }));
  body.replaceChildren(el('header', {}, el('h2', { textContent: `Notes on ${x.t.title}` })), mine.length ? el('ul', {}, ...mine.map(row)) : el('p', { textContent: 'No notes yet. Press N while the song plays to add one.' }),
    el('footer', {}, mine.length ? el('button', { className: 'go', textContent: 'Copy notes', onclick: () => navigator.clipboard.writeText(asText(x)).then(() => queueView.toast('Notes copied'), () => queueView.toast("Couldn't copy")) }) : null, el('button', { className: 'quiet', textContent: 'Add a note', onclick: () => write(x) }))); body.scrollTop = top;
}
function show(x) { shown = x; if (queueView.isOpen) queueView.hide(); if (!panel.matches(':popover-open')) panel.showPopover(); place(); list(); $('notesClose').focus({ focusVisible: false }); }
function hide() { shown = null; panel.hidePopover(); }
$('notesClose').onclick = hide;
// Both sit just above the player bar. The box follows the moment it is about.
function place() {
  const bar = $('deck').hidden ? innerHeight : $('deck').getBoundingClientRect().top, r = scrub.getBoundingClientRect(), fit = (n, x) => { n.style.left = Math.max(8, Math.min(x - n.offsetWidth / 2, innerWidth - n.offsetWidth - 8)) + 'px'; n.style.bottom = innerHeight - bar + 8 + 'px'; };
  const d = now && (now.t.duration || audio.duration); if (about) fit(box, about.at !== null && d ? r.left + Math.min(1, about.at / d) * r.width : innerWidth / 2); if (shown) fit(panel, r.width ? r.left + r.width / 2 : innerWidth / 2);
}
addEventListener('resize', place);
// The notes part of a song's right-click menu: the first three, then the rest behind one item.
function menu(x, start) {
  const mine = of(x); return [[], ...(mine.length ? [{ head: 'Notes' }, ...mine.slice(0, 3).map(n => [n.text, playable(x) && (() => play(x, n, start)), when(n)]), [mine.length > 3 ? `See all ${mine.length} notes` : 'Open notes', () => show(x)]] : []), ['Add a note', () => write(x)]];
}
// The library was read again, so use the fresh copies of the songs on screen.
function refresh() {
  const find = x => { const p = x && lib.projects.find(p => p.slug === x.p.slug), t = p?.tracks.find(t => t.id === x.t.id); return t ? { p, t } : x; };
  if (shown) shown = find(shown); if (about) about.x = find(about.x); dots(); list();
}
window.notesView = { write, menu, hide, refresh, get isOpen() { return panel.matches(':popover-open'); }, get writing() { return !!about; } };
api.notes().then(n => { all = Object.fromEntries(Object.entries(n || {}).map(([k, v]) => [k, (Array.isArray(v) ? v : []).filter(m => m && typeof m.text === 'string')])); refresh(); }).catch(() => {});
})();
