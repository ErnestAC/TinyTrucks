import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Vehicle specs. Units: game metres; a touring car is ~2.1 long.
// grip = how fast sideways slip is killed (higher = more planted)
// offroad = 0..1, how little grass/dirt slows the vehicle
// ---------------------------------------------------------------------------
export const VEHICLES = [
  {
    id: 'buggy', name: 'Sand Viper', kind: '1/10 Buggy', body: 'buggy',
    color: 0x1e88ff, accent: 0xffcc00, rim: 0xeeeeee,
    maxSpeed: 30, accel: 22, grip: 8.5, steer: 0.62, offroad: 0.8, bounce: 0.35,
    wheelR: 0.36, wheelW: 0.3, wheelbase: 1.45, track: 1.15, ride: 0.32, knobby: true,
  },
  {
    id: 'touring', name: 'Volt GT', kind: 'Touring Car', body: 'touring',
    color: 0xe53935, accent: 0xffffff, rim: 0xcccccc,
    maxSpeed: 32.5, accel: 22, grip: 9.8, steer: 0.5, offroad: 0.3, bounce: 0.15,
    wheelR: 0.3, wheelW: 0.26, wheelbase: 1.35, track: 1.0, ride: 0.12, knobby: false,
  },
  {
    id: 'drift', name: 'Sideways S', kind: 'Drift Car', body: 'drift',
    color: 0x8e24aa, accent: 0x00e5ff, rim: 0xffd54f,
    maxSpeed: 31.5, accel: 21, grip: 6.2, steer: 0.75, offroad: 0.35, bounce: 0.15,
    wheelR: 0.29, wheelW: 0.28, wheelbase: 1.4, track: 1.05, ride: 0.1, knobby: false,
  },
  {
    id: 'rally', name: 'Gravel King', kind: 'Rally Car', body: 'rally',
    color: 0xf5f5f5, accent: 0x1565c0, rim: 0xffb300,
    maxSpeed: 31, accel: 20, grip: 8.5, steer: 0.58, offroad: 0.7, bounce: 0.25,
    wheelR: 0.33, wheelW: 0.26, wheelbase: 1.3, track: 1.0, ride: 0.2, knobby: true,
  },
  {
    id: 'sct', name: 'Dust Hauler', kind: 'Short Course Truck', body: 'sct',
    color: 0x43a047, accent: 0x212121, rim: 0xb0b6bd,
    maxSpeed: 29, accel: 19, grip: 7.5, steer: 0.56, offroad: 0.9, bounce: 0.4,
    wheelR: 0.42, wheelW: 0.34, wheelbase: 1.5, track: 1.2, ride: 0.3, knobby: true,
  },
  {
    id: 'monster', name: 'Big Stomp', kind: 'Monster Truck', body: 'monster',
    color: 0xff6d00, accent: 0x111111, rim: 0xb0bec5,
    maxSpeed: 28.5, accel: 18, grip: 7.0, steer: 0.52, offroad: 1.0, bounce: 0.6,
    wheelR: 0.62, wheelW: 0.48, wheelbase: 1.55, track: 1.45, ride: 0.75, knobby: true,
  },
  {
    id: 'formula', name: 'Apex F1', kind: 'Formula Pan Car', body: 'formula',
    color: 0x00bfa5, accent: 0xffffff, rim: 0x2b2f36,
    maxSpeed: 35, accel: 24, grip: 11, steer: 0.48, offroad: 0.12, bounce: 0.1,
    wheelR: 0.27, wheelW: 0.32, wheelbase: 1.55, track: 1.12, ride: 0.06, knobby: false,
  },
  {
    id: 'stadium', name: 'Rattler ST', kind: 'Stadium Truck', body: 'stadium',
    color: 0xffd600, accent: 0x212121, rim: 0xe0e0e0,
    maxSpeed: 30, accel: 21, grip: 8, steer: 0.6, offroad: 0.85, bounce: 0.45,
    wheelR: 0.45, wheelW: 0.36, wheelbase: 1.45, track: 1.28, ride: 0.38, knobby: true,
  },
  {
    id: 'crawler', name: 'Trail Goat', kind: 'Rock Crawler', body: 'crawler',
    color: 0x546e7a, accent: 0xff6f00, rim: 0xffb300,
    maxSpeed: 26.5, accel: 17, grip: 10, steer: 0.68, offroad: 1.0, bounce: 0.5,
    wheelR: 0.52, wheelW: 0.34, wheelbase: 1.5, track: 1.26, ride: 0.55, knobby: true,
  },
  {
    id: 'drag', name: 'Quarter Miler', kind: 'Pro-Mod Drag Car', body: 'drag',
    color: 0x1c1c1f, accent: 0xff6d00, rim: 0xd0d4d9,
    maxSpeed: 38, accel: 27, grip: 7, steer: 0.36, offroad: 0.2, bounce: 0.15,
    wheelR: 0.37, wheelW: 0.42, frontScale: 0.58, wheelbase: 1.9, track: 1.04, ride: 0.1, knobby: false,
  },
  {
    id: 'mini', name: 'Pocket Rocket', kind: 'Mini Hatch', body: 'mini',
    color: 0x29b6f6, accent: 0xffffff, rim: 0xf5f5f5,
    maxSpeed: 30, accel: 24, grip: 11.5, steer: 0.8, offroad: 0.4, bounce: 0.2,
    wheelR: 0.27, wheelW: 0.24, wheelbase: 1.1, track: 0.95, ride: 0.1, knobby: false,
  },
  {
    id: 'trophy', name: 'Baja King', kind: 'Trophy Truck', body: 'trophy',
    color: 0x0d47a1, accent: 0xffc400, rim: 0xd4d4d4,
    maxSpeed: 32, accel: 21, grip: 8, steer: 0.55, offroad: 0.95, bounce: 0.45,
    wheelR: 0.46, wheelW: 0.34, wheelbase: 1.75, track: 1.36, ride: 0.45, knobby: true,
  },
];

