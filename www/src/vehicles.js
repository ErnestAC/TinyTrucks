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
    maxSpeed: 31.5, accel: 21, grip: 5.4, steer: 0.75, offroad: 0.35, bounce: 0.15,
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
    color: 0x43a047, accent: 0x212121, rim: 0x222222,
    maxSpeed: 29, accel: 19, grip: 7.5, steer: 0.56, offroad: 0.9, bounce: 0.4,
    wheelR: 0.42, wheelW: 0.34, wheelbase: 1.5, track: 1.2, ride: 0.3, knobby: true,
  },
  {
    id: 'monster', name: 'Big Stomp', kind: 'Monster Truck', body: 'monster',
    color: 0xff6d00, accent: 0x111111, rim: 0xb0bec5,
    maxSpeed: 28.5, accel: 18, grip: 7.0, steer: 0.52, offroad: 1.0, bounce: 0.6,
    wheelR: 0.62, wheelW: 0.48, wheelbase: 1.55, track: 1.45, ride: 0.75, knobby: true,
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
// Mesh construction
// ---------------------------------------------------------------------------
const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1, ...opts }));
  return matCache.get(key);
}
const DARK = () => mat(0x1a1a1a, { roughness: 0.8 });
const GLASS = () => mat(0x15253a, { roughness: 0.1, metalness: 0.6 });
const CHROME = () => mat(0xdddddd, { roughness: 0.2, metalness: 0.9 });

/** Extrude a side profile (points as [z, y]) across the car width. */
function sideExtrude(points, width, material, bevel = 0.03) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate((width - bevel * 2) / 2, 0, 0);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  return m;
}

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cyl(r, len, material, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material);
  m.castShadow = true;
  return m;
}

const wheelGeoCache = new Map();
function wheelGeometries(R, W, knobby) {
  const key = `${R}|${W}|${knobby}`;
  if (wheelGeoCache.has(key)) return wheelGeoCache.get(key);
  // Tire (axis along X)
  const parts = [new THREE.CylinderGeometry(R * (knobby ? 0.93 : 1), R * (knobby ? 0.93 : 1), W, 24)];
  if (knobby) {
    const n = Math.round(14 + R * 10);
    for (let i = 0; i < n * 2; i++) {
      // Staggered knobs: alternate left/right half of the tread
      const k = new THREE.BoxGeometry(R * 0.12, W * 0.45, R * 0.2);
      k.translate(R * 0.95, i % 2 ? W * 0.25 : -W * 0.25, 0);
      k.rotateY((i / (n * 2)) * Math.PI * 2);
      parts.push(k);
    }
  }
  // Built with the axle along Y, then turned so the axle runs along X
  const tire = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  tire.rotateZ(Math.PI / 2);
  // Rim face: hub disc + spokes so rotation is visible
  const spokes = [];
  for (let i = 0; i < 5; i++) {
    const s = new THREE.BoxGeometry(W * 1.1, R * 0.5, R * 0.1);
    s.translate(0, R * 0.25, 0);
    s.rotateX((i / 5) * Math.PI * 2);
    spokes.push(s);
  }
  const hub = new THREE.CylinderGeometry(R * 0.6, R * 0.6, W * 1.06, 18);
  hub.rotateZ(Math.PI / 2);
  const spokeGeo = mergeGeometries(spokes.map((g) => g.toNonIndexed()));
  const res = { tire, hub, spokes: spokeGeo };
  wheelGeoCache.set(key, res);
  return res;
}

function makeWheel(spec) {
  const { tire, hub, spokes } = wheelGeometries(spec.wheelR, spec.wheelW, spec.knobby);
  const pivot = new THREE.Group();   // steering (Y rotation)
  const spin = new THREE.Group();    // rolling (X rotation)
  pivot.add(spin);
  const t = new THREE.Mesh(tire, mat(0x161616, { roughness: 0.95 }));
  t.castShadow = true;
  const h = new THREE.Mesh(hub, mat(0x2b2b2b, { roughness: 0.6 }));
  const s = new THREE.Mesh(spokes, mat(spec.rim, { roughness: 0.3, metalness: 0.6 }));
  spin.add(t, h, s);
  return { pivot, spin };
}

