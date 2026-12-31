// Offcuts, bridge.
// The player window has no direct access to the computer. These named functions are the only things it can ask for,
// and main.js checks each request.
const { contextBridge, ipcRenderer } = require('electron');
// call: ask main.js to do something and wait for the answer.
const call = ch => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('offcuts', {
  // Library and account
  library: call('library'), sync: call('sync'), stop: call('stop'), signin: call('signin'), signout: call('signout'),
  // New music: mark a song, a project or everything as heard
  heard: call('heard'),
  // Playing and showing files
  stream: call('stream'), reveal: call('reveal'), chooseFolder: call('chooseFolder'),
  // Discord settings
  discord: call('discord'), setDiscord: call('setDiscord'), discordPortal: call('discordPortal'),
  // What is playing now, and changes to the Discord connection
  playing: v => ipcRenderer.send('playing', v), onDiscord: fn => ipcRenderer.on('discord', (_e, v) => fn(v)),
  // Match the window buttons to the chosen color
  chrome: (color, symbol, clear) => ipcRenderer.send('chrome', color, symbol, clear),
  // Updates
  update: call('update'), checkUpdate: call('checkUpdate'), restart: call('restart'), installerPage: call('installerPage'), onUpdate: fn => ipcRenderer.on('update', (_e, v) => fn(v)),
  // The user's own background: read it, pick a file, then keep or drop it, or remove it
  background: call('background'),
  // The window was minimized (false) or brought back (true)
  onShown: fn => ipcRenderer.on('shown', (_e, v) => fn(v)),
  // A picture of the player window, for the color dropper
  snapshot: call('snapshot'),
  // Notes on songs
  notes: call('notes'), saveNotes: call('saveNotes'),
  // Drag a saved song into another program
  drag: (slug, id) => ipcRenderer.send('drag', slug, id),
  // Updates that main.js sends without being asked
  onState: fn => ipcRenderer.on('state', (_e, v) => fn(v)),
  onLibrary: fn => ipcRenderer.on('library', (_e, v) => fn(v)),
});