export function vehicleStats(v) {
  return {
    Speed: (v.maxSpeed - 22) / 13,
    Accel: (v.accel - 13) / 11,
    Handling: Math.min(1, (v.grip / 11) * 0.6 + (v.steer / 0.75) * 0.4),
    'Off-road': v.offroad,
  };
}

// ---------------------------------------------------------------------------
// Model construction
//
// Parts are collected per parent (the sprung `body`, or the unsprung `root`) and per
// material kind, then merged into one mesh per (parent, kind) with vertex colours.
// A detailed car is ~15 draw calls instead of ~40.
// ---------------------------------------------------------------------------
const V3 = THREE.Vector3;
const KINDS = {
  paint: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3 }),
  matte: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }),
  metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.85 }),
  rubber: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }),
  glass: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.7 }),
  light: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
};
const kindMats = {};
const kindMat = (k) => (kindMats[k] ||= KINDS[k]());
const NO_SHADOW = new Set(['glass', 'light']);

class PartList {
  constructor() { this.parts = []; }
  add(kind, geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new THREE.Matrix4().compose(new V3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new V3(...scale));
    this.parts.push({ kind, geo, color, m });
  }
  addM(kind, geo, color, matrix) { this.parts.push({ kind, geo, color, m: matrix }); }
  box(kind, color, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { this.add(kind, new THREE.BoxGeometry(w, h, d), color, [x, y, z], [rx, ry, rz]); }
  /** Cylinder along an axis ('x' | 'y' | 'z'). */
  cyl(kind, color, r, len, x, y, z, axis = 'y', seg = 14, r2 = r) {
    const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    this.add(kind, new THREE.CylinderGeometry(r2, r, len, seg), color, [x, y, z], rot);
  }
  /** A flat stripe laid along a profile segment [z, y] -> [z, y], raised by `off` (the body bevel). */
  stripe(kind, color, width, [z1, y1], [z2, y2], off, x = 0) {
    const len = Math.hypot(z2 - z1, y2 - y1);
    this.box(kind, color, width, 0.012, len, x, (y1 + y2) / 2 + off, (z1 + z2) / 2, Math.atan2(y1 - y2, z2 - z1));
  }
  /** A round bar between two points. */
  beam(kind, color, a, b, r, seg = 8) {
    const dir = new V3().subVectors(b, a);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(new V3().addVectors(a, b).multiplyScalar(0.5), q, new V3(1, 1, 1));
    this.addM(kind, new THREE.CylinderGeometry(r, r, len, seg), color, m);
  }
  /** Side profile ([z, y] points) extruded across the width, centred on x = 0. */
  extrude(kind, color, points, width, bevel = 0.04, y0 = 0) {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const depth = Math.max(0.01, width - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
    geo.rotateY(-Math.PI / 2);
    geo.translate(depth / 2, y0, 0);
    this.add(kind, geo, color);
  }

  /** Merge into one mesh per material kind and add them to `parent`. */
  build(parent, castShadow = true) {
    const buckets = new Map();
    for (const p of this.parts) {
      let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      g.clearGroups();
      g.applyMatrix4(p.m);
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      const c = new THREE.Color(p.color);
      const n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (!buckets.has(p.kind)) buckets.set(p.kind, []);
      buckets.get(p.kind).push(g);
    }
    for (const [kind, geos] of buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), kindMat(kind));
      mesh.castShadow = castShadow && !NO_SHADOW.has(kind);
      parent.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------
// Wheels: rounded tyre (lathe profile with bulging sidewalls), optional knobbly tread,
// 6-spoke rim with its face on the outside of the car, hex hub nut.
// ---------------------------------------------------------------------------
const wheelCache = new Map();
function wheelGeometries(spec) {
  const R = spec.wheelR, W = spec.wheelW, knobby = spec.knobby;
  const key = `${R}|${W}|${knobby}|${spec.rim}`;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const tyre = new PartList(), rim = new PartList();
  const Ri = R * 0.64, h = W / 2, Ro = knobby ? R * 0.93 : R;
  const prof = [[Ri, -h], [Ro * 0.88, -h], [Ro * 0.97, -h * 0.82], [Ro, -h * 0.5], [Ro, h * 0.5], [Ro * 0.97, h * 0.82], [Ro * 0.88, h], [Ri, h]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 30);
  tyre.add('rubber', lathe, 0x1c1c1c, [0, 0, 0], [0, 0, Math.PI / 2]); // axle along X
  if (knobby) {
    const n = Math.round(16 + R * 12);
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2, side = i % 2 ? 1 : -1;
      // knob: radial block on the tread, staggered left/right; built around the X axle
      tyre.add('rubber', new THREE.BoxGeometry(W * 0.42, R * 0.13, R * 0.2), 0x222222,
        [side * W * 0.24, Math.cos(a) * R * 0.955, Math.sin(a) * R * 0.955], [a, 0, 0]);
    }
  } else {
    // slick: a thin lighter band so rotation is still readable
    tyre.add('rubber', new THREE.CylinderGeometry(R * 1.001, R * 1.001, W * 0.06, 30, 1, true), 0x3a3a3a, [W * 0.3, 0, 0], [0, 0, Math.PI / 2]);
  }
  // Rim: barrel + outer face (on +X) with 6 spokes + hex nut
  rim.add('metal', new THREE.CylinderGeometry(Ri, Ri, W * 0.86, 22, 1, true), 0x8a8f96, [0, 0, 0], [0, 0, Math.PI / 2]);
  rim.add('metal', new THREE.TorusGeometry(Ri * 0.96, Ri * 0.08, 6, 22), spec.rim, [W * 0.43, 0, 0], [0, Math.PI / 2, 0]);
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.92, Ri * 0.92, 0.01, 22), 0x2a2d31, [W * 0.36, 0, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rim.add('metal', new THREE.BoxGeometry(W * 0.12, Ri * 0.82, Ri * 0.17), spec.rim,
      [W * 0.4, Math.cos(a) * Ri * 0.46, Math.sin(a) * Ri * 0.46], [a, 0, 0]);
  }
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.26, Ri * 0.26, W * 0.2, 6), 0xd8dde3, [W * 0.44, 0, 0], [0, 0, Math.PI / 2]);
  const res = { tyre, rim };
  wheelCache.set(key, res);
  return res;
}

