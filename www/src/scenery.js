import * as THREE from 'three';
import { TEX } from './textures.js';

// Scenery for the scale-world (indoor) tracks. Every big prop is placed only where it's
// clear of the track corridor and of the other props.

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
const tex = (name, rx = 1, ry = 1, extra = {}) => {
  const t = TEX[name]().clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, ...extra });
};

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** InstancedMesh from a list of {x,y,z, rx,ry,rz, order, s|sx,sy,sz, color}. */
function inst(group, geo, mat, list, cast = true) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  list.forEach((it, k) => {
    e.set(it.rx || 0, it.ry || 0, it.rz || 0, it.order || 'XYZ');
    q.setFromEuler(e);
    m4.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1));
    m.setMatrixAt(k, m4);
    if (it.color !== undefined) m.setColorAt(k, c.set(it.color));
  });
  m.castShadow = cast;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

/** Random free spots: clear of the track by `radius + margin`, and of earlier placements. */
function placer(t, R) {
  const taken = [];
  const b = t.bounds();
  return (radius, area = 10, margin = 2) => {
    for (let i = 0; i < 600; i++) {
      const x = b.minX - area + R() * (b.maxX - b.minX + area * 2);
      const z = b.minZ - area + R() * (b.maxZ - b.minZ + area * 2);
      if (!t.isClear(x, z, radius + margin)) continue;
      if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + radius + 1)) continue;
      taken.push({ x, z, r: radius });
      return { x, z };
    }
    return null;
  };
}

/** Four walls + baseboards around the track. `extra` pushes individual walls further out. */
export function roomShell(t, group, { color, pad = 26, extra = {}, h = 90 }) {
  const b = t.bounds();
  const x0 = b.minX - pad - (extra.x0 || 0), x1 = b.maxX + pad + (extra.x1 || 0);
  const z0 = b.minZ - pad - (extra.z0 || 0), z1 = b.maxZ + pad + (extra.z1 || 0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const wallM = std(color, { roughness: 0.95, side: THREE.DoubleSide });
  const wall = (w, x, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallM);
    m.position.set(x, h / 2, z); m.rotation.y = ry; m.receiveShadow = true;
    group.add(m);
  };
  wall(x1 - x0, cx, z0, 0);
  wall(x1 - x0, cx, z1, Math.PI);
  wall(z1 - z0, x0, cz, Math.PI / 2);
  wall(z1 - z0, x1, cz, -Math.PI / 2);
  inst(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff), [
    { x: cx, y: 1.5, z: z0 + 0.3, sx: x1 - x0, sy: 3, sz: 0.6 }, { x: cx, y: 1.5, z: z1 - 0.3, sx: x1 - x0, sy: 3, sz: 0.6 },
    { x: x0 + 0.3, y: 1.5, z: cz, sx: 0.6, sy: 3, sz: z1 - z0 }, { x: x1 - 0.3, y: 1.5, z: cz, sx: 0.6, sy: 3, sz: z1 - z0 },
  ], false);
  return { x0, x1, z0, z1, cx, cz };
}

// Leaf: flattened ellipsoid that grows out along +Z from its base at the origin.
function leafGeo(len = 2.6, wid = 0.9) {
  const g = new THREE.SphereGeometry(1, 10, 6);
  g.scale(wid, 0.1, len);
  g.translate(0, 0, len);
  return g;
}

// ---------------------------------------------------------------------------
// Plush toys
// ---------------------------------------------------------------------------
const plush = (color) => std(color, { roughness: 1 });

function lion(s = 1) {
  const g = new THREE.Group();
  const fur = plush(0xd9a441), mane = plush(0x8a4b1c), dark = std(0x2a1a10);
  g.add(mesh(new THREE.SphereGeometry(3, 16, 12).scale(1.5, 1, 1), fur, 0, 4.2, 0));
  for (const [x, z] of [[-2.8, -1.6], [-2.8, 1.6], [2.4, -1.6], [2.4, 1.6]]) g.add(mesh(new THREE.CylinderGeometry(0.9, 1, 3.4, 10), fur, x, 1.7, z));
  g.add(mesh(new THREE.TorusGeometry(2.4, 1.3, 10, 18), mane, 4.6, 6.3, 0)).rotation.y = Math.PI / 2;
  g.add(mesh(new THREE.SphereGeometry(2.2, 14, 12), fur, 5.0, 6.3, 0));
  g.add(mesh(new THREE.SphereGeometry(0.9, 10, 8), plush(0xf0d9a8), 6.9, 5.8, 0));
  for (const z of [-0.8, 0.8]) g.add(mesh(new THREE.SphereGeometry(0.28, 8, 6), dark, 6.7, 6.9, z));
  const tail = mesh(new THREE.CylinderGeometry(0.25, 0.25, 4, 6), fur, -5, 5, 0);
  tail.rotation.z = 0.9; g.add(tail);
  g.add(mesh(new THREE.SphereGeometry(0.7, 8, 6), mane, -6.6, 6.2, 0));
  g.scale.setScalar(s);
  return g;
}

function giraffe(s = 1) {
  const g = new THREE.Group();
  const fur = plush(0xf2c14e), spot = plush(0x9a5a22);
  g.add(mesh(new THREE.SphereGeometry(3, 16, 12).scale(1.5, 0.9, 0.9), fur, 0, 9, 0));
  for (const [x, z] of [[-2.8, -1.3], [-2.8, 1.3], [2.8, -1.3], [2.8, 1.3]]) g.add(mesh(new THREE.CylinderGeometry(0.6, 0.7, 8, 10), fur, x, 4, z));
  const neck = mesh(new THREE.CylinderGeometry(0.9, 1.3, 11, 12), fur, 4.6, 14.5, 0);
  neck.rotation.z = -0.45; g.add(neck);
  g.add(mesh(new THREE.SphereGeometry(1.7, 14, 10).scale(1.5, 1, 1), fur, 7.4, 19.6, 0));
  for (const z of [-0.6, 0.6]) g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.4, 6), spot, 6.9, 21.3, z));
  // spots
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.7, 8, 6).scale(1, 1, 0.3), spot, Math.cos(a) * 3.2, 9 + Math.sin(a * 3) * 1.2, (i % 2 ? 1 : -1) * 2.55));
  }
  g.scale.setScalar(s);
  return g;
}