/** Build a vehicle model. Returns { root, body, wheels:[{pivot, spin, front, side}] }. */
export function buildVehicle(spec, colorOverride) {
  const root = new THREE.Group();
  const body = new THREE.Group();       // pitches / rolls with suspension
  root.add(body);
  const main = mat(colorOverride ?? spec.color, { roughness: 0.35, metalness: 0.25 });
  const accent = mat(spec.accent, { roughness: 0.4 });
  const R = spec.wheelR;
  const add = (m) => (body.add(m), m);

  body.position.y = spec.ride;
  switch (spec.body) {
    case 'touring':
    case 'drift': {
      const wide = spec.body === 'drift' ? 1.12 : 1.0;
      add(sideExtrude([[-1.08, 0.02], [1.04, 0.02], [1.1, 0.2], [1.0, 0.32], [0.42, 0.38], [-0.9, 0.42], [-1.1, 0.38]], 1.0 * wide, main));
      add(sideExtrude([[0.46, 0.36], [0.06, 0.64], [-0.5, 0.65], [-0.86, 0.41]], 0.86 * wide, GLASS(), 0.02));
      add(sideExtrude([[0.04, 0.62], [-0.48, 0.63], [-0.46, 0.68], [0.02, 0.67]], 0.88 * wide, main, 0.02));
      // stripe
      add(box(0.18, 0.02, 2.0, accent, 0, 0.445, 0)).position.set(0, 0.43, 0.05);
      // wing
      const wingW = spec.body === 'drift' ? 1.25 : 1.0;
      add(box(wingW, 0.04, 0.3, accent, 0, 0.66, -0.98));
      add(box(0.05, 0.22, 0.12, DARK(), -0.3, 0.52, -0.96));
      add(box(0.05, 0.22, 0.12, DARK(), 0.3, 0.52, -0.96));
      // lights
      add(box(0.25, 0.07, 0.05, mat(0xffffee, { emissive: 0xffffcc, emissiveIntensity: 0.6 }), -0.3, 0.24, 1.08));
      add(box(0.25, 0.07, 0.05, mat(0xffffee, { emissive: 0xffffcc, emissiveIntensity: 0.6 }), 0.3, 0.24, 1.08));
      add(box(0.25, 0.07, 0.05, mat(0xff2222, { emissive: 0xff0000, emissiveIntensity: 0.5 }), -0.32, 0.34, -1.1));
      add(box(0.25, 0.07, 0.05, mat(0xff2222, { emissive: 0xff0000, emissiveIntensity: 0.5 }), 0.32, 0.34, -1.1));
      if (spec.body === 'drift') {
        // wide fender flares
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(box(0.12, 0.14, 0.7, main, sx * 0.62, 0.26, sz * 0.68));
      }
      break;
    }
    case 'rally': {
      add(sideExtrude([[-0.95, 0.02], [0.98, 0.02], [1.04, 0.22], [0.93, 0.34], [0.35, 0.4], [-0.95, 0.43]], 1.0, main));
      add(sideExtrude([[0.38, 0.38], [0.0, 0.7], [-0.84, 0.72], [-0.95, 0.41]], 0.9, GLASS(), 0.02));
      add(sideExtrude([[-0.02, 0.69], [-0.86, 0.71], [-0.86, 0.75], [-0.02, 0.73]], 0.92, main, 0.02));
      add(box(1.02, 0.12, 0.9, accent, 0, 0.16, 0.25)); // livery band
      add(box(0.25, 0.06, 0.3, DARK(), 0, 0.78, -0.25)); // roof scoop
      add(box(0.9, 0.05, 0.18, accent, 0, 0.74, -0.98)); // roof wing
      const lampM = mat(0xfff8c0, { emissive: 0xffee88, emissiveIntensity: 0.9 });
      for (let i = 0; i < 4; i++) {
        const l = cyl(0.07, 0.05, lampM, 10);
        l.rotation.x = Math.PI / 2;
        l.position.set(-0.33 + i * 0.22, 0.34, 1.02);
        add(l);
      }
      for (const sx of [-1, 1]) add(box(0.22, 0.2, 0.02, DARK(), sx * 0.45, 0.02, -0.75)); // mudflaps
      break;
    }
    case 'sct':
    case 'monster': {
      const mono = spec.body === 'monster';
      const s = mono ? 0.95 : 1.0;
      const g = new THREE.Group();
      g.add(sideExtrude([[-1.1, 0.0], [1.12, 0.0], [1.15, 0.3], [0.95, 0.46], [0.45, 0.5], [-1.12, 0.5]], 1.2, main));
      g.add(sideExtrude([[0.47, 0.48], [0.2, 0.84], [-0.4, 0.86], [-0.46, 0.48]], 1.02, GLASS(), 0.02));
      g.add(sideExtrude([[0.18, 0.82], [-0.42, 0.84], [-0.42, 0.9], [0.18, 0.88]], 1.06, main, 0.02));
      g.add(box(1.0, 0.06, 0.6, DARK(), 0, 0.5, -0.78)); // bed liner
      g.add(box(1.24, 0.1, 1.6, accent, 0, 0.18, 0)); // side band
      g.add(box(1.0, 0.18, 0.08, accent, 0, 0.12, 1.17)); // bumper
      const lightM = mat(0xfffbe0, { emissive: 0xffffaa, emissiveIntensity: 0.6 });
      g.add(box(0.2, 0.08, 0.03, lightM, -0.38, 0.34, 1.15));
      g.add(box(0.2, 0.08, 0.03, lightM, 0.38, 0.34, 1.15));
      if (mono) {
        // roof light bar
        for (let i = 0; i < 4; i++) g.add(box(0.12, 0.08, 0.08, lightM, -0.27 + i * 0.18, 0.95, 0.08));
      }
      g.traverse((o) => (o.castShadow = true));
      g.scale.setScalar(s);
      body.add(g);
      if (mono) {
        // Exposed chassis + shocks hang below the body
        root.add(box(0.5, 0.12, 2.0, DARK(), 0, spec.wheelR, 0));
        for (const sz of [-1, 1]) {
          const axle = cyl(0.06, spec.track, DARK(), 8);
          axle.rotation.z = Math.PI / 2;
          axle.position.set(0, spec.wheelR, (sz * spec.wheelbase) / 2);
          root.add(axle);
          for (const sx of [-1, 1]) {
            const shock = cyl(0.05, 0.6, mat(0xffd600, { metalness: 0.5 }), 8);
            shock.position.set(sx * 0.35, spec.wheelR + 0.32, (sz * spec.wheelbase) / 2);
            shock.rotation.z = sx * 0.4;
            root.add(shock);
          }
        }
      }
      break;
    }
    case 'buggy':
    default: {
      add(box(0.6, 0.06, 2.0, DARK(), 0, 0.03, 0)); // chassis plate
      add(sideExtrude([[-0.75, 0.05], [0.8, 0.05], [1.0, 0.12], [0.42, 0.3], [-0.05, 0.44], [-0.45, 0.42], [-0.75, 0.26]], 0.72, main));
      add(sideExtrude([[0.15, 0.36], [-0.05, 0.48], [-0.35, 0.48], [-0.3, 0.38]], 0.5, GLASS(), 0.02));
      add(box(0.9, 0.06, 0.14, DARK(), 0, 0.1, 1.05)); // front bumper
      // big rear wing
      add(box(1.1, 0.03, 0.45, accent, 0, 0.72, -0.85)).rotation.x = -0.12;
      add(box(0.03, 0.12, 0.45, accent, -0.55, 0.68, -0.85));
      add(box(0.03, 0.12, 0.45, accent, 0.55, 0.68, -0.85));
      add(box(0.04, 0.4, 0.06, DARK(), -0.2, 0.5, -0.75));
      add(box(0.04, 0.4, 0.06, DARK(), 0.2, 0.5, -0.75));
      // suspension arms
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
        const arm = box(0.5, 0.04, 0.1, DARK(), sx * 0.3, spec.wheelR - spec.ride, (sz * spec.wheelbase) / 2);
        add(arm);
      }
      // motor can
      const motor = cyl(0.1, 0.3, CHROME(), 12);
      motor.rotation.x = Math.PI / 2;
      motor.position.set(0, 0.2, -0.6);
      add(motor);
      break;
    }
  }

  // RC antenna with a little flag
  const antH = spec.body === 'monster' ? 0.9 : 0.75;
  const ant = cyl(0.012, antH, DARK(), 5);
  const antBase = spec.body === 'monster' || spec.body === 'sct' ? [0.42, 0.55, -0.3] : [0.3, 0.4, -0.4];
  ant.position.set(antBase[0], antBase[1] + antH / 2, antBase[2]);
  add(ant);
  const flag = box(0.015, 0.07, 0.07, mat(spec.accent), antBase[0], antBase[1] + antH - 0.03, antBase[2] - 0.04);
  add(flag);

  // Wheels
  const wheels = [];
  for (const front of [true, false]) {
    for (const side of [-1, 1]) {
      const w = makeWheel(spec);
      // buggies run a wider rear track
      const tw = spec.body === 'buggy' && !front ? spec.track * 1.08 : spec.track;
      w.pivot.position.set((side * tw) / 2, R, ((front ? 1 : -1) * spec.wheelbase) / 2);
      root.add(w.pivot);
      wheels.push({ ...w, front, side });
    }
  }
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return { root, body, wheels };
}
