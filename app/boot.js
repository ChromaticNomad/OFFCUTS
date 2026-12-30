// Offcuts, starter.
// Runs before anything else. It puts a downloaded update in place, and goes back to the previous version if a new one won't
// start. Keep this file small and simple, because the safety net depends on it.
const { app } = require('electron');
const update = require('./update');
let going = true;
// Only one copy runs at a time. A second one must not move files the first is using, so it only wakes the first and leaves.
const first = app.requestSingleInstanceLock();
try {
  if (first && update.enabled) {
    // A new version that failed to open twice is not coming good. Put the old one back.
    if (update.starting() > 2 && update.rollBack()) going = false;
    // An update was downloaded last time but not put in place yet, for example after a power cut.
    else if (update.swap()) going = false;
  }
} catch {}
if (!first) app.quit();
else if (!going) { app.relaunch(); app.exit(); }
else {
  try { require('./main'); }
  catch (e) { if (update.enabled && update.rollBack(e)) { app.relaunch(); app.exit(); } else throw e; }
}
