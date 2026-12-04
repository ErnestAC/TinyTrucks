// Demolition derby: arenas, every vehicle on the start list, damage rules, dents, the results flow.
module.exports = ({ test }) => {
  test('every arena builds: a closed ring with an island, no start line, a stand camera', async ({ openGame, assert }) => {
    const page = await openGame();
    const rows = await page.evaluate(async () => {
      const { ARENAS } = await import('/src/derby.js');
      const { Track } = await import('/src/tracks.js');
      return ARENAS.map((def) => {
        const t = new Track(def), g = t.build();
        const c = t.selfCheck();
        let meshes = 0;
        t.sceneryGroup.traverse((o) => { if (o.isMesh) meshes++; });
        g.traverse((o) => o.geometry?.dispose());
        return { id: def.id, lamps: !!t.startLamps, stand: !!t.standCam, scenery: meshes, clear: c.min >= c.needed };
      });
    });
    for (const r of rows) {
      assert.equal(r.lamps, false, `${r.id}: no start lights in an arena`);
      assert.ok(r.stand, `${r.id}: has a driver's stand camera`);
      assert.ok(r.scenery > 5, `${r.id}: scrapyard scenery built`);
      assert.ok(r.clear, `${r.id}: the ring never runs into itself`);
    }
  });

  test('derby start list: every race vehicle and every crawler, spread round the arena', async ({ openGame, assert, noErrors }) => {
    const page = await openGame({ storage: { game: 'derby' } });
    await page.click('#btn-start');
    const r = await page.evaluate(async () => {
      const { VEHICLES } = await import('/src/vehicles.js');
      const { CRAWLERS } = await import('/src/crawlers.js');
      const S = window.__game.S, cars = S.cars;
      let minGap = Infinity;
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) minGap = Math.min(minGap, cars[i].pos.distanceTo(cars[j].pos));
      return { n: cars.length, want: VEHICLES.length + CRAWLERS.length, names: new Set(cars.map((c) => c.spec.name)).size, minGap, damage: cars.every((c) => c.damage?.meshes.length > 0), hp: cars.every((c) => c.hp === 100) };
    });
    assert.equal(r.n, r.want, 'all vehicles in the derby');
    assert.equal(r.names, r.want, 'each vehicle once');
    assert.ok(r.minGap > 2.5, `cars start apart (closest ${r.minGap.toFixed(2)} m)`);
    assert.ok(r.damage, 'every car has a damage model');
    assert.ok(r.hp, 'everyone starts at full health');
    noErrors(page);
  });

  test('damage: side hits hurt more than bumper hits, heavier rams hurt more, wrecks are credited', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async () => {
      const { Derby } = await import('/src/derby.js');
      const car = (yaw, mass) => ({ yaw, mass, halfLen: 1.3, pos: { x: 0, z: 0 }, controls: {}, vel: { x: 0, z: 0 } });
      const front = () => { const a = car(0, 1), b = car(0, 1); new Derby([a, b]).carHit(a, b, 15, 0, 1.2); return 100 - a.hp; };
      const side = () => { const a = car(0, 1), b = car(0, 1); new Derby([a, b]).carHit(a, b, 15, 0.6, 0); return 100 - a.hp; };
      const heavy = () => { const a = car(0, 1), b = car(0, 2); new Derby([a, b]).carHit(a, b, 15, 0.6, 0); return 100 - a.hp; };
      const a = car(0, 1), b = car(0, 1), D = new Derby([a, b]);
      for (let k = 0; k < 40 && !a.wrecked; k++) { D.time += 1; D.carHit(a, b, 20, 0.6, 0); }
      return { front: front(), side: side(), heavy: heavy(), wrecked: a.wrecked, kos: b.kos, over: (D.update(0.01), D.over), winner: D.standings()[0] === b };
    });
    assert.ok(r.side > r.front * 2, `doors (${r.side.toFixed(1)}) crumple sooner than bumpers (${r.front.toFixed(1)})`);
    assert.ok(r.heavy > r.side, 'a heavier car hits harder');
    assert.ok(r.wrecked && r.kos === 1, 'the wreck is credited to the car that did it');
    assert.ok(r.over && r.winner, 'last one running wins');
  });

  test('dents move the bodywork without tearing it, and repair restores it', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async () => {
      const { DERBY_CARS, buildDerbyModel } = await import('/src/derby.js');
      const { Damage } = await import('/src/damage.js');
      const out = [];
      for (const id of ['touring', 'monster', 'firetruck', 'rig-ridge']) {
        const e = DERBY_CARS.find((x) => x.spec.id === id), m = buildDerbyModel(e, undefined, 7), D = new Damage(m, 1);
        const hl = e.spec.wheelbase / 2 + e.spec.wheelR;
        D.dent(0, e.spec.ride + 0.35, hl, 0, 0, -1, 20);
        D.dent(e.spec.track / 2 + 0.1, e.spec.ride + 0.35, 0, -1, 0, 0, 16);
        // every point that was one point before the dents is still one point (no cracks)
        let moved = 0, torn = 0;
        for (const M of D.meshes) {
          const p = M.mesh.geometry.attributes.position.array, seen = new Map();
          for (let i = 0; i < p.length; i += 3) {
            const key = `${M.base[i].toFixed(5)},${M.base[i + 1].toFixed(5)},${M.base[i + 2].toFixed(5)}`;
            const now = [p[i], p[i + 1], p[i + 2]];
            if (Math.hypot(now[0] - M.base[i], now[1] - M.base[i + 1], now[2] - M.base[i + 2]) > 1e-4) moved++;
            const was = seen.get(key);
            if (!was) seen.set(key, now);
            else if (Math.hypot(was[0] - now[0], was[1] - now[1], was[2] - now[2]) > 1e-4) torn++;
          }
        }
        D.repair();
        let back = 0;
        for (const M of D.meshes) { const p = M.mesh.geometry.attributes.position.array; for (let i = 0; i < p.length; i++) back = Math.max(back, Math.abs(p[i] - M.base[i])); }
        out.push({ id, moved, torn, back });
      }
      return out;
    });
    for (const x of r) {
      assert.ok(x.moved > 100, `${x.id}: the hits dented it (${x.moved} points moved)`);
      assert.equal(x.torn, 0, `${x.id}: no cracks`);
      assert.ok(x.back < 1e-6, `${x.id}: repair restores the body`);
    }
  });

  test('a derby runs to the results: cars get wrecked, the table lists everyone', async ({ openGame, assert, noErrors }) => {
    const page = await openGame({ storage: { game: 'derby' } });
    await page.selectOption('#opt-foes', '7');
    await page.click('#btn-start');
    const r = await page.evaluate(() => {
      const G = window.__game;
      for (let k = 0; k < 240 && G.S.mode === 'race'; k++) G.sim(1, true);
      return { mode: G.S.mode, wrecks: G.S.derby.wrecks.length, rows: document.querySelectorAll('#results-table tr').length, n: G.S.cars.length };
    });
    assert.equal(r.mode, 'results');
    assert.ok(r.wrecks >= 1, 'somebody got wrecked');
    assert.equal(r.rows, r.n + 1, 'every car is in the results');
    noErrors(page);
  }, { timeout: 600000 });
};