function elephant(s = 1) {
  const g = new THREE.Group();
  const fur = plush(0x8f9aa8), inner = plush(0xe6a6b5);
  g.add(mesh(new THREE.SphereGeometry(4, 16, 12).scale(1.35, 1, 1), fur, 0, 6.5, 0));
  for (const [x, z] of [[-3, -2], [-3, 2], [3, -2], [3, 2]]) g.add(mesh(new THREE.CylinderGeometry(1.3, 1.4, 4, 12), fur, x, 2, z));
  g.add(mesh(new THREE.SphereGeometry(3, 14, 12), fur, 5.2, 8.5, 0));
  for (const z of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(2.6, 12, 10).scale(0.25, 1, 1), inner, 4.4, 9, z * 3);
    ear.rotation.y = z * 0.5; g.add(ear);
  }
  // curled trunk out of 4 shrinking segments
  let x = 7.8, y = 7.6, a = -1.3;
  for (let i = 0; i < 4; i++) {
    const seg = mesh(new THREE.CylinderGeometry(0.9 - i * 0.15, 1 - i * 0.15, 2, 10), fur, x, y, 0);
    seg.rotation.z = a; g.add(seg);
    x += Math.sin(-a) * 1.7; y -= Math.cos(a) * 1.7; a += 0.45;
  }
  for (const z of [-1.2, 1.2]) g.add(mesh(new THREE.SphereGeometry(0.35, 8, 6), std(0x1a1a1a), 7.4, 9.6, z));
  g.scale.setScalar(s);
  return g;
}

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------
export const SCENERY = {
  bedroom(t, group, R) {
    // big room; the bed gets its own space beyond the far wall of the track
    const room = roomShell(t, group, { color: 0xbcd3e6, extra: { z1: 60 } });
    const b = t.bounds();
    const place = placer(t, R);

    // shag "savanna" rug under the whole circuit
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(b.maxX - b.minX + 30, b.maxZ - b.minZ + 30), tex('savanna', 10, 10, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set((b.minX + b.maxX) / 2, -0.045, (b.minZ + b.maxZ) / 2);
    rug.receiveShadow = true;
    group.add(rug);

    // Bed against the far wall (headboard at z1)
    const bed = new THREE.Group();
    const wood = std(0x8a5a35, { roughness: 0.6 });
    bed.add(mesh(new THREE.BoxGeometry(70, 9, 64), wood, 0, 4.5, 0));
    bed.add(mesh(new THREE.BoxGeometry(66, 9, 62), std(0xf6f2ea, { roughness: 1 }), 0, 13, 0));
    bed.add(mesh(new THREE.BoxGeometry(70, 4, 40), std(0xe07b39, { roughness: 1 }), 0, 18, -12)); // blanket
    for (const x of [-17, 17]) bed.add(mesh(new THREE.SphereGeometry(1, 16, 10).scale(13, 4, 7), std(0xffffff, { roughness: 1 }), x, 20, 22));
    bed.add(mesh(new THREE.BoxGeometry(72, 34, 3), wood, 0, 17, 32));
    bed.position.set(room.cx, 0, room.z1 - 34);
    group.add(bed);
    // nightstand + lamp
    const ns = new THREE.Group();
    ns.add(mesh(new THREE.BoxGeometry(18, 18, 16), wood, 0, 9, 0));
    ns.add(mesh(new THREE.CylinderGeometry(2.5, 3.5, 8, 16), std(0xf4e6c8), 0, 22, 0));
    const shade = mesh(new THREE.CylinderGeometry(4, 7, 8, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd98a, emissiveIntensity: 0.7, side: THREE.DoubleSide }), 0, 30, 0);
    ns.add(shade);
    ns.position.set(room.cx + 48, 0, room.z1 - 12);
    group.add(ns);

    // Toy acacia trees: thin trunk + wide flat canopy
    const trunks = [], canopies = [];
    for (let i = 0; i < 9; i++) {
      const p = place(5, 14, 3);
      if (!p) break;
      const s = 0.8 + R() * 0.5;
      trunks.push({ x: p.x, y: 4 * s, z: p.z, s, rz: (R() - 0.5) * 0.2 });
      canopies.push({ x: p.x, y: 8.2 * s, z: p.z, sx: s * (1 + R() * 0.4), sy: s, sz: s, ry: R() * 3, color: new THREE.Color().setHSL(0.2 + R() * 0.05, 0.45, 0.3 + R() * 0.08) });
    }
    inst(group, new THREE.CylinderGeometry(0.35, 0.55, 8, 7), std(0x6b4a2e), trunks);
    inst(group, new THREE.CylinderGeometry(5, 4.2, 1.4, 9), std(0xffffff, { flatShading: true }), canopies);

    // Golden grass tufts (rug pile) scattered around the track
    const tufts = [];
    t._scatter(R, 360, 0.6, 12, (x, z) => tufts.push({ x, y: 0.6, z, sy: 0.8 + R() * 0.9, s: 1, rz: (R() - 0.5) * 0.5, ry: R() * 3, color: new THREE.Color().setHSL(0.11 + R() * 0.03, 0.6, 0.45 + R() * 0.15) }));
    inst(group, new THREE.ConeGeometry(0.28, 1.4, 4), std(0xffffff), tufts, false);

    // Plush animals and slippers
    const pl = place(9, 10, 2); if (pl) { const l = lion(1); l.position.set(pl.x, 0, pl.z); l.rotation.y = R() * 6; group.add(l); }
    for (let i = 0; i < 2; i++) { const pg = place(8, 14, 2); if (pg) { const g = giraffe(0.9 + R() * 0.2); g.position.set(pg.x, 0, pg.z); g.rotation.y = R() * 6; group.add(g); } }
    const slipper = new THREE.SphereGeometry(1, 16, 10).scale(5, 2.2, 10);
    const slippers = [];
    for (let i = 0; i < 2; i++) { const p = place(10, 6, 1); if (p) { const ry = R() * 6; for (const o of [-3.5, 3.5]) slippers.push({ x: p.x + Math.cos(ry) * o, y: 1.5, z: p.z - Math.sin(ry) * o, ry: ry + (R() - 0.5) * 0.4, color: 0xf48fb1 }); } }
    inst(group, slipper, std(0xffffff, { roughness: 1 }), slippers);
  },

  playroom(t, group, R) {
    roomShell(t, group, { color: 0xcfeadb });
    const place = placer(t, R);
    const leaf = leafGeo(3.2, 1.1);
    const leaves = [], pots = [], soil = [], palms = [];
    // Potted jungle plants (fan of leaves) — hand-made instancing keeps it to a few draw calls
    for (let i = 0; i < 12; i++) {
      const p = place(5, 18, 2);
      if (!p) break;
      const s = 0.9 + R() * 0.6;
      pots.push({ x: p.x, y: 2.5 * s, z: p.z, s });
      soil.push({ x: p.x, y: 5 * s, z: p.z, s });
      const n = 9 + Math.floor(R() * 5);
      for (let k = 0; k < n; k++) leaves.push({ x: p.x, y: 5 * s, z: p.z, order: 'YXZ', ry: (k / n) * Math.PI * 2 + R() * 0.3, rx: -0.5 - R() * 0.7, s: s * (0.8 + R() * 0.6), color: new THREE.Color().setHSL(0.3 + R() * 0.06, 0.6, 0.25 + R() * 0.12) });
    }
    // Toy palms: tall trunk with drooping fronds
    const trunks = [];
    for (let i = 0; i < 8; i++) {
      const p = place(5, 22, 3);
      if (!p) break;
      const h = 14 + R() * 10;
      trunks.push({ x: p.x, y: h / 2, z: p.z, sy: h });
      for (let k = 0; k < 8; k++) palms.push({ x: p.x, y: h, z: p.z, order: 'YXZ', ry: (k / 8) * Math.PI * 2, rx: 0.3 + R() * 0.4, s: 1.6, color: new THREE.Color().setHSL(0.27 + R() * 0.05, 0.55, 0.3) });
    }
    inst(group, new THREE.CylinderGeometry(3, 2.2, 5, 16), tex('terracotta'), pots);
    inst(group, new THREE.CylinderGeometry(2.8, 2.8, 0.3, 16), std(0x3a2a1c), soil);
    inst(group, leaf, std(0xffffff, { side: THREE.DoubleSide }), [...leaves, ...palms]);
    inst(group, new THREE.CylinderGeometry(0.6, 0.9, 1, 8), std(0x8d6e4a), trunks);

    // Toy brick towers
    const bricks = [];
    for (let i = 0; i < 14; i++) {
      const p = place(3, 14, 1);
      if (!p) break;
      const n = 2 + Math.floor(R() * 6), ry = R() * 3;
      for (let k = 0; k < n; k++) bricks.push({ x: p.x + (R() - 0.5) * 0.4, y: 1.2 + k * 2.4, z: p.z, ry: ry + (k % 2) * Math.PI / 2, color: [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047, 0xffffff][Math.floor(R() * 5)] });
    }
    inst(group, brickGeo(4, 2.4, 2), std(0xffffff, { roughness: 0.35 }), bricks);

    const pe = place(10, 10, 2);
    if (pe) { const e = elephant(1.1); e.position.set(pe.x, 0, pe.z); e.rotation.y = R() * 6; group.add(e); }
    const pl = place(9, 10, 2);
    if (pl) { const l = lion(0.9); l.position.set(pl.x, 0, pl.z); l.rotation.y = R() * 6; group.add(l); }
  },

  planter(t, group, R) {
    // We are inside a giant garden planter box: terracotta walls all round.
    const b = t.bounds();
    const pad = 22, x0 = b.minX - pad, x1 = b.maxX + pad, z0 = b.minZ - pad, z1 = b.maxZ + pad;
    const wm = tex('terracotta', 8, 1);
    const W = 4, H = 12;
    group.add(mesh(new THREE.BoxGeometry(x1 - x0 + W * 2, H, W), wm, (x0 + x1) / 2, H / 2 - 1, z0 - W / 2));
    group.add(mesh(new THREE.BoxGeometry(x1 - x0 + W * 2, H, W), wm, (x0 + x1) / 2, H / 2 - 1, z1 + W / 2));
    group.add(mesh(new THREE.BoxGeometry(W, H, z1 - z0), wm, x0 - W / 2, H / 2 - 1, (z0 + z1) / 2));
    group.add(mesh(new THREE.BoxGeometry(W, H, z1 - z0), wm, x1 + W / 2, H / 2 - 1, (z0 + z1) / 2));
    const place = placer(t, R);

    // Giant seedlings: stems with a pair of round seed leaves
    const stems = [], seedLeaves = [];
    for (let i = 0; i < 30; i++) {
      const p = place(2.5, 16, 1);
      if (!p) break;
      const h = 6 + R() * 22, lean = (R() - 0.5) * 0.15, ry = R() * 6;
      stems.push({ x: p.x, y: h / 2, z: p.z, sy: h, rz: lean });
      for (const side of [0, Math.PI]) seedLeaves.push({ x: p.x - Math.sin(lean) * h, y: h, z: p.z, order: 'YXZ', ry: ry + side, rx: -0.35, s: 0.7 + h / 30, color: new THREE.Color().setHSL(0.27 + R() * 0.04, 0.6, 0.35 + R() * 0.1) });
    }
    inst(group, new THREE.CylinderGeometry(0.35, 0.5, 1, 8), std(0x6fae4a), stems);
    inst(group, leafGeo(2.4, 1.8), std(0xffffff, { side: THREE.DoubleSide }), seedLeaves);

    // Tall tomato plants tied to wooden stakes
    const stakes = [], vines = [], vineLeaves = [], tomatoes = [];
    for (let i = 0; i < 5; i++) {
      const p = place(5, 12, 2);
      if (!p) break;
      stakes.push({ x: p.x, y: 18, z: p.z });
      for (let k = 0; k < 6; k++) {
        const y = 4 + k * 5.5, a = R() * 6;
        vines.push({ x: p.x + 0.8, y, z: p.z, sy: 6 });
        vineLeaves.push({ x: p.x + 0.8, y, z: p.z, order: 'YXZ', ry: a, rx: 0.2, s: 1.3, color: new THREE.Color().setHSL(0.29, 0.5, 0.28) });
        if (R() < 0.5) tomatoes.push({ x: p.x + Math.sin(a) * 2.5, y: y - 1, z: p.z + Math.cos(a) * 2.5, s: 1 + R() * 0.5 });
      }
    }
    inst(group, new THREE.BoxGeometry(0.8, 36, 0.8), std(0xa07850), stakes);
    inst(group, new THREE.CylinderGeometry(0.35, 0.35, 1, 6), std(0x4f8a35), vines);
    inst(group, leafGeo(2.6, 1.3), std(0xffffff, { side: THREE.DoubleSide }), vineLeaves);
    inst(group, new THREE.SphereGeometry(1.2, 14, 10), std(0xe53935, { roughness: 0.3 }), tomatoes);

    // Watering can
    const pw = place(9, 6, 2);
    if (pw) {
      const can = new THREE.Group();
      const green = std(0x2e9d5b, { metalness: 0.4, roughness: 0.4 });
      can.add(mesh(new THREE.CylinderGeometry(5, 5.5, 10, 24), green, 0, 5, 0));
      const spout = mesh(new THREE.CylinderGeometry(0.6, 1.1, 12, 10), green, 7.5, 8, 0);
      spout.rotation.z = -0.9; can.add(spout);
      can.add(mesh(new THREE.CylinderGeometry(1.6, 0.8, 1, 12), green, 12.2, 11.5, 0)).rotation.z = -0.9;
      const handle = mesh(new THREE.TorusGeometry(3.5, 0.5, 8, 20, Math.PI), green, -2, 10, 0);
      can.add(handle);
      can.position.set(pw.x, 0, pw.z); can.rotation.y = R() * 6;
      group.add(can);
    }
    // Pebbles and earthworms
    const pebbles = [];
    t._scatter(R, 120, 1, 15, (x, z) => pebbles.push({ x, y: 0.2, z, s: 0.4 + R() * 1.2, rx: R() * 3, ry: R() * 3, color: new THREE.Color().setHSL(0.08, 0.08, 0.45 + R() * 0.3) }));
    inst(group, new THREE.DodecahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), pebbles);
    const worm = [];
    for (let w = 0; w < 3; w++) {
      const p = place(5, 6, 1);
      if (!p) break;
      const a = R() * 6;
      for (let k = 0; k < 9; k++) worm.push({ x: p.x + Math.cos(a + Math.sin(k * 0.8) * 0.4) * k * 0.9, y: 0.5, z: p.z + Math.sin(a) * k * 0.9 + Math.sin(k) * 0.4, s: 0.75 - k * 0.03 });
    }
    inst(group, new THREE.SphereGeometry(0.8, 10, 8), std(0xd98a8a, { roughness: 0.4 }), worm);
  },

  kitchen(t, group, R) {
    const room = roomShell(t, group, { color: 0xf3e6c4, extra: { z0: 40 } });
    const place = placer(t, R);
    // Cabinets + counter along the near wall, fridge in the corner
    const cab = std(0xf5f5f0, { roughness: 0.5 });
    const n = Math.floor((room.x1 - room.x0 - 60) / 32);
    for (let i = 0; i < n; i++) {
      const x = room.x0 + 20 + i * 32;
      group.add(mesh(new THREE.BoxGeometry(31, 36, 26), cab, x, 18, room.z0 + 13));
      group.add(mesh(new THREE.BoxGeometry(8, 1.2, 1.2), std(0x555555, { metalness: 0.8 }), x, 30, room.z0 + 26.5));
    }
    group.add(mesh(new THREE.BoxGeometry(n * 32, 3, 30), std(0x5d4037, { roughness: 0.4 }), room.x0 + 4 + (n * 32) / 2, 37.5, room.z0 + 15));
    group.add(mesh(new THREE.BoxGeometry(40, 95, 34), std(0xd8dde3, { metalness: 0.6, roughness: 0.3 }), room.x1 - 24, 47.5, room.z0 + 18));

    // Table and chairs: every leg must stand clear of the track
    const legs = [], tops = [];
    // Tables may straddle the track (cars drive underneath) — only the legs need clear floor.
    const tb = t.bounds();
    const furniture = (w, d, h, legT) => {
      for (let i = 0; i < 500; i++) {
        const p = { x: tb.minX + R() * (tb.maxX - tb.minX), z: tb.minZ + R() * (tb.maxZ - tb.minZ) };
        const ry = R() * Math.PI;
        const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
          const lx = (sx * (w / 2 - legT)), lz = (sz * (d / 2 - legT));
          return { x: p.x + lx * Math.cos(ry) + lz * Math.sin(ry), z: p.z - lx * Math.sin(ry) + lz * Math.cos(ry) };
        });
        if (pts.every((q) => t.isClear(q.x, q.z, 2))) return { p, ry, pts };
      }
      return null;
    };
    const table = furniture(60, 36, 32, 2);
    if (table) {
      table.pts.forEach((q) => legs.push({ x: q.x, y: 16, z: q.z, sx: 3, sy: 32, sz: 3 }));
      tops.push({ x: table.p.x, y: 33, z: table.p.z, sx: 62, sy: 2.5, sz: 38, ry: table.ry });
    }
    for (let c = 0; c < 2; c++) {
      const ch = furniture(16, 16, 18, 1);
      if (!ch) continue;
      ch.pts.forEach((q) => legs.push({ x: q.x, y: 9, z: q.z, sx: 1.6, sy: 18, sz: 1.6 }));
      tops.push({ x: ch.p.x, y: 18.5, z: ch.p.z, sx: 17, sy: 1.6, sz: 17, ry: ch.ry });
      const back = { x: ch.p.x - Math.sin(ch.ry) * 7.5, y: 27, z: ch.p.z - Math.cos(ch.ry) * 7.5, sx: 16, sy: 16, sz: 1.4, ry: ch.ry };
      tops.push(back);
    }
    const woodM = std(0xb07d4f, { roughness: 0.55 });
    inst(group, new THREE.BoxGeometry(1, 1, 1), woodM, legs);
    inst(group, new THREE.BoxGeometry(1, 1, 1), woodM, tops);

    // Fallen fruit, cereal boxes, a spoon
    const fruit = [];
    for (let i = 0; i < 14; i++) {
      const p = place(3, 10, 1);
      if (!p) break;
      const orange = R() < 0.5;
      fruit.push({ x: p.x, y: orange ? 2.4 : 2.2, z: p.z, s: orange ? 2.4 : 2.2, color: orange ? 0xff9800 : 0xc62828 });
    }
    inst(group, new THREE.SphereGeometry(1, 18, 12), std(0xffffff, { roughness: 0.5 }), fruit);
    const boxes = [];
    for (let i = 0; i < 3; i++) {
      const p = place(10, 8, 1);
      if (!p) break;
      boxes.push({ x: p.x, y: 2.5, z: p.z, sx: 16, sy: 5, sz: 22, ry: R() * 3, color: [0xfdd835, 0xe53935, 0x1e88e5][i] });
    }
    inst(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff, { roughness: 0.6 }), boxes);
    const ps = place(7, 6, 1);
    if (ps) {
      const spoon = new THREE.Group();
      const steel = std(0xcfd8dc, { metalness: 0.9, roughness: 0.2 });
      spoon.add(mesh(new THREE.BoxGeometry(1.2, 0.4, 12), steel, 0, 0.3, -3));
      spoon.add(mesh(new THREE.SphereGeometry(1, 16, 10).scale(2.2, 0.5, 3.2), steel, 0, 0.5, 5));
      spoon.position.set(ps.x, 0, ps.z); spoon.rotation.y = R() * 6;
      group.add(spoon);
    }
  },
};

