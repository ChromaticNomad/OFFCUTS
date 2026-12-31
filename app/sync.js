// Offcuts, library sync.
// Reads the signed-in [untitled] library and mirrors downloadable tracks to disk.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

// PLAYABLE: formats the player can open directly. AUDIO: every format accepted as music.
const PLAYABLE = new Set(['mp3', 'wav', 'flac', 'm4a', 'mp4', 'aac', 'ogg', 'opus', 'webm']);
const AUDIO = new Set([...PLAYABLE, 'aif', 'aiff', 'aifc', 'alac', 'caf', 'wma']);
// Projects without their own artwork show one of [untitled]'s built-in gradients.
// Each entry is the picture's file code on the site, then its main color, used if the picture cannot be fetched.
const GRADIENTS = {
  'gradient-1': ['C7wnmIJX', '#f289de'], 'gradient-2': ['DbXpBqFr', '#b22bda'], 'gradient-3': ['Byl-wsEZ', '#7ba2d8'], 'gradient-4': ['D9q9_zZq', '#f9ae75'], 'gradient-5': ['D9ngJASl', '#c9c1d8'],
  'gradient-6': ['BRim5_py', '#21ce8b'], 'gradient-7': ['DARgxYUH', '#c7b086'], 'gradient-8': ['DGD6tXWp', '#dfd3a9'], 'gradient-9': ['CQa3fbJc', '#fe761b'], 'gradient-10': ['B6zX3qr9', '#757cda'],
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Turn a title into a name Windows accepts: no reserved characters, no trailing dots, and no reserved names like CON.
function safeName(name) {
  const s = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 100).replace(/[. ]+$/g, '') || 'untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? '_' + s : s;
}
// The file extension in a web address, without the dot.
function extOf(url) {
  try { return path.posix.extname(new URL(url).pathname).slice(1).toLowerCase(); } catch { return ''; }
}
// Work out a track's real format, first from its address, then from the type [untitled] reports.
function audioExt(track) {
  const u = extOf(track.audio_url);
  if (AUDIO.has(u)) return u;
  const t = String(track.file_type || '').split('/').pop().replace(/^x-|^\./, '').toLowerCase();
  const m = { mpeg: 'mp3', wave: 'wav' }[t] || t;
  return AUDIO.has(m) ? m : 'mp3';
}
// Split a storage address into its bucket and key, which is what a temporary link is requested with.
function storageParts(url) {
  const m = new URL(url).pathname.match(/^\/storage\/v1\/object\/(?:public\/|sign\/|authenticated\/)?([^/]+)\/(.+)$/);
  return m ? { bucket: decodeURIComponent(m[1]), key: decodeURIComponent(m[2]) } : null;
}
// Items sometimes arrive wrapped as { project: {...} }.
const unwrap = (item, k) => (item && item[k] && typeof item[k] === 'object' ? item[k] : item);
// Find a list such as 'projects' even if the site nests it a few levels down.
function findList(data, key, depth = 0) {
  if (!data || typeof data !== 'object' || depth > 3) return null;
  if (Array.isArray(data[key])) return data[key];
  for (const k of ['folder', 'data', 'library', 'metadata', 'project']) {
    const r = findList(data[k], key, depth + 1);
    if (r) return r;
  }
  return null;
}

// Raised when the site no longer recognises the sign-in, so it can be handled apart from other errors.
class SignedOut extends Error { constructor() { super('Signed out of [untitled]'); this.signedOut = true; } }

