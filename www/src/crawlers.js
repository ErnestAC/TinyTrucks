import * as THREE from 'three';
import { PartList, makeWheel, decalMaterial } from './vehicles.js';

// ---------------------------------------------------------------------------
// Crawler rigs (crawler mode only). Physics fields:
//   wheelR/wheelW/wheelbase/track  tyres and stance
//   droop / bump    suspension travel below / above ride height
//   comY            centre-of-mass height (lower = harder to roll)
//   mass, maxSpeed  (crawl speed, not race speed), motor (drive force, x weight), grip (x surface mu)
//   steer           front lock (rad); rearSteer = rear lock as a fraction of the front (4-wheel steer)
//   hullW/hullL/belly/top   chassis collision box (belly = ground clearance under the chassis)
// ---------------------------------------------------------------------------
export const CRAWLERS = [
  {
    id: 'ridge', name: 'Ridge Runner', kind: 'Scale Trail Truck', body: 'pickup',
    color: 0x2e7d32, accent: 0xffb300, rim: 0x2b2b2b, knobby: true,
    wheelR: 0.46, wheelW: 0.3, wheelbase: 1.8, track: 1.3, droop: 0.2, bump: 0.15,
    comY: 0.62, mass: 1.15, maxSpeed: 5.5, motor: 1.25, grip: 1.0, steer: 0.55, rearSteer: 0,
    hullW: 1.0, hullL: 2.6, belly: 0.3, top: 1.62,
  },
  {
    id: 'spider', name: 'Spider', kind: 'Comp Crawler · 4WS', body: 'comp',
    color: 0xd81b60, accent: 0x00e5ff, rim: 0xe0e0e0, knobby: true,
    wheelR: 0.52, wheelW: 0.34, wheelbase: 1.5, track: 1.34, droop: 0.26, bump: 0.14,
    comY: 0.48, mass: 0.95, maxSpeed: 4.6, motor: 1.45, grip: 1.12, steer: 0.6, rearSteer: 0.8,
    hullW: 0.5, hullL: 1.6, belly: 0.36, top: 0.98,
  },
  {
    id: 'pebble', name: 'Pebble', kind: 'Mini Crawler', body: 'mini',
    color: 0xffca28, accent: 0x3949ab, rim: 0xfafafa, knobby: true,
    wheelR: 0.34, wheelW: 0.24, wheelbase: 1.15, track: 0.98, droop: 0.16, bump: 0.11,
    comY: 0.42, mass: 0.6, maxSpeed: 4.4, motor: 1.3, grip: 1.05, steer: 0.6, rearSteer: 0,
    hullW: 0.78, hullL: 1.9, belly: 0.22, top: 1.28,
  },
  {
    id: 'mule', name: 'Mule', kind: 'Portal-Axle Hauler', body: 'portal',
    color: 0xef6c00, accent: 0x263238, rim: 0x9e9e9e, knobby: true,
    wheelR: 0.5, wheelW: 0.32, wheelbase: 1.95, track: 1.38, droop: 0.22, bump: 0.16,
    comY: 0.82, mass: 1.4, maxSpeed: 6, motor: 1.15, grip: 1.0, steer: 0.5, rearSteer: 0,
    hullW: 1.1, hullL: 2.8, belly: 0.48, top: 1.95,
  },
  {
    id: 'willow', name: 'Willow', kind: 'Classic Open 4x4', body: 'jeep',
    color: 0x7cb342, accent: 0xf5f5f5, rim: 0xeeeeee, knobby: true,
    wheelR: 0.44, wheelW: 0.3, wheelbase: 1.6, track: 1.24, droop: 0.2, bump: 0.14,
    comY: 0.6, mass: 1.0, maxSpeed: 5.2, motor: 1.25, grip: 1.02, steer: 0.58, rearSteer: 0,
    hullW: 0.95, hullL: 2.4, belly: 0.3, top: 1.62,
  },
  {
    id: 'overlander', name: 'Overlander', kind: 'Lifted Camper Van', body: 'van',
    color: 0xeceff1, accent: 0x00897b, rim: 0x424242, knobby: true,
    wheelR: 0.48, wheelW: 0.32, wheelbase: 1.9, track: 1.34, droop: 0.2, bump: 0.15,
    comY: 0.86, mass: 1.35, maxSpeed: 5.8, motor: 1.15, grip: 1.0, steer: 0.5, rearSteer: 0,
    hullW: 1.1, hullL: 2.9, belly: 0.34, top: 2.3,
  },
  {
    id: 'bigfoot', name: 'Bigfoot Jr', kind: 'Mega-Tyre Crawler · 4WS', body: 'mega',
    color: 0x1565c0, accent: 0xffeb3b, rim: 0xb0bec5, knobby: true,
    wheelR: 0.64, wheelW: 0.46, wheelbase: 1.9, track: 1.66, droop: 0.26, bump: 0.18,
    comY: 0.92, mass: 1.6, maxSpeed: 5.4, motor: 1.3, grip: 1.05, steer: 0.5, rearSteer: 0.5,
    hullW: 0.9, hullL: 3.0, belly: 0.5, top: 2.1,
  },
  {
    id: 'scout', name: 'Dune Scout', kind: 'Long-Travel Buggy', body: 'scout',
    color: 0xff7043, accent: 0x263238, rim: 0x212121, knobby: true,
    wheelR: 0.5, wheelW: 0.34, wheelbase: 1.7, track: 1.44, droop: 0.3, bump: 0.2,
    comY: 0.55, mass: 0.9, maxSpeed: 6.4, motor: 1.2, grip: 1.0, steer: 0.6, rearSteer: 0,
    hullW: 0.6, hullL: 2.2, belly: 0.38, top: 1.6,
  },
];

