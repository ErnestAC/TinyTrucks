// Track layouts, barriers, scenery placement and the view from the starting grid — for every track.

// Runs inside the page: builds each track and reports problems for one check.
async function checkTracks(page, check) {
  return page.evaluate(async (check) => {
    const THREE = await import('three');
    const { TRACKS, Track } = await import('/src/tracks.js');
    const { TEX } = await import('/src/textures.js');
    const out = [];
    for (const def of TRACKS) {
      const t = new Track(def);
      if (check === 'layout') {
        const c = t.selfCheck();
        if (!(c.min >= c.needed)) out.push(`${def.name}: track sections ${c.min.toFixed(1)} m apart, need ${c.needed} (samples ${c.at})`);
        if (t.length < 300) out.push(`${def.name}: lap only ${t.length.toFixed(0)} m`);
        for (const k of [def.road, def.vergeTex, def.ground, def.skirt].filter(Boolean)) if (!TEX[k]) out.push(`${def.name}: texture "${k}" missing`);
        continue;
      }
      const group = t.build();
      group.updateMatrixWorld(true);
      if (check === 'barriers') {
        // every barrier must sit outside the drivable corridor (sharp inside corners fold the offset edge)
        let bad = 0, worst = 0;
        for (const p of t.barrierPlaces) {
          const pr = t.project(p.x, p.z, -1, p.y);
          const gap = Math.abs(pr.lat) - t.wall;
          if (gap < 0.25) { bad++; worst = Math.min(worst, gap); }
        }
        if (bad) out.push(`${def.name}: ${bad} barriers intrude into the track (worst ${(-worst).toFixed(2)} m inside the wall)`);
      }
      if (check === 'scenery-off-road') {
        // nothing in the scenery may occupy the road surface (0.1 – 1.2 m above it)
        const boxes = [];
        const bb = new THREE.Box3(), m4 = new THREE.Matrix4();
        t.sceneryGroup.traverse((o) => {
          if (!o.isMesh) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          if (o.isInstancedMesh) {
            for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); boxes.push({ box: bb.clone().copy(o.geometry.boundingBox).applyMatrix4(m4.premultiply(o.matrixWorld)), name: o.geometry.type }); }
          } else boxes.push({ box: bb.clone().copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld), name: o.geometry.type });
        });
        const hits = new Map(), pt = new THREE.Vector3();
        for (let i = 0; i < t.N; i += 2) {
          for (let lat = -t.half; lat <= t.half + 1e-6; lat += t.half / 3) {
            const x = t.x[i] - t.tz[i] * lat, z = t.z[i] + t.tx[i] * lat;
            for (const dy of [0.2, 1.0]) {
              pt.set(x, t.h[i] + dy, z);
              for (const { box, name } of boxes) if (box.containsPoint(pt)) hits.set(name, (hits.get(name) || 0) + 1);
            }
          }
        }
        for (const [name, n] of hits) out.push(`${def.name}: scenery (${name}) stands on the road at ${n} sample points`);
      }
      if (check === 'start-view') {
        // from the chase camera behind several grid slots, the first stretch of road must be visible.
        // Scenery is approximated by bounding boxes (one per instance): fast, and errs on the strict side.
        const boxes = [];
        const m4 = new THREE.Matrix4();
        t.sceneryGroup.traverse((o) => {
          if (!o.isMesh) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); boxes.push(o.geometry.boundingBox.clone().applyMatrix4(m4.premultiply(o.matrixWorld))); }
          else boxes.push(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
        });
        const ray = new THREE.Ray(), hit = new THREE.Vector3();
        for (const slot of [0, 5, 7]) {
          const g = t.gridSlot(slot);
          const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw);
          const cam = new THREE.Vector3(g.x - fx * 6.2, g.h + 2.5, g.z - fz * 6.2);
          const near = boxes.filter((b) => b.distanceToPoint(cam) < 45); // only what could be in the way
          let blocked = 0, total = 0;
          for (let ds = 4; ds <= 32; ds += 2) {
            const sAhead = t.project(g.x, g.z, -1, g.h).s + ds;
            for (const lat of [-t.half * 0.6, 0, t.half * 0.6]) {
              const p = t.pointAt(sAhead, lat);
              const target = new THREE.Vector3(p.x, p.h + 0.4, p.z);
              const dir = target.clone().sub(cam);
              const dist = dir.length();
              if (Math.abs(Math.atan2(dir.x * fz - dir.z * fx, dir.x * fx + dir.z * fz)) > 0.7) continue; // outside the view
              total++;
              ray.set(cam, dir.normalize());
              if (near.some((b) => ray.intersectBox(b, hit) && hit.distanceTo(cam) < dist - 0.3)) blocked++;
            }
          }
          if (blocked) out.push(`${def.name}: from grid slot ${slot}, ${blocked}/${total} sight lines to the road ahead are blocked by scenery`);
        }
      }
      group.traverse((o) => { o.geometry?.dispose?.(); });
    }
    return out;
  }, check);
}

module.exports = ({ test }) => {
  test('layouts never overlap and use existing textures', async ({ openGame, assert, noErrors }) => {
    const page = await openGame();
    const out = await checkTracks(page, 'layout');
    assert.deepEqual(out, [], out.join('\n'));
    noErrors(page);
  });

  test('no barrier intrudes into the drivable corridor (sharp corners)', async ({ openGame, assert, noErrors }) => {
    const page = await openGame();
    const out = await checkTracks(page, 'barriers');
    assert.deepEqual(out, [], out.join('\n'));
    noErrors(page);
  }, { timeout: 600000 });

  test('no scenery stands on the road', async ({ openGame, assert }) => {
    const page = await openGame();
    const out = await checkTracks(page, 'scenery-off-road');
    assert.deepEqual(out, [], out.join('\n'));
  }, { timeout: 600000 });

  test('the road ahead is visible from the starting grid', async ({ openGame, assert }) => {
    const page = await openGame();
    const out = await checkTracks(page, 'start-view');
    assert.deepEqual(out, [], out.join('\n'));
  }, { timeout: 600000 });
};
