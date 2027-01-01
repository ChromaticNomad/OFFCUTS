// Offcuts, notes on disk.
// Notes can't be downloaded again, so they get their own file, with a copy of the one before in case it is ever damaged.
// They stay on this computer.
const fs = require('fs'), { renameSure } = require('./sync');
class Notes {
  constructor(file, log) { this.file = file; this.log = log; this.all = this.read(file) || this.read(file + '.bak') || {}; }
  read(f) { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { if (e.code !== 'ENOENT') this.log(`notes: ${e.message}`); return null; } }
  // Replace the notes of one song. at: seconds into the song, or null for the song as a whole. ver: which mix it was about.
  set(song, list) {
    if (typeof song !== 'string' || song.length > 300 || !Array.isArray(list)) throw new Error('bad note');
    const clean = list.slice(0, 500).map(n => ({ at: Number.isFinite(n.at) ? Math.max(0, Math.round(n.at * 10) / 10) : null, text: String(n.text).trim().slice(0, 500), ver: String(n.ver || '').slice(0, 100), made: Number(n.made) || Date.now() })).filter(n => n.text);
    const all = Object.assign(Object.create(null), this.all); if (clean.length) all[song] = clean; else delete all[song];
    // Write a new file first and then swap it in, so a crash can't leave half a file.
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(all, null, 1)); if (this.read(this.file)) fs.copyFileSync(this.file, this.file + '.bak'); renameSure(this.file + '.tmp', this.file); this.all = all; return clean;
  }
}
module.exports = { Notes };
