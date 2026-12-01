// Race UI: countdown + start lights, pause/resume, results, cameras, touch layout, graphics modes.
module.exports = ({ test }) => {
  test('countdown drives the start lights: red one by one, green at GO, off after', async ({ openGame, assert }) => {
    const page = await openGame();
    await page.click('#btn-start');
    const lamps = () => page.evaluate(() => window.__game.S.track.startLamps.map((m) => (m.emissiveIntensity ? (m.emissive.g > 0.5 ? 'G' : 'R') : '.')).join(''));
    const seen = [];
    for (const cd of [3.9, 2.9, 1.9, 1.2, 0.4]) { await page.evaluate((cd) => { window.__game.S.countdown = cd; }, cd); await page.waitForTimeout(400); seen.push(await lamps()); }
    await page.evaluate(() => { window.__game.S.countdown = 0.01; });
    await page.waitForFunction(() => window.__game.S.mode === 'race');
    await page.waitForTimeout(300);
    seen.push(await lamps());
    await page.evaluate(() => { window.__game.S.raceTime = 3; });
    await page.waitForTimeout(400);
    seen.push(await lamps());
    assert.equal(seen[0], '.....');
    assert.ok(seen[1].startsWith('R') && seen[4] === 'RRRRR', 'lamps light one by one: ' + seen.join(' '));
    assert.equal(seen[5], 'GGGGG');
    assert.equal(seen[6], '.....');
  });

  test('pause freezes a single-player race and resume continues it', async ({ openGame, assert }) => {
    const page = await openGame();
    await page.click('#btn-start');
    await page.evaluate(() => window.__game.sim(2));
    await page.keyboard.press('Escape');
    const t1 = await page.evaluate(() => ({ mode: window.__game.S.mode, time: window.__game.S.raceTime }));
    await page.waitForTimeout(800);
    const t2 = await page.evaluate(() => window.__game.S.raceTime);
    assert.equal(t1.mode, 'paused');
    assert.equal(t2, t1.time, 'race clock stops while paused');
    await page.click('#pause [data-action=resume]');
    assert.equal(await page.evaluate(() => window.__game.S.mode), 'race');
  });

  test('results list every driver once, in finishing order, and Race again restarts', async ({ openGame, assert }) => {
    const page = await openGame({ storage: { track: 7 } });
    await page.selectOption('#opt-laps', '2');
    await page.click('#btn-start');
    await page.evaluate(() => { for (let k = 0; k < 200 && window.__game.S.mode === 'race'; k++) window.__game.sim(1); });
    await page.waitForFunction(() => window.__game.S.mode === 'results', null, { timeout: 60000 });
    const rows = await page.evaluate(() => [...document.querySelectorAll('#results-table tr')].slice(1).map((tr) => [...tr.children].map((c) => c.textContent)));
    const n = await page.evaluate(() => window.__game.S.cars.length);
    assert.equal(rows.length, n);
    assert.equal(new Set(rows.map((r) => r[1])).size, n, 'each driver appears once');
    const times = rows.filter((r) => r[3] !== 'DNF').map((r) => { const [m, s] = r[3].split(':'); return +m * 60 + +s; });
    assert.deepEqual(times, [...times].sort((a, b) => a - b), 'finishers are in time order');
    await page.click('#results [data-action=restart]');
    assert.equal(await page.evaluate(() => window.__game.S.mode), 'countdown');
  });

  test('camera button cycles through all four cameras', async ({ openGame, assert }) => {
    const page = await openGame();
    await page.click('#btn-start');
    const seen = new Set();
    for (let k = 0; k < 4; k++) { await page.keyboard.press('KeyC'); seen.add(await page.evaluate(() => window.__game.S.camMode)); }
    assert.equal(seen.size, 4);
  });

  test('touch devices get on-screen controls that do not overlap', async ({ openGame, assert }) => {
    for (const viewport of [{ width: 853, height: 384 }, { width: 384, height: 725 }]) {
      const page = await openGame({ viewport, touch: true, mobile: true });
      await page.click('#btn-start');
      const r = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const a = [box('#stick'), box('[data-touch="brake"]'), box('[data-touch="gas"]')];
        const overlap = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
        return { visible: !document.getElementById('touch').classList.contains('hidden'), overlaps: [overlap(a[0], a[1]), overlap(a[0], a[2]), overlap(a[1], a[2])].filter(Boolean).length, inside: a.every((b) => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight) };
      });
      assert.equal(r.visible, true);
      assert.equal(r.overlaps, 0, `touch controls overlap at ${viewport.width}x${viewport.height}`);
      assert.equal(r.inside, true, `touch controls off screen at ${viewport.width}x${viewport.height}`);
    }
  });

  test('Performance graphics mode lowers resolution and shadow size, High restores them', async ({ openGame, assert }) => {
    const page = await openGame({ viewport: { width: 1280, height: 720 }, scale: 2, storage: { gfx: 'high' } });
    const g = () => page.evaluate(() => ({ ratio: window.__game.renderer.getPixelRatio(), shadow: window.__game.S.track.sun.shadow.mapSize.x }));
    assert.deepEqual(await g(), { ratio: 2, shadow: 2048 });
    await page.selectOption('#opt-gfx', 'perf');
    assert.deepEqual(await g(), { ratio: 1.25, shadow: 1024 });
    await page.selectOption('#opt-gfx', 'high');
    assert.deepEqual(await g(), { ratio: 2, shadow: 2048 });
  });
};