function makeWheel(spec, outerSign) {
  const pivot = new THREE.Group(); // steering
  const spin = new THREE.Group();  // rolling about X
  const flip = new THREE.Group();  // puts the rim face on the outside
  if (outerSign < 0) flip.rotation.y = Math.PI;
  pivot.add(spin); spin.add(flip);
  const { tyre, rim } = wheelGeometries(spec);
  tyre.build(flip); rim.build(flip);
  return { pivot, spin };
}

// ---------------------------------------------------------------------------
// Race-number decal (door panel): stripes + number roundel, drawn on a canvas.
// ---------------------------------------------------------------------------
const decalCache = new Map();
function decalMaterial(number, accent, dark) {
  const key = `${number}|${accent}|${dark}`;
  if (decalCache.has(key)) return decalCache.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  const acc = '#' + new THREE.Color(accent).getHexString();
  // two speed stripes
  g.fillStyle = acc;
  g.beginPath(); g.moveTo(0, 30); g.lineTo(150, 30); g.lineTo(138, 46); g.lineTo(0, 46); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath(); g.moveTo(0, 52); g.lineTo(132, 52); g.lineTo(124, 62); g.lineTo(0, 62); g.fill();
  // number roundel
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(196, 48, 40, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = dark; g.stroke();
  g.fillStyle = dark;
  g.font = 'bold 54px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(number), 196, 51);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  decalCache.set(key, mat);
  return mat;
}

/** Number decals on both sides of the body at half-width `hw`. */
function addDecals(body, mat, hw, y, z, w = 0.9, h = 0.34) {
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(s * (hw + 0.004), y, z);
    m.rotation.y = s * Math.PI / 2;
    body.add(m);
  }
}

/** Exposed RC suspension for one corner: lower A-arm, shock with coil spring. (root coords) */
function corner(P, spec, side, front, { towerY, innerX, springColor }) {
  const R = spec.wheelR, tw = spec.track * (spec.body === 'buggy' && !front ? 1.08 : 1);
  const z = (front ? 1 : -1) * spec.wheelbase / 2;
  const hub = new V3(side * (tw / 2 - spec.wheelW * 0.5), R - 0.03, z);
  const inner = new V3(side * innerX, R - 0.06, z);
  P.beam('matte', 0x1d1f22, inner, hub, 0.028);
  P.beam('matte', 0x1d1f22, new V3(inner.x, inner.y + 0.12, z), new V3(hub.x * 0.92, hub.y + 0.1, z), 0.02); // upper link
  const top = new V3(side * innerX * 1.25, towerY, z + (front ? -0.06 : 0.06));
  const bot = new V3().lerpVectors(inner, hub, 0.72).add(new V3(0, 0.03, 0));
  P.beam('metal', 0xc8ccd2, top, bot, 0.026);
  // coil spring: stacked rings around the upper part of the shock
  const dir = new V3().subVectors(bot, top);
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), dir.clone().normalize());
  for (let i = 0; i < 7; i++) {
    const p = new V3().copy(top).addScaledVector(dir, 0.12 + i * 0.1);
    P.addM('paint', new THREE.TorusGeometry(0.05, 0.013, 4, 10), springColor, new THREE.Matrix4().compose(p, q, new V3(1, 1, 1)));
  }
}

/**
 * Build a vehicle model. Returns { root, body, wheels:[{pivot, spin, front, side}] }.
 * opts.number: race number on the doors (default 7 — the player's number, as on the app icon).
 */
