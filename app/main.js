// Offcuts, main process.
// This is the part with access to the computer. It opens the windows, runs the sync, serves saved music to the
// player, and talks to Discord. The player window (ui/) can only reach it through the short list in preload.js.
const { app, BrowserWindow, ipcMain, net, protocol, session, shell, dialog, nativeImage, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { Library, renameSure } = require('./sync');
const { Presence, activity } = require('./discord');
const update = require('./update');
const { Notes } = require('./notes');

// The override exists only so the app can be tested against a stand-in server.
// TEST is only ever set in a development copy. Installed copies always use the real site.
const TEST = !app.isPackaged && process.env.OFFCUTS_TEST_ORIGIN;
const ORIGIN = TEST || 'https://untitled.stream';
if (process.env.OFFCUTS_TEST_DATA && TEST) app.setPath('userData', process.env.OFFCUTS_TEST_DATA);
// Register offcuts:// as a proper web scheme so the player can load covers and audio through it, seek in long files,
// and read the sound for the visualizers.
protocol.registerSchemesAsPrivileged([{ scheme: 'offcuts', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }]);
// Only one copy runs at a time. A second launch just brings the first window forward (see the end of this file).
if (!app.requestSingleInstanceLock()) app.quit();

// win: the player window. web: the hidden [untitled] window. webTimer: closes web when idle. webReady: resolves once the
// site has loaded. lib: the library on disk. settings: saved choices. lastState: the latest sync progress.
let win, web, webTimer, webReady, lib, settings, lastState = { phase: 'idle' };
// Small helpers: where settings and the log live, writing to the log, and sending messages to the player window.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const logFile = () => path.join(app.getPath('userData'), 'offcuts.log');
const log = m => { try { fs.appendFileSync(logFile(), `${new Date().toISOString()} ${m}\n`); } catch {} };
const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
// Written beside the old file and then swapped in, so a crash or power cut can't leave half a file.
const saveSettings = () => { fs.writeFileSync(settingsFile() + '.tmp', JSON.stringify(settings, null, 2)); renameSure(settingsFile() + '.tmp', settingsFile()); };

/* The [untitled] site runs in its own window with its own saved sign-in.
   It stays hidden while syncing and closes when idle to free memory. */
function siteWindow() {
  // Reuse the window if it is already open.
  if (web && !web.isDestroyed()) return web;
  web = new BrowserWindow({
    show: false, width: 1000, height: 780, title: 'Sign in to [untitled]', autoHideMenuBar: true,
    // The partition keeps this sign-in separate from the player. The sandbox means the site's own code gets no
    // access to the computer.
    webPreferences: { partition: 'persist:untitled', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  web.webContents.setAudioMuted(true);
  // Google and Apple sign-in open in a popup. Allow secure pages only, under the same restrictions.
  web.webContents.setWindowOpenHandler(({ url }) => /^https:/.test(url)
    ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: 'persist:untitled', sandbox: true, contextIsolation: true, nodeIntegration: false } } }
    : { action: 'deny' });
  // Reaching /library means the sign-in worked: hide the window and start syncing.
  const landed = (_e, url) => {
    const u = new URL(url);
    if (web && web.isVisible() && u.origin === ORIGIN && /^\/library/.test(u.pathname)) { web.hide(); setTimeout(startSync, 1500); }
  };
  // The site changes pages in two ways, so listen for both.
  web.webContents.on('did-navigate', landed);
  web.webContents.on('did-navigate-in-page', landed);
  web.on('closed', () => { web = null; webReady = null; });
  return web;
}
// Close the hidden window a minute after it was last needed, to give its memory back.
function releaseSite() {
  clearTimeout(webTimer);
  webTimer = setTimeout(() => { if (web && !web.isDestroyed() && !web.isVisible() && !lib.running) web.destroy(); }, 60000);
}
// Load the library page once and share that promise, so parallel requests do not reload it.
function loadSite() {
  if (!webReady) webReady = siteWindow().loadURL(ORIGIN + '/library')
    // ERR_ABORTED only means the site redirected itself, which is normal.
    .catch(e => { if (e.code !== 'ERR_ABORTED') { webReady = null; throw new Error("Couldn't reach [untitled]. Check your connection."); } })
    // Give the page a moment to restore the sign-in before the first request.
    .then(() => new Promise(r => setTimeout(r, TEST ? 50 : 2500)));
  return webReady;
}
// Make a request from inside the site's own page, so it carries the user's sign-in. No password or token is read here.
async function api(p, retried) {
  clearTimeout(webTimer); await loadSite();
  // JSON.stringify quotes the address safely, so it cannot run as code.
  const r = await web.webContents.executeJavaScript(`fetch(${JSON.stringify(p)}, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) })
    .then(async r => ({ status: r.status, redirect: r.headers.get('x-remix-redirect'), body: await r.text() }))
    .catch(e => ({ status: 0, body: String(e) }))`);
  // A stale sign-in is refreshed by the site itself when its page reloads.
  if ((r.status === 401 || r.status === 204 || r.status === 0) && !retried) {
    if (!web.isVisible()) { webReady = null; }
    return api(p, true);
  }
  if (r.status === 0) throw new Error("Couldn't reach [untitled]. Check your connection.");
  releaseSite();
  return r;
}
// Start a sync, or join the one already running.
async function startSync() {
  const st = await lib.sync();
  releaseSite();
  return st;
}

// File types to report to the player. Covers are saved as .img whatever their real format.
const MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', img: 'image/jpeg' };
// The user's own background. A copy is kept with the app's settings, so moving or deleting the original changes nothing.
// trial: a file that was just picked, until the player window has shown that it opens.
const BACK = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm' };
const backDir = () => path.join(app.getPath('userData'), 'background'), extOf = f => path.extname(f).slice(1).toLowerCase();
let trial = null;
// Delete every copy except one. A file that is still open is left for next time.
function sweepBack(keep) { try { for (const f of fs.readdirSync(backDir())) if (f !== keep) try { fs.rmSync(path.join(backDir(), f)); } catch {} } catch {} }
async function background(what, name) {
  if (what === 'pick') {
    const list = kind => Object.keys(BACK).filter(e => !kind || BACK[e].startsWith(kind));
    const r = TEST && process.env.OFFCUTS_TEST_PICK ? { filePaths: [fs.readFileSync(process.env.OFFCUTS_TEST_PICK, 'utf8').trim()] } : await dialog.showOpenDialog(win, { title: 'Choose a background', properties: ['openFile'], filters: [{ name: 'Images, GIFs and videos', extensions: list() }] });
    const from = !r.canceled && r.filePaths[0]; if (!from) return {};
    if (!BACK[extOf(from)]) return { error: 'Choose an image, a GIF or a video.' };
    if (fs.statSync(from).size > 300 * 1048576) return { error: 'That file is over 300 MB. Choose a smaller one.' };
    trial = `${Date.now()}.${extOf(from)}`;
    try { fs.mkdirSync(backDir(), { recursive: true }); await fs.promises.copyFile(from, path.join(backDir(), trial)); } catch (e) { log(`background: ${e.message}`); trial = null; return { error: "That file couldn't be copied." }; }
    return { name: trial, video: BACK[extOf(from)].startsWith('video') };
  }
  if (what === 'keep' && name && name === trial) { settings.background = trial; trial = null; saveSettings(); sweepBack(settings.background); }
  if (what === 'drop') { trial = null; sweepBack(settings.background); }
  if (what === 'remove') { settings.background = ''; saveSettings(); sweepBack(''); }
  const b = settings.background; return b && fs.existsSync(path.join(backDir(), b)) ? { name: b, video: (BACK[extOf(b)] || '').startsWith('video') } : {};
}
// Temporary links for stream-only tracks, keyed by project and track.
const streams = new Map();
// Answers every offcuts:// request:
//   offcuts://cover/<project>          a saved cover
//   offcuts://track/<project>/<track>  a saved song
//   offcuts://back/<name>             the user's own background
//   offcuts://stream/<project>/<track> a song that may be played but not saved
async function serve(req) {
  const u = new URL(req.url), [a, b] = u.pathname.slice(1).split('/').map(decodeURIComponent);
  const headers = { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' };
  // Songs and backgrounds are read from this computer, so there is no point in the window keeping old ones in memory. Covers are
  // small and shown again and again, so those may be kept.
  if (u.host !== 'cover') headers['Cache-Control'] = 'no-store';
  if (u.host === 'stream') { // Passed through live, never written to disk.
    const url = streams.get(`${a}/${b}`), range = req.headers.get('range');
    if (!url) return new Response('', { status: 404, headers });
    const r = await session.fromPartition('persist:untitled').fetch(url, { headers: range ? { Range: range } : {}, signal: req.signal });
    // Copy only the headers the player needs for length and seeking.
    for (const h of ['content-type', 'content-length', 'content-range']) if (r.headers.get(h)) headers[h] = r.headers.get(h);
    if (r.status !== 206) delete headers['Accept-Ranges'];
    return new Response(r.body, { status: r.status, headers });
  }
  let rel;
  if (u.host === 'cover') rel = lib.find(a)?.cover;
  // Prefer the playable copy when the original is a format the player cannot open, such as AIFF.
  if (u.host === 'track') { const t = lib.find(a, b); rel = t && (t.play || t.file); }
  // resolve() refuses any path outside the library folder.
  // A background is served only by the exact name in use, so no other file can be asked for.
  const back = u.host === 'back' && a && (a === settings.background || a === trial), file = back ? path.join(backDir(), a) : lib.resolve(rel);
  if (!file || !fs.existsSync(file)) return new Response('', { status: 404, headers });
  const size = fs.statSync(file).size;
  headers['Content-Type'] = (back && BACK[extOf(file)]) || MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
  // Seeking asks for part of a file with a Range header, for example bytes=1000-1999, bytes=1000- or bytes=-500.
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], end); } else start = Math.max(0, size - +m[2]);
    if (start > end) return new Response('', { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(end - start + 1);
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status, headers });
}

