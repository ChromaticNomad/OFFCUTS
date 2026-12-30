/* Output picker: which speakers or headphones Offcuts plays through. Only this app is affected. */
(() => {
// want: the chosen output. busy: counts requests, so an older slow one cannot overwrite a newer one.
const pick = $('output'); let want = store.get('output', { id: '', label: '' }), busy = 0;
// List the outputs, leaving out Windows' two duplicate entries for the default device.
async function outputs() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId && !['default', 'communications'].includes(d.deviceId)); } catch { return []; }
}
// Switch the song to an output, but only when it really changes. Switching can stop the sound on some computers, so afterwards
// make sure a song that was playing still is. If it is frozen, load it again at the same place.
async function route(id) {
  await viz.setSink(id); if (audio.sinkId === id) return;
  const was = !audio.paused; try { await audio.setSinkId(id); } finally { if (was && audio.paused) audio.play().catch(() => {}); }
  if (!was) return; const at = audio.currentTime, src = audio.src;
  setTimeout(() => { if (audio.paused || audio.src !== src || audio.currentTime !== at) return; audio.src = src; audio.currentTime = at; audio.play().catch(() => {}); }, 1200);
}
// Send sound to the chosen output if it is connected, then refresh the menu.
async function apply() {
  const mine = ++busy, list = await outputs(); if (mine !== busy) return;
  // A device that comes back can have a new id, so its name is the fallback.
  const found = want.id && (list.find(d => d.deviceId === want.id) || list.find(d => d.label && d.label === want.label));
  const id = found ? found.deviceId : ''; let failed = false;
  // Set it in both places: sound plays directly until visuals are first opened, then through their audio engine.
  try { await route(id); } catch (e) { console.warn('output: ' + e.message); failed = true; try { await route(''); } catch {} }
  if (mine !== busy) return;
  // away: the chosen device is not available right now. The choice is still remembered.
  const away = want.id && (!found || failed);
  pick.replaceChildren(el('option', { value: '', textContent: 'Windows default' }), ...list.map((d, i) => el('option', { value: d.deviceId, textContent: d.label || `Output ${i + 1}` })));
  pick.value = failed ? '' : id;
  $('outNote').textContent = failed ? "That output couldn't be used, so sound is going to the Windows default." : away ? `${want.label || 'Your output'} isn't connected. Using the Windows default until it's back.` : '';
  $('outNote').hidden = !$('outNote').textContent;
}
// Update when the user picks an output, or plugs something in or out. Opening the menu leaves the sound alone.
pick.onchange = () => { want = { id: pick.value, label: pick.value ? pick.selectedOptions[0].textContent : '' }; store.set('output', want); apply(); };
navigator.mediaDevices.addEventListener('devicechange', apply);
apply();
})();
