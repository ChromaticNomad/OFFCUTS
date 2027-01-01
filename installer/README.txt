Offcuts: a local player for your [untitled] library

Install or update (close the app first when updating; your music and sign-in are kept)
1. Extract the whole zip.
2. Double-click Install.bat. It downloads the Electron runtime from GitHub, checks it, and adds shortcuts.
3. Sign in to [untitled] in the window the app opens. Your sign-in stays on this computer.

Where things are
- Music: Music\Untitled Library, one folder per project (change it in the three-dot menu)
- App: %LOCALAPPDATA%\Offcuts
- Settings, sign-in and log: %APPDATA%\Offcuts

Keys
Space play or pause, Left and Right skip 5 seconds, Ctrl+Left and Ctrl+Right change track, Ctrl+F search, N add a note.
Color
Click the ring at the bottom left to change the outline color or pick your own. Match follows the cover of the playing song.

Output
Three-dot menu > Deleted songs hides or shows songs and projects removed from [untitled]. Files are kept either way.
Three-dot menu > Output picks the speakers or headphones Offcuts plays through. Other apps are not affected.

Visuals
Press V, or use the three-dot menu. Up and Down change the visualizer, F is full screen, Escape closes.
Right-click Sail, Burn, Reactor, Plume, Shatter, Orbit, Strand, Magnet or Wire body to change how strongly it reacts.
The controls hide when the mouse is still. Some scenes move fast and pulse with the beat.
The visuals pick out the kicks and snares, and harder hits move them more.
Source picks what the visuals listen to: Offcuts, everything on this computer, or a microphone or interface input. Outside audio is only analysed, never recorded.

Analyze
Three-dot menu > Analyze this song. Nothing is measured until you ask, and results are kept on this computer.
Report checks a whole song and says what to look at. Compare puts a project's songs side by side.
Loudness, Spectrum, Width and Pitches follow the sound live, from any Source.
Songs that only stream are measured in memory and not saved.

Discord status
Three-dot menu > Discord status. Needs the Discord desktop app and a free Application ID from discord.com/developers/applications.
It shows song names and artists to anyone who can see your status. Choose "titles hidden" for unreleased music.

Right-click and queue
Right-click a song, a project or the playing title for Play next, Add to queue, Analyze and more. Show file is there for saved songs.
The button beside the playing title opens the queue. Drag songs to reorder them. Songs you add play before the rest of the list.

Drag a saved track out of the list into your DAW.

Uninstall
Close the app, delete the two Offcuts folders above and the shortcuts. Your music folder is separate.

Notes
Press N while a song plays to write a note at that moment. Dots on the waveform mark your notes.
Right-click a song to see its notes, jump to one, or open the list to delete and copy them. Notes stay on this computer.
Hollow dots were written about an older version of the song, so the time may be off.

Updates
Offcuts looks for a new version at launch and every four hours, and installs it when you close the app. "Restart to update" does it right away.
If a new version will not open, Offcuts goes back to the one before it. Music, sign-in and settings are not touched.

Reading the code
Every file in the app folder is commented. Start with main.js (the app itself), boot.js and update.js (starting and updating), then sync.js (downloads), ui\app.js (the player), ui\viz.js (the visuals) with ui\ears.js (hearing the drums), and ui\analyze.js with ui\measure.js (the analysis).

The app never deletes, edits or uploads anything on [untitled].
