/* Right-click menus and the queue panel. The queue itself lives in app.js. This file shows it and changes it. */
(() => {
const menuBox = $('ctx'), panel = $('queue'), opener = $('queueBtn'); let back = null, toastAt = 0;
const same = (a, b) => id(a.p, a.t) === id(b.p, b.t);
// A short message above the player bar, so adding a song visibly does something.
function toast(text, ms = 2200) { const n = $('toast'); n.textContent = text; n.hidden = false; clearTimeout(toastAt); toastAt = setTimeout(() => { n.hidden = true; }, ms); }

/* ---------- Changing the queue ---------- */
// Songs added by hand sit straight after the current one. next puts them first, otherwise they go behind earlier additions.
function add(list, next) {
  list = list.filter(playable).map(x => ({ p: x.p, t: x.t, added: true })); if (!list.length) return toast("That can't be played right now");
  if (!now) { queue = list; base = list.map(x => ({ p: x.p, t: x.t })); baseName = 'Queue'; anchor = id(list[0].p, list[0].t); pos = 0; load(); return toast('Playing now'); }
  let at = pos + 1; if (!next) while (queue[at]?.added) at++;
  queue.splice(at, 0, ...list); draw(); toast(`${list.length === 1 ? list[0].t.title : count(list.length, 'song')} ${next ? 'plays next' : 'added to queue'}`);
}
// Take a song out of the original list too, so turning shuffle on or off doesn't bring it back.
const forget = x => { if (!x.added) { const i = base.findIndex(y => same(x, y)); if (i >= 0) base.splice(i, 1); } };
function remove(x) { const i = queue.indexOf(x); if (i > pos) { forget(x); queue.splice(i, 1); draw(); } }
// Move a coming song. It joins the hand-added group if it lands among those songs, and leaves it if it lands below them.
function move(x, to) {
  const from = queue.indexOf(x); if (from <= pos) return; to = Math.max(pos + 1, Math.min(queue.length - 1, to)); queue.splice(from, 1); queue.splice(to, 0, x);
  if (queue.slice(to + 1).some(y => y.added)) { forget(x); x.added = true; } else if (x.added && queue.slice(pos + 1, to).some(y => !y.added)) { x.added = false; const i = base.findIndex(y => same(y, queue[to - 1])); base.splice(i + 1, 0, { p: x.p, t: x.t }); } draw();
}
function jump(x) { const i = queue.indexOf(x); if (i < 0) return; if (i === pos) return toggle(); if (x.added && i > pos) { queue.splice(i, 1); queue.splice(pos + 1, 0, x); pos++; } else pos = i; load(); }

/* ---------- Right-click menu ---------- */
// Items are [label, action, time]. Only notes have a time, and { head } is a small heading. An empty item draws a line, and an item without an action is grayed out.
function open(e, items) {
  e.preventDefault(); e.stopPropagation(); back = document.activeElement; items = items.filter(Boolean);
  menuBox.replaceChildren(...items.map(i => i.head ? el('p', { className: 'label', textContent: i.head }) : i.length ? el('button', { role: 'menuitem', title: i[2] ? i[0] : '', disabled: !i[1], onclick: () => { menuBox.hidePopover(); i[1](); } }, i[2] ? el('i', { textContent: i[2] + ' ' }) : null, i[0]) : el('hr')));
  if (!menuBox.matches(':popover-open')) menuBox.showPopover();
  // Opened from the keyboard there is no pointer position, so use the item itself. Always stay inside the window.
  const r = e.target.getBoundingClientRect(), keys = !e.clientX && !e.clientY, x = keys ? r.left + 24 : e.clientX, y = keys ? r.top + 24 : e.clientY, w = menuBox.offsetWidth, h = menuBox.offsetHeight;
  menuBox.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; menuBox.style.top = Math.max(8, y + h > innerHeight - 8 ? y - h : y) + 'px'; menuBox.querySelector('button:not(:disabled)')?.focus({ focusVisible: keys });
}
menuBox.onkeydown = e => {
  const all = [...menuBox.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
  if (to !== undefined) { e.preventDefault(); all.at(to % all.length)?.focus(); } if (e.key === 'Tab') menuBox.hidePopover();
};
menuBox.addEventListener('toggle', e => { if (e.newState === 'closed' && (document.activeElement === document.body || menuBox.contains(document.activeElement))) back?.isConnected && back.focus({ focusVisible: false }); });
menuBox.oncontextmenu = e => e.preventDefault();
const leave = () => { if (window.viz?.open) viz.close(); };
function goProject(p) { leave(); openView(p.slug); }
function goArtist(name) { leave(); query = $('search').value = name; document.body.classList.remove('browse'); render(); $('list').scrollTop = 0; }
async function copyText(text) { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast("Couldn't copy"); } }
// The menu for one song. rows and i say which list it was clicked in, and x is set when it is an entry in the queue.
function song({ p, t }, { rows, i, x } = {}) {
  const me = { p, t }, on = now?.id === id(p, t), ok = playable(me), artist = t.artist || p.artist, at = x ? queue.indexOf(x) : -1, coming = at > pos;
  const play = on ? toggle : x ? () => jump(x) : rows ? () => start(rows, i) : () => playFrom([me], me, p.title);
  return [
    [on && !audio.paused ? 'Pause' : 'Play', ok && play],
    ...(coming ? [['Play next', at > pos + 1 && (() => { forget(x); x.added = true; move(x, pos + 1); })], ['Move up', at > pos + 1 && (() => move(x, at - 1))], ['Move down', at < queue.length - 1 && (() => move(x, at + 1))], ['Remove from queue', () => remove(x)]]
      : [['Play next', ok && (() => add([me], true))], ['Add to queue', ok && (() => add([me]))]]), [],
    view !== p.slug || query || x || !rows ? ['Go to project', () => goProject(p)] : null, artist ? [`More by ${artist.length > 28 ? artist.slice(0, 27) + '…' : artist}`, () => goArtist(artist)] : null,
    [on ? 'Analyze' : 'Play and analyze', ok && (() => { if (!on) play(); $('analyzeTop').onclick(); })], ['Copy title and artist', () => copyText([t.title, artist].filter(Boolean).join(', '))],
    t.saved ? ['Show file', () => api.reveal(p.slug, t.id)] : null, ...notesView.menu(me, play)];
}
// The menu for a whole project.
function project(p) {
  const rows = p.tracks.map(t => ({ p, t })), ok = rows.some(playable);
  return [['Play', ok && (() => playFrom(rows, rows.find(playable), p.title))], ['Shuffle', ok && (() => { const l = rows.filter(playable); shuffle = true; store.set('shuffle', true); modes(); playFrom(rows, l[Math.floor(Math.random() * l.length)], p.title); })],
    ['Play next', ok && (() => add(rows, true))], ['Add to queue', ok && (() => add(rows))], [], ['Compare songs', ok && (() => { analysis.setScope(p.slug); viz.go('compare'); })], ['Copy title', () => copyText(p.title)]];
}
$('now').oncontextmenu = e => { if (now) open(e, song(now)); };

/* ---------- Queue panel ---------- */
let held = null; const MOST = 150;
function row(x) {
  const on = x === queue[pos], n = el('li', { className: on ? 'on' : '', draggable: !on, oncontextmenu: e => open(e, song(x, { x })) },
    el('button', { className: 'pick', title: on ? '' : 'Play. Drag to reorder.', onclick: () => jump(x) }, el('b', { textContent: x.t.title }), el('small', { textContent: x.t.artist || x.p.artist || x.p.title })), el('span', { textContent: clock(x.t.duration) }),
    on ? null : el('button', { className: 'drop', ariaLabel: `Remove ${x.t.title}`, title: 'Remove', textContent: '×', onclick: () => remove(x) }));
  n.ondragstart = e => { held = x; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.t.title); n.classList.add('held'); };
  n.ondragend = () => { held = null; panel.querySelectorAll('.held, .above, .below').forEach(m => m.classList.remove('held', 'above', 'below')); };
  const low = e => { const r = n.getBoundingClientRect(); return on || e.clientY > r.top + r.height / 2; };
  n.ondragover = e => { if (!held || held === x) return; e.preventDefault(); n.classList.toggle('below', low(e)); n.classList.toggle('above', !low(e)); };
  n.ondragleave = () => n.classList.remove('above', 'below');
  n.ondrop = e => { if (!held || held === x) return; e.preventDefault(); const from = queue.indexOf(held); let to = queue.indexOf(x) + (low(e) ? 1 : 0); if (from < to) to--; move(held, to); };
  return n;
}
function draw() {
  const coming = queue.slice(pos + 1), mine = coming.filter(x => x.added); opener.title = mine.length ? `Queue, ${count(mine.length, 'song')} added` : 'Queue'; opener.classList.toggle('has', !!mine.length);
  if (!panel.matches(':popover-open')) return; const box = panel.querySelector('div'), top = box.scrollTop, rest = coming.filter(x => !x.added), part = (name, list, act) => list.length ? [el('header', {}, el('h2', { textContent: name }), act), el('ul', {}, ...list.slice(0, MOST).map(row)), list.length > MOST ? el('p', { textContent: `And ${count(list.length - MOST, 'more song')}` }) : null] : [];
  box.replaceChildren(...[...(now ? part('Now playing', [queue[pos]]) : [el('p', { textContent: 'Nothing is playing. Right-click a song and choose Add to queue.' })]),
    ...part('Next in queue', mine, el('button', { className: 'quiet', textContent: 'Clear', onclick: () => { queue = queue.filter((x, i) => i <= pos || !x.added); draw(); } })), ...part(`Next from ${baseName || 'this list'}`, rest),
    now && !coming.length ? el('p', { textContent: repeat === 'all' ? 'The list starts again after this song.' : 'Nothing is lined up after this song. Right-click a song to add it.' }) : null].filter(Boolean)); box.scrollTop = top;
}
// The panel stays open while the user browses, so songs can be added and seen arriving.
function show(on) { if (on === panel.matches(':popover-open')) return; if (on && window.notesView?.isOpen) notesView.hide(); on ? panel.showPopover() : panel.hidePopover(); opener.setAttribute('aria-expanded', on); if (on) { place(); draw(); panel.querySelector('div').scrollTop = 0; } }
function place() { const r = opener.getBoundingClientRect(), w = panel.offsetWidth; panel.style.left = Math.max(8, Math.min(r.left - 12, innerWidth - w - 8)) + 'px'; panel.style.bottom = innerHeight - $('deck').getBoundingClientRect().top + 8 + 'px'; }
opener.onclick = () => show(!panel.matches(':popover-open')); $('queueClose').onclick = () => { show(false); opener.focus(); }; addEventListener('resize', () => panel.matches(':popover-open') && place());
window.queueView = { toast, draw, add, open, song, project, get isOpen() { return panel.matches(':popover-open'); }, hide() { show(false); opener.focus({ focusVisible: false }); } };
draw();
})();
