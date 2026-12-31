/* Updates: the button that appears when a new version is ready, and "Check for updates" in the three-dot menu.
   The downloading happens in the background, in update.js. */
(() => {
// Offcuts is in beta, so versions are shown with a b. The number underneath stays plain, because the updater compares it.
const beta = v => v + 'b';
const ready = $('updateReady'), look = $('updateCheck');
function show(u) {
  $('version').textContent = `Version ${beta(u.version)}`; look.hidden = !u.enabled;
  ready.hidden = !(u.ready || u.installer); ready.textContent = u.ready ? 'Restart to update' : 'New version, get the installer';
  ready.title = u.ready ? `Version ${beta(u.ready)} is ready. It also installs by itself when you close Offcuts.` : `Version ${beta(u.installer)} needs a fresh install. Your music and settings stay.`;
  ready.onclick = () => u.ready ? api.restart() : api.installerPage();
}
look.onclick = async () => {
  look.disabled = true; look.textContent = 'Checking for updates'; const r = await api.checkUpdate().catch(() => 'failed'); look.disabled = false; look.textContent = 'Check for updates';
  $('menu').hidePopover(); queueView.toast({ current: 'You have the newest version', ready: 'A new version is ready. Restart to update.', installer: 'A new version needs the installer', failed: "Couldn't check for updates. Try again later." }[r], 4000);
};
api.onUpdate(show);
// Ask after the library has loaded, because that is when a fresh update counts as working.
api.library().then(() => api.update()).then(u => {
  show(u); if (!news.greet(!!u.updated) && u.updated) queueView.toast(`Updated to ${beta(u.updated)}${u.text ? `. ${u.text}` : ''}`, 7000);
  if (u.failed) queueView.toast(`Version ${beta(u.failed)} didn't open properly, so Offcuts went back to ${beta(u.version)}`, 7000);
}).catch(() => {});
})();
