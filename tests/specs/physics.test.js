// Driving physics: full AI races on every track, walls, jumps, surfaces, collisions.
module.exports = ({ test }) => {
  test('AI races on every track stay sane (no NaN, wall escapes, sinking or stuck cars)', async ({ openGame, assert, noErrors }) => {
    const page = await openGame({ viewport: { width: 400, height: 240 } });
    const out = await page.evaluate(async () => {
      const G = window.__game, S = G.S, problems = [];
      for (let t = 0; t < G.TRACKS.length; t++) {
        S.mode = 'menu'; S.trackIdx = t; S.carIdx = t % G.VEHICLES.length;
        document.getElementById('opt-ai').value = '7';
        document.getElementById('opt-laps').value = '2';
        document.getElementById('btn-start').click();
        const tr = S.track, issues = { nan: 0, outside: 0, below: 0 };
        let respawns = 0;
        for (const c of S.cars) { const o = c.respawn.bind(c); c.respawn = () => { respawns++; o(); }; }
        for (let k = 0; k < 4 * 75 && S.mode === 'race' || k === 0; k++) {
          G.sim(0.25);
          for (const c of S.cars) {
            if (![c.pos.x, c.pos.y, c.pos.z, c.vel.x, c.vel.z, c.yaw].every(Number.isFinite)) issues.nan++;
            const p = tr.project(c.pos.x, c.pos.z, c.hint, c.pos.y);
            if (Math.abs(p.lat) > tr.wall + 0.5) issues.outside++;
            if (c.pos.y < p.h - 0.3) issues.below++;
          }
        }
        const minProgress = Math.min(...S.cars.map((c) => c.progress)) / tr.length;
        if (issues.nan || issues.outside || issues.below) problems.push(`${tr.def.name}: ${JSON.stringify(issues)}`);
        if (respawns > 2) problems.push(`${tr.def.name}: AI needed ${respawns} respawns`);
        if (minProgress < 0.8) problems.push(`${tr.def.name}: slowest car only covered ${minProgress.toFixed(2)} laps in ~75 s`);
        document.querySelector('#results [data-action=menu]')?.click();
      }
      return problems;
    });
    assert.deepEqual(out, [], out.join('\n'));
    noErrors(page);
  }, { timeout: 1800000 });

  test('a car driven flat out into a wall stays on the track', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(() => {
      const G = window.__game, S = G.S;
      document.getElementById('opt-ai').value = '0';
      document.getElementById('btn-start').click();
      G.sim(0, false);
      const p = S.player, t = S.track;
      const pt = t.pointAt(50, 0);
      p.placeAt(pt);
      p.yaw = pt.yaw + Math.PI / 2.5; // aim at the left wall
      p.vel.set(Math.sin(p.yaw) * 25, 0, Math.cos(p.yaw) * 25);
      let maxLat = 0;
      for (let k = 0; k < 120; k++) { p.controls.throttle = 1; p.controls.steer = 0; G.sim(1 / 60, false); maxLat = Math.max(maxLat, Math.abs(t.project(p.pos.x, p.pos.z, p.hint).lat)); }
      return { maxLat, wall: t.wall };
    });
    assert.ok(r.maxLat <= r.wall, `car reached lat ${r.maxLat.toFixed(2)} beyond the wall at ${r.wall}`);
  });

  test('kicker ramps launch cars into the air and they land on the surface', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(() => {
      const G = window.__game, S = G.S;
      S.trackIdx = G.TRACKS.findIndex((t) => t.id === 'dustbowl');
      document.getElementById('opt-ai').value = '0';
      document.getElementById('btn-start').click();
      let maxAir = 0, below = 0;
      for (let k = 0; k < 60 * 40 && S.mode === 'race' || k === 0; k++) {
        G.sim(1 / 60);
        maxAir = Math.max(maxAir, S.player.airTime);
        if (S.player.pos.y < S.track.project(S.player.pos.x, S.player.pos.z, S.player.hint).h - 0.05) below++;
      }
      return { maxAir, below };
    });
    assert.ok(r.maxAir > 0.3, `longest jump only ${r.maxAir.toFixed(2)} s`);
    assert.equal(r.below, 0, 'car went below the surface');
  });

  test('surfaces matter: off-road trucks beat road cars in mud, and the reverse on tarmac', async ({ openGame, assert }) => {
    const page = await openGame({ viewport: { width: 320, height: 200 } });
    const lap = (track, car) => page.evaluate(([track, car]) => {
      const G = window.__game, S = G.S;
      S.mode = 'menu'; S.trackIdx = G.TRACKS.findIndex((t) => t.id === track); S.carIdx = G.VEHICLES.findIndex((v) => v.id === car);
      document.getElementById('opt-ai').value = '0'; document.getElementById('opt-laps').value = '2';
      document.getElementById('btn-start').click();
      for (let k = 0; k < 200 && S.mode === 'race' || k === 0; k++) G.sim(1);
      const best = S.player.bestLap;
      document.querySelector('#results [data-action=menu]')?.click();
      return best;
    }, [track, car]);
    const mudTrophy = await lap('planter', 'trophy'), mudF1 = await lap('planter', 'formula');
    const tarmacF1 = await lap('backyard', 'formula'), tarmacCrawler = await lap('backyard', 'crawler');
    assert.ok(mudTrophy < mudF1, `mud: trophy truck ${mudTrophy.toFixed(1)} s vs F1 ${mudF1.toFixed(1)} s`);
    assert.ok(tarmacF1 < tarmacCrawler, `tarmac: F1 ${tarmacF1.toFixed(1)} s vs crawler ${tarmacCrawler.toFixed(1)} s`);
  }, { timeout: 600000 });

  test('car collisions push cars apart and never into the ground', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async () => {
      const { Car, collideCars } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const { TRACKS, Track } = await import('/src/tracks.js');
      const t = new Track(TRACKS.find((d) => d.id === 'dustbowl'));
      const kick = TRACKS.find((d) => d.id === 'dustbowl').features.find((f) => f.type === 'kicker');
      const s = kick.at * t.length + kick.len + 0.5; // just past the lip
      const a = new Car(VEHICLES[0], t, buildVehicle(VEHICLES[0])), b = new Car(VEHICLES[5], t, buildVehicle(VEHICLES[5]));
      a.placeAt(t.pointAt(s, 0)); b.placeAt(t.pointAt(s + 0.8, 0)); // overlapping, monster truck in front
      a.vel.set(0, 0, 0); b.vel.set(-Math.sin(b.yaw) * 15, 0, -Math.cos(b.yaw) * 15); // b reverses into a
      collideCars([a, b]);
      const ga = t.project(a.pos.x, a.pos.z, a.hint).h;
      return { gap: a.pos.distanceTo(b.pos), minGap: a.radius + b.radius, aAbove: a.pos.y >= ga - 1e-6 };
    });
    assert.ok(r.gap >= r.minGap - 0.01, `cars still overlap: ${r.gap.toFixed(2)} < ${r.minGap.toFixed(2)}`);
    assert.ok(r.aAbove, 'collision pushed a car into the ramp');
  });

  test('puddles reduce grip', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async () => {
      const { Car } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const { TRACKS, Track } = await import('/src/tracks.js');
      const t = new Track(TRACKS.find((d) => d.id === 'planter'));
      const [s0] = t.puddles[0];
      const car = new Car(VEHICLES[1], t, buildVehicle(VEHICLES[1]));
      const grip = (s) => { car.placeAt(t.pointAt(s, 0)); car.step(1 / 120); return { surface: car.surface, latMax: car.latMax }; };
      return { dry: grip(s0 - 20), wet: grip(s0 + 4) };
    });
    assert.equal(r.wet.surface, 'puddle');
    assert.ok(r.wet.latMax < r.dry.latMax * 0.8, `puddle grip ${r.wet.latMax} vs dry ${r.dry.latMax}`);
  });
};
