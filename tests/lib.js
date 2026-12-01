// Shared helpers for the specs: open the game in a fresh browser context, wait for it to boot,
// collect page errors, and make assertions with readable failure messages.
const assert = require('node:assert/strict');

module.exports = ({ browser, baseURL, peerPort }) => {
  const contexts = [];

  /**
   * Open the game. opts: viewport, storage (localStorage key -> value, without the prefix),
   * query (extra URL query), gamepad (install a virtual standard gamepad at window.__pad).
   */
  async function openGame(opts = {}) {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 960, height: 540 }, deviceScaleFactor: opts.scale || 1, hasTouch: !!opts.touch, isMobile: !!opts.mobile });
    contexts.push(ctx);
    const page = await ctx.newPage();
    page.setDefaultTimeout(300000);
    page.setDefaultNavigationTimeout(300000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const storage = { gfx: 'perf', ...(opts.storage || {}) };
    await page.addInitScript(([storage, pad]) => {
      // seed settings once per tab, so reload tests see what the game itself saved
      if (!sessionStorage.getItem('__seeded')) {
        for (const [k, v] of Object.entries(storage)) localStorage.setItem('tinytrucks.' + k, JSON.stringify(v));
        sessionStorage.setItem('__seeded', '1');
      }
      if (pad) {
        const p = { id: 'Virtual pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
        window.__pad = p;
        navigator.getGamepads = () => [p];
      }
    }, [storage, !!opts.gamepad]);
    await page.goto(baseURL + '/' + (opts.query ? '?' + opts.query : ''));
    await page.waitForFunction(() => window.__game, null, { timeout: 300000 });
    page.errors = errors;
    return page;
  }

  /** Multiplayer pages connect to the local broker with no external STUN/TURN. */
  const mpQuery = () => `peerhost=localhost:${peerPort}&ice=local`;

  function noErrors(page, label = 'page') {
    assert.deepEqual(page.errors, [], `${label} had errors:\n${page.errors.join('\n')}`);
  }

  async function closeAll() {
    while (contexts.length) await contexts.pop().close().catch(() => {});
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, ms, what) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { try { if (await fn()) return; } catch { /* page busy */ } await wait(200); }
    throw new Error('timed out waiting for ' + what);
  }

  return { browser, baseURL, assert, openGame, mpQuery, noErrors, closeAll, wait, until };
};
