// Main menu: one screen without scrolling at common sizes, and every way of driving it.
const SIZES = [
  ['desktop 1920x1080', { width: 1920, height: 1080 }],
  ['laptop 1366x768', { width: 1366, height: 768 }],
  ['HD 1280x720', { width: 1280, height: 720 }],
  ['tablet 1024x768', { width: 1024, height: 768 }],
  ['phone landscape 853x384', { width: 853, height: 384 }, true],
  ['small phone landscape 740x360', { width: 740, height: 360 }, true],
  ['phone portrait 384x725', { width: 384, height: 725 }, true],
];

module.exports = ({ test }) => {
  for (const [label, viewport, touch] of SIZES) {
    test(`menu fits on one screen without scrolling — ${label}`, async ({ openGame, assert, noErrors }) => {
      const page = await openGame({ viewport, touch, mobile: touch });
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const menu = document.getElementById('menu');
        const ids = ['btn-start', 'btn-mp', 'car-prev', 'car-next', 'track-prev', 'track-next', 'car-name', 'track-name', 'opt-laps', 'opt-ai', 'opt-diff', 'opt-gfx'];
        const off = [];
        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el) { off.push(id + ' (missing)'); continue; }
          const b = el.getBoundingClientRect();
          if (b.width === 0 || b.top < -1 || b.left < -1 || b.bottom > innerHeight + 1 || b.right > innerWidth + 1) off.push(`${id} at ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
        }
        return { scroll: menu.scrollHeight - menu.clientHeight, page: document.documentElement.scrollHeight - innerHeight, hscroll: document.documentElement.scrollWidth - innerWidth, off };
      });
      assert.ok(r.scroll <= 1, `menu scrolls by ${r.scroll}px`);
      assert.ok(r.page <= 1 && r.hscroll <= 1, `page scrolls (${r.page}px vertical, ${r.hscroll}px horizontal)`);
      assert.deepEqual(r.off, [], 'controls outside the screen: ' + r.off.join(', '));
      noErrors(page);
    });
  }

  test('mouse: arrows and pickers change car and track, start begins a race', async ({ openGame, assert, noErrors }) => {
    const page = await openGame({ viewport: { width: 1280, height: 720 }, storage: { car: 0, track: 0 } });
    const state = () => page.evaluate(() => ({ car: window.__game.S.carIdx, track: window.__game.S.trackIdx, carName: document.getElementById('car-name').textContent, trackName: document.getElementById('track-name').textContent, mode: window.__game.S.mode }));
    await page.click('#car-next'); await page.click('#car-next');
    await page.click('#track-prev');
    const s = await state();
    const G = await page.evaluate(() => ({ nV: window.__game.VEHICLES.length, nT: window.__game.TRACKS.length, v: window.__game.VEHICLES.map((v) => v.name), t: window.__game.TRACKS.map((t) => t.name) }));
    assert.equal(s.car, 2);
    assert.equal(s.track, G.nT - 1, 'track arrow wraps around');
    assert.equal(s.carName, G.v[2]);
    assert.equal(s.trackName, G.t[G.nT - 1]);
    // the showcase car in the 3D preview follows the selection
    assert.equal(await page.evaluate(() => window.__game.S.player.spec.id), await page.evaluate(() => window.__game.VEHICLES[2].id));
    await page.click('#btn-start');
    assert.equal((await state()).mode, 'countdown');
    noErrors(page);
  });

  test('keyboard: arrows move through rows and values, Enter starts', async ({ openGame, assert }) => {
    const page = await openGame({ storage: { car: 0, track: 0 } });
    const S = () => page.evaluate(() => ({ car: window.__game.S.carIdx, track: window.__game.S.trackIdx, row: window.__game.S.menuRow, mode: window.__game.S.mode }));
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight'); // past the paint row
    let s = await S();
    assert.equal(s.car, 2); assert.equal(s.track, 1); assert.equal(s.row, 2);
    await page.keyboard.press('Enter');
    s = await S();
    assert.equal(s.mode, 'countdown');
  });

  test('controller: D-pad and stick navigate every row, A starts, menu option changes apply', async ({ openGame, assert }) => {
    const page = await openGame({ gamepad: true, storage: { car: 0, track: 0 } });
    const r = await page.evaluate(() => {
      const G = window.__game, S = G.S, pad = window.__pad, log = [];
      const press = (i) => { pad.buttons[i] = { pressed: true, value: 1 }; G.inputFrame(); pad.buttons[i] = { pressed: false, value: 0 }; G.inputFrame(); };
      press(15); press(15); press(14);                     // car 0 -> 1
      log.push(['car after →→←', S.carIdx]);
      press(13); press(13); press(15);                     // past the paint row to the track row, 0 -> 1
      log.push(['track after ↓→', S.trackIdx]);
      pad.axes[0] = 1; for (let k = 0; k < 36; k++) G.inputFrame(); pad.axes[0] = 0; G.inputFrame(); // stick held right: auto-repeat
      log.push(['track after stick hold', S.trackIdx]);
      const rows = [];
      for (let k = 0; k < 12; k++) { press(13); rows.push(S.menuRow); }
      log.push(['rows visited', [...new Set(rows)].length]);
      // go to the Graphics row and change it with the D-pad
      while (document.querySelector('#menu .focused')?.id !== 'opt-gfx') press(13);
      const before = document.getElementById('opt-gfx').value;
      press(before === 'high' ? 15 : 14);
      log.push(['graphics changed', document.getElementById('opt-gfx').value !== before]);
      while (document.querySelector('#menu .focused')?.id !== 'btn-start') press(13);
      press(0);
      log.push(['mode after A', S.mode]);
      return Object.fromEntries(log);
    });
    assert.equal(r['car after →→←'], 1);
    assert.equal(r['track after ↓→'], 1);
    assert.ok(r['track after stick hold'] >= 3, 'holding the stick auto-repeats');
    assert.ok(r['rows visited'] >= 7, `only ${r['rows visited']} menu rows reachable`);
    assert.equal(r['graphics changed'], true);
    assert.equal(r['mode after A'], 'countdown');
  });

  test('settings persist across reloads (car, track, laps-independent graphics)', async ({ openGame, assert }) => {
    const page = await openGame({ storage: { car: 0, track: 0 } });
    await page.click('#car-next');
    await page.click('#track-next');
    await page.selectOption('#opt-gfx', 'high');
    await page.click('#btn-start');                 // car/track are saved when a race starts
    await page.reload(); await page.waitForFunction(() => window.__game);
    const s = await page.evaluate(() => ({ car: window.__game.S.carIdx, track: window.__game.S.trackIdx, gfx: document.getElementById('opt-gfx').value }));
    assert.deepEqual(s, { car: 1, track: 1, gfx: 'high' });
  });
};
