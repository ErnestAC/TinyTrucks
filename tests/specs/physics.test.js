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

  // A flat (or evenly sloped) open test pad with no walls, for handling measurements.
  const PAD = `(road = 'asphalt', grade = 0) => ({ def: { road }, half: 1e6, wall: 1e7, length: 1e9, puddles: [], inPuddle: () => false,
    project(x, z) { return { i: 0, lat: 0, h: z * grade, dh: grade, s: 1, tx: 0, tz: 1 }; } })`;

  test('handling: rear-drive cars slide under power, 4WD stays planted, and nothing spins under braking', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async (PAD) => {
      const { Car } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const pad = eval(PAD);
      const run = (id, v0, ctl, T) => {
        const v = VEHICLES.find((x) => x.id === id), car = new Car(v, pad(), buildVehicle(v));
        car.placeAt({ x: 0, z: 0, h: 0, yaw: 0 }); car.vel.set(0, 0, v0);
        let slide = 0, spun = false;
        for (let t = 0; t < T; t += 1 / 120) {
          Object.assign(car.controls, { steer: 0, throttle: 0, brake: 0, handbrake: false }, ctl(t));
          car.step(1 / 120);
          slide = Math.max(slide, car.slideR);
          const vR = car.vel.x * -Math.cos(car.yaw) + car.vel.z * Math.sin(car.yaw);
          if (car.speed > 4 && Math.abs(Math.atan2(vR, Math.abs(car.forwardSpeed))) > 1.2) spun = true;
        }
        return { slide, spun, car };
      };
      const power = (id) => run(id, 7, () => ({ steer: 1, throttle: 1 }), 1.5).slide;
      const out = { rwd: power('buggy'), awd: power('touring'), spins: [] };
      for (const v of VEHICLES) if (run(v.id, 25, () => ({ steer: 0.6, brake: 1 }), 1).spun) out.spins.push(v.id);
      // steady cornering reaches most of the car's grip limit without sliding off into a spin
      const c = run('touring', 21, (t) => ({ steer: 1, throttle: 0.6 }), 3);
      out.corner = Math.abs(c.car.yawRate * c.car.speed) / c.car.latMax;
      out.cornerSpun = c.spun;
      return out;
    }, PAD);
    assert.ok(r.rwd > 1, `rear-drive buggy should step out under power (rear slide ${r.rwd.toFixed(2)})`);
    assert.ok(r.awd < 1, `4WD touring car should hold its line (rear slide ${r.awd.toFixed(2)})`);
    assert.deepEqual(r.spins, [], 'cars spun braking into a turn');
    assert.ok(r.corner > 0.8 && !r.cornerSpun, `steady corner used ${(r.corner * 100).toFixed(0)}% of the grip`);
  });

  test('slopes: climbing slows a car and descending speeds it up', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async (PAD) => {
      const { Car } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const pad = eval(PAD);
      const coast = (grade) => {
        const car = new Car(VEHICLES[1], pad('asphalt', grade), buildVehicle(VEHICLES[1]));
        car.placeAt({ x: 0, z: 0, h: 0, yaw: 0 }); car.vel.set(0, 20 * grade, 20);
        for (let k = 0; k < 120; k++) { car.controls.throttle = 0.4; car.step(1 / 120); }
        return car.forwardSpeed;
      };
      return { up: coast(0.2), flat: coast(0), down: coast(-0.2) };
    }, PAD);
    assert.ok(r.up < r.flat - 2, `uphill ${r.up.toFixed(1)} vs flat ${r.flat.toFixed(1)}`);
    assert.ok(r.down > r.flat + 2, `downhill ${r.down.toFixed(1)} vs flat ${r.flat.toFixed(1)}`);
  });

  test('air: braking in the air drops the nose, and a crooked landing costs speed', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async (PAD) => {
      const { Car } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const pad = eval(PAD);
      const jump = (pitch0, ctl) => {
        const car = new Car(VEHICLES[0], pad(), buildVehicle(VEHICLES[0]));
        car.placeAt({ x: 0, z: 0, h: 0, yaw: 0 });
        car.pos.y = 2; car.vel.set(0, 4, 20); car.grounded = false; car.pitch = pitch0; car.airWheel = 20;
        let minPitch = pitch0;
        for (let k = 0; k < 240 && !car.grounded; k++) { Object.assign(car.controls, ctl); car.step(1 / 120); minPitch = Math.min(minPitch, car.pitch); }
        return { speed: car.forwardSpeed, miss: car.landMiss, minPitch };
      };
      return { level: jump(0, { throttle: 0.6 }), noseUp: jump(0.8, {}), brake: jump(0.3, { brake: 1 }) };
    }, PAD);
    assert.ok(r.brake.minPitch < 0, `brake in the air should tip the nose down (lowest pitch ${r.brake.minPitch.toFixed(2)})`);
    assert.ok(r.level.speed > 19, `level landing kept ${r.level.speed.toFixed(1)} of 20 m/s`);
    assert.ok(r.noseUp.speed < r.level.speed - 2, `nose-high landing ${r.noseUp.speed.toFixed(1)} vs level ${r.level.speed.toFixed(1)}`);
  });

  test('mass: heavy trucks need longer to stop than light cars', async ({ openGame, assert }) => {
    const page = await openGame();
    const r = await page.evaluate(async (PAD) => {
      const { Car } = await import('/src/physics.js');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const pad = eval(PAD);
      const stop = (id) => {
        const v = VEHICLES.find((x) => x.id === id), car = new Car(v, pad(), buildVehicle(v));
        car.placeAt({ x: 0, z: 0, h: 0, yaw: 0 }); car.vel.set(0, 0, 25);
        for (let k = 0; k < 600 && car.forwardSpeed > 0.5; k++) { car.controls.brake = 1; car.step(1 / 120); }
        return car.pos.z;
      };
      return { kart: stop('kart'), touring: stop('touring'), firetruck: stop('firetruck') };
    }, PAD);
    assert.ok(r.kart < r.touring && r.touring < r.firetruck, `stopping distances: kart ${r.kart.toFixed(1)}, touring ${r.touring.toFixed(1)}, fire engine ${r.firetruck.toFixed(1)}`);
  });
};
