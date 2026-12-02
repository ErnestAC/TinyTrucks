// Vehicle specs and models.
module.exports = ({ test }) => {
  test('vehicle specs are complete, unique and in range', async ({ openGame, assert, noErrors }) => {
    const page = await openGame();
    const problems = await page.evaluate(async () => {
      const { VEHICLES, vehicleStats } = await import('/src/vehicles.js');
      const out = [];
      const ids = new Set();
      for (const v of VEHICLES) {
        if (ids.has(v.id)) out.push(`duplicate id ${v.id}`);
        ids.add(v.id);
        for (const k of ['name', 'kind', 'body', 'color', 'accent', 'rim', 'maxSpeed', 'accel', 'grip', 'steer', 'offroad', 'wheelR', 'wheelW', 'wheelbase', 'track', 'ride']) if (v[k] == null) out.push(`${v.id}: missing ${k}`);
        if (!(v.offroad >= 0 && v.offroad <= 1)) out.push(`${v.id}: offroad ${v.offroad} outside 0..1`);
        if (!['rwd', 'fwd', '4wd'].includes(v.drive)) out.push(`${v.id}: drive '${v.drive}' is not rwd, fwd or 4wd`);
        for (const [k, x] of Object.entries(vehicleStats(v))) if (!(x >= 0 && x <= 1.0001)) out.push(`${v.id}: stat ${k} = ${x.toFixed(2)} outside 0..1`);
      }
      if (VEHICLES.length < 12) out.push(`only ${VEHICLES.length} vehicles`);
      return out;
    });
    assert.deepEqual(problems, []);
    noErrors(page);
  });

  test('every model builds with 4 wheels and a modest draw-call budget', async ({ openGame, assert }) => {
    const page = await openGame();
    const rows = await page.evaluate(async () => {
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      return VEHICLES.map((v) => {
        const m = buildVehicle(v, 0x123456, { number: 42 });
        let meshes = 0; m.root.traverse((o) => { if (o.isMesh) meshes++; });
        return { id: v.id, wheels: m.wheels.length, meshes };
      });
    });
    for (const r of rows) {
      assert.equal(r.wheels, 4, `${r.id} has ${r.wheels} wheels`);
      assert.ok(r.meshes <= 24, `${r.id} uses ${r.meshes} meshes (budget 24)`);
    }
  });

  test('wheels never pass through the bodywork (rest, full lock, roll, pitch, compression)', async ({ openGame, assert }) => {
    const page = await openGame();
    const report = await page.evaluate(async () => {
      const THREE = await import('three');
      const { VEHICLES, buildVehicle } = await import('/src/vehicles.js');
      const { VISUAL } = await import('/src/physics.js');
      const out = [];
      const inv = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3();
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (const spec of VEHICLES) {
        const m = buildVehicle(spec);
        const lock = VISUAL.maxSteer(spec);
        const poses = {
          rest: {}, 'full lock L': { steer: lock }, 'full lock R': { steer: -lock },
          'roll L': { roll: VISUAL.maxRoll }, 'roll R': { roll: -VISUAL.maxRoll },
          'nose down': { pitch: VISUAL.maxPitch }, 'nose up': { pitch: -VISUAL.maxPitch },
          'max compression': { comp: VISUAL.minComp(spec) },
          'lock + roll': { steer: lock, roll: -VISUAL.maxRoll },
        };
        const wheelPivots = new Set(m.wheels.map((w) => w.pivot));
        const meshes = [];
        m.root.traverse((o) => {
          if (!o.isMesh) return;
          for (let x = o; x; x = x.parent) if (wheelPivots.has(x)) return; // wheels themselves
          meshes.push(o);
        });
        for (const [pose, P] of Object.entries(poses)) {
          for (const w of m.wheels) w.pivot.rotation.y = w.front ? P.steer || 0 : 0;
          m.body.rotation.set(P.pitch || 0, 0, P.roll || 0);
          m.body.position.y = spec.ride + (P.comp || 0);
          m.root.updateMatrixWorld(true);
          const wheels = m.wheels.map((w) => ({ w, inv: inv.clone().copy(w.pivot.matrixWorld).invert(), c: new THREE.Vector3().setFromMatrixPosition(w.pivot.matrixWorld) }));
          let hits = 0, worst = null;
          for (const mesh of meshes) {
            const pos = mesh.geometry.attributes.position;
            const idx = mesh.geometry.index;
            const triCount = (idx ? idx.count : pos.count) / 3;
            const vtx = (i, out) => out.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
            for (let t = 0; t < triCount; t++) {
              vtx(t * 3, a); vtx(t * 3 + 1, b); vtx(t * 3 + 2, c);
              const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
              const n = Math.min(60, Math.max(1, Math.ceil(longest / 0.03)));
              for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
                const u = i / n, v = j / n;
                p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
                for (const W of wheels) {
                  const r = W.w.r, half = W.w.w / 2;
                  if (p.distanceToSquared(W.c) > r * r + half * half) continue;
                  q.copy(p).applyMatrix4(W.inv);
                  const radial = Math.hypot(q.y, q.z);
                  // inside the tyre / outer rim (the hub zone is where axles and arms legitimately attach)
                  if (Math.abs(q.x) < half - 0.01 && radial < r - 0.012 && radial > r * 0.45) {
                    hits++;
                    const depth = Math.min(r - radial, half - Math.abs(q.x));
                    if (!worst || depth > worst.depth) worst = { mesh: mesh.name || mesh.material.type, wheel: `${W.w.front ? 'front' : 'rear'} ${W.w.side < 0 ? 'right' : 'left'}`, depth };
                  }
                }
              }
            }
          }
          if (hits) out.push(`${spec.id} [${pose}]: ${hits} sample points inside wheels; worst ${worst.mesh} in ${worst.wheel} wheel, ${(worst.depth * 100).toFixed(1)} cm deep`);
        }
      }
      return out;
    });
    assert.deepEqual(report, [], 'wheel/body intersections:\n' + report.join('\n'));
  }, { timeout: 900000 });
};
