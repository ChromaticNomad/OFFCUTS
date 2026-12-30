/* Discord status: reports what's playing and runs the settings dialog. */
// Tell main.js what is playing. It decides what Discord is allowed to show.
const tellPlaying = () => api.playing({ slug: now?.p.slug, id: now?.t.id, playing: !!now && !audio.paused && !audio.ended, position: audio.currentTime, duration: audio.duration || now?.t.duration || 0 });
// These moments cover starting, pausing, seeking, changing track and finishing.
for (const e of ['play', 'pause', 'seeked', 'loadedmetadata', 'ended']) audio.addEventListener(e, tellPlaying);
// What the settings window says for each connection state.
const DWORDS = { off: 'Off.', connecting: 'Looking for Discord.', closed: "Discord isn't open on this computer. It connects by itself once the desktop app is running.", badid: "Discord doesn't recognise that Application ID. Copy it again and save." };
function showDiscord(s) { $('dState').textContent = s.state === 'on' ? `Connected${s.user ? ` as ${s.user}` : ''}.` : DWORDS[s.state] || ''; }
// Open the settings window with the current choices filled in.
async function openDiscord() {
  const s = await api.discord(); $('dId').value = s.id; document.querySelector(`[name=dMode][value=${s.mode}]`).checked = true;
  if (s.id) showDiscord(s); else $('dState').textContent = ''; $('discord').showModal();
}
$('dPortal').onclick = () => api.discordPortal(); $('dClose').onclick = () => $('discord').close();
// Save. The window stays open so the connection result can be read.
$('discord').querySelector('form').onsubmit = async e => {
  e.preventDefault(); const mode = document.querySelector('[name=dMode]:checked').value;
  if (!$('dId').value.trim() && mode !== 'off') { $('dState').textContent = 'Paste an Application ID first.'; return; }
  const r = await api.setDiscord($('dId').value, mode); if (r.error) $('dState').textContent = r.error; else showDiscord(await api.discord());
};
api.onDiscord(showDiscord);