// The library: an index file plus the music folders, and everything that keeps them up to date.
class Library {
  // api(path) -> { status, body, redirect }; download(url) -> fetch Response; notify(state)
  constructor({ api, download, notify, log }) {
    Object.assign(this, { api, download, notify: notify || (() => {}), log: log || (() => {}) });
    this.data = { projects: [], syncedAt: null };
    this.running = null;
    this.cancelled = false;
  }
  // Use a folder as the library. The index falls back to its backup if the main copy is damaged.
  open(root) {
    this.root = root;
    this.meta = path.join(root, '.offcuts');
    fs.mkdirSync(this.meta, { recursive: true });
    this.data = { projects: [], syncedAt: null };
    for (const f of ['index.json', 'index.json.bak']) {
      try { this.data = JSON.parse(fs.readFileSync(path.join(this.meta, f), 'utf8')); break; } catch {}
    }
  }
  // Write to a temporary file, then swap it in, so a crash cannot leave half an index.
  save() {
    const f = path.join(this.meta, 'index.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.data));
    try { fs.copyFileSync(f, f + '.bak'); } catch {}
    fs.renameSync(f + '.tmp', f);
  }
  // Every path stored in the index is relative; never let one point outside the library.
  resolve(rel) {
    if (!rel) return null;
    const p = path.resolve(this.root, rel);
    return p.startsWith(path.resolve(this.root) + path.sep) ? p : null;
  }
  // Is this file really there?
  has(rel) { const p = this.resolve(rel); return !!p && fs.existsSync(p); }
  // Look up a project, or one track inside it.
  find(slug, id) {
    const p = this.data.projects.find(x => x.slug === slug);
    return p && (id ? p.tracks.find(t => t.id === id) : p);
  }

  // The user has played a song, or marked it as heard. Without a project, everything is marked.
  heard(slug, id) {
    for (const p of slug ? [this.find(slug)].filter(Boolean) : this.data.projects) {
      for (const t of p.tracks) if (!id || t.id === id) { delete t.fresh; delete t.freshAt; }
      // A new project stops being new once nothing in it is.
      if (!p.tracks.some(t => t.fresh || t.due)) delete p.arrived;
    }
    this.save();
  }

  // Read data from the site. Waits and retries when it is busy, a little longer each time.
  async json(p, tries = 4) {
    for (let i = 0; ; i++) {
      const r = await this.api(p);
      if (r.status === 429 || r.status >= 500) {
        if (i < tries) { await sleep(1500 * 2 ** i); continue; }
        throw new Error(`[untitled] answered ${r.status}`);
      }
      // A 401, a redirect or an empty answer all mean signed out.
      if (r.status === 401 || r.redirect || r.status === 204) throw new SignedOut();
      if (r.status < 200 || r.status >= 300) { const e = new Error(`[untitled] answered ${r.status}`); e.status = r.status; throw e; }
      try { return JSON.parse(r.body); } catch { throw new Error('[untitled] sent a page instead of data'); }
    }
  }
  // List every project in the library, going into folders and the folders inside them.
  async listProjects() {
    const found = new Map(), seen = new Set(); this.missed = 0;
    const visit = async (url, folderName) => {
      const data = await this.json(url);
      const projects = findList(data, 'projects'), folders = findList(data, 'folders');
      // Neither list was found, so the site's format has changed. Log the field names only, never the content.
      if (!projects && !folders) {
        this.log('Unrecognised library data, keys: ' + Object.keys(data || {}).join(', '));
        throw new Error('[untitled] changed how its library loads, so this app needs an update');
      }
      for (const raw of projects || []) {
        const p = unwrap(raw, 'project');
        // A project can appear twice. Keep the first place it was found.
        if (p && p.slug && !found.has(p.slug)) found.set(p.slug, { ...p, folderName });
      }
      for (const raw of folders || []) {
        // A folder's name and link sit in its 'metadata'. Older answers had them directly on the folder.
        const f = unwrap(unwrap(raw, 'folder'), 'metadata');
        // Never skip a folder quietly: count it, so the player can say that something is missing.
        if (!f || !f.slug) { this.missed++; this.log('Folder without a link, keys: ' + Object.keys(f || {}).join(', ')); continue; }
        // Skip folders already visited, so a loop cannot run forever.
        if (seen.has(f.slug)) continue;
        seen.add(f.slug);
        // Nested folders show as 'Outer / Inner'.
        const name = [folderName, f.title || 'untitled folder'].filter(Boolean).join(' / ');
        // One folder that will not open should not stop the rest of the library.
        try { await visit(`/library/folder/${encodeURIComponent(f.slug)}?_data=${encodeURIComponent('routes/library.folder.$folderSlug')}`, name); }
        catch (e) { if (e.signedOut) throw e; this.missed++; this.log(`Folder ${name}: ${e.message}`); }
      }
    };
    await visit(`/library?_data=${encodeURIComponent('routes/library._index')}`, '');
    return [...found.values()];
  }
  // Turn a private address into a temporary link. download is true when saving a file and false when only playing it.
  async signed(url, download) {
    const s = storageParts(url);
    if (!s) return url;
    const q = `durationInSeconds=${download ? 3600 : 10800}&download=${!!download}`;
    const r = await this.json(`/api/storage/buckets/${encodeURIComponent(s.bucket)}/objects/${encodeURIComponent(s.key)}/signedUrl?${q}`);
    // Only secure links are accepted. Plain http is for the test server.
    if (typeof r.url !== 'string' || !r.url.startsWith(this.allowHttp ? 'http' : 'https://')) throw new Error('No download link returned');
    return r.url;
  }
  // Download to a .part file and rename it at the end, so an unfinished download never looks complete.
  async fetchTo(getUrl, dest, onBytes) {
    const part = dest + '.part';
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    for (let i = 0; ; i++) {
      try {
        // Ask for a fresh link on every attempt, because an old one may have expired.
        const res = await this.download(await getUrl());
        // Some failures are worth another try. A missing file is not.
        if (!res.ok || !res.body) { const e = new Error(`Download failed (${res.status})`); e.retry = [403, 408, 425, 429].includes(res.status) || res.status >= 500; throw e; }
        let n = 0;
        const src = Readable.fromWeb(res.body);
        src.on('data', c => { n += c.length; onBytes && onBytes(c.length); });
        await pipeline(src, fs.createWriteStream(part));
        // Compare the size with what was promised, to catch downloads that were cut off.
        const want = Number(res.headers.get('content-length')) || 0;
        if (!n || (want && !res.headers.get('content-encoding') && want !== n)) { const e = new Error('Download was cut short'); e.retry = true; throw e; }
        await fsp.rename(part, dest);
        return n;
      } catch (e) {
        await fsp.rm(part, { force: true }).catch(() => {});
        // Give up when signed out, when the drive is full, when a retry cannot help, or after four attempts.
        if (e.signedOut || e.code === 'ENOSPC' || e.retry === false || i >= 3 || this.cancelled) throw e;
        await sleep(1000 * 2 ** i);
      }
    }
  }
  // Find an unused file name, adding 2, 3 and so on. claimed covers names picked by other downloads that are still running.
  freePath(dir, title, ext) {
    const base = safeName(title);
    for (let n = 1; ; n++) {
      const rel = path.join(dir, `${base}${n > 1 ? ` ${n}` : ''}.${ext}`);
      if (!this.claimed.has(rel.toLowerCase()) && !fs.existsSync(path.join(this.root, rel))) { this.claimed.add(rel.toLowerCase()); return rel; }
    }
  }
  // Find an unused folder name for a project, so two projects with one title stay apart.
  projectDir(title, slug) {
    const base = safeName(title), used = new Set(this.data.projects.filter(p => p.slug !== slug && p.dir).map(p => p.dir.toLowerCase()));
    for (let n = 1; ; n++) { const d = n > 1 ? `${base} ${n}` : base; if (!used.has(d.toLowerCase())) return d; }
  }

  // Start a sync. If one is running, return that one instead of starting another.
  sync() {
    if (!this.running) {
      this.cancelled = false;
      this.running = this.run().finally(() => { this.running = null; });
    }
    return this.running;
  }
  // One full sync: list the projects, read each one, then download what is new or changed.
  async run() {
    // Progress shown in the player.
    const st = { phase: 'reading', done: 0, total: 0, bytes: 0, failed: 0, fresh: 0, message: '' };
    const tell = () => this.notify({ ...st });
    this.claimed = new Set();
    tell();
    try {
      const remote = await this.listProjects();
      const live = new Set(remote.map(p => p.slug));
      const jobs = [];
      let read = 0, unread = 0;
      // Read three projects at a time. If one fails, the others still continue.
      await pool(remote, 3, async (rp, order) => {
        if (this.cancelled) return;
        let full;
        try { full = await this.json(`/project?slug=${encodeURIComponent(rp.slug)}&tracks=true`); }
        catch (e) { if (e.signedOut) throw e; unread++; this.log(`${rp.title}: ${e.message}`); return; }
        this.mergeProject(rp, full, order, jobs);
        st.read = ++read; st.projects = remote.length; tell();
      });
      // Projects that left the online library are marked and moved to the end. Nothing is deleted.
      // If a folder could not be opened, its projects are only out of sight, so leave their mark as it was.
      for (const p of this.data.projects) p.gone = live.has(p.slug) ? false : this.missed ? !!p.gone : true;
      this.data.projects.sort((a, b) => (a.gone - b.gone) || (a.order - b.order));
      this.save();

      st.phase = 'downloading'; st.total = jobs.length; tell();
      let last = 0;
      // Report progress at most four times a second.
      const onBytes = n => { st.bytes += n; if (Date.now() - last > 250) { last = Date.now(); tell(); } };
      // Download three files at a time.
      await pool(jobs, 3, async job => {
        if (this.cancelled) return;
        try { if (await this.downloadTrack(job, onBytes)) st.fresh++; }
        catch (e) {
          // These two would fail for every file, so stop the whole sync.
          if (e.signedOut || e.code === 'ENOSPC') throw e;
          if (!job.optional) st.failed++; // The plain color stands in if a built-in cover moves.
          job.track.error = e.message; this.log(`${job.track.title}: ${e.message}`);
        }
        st.done++;
        // Save after each file, so an interrupted sync picks up where it stopped.
        this.save(); tell();
      });
      if (this.cancelled) { st.phase = 'idle'; st.message = 'Sync stopped'; }
      else {
        this.data.syncedAt = Date.now();
        st.phase = 'idle';
        st.message = st.failed ? `${st.failed} ${st.failed === 1 ? 'track' : 'tracks'} didn't download. Sync again to retry.`
          : this.missed ? `${this.missed} ${this.missed === 1 ? 'folder' : 'folders'} couldn't be opened. Sync again to retry.`
          : unread ? `${unread} ${unread === 1 ? 'project' : 'projects'} couldn't be read. Sync again to retry.` : '';
      }
      this.save();
    // Keep whatever was finished, and explain what went wrong.
    } catch (e) {
      this.log(e.stack || e.message);
      try { this.save(); } catch {}
      st.phase = e.signedOut ? 'signedout' : 'error';
      st.message = e.code === 'ENOSPC' ? 'The drive is full. Free some space, then sync again.' : e.message;
    }
    tell();
    return st;
  }
  // Bring one project's local record up to date, and list the files it still needs.
  mergeProject(rp, full, order, jobs) {
    // Anything that turns up after the first full sync counts as new. The first sync does not, or the whole library would.
    const later = !!this.data.syncedAt;
    const src = { ...rp, ...(full.project || {}) };
    let p = this.data.projects.find(x => x.slug === rp.slug);
    if (!p) { p = { slug: rp.slug, tracks: [] }; if (later) p.arrived = Date.now(); this.data.projects.push(p); }
    // The folder name is chosen once. Renaming a project online does not move files on disk.
    p.dir = p.dir || this.projectDir(src.title || 'untitled project', rp.slug);
    // stock is set when the project uses one of the built-in covers.
    const stock = !src.artwork_id && GRADIENTS[src.default_cover_art];
    // The artwork was removed online and there is no built-in cover, so forget the old one.
    if (!src.artwork_id && !stock) { p.cover = null; p.artId = null; }
    if (stock && p.artId !== src.default_cover_art) p.cover = null;
    Object.assign(p, {
      title: src.title || 'untitled project', artist: src.artist_name || src.username || '', folder: rp.folderName || '',
      color: /^#[0-9a-f]{6}$/i.test(src.artwork_average_color || '') ? src.artwork_average_color : stock ? stock[1] : null,
      modified: src.time_modified || null, order,
    });
    // The project's own artwork is new, changed or missing on disk.
    if (src.artwork_id && (p.artId !== src.artwork_id || !this.has(p.cover))) jobs.push({ kind: 'cover', project: p, track: { title: `${p.title} cover` }, artId: src.artwork_id, url: src.artwork_signed_url || src.artwork_url });
    // optional: if this picture cannot be fetched, the plain color is used and nothing is reported as failed.
    if (stock && !this.has(p.cover)) jobs.push({ kind: 'cover', optional: true, project: p, track: { title: `${p.title} cover` }, artId: src.default_cover_art, url: `${this.origin}/assets/${src.default_cover_art}-${stock[0]}.png` });
    // before: tracks already known. next: the list being built, in the online order.
    const before = new Map(p.tracks.map(t => [t.id, t])), next = [];
    for (const rt of Array.isArray(full.tracks) ? full.tracks : []) {
      if (!rt || !rt.id || !rt.audio_url) continue;
      const t = before.get(rt.id) || { id: rt.id }, known = before.has(rt.id), mixWas = t.mix;
      before.delete(rt.id);
      // Scale the waveform so its loudest point is 100.
      const max = Math.max(1, ...(rt.waveform || []));
      Object.assign(t, {
        title: rt.title || 'untitled', artist: rt.artist_name || '', version: rt.version_title || '', versions: rt.version_count || 1,
        duration: rt.duration || 0, bpm: rt.bpm ? Math.round(rt.bpm) : null,
        // Keys are written the short way, such as F#m.
        key: rt.key && rt.key.base_note ? rt.key.base_note + (/min/i.test(rt.key.mode || '') ? 'm' : '') : '',
        wave: (rt.waveform || []).map(v => Math.round(v / max * 100)), added: rt.time_created || 0,
        canDownload: rt.can_download_track === true, src: rt.audio_url, fallback: rt.audio_fallback_url || '', gone: false,
      });
      // ver changes whenever someone uploads a new version of the track.
      const ver = rt.track_audio_id || rt.audio_url; t.mix = rt.track_audio_id || '';
      const ext = audioExt(rt);
      // due: 'song' or 'version', waiting to be shown as new. A song nobody has played yet stays a new song when it is replaced.
      if (later && !known) t.due = 'song';
      else if (later && mixWas && t.mix && mixWas !== t.mix) t.due = t.fresh === 'song' || t.due === 'song' ? 'song' : 'version';
      const ready = !(t.canDownload && (t.audioId !== ver || !this.has(t.file)));
      // Songs that are saved here are only called new once the file has arrived, so playing one never gives the old version.
      if (ready) announce(t);
      // Download only if the artist allows it, and only if the version is new or the file is missing.
      // needsPlay: also fetch the site's MP3 when the player cannot open the original.
      if (!ready) {
        jobs.push({ kind: 'track', project: p, track: t, ver, ext, needsPlay: (!PLAYABLE.has(ext) || rt.codec === 'alac') && !!t.fallback });
      }
      next.push(t);
    }
    // Tracks removed online stay on disk if they were downloaded.
    for (const t of before.values()) if (t.file) next.push({ ...t, gone: true });
    p.tracks = next;
  }
  // Fetch one cover or one track. Returns true when a song was saved.
  async downloadTrack(job, onBytes) {
    if (job.kind === 'cover') {
      const rel = path.join('.offcuts', 'covers', `${safeName(job.project.slug)}-${safeName(job.artId)}.img`);
      await this.fetchTo(async () => /[?&]token=/.test(job.url) ? job.url : this.signed(job.url, false), path.join(this.root, rel), onBytes);
      job.project.cover = rel; job.project.artId = job.artId;
      return false;
    }
    // old: the previous version of this song, if there is one on disk.
    const { project, track: t, ver, ext } = job;
    const old = t.file && t.audioId !== ver && this.has(t.file) ? t.file : null;
    // Download under a neutral name first, so the current file stays in place until the new one is complete.
    const tmp = path.join('.offcuts', 'incoming', `${safeName(project.slug)}-${safeName(t.id)}.${ext}`);
    const bytes = await this.fetchTo(() => this.signed(t.src, true), path.join(this.root, tmp), onBytes);
    if (job.needsPlay) {
      const rel = path.join('.offcuts', 'play', `${safeName(project.slug)}-${safeName(t.id)}-${safeName(ver).slice(0, 40)}.${extOf(t.fallback) || 'mp3'}`);
      await this.fetchTo(() => this.signed(t.fallback, false), path.join(this.root, rel), onBytes);
      t.play = rel;
    } else t.play = null;
    // Keep the previous version, with its date, in an 'Older versions' folder.
    if (old) {
      const stamp = new Date((await fsp.stat(this.resolve(old))).mtimeMs).toISOString().slice(0, 10);
      const keep = this.freePath(path.join(project.dir, 'Older versions'), `${path.parse(old).name} ${stamp}`, path.extname(old).slice(1));
      await fsp.mkdir(path.dirname(path.join(this.root, keep)), { recursive: true });
      await fsp.rename(this.resolve(old), path.join(this.root, keep));
    }
    // Move the finished file to its proper name and record it.
    const rel = this.freePath(project.dir, t.title, ext);
    await fsp.mkdir(path.dirname(path.join(this.root, rel)), { recursive: true });
    await fsp.rename(path.join(this.root, tmp), path.join(this.root, rel));
    Object.assign(t, { file: rel, audioId: ver, bytes, ext, error: null, savedAt: Date.now() }); announce(t);
    return true;
  }
}
// Mark a song as new, from now until it is played. The player reads fresh and freshAt.
function announce(t) { if (t.due) { t.fresh = t.due; t.freshAt = Date.now(); delete t.due; } }
// Run a job for every item, a few at a time. The first error stops new jobs from starting and is then reported.
async function pool(items, size, fn) {
  let i = 0, failed = null;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length && !failed) { const n = i++; try { await fn(items[n], n); } catch (e) { failed = failed || e; } }
  }));
  if (failed) throw failed;
}
// Library is what the app uses. The helpers are exported for testing.
module.exports = { Library, safeName, audioExt, storageParts };
