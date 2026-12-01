// Packaging: the web build, the committed www/ copy, icons, manifest and vendored libraries.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..', '..');
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

module.exports = ({ test }) => {
  test('committed www/ matches the sources (GitHub Pages serves it)', async ({ assert }) => {
    const stale = [];
    for (const item of ['index.html', 'style.css', 'manifest.webmanifest', 'src', 'vendor', 'icons']) {
      const src = path.join(root, item);
      const files = fs.statSync(src).isDirectory() ? walk(src) : [src];
      for (const f of files) {
        const w = path.join(root, 'www', path.relative(root, f));
        if (!fs.existsSync(w)) stale.push(`missing: www/${path.relative(root, f)}`);
        else if (hash(f) !== hash(w)) stale.push(`out of date: www/${path.relative(root, f)}`);
      }
    }
    assert.deepEqual(stale, [], 'run `npm run build:web`:\n' + stale.join('\n'));
  });

  test('build:web produces a complete bundle', async ({ assert }) => {
    const out = execFileSync(process.execPath, [path.join(root, 'tools', 'build-web.js')], { encoding: 'utf8' });
    assert.match(out, /www\/ ready/);
    for (const f of ['index.html', 'style.css', 'manifest.webmanifest', 'src/main.js', 'vendor/three/three.module.js', 'vendor/peerjs/peerjs.min.js', 'icons/icon-512.png']) {
      assert.ok(fs.existsSync(path.join(root, 'www', f)), 'www/' + f + ' missing');
    }
  });

  test('manifest, icons and index.html reference only files that exist', async ({ assert }) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.orientation, 'landscape');
    for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, icon.src)), icon.src + ' missing');
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    for (const [, ref] of html.matchAll(/(?:href|src)="([^"#?:]+)"/g)) assert.ok(fs.existsSync(path.join(root, ref)), `index.html references missing ${ref}`);
    for (const [, ref] of html.matchAll(/"(\.\/vendor\/[^"]+\.js)"/g)) assert.ok(fs.existsSync(path.join(root, ref)), `import map references missing ${ref}`);
  });

  test('every src module loads in the browser without errors', async ({ openGame, assert, noErrors }) => {
    const page = await openGame();
    const failed = await page.evaluate(async (mods) => {
      const bad = [];
      for (const m of mods) { try { await import('/src/' + m); } catch (e) { bad.push(`${m}: ${e.message}`); } }
      return bad;
    }, fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')));
    assert.deepEqual(failed, []);
    noErrors(page);
  });
};
