// Offcuts, Discord status.
// Sets a "Listening to" status through the Discord desktop app on this computer.
// Talks only to Discord's local pipe. Nothing here uses the network or a Discord login.
const net = require('net');
const path = require('path');
// Discord listens on one of ten numbered pipes. Windows and other systems name them differently.
const pipe = i => process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : path.join(process.env.XDG_RUNTIME_DIR || '/tmp', `discord-ipc-${i}`);
const GAP = 4200; // Discord allows about five updates every 20 seconds.

// Discord wants 2 to 128 characters.
function fit(s) {
  // Split by character, not by byte, so emoji are never cut in half.
  const c = [...String(s || '').replace(/\s+/g, ' ').trim()];
  if (!c.length) return undefined;
  // One character is too short for Discord, so put it in quotes.
  if (c.length === 1) return `"${c[0]}"`;
  let out = c.join(''); while (out.length > 128) { c.pop(); out = c.join('').trimEnd() + '…'; }
  return out;
}

// The connection to Discord. States: off, connecting, on, closed (Discord is not running), badid (wrong Application ID).
class Presence {
  constructor({ notify, log }) { this.notify = notify; this.log = log; this.id = ''; this.on = false; this.want = null; this.state = 'off'; this.sentAt = 0; }
  // Record a new state and tell the settings window, but only when something changed.
  set(state, user) { if (state === this.state && user === this.user) return; this.state = state; this.user = user; this.notify({ state, user }); }
  // Called when the user saves new settings.
  configure(id, on) {
    if (id === this.id && on === this.on) return;
    this.stop(); this.id = id; this.on = on;
    if (on && id) this.connect(); else this.set('off');
  }
  // Drop the connection and cancel anything waiting. Discord clears the status by itself.
  stop() {
    clearTimeout(this.retry); clearTimeout(this.timer); this.timer = null; this.ready = false;
    const s = this.sock; this.sock = null; if (s) { s.removeAllListeners(); s.on('error', () => {}); s.destroy(); }
  }
  // Look for Discord again in 15 seconds.
  again() { clearTimeout(this.retry); if (this.on) { this.retry = setTimeout(() => this.connect(), this.waitMs || 15000); this.retry.unref?.(); } }
  // Try pipes 0 to 9 in turn. i is the one being tried.
  connect(i = 0) {
    if (i === 0) { this.stop(); if (this.state !== 'closed') this.set('connecting'); }
    if (i > 9) { this.set('closed'); return this.again(); }
    const s = net.connect(pipe(i)); let opened = false, buf = Buffer.alloc(0); this.sock = s;
    // Introduce the app with its Application ID.
    s.on('connect', () => { opened = true; this.send(0, { v: 1, client_id: this.id }); });
    s.on('data', d => {
      // Messages can arrive in pieces or stuck together, so collect the bytes and take out whole messages.
      // Each has an 8-byte header: 4 bytes for the type and 4 for the length of the JSON that follows.
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const n = buf.readUInt32LE(4); if (n > 1 << 20) return s.destroy(); if (buf.length < 8 + n) break;
        const op = buf.readUInt32LE(0); let m = {}; try { m = JSON.parse(buf.subarray(8, 8 + n)); } catch {} buf = buf.subarray(8 + n);
        this.receive(op, m); if (this.sock !== s) return;
      }
    });
    s.on('error', () => {});
    // If this pipe never opened, try the next one. If it did, Discord closed, so try again later.
    s.on('close', () => { if (this.sock !== s) return; this.sock = null; this.ready = false; clearTimeout(this.timer); this.timer = null; if (!opened) return this.connect(i + 1); if (this.state !== 'badid') { this.set('closed'); this.again(); } });
  }
  // Pack a message in the same format and send it.
  send(op, body) {
    if (!this.sock) return; const j = Buffer.from(JSON.stringify(body)), h = Buffer.alloc(8);
    h.writeUInt32LE(op, 0); h.writeUInt32LE(j.length, 4); this.sock.write(Buffer.concat([h, j]));
  }
  // Handle one message. Types: 1 is data, 2 is close, 3 is a ping, which must be answered with 4.
  receive(op, m) {
    if (op === 3) return this.send(4, m);
    // Code 4000 means Discord does not know the Application ID, so retrying would not help.
    if (op === 2) { this.log(`Discord closed: ${m.code} ${m.message}`); if (m.code === 4000) this.set('badid'); return this.sock?.destroy(); }
    // READY means connected. Send the current status straight away.
    if (m.evt === 'READY') { this.ready = true; this.set('on', m.data?.user?.global_name || m.data?.user?.username || ''); this.sentAt = 0; this.push(); }
    if (m.evt === 'ERROR') this.log(`Discord: ${m.data?.code} ${m.data?.message}`);
  }
  // Set the status to show. It is sent as soon as Discord allows.
  update(activity) { this.want = activity; this.push(); }
  // Waits a moment so skipping through tracks sends only the last one.
  push() {
    if (!this.ready || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null; if (!this.ready) return; this.sentAt = Date.now();
      // The process id lets Discord remove the status when the app closes.
      this.send(1, { cmd: 'SET_ACTIVITY', nonce: String(this.sentAt), args: { pid: process.pid, activity: this.want } });
    }, Math.max(500, this.sentAt + GAP - Date.now()));
  }
}
// status_display_type picks what follows "Listening to" in the member list: 0 app name, 2 details.
// Build the status itself. type 2 is 'Listening'.
// Without a song, or with titles hidden, only the app is named.
function activity({ mode, title, artist, playing, position, duration, now = Date.now() }) {
  if (mode !== 'song' || !playing || !fit(title)) return { type: 2, status_display_type: 0, details: mode === 'song' && !playing ? 'Nothing playing right now' : 'Playing from their library', instance: false };
  // Discord draws the time bar from the start and end times, in seconds.
  const a = { type: 2, status_display_type: 2, details: fit(title), instance: false }, by = fit(artist), start = Math.floor(now / 1000 - (position || 0));
  if (by) a.state = by;
  a.timestamps = { start }; if (duration > 0) a.timestamps.end = start + Math.round(duration);
  return a;
}
module.exports = { Presence, activity, fit };
