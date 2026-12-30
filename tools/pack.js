// Packs the app folder into an update: one compressed file, plus latest.json, which tells installed copies about it.
// Use: node tools/pack.js "What changed, in one sentence"
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const root = path.resolve(process.argv[3] || path.join(__dirname, '..')), appDir = path.join(root, 'app'), out = path.join(root, 'update'), files = {};
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else files[path.relative(appDir, f).split(path.sep).join('/')] = fs.readFileSync(f).toString('base64'); } };
walk(appDir);
const { version } = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
// The installer script is the one place that names the Electron version.
const electron = process.env.PACK_ELECTRON || /\$version\s*=\s*'([\d.]+)'/.exec(fs.readFileSync(path.join(root, 'installer', 'setup.ps1'), 'utf8'))[1];
const data = zlib.gzipSync(JSON.stringify({ version, files }), { level: 9 }); fs.mkdirSync(out, { recursive: true });
// Keep the last few versions only. An app that read latest.json a minute ago can still finish its download.
for (const f of fs.readdirSync(out).filter(f => f.endsWith('.gz')).map(f => [fs.statSync(path.join(out, f)).mtimeMs, f]).sort((a, b) => b[0] - a[0]).slice(3)) fs.rmSync(path.join(out, f[1]));
fs.writeFileSync(path.join(out, `offcuts-${version}.json.gz`), data);
fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify({ version, electron, sha256: crypto.createHash('sha256').update(data).digest('hex'), size: data.length, notes: process.argv[2] || '' }, null, 2) + '\n');
console.log(`Packed ${version}: ${Object.keys(files).length} files, ${Math.round(data.length / 1024)} KB`);
