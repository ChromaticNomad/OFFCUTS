/* What's new: a card that opens once after an update that adds something, and any time from the three-dot menu.
   For a release worth telling people about, change NEWS: a new id, a picture, and up to three short points.
   For small fixes, leave it alone. The one-line message after an update is enough then. */
window.news = (() => {
const NEWS = { id: '2.16', picture: 'news.jpg', points: [
  ['New visualizer: Wire body', 'A folded form of fine white lines that stretches and tears at the drop, with a few red threads.'],
  ['Every drum has its own job', 'Kicks push it forward and snares tear it sideways. Press V while a song plays and look on the second page.'],
] };
const box = $('news'), close = () => box.close();
box.onclick = e => { if (e.target === box) close(); }; // A click outside the card.
function open() {
  store.set('newsSeen', NEWS.id); if (box.open) return;
  const done = el('button', { className: 'go', textContent: 'Got it', onclick: close });
  box.replaceChildren(el('img', { src: NEWS.picture, alt: '' }), el('div', {}, el('h2', { id: 'newsTitle', textContent: "What's new in Offcuts" }), ...NEWS.points.flatMap(([h, t]) => [el('h3', { textContent: h }), el('p', { textContent: t })]), el('footer', {}, el('span', { textContent: $('version').textContent }), done)));
  box.showModal(); done.focus({ focusVisible: false });
}
// Called once at launch. Shows the card to people who had an earlier version, not to someone who has just installed Offcuts.
// Returns true when it opened, so the one-line message is skipped.
function greet(updated) {
  const seen = store.get('newsSeen', ''); if (seen === NEWS.id) return false;
  if (!updated && !seen) { store.set('newsSeen', NEWS.id); return false; }
  open(); return true;
}
return { open, greet };
})();
