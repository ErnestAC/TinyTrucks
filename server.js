// Zero-dependency static file server: `node server.js` then open http://localhost:8080
// The model editor (editor/) and its save endpoint only answer requests from this machine.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = +process.env.PORT || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const OVERRIDES = path.join(root, 'src', 'model-overrides.js');
// the web copy that GitHub Pages and the Android app are built from: kept in step on every save
const WWW_OVERRIDES = path.join(root, 'www', 'src', 'model-overrides.js');

const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

function saveOverrides(req, res) {
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4e6) req.destroy(); });
  req.on('end', () => {
    let data;
    try { data = JSON.parse(body); } catch { res.writeHead(400); return res.end('bad JSON'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) { res.writeHead(400); return res.end('expected an object'); }
    const src = '// Art edits made with the model editor (editor/, dev machine only), applied when models are built.\n'
      + "// Per vehicle id: parts[`${list}#${index}`] = { m: matrix (16 numbers), c: color, hide: true }\n"
      + "// and added: [{ list, kind, shape: 'box' | 'cyl' | 'sphere' | 'part' (a copy of that list's part #src), src, color, m }].\n"
      + '// A matrix that mirrors (negative determinant) is fine: the faces are turned the right way round.\n'
      + `export default ${JSON.stringify(data, null, 1)};\n`;
    try {
      fs.writeFileSync(OVERRIDES, src);
      const www = fs.existsSync(path.dirname(WWW_OVERRIDES));
      if (www) fs.writeFileSync(WWW_OVERRIDES, src);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, www }));
    } catch (err) { res.writeHead(500); res.end(String(err)); }
  });
}

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  // dev-only model editor: never served to other machines
  if (url.startsWith('/editor') || url.startsWith('/__editor')) {
    if (!isLocal(req)) { res.writeHead(404); return res.end('Not found'); }
    if (url === '/__editor/save' && req.method === 'POST') return saveOverrides(req, res);
  }
  const file = path.normalize(path.join(root, url === '/' ? 'index.html' : url.endsWith('/') ? url + 'index.html' : url));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(port, () => console.log(`Tiny Trucks running at http://localhost:${port}`));