// What the player window needs to draw the library. File paths stay in this process.
function view() {
  return {
    root: lib.root, syncedAt: lib.data.syncedAt, state: lastState,
    projects: lib.data.projects.map(p => ({
      slug: p.slug, title: p.title, artist: p.artist, folder: p.folder, color: p.color, gone: !!p.gone, arrived: p.arrived || 0, cover: p.cover ? p.artId : null,
      tracks: p.tracks.map(t => ({ id: t.id, title: t.title, artist: t.artist, version: t.version, versions: t.versions, duration: t.duration, bpm: t.bpm, key: t.key, wave: t.wave,
        saved: !!t.file, canDownload: t.canDownload, error: t.error || '', gone: !!t.gone, fresh: t.fresh || '', freshAt: t.freshAt || 0, added: t.added, rev: t.savedAt || 0, ver: String((t.file ? t.audioId : t.mix) || '') })),
    })),
  };
}

// Lets Windows group the app and its media controls under one name.
app.setAppUserModelId('offcuts.player');
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // A missing or damaged settings file just means defaults.
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch {}
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) settings = {};
  // Colors are handed to Windows, which refuses to open a window with a bad one.
  for (const k of ['bg', 'dim']) if (!/^#[0-9a-f]{6}$/i.test(settings[k])) delete settings[k];
  for (const k of ['root', 'background']) if (typeof settings[k] !== 'string') delete settings[k];
  settings.root = (TEST && process.env.OFFCUTS_TEST_ROOT) || settings.root || path.join(app.getPath('music'), 'Untitled Library');
  // The site's own session. It may write to the clipboard and nothing else.
  const site = session.fromPartition('persist:untitled');
  site.setPermissionRequestHandler((_w, perm, cb) => cb(['clipboard-sanitized-write'].includes(perm)));
  let lastPhase, lastRead = 0;
  lib = new Library({
    api, log, download: (url, o) => site.fetch(url, o),
    notify: st => {
      lastState = st; send('state', st);
      // Refresh the list as tracks land, without redrawing on every one.
      if (st.phase !== lastPhase || Date.now() - lastRead > 2000) { lastRead = Date.now(); send('library', view()); }
      lastPhase = st.phase;
    },
  });
  lib.allowHttp = !!TEST; lib.origin = ORIGIN;
  // If the chosen folder is gone, such as an unplugged drive, fall back to the Music folder.
  try { lib.open(settings.root); } catch (e) { log(e.message); settings.root = path.join(app.getPath('music'), 'Untitled Library'); lib.open(settings.root); }
  protocol.handle('offcuts', serve);

  // Audio sources for the visuals: only this app's own window may ask, and no picture is ever captured from the screen.
  // Audio input and system sound are allowed. Cameras are not.
  const own = wc => !!win && wc === win.webContents;
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(own(wc) && (perm === 'fullscreen' || perm === 'clipboard-sanitized-write' || perm === 'speaker-selection' || perm === 'display-capture' || (perm === 'media' && !(d.mediaTypes || []).includes('video')))));
  // 'loopback' is Windows' own copy of everything being played. The video half points at this window and is dropped at once.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => cb({ video: win.webContents.mainFrame, audio: 'loopback' }));

  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 560, minHeight: 480, backgroundColor: settings.bg || '#110d09', title: 'Offcuts', icon: path.join(__dirname, 'ui', 'icon.png'),
    // The title bar is hidden, but Windows still draws the minimize, maximize and close buttons in these colors.
    titleBarStyle: 'hidden', titleBarOverlay: { color: settings.bg || '#110d09', symbolColor: settings.dim || '#b59b78', height: 32 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  // The player never leaves its own page or opens other windows.
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => { win = null; lib.cancelled = true; app.quit(); });
  // Tell the player when it can't be seen, so it stops drawing moving backgrounds.
  win.on('minimize', () => send('shown', false)); for (const e of ['restore', 'show', 'focus', 'maximize']) win.on(e, () => send('shown', true));
  // Only the player window may use these commands.
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!win || e.sender !== win.webContents) throw new Error('blocked'); return fn(...a); });
  // Commands the player can call. Each one matches a name in preload.js.
  // The first request means the window opened, which is the proof that a fresh update works.
  let news = null;
  handle('library', () => { news ||= update.confirm(); return view(); });
  handle('sync', () => { startSync(); });
  // A new song was played, or everything was marked as heard.
  handle('heard', (slug, id) => { try { lib.heard(slug, id); } catch (e) { log(`heard: ${e.message}`); } });
  handle('stop', () => { lib.cancelled = true; });
  handle('signin', async () => {
    // Marking the site as ready stops a background sync from reloading the page during sign-in.
    const w = siteWindow(); webReady = Promise.resolve();
    w.show(); w.focus();
    await w.loadURL(ORIGIN + '/sign-in').catch(() => {});
  });
  handle('signout', async () => {
    // Let the current sync stop cleanly, then clear the saved sign-in. Downloaded music is kept.
    lib.cancelled = true; if (lib.running) await lib.running;
    if (web && !web.isDestroyed()) web.destroy();
    await site.clearStorageData();
    lastState = { phase: 'signedout', message: '' }; send('state', lastState);
  });
  // Get a temporary link for a stream-only track, and hand the player an offcuts:// address in its place.
  handle('stream', async (slug, id) => { const t = lib.find(slug, id); const url = await lib.signed(t.fallback || t.src, false); releaseSite(); streams.set(`${slug}/${id}`, url); return `offcuts://stream/${encodeURIComponent(slug)}/${encodeURIComponent(id)}?v=${Date.now()}`; });
  // Show one file in Explorer, or open the library folder when no track is given.
  handle('reveal', (slug, id) => { const t = slug && lib.find(slug, id); const f = t && lib.resolve(t.file); if (f && fs.existsSync(f)) shell.showItemInFolder(f); else shell.openPath(lib.root); });
  handle('chooseFolder', async () => {
    if (lib.running) return { error: 'Stop the sync before changing folders.' };
    const r = await dialog.showOpenDialog(win, { title: 'Choose where the library is saved', defaultPath: lib.root, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return {};
    // Try the new folder first, and go back to the old one if it cannot be used.
    const before = lib.root;
    try { lib.open(r.filePaths[0]); } catch { lib.open(before); return { error: "That folder can't be written to." }; }
    settings.root = r.filePaths[0]; saveSettings(); send('library', view()); startSync();
    return {};
  });
  handle('background', background);
  // A picture of this window only, for the color dropper. It is never saved.
  handle('snapshot', async () => (await win.webContents.capturePage()).toPNG());
  // Notes: all of them once at the start, then one song at a time when something changes.
  const notes = new Notes(path.join(app.getPath('userData'), 'notes.json'), log);
  handle('notes', () => ({ ...notes.all }));
  handle('saveNotes', (song, list) => notes.set(song, list));
  // Updates: look now, restart into a downloaded one, or open the page with the installer.
  const look = () => update.check((u, o) => net.fetch(u, o));
  update.use(log, () => send('update', update.info()));
  handle('update', () => { const n = news || {}; news = {}; return { ...update.info(), ...n }; });
  handle('checkUpdate', look);
  handle('restart', () => { app.relaunch(); app.quit(); });
  handle('installerPage', () => { if (update.repo) shell.openExternal(`https://github.com/${update.repo}`); });
  // Dragging a row out of the list gives the real file to the other program.
  ipcMain.on('drag', (e, slug, id) => {
    if (!win || e.sender !== win.webContents) return;
    const f = lib.resolve(lib.find(slug, id)?.file);
    if (f && fs.existsSync(f)) e.sender.startDrag({ file: f, icon: nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png')).resize({ width: 48 }) });
  });
  // Discord status. The player reports what it is playing, and the title is looked up here so that only
  // songs from the library are ever shown.
  let playing = {};
  const presence = new Presence({ log, notify: s => send('discord', s) });
  const showPresence = () => {
    const t = playing.id && lib.find(playing.slug, playing.id), p = t && lib.find(playing.slug);
    // Move the position forward by the time since the last report, so Discord's time bar stays correct.
    presence.update(activity({ mode: settings.discordMode, title: t?.title, artist: t && (t.artist || p.artist), playing: !!t && playing.playing, position: playing.position + (Date.now() - playing.at) / 1000, duration: playing.duration }));
  };
  const applyDiscord = () => { presence.configure(settings.discordId || '', !!settings.discordId && settings.discordMode !== 'off'); showPresence(); };
  settings.discordMode ||= 'song';
  handle('discord', () => ({ id: settings.discordId || '', mode: settings.discordMode, state: presence.state, user: presence.user }));
  handle('setDiscord', (id, mode) => {
    id = String(id).trim(); if (id && !/^\d{17,20}$/.test(id)) return { error: 'An application ID is 17 to 20 digits. Copy it from the General Information page.' };
    if (!['song', 'app', 'off'].includes(mode)) return { error: 'Choose what to show.' };
    if (id === presence.id && presence.state === 'badid') presence.id = null; // Lets a corrected application be tried again.
    settings.discordId = id; settings.discordMode = mode; saveSettings(); applyDiscord(); return {};
  });
  // Opens in the normal browser. The address is fixed, so the page cannot be sent anywhere else.
  handle('discordPortal', () => shell.openExternal('https://discord.com/developers/applications'));
  ipcMain.on('chrome', (e, color, symbolColor, clear) => { // Keeps the window buttons in the chosen color.
    // Accept only plain hex colors.
    if (!win || e.sender !== win.webContents || ![color, symbolColor].every(c => /^#[0-9a-f]{6}$/i.test(c))) return;
    win.setBackgroundColor(color); try { win.setTitleBarOverlay({ color: clear === true ? '#00000000' : color, symbolColor, height: 32 }); } catch {}
    // Remember the color so the next launch opens in it without a flash.
    if (settings.bg !== color) { settings.bg = color; settings.dim = symbolColor; saveSettings(); }
  });
  ipcMain.on('playing', (e, v) => {
    if (!win || e.sender !== win.webContents || !v) return;
    playing = { slug: String(v.slug || ''), id: String(v.id || ''), playing: !!v.playing, position: +v.position || 0, duration: +v.duration || 0, at: Date.now() }; showPresence();
  });
  applyDiscord();
  // Sync at launch, then every 15 minutes while nothing else is going on.
  startSync();
  // Look for updates shortly after launch, then every four hours.
  if (update.enabled) { setTimeout(look, 8000); setInterval(look, 4 * 60 * 60 * 1000); }
  setInterval(() => { if (!lib.running && lastState.phase === 'idle') startSync(); }, 15 * 60 * 1000);
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
// Everything is closed now, so a downloaded update can take over. If this fails, boot.js tries again at the next start.
app.on('will-quit', () => { if (update.enabled) try { update.swap(); } catch (e) { log(`update: ${e.message}`); } });