export function crawlerStats(v) {
  return {
    Climb: Math.min(1, (v.wheelR / 0.55) * 0.45 + ((v.grip * v.motor) / 1.65) * 0.55),
    Stability: Math.min(1, v.track / (2 * v.comY) / 1.45),
    Clearance: Math.min(1, v.belly / 0.5),
    Steering: Math.min(1, (v.steer * (1 + v.rearSteer)) / 1.1),
  };
}

const V3 = THREE.Vector3;
const dark = 0x1d1f22, chrome = 0xd8dde3, lightW = 0xfff4d2, lightR = 0xff2a2a;

// unit shapes for the stretching links / shocks / springs (y from 0 to 1)
const unitRod = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
const unitSpring = (() => {
  const pts = [];
  for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * Math.PI * 2 * 7; pts.push(new V3(Math.cos(a), t, Math.sin(a))); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.12, 5, false);
})();
const matCache = new Map();
const mat = (color, kind = 'matte') => {
  const key = `${color}|${kind}`;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: kind === 'metal' ? 0.3 : 0.7, metalness: kind === 'metal' ? 0.8 : 0.1 }));
  }
  return matCache.get(key);
};

/**
 * Build a crawler model. Returns { root, wheels, axles, update } where axles[k].group rolls and
 * heaves with the suspension (wheels are its children) and update() re-aims the links and shocks.
 * opts.ghost: draw everything in one translucent material (best-run ghost).
 */