Object.assign(SCENERY, {
  garage(t, group, R) {
    const room = roomShell(t, group, { color: 0x9aa3ad, extra: { z1: 34 } });
    const place = placer(t, R);
    const steel = std(0x8a9199, { metalness: 0.7, roughness: 0.35 });
    const wood = std(0xa47148, { roughness: 0.6 });
    // Workbench + pegboard with tools along the far wall
    const benchW = Math.min(110, room.x1 - room.x0 - 40);
    group.add(mesh(new THREE.BoxGeometry(benchW, 3, 24), wood, room.cx, 30, room.z1 - 14));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) group.add(mesh(new THREE.BoxGeometry(2.5, 30, 2.5), steel, room.cx + sx * (benchW / 2 - 3), 15, room.z1 - 14 + sz * 9));
    group.add(mesh(new THREE.BoxGeometry(benchW, 30, 1), std(0xc8a97e), room.cx, 50, room.z1 - 1));
    const tools = [];
    for (let i = 0; i < 18; i++) {
      const x = room.cx - benchW / 2 + 6 + i * (benchW - 12) / 17;
      tools.push({ x, y: 50 + (R() - 0.5) * 10, z: room.z1 - 2.2, sx: 1.2, sy: 8 + R() * 8, sz: 1.2, rz: (R() - 0.5) * 0.6, color: [0xd32f2f, 0x455a64, 0xffb300, 0x1e88e5][i % 4] });
    }
    inst(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff, { metalness: 0.4, roughness: 0.4 }), tools);
    group.add(mesh(new THREE.BoxGeometry(6, 5, 8), steel, room.cx + benchW / 2 - 12, 34, room.z1 - 14)); // vise
    // Roller door on the near wall (ribbed)
    const ribs = [];
    for (let k = 0; k < 14; k++) ribs.push({ x: room.cx, y: 3 + k * 4.2, z: room.z0 + 0.6, sx: 90, sy: 3.6, sz: 0.8 });
    inst(group, new THREE.BoxGeometry(1, 1, 1), std(0xcfd4da, { metalness: 0.5, roughness: 0.5 }), ribs, false);
    // Red tool chests
    for (let i = 0; i < 3; i++) {
      const p = place(15, 8, 2);
      if (!p) break;
      const chest = new THREE.Group();
      chest.add(mesh(new THREE.BoxGeometry(24, 36, 16), std(0xc62828, { metalness: 0.3, roughness: 0.4 }), 0, 18, 0));
      for (let d = 0; d < 6; d++) {
        chest.add(mesh(new THREE.BoxGeometry(23, 0.4, 0.3), std(0x5a0f0f), 0, 6 + d * 5, 8.1));
        chest.add(mesh(new THREE.BoxGeometry(10, 0.8, 0.8), steel, 0, 8 + d * 5, 8.3));
      }
      for (const [x, z] of [[-10, -6], [10, -6], [-10, 6], [10, 6]]) chest.add(mesh(new THREE.CylinderGeometry(1, 1, 1.4, 10), std(0x111111), x, 0.7, z));
      chest.position.set(p.x, 0, p.z); chest.rotation.y = R() * 6;
      group.add(chest);
    }
    // Stacks of real (giant) car tyres and oil drums
    const tyres = [], drums = [];
    for (let i = 0; i < 4; i++) {
      const p = place(9, 12, 2);
      if (!p) break;
      const n = 2 + Math.floor(R() * 3);
      for (let k = 0; k < n; k++) tyres.push({ x: p.x + (R() - 0.5), y: 2.6 + k * 5.2, z: p.z + (R() - 0.5), rx: Math.PI / 2 });
    }
    for (let i = 0; i < 6; i++) { const p = place(5, 10, 1); if (p) drums.push({ x: p.x, y: 6, z: p.z, color: [0x1565c0, 0xc62828, 0x2e7d32][i % 3] }); }
    inst(group, new THREE.TorusGeometry(6, 2.6, 10, 24), std(0x1a1a1a, { roughness: 0.95 }), tyres);
    inst(group, new THREE.CylinderGeometry(4, 4, 12, 18), std(0xffffff, { metalness: 0.4, roughness: 0.4 }), drums);
    // Traffic cones and oil stains
    const cones = [], stains = [];
    t._scatter(R, 22, 1.5, 10, (x, z) => cones.push({ x, y: 1.5, z }));
    t._scatter(R, 30, -t.wall + 1, 6, (x, z) => stains.push({ x, y: -0.045, z, s: 1.5 + R() * 4, rx: -Math.PI / 2 }));
    inst(group, new THREE.ConeGeometry(1.1, 3, 14), std(0xff6d00), cones);
    inst(group, new THREE.CircleGeometry(1, 20), new THREE.MeshStandardMaterial({ color: 0x14110d, transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), stains, false);
  },

  winter(t, group, R) {
    const place = placer(t, R);
    // Snowy pines: three cone tiers with snow caps
    const trunks = [], tiers = [], caps = [];
    for (let i = 0; i < 45; i++) {
      const p = place(4.5, 40, 3);
      if (!p) break;
      const s = 0.8 + R() * 0.7;
      trunks.push({ x: p.x, y: 1.2 * s, z: p.z, s });
      for (let k = 0; k < 3; k++) {
        const w = (3.6 - k * 0.9) * s, y = (3 + k * 2.4) * s;
        tiers.push({ x: p.x, y, z: p.z, sx: w, sy: 3.2 * s, sz: w, ry: R() * 3, color: new THREE.Color().setHSL(0.36 + R() * 0.03, 0.45, 0.17 + R() * 0.05) });
        caps.push({ x: p.x, y: y + 0.9 * s, z: p.z, sx: w * 0.62, sy: 1.5 * s, sz: w * 0.62, ry: R() * 3 });
      }
    }
    inst(group, new THREE.CylinderGeometry(0.35, 0.45, 2.4, 7), std(0x5d4037), trunks);
    inst(group, new THREE.ConeGeometry(1, 1, 8), std(0xffffff, { flatShading: true }), tiers);
    inst(group, new THREE.ConeGeometry(1, 1, 8), std(0xffffff, { flatShading: true }), caps);
    // Snowmen
    const snow = std(0xf8fbff, { roughness: 0.9 });
    for (let i = 0; i < 5; i++) {
      const p = place(4, 12, 1);
      if (!p) break;
      const m = new THREE.Group();
      m.add(mesh(new THREE.SphereGeometry(3, 16, 12), snow, 0, 2.6, 0));
      m.add(mesh(new THREE.SphereGeometry(2.2, 16, 12), snow, 0, 6.6, 0));
      m.add(mesh(new THREE.SphereGeometry(1.6, 16, 12), snow, 0, 9.6, 0));
      const nose = mesh(new THREE.ConeGeometry(0.3, 1.6, 8), std(0xff7a1a), 0, 9.6, 1.9);
      nose.rotation.x = Math.PI / 2; m.add(nose);
      for (const x of [-0.6, 0.6]) m.add(mesh(new THREE.SphereGeometry(0.2, 6, 5), std(0x111111), x, 10.1, 1.4));
      for (const y of [5.6, 6.6, 7.6]) m.add(mesh(new THREE.SphereGeometry(0.22, 6, 5), std(0x111111), 0, y, 2.15));
      m.add(mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.25, 16), std(0x222222), 0, 11, 0));
      m.add(mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.8, 16), std(0x222222), 0, 12, 0));
      m.add(mesh(new THREE.TorusGeometry(1.75, 0.35, 8, 20), std(0xd32f2f), 0, 8.3, 0)).rotation.x = Math.PI / 2; // scarf
      m.position.set(p.x, 0, p.z); m.rotation.y = R() * 6;
      group.add(m);
    }
    // Frozen pond + drifts
    const pp = place(18, 30, 2);
    if (pp) {
      const ice = new THREE.Mesh(new THREE.CircleGeometry(17, 40), new THREE.MeshStandardMaterial({ color: 0xbfe3f5, roughness: 0.05, metalness: 0.25, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      ice.rotation.x = -Math.PI / 2; ice.position.set(pp.x, -0.04, pp.z); ice.receiveShadow = true;
      group.add(ice);
    }
    const drifts = [];
    t._scatter(R, 30, 3, 40, (x, z) => drifts.push({ x, y: -0.4, z, sx: 4 + R() * 6, sy: 1 + R() * 1.5, sz: 4 + R() * 6 }));
    inst(group, new THREE.SphereGeometry(1, 14, 8), snow, drifts);
  },

  beach(t, group, R) {
    const b = t.bounds();
    const shore = b.maxZ + 45;
    // The sea beyond the far side, a wet-sand band and a line of surf
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 600), new THREE.MeshStandardMaterial({ color: 0x1e88e5, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.94 }));
    sea.rotation.x = -Math.PI / 2; sea.position.set((b.minX + b.maxX) / 2, -0.02, shore + 300);
    sea.receiveShadow = true;
    group.add(sea);
    const band = (w, z, color, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1400, w), std(color, { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.rotation.x = -Math.PI / 2; m.position.set((b.minX + b.maxX) / 2, y, z); group.add(m); };
    band(14, shore - 7, 0xa98455, -0.04);
    band(2.5, shore + 1, 0xffffff, -0.01);
    const place = placer(t, R);
    const sand = std(0xd8b47a, { roughness: 0.95 });
    // Sandcastles: keep + four towers with cones
    for (let i = 0; i < 4; i++) {
      const p = place(7, 10, 2);
      if (!p) break;
      const c = new THREE.Group();
      c.add(mesh(new THREE.BoxGeometry(8, 4, 8), sand, 0, 2, 0));
      c.add(mesh(new THREE.CylinderGeometry(2.2, 2.6, 7, 10), sand, 0, 3.5, 0));
      for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
        c.add(mesh(new THREE.CylinderGeometry(1.4, 1.6, 5.5, 10), sand, x, 2.75, z));
        c.add(mesh(new THREE.ConeGeometry(1.6, 2, 10), sand, x, 6.5, z));
      }
      c.add(mesh(new THREE.ConeGeometry(2.4, 2.6, 10), sand, 0, 8.3, 0));
      c.add(mesh(new THREE.BoxGeometry(0.06, 1.2, 0.9), std(0xe53935), 0, 10.5, 0.45)); // flag
      c.position.set(p.x, 0, p.z); c.rotation.y = R() * 6;
      group.add(c);
    }
    // Umbrellas with towels
    const poles = [], canopies = [], towels = [];
    for (let i = 0; i < 6; i++) {
      const p = place(5, 14, 1);
      if (!p) break;
      const col = [0xe53935, 0x1e88e5, 0xffca28, 0x43a047, 0xab47bc, 0xff7043][i];
      poles.push({ x: p.x, y: 4, z: p.z, rz: (R() - 0.5) * 0.2 });
      canopies.push({ x: p.x, y: 8, z: p.z, ry: R() * 3, color: col });
      towels.push({ x: p.x + 2.5, y: 0.08, z: p.z + 1, ry: R() * 3, color: [0xffffff, 0xffeb3b, 0x80deea][i % 3] });
    }
    inst(group, new THREE.CylinderGeometry(0.12, 0.12, 8, 6), std(0xeeeeee, { metalness: 0.5 }), poles);
    inst(group, new THREE.ConeGeometry(4.6, 1.6, 10), std(0xffffff, { side: THREE.DoubleSide }), canopies);
    inst(group, new THREE.BoxGeometry(3, 0.12, 6), std(0xffffff), towels, false);
    // Buckets, spades, beach balls, palms, shells
    const buckets = [], balls = [], shells = [];
    for (let i = 0; i < 6; i++) { const p = place(2.5, 8, 1); if (p) buckets.push({ x: p.x, y: 1.3, z: p.z, color: [0xff5252, 0x40c4ff, 0xffd740][i % 3] }); }
    for (let i = 0; i < 8; i++) { const p = place(2, 10, 1); if (p) balls.push({ x: p.x, y: 1.4, z: p.z, s: 1.4, ry: R() * 6, color: [0xff4081, 0x00e5ff, 0xffea00, 0x76ff03][i % 4] }); }
    t._scatter(R, 60, 1, 15, (x, z) => shells.push({ x, y: 0.1, z, s: 0.4 + R() * 0.4, ry: R() * 6, color: [0xffccbc, 0xf8bbd0, 0xfff3e0][Math.floor(R() * 3)] }));
    inst(group, new THREE.CylinderGeometry(1.2, 0.9, 2.6, 14), std(0xffffff, { roughness: 0.5 }), buckets);
    inst(group, new THREE.SphereGeometry(1, 16, 12), std(0xffffff, { roughness: 0.4 }), balls);
    inst(group, new THREE.ConeGeometry(1, 0.6, 5), std(0xffffff), shells, false);
    const trunks = [], fronds = [];
    for (let i = 0; i < 9; i++) {
      const p = place(5, 26, 3);
      if (!p) break;
      const h = 13 + R() * 9;
      trunks.push({ x: p.x, y: h / 2, z: p.z, sy: h, rz: (R() - 0.5) * 0.25 });
      for (let k = 0; k < 8; k++) fronds.push({ x: p.x, y: h, z: p.z, order: 'YXZ', ry: (k / 8) * Math.PI * 2, rx: 0.35 + R() * 0.35, s: 1.7, color: new THREE.Color().setHSL(0.25 + R() * 0.05, 0.55, 0.32) });
    }
    inst(group, new THREE.CylinderGeometry(0.55, 0.85, 1, 8), std(0x8d6e4a), trunks);
    inst(group, leafGeo(3.2, 1.1), std(0xffffff, { side: THREE.DoubleSide }), fronds);
  },
});

