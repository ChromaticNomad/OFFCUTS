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
try { matchHex = JSON.parse(localStorage.getItem('match')); } catch {}
// Find the color that best represents a cover.
function coverColor(img) {
  // Shrink the picture to 48 by 48, which is enough to judge color and quick to read.
  const g = new OffscreenCanvas(48, 48).getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 48, 48);
  // Sort the pixels into 24 groups around the color wheel.
  const d = g.getImageData(0, 0, 48, 48).data, hues = Array.from({ length: 24 }, () => ({ w: 0, c: [0, 0, 0] })); let total = 0;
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
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => { let hex = 'none'; try { hex = coverColor(img); } catch {} matchSeen.set(key, hex); done(hex); }; img.onerror = () => { done(plain); if (matchKey === key) matchKey = ''; };
  img.src = url;
}
// Load the saved choice.
try { themeName = JSON.parse(localStorage.getItem('theme')) || 'Sepia'; ownHex = JSON.parse(localStorage.getItem('own')) || ownHex; } catch {}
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
// The color picker. Moving it applies the color right away.
document.getElementById('own').value = ownHex;
document.getElementById('own').oninput = e => { ownHex = e.target.value; setTheme('Custom'); };
setTheme(themeName);
