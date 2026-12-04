import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import OVERRIDES from './model-overrides.js';

/**
 * Model edits: `model` is the vehicle being built (set by buildVehicle / buildCrawler) so each
 * PartList can look up its art edits; the editor sets `editMode` to get one mesh per part.
 */
export const MODEL_EDIT = { model: null, editMode: false, overrides: OVERRIDES };
/** Reverse every triangle of a non-indexed geometry (for parts placed with a mirroring matrix). */
function flipWinding(g) {
  for (const a of Object.values(g.attributes)) {
    const s = a.itemSize, arr = a.array;
    for (let v = 0; v < a.count; v += 3) for (let c = 0; c < s; c++) {
      const i1 = (v + 1) * s + c, i2 = (v + 2) * s + c, tmp = arr[i1];
      arr[i1] = arr[i2]; arr[i2] = tmp;
    }
  }
}
const EDIT_SHAPES = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
  sphere: () => new THREE.SphereGeometry(0.5, 16, 12),
};

// ---------------------------------------------------------------------------
// Vehicle specs. Units: game metres; a touring car is ~2.1 long.
// grip = how fast sideways slip is killed (higher = more planted)
// lock = largest angle the front wheels are drawn at (rad, default 0.5): where the bodywork sits
//   close to big tyres, the drawn steering stops before a tyre would swing into it
// offroad = 0..1, how little grass/dirt slows the vehicle
// drive = 'rwd' | 'fwd' | '4wd': which tyres put the power down (rear-drive cars slide out under
//   power in slow corners, front-drive ones push wide); front = weight share on the front axle;
//   balance = rear grip multiplier (< 1: a loose, tail-happy rear end); mass = 1 for a 1/10 car
// ---------------------------------------------------------------------------
export const VEHICLES = [
  {
    id: 'buggy', name: 'Sand Viper', kind: '1/10 Buggy', body: 'buggy',
    color: 0x1e88ff, accent: 0xffcc00, rim: 0xeeeeee,
    maxSpeed: 29.3, accel: 21.5, grip: 8.5, steer: 0.62, lock: 0.175, offroad: 0.8, bounce: 0.35, drive: 'rwd',
    wheelR: 0.36, wheelW: 0.3, wheelbase: 1.45, track: 1.15, ride: 0.32, knobby: true,
  },
  {
    id: 'touring', name: 'Volt GT', kind: 'Touring Car', body: 'touring',
    color: 0xe53935, accent: 0xffffff, rim: 0xcccccc, rimStyle: 'mesh',
    maxSpeed: 31.4, accel: 21.3, grip: 9.8, steer: 0.5, offroad: 0.31, bounce: 0.15, drive: '4wd',
    wheelR: 0.22, wheelW: 0.26, wheelbase: 1.35, track: 1.0, ride: 0.1, knobby: false,
  },
  {
    id: 'drift', name: 'Sideways S', kind: 'Drift Car', body: 'drift',
    color: 0x8e24aa, accent: 0x00e5ff, rim: 0xffd54f, rimStyle: 'five',
    maxSpeed: 33.2, accel: 22.1, grip: 6.2, steer: 0.75, offroad: 0.4, bounce: 0.15, drive: 'rwd', balance: 0.9,
    wheelR: 0.22, wheelW: 0.28, wheelbase: 1.4, track: 1.05, ride: 0.1, knobby: false,
  },
  {
    id: 'rally', name: 'Gravel King', kind: 'Rally Car', body: 'rally',
    color: 0xf5f5f5, accent: 0x1565c0, rim: 0xffb300, rimStyle: 'dish',
    maxSpeed: 30.9, accel: 19.9, grip: 8.5, steer: 0.58, offroad: 0.66, bounce: 0.25, drive: '4wd',
    wheelR: 0.27, wheelW: 0.26, wheelbase: 1.3, track: 1.0, ride: 0.2, knobby: true,
  },
  {
    id: 'sct', name: 'Dust Hauler', kind: 'Short Course Truck', body: 'sct',
    color: 0x43a047, accent: 0x212121, rim: 0xb0b6bd,
    maxSpeed: 30.2, accel: 19.8, grip: 7.5, steer: 0.56, lock: 0.475, offroad: 0.86, bounce: 0.4, drive: '4wd',
    wheelR: 0.36, wheelW: 0.34, wheelbase: 1.5, track: 1.2, ride: 0.34, knobby: true,
  },
  {
    id: 'monster', name: 'Big Stomp', kind: 'Monster Truck', body: 'monster',
    color: 0xff6d00, accent: 0x111111, rim: 0xb0bec5,
    maxSpeed: 30.5, accel: 19.3, grip: 7.0, steer: 0.52, lock: 0.125, offroad: 1, bounce: 0.6, drive: '4wd',
    wheelR: 0.62, wheelW: 0.48, wheelbase: 1.55, track: 1.45, ride: 0.75, knobby: true,
  },
  {
    id: 'formula', name: 'Apex F1', kind: 'Formula Pan Car', body: 'formula',
    color: 0x00bfa5, accent: 0xffffff, rim: 0x2b2f36, rimStyle: 'disc',
    maxSpeed: 31.6, accel: 21.7, grip: 11, steer: 0.48, lock: 0.45, offroad: 0.4, bounce: 0.1, drive: 'rwd',
    wheelR: 0.27, wheelW: 0.32, wheelbase: 1.55, track: 1.12, ride: 0.06, knobby: false,
  },
  {
    id: 'stadium', name: 'Rattler ST', kind: 'Stadium Truck', body: 'stadium',
    color: 0xffd600, accent: 0x212121, rim: 0xe0e0e0,
    maxSpeed: 30, accel: 21, grip: 8, steer: 0.6, lock: 0.15, offroad: 0.81, bounce: 0.45, drive: 'rwd',
    wheelR: 0.45, wheelW: 0.36, wheelbase: 1.45, track: 1.28, ride: 0.38, knobby: true,
  },
  {
    id: 'crawler', name: 'Trail Goat', kind: 'Rock Crawler', body: 'crawler',
    color: 0x546e7a, accent: 0xff6f00, rim: 0xffb300,
    maxSpeed: 28.8, accel: 18.5, grip: 10, steer: 0.68, lock: 0.175, offroad: 1, bounce: 0.5, drive: '4wd',
    wheelR: 0.52, wheelW: 0.34, wheelbase: 1.5, track: 1.26, ride: 0.55, knobby: true,
  },
  {
    id: 'drag', name: 'Quarter Miler', kind: 'Pro-Mod Drag Car', body: 'drag',
    color: 0x1c1c1f, accent: 0xff6d00, rim: 0xd0d4d9, rimStyle: 'five',
    maxSpeed: 35.4, accel: 25.1, grip: 7, steer: 0.36, offroad: 0.22, bounce: 0.15, drive: 'rwd', front: 0.4,
    wheelR: 0.3, wheelW: 0.42, frontScale: 0.6, wheelbase: 1.9, track: 1.04, ride: 0.14, knobby: false,
  },
  {
    id: 'mini', name: 'Pocket Rocket', kind: 'Mini Hatch', body: 'mini',
    color: 0x29b6f6, accent: 0xffffff, rim: 0xf5f5f5, rimStyle: 'mesh',
    maxSpeed: 29.5, accel: 23.6, grip: 11.5, steer: 0.8, offroad: 0.39, bounce: 0.2, drive: 'fwd',
    wheelR: 0.22, wheelW: 0.24, wheelbase: 1.1, track: 0.95, ride: 0.1, knobby: false,
  },
  {
    id: 'trophy', name: 'Baja King', kind: 'Trophy Truck', body: 'trophy',
    color: 0x0d47a1, accent: 0xffc400, rim: 0xd4d4d4,
    maxSpeed: 30.6, accel: 20.1, grip: 8, steer: 0.55, lock: 0.175, offroad: 0.86, bounce: 0.45, drive: 'rwd',
    wheelR: 0.46, wheelW: 0.34, wheelbase: 1.75, track: 1.36, ride: 0.45, knobby: true,
  },
  {
    id: 'kart', name: 'Kart Attack', kind: 'Go-Kart', body: 'kart', mass: 0.7,
    color: 0x76ff03, accent: 0x212121, rim: 0xffffff, rimStyle: 'disc',
    maxSpeed: 28.1, accel: 26, grip: 12, steer: 0.85, lock: 0.4, offroad: 0.5, bounce: 0.1, drive: 'rwd',
    wheelR: 0.2, wheelW: 0.24, wheelbase: 1.0, track: 0.92, ride: 0.06, knobby: false,
  },
  {
    id: 'police', name: 'Siren', kind: 'Police Interceptor', body: 'police',
    color: 0x0d1b3e, accent: 0xffffff, rim: 0xb0b6bd, rimStyle: 'steelie',
    maxSpeed: 31.4, accel: 21.4, grip: 9.5, steer: 0.52, offroad: 0.34, bounce: 0.15, drive: 'rwd',
    wheelR: 0.22, wheelW: 0.26, wheelbase: 1.4, track: 1.02, ride: 0.1, knobby: false,
  },
  {
    id: 'firetruck', name: 'Big Red', kind: 'Fire Engine', body: 'firetruck', mass: 2.2,
    color: 0xd50000, accent: 0xffffff, rim: 0xe0e0e0, rimStyle: 'dish',
    maxSpeed: 33.5, accel: 17.8, grip: 7.5, steer: 0.45, offroad: 0.46, bounce: 0.3, drive: 'rwd',
    wheelR: 0.34, wheelW: 0.3, wheelbase: 1.7, track: 1.2, ride: 0.3, knobby: false,
    wellGap: 0.12, // roomier wells: the edited body is scaled down (see model-overrides.js)
  },
];

