/* Outline colors. Each theme is a full set, so text stays readable on its background. */
// Order: background, menus, faint lines, outlines, main text, quieter text, accent.
const THEMES = {
  Sepia: ['#110d09', '#1b1510', '#3b2d1e', '#6f5537', '#f0e2ca', '#b59b78', '#d8a765'],
  Bone: ['#0f0f0f', '#191919', '#343433', '#6a6a68', '#f1f0ec', '#a5a4a0', '#e6e3da'],
  Aqua: ['#080f10', '#0f1a1b', '#173a39', '#1f7f78', '#e6f7f5', '#86b1ae', '#00eed0'],
  Rose: ['#120b0e', '#1d1317', '#432733', '#84495d', '#f7e6eb', '#c094a1', '#ee8fae'],
  Moss: ['#0b0f0a', '#141a12', '#2c3823', '#566b41', '#e8eedf', '#9caf88', '#b3cf7f'],
  Lilac: ['#0f0c15', '#191424', '#332a4b', '#665493', '#efeafa', '#a99bcb', '#bda3ff'],
  Ember: ['#130a07', '#1f120d', '#472418', '#8f452b', '#fae7df', '#c89480', '#ff7d4d'],
  Ice: ['#090d12', '#111820', '#233542', '#48687f', '#eaf3f9', '#93adc0', '#a5d8f7'],
  Paper: ['#efe5d2', '#e6d9c1', '#d3c2a3', '#a58860', '#33261a', '#6e5839', '#96501f'],
};
// Hex color to [red, green, blue], and a mix of two colors where t runs from 0 (all a) to 1 (all b).
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const blend = (a, b, t) => '#' + rgbOf(a).map((v, i) => Math.round(v + (rgbOf(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
// Build a full theme from one color. Backgrounds take only a hint of it, lines more, and the accent all of it.
function ownTheme(hex) {
  // How bright a color looks to the eye, from 0 to 1.
  const lum = h => { const c = rgbOf(h); return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; };
  let hot = hex; for (let i = 0; i < 40 && lum(hot) < 0.5; i++) hot = blend(hot, '#ffffff', 0.06); // Dark picks are lifted until they show up.
  return [blend('#0c0b0b', hot, .035), blend('#0f0e0e', hot, .085), blend('#121111', hot, .24), blend('#141313', hot, .47), blend('#ffffff', hot, .12), blend('#a8a6a4', hot, .3), hot];
}
// ownHex: the user's own color.
let themeName = 'Sepia', ownHex = '#d8a765';
/* Match: takes the strongest color in the cover of the playing song, or of the open project when nothing is playing. */
// matchHex: the color in use. matchKey: the cover it came from. matchSeen: covers already worked out.
let matchHex = null, matchKey = '', matchSeen = new Map();
// Start with the last color so the app does not open in a different one.
try { matchHex = JSON.parse(localStorage.getItem('match')); } catch {} if (matchHex !== 'none' && !/^#[0-9a-f]{6}$/i.test(matchHex)) matchHex = null;
// Find the color that best represents a cover.
function coverColor(d) {
  // Sort the pixels into 24 groups around the color wheel.
  const hues = Array.from({ length: 24 }, () => ({ w: 0, c: [0, 0, 0] })); let total = 0;
  for (let i = 0; i < d.length; i += 4) {
    // s is how colorful the pixel is. Skip near-grays.
    const c = [d[i], d[i + 1], d[i + 2]], M = Math.max(...c), m = Math.min(...c), s = M - m; if (s < 7) continue;
    // h is the hue, from 0 to 6. More colorful pixels count for more.
    const h = M === c[0] ? ((c[1] - c[2]) / s + 6) % 6 : M === c[1] ? (c[2] - c[0]) / s + 2 : (c[0] - c[1]) / s + 4, w = s / 255, b = hues[Math.floor(h * 4) % 24];
    b.w += w; total += w; c.forEach((v, k) => { b.c[k] += v * w; });
  }
  // Area counts as much as strength: a soft color that fills the cover beats a thin bright edge. Dark, muted covers count too.
  if (total / (d.length / 4) < .008) return 'none'; // Black and white.
  // Judge each group together with its neighbours, since one color often spreads over two or three.
  const near = i => [hues[(i + 23) % 24], hues[i], hues[(i + 1) % 24]], score = i => near(i).reduce((a, b, k) => a + b.w * (k === 1 ? 1 : .6), 0);
  let top = 0; for (let i = 1; i < 24; i++) if (score(i) > score(top)) top = i;
  // Average the winning group and the ones beside it.
  const n = near(top), w = n.reduce((a, b) => a + b.w, 0); return lively([0, 1, 2].map(k => n.reduce((a, b) => a + b.c[k], 0) / w));
}
// Keeps the hue, and makes it bright and strong enough to draw outlines with.
function lively(c) {
  // M: the brightest channel. s: the strength of the color. want: that strength kept within a range that reads well.
  const M = Math.max(...c, 1), s = 1 - Math.min(...c) / M, want = Math.max(.36, Math.min(.82, s * 1.15));
  return '#' + c.map(v => Math.round(228 * (1 - (s ? (1 - v / M) / s : 0) * want)).toString(16).padStart(2, '0')).join('');
}
// Work out the color for a cover and apply it if Match is on. key names the cover, and color is used when there is no picture.
function matchCover(key, url, color) {
  const plain = /^#[0-9a-f]{6}$/i.test(color || '') ? lively(rgbOf(color)) : 'none';
  // The same cover as before needs no work.
  if (key === matchKey) return; matchKey = key;
  // Ignore a slow picture if a different cover has taken its place.
  const done = hex => { if (matchKey !== key || matchHex === hex) return; matchHex = hex; try { localStorage.setItem('match', JSON.stringify(hex)); } catch {} if (themeName === 'Match') setTheme('Match'); };
  if (!url) return done(plain); if (matchSeen.has(key)) return done(matchSeen.get(key));
  // 48 by 48 is enough to judge color, and quick to read.
  pixels(url, 48).then(d => { let hex = 'none'; try { hex = coverColor(d); } catch {} matchSeen.set(key, hex); done(hex); }, () => { done(plain); if (matchKey === key) matchKey = ''; });
}
// The colors of a picture, shrunk to a small square. It is shrunk while it is being opened: drawing a whole picture on a canvas
// makes the browser keep a full-size copy, a few megabytes each time.
async function pixels(url, size) {
  const r = await fetch(url); if (!r.ok) throw new Error('no picture'); const small = await createImageBitmap(await r.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
  const g = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true }); g.drawImage(small, 0, 0); small.close(); return g.getImageData(0, 0, size, size).data;
}
// Load the saved choice.
try { themeName = JSON.parse(localStorage.getItem('theme')) || 'Sepia'; const saved = JSON.parse(localStorage.getItem('own')); if (/^#[0-9a-f]{6}$/i.test(saved)) ownHex = saved; } catch {}
// Apply a theme by name. 'Custom' uses the user's color and 'Match' uses the cover's.
function setTheme(name) {
  if (!['Custom', 'Match'].includes(name) && !THEMES[name]) name = 'Sepia'; themeName = name;
  const [bg, well, soft, line, ink, dim, tint] = name === 'Custom' ? ownTheme(ownHex) : name === 'Match' ? (/^#/.test(matchHex || '') ? ['#0d0d0d', '#161616', ...ownTheme(matchHex).slice(2)] : // The background stays near black; only lines and text take the color.
    THEMES[matchHex ? 'Bone' : 'Sepia']) : THEMES[name], r = document.documentElement;
  // Hand the colors to the stylesheet. --wave, for quiet waveforms, sits between the outline and the quieter text.
  for (const [k, v] of Object.entries({ bg, well, soft, rise: name === 'Match' ? '#262626' : soft, line, ink, dim, tint, wave: blend(line, dim, .5) })) r.style.setProperty('--' + k, v);
  // Paper is the only light theme, so scroll bars and lists switch with it.
  r.style.colorScheme = name === 'Paper' ? 'light' : 'dark';
  try { localStorage.setItem('theme', JSON.stringify(name)); localStorage.setItem('own', JSON.stringify(ownHex)); } catch {}
  document.getElementById('ringName').textContent = name; document.getElementById('ring').setAttribute('aria-label', `Outline color, now ${name}`);
  document.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === name));
  // Recolor the window buttons and redraw the waveforms.
  window.offcuts.chrome(bg, dim, document.body.classList.contains('walled')); window.dispatchEvent(new Event('themechange'));
}
// Build the color menu, one button per theme.
for (const n of ['Match', ...Object.keys(THEMES)]) {
  const b = document.createElement('button'), i = document.createElement('i'); b.className = 'sw'; b.dataset.t = n; if (n === 'Match') { i.className = 'mix'; b.title = 'Follows the cover of the song that is playing'; } else i.style.borderColor = THEMES[n][6]; b.append(i, n); b.onclick = () => setTheme(n);
  document.getElementById('swatches').append(b);
}
/* The user's own color: a picker inside the menu, and a dropper that takes a color from something on the screen. */
(() => {
  const at = id => document.getElementById(id), shades = at('shades'), own = at('own'), hexBox = at('hex');
  // The color as hue (0 to 359), strength and brightness (0 to 1). Kept apart from the hex, because a gray has no hue to read back.
  let h = 0, s = 0, v = 0, waiting = 0;
  const read = hex => { const c = rgbOf(hex).map(x => x / 255), M = Math.max(...c), d = M - Math.min(...c); if (d) h = Math.round(60 * (M === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : M === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4)) % 360; s = M ? d / M : 0; v = M; };
  const write = () => '#' + [5, 3, 1].map(n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join('');
  // Show the color on the controls. The hex box is left alone while someone is typing in it.
  const draw = () => {
    own.firstElementChild.style.background = ownHex; at('hue').value = h; shades.style.setProperty('--hue', `hsl(${h} 100% 50%)`); shades.firstElementChild.style.cssText = `left:${s * 100}%;top:${(1 - v) * 100}%;background:${ownHex}`;
    shades.setAttribute('aria-valuetext', ownHex); if (document.activeElement !== hexBox) hexBox.value = ownHex;
  };
  // Use a color. The whole app is recolored at most once a frame, so dragging stays smooth.
  const use = (hex, keep) => { ownHex = hex; if (!keep) read(hex); draw(); if (!waiting) waiting = requestAnimationFrame(() => { waiting = 0; setTheme('Custom'); }); };
  const mix = () => use(write(), true);
  // Drag anywhere on the square: strength across, brightness up. The pointer may leave the square while dragging.
  const move = e => { const r = shades.getBoundingClientRect(), n = x => Math.max(0, Math.min(1, x)); s = n((e.clientX - r.left) / r.width); v = 1 - n((e.clientY - r.top) / r.height); mix(); };
  shades.onpointerdown = e => { if (e.button) return; shades.setPointerCapture(e.pointerId); move(e); }; shades.onpointermove = e => { if (shades.hasPointerCapture(e.pointerId)) move(e); };
  shades.onkeydown = e => { const d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] }[e.key]; if (!d) return; e.preventDefault(); s = Math.max(0, Math.min(1, s + d[0])); v = Math.max(0, Math.min(1, v + d[1])); mix(); };
  at('hue').oninput = e => { h = +e.target.value; mix(); };
  hexBox.oninput = () => { const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hexBox.value.trim()); if (m) use('#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase()); };
  hexBox.onblur = draw;
  own.onclick = () => { const m = at('mixer'); m.hidden = !m.hidden; own.setAttribute('aria-expanded', !m.hidden); if (!m.hidden && themeName !== 'Custom') use(ownHex); };
  // The dropper. Chromium's own can reach the whole screen, but on some computers it gives up at once. In that case, use ours.
  const system = async () => { const t = performance.now(); try { return hexOf((await new EyeDropper().open()).sRGBHex); } catch { return performance.now() - t > 400 ? '' : null; } }; // '' means that the user cancelled.
  const hexOf = c => /^#/.test(c) ? c.slice(0, 7).toLowerCase() : '#' + c.match(/\d+/g).slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join('');
  // Ours: a still picture of the Offcuts window, with a magnifier that follows the pointer. A click takes the color and Escape cancels.
  async function inside() {
    const shot = await createImageBitmap(new Blob([await window.offcuts.snapshot()], { type: 'image/png' })), box = at('dropBox'), view = box.querySelector('canvas'), lens = at('lens'), g = view.getContext('2d', { willReadFrequently: true }), z = lens.getContext('2d');
    view.width = shot.width; view.height = shot.height; g.drawImage(shot, 0, 0); box.returnValue = ''; lens.hidden = true;
    // The pixel under the pointer, whatever the display scaling.
    const spot = e => [e.clientX / innerWidth * view.width, e.clientY / innerHeight * view.height].map((n, i) => Math.max(0, Math.min([view.width, view.height][i] - 1, Math.floor(n))));
    const under = e => { const d = g.getImageData(...spot(e), 1, 1).data; return '#' + [d[0], d[1], d[2]].map(x => x.toString(16).padStart(2, '0')).join(''); };
    view.onpointermove = e => {
      const [x, y] = spot(e), hex = under(e); lens.hidden = false; z.imageSmoothingEnabled = false; z.fillStyle = '#000'; z.fillRect(0, 0, 110, 110); z.drawImage(view, x - 5, y - 5, 11, 11, 0, 0, 110, 110); z.strokeStyle = '#000'; z.strokeRect(48.5, 48.5, 13, 13); z.strokeStyle = '#fff'; z.strokeRect(49.5, 49.5, 11, 11);
      lens.style.cssText = `left:${e.clientX + (e.clientX > innerWidth - 150 ? -134 : 18)}px;top:${e.clientY + (e.clientY > innerHeight - 150 ? -134 : 18)}px;border-color:${hex}`;
    };
    view.onclick = e => box.close(under(e));
    return new Promise(done => { box.onclose = () => { shot.close(); view.width = view.height = 0; done(box.returnValue); }; box.showModal(); });
  }
  at('dropper').onclick = async () => {
    const menu = at('colors'); let hex = window.EyeDropper ? await system() : null;
    // Put the menu away first, so the colors behind it can be picked too. Two frames make sure that it is gone from the picture.
    if (hex === null) try { menu.hidePopover(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); hex = await inside(); } catch (e) { console.warn('dropper: ' + e.message); }
    if (hex) use(hex); if (!menu.matches(':popover-open')) menu.showPopover();
  };
  read(ownHex); draw();
})();
setTheme(themeName);
