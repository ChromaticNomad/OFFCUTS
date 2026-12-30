// Offcuts, updates.
// New versions are published in a public GitHub repo, named in package.json. The app reads a small note there (latest.json),
// downloads the new files if they are newer, checks them, and swaps them in when the app closes.
// Only the app's own files are replaced. Music, settings and the sign-in are kept elsewhere and never touched.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const pkg = require('./package.json');

// here: the files in use. next: a finished download. old: the previous version. note: remembers an update that is on trial.
const here = __dirname, base = path.dirname(here), next = path.join(base, 'app-next'), part = path.join(base, 'app-part'), old = path.join(base, 'app-old'), broken = path.join(base, 'app-broken'), noteFile = path.join(base, 'update-state.json');
// The test address only works in a development copy, like the ones in main.js.
const testUrl = !app.isPackaged && process.env.OFFCUTS_TEST_UPDATES, repo = /^[\w-]+\/[\w.-]+$/.test(pkg.updates || '') ? pkg.updates : '';
const source = testUrl || (app.isPackaged && repo && `https://raw.githubusercontent.com/${repo}/main/update/`), enabled = !!source;
const LIMIT = 20e6; // No update should be anywhere near this many bytes.

const readNote = () => { try { return JSON.parse(fs.readFileSync(noteFile, 'utf8')) || {}; } catch { return {}; } };
const writeNote = n => fs.writeFileSync(noteFile, JSON.stringify(n));
const wipe = d => fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
const versionOf = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version || ''; } catch { return ''; } };
// Is version a newer than b? Compares the numbers, so 2.10 is newer than 2.9.
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// Rename a folder. Virus scanners can hold a folder for a moment, so try for up to two seconds.
function rename(a, b) { for (let i = 0; ; i++) try { return fs.renameSync(a, b); } catch (e) { if (i >= 9) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } }

// Put a finished download in place. If the second step fails, undo the first, so there is always a working app.
function swap() {
  if (!fs.existsSync(next)) return false;
  const v = versionOf(next); if (!newer(v, pkg.version)) { wipe(next); return false; }
  wipe(old); rename(here, old); try { rename(next, here); } catch (e) { rename(old, here); throw e; }
  const n = readNote(); writeNote({ bad: n.bad, trial: v, from: pkg.version, starts: 0, text: n.text }); return true;
}
// Count how often a new version has been started without opening properly.
function starting() { const n = readNote(); if (n.trial !== pkg.version) return 0; n.starts = (n.starts || 0) + 1; writeNote(n); return n.starts; }
// Go back to the previous version, and remember not to install the broken one again.
function rollBack() {
  const n = readNote(); if (n.trial !== pkg.version || !fs.existsSync(path.join(old, 'package.json'))) return false;
  wipe(broken); rename(here, broken); try { rename(old, here); } catch (e) { rename(broken, here); throw e; }
  writeNote({ bad: pkg.version, failed: true }); return true;
}

let log = () => {}, tell = () => {}, busy = null, told = {};
const info = () => ({ version: pkg.version, enabled, ready: fs.existsSync(next) ? versionOf(next) : '', ...told });
// The window has opened, so this version works. Returns what to tell the user about, once.
function confirm() {
  if (!enabled) return {}; const n = readNote(); let out = {};
  if (n.trial === pkg.version) { out = { updated: pkg.version, text: n.text || '' }; writeNote({}); log(`updated to ${pkg.version}`); }
  else if (n.failed) { out = { failed: n.bad }; writeNote({ bad: n.bad }); log(`version ${n.bad} did not start, went back to ${pkg.version}`); }
  try { wipe(broken); wipe(part); } catch {} return out;
}
// Fetch a file as bytes, giving up if it is too big or takes over a minute.
async function get(fetch, name) {
  const r = await fetch(source + name, { cache: 'no-store', signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${name}: ${r.status}`);
  if (+r.headers.get('content-length') > LIMIT) throw new Error('too big'); const b = Buffer.from(await r.arrayBuffer()); if (b.length > LIMIT) throw new Error('too big'); return b;
}
// Look for a new version and download it. Returns 'current', 'ready', 'installer' or 'failed'.
function check(fetch) {
  if (!enabled) return Promise.resolve('current');
  return busy ||= (async () => {
    const m = JSON.parse(await get(fetch, 'latest.json')), v = String(m.version);
    if (!/^\d+\.\d+\.\d+$/.test(v) || !/^[0-9a-f]{64}$/.test(m.sha256)) throw new Error('latest.json is not valid');
    if (!newer(v, pkg.version) || readNote().bad === v) return 'current'; if (versionOf(next) === v) return 'ready';
    // A new runtime can't be swapped from inside the app, so that needs the installer.
    if (m.electron !== process.versions.electron) { told = { installer: v }; tell(); return 'installer'; }
    const data = await get(fetch, `offcuts-${v}.json.gz`); if (crypto.createHash('sha256').update(data).digest('hex') !== m.sha256) throw new Error('the download is damaged');
    const files = JSON.parse(zlib.gunzipSync(data, { maxOutputLength: LIMIT * 3 })).files;
    // Every file must land inside the app folder, and the ones needed to start must be there.
    for (const f of Object.keys(files)) if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(f)) throw new Error(`unexpected file ${f}`);
    for (const f of ['package.json', 'boot.js', 'main.js', 'update.js', 'ui/index.html']) if (!files[f]) throw new Error(`${f} is missing`);
    wipe(part); for (const [f, b] of Object.entries(files)) { const to = path.join(part, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, Buffer.from(b, 'base64')); }
    if (versionOf(part) !== v) throw new Error('the version does not match');
    // Only a complete download gets the name that will be installed.
    wipe(next); rename(part, next); writeNote({ ...readNote(), text: String(m.notes || '').slice(0, 300) }); told = {}; log(`version ${v} is ready`); tell(); return 'ready';
  })().catch(e => { log(`update check: ${e.message}`); return 'failed'; }).finally(() => { busy = null; });
}
module.exports = { enabled, repo, swap, starting, rollBack, confirm, check, info, newer, use(l, t) { log = l; tell = t; } };