export function vehicleStats(v) {
  return {
    Speed: (v.maxSpeed - 24) / 12,
    Accel: (v.accel - 15) / 12,
    Handling: Math.min(1, (v.grip / 11) * 0.6 + (v.steer / 0.75) * 0.4),
    'Off-road': v.offroad,
  };
}

// ---------------------------------------------------------------------------
// Model construction
//
// Parts are collected per parent (the sprung `body`, or the unsprung `root`) and per
// material kind, then merged into one mesh per (parent, kind) with vertex colors.
// A detailed car is ~15 draw calls instead of ~40.
// ---------------------------------------------------------------------------
const V3 = THREE.Vector3;
const KINDS = {
  paint: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3 }),
  matte: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }),
  metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.85 }),
  rubber: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }),
  glass: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.7 }),
  clear: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  light: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
};
const kindMats = {};
const kindMat = (k) => (kindMats[k] ||= KINDS[k]());
const NO_SHADOW = new Set(['glass', 'light', 'clear']);

export class PartList {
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
  /**
   * wells: optional [{z, cy, r}] semicircular wheel wells cut up through the profile's bottom edge
   * (the closing segment from the last point back to the first), so the wheels sit inside the body.
   */
  extrude(kind, color, points, width, bevel = 0.04, y0 = 0, wells = null) {
    if (wells) {
      const [zf, yf] = points[points.length - 1], [zr, yr] = points[0];
      const yb = (yf + yr) / 2, arcs = [];
      for (const w of [...wells].sort((a, b) => b.z - a.z)) {
        const dy = yb - w.cy;
        if (Math.abs(dy) >= w.r) continue;
        const dz = Math.sqrt(w.r * w.r - dy * dy);
        if (w.z + dz >= zf || w.z - dz <= zr) throw new Error(`wheel well at z=${w.z} runs past the body ends`);
        const ta = Math.atan2(dy, dz), tb = Math.PI - ta;
        for (let k = 0; k <= 16; k++) { const th = ta + ((tb - ta) * k) / 16; arcs.push([w.z + w.r * Math.cos(th), w.cy + w.r * Math.sin(th)]); }
      }
      points = [...points, ...arcs];
    }
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const depth = Math.max(0.01, width - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
    geo.rotateY(-Math.PI / 2);
    geo.translate(depth / 2, y0, 0);
    this.add(kind, geo, color);
  }

  /** Merge into one mesh per material kind and add them to `parent`. */
  build(parent, castShadow = true, label = '') {
    // apply art edits from the model editor (moved / recolored / hidden parts, added parts)
    const ov = (label && MODEL_EDIT.model && MODEL_EDIT.overrides[MODEL_EDIT.model]) || null;
    const parts = [];
    this.parts.forEach((p, i) => {
      const id = `${label}#${i}`, o = ov?.parts?.[id];
      if (o?.hide && !MODEL_EDIT.editMode) return;
      parts.push({ kind: p.kind, geo: p.geo, color: o?.c ?? p.color, m: o?.m ? new THREE.Matrix4().fromArray(o.m) : p.m, id, hidden: !!o?.hide, orig: p });
    });
    (ov?.added || []).forEach((a, j) => {
      if (a.list !== label) return;
      // a primitive, or a copy of one of this list's own parts (shape 'part', src = its index)
      const geo = a.shape === 'part' ? this.parts[a.src]?.geo : EDIT_SHAPES[a.shape]?.();
      if (geo) parts.push({ kind: a.kind, geo, color: a.color, m: new THREE.Matrix4().fromArray(a.m), id: `${label}+${j}`, added: j });
    });
    if (MODEL_EDIT.editMode) {
      // editor: one mesh per part, carrying its transform so it can be picked and moved
      for (const p of parts) {
        const g = p.geo.clone();
        g.clearGroups();
        const c = new THREE.Color(p.color), n = g.attributes.position.count, col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const mesh = new THREE.Mesh(g, kindMat(p.kind));
        p.m.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.castShadow = castShadow && !NO_SHADOW.has(p.kind);
        mesh.userData.part = { model: MODEL_EDIT.model, list: label, id: p.id, kind: p.kind, color: p.color, hidden: p.hidden, added: p.added, origM: p.orig?.m.toArray(), origColor: p.orig?.color };
        parent.add(mesh);
      }
      return;
    }
    const buckets = new Map();
    for (const p of parts) {
      let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      g.clearGroups();
      g.applyMatrix4(p.m);
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      if (p.m.determinant() < 0) flipWinding(g); // a mirrored part would otherwise render inside out
      const c = new THREE.Color(p.color);
      const n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (!buckets.has(p.kind)) buckets.set(p.kind, []);
      buckets.get(p.kind).push(g);
    }
    for (const [kind, geos] of buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), kindMat(kind));
      mesh.name = label ? `${label}:${kind}` : kind;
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
  const style = spec.rimStyle || 'spoke6';
  const key = `${R}|${W}|${knobby}|${spec.rim}|${style}`;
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
  // Rim: barrel + outer face (on +X) in one of several styles, then the hub nut
  rim.add('metal', new THREE.CylinderGeometry(Ri, Ri, W * 0.86, 22, 1, true), 0x8a8f96, [0, 0, 0], [0, 0, Math.PI / 2]);
  const fx = W * 0.4, axis = [0, 0, Math.PI / 2];
  const spoke = (n, w, len, r0, col = spec.rim, depth = W * 0.12, phase = 0) => {
    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * Math.PI * 2;
      rim.add('metal', new THREE.BoxGeometry(depth, len, w), col, [fx, Math.cos(a) * r0, Math.sin(a) * r0], [a, 0, 0]);
    }
  };
  const lip = (tube = 0.08, col = spec.rim) => rim.add('metal', new THREE.TorusGeometry(Ri * (1 - tube / 2), Ri * tube, 6, 24), col, [W * 0.43, 0, 0], [0, Math.PI / 2, 0]);
  const face = (r, col, x = W * 0.36, t = 0.012) => rim.add('metal', new THREE.CylinderGeometry(r, r, t, 24), col, [x, 0, 0], axis);
  switch (style) {
    case 'five':      // 5 wide star spokes
      lip(); face(Ri * 0.92, 0x2a2d31);
      spoke(5, Ri * 0.26, Ri * 0.86, Ri * 0.46);
      face(Ri * 0.3, spec.rim, W * 0.42, W * 0.08);
      break;
    case 'mesh':      // fine cross-spoke mesh
      lip(0.06); face(Ri * 0.92, 0x2a2d31);
      spoke(14, Ri * 0.06, Ri * 0.9, Ri * 0.48, spec.rim, W * 0.06);
      spoke(14, Ri * 0.05, Ri * 0.9, Ri * 0.48, spec.rim, W * 0.05, Math.PI / 14);
      face(Ri * 0.26, spec.rim, W * 0.42, W * 0.06);
      break;
    case 'disc':      // smooth aero cover with a centre ring
      face(Ri * 0.97, spec.rim, W * 0.42, 0.02);
      rim.add('metal', new THREE.TorusGeometry(Ri * 0.55, Ri * 0.03, 6, 24), 0x2a2d31, [W * 0.435, 0, 0], [0, Math.PI / 2, 0]);
      break;
    case 'steelie':   // pressed steel wheel: round holes, chrome hubcap
      face(Ri * 0.97, spec.rim, W * 0.38, 0.02);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; rim.add('matte', new THREE.CylinderGeometry(Ri * 0.12, Ri * 0.12, 0.024, 12), 0x141414, [W * 0.385, Math.cos(a) * Ri * 0.62, Math.sin(a) * Ri * 0.62], axis); }
      rim.add('metal', new THREE.SphereGeometry(Ri * 0.34, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8ecf0, [W * 0.39, 0, 0], [0, 0, -Math.PI / 2], [1, 0.45, 1]);
      break;
    case 'dish':      // deep chrome dish with recessed spokes
      lip(0.16, 0xe8ecf0); face(Ri * 0.84, 0x2a2d31, W * 0.2);
      spoke(8, Ri * 0.08, Ri * 0.8, Ri * 0.42, spec.rim, W * 0.1);
      face(Ri * 0.24, 0xe8ecf0, W * 0.3, W * 0.2);
      break;
    case 'beadlock':  // crawler beadlock: outer ring held by a ring of bolts
      lip(0.14); face(Ri * 0.84, 0x2a2d31);
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; rim.add('metal', new THREE.CylinderGeometry(Ri * 0.035, Ri * 0.035, W * 0.05, 6), 0xd8dde3, [W * 0.47, Math.cos(a) * Ri * 0.86, Math.sin(a) * Ri * 0.86], axis); }
      spoke(6, Ri * 0.17, Ri * 0.74, Ri * 0.4);
      break;
    default:          // six classic spokes
      rim.add('metal', new THREE.TorusGeometry(Ri * 0.96, Ri * 0.08, 6, 22), spec.rim, [W * 0.43, 0, 0], [0, Math.PI / 2, 0]);
      face(Ri * 0.92, 0x2a2d31);
      spoke(6, Ri * 0.17, Ri * 0.82, Ri * 0.46);
  }
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.26, Ri * 0.26, W * 0.2, 6), 0xd8dde3, [W * 0.44, 0, 0], [0, 0, Math.PI / 2]);
  // inside of the wheel: back plate closing the rim, a brake disc, and a hub carrier that
  // pokes out past the tyre's inner face so arms, uprights and axles have something to meet
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.97, Ri * 0.97, 0.012, 22), 0x6b7178, [-W * 0.42, 0, 0], [0, 0, Math.PI / 2]);
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.68, Ri * 0.68, 0.016, 20), 0xa4aab0, [-W * 0.18, 0, 0], [0, 0, Math.PI / 2]);
  rim.add('metal', new THREE.CylinderGeometry(Ri * 0.3, Ri * 0.3, W * 1.02, 12), 0x8a9096, [-W * 0.13, 0, 0], [0, 0, Math.PI / 2]);
  const res = { tyre, rim };
  wheelCache.set(key, res);
  return res;
}

