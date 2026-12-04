import * as THREE from 'three';
import { PartList, makeWheel, decalMaterial, MODEL_EDIT } from './vehicles.js';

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
    color: 0x2e7d32, accent: 0xffb300, rim: 0x2b2b2b, rimStyle: 'beadlock', knobby: true,
    wheelR: 0.46, wheelW: 0.3, wheelbase: 1.8, track: 1.3, droop: 0.2, bump: 0.15,
    comY: 0.62, mass: 1.15, maxSpeed: 5.5, motor: 1.25, grip: 1.0, steer: 0.55, rearSteer: 0,
    hullW: 1.0, hullL: 2.6, belly: 0.3, top: 1.62,
  },
  {
    id: 'spider', name: 'Spider', kind: 'Comp Crawler · 4WS', body: 'comp',
    color: 0xe53935, accent: 0xffffff, rim: 0xe0e0e0, rimStyle: 'five', knobby: true,
    wheelR: 0.52, wheelW: 0.34, wheelbase: 1.5, track: 1.34, droop: 0.26, bump: 0.14,
    comY: 0.48, mass: 0.95, maxSpeed: 4.6, motor: 1.45, grip: 1.12, steer: 0.6, rearSteer: 0.8,
    hullW: 1.0, hullL: 2.6, belly: 0.36, top: 1.8,
  },
  {
    id: 'pebble', name: 'Pebble', kind: 'Mini Crawler', body: 'mini',
    color: 0xffca28, accent: 0x3949ab, rim: 0xfafafa, rimStyle: 'steelie', knobby: true,
    wheelR: 0.34, wheelW: 0.24, wheelbase: 1.15, track: 0.98, droop: 0.16, bump: 0.11,
    comY: 0.42, mass: 0.6, maxSpeed: 4.4, motor: 1.3, grip: 1.05, steer: 0.6, rearSteer: 0,
    hullW: 0.78, hullL: 1.9, belly: 0.22, top: 1.28,
  },
  {
    id: 'mule', name: 'Mule', kind: 'Portal-Axle Hauler', body: 'portal',
    color: 0xef6c00, accent: 0x263238, rim: 0x9e9e9e, rimStyle: 'steelie', knobby: true,
    wheelR: 0.5, wheelW: 0.32, wheelbase: 1.95, track: 1.38, droop: 0.22, bump: 0.16,
    comY: 0.82, mass: 1.4, maxSpeed: 6, motor: 1.15, grip: 1.0, steer: 0.5, rearSteer: 0,
    hullW: 1.1, hullL: 2.8, belly: 0.48, top: 1.95,
  },
  {
    id: 'willow', name: 'Willow', kind: 'Classic Open 4x4', body: 'jeep',
    color: 0x7cb342, accent: 0xf5f5f5, rim: 0xeeeeee, rimStyle: 'steelie', knobby: true,
    wheelR: 0.44, wheelW: 0.3, wheelbase: 1.6, track: 1.24, droop: 0.2, bump: 0.14,
    comY: 0.6, mass: 1.0, maxSpeed: 5.2, motor: 1.25, grip: 1.02, steer: 0.58, rearSteer: 0,
    hullW: 0.95, hullL: 2.4, belly: 0.3, top: 1.62,
  },
  {
    id: 'overlander', name: 'Overlander', kind: 'Lifted Camper Van', body: 'van',
    color: 0xeceff1, accent: 0x00897b, rim: 0x424242, rimStyle: 'beadlock', knobby: true,
    wheelR: 0.48, wheelW: 0.32, wheelbase: 1.9, track: 1.34, droop: 0.2, bump: 0.15,
    comY: 0.86, mass: 1.35, maxSpeed: 5.8, motor: 1.15, grip: 1.0, steer: 0.5, rearSteer: 0,
    hullW: 1.1, hullL: 2.9, belly: 0.34, top: 2.3,
  },
  {
    id: 'bigfoot', name: 'Bigfoot Jr', kind: 'Mega-Tyre Crawler · 4WS', body: 'mega',
    color: 0x1565c0, accent: 0xffeb3b, rim: 0xb0bec5, rimStyle: 'beadlock', knobby: true,
    wheelR: 0.64, wheelW: 0.46, wheelbase: 1.9, track: 1.66, droop: 0.26, bump: 0.18,
    comY: 0.92, mass: 1.6, maxSpeed: 5.4, motor: 1.3, grip: 1.05, steer: 0.5, rearSteer: 0.5,
    hullW: 0.9, hullL: 3.0, belly: 0.5, top: 2.1,
  },
  {
    id: 'scout', name: 'Dune Scout', kind: 'Long-Travel Buggy', body: 'scout',
    color: 0xff7043, accent: 0x263238, rim: 0x212121, rimStyle: 'dish', knobby: true,
    wheelR: 0.5, wheelW: 0.34, wheelbase: 1.7, track: 1.44, droop: 0.3, bump: 0.2,
    comY: 0.55, mass: 0.9, maxSpeed: 6.4, motor: 1.2, grip: 1.0, steer: 0.6, rearSteer: 0,
    hullW: 0.96, hullL: 3.0, belly: 0.38, top: 1.85,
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
  MODEL_EDIT.model = spec.id;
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

  // ---- body toolkit -------------------------------------------------------------------------
  const liner = 0x151517, plastic = 0x26282b;
  // Body shell: side profile extruded across `width`, wells cut for the tyres at full bump, dark
  // fender liners inside the wells, flares around them, and a filler down to the frame so the
  // body sits on the chassis instead of floating above it.
  const shell = (pts, width, { color = main, bevel = 0.05, flare = 0.05, flareColor = plastic, onlyFront = false, fill = true } = {}) => {
    const ws = onlyFront ? [wells[0]] : wells;
    B.extrude('paint', color, pts, width, bevel, 0, ws);
    const ys = pts.map((p) => p[1]), yb = Math.min(...ys), zs = pts.map((p) => p[0]);
    const hw = width / 2;
    for (const w of ws) {
      const dy = yb - w.cy;
      if (Math.abs(dy) >= w.r) continue;
      const th0 = Math.asin(dy / w.r), arc = Math.PI - 2 * th0;
      // liner: the upper part of a dark tube inside the arch
      B.add('matte', new THREE.CylinderGeometry(w.r - 0.005, w.r - 0.005, width + bevel * 2 - 0.01, 22, 1, true, th0, arc), liner, [0, w.cy, w.z], [0, 0, Math.PI / 2]);
      if (flare) for (const s of [-1, 1]) {
        B.add('matte', new THREE.TorusGeometry(w.r + flare * 0.6, flare, 6, 22, arc), flareColor, [s * (hw + bevel), w.cy, w.z], [0, Math.PI / 2, th0]);
      }
    }
    if (fill) {
      // filler panel between the frame and the body, kept out of the wells
      const top = frameY + 0.07, zMin = Math.min(...zs), zMax = Math.max(...zs);
      const cut = (w) => (Math.abs(top - w.cy) < w.r ? Math.sqrt(w.r * w.r - (top - w.cy) ** 2) : 0) + 0.02;
      const spans = [];
      let z0 = zMin;
      for (const w of [...ws].sort((a, b) => a.z - b.z)) { spans.push([z0, w.z - cut(w)]); z0 = w.z + cut(w); }
      spans.push([z0, zMax]);
      for (const [a, b] of spans) if (b - a > 0.05 && yb - top > 0.01) B.box('matte', plastic, width - 0.08, yb - top + 0.02, b - a, 0, (yb + top) / 2, (a + b) / 2);
    }
    return hw + bevel;
  };
  const both = (fn) => { fn(1); fn(-1); };
  // Glass you can see through, laid on a slope from p1 to p2 ([z, y]); its outside is to the left
  // walking from p1 to p2, `off` lifts it off the surface.
  const tint = 0xa9d2ee;
  const pane = ([z1, y1], [z2, y2], width, off = 0.004, frac = 0.96) => {
    const dz = z2 - z1, dy = y2 - y1, L = Math.hypot(dz, dy), nz = -dy / L, ny = dz / L;
    B.box('clear', tint, width, L * frac, 0.01, 0, (y1 + y2) / 2 + ny * off, (z1 + z2) / 2 + nz * off, Math.atan2(dz, dy));
  };
  const sideGlass = (pts, x) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: 0.008, bevelEnabled: false });
    g.rotateY(-Math.PI / 2); g.translate(0.004, 0, 0);
    B.add('clear', g, tint, [x, 0, 0]);
  };
  /**
   * A see-through cab on top of the body at the belt line: roof on A/B/C pillars, clear glass all
   * round, and an interior (floor, seats, dash, steering wheel) that shows through it.
   * z0 / z1: back and front of the cab at the belt; zr0 / zr1: back and front of the roof.
   */
  const greenhouse = ({ z0, zr0, zr1, z1, belt, roof, w, pillars = [], color = main, seats = 2 }) => {
    const hx = w / 2 - 0.025;
    B.box('paint', color, w, 0.05, zr1 - zr0 + 0.05, 0, roof, (zr0 + zr1) / 2);            // roof
    both((sx) => {
      B.beam('paint', color, new V3(sx * hx, belt, z1), new V3(sx * hx, roof, zr1), 0.028, 8);   // A pillar
      B.beam('paint', color, new V3(sx * hx, belt, z0), new V3(sx * hx, roof, zr0), 0.032, 8);   // C pillar
      for (const z of pillars) B.beam('paint', color, new V3(sx * hx, belt, z), new V3(sx * hx, roof, z), 0.024, 8);
      B.beam('paint', color, new V3(sx * hx, belt, z0), new V3(sx * hx, belt, z1), 0.02, 6);     // window sill
      sideGlass([[z0, belt], [zr0, roof - 0.02], [zr1, roof - 0.02], [z1, belt]], sx * (hx + 0.012));
    });
    pane([z1, belt], [zr1, roof - 0.02], w - 0.06);                                          // windscreen
    pane([z0, belt], [zr0, roof - 0.02], w - 0.06, -0.004);                                  // rear window
    // interior
    const mid = (z0 + z1) / 2;
    B.box('matte', 0x2a2a2a, w - 0.06, 0.012, z1 - z0 - 0.06, 0, belt + 0.006, mid);
    const sz = Math.min(0.24, (z1 - z0) * 0.3), sy = belt + 0.012, sw = (w - 0.12) / 2 - 0.02;
    const xs = seats === 1 ? [0] : [w / 4 - 0.02, -(w / 4 - 0.02)];
    const bh = Math.min(0.26, (roof - belt) * 0.6);
    for (const x of xs) {
      const ww = seats === 1 ? sw * 1.2 : sw;
      B.box('matte', 0x3a3d42, ww, 0.07, sz, x, sy + 0.035, mid - 0.02);
      B.box('matte', 0x3a3d42, ww, bh, 0.06, x, sy + bh / 2, mid - 0.02 - sz / 2);
    }
    B.box('matte', 0x222222, w - 0.08, 0.06, 0.08, 0, belt + 0.03, z1 - 0.07);             // dash
    const xw = xs[0], zw = z1 - 0.16, yw = belt + Math.min(0.16, (roof - belt) * 0.4);
    B.beam('matte', 0x222222, new V3(xw, belt + 0.05, z1 - 0.08), new V3(xw, yw, zw), 0.01, 6);
    B.add('matte', new THREE.TorusGeometry(0.055, 0.01, 6, 16), 0x222222, [xw, yw, zw], [0.6, 0, 0]);
  };
  const lamp = (x, y, z, r, dir = 1) => {                 // round lamp with a chrome bezel, facing +z (dir 1) or -z
    B.cyl('metal', chrome, r * 1.28, 0.03, x, y, z, 'z', 18);
    B.cyl('light', lightW, r, 0.032, x, y, z + dir * 0.006, 'z', 18);
  };
  const grille = (w, h, y, z, bars = 7) => {
    B.box('metal', chrome, w + 0.04, h + 0.04, 0.025, 0, y, z);
    B.box('matte', 0x101010, w, h, 0.03, 0, y, z + 0.004);
    for (let i = 0; i < bars; i++) B.box('metal', 0x8e959c, 0.018, h * 0.9, 0.012, -w / 2 + (w * (i + 0.5)) / bars, y, z + 0.02);
  };
  const seam = (x, y0, y1, z) => both((s) => B.box('matte', 0x111111, 0.006, y1 - y0, 0.012, s * x, (y0 + y1) / 2, z));
  const handle = (x, y, z) => both((s) => B.box('metal', chrome, 0.014, 0.025, 0.08, s * x, y, z));
  const mirror = (x, y, z) => both((s) => {
    B.box('matte', plastic, 0.12, 0.025, 0.025, s * (x + 0.06), y - 0.05, z);
    B.box('matte', plastic, 0.05, 0.1, 0.12, s * (x + 0.13), y, z);
    B.box('glass', 0x8fb4d8, 0.004, 0.08, 0.1, s * (x + 0.156), y, z);
  });
  const tubeBumper = (w, y, z, dir, { winch = false, lights = false } = {}) => {
    const hw = w / 2;
    B.beam('matte', dark, new V3(-hw, y, z), new V3(hw, y, z), 0.045, 10);
    B.beam('matte', dark, new V3(-hw * 0.8, y + 0.14, z - dir * 0.02), new V3(hw * 0.8, y + 0.14, z - dir * 0.02), 0.03, 8);
    both((s) => { B.beam('matte', dark, new V3(s * hw, y, z), new V3(s * hw * 0.8, y + 0.14, z - dir * 0.02), 0.03, 8); B.add('paint', new THREE.TorusGeometry(0.035, 0.012, 6, 10), 0xe53935, [s * hw * 0.55, y - 0.02, z + dir * 0.05], [0, Math.PI / 2, 0]); });
    B.box('matte', dark, w * 0.6, 0.14, 0.06, 0, y + 0.06, z - dir * 0.04);                // plate
    if (winch) { B.cyl('matte', 0x3a3d42, 0.06, w * 0.34, 0, y + 0.07, z + dir * 0.02, 'x', 12); B.box('metal', 0xb0b8c0, 0.06, 0.05, 0.03, 0, y + 0.07, z + dir * 0.09); }
    if (lights) both((s) => lamp(s * hw * 0.7, y + 0.2, z + dir * 0.01, 0.04, dir));
  };
  const sliders = (x, y, z0, z1) => both((s) => {
    B.beam('matte', dark, new V3(s * x, y, z0), new V3(s * x, y, z1), 0.028, 8);
    B.beam('matte', dark, new V3(s * (x - 0.08), y, z0), new V3(s * x, y, z0 + 0.06), 0.022, 6);
    B.beam('matte', dark, new V3(s * (x - 0.08), y, z1), new V3(s * x, y, z1 - 0.06), 0.022, 6);
  });
  const lightBar = (w, y, z, n = 5) => {
    B.box('matte', dark, w, 0.07, 0.08, 0, y, z);
    for (let i = 0; i < n; i++) B.box('light', 0xfff3b0, w / n - 0.02, 0.05, 0.02, -w / 2 + (w * (i + 0.5)) / n, y, z + 0.035);
  };
  const ladder = () => {
    // frame rails, cross members, skid and drivetrain under the body
    // (narrow, like a real crawler frame: the steered, flexed tyres swing in close beside it)
    const railX = Math.min(0.16, tw * 0.26);
    both((s) => B.box('matte', dark, 0.08, 0.14, spec.hullL * 0.86, s * railX, frameY, 0));
    for (const z of [-0.5, 0.15, 0.7]) B.box('matte', dark, 0.32, 0.08, 0.07, 0, frameY, z * spec.hullL / 2.6);
    B.box('metal', 0x8a9096, 0.46, 0.04, Math.min(0.8, spec.wheelbase - 2 * R), 0, spec.belly + 0.02, 0);  // skid plate, clear of the steered tyres
    B.box('metal', 0x9aa0a6, 0.2, 0.2, 0.32, 0, spec.belly + 0.15, 0);                   // transmission
    B.cyl('metal', 0xb0b8c0, 0.075, 0.26, 0, spec.belly + 0.17, 0.27, 'z', 12);          // motor
    B.cyl('paint', 0xd32f2f, 0.078, 0.06, 0, spec.belly + 0.17, 0.36, 'z', 12);          // can band
  };
  const numberOn = (n, x, y, z, w = 0.4, h = 0.15, bg = acc) => {
    const dm = decalMaterial(n, bg, '#1a2a52');
    both((s) => { const d = new THREE.Mesh(new THREE.PlaneGeometry(w, h), dm); d.position.set(s * (x + 0.004), y, z); d.rotation.y = s * Math.PI / 2; root.add(d); });
  };

  // A pickup: shell with an open bed, a narrower cab with glass, grille, lamps, doors, bumpers
  const pickup = ({ len, yb, belt, hoodY, roof, width, cab0, cab1, ws0, num }) => {
    const bedFloor = belt - 0.16;
    const hw = shell([[-len, yb], [-len, belt], [-len + 0.05, belt], [-len + 0.05, bedFloor], [cab0 - 0.04, bedFloor], [cab0 - 0.04, belt], [cab1, belt + 0.02], [len - 0.12, hoodY], [len, hoodY - 0.1], [len, yb]], width);
    // bed: side walls, liner, spare + jerry cans
    both((s) => B.box('paint', main, 0.04, belt - bedFloor, cab0 - 0.04 + len - 0.05, s * (width / 2 + 0.03), (belt + bedFloor) / 2, (cab0 - 0.04 - len + 0.05) / 2));
    B.box('matte', 0x2a2a2a, width - 0.04, 0.02, cab0 - 0.08 + len - 0.05, 0, bedFloor + 0.012, (cab0 - 0.04 - len + 0.05) / 2);
    B.add('rubber', new THREE.TorusGeometry(R * 0.55, R * 0.22, 8, 18), 0x1c1c1c, [0, bedFloor + R * 0.25, (cab0 - len) / 2 - 0.05], [Math.PI / 2, 0, 0]);
    both((s) => B.box('paint', 0xc62828, 0.1, 0.22, 0.16, s * (width / 2 - 0.1), bedFloor + 0.12, cab0 - 0.16));
    // cab: slightly narrower than the body, see-through, with seats inside
    const cw = width - 0.08;
    greenhouse({ z0: cab0, zr0: cab0 + 0.06, zr1: ws0, z1: cab1, belt: belt + 0.02, roof, w: cw, pillars: [(cab0 + ws0) / 2 + 0.06] });
    // front: grille, lamps, bumper; rear: tail lamps, bumper
    grille(width * 0.5, (hoodY - yb) * 0.55, yb + (hoodY - yb) * 0.45, len + 0.055);
    both((s) => lamp(s * width * 0.36, yb + (hoodY - yb) * 0.5, len + 0.055, 0.06));
    both((s) => B.box('light', lightR, 0.06, 0.14, 0.03, s * (width / 2 - 0.02), belt - 0.1, -len - 0.055));
    tubeBumper(Math.min(width * 0.86, spec.track - spec.wheelW - 0.06), frameY + 0.03, len + 0.1, 1, { winch: true, lights: true });
    tubeBumper(Math.min(width * 0.86, spec.track - spec.wheelW - 0.06), frameY + 0.03, -len - 0.08, -1);
    // doors, handles, mirrors, sliders, roof bar, number
    seam(hw + 0.002, yb + 0.05, belt + 0.01, cab0 + 0.02); seam(hw + 0.002, yb + 0.05, belt + 0.01, cab1 - 0.1);
    handle(hw + 0.006, belt - 0.07, cab0 + 0.14);
    mirror(cw / 2 + 0.03, belt + 0.1, cab1 - 0.12);
    sliders(hw - 0.02, yb - 0.04, -zF + wellR * 0.7, zF - wellR * 0.7);
    lightBar(cw * 0.8, roof + 0.06, (cab0 + ws0) / 2 + 0.1);
    numberOn(num, hw, (yb + belt) / 2 + 0.02, (cab0 + cab1) / 2 - 0.05, 0.36, 0.14);
  };

  switch (spec.body) {
    case 'pickup': {
      ladder();
      pickup({ len: 1.4, yb: 0.98, belt: 1.3, hoodY: 1.24, roof: 1.64, width: 1.0, cab0: -0.44, cab1: 0.5, ws0: 0.2, num: 17 });
      B.beam('metal', 0x8a9096, new V3(-0.2, frameY - 0.02, -0.6), new V3(-0.26, 1.26, -1.2), 0.025, 8);   // exhaust up the bed
      break;
    }
    case 'mega': {
      ladder();
      pickup({ len: 1.58, yb: 1.38, belt: 1.7, hoodY: 1.64, roof: 2.06, width: 0.94, cab0: -0.42, cab1: 0.58, ws0: 0.3, num: 1 });
      break;
    }
    case 'mini': {
      // rounded little 4x4: body, smaller glasshouse, big round eyes
      ladder();
      const yb = 0.74, belt = 0.97;
      const hw = shell([[-0.98, yb], [-1.0, belt - 0.04], [-0.97, belt], [0.5, belt + 0.01], [0.9, 0.94], [1.0, 0.86], [1.0, yb]], 0.8, { bevel: 0.08, flare: 0.045 });
      greenhouse({ z0: -0.9, zr0: -0.84, zr1: 0.12, z1: 0.5, belt, roof: 1.26, w: 0.72, pillars: [-0.2] });
      B.box('paint', acc, 0.6, 0.012, 0.6, 0, 1.291, -0.36);                               // roof stripe
      both((s) => lamp(s * 0.25, 0.86, 1.085, 0.075));
      grille(0.26, 0.09, 0.82, 1.085, 5);
      both((s) => B.box('light', lightR, 0.06, 0.1, 0.03, s * 0.32, 0.9, -1.085));
      tubeBumper(0.62, frameY + 0.02, 1.08, 1);
      tubeBumper(0.62, frameY + 0.02, -1.06, -1);
      B.add('rubber', new THREE.TorusGeometry(0.17, 0.07, 8, 16), 0x1c1c1c, [0, 0.92, -1.12], [0, 0, 0]);
      B.cyl('metal', spec.rim, 0.1, 0.06, 0, 0.92, -1.12, 'z', 12);
      seam(hw + 0.002, yb + 0.04, belt, -0.1); seam(hw + 0.002, yb + 0.04, belt, 0.45);
      handle(hw + 0.006, belt - 0.05, 0.0);
      mirror(0.37, belt + 0.06, 0.4);
      break;
    }
    case 'jeep': {
      // open tub with door cut-outs, fold-up windscreen, roll bar, seats, flat fenders
      ladder();
      const yb = 0.98, top = 1.3, floor = 1.08, W = 0.94;
      const hw = shell([[-1.22, yb], [-1.22, top], [-1.17, top], [-1.17, floor], [0.26, floor], [0.26, top], [0.32, top], [1.14, 1.24], [1.22, 1.16], [1.22, yb]], W, { flare: 0.06 });
      // tub walls (lower in the door openings) and tailgate
      both((s) => {
        B.box('paint', main, 0.04, top - floor, 0.6, s * (W / 2 + 0.03), (top + floor) / 2, -0.87);
        B.box('paint', main, 0.04, 0.1, 0.62, s * (W / 2 + 0.03), floor + 0.05, -0.26);
        B.box('paint', main, 0.04, top - floor, 0.06, s * (W / 2 + 0.03), (top + floor) / 2, 0.23);
      });
      B.box('matte', 0x2b2b2b, W - 0.06, 0.02, 1.4, 0, floor + 0.01, -0.46);
      for (const [x, z] of [[0.22, -0.2], [-0.22, -0.2]]) { B.box('matte', 0x3a3a3a, 0.3, 0.1, 0.3, x, floor + 0.08, z); B.box('matte', 0x3a3a3a, 0.3, 0.32, 0.08, x, floor + 0.28, z - 0.15); }
      B.box('matte', 0x3a3a3a, W - 0.14, 0.1, 0.32, 0, floor + 0.08, -0.85); B.box('matte', 0x3a3a3a, W - 0.14, 0.3, 0.08, 0, floor + 0.26, -1.02);
      B.box('matte', 0x2b2b2b, W - 0.1, 0.12, 0.08, 0, top - 0.02, 0.22);                 // dash
      B.beam('matte', 0x222222, new V3(0.22, top - 0.02, 0.2), new V3(0.22, top + 0.1, 0.02), 0.012, 6);
      B.add('matte', new THREE.TorusGeometry(0.1, 0.012, 6, 16), 0x222222, [0.22, top + 0.1, 0.02], [0.5, 0, 0]);
      // windscreen
      B.box('paint', main, W, 0.04, 0.05, 0, 1.64, 0.3);
      both((s) => B.box('paint', main, 0.04, 0.34, 0.05, s * (W / 2 - 0.02), 1.47, 0.3));
      B.box('clear', tint, W - 0.08, 0.3, 0.012, 0, 1.47, 0.3);
      // roll bar
      const bar = (a, b) => B.beam('paint', acc, new V3(...a), new V3(...b), 0.03, 8);
      both((s) => { bar([s * 0.42, top, -0.42], [s * 0.42, 1.66, -0.46]); bar([s * 0.42, 1.66, -0.46], [s * 0.42, top, -1.0]); });
      bar([-0.42, 1.66, -0.46], [0.42, 1.66, -0.46]);
      // classic 7-slot grille, round lamps in it, flat-top fenders
      B.box('paint', main, 0.66, 0.24, 0.03, 0, 1.08, 1.265);
      for (let i = -3; i <= 3; i++) B.box('matte', 0x111111, 0.035, 0.16, 0.012, i * 0.065, 1.08, 1.283);
      both((s) => lamp(s * 0.27, 1.1, 1.283, 0.055));
      both((s) => B.box('light', lightR, 0.05, 0.1, 0.03, s * 0.42, 1.16, -1.275));
      tubeBumper(0.86, frameY + 0.04, 1.3, 1, { winch: true });
      tubeBumper(0.86, frameY + 0.04, -1.3, -1);
      B.add('rubber', new THREE.TorusGeometry(0.22, 0.09, 8, 16), 0x1c1c1c, [0, 1.2, -1.34], [0, 0, 0]);
      B.cyl('metal', spec.rim, 0.13, 0.08, 0, 1.2, -1.34, 'z', 12);
      sliders(hw - 0.02, yb - 0.04, -0.45, 0.25);
      mirror(W / 2, 1.34, 0.26);
      numberOn(5, hw, 1.12, 0.72, 0.34, 0.13);
      break;
    }
    case 'van': {
      // one-box camper: rounded nose, windows down the side, sliding door, roof tent, ladder
      ladder();
      const yb = 1.06, roof = 2.04, W = 1.08;
      const belt = 1.56;
      const hw = shell([[-1.46, yb], [-1.46, belt], [1.22, belt + 0.06], [1.46, 1.5], [1.46, yb]], W, { bevel: 0.07 });
      greenhouse({ z0: -1.44, zr0: -1.4, zr1: 0.8, z1: 1.22, belt, roof, w: W + 0.1, pillars: [0.62, -0.12, -0.92] });
      B.box('matte', 0x5d4037, W - 0.1, 0.18, 0.8, 0, belt + 0.09, -1.0);                // bunk in the back
      B.box('paint', acc, W + 0.15, 0.14, 2.3, 0, 1.36, -0.2);                           // two-tone band
      seam(hw + 0.002, yb + 0.06, 1.96, 0.62); seam(hw + 0.002, yb + 0.06, 1.96, -0.12); seam(hw + 0.002, yb + 0.06, 1.96, -0.92);
      handle(hw + 0.006, 1.5, 0.5); handle(hw + 0.006, 1.5, -0.2);
      grille(0.56, 0.16, 1.32, 1.53, 6);
      both((s) => { B.box('light', lightW, 0.18, 0.1, 0.03, s * 0.4, 1.34, 1.53); B.box('light', lightR, 0.08, 0.22, 0.03, s * 0.5, 1.5, -1.535); });
      tubeBumper(0.84, frameY + 0.06, 1.56, 1, { winch: true, lights: true });
      tubeBumper(0.84, frameY + 0.06, -1.56, -1);
      // roof: folded tent with straps, rack rails
      both((s) => B.box('matte', dark, 0.04, 0.05, 1.9, s * 0.48, roof + 0.05, -0.3));
      B.box('matte', 0x37474f, 0.86, 0.22, 1.3, 0, roof + 0.17, -0.45);
      for (const z of [-0.85, -0.05]) B.box('matte', 0x111111, 0.88, 0.235, 0.05, 0, roof + 0.17, z);
      lightBar(0.8, roof + 0.08, 0.58);
      for (let i = 0; i < 6; i++) B.box('metal', 0xb0b8c0, 0.34, 0.025, 0.025, 0.24, 1.2 + i * 0.15, -1.55);
      for (const x of [0.08, 0.4]) B.box('metal', 0xb0b8c0, 0.025, 0.9, 0.025, x, 1.6, -1.55);
      B.add('rubber', new THREE.TorusGeometry(0.24, 0.1, 8, 16), 0x1c1c1c, [-0.22, 1.42, -1.62], [0, 0, 0]);
      B.cyl('metal', spec.rim, 0.15, 0.1, -0.22, 1.42, -1.62, 'z', 12);
      mirror(hw, 1.64, 0.9);
      sliders(hw - 0.02, yb - 0.04, -0.4, 0.4);
      break;
    }
    case 'portal': {
      // cab-forward expedition truck: flat-front cab over the front axle, subframe, tarp body
      ladder();
      const yb = 1.18, roof = 1.96, W = 1.12;
      const belt = 1.5;
      const hw = shell([[0.24, yb], [0.24, belt], [1.36, belt], [1.42, 1.44], [1.42, yb]], W, { onlyFront: true });
      greenhouse({ z0: 0.24, zr0: 0.26, zr1: 1.2, z1: 1.36, belt, roof, w: W + 0.06, pillars: [0.6] });
      seam(hw + 0.002, yb + 0.06, 1.88, 0.58); handle(hw + 0.006, 1.46, 0.7);
      grille(0.7, 0.2, 1.32, 1.475, 8);
      both((s) => lamp(s * 0.43, 1.32, 1.475, 0.06));
      lightBar(0.9, roof + 0.07, 1.0, 6);
      B.cyl('matte', dark, 0.05, 0.86, hw + 0.04, 1.86, 1.2, 'y', 10);                   // snorkel up the A-pillar
      B.cyl('matte', dark, 0.07, 0.1, hw + 0.04, 2.3, 1.2, 'y', 10);
      // subframe, flatbed and tarp-covered body above the rear wheels at full bump
      const bed0 = R + spec.bump + R + 0.06;
      both((s) => B.box('matte', dark, 0.08, bed0 - frameY, 1.6, s * 0.3, (bed0 + frameY) / 2, -0.62));
      B.box('matte', 0x5d4037, W, 0.06, 1.64, 0, bed0 + 0.03, -0.62);
      B.box('paint', 0x556b2f, W - 0.04, 0.56, 1.56, 0, bed0 + 0.34, -0.62);
      B.add('paint', new THREE.CylinderGeometry(0.54, 0.54, 1.56, 16, 1, false, Math.PI / 2, Math.PI), 0x556b2f, [0, bed0 + 0.62, -0.62], [Math.PI / 2, 0, 0], [1, 1, 0.3]); // arched tarp roof
      for (const z of [-1.3, -0.95, -0.6, -0.25, 0.1]) B.box('matte', 0x3e4f22, W - 0.02, 0.58, 0.03, 0, bed0 + 0.34, z);
      B.add('rubber', new THREE.TorusGeometry(0.24, 0.1, 8, 16), 0x1c1c1c, [hw + 0.08, bed0 + 0.3, -0.62], [0, Math.PI / 2, 0]);
      both((s) => B.box('light', lightR, 0.08, 0.12, 0.03, s * 0.46, bed0 - 0.06, -1.44));
      tubeBumper(0.96, frameY + 0.04, 1.48, 1, { winch: true });
      tubeBumper(0.9, frameY + 0.04, -1.44, -1);
      mirror(hw, 1.7, 1.25);
      numberOn(9, hw, 1.4, 0.95, 0.3, 0.12, 0xffffff);
      break;
    }
    case 'comp': {
      // Ultra4-style rock racer: angular full-width body over flared wells, black bonnet, a
      // see-through cab inside an outside roll cage, spare tyre standing behind the cab, light pods
      ladder();
      const yb = 1.1, belt = 1.34, roof = 1.72, W = 1.0;
      const hw = shell([[-1.28, yb], [-1.28, 1.3], [-1.1, belt], [0.46, belt], [0.6, belt + 0.02], [1.16, 1.26], [1.28, 1.16], [1.28, yb]], W, { flare: 0.07 });
      B.extrude('paint', 0x151515, [[0.47, belt - 0.005], [0.6, belt + 0.025], [1.16, 1.265], [1.2, 1.24], [0.47, belt - 0.03]], W - 0.02, 0.035);   // black bonnet
      greenhouse({ z0: -0.55, zr0: -0.45, zr1: 0.16, z1: 0.46, belt, roof, w: W - 0.1, pillars: [-0.12] });
      // outside cage: roof hoop down to the front bumper and back to the tail
      const cg = (a, b) => B.beam('matte', 0x1d1f22, new V3(...a), new V3(...b), 0.03, 8);
      both((s) => {
        cg([s * 0.48, roof + 0.05, 0.16], [s * 0.48, roof + 0.05, -0.46]);
        cg([s * 0.48, roof + 0.05, 0.16], [s * 0.44, 1.16, 1.2]);
        cg([s * 0.48, roof + 0.05, -0.46], [s * 0.44, 1.3, -1.2]);
        lamp(s * 0.3, roof + 0.13, 0.22, 0.055);
      });
      cg([-0.48, roof + 0.05, 0.16], [0.48, roof + 0.05, 0.16]);
      cg([-0.48, roof + 0.05, -0.46], [0.48, roof + 0.05, -0.46]);
      // spare standing behind the cab, tail lights, exhaust
      B.add('rubber', new THREE.TorusGeometry(R * 0.62, R * 0.24, 10, 20), 0x1c1c1c, [0, belt + R * 0.62, -0.86], [0, 0, 0]);
      B.cyl('metal', spec.rim, R * 0.4, 0.12, 0, belt + R * 0.62, -0.86, 'z', 14);
      both((s) => B.box('light', lightR, 0.1, 0.05, 0.03, s * 0.36, 1.25, -1.33));
      B.beam('metal', 0xb0b8c0, new V3(-0.3, 1.12, -1.1), new V3(-0.32, 1.2, -1.36), 0.03, 8);
      // nose: grille slot, lamps, stinger bumper
      grille(0.36, 0.07, 1.2, 1.335, 6);
      both((s) => lamp(s * 0.36, 1.21, 1.335, 0.045));
      tubeBumper(0.8, frameY + 0.04, 1.32, 1, { winch: true });
      B.beam('matte', dark, new V3(0, frameY + 0.18, 1.3), new V3(0, 1.1, 1.5), 0.03, 8);    // stinger
      tubeBumper(0.8, frameY + 0.04, -1.32, -1);
      // white stripe, number board, sliders
      both((s) => B.box('paint', 0xffffff, 0.006, 0.05, 2.3, s * (hw + 0.003), yb + 0.1, 0));
      numberOn(4, hw, (yb + belt) / 2 + 0.02, -0.05, 0.36, 0.14, 0xffffff);
      sliders(hw - 0.02, yb - 0.04, -0.3, 0.3);
      break;
    }
    case 'scout': {
      // classic beach buggy: fibreglass tub with big rounded fenders, open cockpit, roll bar,
      // spare tyre on the nose, lamps on stalks, exposed engine with twin exhausts at the back
      ladder();
      const yb = 1.0, top = 1.34, floor = 1.1, W = 0.96;
      const hw = shell([[-1.52, yb], [-1.52, 1.28], [-1.36, top], [-1.0, top], [-0.95, top], [-0.45, 1.3], [-0.2, floor], [0.38, floor], [0.42, top], [1.0, 1.3], [1.44, 1.16], [1.52, yb]], W, { bevel: 0.08, flare: 0.075, flareColor: main });
      // cockpit tub walls with a scalloped door line (the shell's rear fender covers the back)
      both((s) => {
        B.box('paint', main, 0.05, 0.1, 0.62, s * (W / 2 + 0.03), floor + 0.05, -0.3);
        B.box('paint', main, 0.05, top - floor, 0.14, s * (W / 2 + 0.03), (top + floor) / 2, 0.33);
      });
      B.box('matte', 0x2a2a2a, W - 0.06, 0.012, 0.73, 0, floor + 0.006, 0.015);
      B.box('matte', 0x2a2a2a, W - 0.26, 0.012, 0.64, 0, floor + 0.006, -0.67);         // narrower between the rear tubs
      for (const x of [0.22, -0.22]) { B.box('matte', 0x202020, 0.3, 0.08, 0.3, x, floor + 0.05, -0.36); B.box('matte', 0x202020, 0.3, 0.36, 0.07, x, floor + 0.22, -0.54); }
      B.box('matte', 0x222222, W - 0.16, 0.08, 0.06, 0, top - 0.04, 0.22);                // dash, just behind the cowl
      B.beam('matte', 0x222222, new V3(0.22, top - 0.04, 0.2), new V3(0.22, top + 0.06, 0.06), 0.012, 6);
      B.add('matte', new THREE.TorusGeometry(0.09, 0.012, 6, 16), 0x222222, [0.22, top + 0.06, 0.06], [0.6, 0, 0]);
      // low windscreen (clear) in a chrome frame, standing behind the hood's rounded edge
      const wsZ = 0.27, wsY = top + 0.09;
      B.box('metal', chrome, W - 0.14, 0.03, 0.03, 0, wsY + 0.25, wsZ);
      both((s) => B.box('metal', chrome, 0.03, 0.28, 0.03, s * (W / 2 - 0.08), wsY + 0.12, wsZ));
      B.box('clear', tint, W - 0.18, 0.24, 0.01, 0, wsY + 0.12, wsZ);
      // roll bar behind the seats
      const bar = (a, b) => B.beam('metal', chrome, new V3(...a), new V3(...b), 0.03, 10);
      both((s) => { bar([s * 0.42, top, -0.66], [s * 0.36, 1.82, -0.7]); bar([s * 0.36, 1.82, -0.7], [s * 0.3, top, -1.05]); });
      bar([-0.36, 1.82, -0.7], [0.36, 1.82, -0.7]);
      // nose: spare tyre lying on the hood, round lamps set low in the front corners
      B.add('rubber', new THREE.TorusGeometry(0.2, 0.08, 8, 18), 0x1c1c1c, [0, 1.47, 0.78], [Math.PI / 2 + 0.06, 0, 0]);
      B.cyl('metal', spec.rim, 0.12, 0.06, 0, 1.47, 0.78, 'y', 12);
      both((s) => lamp(s * 0.32, 1.08, 1.6, 0.065));
      // tail: exposed engine, air filters, twin exhausts, small tail lamps
      B.box('metal', 0x8a9096, 0.5, 0.22, 0.34, 0, top - 0.02, -1.24);
      for (const x of [-0.14, 0.14]) B.cyl('metal', chrome, 0.07, 0.08, x, top + 0.13, -1.2, 'y', 12);
      both((s) => { B.beam('metal', 0xb0b8c0, new V3(s * 0.18, top - 0.1, -1.3), new V3(s * 0.22, top + 0.02, -1.68), 0.035, 10); B.box('light', lightR, 0.07, 0.07, 0.03, s * 0.4, 1.22, -1.6); });
      numberOn(3, hw, 1.06, 0, 0.26, 0.11, 0xffffff);                     // on the door sill, between the wells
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
    A.cyl('metal', 0x9aa0a6, 0.055, 2 * (inner - 0.04), 0, portal, 0, 'x', 10);         // housing, out to the knuckles
    A.add('metal', new THREE.SphereGeometry(0.15, 14, 10), 0x9aa0a6, [0.08, portal - 0.02, 0], [0, 0, 0], [0.9, 1, 1]);  // pumpkin
    if (lock > 0) A.cyl('metal', chrome, 0.018, xa * 2, 0, portal + 0.1, -zf * 0.2, 'x', 6);                         // tie rod
    A.build(ax.group, true, ax.front ? 'axleF' : 'axleR');
    // drive shaft from the transmission to the diff
    link('metal', 0x8a9096, 0.026, [null, new V3(0, spec.belly + 0.16, zf * 0.18)], [ax.group, new V3(0.08, portal - 0.02, -zf * 0.14)]);
    // links: two lower, two upper (a triangulated 4-link)
    for (const s of [-1, 1]) {
      link('matte', dark, 0.022, [null, new V3(s * Math.min(0.26, xa), frameY - 0.05, zf * (zF - 0.62))], [ax.group, new V3(s * xa, portal - 0.08, 0)]);
      link('metal', chrome, 0.018, [null, new V3(s * 0.12, frameY + 0.07, zf * (zF - 0.5))], [ax.group, new V3(s * 0.12, portal + 0.14, 0)]);
      // coil-over shock: body from the chassis, shaft to the axle, spring around both
      const top = [null, new V3(s * Math.min(0.3, xa + 0.04), Math.min(frameY + 0.36, spec.top - 0.08), zf * (zF - 0.14))];
      const bot = [ax.group, new V3(s * Math.max(0.1, xa - 0.04), portal + 0.04, 0)];
      link('matte', 0x2b2d31, 0.042, top, bot, 0, 0.52);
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
