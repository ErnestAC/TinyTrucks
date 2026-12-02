// Crawler mode: rigs, physics, courses, visual checks (tyres in the ground, wheels in the body),
// whole autopilot runs on every course, and the menu / HUD / results flow.
module.exports = ({ test }) => {
  test('crawler specs are complete, unique and in range', async ({ openGame, assert, noErrors }) => {
    const page = await openGame();
    const problems = await page.evaluate(async () => {
      const { CRAWLERS, crawlerStats } = await import('/src/crawlers.js');
      const { VEHICLES } = await import('/src/vehicles.js');
      const out = [], ids = new Set(VEHICLES.map((v) => v.id));
      for (const v of CRAWLERS) {
        if (ids.has(v.id)) out.push(`duplicate id ${v.id}`);
        ids.add(v.id);
        for (const k of ['name', 'kind', 'body', 'color', 'wheelR', 'wheelW', 'wheelbase', 'track', 'droop', 'bump', 'comY', 'mass', 'maxSpeed', 'motor', 'grip', 'steer', 'hullW', 'hullL', 'belly', 'top']) if (v[k] == null) out.push(`${v.id}: missing ${k}`);
        if (!(v.belly < v.wheelR + 0.3)) out.push(`${v.id}: belly ${v.belly} unreachable`);
        for (const [k, x] of Object.entries(crawlerStats(v))) if (!(x >= 0 && x <= 1.0001)) out.push(`${v.id}: stat ${k} = ${x.toFixed(2)} outside 0..1`);
      }
      if (CRAWLERS.length < 4) out.push(`only ${CRAWLERS.length} rigs`);
      return out;
    });
    assert.deepEqual(problems, []);
    noErrors(page);
  });

  test('crawler models: 4 wheels on 2 articulating axles, stretching links, ghost variant', async ({ openGame, assert }) => {
    const page = await openGame();
    const rows = await page.evaluate(async () => {
      const { CRAWLERS, buildCrawler } = await import('/src/crawlers.js');
      return CRAWLERS.map((v) => {
        const m = buildCrawler(v), g = buildCrawler(v, { ghost: true });
        let meshes = 0; m.root.traverse((o) => { if (o.isMesh) meshes++; });
        const ghostMats = new Set(); g.root.traverse((o) => { if (o.isMesh) ghostMats.add(o.material); });
        // links follow the axle when it moves
        const link = m.root.children.find((o) => o.isMesh && o.geometry.type === 'CylinderGeometry' && o.scale.x < 0.05);
        const len0 = link.scale.y;
        m.axles[0].group.position.y += 0.2; m.axles[1].group.position.y += 0.2; m.update();
        return { id: v.id, wheels: m.wheels.length, axles: m.axles.length, wheelsOnAxles: m.wheels.every((w) => m.axles.some((a) => a.group === w.pivot.parent)), meshes, ghostMats: ghostMats.size, ghostTransparent: [...ghostMats][0].transparent, linkMoved: Math.abs(link.scale.y - len0) > 0.01 };
      });
    });
    for (const r of rows) {
      assert.equal(r.wheels, 4, `${r.id} wheels`);
      assert.equal(r.axles, 2, `${r.id} axles`);
      assert.ok(r.wheelsOnAxles, `${r.id}: wheels ride on the axles`);
      assert.ok(r.meshes <= 60, `${r.id} uses ${r.meshes} meshes`);
      assert.equal(r.ghostMats, 1, `${r.id} ghost uses one material`);
      assert.ok(r.ghostTransparent, `${r.id} ghost is translucent`);
      assert.ok(r.linkMoved, `${r.id}: suspension links stretch with the axle`);
    }
  });

  test('crawler tyres never pass through chassis, body or links (droop, bump, articulation, lock)', async ({ openGame, assert }) => {
    const page = await openGame();
    const report = await page.evaluate(async () => {
      const THREE = await import('three');
      const { CRAWLERS, buildCrawler } = await import('/src/crawlers.js');
      const out = [];
      const inv = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3();
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (const spec of CRAWLERS) {
        const m = buildCrawler(spec);
        const R = spec.wheelR, lo = R - spec.droop, hi = R + spec.bump, mid = R;
        const lock = spec.steer;
        // wheel-centre heights [FL, FR, RL, RR] (L = +x side) and front steer
        const poses = {
          rest: [[mid, mid, mid, mid], 0], 'full droop': [[lo, lo, lo, lo], 0], 'full bump': [[hi, hi, hi, hi], 0],
          'cross-axle flex': [[hi, lo, lo, hi], 0], 'cross-axle flex 2': [[lo, hi, hi, lo], 0],
          'lock L': [[mid, mid, mid, mid], lock], 'lock R': [[mid, mid, mid, mid], -lock],
          'bump + lock': [[hi, hi, hi, hi], lock], 'flex + lock': [[hi, lo, lo, hi], -lock], 'flex 2 + lock': [[lo, hi, hi, lo], lock],
        };
        const wheelPivots = new Set(m.wheels.map((w) => w.pivot));
        const meshes = [];
        m.root.traverse((o) => {
          if (!o.isMesh) return;
          for (let x = o; x; x = x.parent) if (wheelPivots.has(x)) return;
          meshes.push(o);
        });
        for (const [pose, [ys, steer]] of Object.entries(poses)) {
          for (const ax of m.axles) {
            const [yl, yr] = ax.front ? [ys[0], ys[1]] : [ys[2], ys[3]];
            ax.group.position.y = (yl + yr) / 2;
            ax.group.rotation.z = Math.atan2(yl - yr, spec.track);
          }
          for (const w of m.wheels) w.pivot.rotation.y = w.front ? steer : -steer * (spec.rearSteer || 0);
          m.update();
          m.root.updateMatrixWorld(true);
          const wheels = m.wheels.map((w) => ({ w, inv: inv.clone().copy(w.pivot.matrixWorld).invert(), c: new THREE.Vector3().setFromMatrixPosition(w.pivot.matrixWorld) }));
          let hits = 0, worst = null;
          for (const mesh of meshes) {
            const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index;
            const triCount = (idx ? idx.count : pos.count) / 3;
            const vtx = (i, o) => o.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
            for (let t = 0; t < triCount; t++) {
              vtx(t * 3, a); vtx(t * 3 + 1, b); vtx(t * 3 + 2, c);
              const near = wheels.some((W) => Math.min(a.distanceTo(W.c), b.distanceTo(W.c), c.distanceTo(W.c)) < W.w.r * 2.5);
              if (!near) continue;
              const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
              const n = Math.min(60, Math.max(1, Math.ceil(longest / 0.03)));
              for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
                p.copy(a).multiplyScalar(1 - i / n - j / n).addScaledVector(b, i / n).addScaledVector(c, j / n);
                for (const W of wheels) {
                  const r = W.w.r, half = W.w.w / 2;
                  if (p.distanceToSquared(W.c) > r * r + half * half) continue;
                  q.copy(p).applyMatrix4(W.inv);
                  const radial = Math.hypot(q.y, q.z);
                  if (Math.abs(q.x) < half - 0.01 && radial < r - 0.012 && radial > r * 0.45) {
                    hits++;
                    const depth = Math.min(r - radial, half - Math.abs(q.x));
                    if (!worst || depth > worst.depth) worst = { mesh: mesh.name || mesh.geometry.type, wheel: `${W.w.front ? 'front' : 'rear'} ${W.w.side < 0 ? 'right' : 'left'}`, depth };
                  }
                }
              }
            }
          }
          if (hits) out.push(`${spec.id} [${pose}]: ${hits} points inside wheels; worst ${worst.mesh} in ${worst.wheel}, ${(worst.depth * 100).toFixed(1)} cm`);
        }
      }
      return out;
    });
    assert.deepEqual(report, [], 'wheel/body intersections:\n' + report.join('\n'));
  }, { timeout: 900000 });

  test('course terrain chunks only reference vertices they have (else the GPU skips them)', async ({ openGame, assert }) => {
    const page = await openGame();
    const bad = await page.evaluate(async () => {
      const { COURSES, Course } = await import('/src/courses.js');
      const out = [];
      for (const def of COURSES) {
        const g = new Course(def)._terrainMesh();
        g.children.forEach((m, n) => {
          const count = m.geometry.attributes.position.count;
          let max = 0; for (const i of m.geometry.index.array) if (i > max) max = i;
          if (max >= count) out.push(`${def.id} chunk ${n}: index ${max} >= ${count} vertices`);
        });
      }
      return out;
    });
    assert.deepEqual(bad, []);
  });
};