export function makeWheel(spec, outerSign) {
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
export function decalMaterial(number, accent, dark) {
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
function addDecals(body, mat, hw, y, z, w = 0.9, h = 0.34, span = null) {
  if (span) { // keep the panel between the wheel wells
    const z0 = Math.max(z - w / 2, span[0]), z1 = Math.min(z + w / 2, span[1]);
    w = Math.max(0.2, z1 - z0); z = (z0 + z1) / 2;
  }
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
  MODEL_EDIT.model = spec.id;
  const root = new THREE.Group();
  const body = new THREE.Group(); // sprung: pitches / rolls / bounces
  root.add(body);
  body.position.y = spec.ride;
  const B = new PartList(), Rt = new PartList();
  const flashers = []; // per-frame animations (police lights, beacons)
  const main = colorOverride ?? spec.color, acc = spec.accent, R = spec.wheelR;
  const dark = 0x1d1f22, chrome = 0xdfe3e8;
  const number = opts.number ?? 7;
  const lightW = 0xfff4d2, lightR = 0xff2a2a;
  const decalDark = '#1a2a52';
  const yW = R - spec.ride; // wheel-centre height in body coords

  // Wheel wells: clearance for steering lock and body roll/pitch (see VISUAL limits in physics.js)
  const rF = R * (spec.frontScale ?? 1), WELL = spec.wellGap ?? 0.05;
  const wells = (bevel) => [
    { z: spec.wheelbase / 2, cy: rF - spec.ride, r: rF + WELL + bevel },
    { z: -spec.wheelbase / 2, cy: R - spec.ride, r: R + WELL + bevel },
  ];
  // z range along the body side that is clear of both wheels (decals, skirts, side bands)
  const span = [-spec.wheelbase / 2 + R + WELL + 0.03, spec.wheelbase / 2 - rF - WELL - 0.03];
  // Fender lip around each wheel (half torus facing outwards), always clear of the tyre
  const arches = (hw, tube, color = dark, kind = 'matte', gap = 0.03) => {
    for (const zf of [1, -1]) for (const s of [-1, 1]) {
      const r = zf > 0 ? rF : R; // each arch hugs its own wheel (drag car: small fronts)
      B.add(kind, new THREE.TorusGeometry(r + tube + gap, tube, 6, 18, Math.PI), color, [s * hw, r - spec.ride, zf * spec.wheelbase / 2], [0, Math.PI / 2, 0]);
    }
  };
  // Clear cabin over the glass profile ([z, y], rear-bottom first, front-bottom last): see-through
  // glass, body-colored pillars at the four corners, and a driver in a helmet at the wheel
  const cabin = (pts, width, bevel = 0.02) => {
    B.extrude('clear', 0xa9d2ee, pts, width, bevel);
    const hx = width / 2 - 0.005, n = pts.length;
    for (const sd of [-1, 1]) {
      B.beam('paint', main, new V3(sd * hx, pts[0][1], pts[0][0]), new V3(sd * hx, pts[1][1] + 0.01, pts[1][0]), 0.018);
      B.beam('paint', main, new V3(sd * hx, pts[n - 1][1], pts[n - 1][0]), new V3(sd * hx, pts[n - 2][1] + 0.01, pts[n - 2][0]), 0.016);
    }
    const yb = Math.min(...pts.map((p) => p[1])), yt = Math.max(...pts.map((p) => p[1]));
    const z0 = pts[0][0], z1 = pts[n - 1][0], mid = (z0 + z1) / 2, h = yt - yb;
    B.box('matte', 0x2a2a2a, width - 0.08, 0.01, (z1 - z0) * 0.7, 0, yb + 0.006, mid);
    const dx = Math.min(0.2, width / 4), seatZ = mid - (z1 - z0) * 0.08;
    B.box('matte', 0x333333, width * 0.3, 0.05, 0.18, dx, yb + 0.03, seatZ);
    B.box('matte', 0x333333, width * 0.3, h * 0.55, 0.05, dx, yb + h * 0.3, seatZ - 0.1);
    B.add('paint', new THREE.SphereGeometry(Math.min(0.075, h * 0.24), 12, 8), acc, [dx, yb + h * 0.55, seatZ - 0.01]);   // driver's helmet
    B.box('glass', 0x111111, Math.min(0.1, width * 0.18), Math.min(0.03, h * 0.1), 0.02, dx, yb + h * 0.56, seatZ + Math.min(0.07, h * 0.22)); // visor
    B.add('matte', new THREE.TorusGeometry(Math.min(0.05, h * 0.16), 0.008, 6, 14), 0x222222, [dx, yb + h * 0.42, seatZ + 0.14], [0.5, 0, 0]);
  };
  const bodyClips = (pts) => pts.forEach(([x, y, z]) => B.cyl('metal', 0xf2f2f2, 0.018, 0.08, x, y, z, 'y', 6));
  // A part seated on the outer face of an extruded body (side profile `pts`, its bevel) at height y,
  // on the nose (dir 1) or the tail (dir -1), tilted to follow the face. Parts placed by hand at the
  // profile's z sink into the bevel, which pushes the real surface `bevel` further out.
  const onFace = (pts, bevel, kind, color, w, h, x, y, dir, { d = 0.03, proud = 0.008, round = false } = {}) => {
    let f = null;
    for (let i = 0; i < pts.length; i++) {
      const [za, ya] = pts[i], [zb, yb] = pts[(i + 1) % pts.length];
      if (ya === yb || (y - ya) * (y - yb) > 0) continue;
      const z = za + ((zb - za) * (y - ya)) / (yb - ya);
      if (!f || z * dir > f.z * dir) f = { z, rx: Math.max(-0.9, Math.min(0.9, Math.atan((zb - za) / (yb - ya)))) };
    }
    if (!f) return;
    const ny = -dir * Math.sin(f.rx), nz = dir * Math.cos(f.rx), off = bevel + proud - d / 2; // outer face `proud` above the surface
    const pos = [x, y + ny * off, f.z + nz * off];
    if (round) B.add(kind, new THREE.CylinderGeometry(w / 2, w / 2, d, 16), color, pos, [Math.PI / 2 + f.rx, 0, 0]);
    else B.add(kind, new THREE.BoxGeometry(w, h, d), color, pos, [f.rx, 0, 0]);
  };
  // a lamp on the body face: lit lens standing proud of a dark bezel
  const lamp = (pts, bevel, color, w, h, x, y, dir, round = false) => {
    onFace(pts, bevel, 'matte', 0x111214, w + 0.04, h + 0.04, x, y, dir, { d: 0.02, proud: 0.004, round });
    onFace(pts, bevel, 'light', color, w, h, x, y, dir, { proud: 0.012, round });
  };

  switch (spec.body) {
    case 'touring':
    case 'drift': {
      const wide = spec.body === 'drift' ? 1.12 : 1;
      const hw = 0.5 * wide;
      const P = [[-1.08, 0.02], [-1.1, 0.2], [-1.06, 0.44], [-0.9, 0.48], [0.38, 0.46], [0.9, 0.43], [1.06, 0.3], [1.1, 0.14], [1.06, 0.04]];
      B.extrude('paint', main, P, 1.0 * wide, 0.05, 0, wells(0.05));
      cabin([[-0.86, 0.47], [-0.52, 0.72], [0.02, 0.72], [0.44, 0.46]], 0.86 * wide, 0.02);
      B.extrude('paint', main, [[-0.5, 0.7], [-0.48, 0.75], [0.0, 0.75], [0.03, 0.7]], 0.86 * wide, 0.02);
      // stripes: one along the roof, one laid on the sloping bonnet (0.38,0.39) -> (1.05,0.26)
      B.box('paint', acc, 0.16, 0.012, 0.5, 0, 0.774, -0.24); // roof top = 0.75 + 0.02 bevel
      // bonnet stripe follows both profile segments (the bonnet kinks at z = 0.9)
      B.stripe('paint', acc, 0.16, [0.38, 0.46], [0.9, 0.43], 0.056);
      B.stripe('paint', acc, 0.16, [0.9, 0.43], [1.06, 0.3], 0.056);
      B.box('matte', dark, 0.96 * wide, 0.03, 0.18, 0, 0.04, 1.1); // splitter
      for (const s of [-1, 1]) B.box('matte', dark, 0.04, 0.06, span[1] - span[0], s * (hw + 0.03), 0.06, (span[0] + span[1]) / 2); // side skirts, between the wheels
      onFace(P, 0.05, 'matte', 0x111214, 0.44, 0.08, 0, 0.17, 1, { d: 0.02 }); // grille
      for (const s of [-1, 1]) {
        lamp(P, 0.05, lightW, 0.24, 0.06, s * 0.28 * wide, 0.27, 1);
        lamp(P, 0.05, lightR, 0.24, 0.06, s * 0.3 * wide, 0.36, -1);
        B.box('paint', main, 0.1, 0.06, 0.06, s * (0.47 * wide), 0.56, 0.3); // mirrors
        B.box('matte', dark, 0.06, 0.02, 0.03, s * (0.42 * wide), 0.54, 0.3);
      }
      B.cyl('metal', chrome, 0.04, 0.14, 0.3, 0.1, -1.1, 'z', 10);
      // rear wing
      const wingW = spec.body === 'drift' ? 1.2 : 1.0;
      B.box('paint', acc, wingW, 0.03, 0.27, 0, 0.8, -0.98, -0.1);
      for (const s of [-1, 1]) {
        B.box('paint', acc, 0.02, 0.15, 0.32, s * wingW / 2, 0.78, -0.98);
        B.box('matte', dark, 0.04, 0.26, 0.08, s * 0.3, 0.64, -0.95);
      }
      // drift car: chunky widebody arches in body color; touring: slim black lips
      if (spec.body === 'drift') arches(hw + 0.04, 0.06, main, 'paint', WELL + 0.02); else arches(hw + 0.04, 0.025, dark, 'matte', WELL);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.3, -0.08, 0.86, 0.3, span);
      break;
    }
    case 'rally': {
      const hw = 0.5;
      B.extrude('paint', main, [[-1.06, 0.04], [-1.08, 0.24], [-1.04, 0.47], [0.35, 0.47], [0.88, 0.42], [1.06, 0.26], [1.08, 0.06]], 1.0, 0.05, 0, wells(0.05));
      cabin([[-1.0, 0.46], [-0.88, 0.76], [0.0, 0.76], [0.38, 0.46]], 0.9, 0.02);
      B.extrude('paint', main, [[-0.9, 0.74], [-0.9, 0.79], [-0.02, 0.79], [0.0, 0.74]], 0.92, 0.02);
      B.box('paint', acc, 1.04, 0.1, span[1] - span[0], 0, 0.36, (span[0] + span[1]) / 2); // livery band, between the wheels
      B.box('matte', dark, 0.26, 0.07, 0.32, 0, 0.83, -0.28); // roof scoop
      B.box('paint', acc, 0.92, 0.04, 0.2, 0, 0.82, -1.0); // roof spoiler
      // bonnet light pod
      B.box('matte', dark, 0.7, 0.12, 0.08, 0, 0.4, 1.1);
      for (let i = 0; i < 4; i++) B.cyl('light', 0xfff3b0, 0.06, 0.03, -0.24 + i * 0.16, 0.4, 1.145, 'z', 12);
      for (const s of [-1, 1]) {
        B.box('light', lightR, 0.18, 0.06, 0.03, s * 0.3, 0.4, -1.09);
        B.box('matte', dark, 0.2, 0.2, 0.02, s * 0.3, 0.04, -1.08); // mud flaps behind the rear wheels
        B.box('paint', main, 0.09, 0.06, 0.06, s * 0.48, 0.56, 0.3);
      }
      B.cyl('metal', chrome, 0.045, 0.14, -0.2, 0.1, -1.08, 'z', 10);
      arches(hw + 0.04, 0.025, dark, 'matte', WELL);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.27, -0.12, 0.82, 0.3, span);
      break;
    }
    case 'sct':
    case 'monster': {
      const mono = spec.body === 'monster';
      // monster: narrow body riding above outboard wheels; short-course truck: full-width body with wells
      const k = mono ? 0.95 : 1, bw = mono ? 0.84 : 1.24;
      const hw = (bw / 2) * k;
      const S = (pts) => pts.map(([z, y]) => [z * k, y * k]);
      const L = mono ? 1 : 1.16; // the short-course truck is longer so its big wheels fit inside the wells
      const P = S([[-1.12 * L, 0.0], [-1.14 * L, 0.3], [-1.12 * L, 0.52], [0.45, 0.52], [0.95 * L, 0.5], [1.14 * L, 0.32], [1.15 * L, 0.02]]);
      B.extrude('paint', main, P, bw * k, 0.05, 0, mono ? null : wells(0.05));
      cabin(S([[-0.46, 0.51], [-0.4, 0.88], [0.2, 0.88], [0.47, 0.51]]), (bw - 0.2) * k, 0.02);
      B.extrude('paint', main, S([[-0.42, 0.86], [-0.42, 0.92], [0.18, 0.92], [0.18, 0.86]]), (bw - 0.16) * k, 0.02);
      B.box('matte', dark, (bw - 0.2) * k, 0.05, 0.6 * k, 0, 0.52 * k, -0.78 * k); // bed liner
      B.box('paint', acc, (bw + 0.02) * k, 0.09, mono ? 1.5 * k : span[1] - span[0], 0, 0.2 * k, mono ? 0.05 : (span[0] + span[1]) / 2); // side band
      for (const s of [-1, 1]) {
        if (!mono) lamp(P, 0.05, lightW, 0.18, 0.08, s * 0.34, 0.3, 1);
        lamp(P, 0.05, lightR, 0.1, 0.14, s * (hw - (mono ? 0.1 : 0.17)), 0.34 * k, -1);
      }
      if (!mono) {
        onFace(P, 0.05, 'matte', 0x111214, 0.36, 0.1, 0, 0.3, 1, { d: 0.02 });                                        // grille
        for (let i = 0; i < 3; i++) onFace(P, 0.05, 'metal', 0x9aa0a6, 0.32, 0.012, 0, 0.27 + i * 0.03, 1, { d: 0.02, proud: 0.012 });
        onFace(P, 0.05, 'matte', 0x111214, 0.5, 0.006, 0, 0.42, -1, { d: 0.02, proud: 0.004 });                        // tailgate seam
      }
      if (mono) {
        const nose = 1.15 * k + 0.05, hood = 0.5 * k;
        // face: chrome grille with slots, round headlights in chrome bezels
        B.box('metal', chrome, 0.46, 0.17, 0.03, 0, 0.3, nose);
        B.box('matte', 0x111111, 0.4, 0.12, 0.03, 0, 0.3, nose + 0.006);
        for (let i = 0; i < 6; i++) B.box('metal', 0x9aa0a6, 0.012, 0.11, 0.012, -0.17 + i * 0.068, 0.3, nose + 0.022);
        for (const s of [-1, 1]) { B.cyl('metal', chrome, 0.075, 0.03, s * 0.31, 0.31, nose, 'z', 16); B.cyl('light', lightW, 0.058, 0.032, s * 0.31, 0.31, nose + 0.008, 'z', 16); }
        // hood scoop
        B.box('paint', main, 0.3, 0.07, 0.36, 0, hood + 0.06, 0.66);
        B.box('matte', 0x111111, 0.26, 0.04, 0.02, 0, hood + 0.07, 0.85);
        // roof light bar
        B.box('matte', dark, 0.7, 0.06, 0.1, 0, 0.92, 0.08);
        for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.12, 0.06, 0.03, -0.27 + i * 0.18, 0.92, 0.135);
        // chrome exhaust stacks behind the cab, roll bar with light pods in the bed
        for (const s of [-1, 1]) {
          B.cyl('metal', chrome, 0.045, 0.6, s * 0.3, 0.8, -0.5, 'y', 12);
          B.cyl('matte', 0x111111, 0.046, 0.04, s * 0.3, 1.1, -0.5, 'y', 12);
          B.beam('metal', 0x2b2d31, new V3(s * 0.33, 0.5, -0.62), new V3(s * 0.3, 0.98, -0.66), 0.025);
          B.cyl('metal', chrome, 0.05, 0.05, s * 0.18, 1.02, -0.64, 'z', 14); B.cyl('light', 0xfff3b0, 0.04, 0.052, s * 0.18, 1.02, -0.62, 'z', 14);
          B.box('paint', main, 0.08, 0.05, 0.05, s * (hw + 0.06), 0.66, 0.36);                       // mirrors
          B.box('matte', dark, 0.05, 0.03, 0.3, s * (hw + 0.045), 0.04, -0.05);                     // side steps (clear of the steered tyres)
        }
        B.beam('metal', 0x2b2d31, new V3(-0.3, 0.98, -0.66), new V3(0.3, 0.98, -0.66), 0.025);
        // tube bumpers
        for (const [z, d] of [[1.2, 1], [-1.13, -1]]) {
          B.beam('metal', chrome, new V3(-0.36, 0.1, z), new V3(0.36, 0.1, z), 0.045); // inside the steered tyres' sweep
          for (const s of [-1, 1]) B.beam('metal', chrome, new V3(s * 0.36, 0.1, z), new V3(s * 0.3, 0.24, z - d * 0.08), 0.03);
        }
      } else {
        // bull bar + spare wheel in the bed
        B.add('metal', new THREE.TorusGeometry(0.3, 0.035, 6, 16, Math.PI), chrome, [0, 0.12, 1.39], [0, 0, 0]);
        B.box('metal', chrome, 0.76, 0.05, 0.05, 0, 0.12, 1.39);
        B.add('rubber', new THREE.TorusGeometry(0.2, 0.08, 8, 18), 0x1c1c1c, [0, 0.6, -0.8], [Math.PI / 2, 0, 0]);
        B.cyl('metal', spec.rim, 0.13, 0.08, 0, 0.6, -0.8, 'y', 12);
      }
      bodyClips([[0.3, 0.55 * k, 0.75 * k], [-0.3, 0.55 * k, 0.75 * k], [0.3, 0.55 * k, -1.0 * k], [-0.3, 0.55 * k, -1.0 * k]]);
      if (!mono) arches(hw + 0.04, 0.05, acc, 'matte', WELL); // monster truck: bare tyres, no fenders
      addDecals(body, decalMaterial(number, mono ? 0xffd600 : 0xffffff, decalDark), hw + 0.05, 0.32 * k, 0.05, 0.95, 0.36, mono ? [-0.35, 0.15] : span);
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
              // dual shocks stand between the body side and the tyre, like a real monster truck
              // (slim: there are only ~8 cm between the body side and the tyres)
              const top = new V3(s * (hw + 0.035), spec.ride + 0.42, z + o * 1.6), bot = new V3(s * (spec.track / 2 - spec.wheelW / 2 - 0.06), yA + 0.05, z + o);
              Rt.beam('metal', 0xc8ccd2, top, bot, 0.03);
              const dir = new V3().subVectors(bot, top), q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), dir.clone().normalize());
              for (let i = 0; i < 6; i++) Rt.addM('paint', new THREE.TorusGeometry(0.03, 0.01, 4, 10), 0xffd600, new THREE.Matrix4().compose(new V3().copy(top).addScaledVector(dir, 0.08 + i * 0.075), q, new V3(1, 1, 1)));
            }
          }
        }
      }
      break;
    }
    case 'formula': {
      // narrow monocoque, sidepods, airbox, driver helmet, front + rear wings, exposed slicks
      B.extrude('paint', main, [[-0.95, 0.05], [-0.95, 0.32], [-0.5, 0.36], [-0.1, 0.42], [0.35, 0.28], [1.05, 0.12], [1.13, 0.05]], 0.42, 0.04);
      B.extrude('paint', main, [[-0.45, 0.05], [-0.45, 0.24], [-0.2, 0.28], [0.25, 0.24], [0.32, 0.05]], 0.68, 0.04);
      B.extrude('paint', acc, [[-0.9, 0.3], [-0.32, 0.55], [-0.1, 0.55], [-0.05, 0.4]], 0.24, 0.03);
      B.box('matte', dark, 0.28, 0.04, 0.4, 0, 0.405, 0.1); // cockpit opening
      B.add('paint', new THREE.SphereGeometry(0.095, 14, 10), 0xffd600, [0, 0.48, 0.05]); // helmet
      B.box('glass', 0x24406e, 0.14, 0.04, 0.04, 0, 0.49, 0.13);
      // front wing with endplates
      B.box('paint', acc, 1.24, 0.03, 0.22, 0, 0.05, 1.26);
      for (const s of [-1, 1]) B.box('paint', main, 0.02, 0.1, 0.26, s * 0.62, 0.08, 1.26);
      // rear wing on twin pylons
      B.box('paint', acc, 1.02, 0.03, 0.3, 0, 0.74, -0.98, -0.12);
      for (const s of [-1, 1]) { B.box('paint', main, 0.02, 0.16, 0.34, s * 0.51, 0.72, -0.98); B.box('matte', dark, 0.04, 0.4, 0.06, s * 0.12, 0.52, -0.92); }
      B.box('light', lightR, 0.08, 0.05, 0.02, 0, 0.32, -0.96); // rain light
      // open-wheel suspension: upper + lower wishbones (two legs each) from the tub to each hub,
      // a pushrod up to the body, and drive shafts to the rear hubs (unsprung, on the root)
      for (const front of [true, false]) for (const s of [-1, 1]) {
        const z = (front ? 1 : -1) * spec.wheelbase / 2, hubX = s * (spec.track / 2 - spec.wheelW / 2 - 0.01), hy = R;
        const inX = s * (front ? 0.19 : 0.3), arm = (y0, y1, r) => {
          for (const dz of [-0.14, 0.14]) Rt.beam('matte', 0x202226, new V3(inX, y0, z + dz), new V3(hubX, y1, z), r);
        };
        arm(spec.ride + 0.1, hy - 0.06, 0.016);                     // lower wishbone
        arm(spec.ride + 0.24, hy + 0.06, 0.014);                    // upper wishbone
        Rt.beam('metal', 0xc8ccd2, new V3(hubX * 0.85, hy - 0.05, z), new V3(inX * 0.9, spec.ride + 0.3, z + (front ? -0.08 : 0.08)), 0.01); // pushrod
        Rt.cyl('metal', 0x9aa0a6, 0.03, 0.06, hubX, hy, z, 'x', 10);                                         // upright
        if (!front) Rt.beam('metal', 0x8a9096, new V3(inX * 0.5, hy, z), new V3(hubX, hy, z), 0.02);      // drive shaft
      }
      addDecals(body, decalMaterial(number, acc, decalDark), 0.34 + 0.04, 0.15, -0.1, 0.5, 0.18);
      break;
    }
    case 'stadium': {
      // cab-forward truck shell over big exposed wheels, rear wing, exposed suspension
      const hw = 0.38; // body between the wheels; big tyres stay outboard under the flares
      const P = [[-1.0, 0.05], [-1.02, 0.4], [0.55, 0.4], [0.98, 0.33], [1.06, 0.15], [1.0, 0.05]];
      B.extrude('paint', main, P, 0.76, 0.05);
      cabin([[-0.2, 0.39], [-0.12, 0.68], [0.35, 0.68], [0.58, 0.39]], 0.7, 0.02);
      B.extrude('paint', main, [[-0.14, 0.66], [-0.14, 0.71], [0.33, 0.71], [0.36, 0.66]], 0.72, 0.02);
      B.box('matte', dark, 0.64, 0.04, 0.55, 0, 0.42, -0.62); // bed
      B.box('paint', acc, 0.78, 0.07, 1.6, 0, 0.2, 0.05); // side band
      B.box('paint', acc, 1.05, 0.03, 0.34, 0, 0.82, -0.9, -0.1); // wing
      for (const s of [-1, 1]) {
        B.box('paint', acc, 0.03, 0.14, 0.36, s * 0.52, 0.8, -0.9);
        B.box('matte', dark, 0.04, 0.38, 0.06, s * 0.22, 0.6, -0.86);
        lamp(P, 0.05, lightW, 0.14, 0.07, s * 0.22, 0.25, 1);
        lamp(P, 0.05, lightR, 0.1, 0.08, s * 0.26, 0.3, -1);
      }
      bodyClips([[0.22, 0.43, 0.8], [-0.22, 0.43, 0.8], [0.22, 0.43, -0.92], [-0.22, 0.43, -0.92]]);
      for (const zf of [1, -1]) Rt.box('matte', dark, 0.6, 0.3, 0.04, 0, spec.ride + 0.2, zf * (spec.wheelbase / 2 - 0.1));
      for (const front of [true, false]) for (const sd of [-1, 1]) corner(Rt, spec, sd, front, { towerY: spec.ride + 0.32, innerX: 0.18, springColor: 0xff3b30 });
      addDecals(body, decalMaterial(number, 0xffffff, decalDark), hw + 0.05, 0.27, 0.2, 0.62, 0.24, span);
      break;
    }
    case 'crawler': {
      // boxy 4x4: tube roll cage, winch, spare on the back, solid axles with links + shocks
      const hw = 0.38; // narrow tub between the big outboard tyres
      const P = [[-0.85, 0.05], [-0.88, 0.42], [0.25, 0.42], [0.85, 0.38], [0.92, 0.2], [0.88, 0.05]];
      B.extrude('paint', main, P, 0.76, 0.05);
      B.extrude('clear', 0xa9d2ee, [[0.2, 0.41], [0.12, 0.72], [0.16, 0.72], [0.27, 0.41]], 0.7, 0.015);   // windscreen
      B.beam('paint', main, new V3(-0.35, 0.73, 0.14), new V3(0.35, 0.73, 0.14), 0.018);
      for (const sx of [-1, 1]) B.beam('paint', main, new V3(sx * 0.35, 0.42, 0.24), new V3(sx * 0.35, 0.73, 0.14), 0.018);
      B.box('matte', dark, 0.78, 0.12, 0.12, 0, 0.12, 0.96); // bumper
      B.box('matte', 0x3a3d42, 0.32, 0.12, 0.12, 0, 0.22, 0.97); // winch
      B.cyl('metal', chrome, 0.012, 0.3, 0, 0.22, 1.1, 'z', 6); // winch line
      const cage = (a, b) => B.beam('paint', acc, new V3(...a), new V3(...b), 0.028, 8);
      for (const sx of [-1, 1]) {
        const x = sx * 0.33;
        cage([x, 0.42, 0.18], [x, 0.85, 0.05]);
        cage([x, 0.42, -0.78], [x, 0.85, -0.7]);
        cage([x, 0.85, 0.05], [x, 0.85, -0.7]);
        B.box('matte', dark, 0.05, 0.06, span[1] - span[0], sx * (hw + 0.03), 0.06, (span[0] + span[1]) / 2); // rock sliders, between the wheels
        lamp(P, 0.05, lightW, 0.1, 0.1, sx * 0.24, 0.3, 1, true);
        lamp(P, 0.05, lightR, 0.08, 0.1, sx * 0.28, 0.3, -1);
      }
      cage([-0.33, 0.85, 0.05], [0.33, 0.85, 0.05]);
      cage([-0.33, 0.85, -0.7], [0.33, 0.85, -0.7]);
      B.box('matte', dark, 0.6, 0.06, 0.1, 0, 0.9, 0.05);
      for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.12, 0.07, 0.04, -0.27 + i * 0.18, 0.9, 0.1); // cage light bar
      B.add('rubber', new THREE.TorusGeometry(0.24, 0.1, 8, 18), 0x1c1c1c, [0, 0.5, -0.96], [0, 0, 0]); // spare wheel
      B.cyl('metal', spec.rim, 0.15, 0.1, 0, 0.5, -0.96, 'z', 12);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.26, -0.15, 0.7, 0.26);
      // solid axles, links and shocks (unsprung, on the root)
      const yA = R;
      for (const zf of [1, -1]) {
        const z = zf * spec.wheelbase / 2;
        Rt.cyl('metal', 0x9aa0a6, 0.055, spec.track * 0.82, 0, yA, z, 'x', 10);
        Rt.cyl('metal', 0x9aa0a6, 0.13, 0.2, 0.12, yA, z, 'x', 14);
        for (const sx of [-1, 1]) {
          Rt.beam('matte', dark, new V3(sx * 0.22, yA + 0.1, z - zf * 0.5), new V3(sx * 0.3, yA, z), 0.025);
          const top = new V3(sx * 0.28, spec.ride + 0.35, z - zf * 0.1), bot = new V3(sx * (spec.track / 2 - spec.wheelW / 2 - 0.05), yA + 0.04, z);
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
      // raised tail over the big rear slicks, low nose over the skinny fronts
      const P = [[-1.38, 0.04], [-1.4, 0.56], [-0.9, 0.58], [0.35, 0.44], [1.2, 0.3], [1.28, 0.06]];
      B.extrude('paint', main, P, 0.9, 0.05, 0, wells(0.05));
      cabin([[-0.62, 0.52], [-0.46, 0.76], [0.0, 0.76], [0.3, 0.45]], 0.78, 0.02);
      B.extrude('paint', main, [[-0.48, 0.74], [-0.48, 0.79], [-0.02, 0.79], [0.0, 0.74]], 0.8, 0.02);
      // blower: chrome case, belt drive at the front, orange injector hat with butterflies
      B.box('metal', 0xd8dde3, 0.3, 0.16, 0.38, 0, 0.56, 0.62);
      for (let i = 0; i < 5; i++) B.box('metal', 0xa9b0b7, 0.31, 0.012, 0.012, 0, 0.6, 0.47 + i * 0.07);
      B.box('matte', dark, 0.12, 0.2, 0.03, 0, 0.52, 0.83);                    // belt
      B.box('paint', acc, 0.36, 0.1, 0.24, 0, 0.69, 0.64);                     // injector hat
      for (const x of [-0.1, 0, 0.1]) B.box('matte', 0x111111, 0.06, 0.012, 0.16, x, 0.745, 0.64);
      // zoomie headers out of the bonnet sides, bonnet stripes and pins, splitter
      for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) {
        const z = 0.3 + i * 0.11;
        B.beam('metal', 0xc9ced4, new V3(sd * 0.3, 0.42, z), new V3(sd * 0.46, 0.6, z - 0.08), 0.022, 8);
      }
      for (const x of [-0.11, 0.11]) B.stripe('paint', acc, 0.07, [0.35, 0.44], [1.2, 0.3], 0.052, x);
      for (const x of [-0.3, 0.3]) B.cyl('metal', chrome, 0.015, 0.02, x, 0.36, 1.05, 'y', 8);
      B.box('matte', dark, 0.86, 0.025, 0.12, 0, 0.05, 1.3);
      for (const sd of [-1, 1]) {
        B.box('paint', main, 0.08, 0.05, 0.05, sd * 0.42, 0.56, 0.18);          // mirrors
        B.box('glass', 0x8fb4d8, 0.004, 0.04, 0.04, sd * 0.46, 0.56, 0.18);
        B.box('matte', 0x111111, 0.006, 0.36, 0.012, sd * (hw + 0.05), 0.3, 0.32); // door seam
      }
      B.box('paint', acc, 0.08, 0.05, 0.05, 0, 0.5, -1.53);                     // chute handle
      B.box('paint', acc, 0.92, 0.04, 0.32, 0, 1.0, -1.3, -0.08);              // wing
      for (const sd of [-1, 1]) {
        B.box('paint', acc, 0.02, 0.18, 0.36, sd * 0.46, 0.96, -1.3);
        B.box('matte', dark, 0.04, 0.42, 0.06, sd * 0.3, 0.78, -1.24);
        B.box('paint', acc, 0.012, 0.1, span[1] - span[0], sd * (hw + 0.045), 0.3, (span[0] + span[1]) / 2); // flame stripe
        B.cyl('metal', chrome, 0.035, 0.45, sd * (hw + 0.06), 0.12, 0.05, 'z', 8); // side pipes
        lamp(P, 0.05, lightW, 0.18, 0.05, sd * 0.24, 0.22, 1);
        lamp(P, 0.05, lightR, 0.22, 0.06, sd * 0.24, 0.47, -1);
        // wheelie bar with its little wheels
        B.beam('matte', dark, new V3(sd * 0.2, 0.08, -1.38), new V3(sd * 0.18, -0.02, -1.85), 0.025);
        B.cyl('rubber', 0x1c1c1c, 0.06, 0.05, sd * 0.18, -0.06, -1.85, 'x', 12);
      }
      B.box('matte', 0x333333, 0.3, 0.16, 0.14, 0, 0.4, -1.45);                // parachute pack
      arches(hw + 0.04, 0.025, dark, 'matte', WELL);
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.3, -0.2, 0.8, 0.28, span);
      break;
    }
    case 'mini': {
      // short boxy hatch: white roof, twin bonnet stripes, round headlamps, spot lights
      const hw = 0.46;
      // short overhangs but long enough to wrap the wheels: wheels sit right at the corners
      const P = [[-0.88, 0.04], [-0.9, 0.44], [0.3, 0.44], [0.78, 0.4], [0.9, 0.06]];
      B.extrude('paint', main, P, 0.92, 0.05, 0, wells(0.05));
      cabin([[-0.86, 0.43], [-0.78, 0.74], [0.1, 0.74], [0.32, 0.43]], 0.86, 0.02);
      B.extrude('paint', acc, [[-0.8, 0.72], [-0.8, 0.78], [0.1, 0.78], [0.12, 0.72]], 0.9, 0.02);
      for (const x of [-0.12, 0.12]) B.stripe('paint', acc, 0.09, [0.3, 0.44], [0.78, 0.4], 0.056, x); // twin bonnet stripes
      for (const sd of [-1, 1]) {
        lamp(P, 0.05, lightW, 0.14, 0, sd * 0.25, 0.28, 1, true);
        lamp(P, 0.05, 0xfff3b0, 0.08, 0, sd * 0.1, 0.2, 1, true);
        lamp(P, 0.05, lightR, 0.08, 0.12, sd * 0.32, 0.32, -1);
        B.box('paint', main, 0.08, 0.05, 0.05, sd * (hw + 0.02), 0.5, 0.2);
      }
      B.box('matte', dark, 0.7, 0.07, 0.06, 0, 0.1, 0.92);
      B.box('matte', dark, 0.7, 0.07, 0.06, 0, 0.1, -0.91);
      arches(hw + 0.04, 0.03, dark, 'matte', WELL);
      addDecals(body, decalMaterial(number, 0x1a2a52, decalDark), hw + 0.05, 0.25, -0.05, 0.56, 0.22, span);
      break;
    }
    case 'trophy': {
      // long-travel desert truck: bed cage with two spares, roof light bar, bypass shocks, big flares
      const hw = 0.42; // narrow body between long-travel outboard wheels
      const P = [[-1.3, 0.0], [-1.32, 0.32], [-1.25, 0.45], [0.3, 0.45], [1.05, 0.4], [1.32, 0.24], [1.35, 0.02]];
      B.extrude('paint', main, P, 0.84, 0.05);
      cabin([[-0.5, 0.44], [-0.42, 0.82], [0.22, 0.82], [0.5, 0.44]], 0.76, 0.02);
      B.extrude('paint', main, [[-0.44, 0.8], [-0.44, 0.86], [0.2, 0.86], [0.22, 0.8]], 0.78, 0.02);
      B.box('paint', acc, 0.86, 0.08, 2.0, 0, 0.18, 0.05);                      // livery band
      B.box('matte', dark, 0.74, 0.05, 0.72, 0, 0.46, -0.9);                    // bed
      const cage = (a, b) => B.beam('matte', dark, new V3(...a), new V3(...b), 0.025, 8);
      for (const sx of [-1, 1]) { cage([sx * 0.34, 0.46, -0.55], [sx * 0.3, 0.95, -0.7]); cage([sx * 0.3, 0.95, -0.7], [sx * 0.34, 0.46, -1.25]); }
      cage([-0.3, 0.95, -0.7], [0.3, 0.95, -0.7]);
      for (const sx of [-0.19, 0.19]) { // two spares, clear of the rear tyres when the body rolls
        B.add('rubber', new THREE.TorusGeometry(0.2, 0.09, 8, 16), 0x1c1c1c, [sx, 0.6, -1.0], [0, 0, 0]);
        B.cyl('metal', spec.rim, 0.12, 0.08, sx, 0.6, -1.0, 'z', 10);
      }
      B.box('matte', dark, 0.7, 0.06, 0.1, 0, 0.9, 0.02);
      for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.12, 0.07, 0.04, -0.27 + i * 0.18, 0.95, 0.06); // light bar
      B.box('metal', chrome, 0.8, 0.08, 0.08, 0, 0.14, 1.36);                   // front bar
      for (const sd of [-1, 1]) {
        lamp(P, 0.05, lightW, 0.18, 0.07, sd * 0.25, 0.3, 1);
        lamp(P, 0.05, lightR, 0.1, 0.12, sd * 0.3, 0.28, -1);
        for (const o of [-0.06, 0.06]) B.cyl('metal', 0xc8ccd2, 0.04, 0.42, sd * 0.26 + o, 0.62, -1.15, 'y', 8); // bypass shocks in the bed
      }
      addDecals(body, decalMaterial(number, acc, decalDark), hw + 0.05, 0.32, 0.4, 0.9, 0.32, span);
      for (const front of [true, false]) for (const sd of [-1, 1]) corner(Rt, spec, sd, front, { towerY: spec.ride + 0.3, innerX: 0.22, springColor: acc });
      break;
    }
    case 'kart': {
      // open tube frame, seat, engine and a driver; every part stays inboard of the wheels
      const inner = spec.track / 2 - spec.wheelW / 2 - 0.03;
      B.box('matte', 0x333333, inner * 2 - 0.04, 0.04, spec.wheelbase + 0.5, 0, 0.05, 0);   // floor pan
      B.box('paint', main, inner * 2 - 0.08, 0.12, 0.3, 0, 0.14, 0.82);                     // nose
      B.box('paint', main, 0.36, 0.1, 0.45, 0, 0.13, 0.42);                                 // steering column cowl
      B.box('matte', dark, 0.42, 0.05, 0.05, 0, 0.36, 0.28, -0.6);                          // steering wheel
      B.box('matte', 0x222222, 0.42, 0.28, 0.1, 0, 0.26, -0.2, -0.25);                      // seat back
      B.box('matte', 0x222222, 0.42, 0.06, 0.32, 0, 0.12, -0.05);                           // seat
      B.box('paint', acc, 0.3, 0.24, 0.3, 0, 0.32, 0.0);                                    // driver's body
      B.add('paint', new THREE.SphereGeometry(0.13, 14, 10), 0xffd600, [0, 0.56, 0.02]);    // helmet
      B.box('glass', 0x24406e, 0.16, 0.06, 0.03, 0, 0.57, 0.13);
      B.box('metal', 0x9aa0a6, 0.22, 0.2, 0.24, 0.12, 0.18, -0.46);                         // engine
      B.cyl('metal', chrome, 0.04, 0.3, -0.1, 0.18, -0.58, 'z', 8);                          // exhaust
      for (const sd of [-1, 1]) B.box('paint', acc, 0.06, 0.1, span[1] - span[0], sd * (inner - 0.04), 0.12, (span[0] + span[1]) / 2); // side pods
      B.box('paint', acc, inner * 2 - 0.1, 0.1, 0.1, 0, 0.14, -0.72);                      // rear bumper
      addDecals(body, decalMaterial(number, acc, decalDark), 0.36, 0.15, 0.85, 0.24, 0.1);
      break;
    }
    case 'police': {
      // sedan with wheel wells, push bar and a flashing light bar
      const hw = 0.51;
      const P = [[-1.1, 0.02], [-1.12, 0.22], [-1.08, 0.46], [-0.9, 0.5], [0.38, 0.48], [0.9, 0.45], [1.08, 0.32], [1.12, 0.14], [1.08, 0.04]];
      B.extrude('paint', main, P, 1.02, 0.05, 0, wells(0.05));
      B.extrude('paint', acc, [[-0.5, 0.36], [-0.5, 0.5], [0.4, 0.48], [0.4, 0.36]], 1.06, 0.02); // white door panels
      cabin([[-0.88, 0.49], [-0.54, 0.74], [0.02, 0.74], [0.46, 0.48]], 0.88, 0.02);
      B.extrude('paint', acc, [[-0.52, 0.72], [-0.5, 0.77], [0.0, 0.77], [0.03, 0.72]], 0.9, 0.02);
      B.box('matte', dark, 0.66, 0.06, 0.06, 0, 0.2, 1.19);                                 // push bar
      for (const sd of [-1, 1]) {
        B.box('matte', dark, 0.05, 0.14, 0.06, sd * 0.26, 0.14, 1.16);
        lamp(P, 0.05, lightW, 0.22, 0.06, sd * 0.3, 0.29, 1);
        lamp(P, 0.05, lightR, 0.24, 0.06, sd * 0.3, 0.38, -1);
        B.box('paint', main, 0.1, 0.06, 0.06, sd * 0.49, 0.58, 0.3);
      }
      B.box('matte', dark, 0.62, 0.06, 0.2, 0, 0.8, -0.2);                                  // light-bar base
      arches(hw + 0.04, 0.025, dark, 'matte', WELL);
      addDecals(body, decalMaterial(number, 0x1a2a52, decalDark), hw + 0.05, 0.3, -0.05, 0.86, 0.3, span);
      // flashing red/blue lamps: own materials so each car flashes independently
      const red = new THREE.MeshBasicMaterial({ color: 0xff1a1a, toneMapped: false }), blue = new THREE.MeshBasicMaterial({ color: 0x2979ff, toneMapped: false });
      const lampGeo = new THREE.BoxGeometry(0.26, 0.08, 0.16);
      const l = new THREE.Mesh(lampGeo, red), r = new THREE.Mesh(lampGeo, blue);
      l.position.set(-0.16, 0.87, -0.2); r.position.set(0.16, 0.87, -0.2);
      body.add(l, r);
      flashers.push((t) => { const on = Math.floor(t * 6) % 2 === 0; red.color.setHex(on ? 0xff1a1a : 0x330000); blue.color.setHex(on ? 0x001133 : 0x2979ff); });
      break;
    }
    case 'firetruck': {
      // tall cab-over body with wells, ladder, hose reels, compartments and beacons
      const hw = 0.6;
      B.extrude('paint', main, [[-1.42, 0.0], [-1.44, 0.7], [1.34, 0.7], [1.36, 0.6], [1.38, 0.02]], 1.2, 0.05, 0, wells(0.05));
      // crew cab: clear glass all round under a red roof (the beacons sit on it)
      cabin([[0.48, 0.7], [0.5, 0.98], [1.26, 0.98], [1.34, 0.7]], 1.16);
      B.box('paint', main, 1.22, 0.05, 0.84, 0, 1.0, 0.88);
      B.box('paint', main, 1.22, 0.3, 0.06, 0, 0.84, 0.47);                                   // cab back wall
      B.box('paint', acc, 1.22, 0.06, span[1] - span[0], 0, 0.36, (span[0] + span[1]) / 2);      // white stripe between the wheels
      for (const z of [-0.95, -0.55, -0.15, 0.25]) { // compartment door seams (above the arch where a wheel is)
        const over = Math.abs(Math.abs(z) - spec.wheelbase / 2) < R + WELL + 0.08;
        B.box('matte', 0x8b0000, 1.22, over ? 0.16 : 0.36, 0.02, 0, over ? 0.6 : 0.5, z);
      }
      for (const sd of [-1, 1]) {
        B.cyl('metal', 0xd4d4d4, 0.12, 0.12, sd * (hw + 0.02), 0.5, -1.2, 'x', 14);             // hose reels (behind the rear wheels)
        B.box('light', lightW, 0.2, 0.08, 0.03, sd * 0.36, 0.3, 1.39);
        B.box('light', lightR, 0.12, 0.12, 0.03, sd * 0.45, 0.3, -1.45);
      }
      // ladder on the roof: two rails + rungs
      for (const sd of [-1, 1]) B.box('metal', 0xc0c4c8, 0.05, 0.05, 1.8, sd * 0.24, 0.8, -0.5);
      for (let i = 0; i < 9; i++) B.box('metal', 0xc0c4c8, 0.48, 0.03, 0.03, 0, 0.8, -1.35 + i * 0.2);
      B.box('metal', chrome, 1.0, 0.1, 0.08, 0, 0.12, 1.42);                                  // front bumper
      arches(hw + 0.04, 0.03, 0x111111, 'matte', WELL);
      addDecals(body, decalMaterial(number, 0xffd600, decalDark), hw + 0.05, 0.56, -0.35, 0.9, 0.26, span);
      const beacon = new THREE.MeshBasicMaterial({ color: 0xff1a1a, toneMapped: false });
      for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.12), beacon); m.position.set(sd * 0.3, 1.11, 1.1); body.add(m); }
      flashers.push((t) => beacon.color.setHex(Math.floor(t * 4) % 2 ? 0x330000 : 0xff1a1a));
      break;
    }
    case 'buggy':
    default: {
      B.box('matte', dark, 0.62, 0.05, 2.05, 0, 0.03, 0); // chassis plate
      B.extrude('paint', main, [[-0.75, 0.05], [-0.78, 0.24], [-0.45, 0.42], [-0.38, 0.37], [0.24, 0.35], [0.42, 0.32], [1.02, 0.12], [0.86, 0.05]], 0.64, 0.05); // narrow enough to clear the steered tyres (the edited model widens it)
      cabin([[-0.38, 0.37], [-0.31, 0.56], [0.0, 0.56], [0.24, 0.35]], 0.5);
      B.box('paint', acc, 0.12, 0.012, 0.58, 0, 0.276, 0.72, Math.atan2(0.2, 0.6)); // nose stripe on the slope (0.42,0.32) -> (1.02,0.12)
      B.box('matte', dark, 0.7, 0.06, 0.16, 0, 0.1, 1.12); // front bumper (between the front wheels)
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

  B.build(body, true, 'body');
  Rt.build(root, true, 'root');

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
      wheels.push({ ...w, front, side, r: ws.wheelR, w: ws.wheelW });
    }
  }
  return { root, body, wheels, animate: flashers.length ? (t) => flashers.forEach((f) => f(t)) : null };
}
