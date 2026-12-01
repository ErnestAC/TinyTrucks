// Copies the web game into www/ — the folder Capacitor packages into the Android app.
//   node tools/build-web.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
const include = ['index.html', 'style.css', 'manifest.webmanifest', 'src', 'vendor', 'icons'];

// the model editor (editor/) is dev-machine only: it must never be published or packaged
if (include.some((i) => i.startsWith('editor'))) throw new Error('editor/ must not be copied into www/');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const item of include) fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });

const count = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
console.log(`www/ ready (${count(out)} files)`);