Object.assign(SCENERY, {
  rooftop(t, group, R) {
    // We're on a skyscraper roof at night: parapet, rooftop kit, a neon billboard, and the city below.
    const b = t.bounds();
    const pad = 22, x0 = b.minX - pad, x1 = b.maxX + pad, z0 = b.minZ - pad, z1 = b.maxZ + pad;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const concrete = std(0x5a5f6b, { roughness: 0.9 });
    const parapet = [];
    parapet.push({ x: cx, y: 1.5, z: z0, sx: x1 - x0 + 3, sy: 3, sz: 1.5 }, { x: cx, y: 1.5, z: z1, sx: x1 - x0 + 3, sy: 3, sz: 1.5 });
    parapet.push({ x: x0, y: 1.5, z: cz, sx: 1.5, sy: 3, sz: z1 - z0 }, { x: x1, y: 1.5, z: cz, sx: 1.5, sy: 3, sz: z1 - z0 });
    inst(group, new THREE.BoxGeometry(1, 1, 1), concrete, parapet);
    // the roof ends at the parapet: drop the surroundings away into the night (a dark void under the city)
    // the roof slab: its top is the floor around the track; its sides drop away to the street
    const roofTex = tex('concrete', (x1 - x0) / 10, (z1 - z0) / 10, { roughness: 0.95 });
    const drop = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 3, 400, z1 - z0 + 3), [concrete, concrete, roofTex, concrete, concrete, concrete]);
    drop.position.set(cx, -200.06, cz);
    drop.receiveShadow = true;
    group.add(drop);
    // City below and around: buildings whose roofs are mostly below ours, windows lit
    const win = t._windowTexture();
    const bm = new THREE.MeshStandardMaterial({ map: win, emissiveMap: win, emissive: 0xffd28a, emissiveIntensity: 1.4, roughness: 0.8 });
    const blds = [];
    for (let k = 0; k < 70; k++) {
      const a = (k / 70) * Math.PI * 2 + R() * 0.05, d = 130 + R() * 190, h = 60 + R() * 140, top = -40 + R() * (k % 5 === 0 ? 90 : 35);
      blds.push({ x: cx + Math.cos(a) * d, y: top - h / 2, z: cz + Math.sin(a) * d, sx: 18 + R() * 22, sy: h, sz: 18 + R() * 22, ry: R() });
    }
    inst(group, new THREE.BoxGeometry(1, 1, 1), bm, blds, false);
    // a few tower-top aircraft warning lights
    const beacons = blds.filter((_, k) => k % 5 === 0).map((bd) => ({ x: bd.x, y: bd.y + bd.sy / 2 + 1, z: bd.z }));
    inst(group, new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }), beacons, false);
    const place = placer(t, R);
    // AC units with fans, a water tower, an antenna mast, a helipad
    const ac = [], fans = [];
    for (let i = 0; i < 6; i++) { const p = place(6, 4, 2); if (!p) break; ac.push({ x: p.x, y: 3, z: p.z, ry: R() * 3 }); fans.push({ x: p.x, y: 6.05, z: p.z }); }
    inst(group, new THREE.BoxGeometry(9, 6, 7), std(0x9aa3ad, { metalness: 0.5, roughness: 0.5 }), ac);
    inst(group, new THREE.CylinderGeometry(2.6, 2.6, 0.2, 18), std(0x2a2f36, { metalness: 0.6 }), fans, false);
    const pw = place(9, 4, 2);
    if (pw) {
      const tower = new THREE.Group(), wood = std(0x6d4c3a);
      for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) tower.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 14, 6), std(0x333333), x, 7, z));
      tower.add(mesh(new THREE.CylinderGeometry(6, 6, 11, 20), wood, 0, 19.5, 0));
      tower.add(mesh(new THREE.ConeGeometry(6.6, 4, 20), wood, 0, 27, 0));
      tower.position.set(pw.x, 0, pw.z);
      group.add(tower);
    }
    const pm = place(3, 2, 1);
    if (pm) {
      group.add(mesh(new THREE.CylinderGeometry(0.35, 0.6, 40, 6), std(0xb0b6bd, { metalness: 0.7 }), pm.x, 20, pm.z));
      group.add(mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }), pm.x, 40.5, pm.z));
    }
    const ph = place(15, 2, 2);
    if (ph) {
      const pad2 = mesh(new THREE.CircleGeometry(14, 36), std(0x2b2f38, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), ph.x, -0.04, ph.z);
      pad2.rotation.x = -Math.PI / 2; group.add(pad2);
      const ring = mesh(new THREE.TorusGeometry(11.5, 0.5, 4, 40), new THREE.MeshBasicMaterial({ color: 0xffd600, toneMapped: false }), ph.x, 0, ph.z);
      ring.rotation.x = Math.PI / 2; group.add(ring);
      const h = new THREE.Group();
      for (const x of [-3, 3]) h.add(mesh(new THREE.BoxGeometry(1.4, 0.1, 9), new THREE.MeshBasicMaterial({ color: 0xffffff }), x, 0.02, 0));
      h.add(mesh(new THREE.BoxGeometry(6, 0.1, 1.4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, 0.02, 0));
      h.position.set(ph.x, 0, ph.z); group.add(h);
    }
    // Neon billboard on the far parapet
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(70, 12), new THREE.MeshBasicMaterial({ map: textTex('TINY TRUCKS', '#0a0618', '#ff3df0'), toneMapped: false }));
    sign.position.set(cx, 16, z1 + 1);
    sign.rotation.y = Math.PI;
    group.add(sign);
    for (const x of [-30, 30]) group.add(mesh(new THREE.BoxGeometry(1.2, 22, 1.2), std(0x30343c, { metalness: 0.6 }), cx + x, 8, z1 + 1.5));
  },

  construction(t, group, R) {
    const place = placer(t, R);
    const yellow = std(0xf9a825, { roughness: 0.55 }), dark = std(0x2b2b2b, { roughness: 0.8 });
    // Giant excavator: tracks, cab, boom + arm + bucket
    const pe = place(22, 22, 3);
    if (pe) {
      const ex = new THREE.Group();
      for (const z of [-8, 8]) ex.add(mesh(new THREE.BoxGeometry(34, 7, 6), dark, 0, 3.5, z));
      const top = new THREE.Group();
      top.add(mesh(new THREE.BoxGeometry(24, 9, 18), yellow, -2, 11.5, 0));
      top.add(mesh(new THREE.BoxGeometry(9, 10, 8), yellow, 6, 21, -5));
      top.add(mesh(new THREE.BoxGeometry(8.5, 7, 7.6), std(0x24406e, { roughness: 0.1, metalness: 0.6 }), 6.4, 22, -5));
      const boom = mesh(new THREE.BoxGeometry(30, 4, 3.5), yellow, 22, 26, 3); boom.rotation.z = 0.55; top.add(boom);
      const arm = mesh(new THREE.BoxGeometry(22, 3, 3), yellow, 40, 22, 3); arm.rotation.z = -1.05; top.add(arm);
      const bucket = mesh(new THREE.BoxGeometry(7, 6, 8), dark, 45, 8, 3); bucket.rotation.z = 0.4; top.add(bucket);
      top.rotation.y = R() * 6;
      ex.add(top);
      ex.position.set(pe.x, 0, pe.z); ex.rotation.y = R() * 6;
      group.add(ex);
    }
    // Dump truck
    const pd = place(20, 22, 3);
    if (pd) {
      const dt = new THREE.Group();
      dt.add(mesh(new THREE.BoxGeometry(30, 4, 14), dark, 0, 9, 0));
      dt.add(mesh(new THREE.BoxGeometry(10, 12, 14), yellow, 11, 17, 0));
      dt.add(mesh(new THREE.BoxGeometry(9.5, 5, 13.6), std(0x24406e, { roughness: 0.1, metalness: 0.6 }), 11.4, 20, 0));
      const bed = mesh(new THREE.BoxGeometry(20, 9, 15), yellow, -5, 16, 0); bed.rotation.z = 0.08; dt.add(bed);
      dt.add(mesh(new THREE.SphereGeometry(6, 10, 8).scale(1.4, 0.6, 1), std(0xa08058, { flatShading: true }), -5, 21, 0)); // load of dirt
      for (const x of [-10, 10]) for (const z of [-8, 8]) { const w = mesh(new THREE.TorusGeometry(4.2, 2.2, 10, 20), dark, x, 6.4, z); dt.add(w); }
      dt.position.set(pd.x, 0, pd.z); dt.rotation.y = R() * 6;
      group.add(dt);
    }
    // Pipe stacks, sand & gravel piles, I-beams, a portable toilet, cones, safety fence
    const pipes = [];
    for (let i = 0; i < 3; i++) {
      const p = place(12, 14, 2);
      if (!p) break;
      const ry = R() * 3;
      for (let k = 0; k < 3; k++) pipes.push({ x: p.x + Math.cos(ry) * (k - 1) * 7.6, y: 3.6, z: p.z - Math.sin(ry) * (k - 1) * 7.6, rx: Math.PI / 2, ry });
      pipes.push({ x: p.x + Math.cos(ry) * -3.8, y: 10.4, z: p.z - Math.sin(ry) * -3.8, rx: Math.PI / 2, ry }, { x: p.x + Math.cos(ry) * 3.8, y: 10.4, z: p.z - Math.sin(ry) * 3.8, rx: Math.PI / 2, ry });
    }
    inst(group, new THREE.CylinderGeometry(3.6, 3.6, 16, 18, 1, true), std(0x9e9e9e, { side: THREE.DoubleSide, roughness: 0.85 }), pipes);
    const piles = [];
    for (let i = 0; i < 5; i++) { const p = place(10, 26, 2); if (p) piles.push({ x: p.x, y: 4, z: p.z, sx: 9 + R() * 4, sy: 8 + R() * 5, sz: 9 + R() * 4, color: [0xc8a874, 0x9a9184][i % 2] }); }
    inst(group, new THREE.ConeGeometry(1, 1, 14), std(0xffffff, { flatShading: true, roughness: 1 }), piles);
    const beams = [];
    for (let i = 0; i < 2; i++) { const p = place(9, 10, 1); if (!p) break; const ry = R() * 3; for (let k = 0; k < 4; k++) beams.push({ x: p.x, y: 0.9 + k * 1.8, z: p.z, ry: ry + (R() - 0.5) * 0.1 }); }
    inst(group, new THREE.BoxGeometry(1.6, 1.6, 18), std(0xb23b2a, { metalness: 0.5, roughness: 0.6 }), beams);
    const pt = place(4, 12, 1);
    if (pt) group.add(mesh(new THREE.BoxGeometry(6, 13, 6), std(0x1e88e5), pt.x, 6.5, pt.z));
    const cones = [];
    t._scatter(R, 30, 1.5, 12, (x, z) => cones.push({ x, y: 1.5, z }));
    inst(group, new THREE.ConeGeometry(1.1, 3, 14), std(0xff6d00), cones);
    const b = t.bounds(), fence = [], pad = 34;
    for (let a = b.minX - pad; a < b.maxX + pad; a += 4) for (const zz of [b.minZ - pad, b.maxZ + pad]) fence.push({ x: a, y: 3, z: zz });
    for (let a = b.minZ - pad; a < b.maxZ + pad; a += 4) for (const xx of [b.minX - pad, b.maxX + pad]) fence.push({ x: xx, y: 3, z: a, ry: Math.PI / 2 });
    inst(group, new THREE.BoxGeometry(3.8, 6, 0.2), std(0xff6d00, { transparent: true, opacity: 0.85 }), fence, false);
  },

  bathroom(t, group, R) {
    const room = roomShell(t, group, { color: 0xd7eef0, extra: { z1: 36 } });
    const place = placer(t, R);
    const white = std(0xf7f9fa, { roughness: 0.25, metalness: 0.05 });
    // Bathtub against the far wall, with water and a duck in it
    const tubW = Math.min(110, room.x1 - room.x0 - 60);
    const tub = new THREE.Group();
    tub.add(mesh(new THREE.BoxGeometry(tubW, 26, 34), white, 0, 13, 0));
    const water = mesh(new THREE.BoxGeometry(tubW - 6, 1, 28), std(0x7fc8e8, { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.9 }), 0, 25, 0);
    tub.add(water);
    tub.add(mesh(new THREE.CylinderGeometry(1.2, 1.2, 10, 10), std(0xcfd8dc, { metalness: 0.9, roughness: 0.15 }), tubW / 2 - 8, 31, 12)); // tap
    tub.position.set(room.cx, 0, room.z1 - 18);
    group.add(tub);
    // Toilet + sink cabinet with mirror
    const toilet = new THREE.Group();
    toilet.add(mesh(new THREE.CylinderGeometry(7, 6, 16, 20), white, 0, 8, 0));
    toilet.add(mesh(new THREE.CylinderGeometry(8, 8, 1.6, 22), white, 0, 16.8, 2));
    toilet.add(mesh(new THREE.BoxGeometry(16, 20, 7), white, 0, 22, -9));
    toilet.position.set(room.x0 + 14, 0, room.z1 - 16);
    group.add(toilet);
    group.add(mesh(new THREE.BoxGeometry(36, 30, 20), std(0x8d6e63, { roughness: 0.5 }), room.x1 - 26, 15, room.z1 - 11));
    group.add(mesh(new THREE.BoxGeometry(38, 3, 22), white, room.x1 - 26, 31.5, room.z1 - 11));
    group.add(mesh(new THREE.BoxGeometry(30, 24, 0.5), std(0xcfe8f2, { roughness: 0.02, metalness: 0.95 }), room.x1 - 26, 52, room.z1 - 0.6)); // mirror
    // Rubber ducks (big yellow toys), soap bars, shampoo bottles, rolled towels
    const duckBodies = [], duckHeads = [], beaks = [];
    const addDuck = (x, y, z, s, ry) => {
      duckBodies.push({ x, y: y + 2.2 * s, z, s, sx: 3.2 * s, sy: 2.4 * s, sz: 2.6 * s, ry });
      duckHeads.push({ x: x + Math.sin(ry) * 1.6 * s, y: y + 5 * s, z: z + Math.cos(ry) * 1.6 * s, s: 1.6 * s });
      beaks.push({ x: x + Math.sin(ry) * 3.1 * s, y: y + 4.8 * s, z: z + Math.cos(ry) * 3.1 * s, sx: 0.9 * s, sy: 0.4 * s, sz: 1.2 * s, ry });
    };
    for (let i = 0; i < 7; i++) { const p = place(4.5, 12, 1); if (p) addDuck(p.x, 0, p.z, 1 + R() * 0.4, R() * 6); }
    addDuck(room.cx - 12, 25.5, room.z1 - 18, 1.2, 1.2);
    inst(group, new THREE.SphereGeometry(1, 16, 12), std(0xffd600, { roughness: 0.35 }), duckBodies);
    inst(group, new THREE.SphereGeometry(1, 14, 10), std(0xffd600, { roughness: 0.35 }), duckHeads);
    inst(group, new THREE.SphereGeometry(1, 10, 8), std(0xff6d00), beaks);
    const bottles = [], caps = [], towels = [];
    for (let i = 0; i < 6; i++) { const p = place(2.5, 10, 1); if (!p) break; const h = 8 + R() * 5; bottles.push({ x: p.x, y: h / 2, z: p.z, sy: h, color: [0x7e57c2, 0x26a69a, 0xec407a][i % 3] }); caps.push({ x: p.x, y: h + 0.6, z: p.z }); }
    for (let i = 0; i < 4; i++) { const p = place(4, 10, 1); if (p) towels.push({ x: p.x, y: 3, z: p.z, rx: Math.PI / 2, ry: R() * 3, color: [0xf48fb1, 0x80deea, 0xffffff, 0xfff59d][i] }); }
    inst(group, new THREE.CylinderGeometry(1.4, 1.6, 1, 14), std(0xffffff, { roughness: 0.3 }), bottles);
    inst(group, new THREE.CylinderGeometry(0.7, 0.9, 1.2, 10), std(0x263238), caps);
    inst(group, new THREE.CylinderGeometry(3, 3, 9, 18), std(0xffffff, { roughness: 1 }), towels);
  },
});

/** A canvas text texture (signs). */
function textTex(text, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 176;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.font = 'bold italic 120px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = fg; g.shadowBlur = 30;
  g.fillStyle = fg; g.fillText(text, c.width / 2, c.height / 2 + 6);
  g.shadowBlur = 0; g.fillStyle = '#fff6ff'; g.fillText(text, c.width / 2, c.height / 2 + 6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A toy brick: box with studs on top, base at -h/2. */
export function brickGeo(w, h, d) {
  const parts = [new THREE.BoxGeometry(w, h, d)];
  const nx = Math.max(1, Math.round(w / 1)), nz = Math.max(1, Math.round(d / 1));
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const s = new THREE.CylinderGeometry(0.28, 0.28, 0.3, 10);
    s.translate(-w / 2 + (i + 0.5) * (w / nx), h / 2 + 0.15, -d / 2 + (k + 0.5) * (d / nz));
    parts.push(s);
  }
  return mergeAll(parts);
}

function mergeAll(geos) {
  // minimal merge (positions + normals) to avoid another import
  let count = 0;
  const flat = geos.map((g) => { const n = g.toNonIndexed(); count += n.attributes.position.count; return n; });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of flat) { pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.array.length; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
