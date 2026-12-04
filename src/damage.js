import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Damage model: visible wear on any vehicle model (race cars, trucks, crawlers).
//
// The bodywork meshes are merged per material and not indexed (see PartList.build), with a
// color per vertex, so a hit can push the vertices around the impact point into the body (a
// dent, with a little crumple) and darken them (scrapes, scorch) without touching anything shared
// with other cars. Wheels use shared geometry and are never deformed. Instead a hard hit near a
// wheel bends it (camber). Debris pieces fly off on big hits.
// ---------------------------------------------------------------------------

const _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Vector3(), _e = new THREE.Vector3(), _w = new THREE.Vector3();

// deterministic noise from a position: vertices shared by neighbouring triangles (same
// position) always move the same way, so dents never tear holes in the mesh
const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

/**
 * Split every triangle whose longest edge is over `max` at that edge's midpoint, until none is.
 * An edge is always halved at its midpoint, as often as its length alone demands, so the two
 * triangles sharing it end up with the same points along it: no cracks open when the surface is
 * dented. Big flat panels get enough points to crumple; small details are left alone.
 */
function subdivide(geo, max) {
  const P = geo.attributes.position.array, N = geo.attributes.normal?.array, C = geo.attributes.color.array;
  const pos = [], nor = [], col = [];
  const m2 = max * max;
  const emit = (v) => { pos.push(v[0], v[1], v[2]); nor.push(v[3], v[4], v[5]); col.push(v[6], v[7], v[8]); };
  const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const split = (a, b, c, depth) => {
    const ab = d2(a, b), bc = d2(b, c), ca = d2(c, a), L = Math.max(ab, bc, ca);
    if (L <= m2 || depth > 9) { emit(a); emit(b); emit(c); return; }
    if (L === ab) { const m = mid(a, b); split(a, m, c, depth + 1); split(m, b, c, depth + 1); }
    else if (L === bc) { const m = mid(b, c); split(a, b, m, depth + 1); split(a, m, c, depth + 1); }
    else { const m = mid(c, a); split(a, b, m, depth + 1); split(m, b, c, depth + 1); }
  };
  const vert = (i) => [P[i], P[i + 1], P[i + 2], N ? N[i] : 0, N ? N[i + 1] : 1, N ? N[i + 2] : 0, C[i], C[i + 1], C[i + 2]];
  for (let i = 0; i < P.length; i += 9) split(vert(i), vert(i + 3), vert(i + 6), 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export class Damage {
  /** model: { root, wheels: [{ pivot, spin, front }] } (pivot.real: the real pivot of an adapted model) */
  constructor(model, size = 1) {
    this.model = model;
    this.size = size;                 // vehicle scale: bigger trucks dent deeper / wider
    this.level = 0;                   // 0..1, how wrecked it looks (drives smoke and scorch)
    this.meshes = [];
    this.bent = new Set();
    const skip = new Set();
    for (const w of model.wheels || []) {
      (w.pivot.real || w.pivot).traverse?.((o) => skip.add(o));
      w.spin?.traverse?.((o) => skip.add(o));
    }
    model.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(model.root.matrixWorld).invert();
    model.root.traverse((o) => {
      let g = o.geometry;
      if (!o.isMesh || skip.has(o) || g.index || !g.attributes.color || !g.attributes.position) return;
      // painted panels get extra points to crumple (the rest dents as built)
      if (/paint$/.test(o.name)) {
        const fine = subdivide(g, 0.25 * size);
        if (fine.attributes.position.count < 30000) { g.dispose(); g = o.geometry = fine; g.computeBoundingSphere(); }
      }
      const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld);
      this.meshes.push({
        mesh: o, fromRoot: toRoot.clone().invert(),
        base: Float32Array.from(g.attributes.position.array),
        col0: Float32Array.from(g.attributes.color.array),
      });
    });
  }

  /**
   * Dent the bodywork. (x, y, z): impact point in world space; (dx, dy, dz): direction the blow
   * pushes in (world); strength: closing speed in m/s.
   */
  dent(x, y, z, dx, dy, dz, strength) {
    if (strength < 2 || !this.meshes.length) return;
    const root = this.model.root;
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    _p.set(x, y, z).applyMatrix4(_inv);
    _d.set(dx, dy, dz).transformDirection(_inv);
    this._dent(_p, _d, strength, x, z);
  }

  /** The same, with the point and direction in the model's own frame (e.g. the roof). */
  dentLocal(x, y, z, dx, dy, dz, strength) {
    if (strength < 2 || !this.meshes.length) return;
    this.model.root.updateMatrixWorld(true);
    _p.set(x, y, z); _d.set(dx, dy, dz).normalize();
    const w = this.model.root.localToWorld(_q.set(x, y, z));
    this._dent(_p, _d, strength, w.x, w.z);
  }

  _dent(pr, dr, strength, x, z) {
    const S = this.size;
    const r = Math.min(0.7, 0.26 + strength * 0.02) * S;
    const depth = Math.min(0.24, 0.013 * strength) * S;
    const cap = 0.34 * S;                                   // no vertex moves further than this in total
    for (const M of this.meshes) {
      const g = M.mesh.geometry, pos = g.attributes.position.array, col = g.attributes.color.array;
      const p = _q.copy(pr).applyMatrix4(M.fromRoot), d = _e.copy(dr).transformDirection(M.fromRoot);
      let hit = false;
      for (let i = 0; i < pos.length; i += 3) {
        const vx = pos[i] - p.x, vy = pos[i + 1] - p.y, vz = pos[i + 2] - p.z;
        const d2 = vx * vx + vy * vy + vz * vz;
        if (d2 > r * r) continue;
        hit = true;
        const f = (1 - Math.sqrt(d2) / r) ** 2;
        const bx = M.base[i], by = M.base[i + 1], bz = M.base[i + 2];
        const n = hash(bx, by, bz);
        const push = depth * f * (0.55 + 0.9 * Math.abs(n));          // uneven: crumpled, not a smooth dimple
        let nx = pos[i] + d.x * push, ny = pos[i + 1] + d.y * push - Math.abs(n) * push * 0.25, nz = pos[i + 2] + d.z * push;
        // crumple: a little sideways ripple
        nx += hash(by, bz, bx) * push * 0.45; ny += hash(bx, bz, by) * push * 0.3; nz += hash(bz, bx, by) * push * 0.45;
        const ox = nx - bx, oy = ny - by, oz = nz - bz, o = Math.hypot(ox, oy, oz);
        if (o > cap) { const k = cap / o; nx = bx + ox * k; ny = by + oy * k; nz = bz + oz * k; }
        pos[i] = nx; pos[i + 1] = ny; pos[i + 2] = nz;
        // scraped paint: toward a dark, sooty grey (never fully black)
        // scraped paint: bare grey metal in the middle of the dent, darker round it
        const s = Math.min(0.7, f * 0.08 * strength), bare = f > 0.55 ? 0.42 : 0.14;
        for (let c = 0; c < 3; c++) col[i + c] += (bare - col[i + c]) * s;
      }
      if (hit) {
        g.attributes.position.needsUpdate = true;
        g.attributes.color.needsUpdate = true;
        g.computeVertexNormals();            // flat faces: crumpled panels catch the light
        g.computeBoundingSphere();
      }
    }
    // a hard hit next to a wheel bends it
    if (strength > 9 && this.model.wheels?.length) {
      let best = null, bd = Infinity;
      for (const w of this.model.wheels) {
        const piv = w.pivot.real || w.pivot;
        if (!piv.getWorldPosition) continue;
        const wp = piv.getWorldPosition(_w);
        const dd = Math.hypot(wp.x - x, wp.z - z);
        if (dd < bd) { bd = dd; best = w; }
      }
      if (best && bd < 0.9 * S) {
        const piv = best.pivot.real || best.pivot;
        piv.rotation.z = Math.max(-0.32, Math.min(0.32, piv.rotation.z + (Math.random() < 0.5 ? -1 : 1) * Math.min(0.12, strength * 0.006)));
        this.bent.add(best);
      }
    }
  }

  /** Darken the whole body as health runs out (0 = like new, 1 = wrecked). */
  setLevel(level) {
    level = Math.max(0, Math.min(1, level));
    if (Math.abs(level - this.level) < 0.04 && level < 1) return;
    const k = Math.max(0, level - 0.45) / 0.55 * 0.55;       // soot from half damage on
    const prevK = Math.max(0, this.level - 0.45) / 0.55 * 0.55;
    this.level = level;
    if (k <= prevK) return;
    // blend each vertex further toward soot by the extra amount since last time
    const step = (k - prevK) / (1 - prevK);
    for (const M of this.meshes) {
      const col = M.mesh.geometry.attributes.color.array;
      for (let i = 0; i < col.length; i++) col[i] += (0.08 - col[i]) * step;
      M.mesh.geometry.attributes.color.needsUpdate = true;
    }
  }

  /** Put everything back as built (new race on the same models). */
  repair() {
    for (const M of this.meshes) {
      const g = M.mesh.geometry;
      g.attributes.position.array.set(M.base);
      g.attributes.color.array.set(M.col0);
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
      g.computeVertexNormals();
    }
    for (const w of this.bent) (w.pivot.real || w.pivot).rotation.z = 0;
    this.bent.clear();
    this.level = 0;
  }
}

// ---------------------------------------------------------------------------
// Debris: small chunks of bodywork and glass that fly off on hard hits, bounce on the ground
// and fade out.
// ---------------------------------------------------------------------------
const DEBRIS_GEOS = [new THREE.BoxGeometry(0.22, 0.04, 0.16), new THREE.BoxGeometry(0.12, 0.1, 0.1), new THREE.TetrahedronGeometry(0.09)];
export class Debris {
  constructor(scene, max = 90) {
    this.scene = scene;
    this.max = max;
    this.items = [];
    this.mats = new Map();
  }

  _mat(color) {
    if (!this.mats.has(color)) this.mats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3 }));
    return this.mats.get(color);
  }

  spawn(x, y, z, vx, vy, vz, color) {
    let it;
    if (this.items.length >= this.max) {
      it = this.items.shift();
      it.mesh.material = this._mat(color);
    } else {
      it = { mesh: new THREE.Mesh(DEBRIS_GEOS[Math.floor(Math.random() * DEBRIS_GEOS.length)], this._mat(color)) };
      it.mesh.castShadow = true;
      this.scene.add(it.mesh);
    }
    it.mesh.position.set(x, y, z);
    it.mesh.scale.setScalar(0.7 + Math.random() * 0.8);
    it.v = new THREE.Vector3(vx, vy, vz);
    it.w = new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7);
    it.life = 7 + Math.random() * 3;
    it.hint = -1;
    it.rest = false;
    this.items.push(it);
  }

  /** A burst of chunks from a hit at (x, y, z), thrown along (dx, dz) and upward. */
  burst(x, y, z, dx, dz, strength, colors) {
    const n = Math.min(8, Math.floor((strength - 6) / 3));
    for (let k = 0; k < n; k++) {
      const s = 2 + Math.random() * strength * 0.25;
      this.spawn(x, y, z, dx * s + (Math.random() - 0.5) * 3, 2 + Math.random() * 4, dz * s + (Math.random() - 0.5) * 3,
        colors[Math.floor(Math.random() * colors.length)]);
    }
  }

  /** groundAt(x, z, hint) -> { h, i }: the surface height under a point. */
  update(dt, groundAt) {
    for (let k = this.items.length - 1; k >= 0; k--) {
      const it = this.items[k], m = it.mesh;
      it.life -= dt;
      if (it.life <= 0) { this.scene.remove(m); this.items.splice(k, 1); continue; }
      if (it.life < 1) m.scale.multiplyScalar(Math.exp(-dt * 3));
      if (it.rest) continue;
      it.v.y -= 24 * dt;
      m.position.addScaledVector(it.v, dt);
      m.rotation.x += it.w.x * dt; m.rotation.y += it.w.y * dt; m.rotation.z += it.w.z * dt;
      const g = groundAt(m.position.x, m.position.z, it.hint);
      it.hint = g.i;
      if (m.position.y < g.h + 0.03) {
        m.position.y = g.h + 0.03;
        if (Math.abs(it.v.y) < 1.5 && Math.hypot(it.v.x, it.v.z) < 0.6) { it.rest = true; continue; }
        it.v.y = -it.v.y * 0.3;
        it.v.x *= 0.6; it.v.z *= 0.6;
        it.w.multiplyScalar(0.6);
      }
    }
  }

  clear() {
    for (const it of this.items) this.scene.remove(it.mesh);
    this.items.length = 0;
  }
}