export function buildVehicle(spec, colorOverride, opts = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group(); // sprung: pitches / rolls / bounces
  root.add(body);
  body.position.y = spec.ride;
  const B = new PartList(), Rt = new PartList();
  const main = colorOverride ?? spec.color, acc = spec.accent, R = spec.wheelR;
  const dark = 0x1d1f22, chrome = 0xdfe3e8;
  const number = opts.number ?? 7;
  const lightW = 0xfff4d2, lightR = 0xff2a2a;
  const decalDark = '#1a2a52';
  const yW = R - spec.ride; // wheel-centre height in body coords

  // Fender lip around each wheel (half torus facing outwards)
  const arches = (hw, tube, color = dark, kind = 'matte') => {
    for (const zf of [1, -1]) for (const s of [-1, 1]) {
      const r = zf > 0 ? R * (spec.frontScale ?? 1) : R; // each arch hugs its own wheel (drag car: small fronts)
      B.add(kind, new THREE.TorusGeometry(r + 0.03, tube, 6, 18, Math.PI), color, [s * hw, r - spec.ride, zf * spec.wheelbase / 2], [0, Math.PI / 2, 0]);
    }
  };
  const bodyClips = (pts) => pts.forEach(([x, y, z]) => B.cyl('metal', 0xf2f2f2, 0.018, 0.08, x, y, z, 'y', 6));

  switch (spec.body) {
    case 'touring':
    case 'drift': {
      const wide = spec.body === 'drift' ? 1.12 : 1;
      const hw = 0.5 * wide;
      B.extrude('paint', main, [[-1.07, 0.04], [-1.1, 0.18], [-1.06, 0.36], [-0.9, 0.42], [0.38, 0.39], [0.85, 0.33], [1.05, 0.26], [1.1, 0.14], [1.06, 0.04]], 1.0 * wide, 0.05);
      B.extrude('glass', 0x24406e, [[-0.86, 0.41], [-0.52, 0.66], [0.02, 0.66], [0.44, 0.39]], 0.84 * wide, 0.02);
      B.extrude('paint', main, [[-0.5, 0.64], [-0.48, 0.69], [0.0, 0.69], [0.03, 0.64]], 0.86 * wide, 0.02);
      // stripes: one along the roof, one laid on the sloping bonnet (0.38,0.39) -> (1.05,0.26)
      B.box('paint', acc, 0.16, 0.012, 0.5, 0, 0.714, -0.24); // roof top = 0.69 + 0.02 bevel
      // bonnet stripe follows both profile segments (the bonnet kinks at z = 0.85)
      B.stripe('paint', acc, 0.16, [0.38, 0.39], [0.85, 0.33], 0.056);
      B.stripe('paint', acc, 0.16, [0.85, 0.33], [1.05, 0.26], 0.056);
      B.box('matte', dark, 0.96 * wide, 0.03, 0.18, 0, 0.04, 1.1); // splitter
      for (const s of [-1, 1]) B.box('matte', dark, 0.04, 0.06, 1.2, s * (hw + 0.03), 0.06, 0); // side skirts
      B.box('matte', dark, 0.5, 0.08, 0.02, 0, 0.17, 1.115); // grille
      for (const s of [-1, 1]) {
        B.box('light', lightW, 0.24, 0.055, 0.04, s * 0.3, 0.27, 1.07, -0.35);
        B.box('light', lightR, 0.22, 0.055, 0.03, s * 0.32, 0.36, -1.1);
        B.box('paint', main, 0.1, 0.06, 0.06, s * (0.47 * wide), 0.5, 0.3); // mirrors
        B.box('matte', dark, 0.06, 0.02, 0.03, s * (0.42 * wide), 0.48, 0.3);
      }
      B.cyl('metal', chrome, 0.04, 0.14, 0.3, 0.1, -1.1, 'z', 10);
      // rear wing
      const wingW = spec.body === 'drift' ? 1.2 : 1.0;
      B.box('paint', acc, wingW, 0.03, 0.27, 0, 0.72, -0.98, -0.1);
      for (const s of [-1, 1]) {
        B.box('paint', acc, 0.02, 0.15, 0.32, s * wingW / 2, 0.7, -0.98);
        B.box('matte', dark, 0.04, 0.26, 0.08, s * 0.3, 0.56, -0.95);
      }
      // drift car: chunky widebody arches in body colour; touring: slim black lips
      if (spec.body === 'drift') arches(hw + 0.02, 0.07, main, 'paint'); else arches(hw + 0.01, 0.028);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.24, -0.08, 0.86, 0.3);
      break;
    }
    case 'rally': {
      const hw = 0.5;
      B.extrude('paint', main, [[-0.95, 0.04], [-0.98, 0.22], [-0.95, 0.43], [0.35, 0.41], [0.88, 0.34], [1.02, 0.24], [1.03, 0.06]], 1.0, 0.05);
      B.extrude('glass', 0x24406e, [[-0.94, 0.42], [-0.84, 0.72], [0.0, 0.72], [0.38, 0.4]], 0.9, 0.02);
      B.extrude('paint', main, [[-0.86, 0.7], [-0.86, 0.75], [-0.02, 0.75], [0.0, 0.7]], 0.92, 0.02);
      B.box('paint', acc, 1.04, 0.1, 1.7, 0, 0.13, 0.05); // lower livery band
      B.box('matte', dark, 0.26, 0.07, 0.32, 0, 0.79, -0.28); // roof scoop
      B.box('paint', acc, 0.92, 0.04, 0.2, 0, 0.78, -0.97); // roof spoiler
      // bonnet light pod
      B.box('matte', dark, 0.92, 0.12, 0.08, 0, 0.36, 1.03);
      for (let i = 0; i < 4; i++) B.cyl('light', 0xfff3b0, 0.065, 0.03, -0.33 + i * 0.22, 0.36, 1.075, 'z', 12);
      for (const s of [-1, 1]) {
        B.box('light', lightR, 0.18, 0.06, 0.03, s * 0.34, 0.36, -0.97);
        B.box('matte', dark, 0.24, 0.2, 0.02, s * 0.42, 0.02, -0.78); // mud flaps
        B.box('paint', main, 0.09, 0.06, 0.06, s * 0.48, 0.52, 0.3);
      }
      B.cyl('metal', chrome, 0.045, 0.14, -0.3, 0.1, -1.0, 'z', 10);
      arches(hw + 0.01, 0.03);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.27, -0.12, 0.82, 0.3);
      break;
    }
    case 'sct':
    case 'monster': {
      const mono = spec.body === 'monster';
      const k = mono ? 0.95 : 1;
      const hw = 0.62 * k;
      const S = (pts) => pts.map(([z, y]) => [z * k, y * k]);
      B.extrude('paint', main, S([[-1.12, 0.0], [-1.14, 0.3], [-1.12, 0.5], [0.45, 0.5], [0.95, 0.46], [1.14, 0.32], [1.15, 0.02]]), 1.24 * k, 0.05);
      B.extrude('glass', 0x24406e, S([[-0.46, 0.49], [-0.4, 0.86], [0.2, 0.86], [0.47, 0.49]]), 1.04 * k, 0.02);
      B.extrude('paint', main, S([[-0.42, 0.84], [-0.42, 0.9], [0.18, 0.9], [0.18, 0.84]]), 1.08 * k, 0.02);
      B.box('matte', dark, 1.04 * k, 0.05, 0.6 * k, 0, 0.5 * k, -0.78 * k); // bed liner
      B.box('paint', acc, 1.26 * k, 0.09, 1.5 * k, 0, 0.17 * k, 0.05); // side band
      for (const s of [-1, 1]) {
        B.box('light', lightW, 0.2, 0.08, 0.03, s * 0.38 * k, 0.34 * k, 1.155 * k);
        B.box('light', lightR, 0.12, 0.12, 0.03, s * 0.5 * k, 0.32 * k, -1.14 * k);
      }
      if (mono) {
        B.box('matte', dark, 0.7, 0.06, 0.1, 0, 0.92, 0.08);
        for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.12, 0.08, 0.04, -0.27 + i * 0.18, 0.97, 0.1); // roof light bar
        B.box('metal', chrome, 1.1, 0.12, 0.08, 0, 0.1, 1.18); // chrome bumpers
        B.box('metal', chrome, 1.1, 0.12, 0.08, 0, 0.1, -1.12);
      } else {
        // bull bar + spare wheel in the bed
        B.add('metal', new THREE.TorusGeometry(0.35, 0.035, 6, 16, Math.PI), chrome, [0, 0.12, 1.18], [0, 0, 0]);
        B.box('metal', chrome, 0.9, 0.05, 0.05, 0, 0.12, 1.18);
        B.add('rubber', new THREE.TorusGeometry(0.2, 0.08, 8, 18), 0x1c1c1c, [0, 0.6, -0.8], [Math.PI / 2, 0, 0]);
        B.cyl('metal', spec.rim, 0.13, 0.08, 0, 0.6, -0.8, 'y', 12);
      }
      bodyClips([[0.35, 0.53 * k, 0.75 * k], [-0.35, 0.53 * k, 0.75 * k], [0.35, 0.53 * k, -1.0 * k], [-0.35, 0.53 * k, -1.0 * k]]);
      arches(hw + 0.02, mono ? 0.05 : 0.06, mono ? dark : acc);
      addDecals(body, decalMaterial(number, mono ? 0xffd600 : 0xffffff, decalDark), hw + 0.05, 0.3 * k, 0.05, 0.95, 0.36);
      if (mono) {
        // exposed chassis: rails, axles, 4-link bars and dual shocks per corner
        const yA = R;
        for (const s of [-1, 1]) Rt.box('matte', dark, 0.08, 0.1, 2.05, s * 0.28, yA + 0.12, 0);
        for (const zf of [1, -1]) {
          const z = zf * spec.wheelbase / 2;
          Rt.cyl('metal', 0x9aa0a6, 0.07, spec.track * 0.86, 0, yA, z, 'x', 10);
          Rt.cyl('metal', 0x9aa0a6, 0.16, 0.22, 0, yA, z, 'x', 14); // diff
          for (const s of [-1, 1]) {
            Rt.beam('matte', dark, new V3(s * 0.25, yA + 0.12, z - zf * 0.55), new V3(s * 0.32, yA + 0.02, z), 0.03); // links
            for (const o of [-0.09, 0.09]) {
              const top = new V3(s * 0.34, yA + 0.85, z + o), bot = new V3(s * (spec.track * 0.38), yA + 0.05, z + o);
              Rt.beam('metal', 0xc8ccd2, top, bot, 0.035);
              const dir = new V3().subVectors(bot, top), q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), dir.clone().normalize());
              for (let i = 0; i < 8; i++) Rt.addM('paint', new THREE.TorusGeometry(0.07, 0.016, 4, 10), 0xffd600, new THREE.Matrix4().compose(new V3().copy(top).addScaledVector(dir, 0.08 + i * 0.075), q, new V3(1, 1, 1)));
            }
          }
        }
      }
      break;
    }
    case 'formula': {
      // narrow monocoque, sidepods, airbox, driver helmet, front + rear wings, exposed slicks
      B.extrude('paint', main, [[-0.95, 0.05], [-0.95, 0.32], [-0.5, 0.36], [-0.1, 0.42], [0.35, 0.28], [1.05, 0.12], [1.13, 0.05]], 0.42, 0.04);
      B.extrude('paint', main, [[-0.75, 0.05], [-0.75, 0.24], [-0.2, 0.28], [0.25, 0.24], [0.32, 0.05]], 0.86, 0.04);
      B.extrude('paint', acc, [[-0.9, 0.3], [-0.32, 0.55], [-0.1, 0.55], [-0.05, 0.4]], 0.24, 0.03);
      B.box('matte', dark, 0.28, 0.04, 0.4, 0, 0.405, 0.1); // cockpit opening
      B.add('paint', new THREE.SphereGeometry(0.095, 14, 10), 0xffd600, [0, 0.48, 0.05]); // helmet
      B.box('glass', 0x24406e, 0.14, 0.04, 0.04, 0, 0.49, 0.13);
      // front wing with endplates
      B.box('paint', acc, 1.24, 0.03, 0.24, 0, 0.05, 1.08);
      for (const s of [-1, 1]) B.box('paint', main, 0.02, 0.1, 0.28, s * 0.62, 0.08, 1.08);
      // rear wing on twin pylons
      B.box('paint', acc, 1.02, 0.03, 0.3, 0, 0.62, -0.98, -0.12);
      for (const s of [-1, 1]) { B.box('paint', main, 0.02, 0.2, 0.34, s * 0.51, 0.58, -0.98); B.box('matte', dark, 0.04, 0.3, 0.06, s * 0.12, 0.45, -0.92); }
      B.box('light', lightR, 0.08, 0.05, 0.02, 0, 0.32, -0.96); // rain light
      addDecals(body, decalMaterial(number, acc, decalDark), 0.43 + 0.04, 0.15, -0.24, 0.5, 0.18);
      break;
    }
    case 'stadium': {
      // cab-forward truck shell over big exposed wheels, rear wing, exposed suspension
      const hw = 0.48;
      B.extrude('paint', main, [[-1.0, 0.05], [-1.02, 0.4], [0.55, 0.4], [0.98, 0.33], [1.06, 0.15], [1.0, 0.05]], 0.96, 0.05);
      B.extrude('glass', 0x24406e, [[-0.2, 0.39], [-0.12, 0.68], [0.35, 0.68], [0.58, 0.39]], 0.86, 0.02);
      B.extrude('paint', main, [[-0.14, 0.66], [-0.14, 0.71], [0.33, 0.71], [0.36, 0.66]], 0.88, 0.02);
      B.box('matte', dark, 0.8, 0.04, 0.55, 0, 0.42, -0.62); // bed
      B.box('paint', acc, 0.98, 0.07, 1.6, 0, 0.2, 0.05); // side band
      B.box('paint', acc, 1.05, 0.03, 0.34, 0, 0.82, -0.9, -0.1); // wing
      for (const s of [-1, 1]) {
        B.box('paint', acc, 0.03, 0.14, 0.36, s * 0.52, 0.8, -0.9);
        B.box('matte', dark, 0.04, 0.38, 0.06, s * 0.22, 0.6, -0.86);
        B.box('light', lightW, 0.16, 0.07, 0.03, s * 0.3, 0.27, 1.05);
        B.box('light', lightR, 0.12, 0.07, 0.03, s * 0.36, 0.33, -1.02);
      }
      bodyClips([[0.25, 0.43, 0.8], [-0.25, 0.43, 0.8], [0.25, 0.43, -0.92], [-0.25, 0.43, -0.92]]);
      arches(hw + 0.02, 0.05, acc, 'paint');
      for (const zf of [1, -1]) Rt.box('matte', dark, 0.6, 0.3, 0.04, 0, spec.ride + 0.2, zf * (spec.wheelbase / 2 - 0.1));
      for (const front of [true, false]) for (const sd of [-1, 1]) corner(Rt, spec, sd, front, { towerY: spec.ride + 0.32, innerX: 0.18, springColor: 0xff3b30 });
      addDecals(body, decalMaterial(number, 0xffffff, decalDark), hw + 0.05, 0.27, 0.2, 0.62, 0.24);
      break;
    }
    case 'crawler': {
      // boxy 4x4: tube roll cage, winch, spare on the back, solid axles with links + shocks
      const hw = 0.45;
      B.extrude('paint', main, [[-0.85, 0.05], [-0.88, 0.42], [0.25, 0.42], [0.85, 0.38], [0.92, 0.2], [0.88, 0.05]], 0.9, 0.05);
      B.extrude('glass', 0x24406e, [[0.2, 0.41], [0.12, 0.72], [0.16, 0.72], [0.27, 0.41]], 0.82, 0.015);
      B.box('matte', dark, 0.95, 0.12, 0.12, 0, 0.12, 0.96); // bumper
      B.box('matte', 0x3a3d42, 0.32, 0.12, 0.12, 0, 0.22, 0.97); // winch
      B.cyl('metal', chrome, 0.012, 0.3, 0, 0.22, 1.1, 'z', 6); // winch line
      const cage = (a, b) => B.beam('paint', acc, new V3(...a), new V3(...b), 0.028, 8);
      for (const sx of [-1, 1]) {
        const x = sx * 0.4;
        cage([x, 0.42, 0.18], [x, 0.85, 0.05]);
        cage([x, 0.42, -0.78], [x, 0.85, -0.7]);
        cage([x, 0.85, 0.05], [x, 0.85, -0.7]);
        B.box('matte', dark, 0.06, 0.06, 1.3, sx * (hw + 0.04), 0.06, 0); // rock sliders
        B.box('light', lightW, 0.12, 0.08, 0.03, sx * 0.3, 0.32, 0.93);
        B.box('light', lightR, 0.08, 0.1, 0.03, sx * 0.38, 0.3, -0.89);
      }
      cage([-0.4, 0.85, 0.05], [0.4, 0.85, 0.05]);
      cage([-0.4, 0.85, -0.7], [0.4, 0.85, -0.7]);
      B.box('matte', dark, 0.66, 0.06, 0.1, 0, 0.9, 0.05);
      for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.12, 0.07, 0.04, -0.27 + i * 0.18, 0.9, 0.1); // cage light bar
      B.add('rubber', new THREE.TorusGeometry(0.24, 0.1, 8, 18), 0x1c1c1c, [0, 0.5, -0.96], [0, 0, 0]); // spare wheel
      B.cyl('metal', spec.rim, 0.15, 0.1, 0, 0.5, -0.96, 'z', 12);
      arches(hw + 0.03, 0.045);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.26, -0.15, 0.7, 0.26);
      // solid axles, links and shocks (unsprung, on the root)
      const yA = R;
      for (const zf of [1, -1]) {
        const z = zf * spec.wheelbase / 2;
        Rt.cyl('metal', 0x9aa0a6, 0.055, spec.track * 0.82, 0, yA, z, 'x', 10);
        Rt.cyl('metal', 0x9aa0a6, 0.13, 0.2, 0.12, yA, z, 'x', 14);
        for (const sx of [-1, 1]) {
          Rt.beam('matte', dark, new V3(sx * 0.22, yA + 0.1, z - zf * 0.5), new V3(sx * 0.3, yA, z), 0.025);
          const top = new V3(sx * 0.3, spec.ride + 0.35, z - zf * 0.1), bot = new V3(sx * (spec.track * 0.36), yA + 0.04, z);
          Rt.beam('metal', 0xc8ccd2, top, bot, 0.03);
          const dir = new V3().subVectors(bot, top), q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), dir.clone().normalize());
          for (let i = 0; i < 6; i++) Rt.addM('paint', new THREE.TorusGeometry(0.06, 0.014, 4, 10), acc, new THREE.Matrix4().compose(new V3().copy(top).addScaledVector(dir, 0.12 + i * 0.12), q, new V3(1, 1, 1)));
        }
      }
      break;
    }
    case 'drag': {
      // long low pro-mod: blower through the bonnet, tall wing, wheelie bar, chute pack, side pipes
      const hw = 0.45;
      B.extrude('paint', main, [[-1.0, 0.04], [-1.02, 0.34], [-0.6, 0.4], [0.35, 0.36], [1.2, 0.2], [1.28, 0.06]], 0.9, 0.05);
      B.extrude('glass', 0x24406e, [[-0.55, 0.39], [-0.42, 0.64], [0.0, 0.64], [0.3, 0.36]], 0.78, 0.02);
      B.extrude('paint', main, [[-0.44, 0.62], [-0.44, 0.67], [-0.02, 0.67], [0.0, 0.62]], 0.8, 0.02);
      B.box('metal', 0xb0b8c0, 0.3, 0.16, 0.36, 0, 0.5, 0.62);                 // supercharger
      B.box('matte', dark, 0.34, 0.12, 0.2, 0, 0.62, 0.66);                    // scoop
      B.box('paint', acc, 0.92, 0.04, 0.32, 0, 0.88, -1.02, -0.08);            // wing
      for (const sd of [-1, 1]) {
        B.box('paint', acc, 0.02, 0.18, 0.36, sd * 0.46, 0.84, -1.02);
        B.box('matte', dark, 0.04, 0.5, 0.06, sd * 0.3, 0.62, -0.95);
        B.box('paint', acc, 0.012, 0.1, 1.3, sd * (hw + 0.045), 0.2, 0.35);    // flame stripe
        B.cyl('metal', chrome, 0.035, 0.45, sd * (hw + 0.06), 0.1, 0.1, 'z', 8); // side pipes
        B.box('light', lightW, 0.18, 0.05, 0.03, sd * 0.28, 0.2, 1.24);
        B.box('light', lightR, 0.2, 0.06, 0.03, sd * 0.3, 0.3, -1.02);
        // wheelie bar with its little wheels
        B.beam('matte', dark, new V3(sd * 0.25, 0.08, -1.0), new V3(sd * 0.2, 0.02, -1.6), 0.025);
        B.cyl('rubber', 0x1c1c1c, 0.06, 0.05, sd * 0.2, -0.02, -1.6, 'x', 12);
      }
      B.box('matte', 0x333333, 0.3, 0.16, 0.14, 0, 0.32, -1.08);               // parachute pack
      arches(hw + 0.01, 0.025);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.25, -0.35, 0.8, 0.28);
      break;
    }
    case 'mini': {
      // short boxy hatch: white roof, twin bonnet stripes, round headlamps, spot lights
      const hw = 0.46;
      B.extrude('paint', main, [[-0.6, 0.04], [-0.62, 0.4], [0.25, 0.38], [0.6, 0.32], [0.63, 0.06]], 0.92, 0.05);
      B.extrude('glass', 0x24406e, [[-0.58, 0.38], [-0.52, 0.68], [0.08, 0.68], [0.27, 0.38]], 0.86, 0.02);
      B.extrude('paint', acc, [[-0.56, 0.66], [-0.56, 0.72], [0.08, 0.72], [0.1, 0.66]], 0.9, 0.02);
      for (const x of [-0.12, 0.12]) B.stripe('paint', acc, 0.09, [0.25, 0.38], [0.6, 0.32], 0.056, x); // twin bonnet stripes
      for (const sd of [-1, 1]) {
        B.cyl('light', lightW, 0.07, 0.03, sd * 0.28, 0.26, 0.66, 'z', 14);
        B.cyl('light', 0xfff3b0, 0.045, 0.03, sd * 0.12, 0.16, 0.68, 'z', 12);
        B.box('light', lightR, 0.08, 0.1, 0.03, sd * 0.36, 0.3, -0.63);
        B.box('paint', main, 0.08, 0.05, 0.05, sd * (hw + 0.02), 0.45, 0.2);
      }
      B.box('matte', dark, 0.88, 0.07, 0.06, 0, 0.08, 0.64);
      B.box('matte', dark, 0.88, 0.07, 0.06, 0, 0.08, -0.62);
      arches(hw + 0.02, 0.035);
      addDecals(body, decalMaterial(number, 0x1a2a52, decalDark), hw + 0.05, 0.22, -0.1, 0.56, 0.22);
      break;
    }
    case 'trophy': {
      // long-travel desert truck: bed cage with two spares, roof light bar, bypass shocks, big flares
      const hw = 0.6;
      B.extrude('paint', main, [[-1.3, 0.0], [-1.32, 0.32], [-1.25, 0.45], [0.3, 0.45], [1.05, 0.4], [1.32, 0.24], [1.35, 0.02]], 1.18, 0.05);
      B.extrude('glass', 0x24406e, [[-0.5, 0.44], [-0.42, 0.82], [0.22, 0.82], [0.5, 0.44]], 1.02, 0.02);
      B.extrude('paint', main, [[-0.44, 0.8], [-0.44, 0.86], [0.2, 0.86], [0.22, 0.8]], 1.06, 0.02);
      B.box('paint', acc, 1.2, 0.08, 2.0, 0, 0.18, 0.05);                       // livery band
      B.box('matte', dark, 1.0, 0.05, 0.72, 0, 0.46, -0.9);                     // bed
      const cage = (a, b) => B.beam('matte', dark, new V3(...a), new V3(...b), 0.025, 8);
      for (const sx of [-1, 1]) { cage([sx * 0.45, 0.46, -0.55], [sx * 0.4, 0.95, -0.7]); cage([sx * 0.4, 0.95, -0.7], [sx * 0.45, 0.46, -1.25]); }
      cage([-0.4, 0.95, -0.7], [0.4, 0.95, -0.7]);
      for (const sx of [-0.24, 0.24]) {
        B.add('rubber', new THREE.TorusGeometry(0.2, 0.09, 8, 16), 0x1c1c1c, [sx, 0.6, -1.0], [0, 0, 0]);
        B.cyl('metal', spec.rim, 0.12, 0.08, sx, 0.6, -1.0, 'z', 10);
      }
      B.box('matte', dark, 0.9, 0.06, 0.1, 0, 0.9, 0.02);
      for (let i = 0; i < 5; i++) B.box('light', 0xfff3b0, 0.12, 0.07, 0.04, -0.36 + i * 0.18, 0.95, 0.06); // light bar
      B.box('metal', chrome, 1.0, 0.08, 0.08, 0, 0.14, 1.36);                   // front bar
      for (const sd of [-1, 1]) {
        B.box('light', lightW, 0.2, 0.08, 0.03, sd * 0.36, 0.3, 1.34);
        B.box('light', lightR, 0.12, 0.12, 0.03, sd * 0.5, 0.3, -1.33);
        for (const o of [-0.08, 0.08]) B.cyl('metal', 0xc8ccd2, 0.04, 0.42, sd * 0.38 + o, 0.62, -1.15, 'y', 8); // bypass shocks in the bed
      }
      arches(hw + 0.02, 0.07, acc, 'paint');
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.32, 0.4, 0.9, 0.32);
      for (const front of [true, false]) for (const sd of [-1, 1]) corner(Rt, spec, sd, front, { towerY: spec.ride + 0.3, innerX: 0.22, springColor: acc });
      break;
    }
    case 'buggy':
    default: {
      B.box('matte', dark, 0.62, 0.05, 2.05, 0, 0.03, 0); // chassis plate
      B.extrude('paint', main, [[-0.75, 0.05], [-0.78, 0.24], [-0.45, 0.42], [-0.05, 0.46], [0.42, 0.32], [1.02, 0.12], [0.86, 0.05]], 0.72, 0.05);
      B.extrude('glass', 0x24406e, [[-0.34, 0.39], [-0.3, 0.52], [-0.02, 0.52], [0.18, 0.39]], 0.5, 0.02);
      B.box('paint', acc, 0.12, 0.012, 0.58, 0, 0.276, 0.72, Math.atan2(0.2, 0.6)); // nose stripe on the slope (0.42,0.32) -> (1.02,0.12)
      B.box('matte', dark, 0.95, 0.06, 0.16, 0, 0.1, 1.08); // front bumper
      // big rear wing with endplates
      B.box('paint', acc, 1.12, 0.03, 0.46, 0, 0.8, -0.86, -0.15);
      for (const s of [-1, 1]) {
        B.box('paint', acc, 0.03, 0.16, 0.48, s * 0.56, 0.76, -0.86);
        B.box('matte', dark, 0.04, 0.42, 0.07, s * 0.2, 0.56, -0.76);
      }
      // motor + pinion, battery hatch
      B.cyl('metal', 0xb0b8c0, 0.1, 0.32, 0, 0.18, -0.55, 'z', 14);
      B.cyl('paint', 0xd32f2f, 0.105, 0.1, 0, 0.18, -0.42, 'z', 14); // heatsink band
      B.box('light', lightR, 0.06, 0.04, 0.02, 0.12, 0.3, -0.76);
      bodyClips([[0.2, 0.34, 0.6], [-0.2, 0.34, 0.6], [0.24, 0.42, -0.5], [-0.24, 0.42, -0.5]]);
      // shock towers + exposed suspension
      for (const zf of [1, -1]) Rt.box('matte', dark, 0.62, 0.32, 0.04, 0, spec.ride + 0.26, zf * (spec.wheelbase / 2 - 0.08));
      for (const front of [true, false]) for (const s of [-1, 1]) corner(Rt, spec, s, front, { towerY: spec.ride + 0.4, innerX: 0.17, springColor: acc });
      addDecals(body, decalMaterial(number, acc, decalDark), 0.36 + 0.05, 0.22, 0.05, 0.62, 0.24);
      break;
    }
  }

  // RC antenna with a pennant streaming backwards (like the app icon)
  const antH = spec.body === 'monster' ? 0.95 : 0.8;
  const tall = ['monster', 'sct', 'crawler', 'stadium', 'trophy'].includes(spec.body);
  const [ax, ay, az] = tall ? [0.42, 0.52, -0.3] : spec.body === 'buggy' ? [0.26, 0.3, -0.62] : [0.3, 0.4, -0.45];
  B.cyl('matte', 0x111111, 0.011, antH, ax, ay + antH / 2, az, 'y', 5);
  B.cyl('matte', 0x111111, 0.022, 0.025, ax, ay + antH, az, 'y', 6);
  B.box('paint', 0xff3b4f, 0.006, 0.08, 0.14, ax, ay + antH - 0.06, az - 0.08, 0.12);

  B.build(body);
  Rt.build(root);

  // Wheels
  const wheels = [];
  for (const front of [true, false]) {
    for (const side of [-1, 1]) {
      const tw = spec.body === 'buggy' && !front ? spec.track * 1.08 : spec.track;
      // optional smaller front wheels (drag car): spec.frontScale scales radius and width
      const fs = front ? spec.frontScale ?? 1 : 1;
      const ws = fs === 1 ? spec : { ...spec, wheelR: R * fs, wheelW: spec.wheelW * fs, knobby: spec.knobby };
      const w = makeWheel(ws, side);
      w.pivot.position.set((side * tw) / 2, ws.wheelR, ((front ? 1 : -1) * spec.wheelbase) / 2);
      root.add(w.pivot);
      wheels.push({ ...w, front, side, r: ws.wheelR });
    }
  }
  return { root, body, wheels };
}
