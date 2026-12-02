#!/usr/bin/env node
// Tiny Trucks test runner.
//   npm test                 run everything
//   npm test -- vehicles     run spec files whose name contains "vehicles"
//   npm run test:fast        skip the slow tests (those that ask for more than the default 5 min)
//
// Starts the game's static server and a local PeerJS broker (so multiplayer tests run offline),
// launches headless Chromium (playwright-core; `npx playwright-core install chromium` if missing)
// and runs every tests/specs/*.test.js file. Exit code 1 if anything failed.
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const filters = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const fast = process.argv.includes('--fast');
const DEFAULT_TIMEOUT = 300000;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function startStatic(port) {
  const child = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('running')) resolve(); });
    child.on('exit', (code) => reject(new Error('static server exited with ' + code)));
  });
  return child;
}

async function main() {
  const webPort = await freePort(), peerPort = await freePort();
  const web = await startStatic(webPort);
  const { PeerServer } = require('peer');
  const broker = PeerServer({ port: peerPort, path: '/' });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
  const lib = require('./lib')({ browser, baseURL: `http://localhost:${webPort}`, peerPort });

  const files = fs.readdirSync(path.join(__dirname, 'specs')).filter((f) => f.endsWith('.test.js')).sort()
    .filter((f) => !filters.length || filters.some((x) => f.includes(x)));
  const results = [];
  let skipped = 0;
  const t0 = Date.now();
  for (const file of files) {
    const spec = require(path.join(__dirname, 'specs', file));
    const tests = [];
    spec({ test: (name, fn, opts = {}) => tests.push({ name, fn, opts }) });
    console.log(`\n▶ ${file}`);
    for (const t of tests) {
      if (fast && (t.opts.timeout || DEFAULT_TIMEOUT) > DEFAULT_TIMEOUT) { skipped++; console.log(`  - ${t.name} (slow: skipped)`); continue; }
      const start = Date.now();
      try {
        await Promise.race([
          t.fn(lib),
          new Promise((_, rej) => setTimeout(() => rej(new Error(`timed out after ${(t.opts.timeout || DEFAULT_TIMEOUT) / 1000} s`)), t.opts.timeout || DEFAULT_TIMEOUT)),
        ]);
        results.push({ file, name: t.name, ok: true });
        console.log(`  ✔ ${t.name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
      } catch (err) {
        results.push({ file, name: t.name, ok: false, err });
        console.log(`  ✘ ${t.name} (${((Date.now() - start) / 1000).toFixed(1)} s)\n      ${String(err.message || err).split('\n').join('\n      ')}`);
      }
    }
    await lib.closeAll();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s${skipped ? ` (${skipped} slow tests skipped)` : ''}`);
  if (failed.length) console.log('Failed:\n' + failed.map((r) => `  - ${r.file} › ${r.name}`).join('\n'));
  await browser.close();
  web.kill();
  broker._server?.close?.();
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