export function buildCrawler(spec, opts = {}) {
  const root = new THREE.Group();
  const B = new PartList();
  const R = spec.wheelR, main = opts.color ?? spec.color, acc = spec.accent;
  const zF = spec.wheelbase / 2, tw = spec.track / 2;
  const portal = spec.body === 'portal' ? 0.13 : 0;       // axle tube sits above the wheel centre
  // wheel wells: the tyre at full bump plus clearance (also covers axle roll and steering swing)
  const wellR = R + spec.bump + 0.08;
  const wells = [{ z: zF, cy: R, r: wellR }, { z: -zF, cy: R, r: wellR }];
  const dyn = [];
  const link = (kind, color, r, a, b, f0 = 0, f1 = 1) => {
    const m = new THREE.Mesh(kind === 'spring' ? unitSpring : unitRod, mat(color, kind === 'spring' ? 'matte' : kind));
    m.castShadow = true;
    root.add(m);
    dyn.push({ m, r, a, b, f0, f1 });
  };
  const axles = [];
  for (const front of [true, false]) {
    const g = new THREE.Group();
    g.position.set(0, R, front ? zF : -zF);
    root.add(g);
    axles.push({ group: g, front });
  }
  // frame rails ride above the axle housings even at full bump (with axle roll)
  const frameY = R + portal + spec.bump + 0.22;

  switch (spec.body) {
    case 'pickup': {
      // ladder frame + high-mounted pickup body with tall fender wells
      for (const s of [-1, 1]) B.box('matte', dark, 0.08, 0.14, 2.3, s * 0.3, frameY, 0);
      B.box('matte', dark, 0.68, 0.1, 0.08, 0, frameY, 0.6); B.box('matte', dark, 0.68, 0.1, 0.08, 0, frameY, -0.6);
      B.box('metal', 0x8a9096, 0.5, 0.05, 0.9, 0, spec.belly + 0.02, 0);             // skid plate
      B.box('metal', 0x9aa0a6, 0.22, 0.2, 0.36, 0, spec.belly + 0.15, 0);             // transmission
      B.cyl('metal', 0xb0b8c0, 0.08, 0.3, 0, spec.belly + 0.18, 0.28, 'z', 12);       // motor
      const yb = 0.98, hood = 1.24, roof = 1.62;
      B.extrude('paint', main, [[-1.36, yb], [-1.36, 1.3], [-0.42, 1.3], [-0.42, roof - 0.04], [-0.36, roof], [0.22, roof], [0.5, 1.32], [1.24, hood], [1.36, 1.1], [1.36, yb]], 1.0, 0.04, 0, wells);
      B.extrude('glass', 0x24406e, [[-0.36, 1.3], [-0.36, 1.56], [0.2, 1.56], [0.46, 1.32]], 1.02, 0.01);
      B.box('matte', 0x2a2a2a, 0.9, 0.02, 0.86, 0, 1.31, -0.9);                       // bed floor
      B.add('rubber', new THREE.TorusGeometry(0.25, 0.1, 8, 16), 0x1c1c1c, [0, 1.42, -0.9], [Math.PI / 2, 0, 0]); // spare in the bed
      for (const s of [-1, 1]) {
        // rocker panels between the wells, mirrors, lights, sliders
        B.box('matte', dark, 0.06, yb - frameY + 0.06, 2 * zF - 2 * wellR + 0.04, s * 0.47, (yb + frameY) / 2, 0);
        B.box('paint', main, 0.1, 0.06, 0.06, s * 0.55, 1.42, 0.24);
        B.box('light', lightW, 0.16, 0.08, 0.03, s * 0.3, 1.16, 1.37);
        B.box('light', lightR, 0.06, 0.12, 0.03, s * 0.44, 1.18, -1.37);
      }
      B.box('matte', dark, 0.84, 0.12, 0.14, 0, frameY + 0.04, 1.32);                  // front bumper + winch
      B.box('matte', 0x3a3d42, 0.32, 0.12, 0.12, 0, frameY + 0.12, 1.34);
      B.box('matte', dark, 0.84, 0.1, 0.12, 0, frameY + 0.06, -1.3);
      // roof rack + light bar
      B.box('matte', dark, 0.86, 0.03, 0.5, 0, roof + 0.07, -0.08);
      for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.14, 0.06, 0.04, -0.27 + i * 0.18, roof + 0.11, 0.18);
      const dm = decalMaterial(17, acc, '#1a2a52');
      for (const s of [-1, 1]) {
        const d = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.17), dm);
        d.position.set(s * 0.505, 1.12, -0.05); d.rotation.y = s * Math.PI / 2;
        root.add(d);
      }
      break;
    }
    case 'comp': {
      // narrow tube chassis, low battery and motor, sliders, cage; no body over the wheels
      const tube = (a, b, c = acc) => B.beam('paint', c, new V3(...a), new V3(...b), 0.026, 8);
      const y0 = spec.belly + 0.05, y1 = 0.86;
      for (const s of [-1, 1]) {
        const x = s * 0.16;
        tube([x, y0, 0.5], [x, y0, -0.5]);
        tube([x, y0, 0.5], [x, y1, 0.3]); tube([x, y0, -0.5], [x, y1, -0.3]);
        tube([x, y1, 0.3], [x, y1, -0.3]);
        tube([x, y0, 0], [x, y1, 0.3]); tube([x, y0, 0], [x, y1, -0.3]);
      }
      for (const z of [0.5, 0.3, -0.3, -0.5]) tube([-0.16, z === 0.3 || z === -0.3 ? y1 : y0, z], [0.16, z === 0.3 || z === -0.3 ? y1 : y0, z]);
      B.box('metal', 0x9aa0a6, 0.3, 0.03, 0.96, 0, spec.belly + 0.015, 0);            // flat skid
      B.box('matte', 0x2b2d31, 0.26, 0.14, 0.42, 0, spec.belly + 0.14, -0.18);        // battery, low and back
      B.cyl('metal', 0xb0b8c0, 0.075, 0.22, 0, spec.belly + 0.16, 0.24, 'z', 12);     // motor
      B.box('metal', 0x7a8087, 0.16, 0.18, 0.16, 0, spec.belly + 0.16, 0.05);         // transmission
      B.box('matte', 0x111111, 0.22, 0.05, 0.2, 0, y1 + 0.03, 0);                     // electronics tray
      // lexan side panels with the number
      const dm = decalMaterial(4, acc, '#3a0a1e');
      for (const s of [-1, 1]) {
        B.box('paint', main, 0.012, 0.32, 0.5, s * 0.175, (y0 + y1) / 2 + 0.06, 0);
        const d = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), dm);
        d.position.set(s * 0.183, (y0 + y1) / 2 + 0.06, 0); d.rotation.y = s * Math.PI / 2;
        root.add(d);
      }
      break;
    }
    case 'mini': {
      // rounded little 4x4 with big wells
      for (const s of [-1, 1]) B.box('matte', dark, 0.06, 0.1, 1.5, s * 0.2, frameY, 0);
      B.box('metal', 0x8a9096, 0.36, 0.04, 0.6, 0, spec.belly + 0.02, 0);
      B.cyl('metal', 0xb0b8c0, 0.06, 0.22, 0, spec.belly + 0.12, 0.1, 'z', 12);
      const yb = 0.72;
      B.extrude('paint', main, [[-0.98, yb], [-1.0, 1.0], [-0.9, 1.22], [0.2, 1.24], [0.5, 1.02], [0.94, 0.96], [0.99, 0.84], [0.98, yb]], 0.78, 0.08, 0, wells);
      B.extrude('glass', 0x24406e, [[-0.82, 1.0], [-0.78, 1.16], [0.16, 1.18], [0.42, 1.02]], 0.8, 0.02);
      for (const s of [-1, 1]) {
        B.cyl('light', lightW, 0.07, 0.03, s * 0.24, 0.92, 0.99, 'z', 14);
        B.box('light', lightR, 0.06, 0.08, 0.03, s * 0.3, 0.92, -1.0);
        B.box('matte', dark, 0.04, yb - frameY + 0.04, 2 * zF - 2 * wellR + 0.04, s * 0.36, (yb + frameY) / 2, 0);
      }
      B.box('paint', acc, 0.62, 0.03, 0.5, 0, 1.27, -0.35);                            // roof stripe
      B.box('matte', dark, 0.64, 0.1, 0.1, 0, frameY + 0.06, 0.98);
      B.add('rubber', new THREE.TorusGeometry(0.17, 0.07, 8, 16), 0x1c1c1c, [0, 0.94, -1.06], [0, 0, 0]);
      break;
    }
    case 'portal': {
      // cab-forward hauler: tall portal axles, flat cab, cargo box, snorkel
      for (const s of [-1, 1]) B.box('matte', dark, 0.1, 0.16, 2.5, s * 0.32, frameY, 0);
      B.box('metal', 0x8a9096, 0.56, 0.05, 1.0, 0, spec.belly + 0.02, 0);
      B.box('metal', 0x9aa0a6, 0.26, 0.22, 0.4, 0, spec.belly + 0.16, 0.1);
      const yb = 1.18, roof = 1.92;
      // cab over the front axle (wells cut through it), cargo box behind
      B.extrude('paint', main, [[0.24, yb], [0.24, roof], [1.2, roof], [1.38, 1.72], [1.4, yb]], 1.1, 0.04, 0, [{ z: zF, cy: R, r: wellR }]);
      B.extrude('glass', 0x24406e, [[0.9, 1.5], [0.9, 1.86], [1.18, 1.86], [1.34, 1.7]], 1.12, 0.01);
      B.box('matte', 0x546e7a, 1.12, 0.6, 1.4, 0, yb + 0.4, -0.66);                   // cargo box (above the rear wheels at full bump)
      B.box('paint', acc, 1.14, 0.06, 1.42, 0, yb + 0.72, -0.66);
      for (const s of [-1, 1]) {
        B.box('light', lightW, 0.14, 0.1, 0.03, s * 0.38, 1.32, 1.42);
        B.box('light', lightR, 0.08, 0.12, 0.03, s * 0.46, 1.28, -1.38);
        B.box('matte', dark, 0.08, 0.9, 0.08, s * 0.58, 1.7, 0.9);                     // mirror arms
      }
      B.cyl('matte', dark, 0.05, 0.9, 0.5, 1.95, 1.0, 'y', 10);                         // snorkel
      B.box('matte', dark, 0.9, 0.12, 0.14, 0, frameY + 0.06, 1.42);
      B.box('matte', dark, 0.9, 0.12, 0.12, 0, frameY + 0.06, -1.38);
      for (let i = 0; i < 4; i++) B.box('light', 0xfff3b0, 0.14, 0.07, 0.04, -0.27 + i * 0.18, roof + 0.06, 1.18);
      const dm = decalMaterial(9, 0xffffff, '#263238');
      for (const s of [-1, 1]) {
        const d = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.15), dm);
        d.position.set(s * 0.566, yb + 0.33, -0.66); d.rotation.y = s * Math.PI / 2;
        root.add(d);
      }
      break;
    }
    case 'jeep': {
      // open tub, fold-down windscreen, roll bar, round lamps, spare on the tailgate
      for (const s of [-1, 1]) B.box('matte', dark, 0.08, 0.14, 2.1, s * 0.28, frameY, 0);
      B.box('metal', 0x8a9096, 0.46, 0.05, 0.8, 0, spec.belly + 0.02, 0);
      B.box('metal', 0x9aa0a6, 0.22, 0.2, 0.34, 0, spec.belly + 0.15, 0);
      const yb = 0.98;
      B.extrude('paint', main, [[-1.22, yb], [-1.22, 1.3], [0.32, 1.3], [0.36, 1.24], [1.18, 1.22], [1.22, 1.14], [1.22, yb]], 0.94, 0.04, 0, wells);
      B.box('matte', 0x2b2b2b, 0.86, 0.03, 1.4, 0, 1.24, -0.45);                        // tub floor / seats
      for (const s of [-1, 1]) B.box('matte', 0x333333, 0.3, 0.3, 0.3, s * 0.22, 1.38, -0.15);
      // windscreen frame + glass
      B.box('paint', main, 0.9, 0.04, 0.05, 0, 1.62, 0.34);
      for (const s of [-1, 1]) B.box('paint', main, 0.04, 0.32, 0.05, s * 0.44, 1.46, 0.34);
      B.box('glass', 0x24406e, 0.84, 0.28, 0.02, 0, 1.46, 0.34);
      // roll bar
      const bar = (a, b) => B.beam('paint', acc, new V3(...a), new V3(...b), 0.028, 8);
      for (const s of [-1, 1]) { bar([s * 0.4, 1.3, -0.45], [s * 0.4, 1.62, -0.4]); bar([s * 0.4, 1.62, -0.4], [s * 0.4, 1.3, -0.95]); }
      bar([-0.4, 1.62, -0.4], [0.4, 1.62, -0.4]);
      // grille slots and round lamps
      for (let i = -3; i <= 3; i++) B.box('matte', dark, 0.04, 0.16, 0.02, i * 0.07, 1.08, 1.23);
      for (const s of [-1, 1]) { B.cyl('light', lightW, 0.07, 0.03, s * 0.33, 1.1, 1.23, 'z', 14); B.box('light', lightR, 0.06, 0.1, 0.03, s * 0.4, 1.12, -1.23); }
      B.add('rubber', new THREE.TorusGeometry(0.22, 0.09, 8, 16), 0x1c1c1c, [0, 1.2, -1.32], [0, 0, 0]);
      B.box('matte', dark, 0.82, 0.12, 0.12, 0, frameY + 0.04, 1.2);
      B.box('matte', dark, 0.82, 0.1, 0.1, 0, frameY + 0.04, -1.2);
      break;
    }
    case 'van': {
      // tall camper van: big side windows, roof tent, ladder, awning box
      for (const s of [-1, 1]) B.box('matte', dark, 0.1, 0.16, 2.6, s * 0.3, frameY, 0);
      B.box('metal', 0x8a9096, 0.5, 0.05, 1.0, 0, spec.belly + 0.02, 0);
      B.box('metal', 0x9aa0a6, 0.24, 0.22, 0.4, 0, spec.belly + 0.16, 0.1);
      const yb = 1.08, roof = 2.04;
      B.extrude('paint', main, [[-1.44, yb], [-1.44, roof], [0.85, roof], [1.3, 1.62], [1.44, 1.52], [1.44, yb]], 1.1, 0.05, 0, wells);
      B.extrude('glass', 0x24406e, [[0.6, 1.62], [0.6, 1.94], [0.86, 1.94], [1.24, 1.64]], 1.12, 0.01);
      B.box('paint', acc, 1.12, 0.12, 2.0, 0, 1.4, -0.3);                               // stripe
      for (const s of [-1, 1]) {
        B.box('glass', 0x24406e, 0.02, 0.3, 1.1, s * 0.56, 1.75, -0.45);
        B.box('light', lightW, 0.16, 0.09, 0.03, s * 0.38, 1.36, 1.46);
        B.box('light', lightR, 0.08, 0.16, 0.03, s * 0.48, 1.4, -1.46);
      }
      B.box('matte', 0x37474f, 0.9, 0.24, 1.3, 0, roof + 0.14, -0.4);                   // roof tent
      B.box('paint', acc, 0.92, 0.04, 1.32, 0, roof + 0.28, -0.4);
      for (let i = 0; i < 6; i++) B.box('metal', 0xb0b8c0, 0.36, 0.025, 0.025, 0.2, 1.2 + i * 0.15, -1.48); // ladder rungs
      for (const x of [0.04, 0.36]) B.box('metal', 0xb0b8c0, 0.025, 0.9, 0.025, x, 1.6, -1.48);
      B.box('matte', dark, 0.86, 0.14, 0.14, 0, frameY + 0.08, 1.46);
      B.box('matte', dark, 0.86, 0.12, 0.12, 0, frameY + 0.08, -1.46);
      break;
    }
    case 'mega': {
      // big-tyre truck: narrow cab high on the frame, flared tube bumpers
      for (const s of [-1, 1]) B.box('matte', dark, 0.1, 0.16, 2.4, s * 0.3, frameY, 0);
      B.box('metal', 0x8a9096, 0.5, 0.05, 0.9, 0, spec.belly + 0.02, 0);
      B.box('metal', 0x9aa0a6, 0.26, 0.24, 0.4, 0, spec.belly + 0.18, 0);
      B.cyl('metal', 0xb0b8c0, 0.09, 0.34, 0, spec.belly + 0.2, 0.34, 'z', 12);
      const yb = 1.38, roof = 2.02;
      B.extrude('paint', main, [[-1.56, yb], [-1.56, 1.68], [-0.4, 1.68], [-0.36, roof], [0.3, roof], [0.6, 1.7], [1.5, 1.64], [1.56, 1.52], [1.56, yb]], 0.92, 0.05, 0, wells);
      B.extrude('glass', 0x24406e, [[-0.32, 1.7], [-0.32, 1.96], [0.28, 1.96], [0.54, 1.72]], 0.94, 0.01);
      for (const s of [-1, 1]) {
        B.box('matte', dark, 0.08, yb - frameY + 0.06, 0.7, s * 0.42, (yb + frameY) / 2, 0);
        B.box('light', lightW, 0.16, 0.1, 0.03, s * 0.3, 1.52, 1.57);
        B.box('light', lightR, 0.08, 0.14, 0.03, s * 0.38, 1.52, -1.57);
      }
      for (let i = 0; i < 5; i++) B.box('light', 0xfff3b0, 0.13, 0.07, 0.04, -0.3 + i * 0.15, roof + 0.06, 0.1);
      B.box('matte', dark, 0.86, 0.14, 0.14, 0, frameY + 0.06, 1.5);
      B.box('matte', dark, 0.86, 0.14, 0.14, 0, frameY + 0.06, -1.5);
      break;
    }
    case 'scout': {
      // long-travel buggy: tube frame with a roof, seat and rear motor box
      const tube = (a, b, c = acc) => B.beam('paint', c, new V3(...a), new V3(...b), 0.028, 8);
      const y0 = spec.belly + 0.06, y1 = 1.45;
      for (const s of [-1, 1]) {
        const x = s * 0.2;
        tube([x, y0, 0.55], [x, y0, -0.55]);
        tube([x, y0, 0.55], [x * 1.2, y1, 0.15]); tube([x, y0, -0.55], [x * 1.2, y1, -0.4]);
        tube([x * 1.2, y1, 0.15], [x * 1.2, y1, -0.4]);
        tube([x, y0, 0], [x * 1.2, y1, 0.15]);
      }
      for (const [z, y] of [[0.55, y0], [-0.55, y0], [0.15, y1], [-0.4, y1]]) tube([-0.2 * (y === y1 ? 1.2 : 1), y, z], [0.2 * (y === y1 ? 1.2 : 1), y, z]);
      B.box('paint', main, 0.5, 0.03, 0.6, 0, y1 + 0.03, -0.12);                          // roof panel
      B.box('metal', 0x9aa0a6, 0.38, 0.03, 1.0, 0, spec.belly + 0.015, 0);                // skid
      B.box('matte', 0x222222, 0.3, 0.36, 0.3, 0, y0 + 0.24, 0);                          // seat
      B.box('paint', main, 0.36, 0.26, 0.4, 0, y0 + 0.16, -0.42);                         // motor box
      for (const s of [-1, 1]) B.box('paint', main, 0.012, 0.3, 0.5, s * 0.205, y0 + 0.3, 0.2);
      for (const s of [-1, 1]) B.cyl('light', 0xfff3b0, 0.06, 0.04, s * 0.12, y1 + 0.08, 0.2, 'z', 12);
      break;
    }
  }
  // antenna
  B.cyl('matte', 0x111111, 0.011, 0.7, -0.3 * Math.sign(tw), spec.top - 0.05 + 0.35 - (spec.body === 'comp' ? 0.1 : 0), -0.4, 'y', 5);
  B.build(root, true, 'chassis');

  // axles: housing, diff, tie rod; links + shocks to the chassis. Everything on the axle stays
  // inboard of where the tyre sweeps at full steering lock and full axle roll.
  const rollMax = Math.atan2(spec.droop + spec.bump, spec.track);
  for (const ax of axles) {
    const A = new PartList(), zf = ax.front ? 1 : -1;
    const lock = spec.steer * (ax.front ? 1 : spec.rearSteer || 0);
    const inner = tw - spec.wheelW / 2;                                       // tyre inner face
    const clear = inner - Math.max(R * Math.sin(lock) + spec.wheelW / 2 * (1 - Math.cos(lock)), R * Math.sin(rollMax)) - 0.1;
    const xa = Math.max(0.1, Math.min(0.3, clear));                          // link / shock mounts on the axle
    A.cyl('metal', 0x9aa0a6, 0.055, spec.track * 0.72, 0, portal, 0, 'x', 10);
    A.add('metal', new THREE.SphereGeometry(0.15, 14, 10), 0x9aa0a6, [0.08, portal - 0.02, 0], [0, 0, 0], [0.9, 1, 1]);  // pumpkin
    if (lock > 0) A.cyl('metal', chrome, 0.018, xa * 2, 0, portal + 0.1, -zf * 0.2, 'x', 6);                         // tie rod
    A.build(ax.group, true, ax.front ? 'axleF' : 'axleR');
    // links: two lower, two upper (a triangulated 4-link)
    for (const s of [-1, 1]) {
      link('matte', dark, 0.022, [null, new V3(s * Math.min(0.26, xa), frameY - 0.05, zf * (zF - 0.62))], [ax.group, new V3(s * xa, portal - 0.08, 0)]);
      link('metal', chrome, 0.018, [null, new V3(s * 0.12, frameY + 0.07, zf * (zF - 0.5))], [ax.group, new V3(s * 0.12, portal + 0.14, 0)]);
      // coil-over shock: body from the chassis, shaft to the axle, spring around both
      const top = [null, new V3(s * Math.min(0.3, xa + 0.04), Math.min(frameY + 0.36, spec.top - 0.08), zf * (zF - 0.14))];
      const bot = [ax.group, new V3(s * Math.max(0.1, xa - 0.04), portal + 0.04, 0)];
      link('paint', acc, 0.042, top, bot, 0, 0.52);
      link('metal', chrome, 0.016, top, bot, 0.4, 1);
      link('spring', acc, 0.06, top, bot, 0.18, 0.86);
    }
  }

  const wheels = [];
  for (const ax of axles) for (const side of [1, -1]) {
    const w = makeWheel({ ...spec, wheelR: R, wheelW: spec.wheelW }, side);
    w.pivot.position.set(side * tw, 0, 0);
    ax.group.add(w.pivot);
    const kn = new THREE.Mesh(new THREE.BoxGeometry(0.08, portal ? portal + 0.12 : 0.14, 0.14), mat(0x7a8087, 'metal'));
    kn.position.set(-side * (spec.wheelW / 2 + 0.045), portal / 2, 0);
    kn.castShadow = true;
    w.pivot.add(kn);
    wheels.push({ ...w, front: ax.front, side, r: R, w: spec.wheelW });
  }

  const pa = new V3(), pb = new V3(), dir = new V3(), up = new V3(0, 1, 0);
  const update = () => {
    for (const ax of axles) ax.group.updateMatrix();
    for (const d of dyn) {
      pa.copy(d.a[1]); if (d.a[0]) pa.applyMatrix4(d.a[0].matrix);
      pb.copy(d.b[1]); if (d.b[0]) pb.applyMatrix4(d.b[0].matrix);
      dir.subVectors(pb, pa);
      const L = dir.length();
      d.m.position.copy(pa).addScaledVector(dir, d.f0);
      d.m.quaternion.setFromUnitVectors(up, dir.multiplyScalar(1 / L));
      d.m.scale.set(d.r, L * (d.f1 - d.f0), d.r);
    }
  };
  update();
  const model = { root, wheels, axles, update, spec };
  if (opts.ghost) {
    const gm = new THREE.MeshStandardMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.4, emissive: 0x1a4a66 });
    root.traverse((o) => { if (o.isMesh) { o.material = gm; o.castShadow = false; } });
  }
  return model;
}
