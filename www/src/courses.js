import * as THREE from 'three';
import { rng, TEX, textTexture } from './textures.js';
import { Track } from './tracks.js';

// ---------------------------------------------------------------------------
// Crawler courses: a heightfield (rocks, ledges, logs, ditches, slabs, books…) around a
// trail, with numbered gates in order. Leaving the taped corridor costs a reset.
// Features are stamped at each gate, oriented along the trail: u = along (+ = forward),
// v = across (+ = left).
// ---------------------------------------------------------------------------

const CELL = 0.25;          // heightfield spacing (game metres)
const POOL_Y = -0.34;       // waterline of tide-pool courses
const MARGIN = 14;          // heightfield extends this far past the trail
const BLEND = 4;            // the outer band flattens to the apron level

/** Surfaces: friction and color. `wet` is decided per vertex near the waterline. */
export const SURF = [
  { name: 'ground', mu: 0.85 },       // 0 theme ground (grass, gravel, sand, carpet)
  { name: 'rock', mu: 1.15 },         // 1 granite / river stone
  { name: 'wet', mu: 0.62 },          // 2 wet stone, under water
  { name: 'wood', mu: 0.82 },         // 3 logs, planks
  { name: 'dirt', mu: 0.9 },          // 4 worn trail, mud banks
  { name: 'book', mu: 0.8 },          // 5 hard covers, toy blocks
  { name: 'fabric', mu: 0.95 },       // 6 pillows, cushions, blankets
  { name: 'sandstone', mu: 1.25 },    // 7 slickrock
];

const THEMES = {
  garden: { ground: [0x5f8f3a, 0x4d7a2c], trail: 0x7a5a38, rock: [0x8d8d88, 0x6e6f6c], mu0: 0.85, apron: 'grass', dust: 0x8a6a44 },
  creek: { ground: [0x8a8070, 0x6f6658], trail: 0x6a5a44, rock: [0x7b8086, 0x5e6368], mu0: 0.8, apron: 'gravel', dust: 0x9a8a70 },
  canyon: { ground: [0xc98a55, 0xb57446], trail: 0xa86a3e, rock: [0xb85a32, 0x9a4526], mu0: 0.78, apron: 'sand', dust: 0xd09060 },
  fort: { ground: [0x5a6f9a, 0x4d6088], trail: 0x51658f, rock: [0xa0a0a0, 0x909090], mu0: 0.95, apron: 'carpet', dust: 0xc8c8d8 },
  quarry: { ground: [0x8d8a84, 0x77746e], trail: 0x6e6a62, rock: [0xa3a19c, 0x7d7b77], mu0: 0.82, apron: 'gravel', dust: 0xb0aca4 },
  snow: { ground: [0xeef3f8, 0xdbe4ee], trail: 0xc4ceda, rock: [0x7e8a96, 0x5f6a75], mu0: 0.64, rockMu: 0.85, apron: 'snowfield', dust: 0xffffff },
  garage: { ground: [0x9aa0a6, 0x8c9298], trail: 0x878d93, rock: [0xa8a8a8, 0x8e8e8e], mu0: 0.92, apron: 'garagefloor', dust: 0xcfcfcf },
  beach: { ground: [0xe3cf9e, 0xd2ba86], trail: 0xc4a872, rock: [0x6f6a66, 0x58534f], mu0: 0.72, apron: 'sand', dust: 0xe0c890 },
};

const G = (f, o = {}) => ({ f, ...o });
export const COURSES = [
  {
    id: 'backyard', name: 'Backyard Boulders', theme: 'garden', difficulty: 1,
    desc: 'Granite rocks, logs and a gentle side-hill. A friendly first trail.',
    trail: [[0, 0], [0, 12], [6, 22], [17, 26], [27, 21], [30, 10], [38, 3], [48, 6], [52, 17], [47, 28], [36, 33]],
    gates: [G('rocks', { n: 6, h: 0.28 }), G('log', { r: 0.26 }), G('ledge', { h: 0.32 }), G('sidehill', { deg: 14 }), G('rocks', { n: 8, h: 0.36 }),
      G('logs', { r: 0.22 }), G('stairs', { h: 0.22 }), G('boulder', { h: 0.5 }), G('rocks', { n: 9, h: 0.4 }), G('drop', { h: 0.36 })],
    scatter: 0.5, corridor: 6.5, gateW: 3.8,
    sky: [0x5aa0e8, 0xd6ecff], fog: 0xcfe6f7, hemi: [0xdfefff, 0x5a6b3a, 1.15], sun: { color: 0xfff1d6, intensity: 2.6, dir: [30, 60, 20] },
  },
  {
    id: 'creek', name: 'Creek Bed', theme: 'creek', difficulty: 2, water: true,
    desc: 'Follow a shallow creek over slippery river stones. Wet rock has half the grip.',
    trail: [[0, 0], [4, 12], [0, 24], [8, 34], [20, 37], [29, 29], [27, 17], [34, 8], [46, 9], [53, 19], [50, 31], [40, 39]],
    gates: [G('stones', { n: 8, h: 0.34 }), G('ditch', { d: 0.55 }), G('stones', { n: 10, h: 0.42 }), G('log', { r: 0.3 }), G('bank', { h: 0.5 }),
      G('stones', { n: 12, h: 0.45 }), G('sidehill', { deg: 18 }), G('ledge', { h: 0.42 }), G('stones', { n: 12, h: 0.5 }), G('logs', { r: 0.24 }), G('boulder', { h: 0.62 })],
    scatter: 0.9, corridor: 6.5, gateW: 3.6,
    sky: [0x6aa6d8, 0xe2eef6], fog: 0xc9dbe6, hemi: [0xe4f0ff, 0x4f5a44, 1.1], sun: { color: 0xfff4e0, intensity: 2.4, dir: [-25, 55, 30] },
  },
  {
    id: 'canyon', name: 'Red Rock Canyon', theme: 'canyon', difficulty: 3,
    desc: 'Grippy slickrock, tall ledges and steep off-camber climbs. Watch your tilt.',
    trail: [[0, 0], [0, 14], [10, 22], [22, 20], [28, 9], [40, 4], [50, 12], [48, 25], [38, 32], [26, 36], [17, 45], [24, 55], [38, 55]],
    gates: [G('slab', { h: 0.9, deg: 22 }), G('ledge', { h: 0.48 }), G('rocks', { n: 10, h: 0.5 }), G('sidehill', { deg: 22 }), G('stairs', { h: 0.34 }),
      G('slab', { h: 1.2, deg: 28 }), G('boulder', { h: 0.72 }), G('drop', { h: 0.55 }), G('rocks', { n: 12, h: 0.58 }), G('ledge', { h: 0.56 }),
      G('sidehill', { deg: 25 }), G('stairs', { h: 0.4 })],
    scatter: 0.8, corridor: 6.5, gateW: 3.6, rise: 5,
    sky: [0x4f8fd6, 0xf2d6b0], fog: 0xe9cfae, hemi: [0xfff0dc, 0x8a4a2a, 1.1], sun: { color: 0xffe2b8, intensity: 2.9, dir: [40, 50, -10] },
  },
  {
    id: 'fort', name: 'Couch Canyon', theme: 'fort', difficulty: 2, indoor: true,
    desc: 'Living-room trail over book stairs, pillows, toy blocks and a fallen cushion.',
    trail: [[0, 0], [0, 12], [10, 18], [21, 13], [31, 17], [34, 29], [24, 37], [12, 35], [4, 43], [10, 53]],
    gates: [G('books', { h: 0.2 }), G('pillow', { h: 0.55 }), G('blocks', { h: 0.3 }), G('cushion', { h: 0.8, deg: 24 }), G('books', { h: 0.25 }),
      G('blanket', { r: 0.3 }), G('blocks', { h: 0.36 }), G('pillow', { h: 0.7 }), G('books', { h: 0.28 })],
    scatter: 0, corridor: 6.5, gateW: 3.8,
    sky: [0xf1e6d6, 0xf1e6d6], fog: 0xd9cbb6, hemi: [0xfff6e8, 0x6a5a48, 1.35], sun: { color: 0xfff0d8, intensity: 2.2, dir: [20, 70, 35] },
  },
  {
    id: 'quarry', name: 'Gravel Quarry', theme: 'quarry', difficulty: 3,
    desc: 'Blasted stone benches, tall steps and loose gravel between them.',
    trail: [[0, 0], [0, 13], [9, 22], [21, 19], [24, 7], [36, 1], [47, 7], [46, 20], [35, 27], [30, 39], [40, 48], [52, 44]],
    gates: [G('slab', { h: 1.0, deg: 26 }), G('stairs', { h: 0.36 }), G('rocks', { n: 10, h: 0.5 }), G('ledge', { h: 0.5 }), G('sidehill', { deg: 22 }),
      G('boulder', { h: 0.7 }), G('drop', { h: 0.5 }), G('rocks', { n: 12, h: 0.55 }), G('slab', { h: 1.2, deg: 28 }), G('stairs', { h: 0.4 }), G('ledge', { h: 0.52 })],
    scatter: 0.9, corridor: 6.5, gateW: 3.6,
    sky: [0x7aa2c8, 0xe4e0d6], fog: 0xd8d4ca, hemi: [0xf4f0e6, 0x6a6660, 1.1], sun: { color: 0xfff0dc, intensity: 2.7, dir: [30, 55, -20] },
  },
  {
    id: 'snowpass', name: 'Snowy Pass', theme: 'snow', difficulty: 2, weather: 'snow',
    desc: 'Packed snow and icy rocks: little grip anywhere, so pick smooth lines.',
    trail: [[0, 0], [6, 11], [3, 23], [12, 32], [25, 31], [30, 20], [42, 16], [50, 26], [44, 38], [31, 44]],
    gates: [G('rocks', { n: 8, h: 0.32 }), G('log', { r: 0.24 }), G('sidehill', { deg: 14 }), G('ledge', { h: 0.34 }), G('ditch', { d: 0.45 }),
      G('log', { r: 0.2 }), G('boulder', { h: 0.5 }), G('stairs', { h: 0.26 }), G('rocks', { n: 10, h: 0.4 }), G('drop', { h: 0.34 })],
    scatter: 0.6, corridor: 6.5, gateW: 3.8,
    sky: [0x9fb8d0, 0xeef2f6], fog: 0xe6ebf0, hemi: [0xf4f8ff, 0x8090a0, 1.2], sun: { color: 0xfff6ee, intensity: 2.3, dir: [-20, 45, 30] },
  },
  {
    id: 'garage', name: 'Garage Gauntlet', theme: 'garage', difficulty: 2, indoor: true,
    desc: 'Crates, pipes, a plank ramp and the kerb by the workbench.',
    trail: [[0, 0], [0, 12], [11, 17], [22, 11], [33, 15], [35, 27], [25, 34], [13, 31], [6, 40], [14, 49]],
    gates: [G('crates', { h: 0.3 }), G('logs', { r: 0.2, pipe: true }), G('cushion', { h: 0.7, deg: 22, plank: true }), G('crates', { h: 0.38 }), G('books', { h: 0.24 }),
      G('log', { r: 0.24, pipe: true }), G('ledge', { h: 0.34 }), G('crates', { h: 0.42 }), G('drop', { h: 0.36 })],
    scatter: 0, corridor: 6.5, gateW: 3.8,
    sky: [0xd9dde2, 0xd9dde2], fog: 0xc4c8cc, hemi: [0xf0f4f8, 0x5a5e62, 1.3], sun: { color: 0xf6f8ff, intensity: 2.1, dir: [15, 70, 25] },
  },
  {
    id: 'beach', name: 'Driftwood Beach', theme: 'beach', difficulty: 2, water: 'pools',
    desc: 'Soft sand, tide pools, wet stones and bleached driftwood.',
    trail: [[0, 0], [3, 13], [-3, 25], [4, 36], [17, 40], [27, 33], [28, 21], [39, 14], [51, 19], [54, 32]],
    gates: [G('logs', { r: 0.26 }), G('rocks', { n: 8, h: 0.4 }), G('stones', { n: 10, h: 0.42 }), G('log', { r: 0.3 }), G('sidehill', { deg: 16 }),
      G('boulder', { h: 0.58 }), G('stones', { n: 12, h: 0.46 }), G('bank', { h: 0.5 }), G('logs', { r: 0.24 }), G('rocks', { n: 10, h: 0.48 })],
    scatter: 0.7, corridor: 6.5, gateW: 3.7,
    sky: [0x4fa3e0, 0xdff1fb], fog: 0xd6ecf6, hemi: [0xeaf6ff, 0x9a8a60, 1.15], sun: { color: 0xfff4e0, intensity: 2.8, dir: [35, 60, 15] },
  },
  // ---- free roam: no gates, no tape, no clock. Climbs at known angles, each with a sign at its
  // foot; the HUD keeps your steepest climb and biggest side tilt. `spots`: [x, z, yaw°, feature].
  // The trail is only a worn dirt loop around the area (and sets its size).
  {
    id: 'slopepark', name: 'Slope Park', theme: 'garden', difficulty: 1, roam: true,
    desc: 'Free roam. A row of ramps from 15° to 45°, side banks, a round hill and a bowl.',
    trail: [[0, -6], [0, 6], [-6, 18], [-6, 34], [2, 48], [22, 55], [42, 53], [57, 41], [59, 22], [51, 7], [37, -1], [22, -2], [12, 3]],
    gates: [],
    spots: [
      ...[15, 20, 25, 30, 35, 40, 45].map((deg, i) => [4 + i * 7.5, 24, 0, G('ramp', { deg, h: 1.3 })]),
      [8, 41, 90, G('camber', { deg: 15, h: 1.5 })], [25, 41, 90, G('camber', { deg: 25, h: 1.7 })], [42, 41, 90, G('camber', { deg: 35, h: 1.9 })],
      [15, 9, 0, G('hill', { r: 6.5, h: 2.2 })], [38, 8, 0, G('bowl', { r: 6, d: 1.7 })], [51, 30, 0, G('rocks', { n: 9, h: 0.42 })],
    ],
    corridor: 6.5, gateW: 2.8, amp: 0.3,
    sky: [0x5aa0e8, 0xd6ecff], fog: 0xcfe6f7, hemi: [0xdfefff, 0x5a6b3a, 1.15], sun: { color: 0xfff1d6, intensity: 2.6, dir: [30, 60, 20] },
  },
  {
    id: 'dunes', name: 'Dune Sea', theme: 'beach', difficulty: 2, roam: true,
    desc: 'Free roam. Soft sand dunes: gentle backs, slip faces up to 34°. Sand gives way.',
    trail: [[0, -6], [0, 8], [-8, 22], [-6, 40], [6, 54], [26, 61], [46, 57], [59, 43], [61, 24], [53, 8], [37, -2], [18, -4], [8, 2]],
    gates: [],
    spots: [
      [12, 16, 0, G('dune', { deg: 20, h: 1.5, w: 7 })], [34, 13, 25, G('dune', { deg: 26, h: 1.9, w: 8 })],
      [47, 32, -60, G('dune', { deg: 30, h: 2.1, w: 8 })], [22, 42, 180, G('dune', { deg: 32, h: 2.2, w: 8 })],
      [40, 49, 100, G('dune', { deg: 34, h: 2.3, w: 7 })], [4, 34, 0, G('hill', { r: 7.5, h: 2.8 })], [26, 27, 0, G('bowl', { r: 5.5, d: 1.5 })],
    ],
    corridor: 6.5, gateW: 2.8, amp: 0.45,
    sky: [0x6fb0e6, 0xf4e6c8], fog: 0xf0e2c4, hemi: [0xfff6e4, 0xa08a58, 1.15], sun: { color: 0xfff0d0, intensity: 3, dir: [40, 65, 10] },
  },
  {
    id: 'mesa', name: 'Slickrock Mesa', theme: 'canyon', difficulty: 3, roam: true,
    desc: 'Free roam on grippy sandstone: a mesa with 30° to 52° faces, domes, steep banks.',
    trail: [[0, -6], [0, 8], [-7, 22], [-5, 40], [6, 53], [26, 59], [46, 55], [58, 41], [59, 22], [51, 7], [36, -2], [18, -3], [8, 2]],
    gates: [],
    spots: [
      [26, 27, 0, G('mesa', { h: 2.6, a: 3, faces: [30, 38, 45, 52] })],
      [7, 10, 0, G('hill', { r: 6, h: 3.1 })], [45, 10, 0, G('hill', { r: 5, h: 3.1 })],
      [9, 47, 90, G('camber', { deg: 30, h: 1.8 })], [42, 47, 90, G('camber', { deg: 40, h: 2 })],
      [51, 29, 0, G('ramp', { deg: 50, h: 1.4 })], [2, 28, 0, G('ramp', { deg: 42, h: 1.6 })],
    ],
    corridor: 6.5, gateW: 2.8, amp: 0.3,
    sky: [0x4f8fd6, 0xf2d6b0], fog: 0xe9cfae, hemi: [0xfff0dc, 0x8a4a2a, 1.1], sun: { color: 0xffe2b8, intensity: 2.9, dir: [40, 50, -10] },
  },
];

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------
function valueNoise(seed) {
  const hash = (i, j) => {
    let h = (i * 374761393 + j * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, z) => {
    const i = Math.floor(x), j = Math.floor(z), fx = sm(x - i), fz = sm(z - j);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------
// Course
// ---------------------------------------------------------------------------
// Trail stretch per course, aiming at ~45-50 s for the autopilot (about 60-90 s for a player)
const COURSE_SCALE = { backyard: 1.7, creek: 1.32, canyon: 1.1, fort: 1.8, quarry: 1.3, snowpass: 1.6, garage: 1.65, beach: 1.45 };

export class Course {
  constructor(def) {
    // longer runs: the trail is stretched by `scale` and the gate list repeated to keep the spacing
    const k = COURSE_SCALE[def.id] ?? 1, n = Math.round(def.gates.length * k);
    this.def = { ...def, trail: def.trail.map(([x, z]) => [x * k, z * k]), gates: Array.from({ length: n }, (_, i) => def.gates[i % def.gates.length]) };
    this.theme = THEMES[def.theme];
    this.isCourse = true;
    this.roam = !!def.roam;
    this._trail(this.def);
    this._grid();
    this._terrain();
    this._gates();
    this._colors();
  }

  // ---- trail: open Catmull-Rom through the def points, sampled every 0.5 m ----
  _trail(def) {
    const curve = new THREE.CatmullRomCurve3(def.trail.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const len = curve.getLength(), N = Math.round(len / 0.5);
    const pts = curve.getSpacedPoints(N);
    this.length = len;
    this.N = N + 1;
    this.ds = len / N;
    this.x = new Float32Array(this.N); this.z = new Float32Array(this.N);
    this.tx = new Float32Array(this.N); this.tz = new Float32Array(this.N);
    pts.forEach((p, i) => { this.x[i] = p.x; this.z[i] = p.z; });
    for (let i = 0; i < this.N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(this.N - 1, i + 1);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    this.half = def.corridor;
    // spatial buckets of trail samples (4 m) for fast "near the trail?" queries
    this.bk = new Map();
    for (let i = 0; i < this.N; i++) {
      const key = Math.floor(this.x[i] / 4) * 4096 + Math.floor(this.z[i] / 4);
      if (!this.bk.has(key)) this.bk.set(key, []);
      this.bk.get(key).push(i);
    }
  }

  /** Distance to the trail (Infinity past ~8 m), from a 1 m grid. Used while generating terrain. */
  _near(px, pz, D = this.dist) {
    const W = this.dnx;
    let fx = px - this.x0, fz = pz - this.z0;
    fx = Math.max(0, Math.min(W - 1.001, fx)); fz = Math.max(0, Math.min(this.dnz - 1.001, fz));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * W + i;
    return (D[k] * (1 - u) + D[k + 1] * u) * (1 - v) + (D[k + W] * (1 - u) + D[k + W + 1] * u) * v;
  }

  _distField() {
    const W = (this.dnx = Math.ceil(this.nx * CELL) + 2), H = (this.dnz = Math.ceil(this.nz * CELL) + 2);
    const D = (this.dist = new Float32Array(W * H));
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const px = this.x0 + i, pz = this.z0 + j, bx = Math.floor(px / 4), bz = Math.floor(pz / 4);
      let bd = Infinity;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        const l = this.bk.get((bx + a) * 4096 + bz + b);
        if (l) for (const t of l) { const dx = px - this.x[t], dz = pz - this.z[t], d = dx * dx + dz * dz; if (d < bd) bd = d; }
      }
      D[j * W + i] = Math.min(30, Math.sqrt(bd));
    }
  }

  /** Trail point at arc length s, offset `lat` to the left. */
  pointAt(s, lat = 0) {
    const f = Math.min(this.N - 1.001, Math.max(0, s / this.ds)), i = Math.floor(f), t = f - i;
    const x = this.x[i] + (this.x[i + 1] - this.x[i]) * t, z = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    const tx = this.tx[i], tz = this.tz[i];
    // left of the direction of travel: forward (tx, tz) -> left (tz, -tx) in this coordinate system
    return { x: x + tz * lat, z: z - tx * lat, tx, tz, yaw: Math.atan2(tx, tz) };
  }

  /** Nearest trail sample: distance, arc length and signed lateral offset (+ = left). */
  nearest(px, pz, hint = -1) {
    let best = 0, bd = Infinity;
    const from = hint < 0 ? 0 : Math.max(0, hint - 30), to = hint < 0 ? this.N : Math.min(this.N, hint + 30);
    for (let i = from; i < to; i++) {
      const dx = px - this.x[i], dz = pz - this.z[i], d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    const dx = px - this.x[best], dz = pz - this.z[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const lat = dx * this.tz[best] - dz * this.tx[best];
    // past either end of the trail, distance keeps growing along the trail too
    const endPast = (best === 0 && along < 0) || (best === this.N - 1 && along > 0) ? Math.abs(along) : 0;
    return { i: best, s: best * this.ds + along, lat, d: Math.hypot(lat, endPast) };
  }

  bounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.N; i++) {
      minX = Math.min(minX, this.x[i]); maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]); maxZ = Math.max(maxZ, this.z[i]);
    }
    return { minX, maxX, minZ, maxZ };
  }

  // ---- heightfield storage ----
  _grid() {
    const b = this.bounds();
    this.x0 = Math.floor(b.minX - MARGIN); this.z0 = Math.floor(b.minZ - MARGIN);
    this.nx = Math.ceil((b.maxX + MARGIN - this.x0) / CELL) + 1;
    this.nz = Math.ceil((b.maxZ + MARGIN - this.z0) / CELL) + 1;
    const n = this.nx * this.nz;
    this.h = new Float32Array(n);
    this.mat = new Uint8Array(n);
    this.tint = new Float32Array(n);        // per-stamp color variation
    this.col = new Uint32Array(n);          // explicit color (books, blocks), 0 = none
    this._distField();
  }

  /** Terrain height at (x, z), on the same triangles the mesh draws. */
  height(x, z) {
    let fx = (x - this.x0) / CELL, fz = (z - this.z0) / CELL;
    fx = Math.min(this.nx - 1.0001, Math.max(0, fx)); fz = Math.min(this.nz - 1.0001, Math.max(0, fz));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = j * this.nx + i, h = this.h;
    const ha = h[k], hb = h[k + 1], hc = h[k + this.nx], he = h[k + this.nx + 1];
    return u > v ? ha + (hb - ha) * u + (he - hb) * v : ha + (he - hc) * u + (hc - ha) * v;
  }

  normal(x, z, out = new THREE.Vector3()) {
    const e = CELL;
    return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
  }

  /** Index of the grid vertex nearest (x, z), or -1 outside the heightfield. */
  vertexAt(x, z) {
    const i = Math.round((x - this.x0) / CELL), j = Math.round((z - this.z0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  surfaceAt(x, z) {
    const i = Math.round((x - this.x0) / CELL), j = Math.round((z - this.z0) / CELL);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return SURF[0];
    let m = this.mat[j * this.nx + i];
    if (this.waterY != null && m !== 3 && this.h[j * this.nx + i] < this.waterY + 0.08) m = 2;
    if ((m === 1 || m === 7) && this.theme.rockMu) return this._rock ||= { name: 'rock', mu: this.theme.rockMu };
    return m === 0 ? this._ground : SURF[m];
  }

  /** Is (x, z) under water (and how deep)? */
  waterDepth(x, z) { return this.waterY == null ? 0 : Math.max(0, this.waterY - this.height(x, z)); }

  // Run fn(k, x, z) over grid vertices inside a world-space box
  _each(cx, cz, r, fn) {
    const i0 = Math.max(0, Math.floor((cx - r - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.ceil((cx + r - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((cz - r - this.z0) / CELL)), j1 = Math.min(this.nz - 1, Math.ceil((cz + r - this.z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * this.nx + i, this.x0 + i * CELL, this.z0 + j * CELL);
  }

  // ---- terrain generation ----
  _terrain() {
    const def = this.def, th = def.theme, R = rng(def.id.length * 977 + 13);
    this._ground = { name: 'ground', mu: this.theme.mu0 };
    const n1 = valueNoise(def.id.length * 31 + 1), n2 = valueNoise(def.id.length * 31 + 2);
    const indoor = th === 'fort';
    const rise = def.rise || 0;
    // the canyon climbs from start to finish: progress measured along the start -> end axis
    const ax = this.x[0], az = this.z[0], ex = this.x[this.N - 1] - ax, ez = this.z[this.N - 1] - az, el2 = ex * ex + ez * ez;
    // water courses are flatter, so the water depth is predictable; free-roam ones (amp) so the
    // signed climb angles hold
    const amp = def.water ? 0.4 : def.amp ?? 1;
    // water: true = the trail runs down a flooded creek channel; 'pools' = dry ground with a few
    // tide pools between the gates (some across the line, some to one side)
    const channel = def.water === true, pools = [];
    if (def.water === 'pools') {
      const R = rng(def.id.length * 131 + 7); // own stream: the gates and rocks stay where they were
      const gap = this.length / (def.gates.length + 0.6);
      for (let k = 0; k < def.gates.length - 1; k++) {
        if (R() < 0.35) continue;
        const r = 2.2 + R() * 1.4, p = this.pointAt(gap * (k + 1.5) + (R() - 0.5) * gap * 0.3, (R() - 0.5) * this.half * 1.1);
        pools.push({ x: p.x, z: p.z, r, depth: 0.14 + R() * 0.14 }); // water depth at the middle
      }
    }
    const base = (x, z) => {
      if (indoor) return 0;
      let h = ((n1(x / 9, z / 9) - 0.5) * 1.2 + (n2(x / 3.5, z / 3.5) - 0.5) * 0.35) * amp;
      if (rise) h += rise * smooth(0, 1, ((x - ax) * ex + (z - az) * ez) / el2);
      return h;
    };
    const { h, mat, tint, nx, nz } = this;
    this.props = [];   // crisp meshes over stamped logs / books / blocks
    this.signs = [];   // free roam: angle boards at the foot of each climb
    let edge = 0;
    // smooth noise fields on the 1 m grid, interpolated per sample
    const W = this.dnx, Hh = this.dnz, baseC = new Float32Array(W * Hh), tintC = new Float32Array(W * Hh), wearC = new Float32Array(W * Hh);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const x = this.x0 + i, z = this.z0 + j;
      baseC[j * W + i] = base(x, z); tintC[j * W + i] = n2(x / 1.7, z / 1.7); wearC[j * W + i] = n1(x, z);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = this.x0 + i * CELL, z = this.z0 + j * CELL;
      const d = this._near(x, z);
      h[k] = this._near(x, z, baseC);
      tint[k] = this._near(x, z, tintC);
      // creek: the trail runs down a shallow channel
      if (channel) h[k] -= 0.55 * (1 - smooth(this.half * 0.45, this.half * 1.25, d));
      for (const q of pools) {
        const dq = Math.hypot(x - q.x, z - q.z);
        if (dq < q.r) h[k] += (Math.min(h[k], POOL_Y - q.depth) - h[k]) * (1 - smooth(q.r * 0.45, q.r, dq));
      }
      // worn tyre path along the trail
      mat[k] = !indoor && d < 1.6 + this._near(x, z, wearC) * 0.8 ? 4 : 0;
    }
    // pools: the waterline sits just under the lowest dry sand, so only the pools hold water
    if (def.water) this.waterY = channel ? -0.22 : POOL_Y;
    this.pools = pools;
    const g = this.gates = [];
    const n = def.gates.length, gap = this.length / (n + 0.6);
    for (let k = 0; k < n; k++) {
      const s = gap * (k + 1);
      const off = k === n - 1 ? 0 : (R() - 0.5) * 2.2;
      const p = this.pointAt(s, off);
      g.push({ k, s, x: p.x, z: p.z, tx: p.tx, tz: p.tz, yaw: p.yaw, half: def.gateW / 2, def: def.gates[k] });
    }
    // small scattered rocks along the trail, away from the gates
    if (def.scatter) {
      const cnt = Math.round(this.length * def.scatter * 0.35);
      for (let c = 0; c < cnt; c++) {
        const s = R() * this.length, lat = (R() - 0.5) * this.half * 1.7;
        if (g.some((q) => Math.abs(q.s - s) < 3.2) || s < 5) continue;
        const p = this.pointAt(s, lat);
        const big = Math.abs(lat) > this.half * 0.55;
        this._rock(p.x, p.z, 0.3 + R() * (big ? 0.6 : 0.35), 0.08 + R() * (big ? 0.3 : 0.14), R, th === 'creek');
      }
    }
    for (const q of g) this._feature(q, R);
    // free roam: features at fixed spots, laid out like gates (u along yaw, v to its left)
    this.spots = (def.spots || []).map(([x, z, deg, f], i) => {
      const yaw = (deg * Math.PI) / 180, q = { k: 100 + i, s: 0, x, z, tx: Math.sin(yaw), tz: Math.cos(yaw), yaw, half: def.gateW / 2, def: f };
      this._feature(q, R);
      return q;
    });
    if (this.roam) {
      // a ring of boulders between the loop and the edge of the ground
      const b = this.bounds(), x1 = this.x0 + (nx - 1) * CELL, z1 = this.z0 + (nz - 1) * CELL;
      for (let c = 0; c < 160; c++) {
        const x = this.x0 + R() * (x1 - this.x0), z = this.z0 + R() * (z1 - this.z0);
        const out = Math.max(b.minX - x, x - b.maxX, b.minZ - z, z - b.maxZ), dEdge = Math.min(x - this.x0, x1 - x, z - this.z0, z1 - z);
        if (out < 3.5 || dEdge < BLEND + 1) continue;
        this._rock(x, z, 0.7 + R() * 1.5, 0.4 + R() * (th === 'canyon' ? 2.4 : 1.2), R, th === 'beach', undefined, th === 'canyon' ? 7 : 1);
      }
    }
    // scenery boulders outside the tape
    if (!indoor && !this.roam) {
      for (let c = 0; c < 70; c++) {
        const s = R() * this.length, side = R() < 0.5 ? -1 : 1, lat = side * (this.half + 1.5 + R() * (MARGIN - 6));
        const p = this.pointAt(s, lat);
        if (this.nearest(p.x, p.z).d < this.half + 1.2) continue;
        this._rock(p.x, p.z, 0.6 + R() * 1.6, 0.4 + R() * (th === 'canyon' ? 2.6 : 1.3), R, th === 'creek');
      }
    }
    // tide pools: everywhere else stays dry sand (noise lows and dug gates bottom out above the water)
    if (pools.length) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = this.x0 + i * CELL, z = this.z0 + j * CELL;
        if (h[k] < POOL_Y + 0.04 && !pools.some((q) => Math.hypot(x - q.x, z - q.z) < q.r)) h[k] = POOL_Y + 0.04;
      }
    }
    // flatten the outer band to one level so the apron meets it
    for (let j = 0; j < nz; j++) edge += h[j * nx] + h[j * nx + nx - 1];
    edge /= nz * 2;
    this.edgeY = indoor ? 0 : edge;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const dEdge = Math.min(i, j, nx - 1 - i, nz - 1 - j) * CELL;
      const t = smooth(0, BLEND, dEdge);
      const k = j * nx + i;
      h[k] = this.edgeY + (h[k] - this.edgeY) * t;
    }
  }

  /** Faceted (or rounded) rock sitting on the current ground. */
  _rock(cx, cz, r, ht, R, round = false, rot = R() * Math.PI, matId = 1) {
    const g0 = this.height(cx, cz) - 0.04;
    const facets = [];
    const nf = 5 + Math.floor(R() * 3);
    for (let f = 0; f < nf; f++) {
      const a = rot + (f / nf) * Math.PI * 2 + (R() - 0.5) * 0.5;
      facets.push([Math.cos(a), Math.sin(a), r * (0.75 + R() * 0.4)]);
    }
    const steep = 1.6 + R() * 1.2, tiltX = (R() - 0.5) * 0.25, tiltZ = (R() - 0.5) * 0.25, tn = R();
    this._each(cx, cz, r * 1.3, (k, x, z) => {
      const dx = x - cx, dz = z - cz;
      let s;
      if (round) {
        const d = Math.hypot(dx * 1.15, dz) / r;
        if (d >= 1) return;
        s = ht * Math.sqrt(1 - d * d) * (1 + 0.08 * Math.sin(dx * 7 + dz * 5));
      } else {
        s = ht + tiltX * dx + tiltZ * dz;
        for (const [nx_, nz_, rr] of facets) s = Math.min(s, ht * steep * (1 - (dx * nx_ + dz * nz_) / rr));
        if (s <= 0) return;
      }
      const y = g0 + s;
      if (y > this.h[k]) { this.h[k] = y; this.mat[k] = matId; this.tint[k] = tn * 0.6 + this.tint[k] * 0.4; }
    });
  }

  /** Stamp fn(u, v) -> [height above the gate's ground, material, color?] | null around a gate. */
  _local(q, r, fn, mode = 'max') {
    const g0 = q.g0 ?? this.height(q.x, q.z);  // ground under the gate before this feature
    const lx = q.tz, lz = -q.tx; // left
    this._each(q.x, q.z, r, (k, x, z) => {
      const dx = x - q.x, dz = z - q.z;
      const u = dx * q.tx + dz * q.tz, v = dx * lx + dz * lz;
      const res = fn(u, v, x, z);
      if (!res) return;
      const [s, m, col] = res;
      if (mode === 'add') { this.h[k] += s; if (m != null && s > 0.02) this.mat[k] = m; return; }
      const y = g0 + s;
      if (y > this.h[k]) { this.h[k] = y; if (m != null) this.mat[k] = m; if (col) this.col[k] = col; }
    });
  }

  _feature(q, R) {
    const f = q.def, th = this.def.theme;
    q.g0 = this.height(q.x, q.z); // every stamp of this feature stands on the same ground
    const rockM = th === 'canyon' ? 7 : 1;
    const jag = valueNoise(q.k * 17 + 5);
    const W = q.half + 1.8; // half-width of trail features
    const sideFade = (v) => 1 - smooth(W - 0.6, W + 0.4, Math.abs(v));
    switch (f.f) {
      case 'rocks':
      case 'stones': {
        const round = f.f === 'stones';
        for (let i = 0; i < f.n; i++) {
          const u = (R() - 0.5) * 6, v = (R() - 0.5) * (q.half * 2 + 1);
          const x = q.x + q.tx * u + q.tz * v, z = q.z + q.tz * u - q.tx * v;
          this._rock(x, z, 0.45 + R() * 0.65, f.h * (0.55 + R() * 0.45), R, round, undefined, rockM);
        }
        break;
      }
      case 'boulder': {
        // one big rock in the gate with a smaller step rock in front of it
        this._rock(q.x + q.tx * 0.3, q.z + q.tz * 0.3, 1.25, f.h, R, false, undefined, rockM);
        for (const v of [-0.7, 0.7]) this._rock(q.x - q.tx * 1.3 + q.tz * v, q.z - q.tz * 1.3 - q.tx * v, 0.55, f.h * 0.5, R, false, undefined, rockM);
        break;
      }
      case 'ledge':
      case 'drop':
      case 'stairs': {
        // up-ledge: steep face, flat top, long ramp down. drop: ramp up, steep face down.
        const steps = f.f === 'stairs' ? 3 : 1;
        this._local(q, 8, (u, v) => {
          const sf = sideFade(v);
          if (sf <= 0) return null;
          const wob = (jag(v * 0.8, 0) - 0.5) * 0.5;
          let s = 0;
          if (f.f === 'drop') {
            const face = 0.8 + wob;
            if (u > face + 0.12 || u < -4) return null;
            s = f.h * (u < -1 ? smooth(-4, -1, u) : 1) * (u > face ? 1 - (u - face) / 0.12 : 1);
          } else {
            for (let st = 0; st < steps; st++) {
              const face = -1.2 + st * 1.25 + wob;
              if (u > face) s += f.h * Math.min(1, (u - face) / 0.12);
            }
            const top = -1.2 + (steps - 1) * 1.25 + 1.8;
            if (u > top) s *= 1 - smooth(top, top + 3.2, u);
            if (s <= 0.002) return null;
          }
          return [s * sf, rockM];
        });
        break;
      }
      case 'slab': {
        // tilted slickrock: climb at `deg`, short top, step back down
        const L = f.h / Math.tan((f.deg * Math.PI) / 180);
        this._local(q, L + 6, (u, v) => {
          const sf = sideFade(v);
          const u0 = -L - 0.5;
          if (sf <= 0 || u < u0 || u > 2.6) return null;
          let s = u < -0.5 ? f.h * (u - u0) / L : f.h;
          if (u > 1.4) s *= 1 - smooth(1.4, 2.6, u) * 0.85;
          s += (jag(u * 0.7, v * 0.7) - 0.5) * 0.06;
          return [s * sf, rockM];
        });
        break;
      }
      case 'sidehill': {
        const t = Math.tan((f.deg * Math.PI) / 180), side = R() < 0.5 ? -1 : 1;
        this._local(q, 9, (u, v) => {
          const win = 1 - smooth(2.2, 5.5, Math.abs(u));
          if (win <= 0) return null;
          // the slope spans the gate (+ a bit), then levels off on both sides
          const Ws = q.half + 0.4, vv = Math.max(-Ws, Math.min(Ws, v));
          return [side * t * vv * win, rockM];
        }, 'add');
        // a few rocks on the slope
        for (let i = 0; i < 3; i++) this._rock(q.x + q.tx * (R() - 0.5) * 4 + q.tz * (R() - 0.5) * 3, q.z + q.tz * (R() - 0.5) * 4 - q.tx * (R() - 0.5) * 3, 0.4, 0.15, R, false, undefined, rockM);
        break;
      }
      case 'ditch':
      case 'bank': {
        // ditch: dip across the trail. bank: climb out of the creek bed and back down
        this._local(q, 8, (u, v) => {
          const a = Math.abs(u);
          if (a > 2.2) return null;
          const prof = 0.5 * (1 + Math.cos((a / 2.2) * Math.PI));
          return [(f.f === 'ditch' ? -f.d : f.h) * prof * (1 - smooth(W, W + 2, Math.abs(v))), 4];
        }, 'add');
        break;
      }
      case 'log':
      case 'logs':
      case 'blanket': {
        const list = f.f === 'logs' ? [-1.4, 1.0] : [0];
        for (const u0 of list) {
          const ang = (R() - 0.5) * 0.5, ca = Math.cos(ang), sa = Math.sin(ang), r = f.r;
          const m = f.f === 'blanket' ? 6 : f.pipe ? 5 : 3;
          // the visual log: a cylinder whose top matches the stamped profile
          const cx = q.x + q.tx * u0, cz = q.z + q.tz * u0, len = (W + 0.6) * 2;
          this.props.push({ type: f.f === 'blanket' ? 'blanket' : f.pipe ? 'pipe' : 'log', x: cx, z: cz, y: q.g0 + r * 0.75, r, len, yaw: q.yaw - ang });
          this._local(q, 6, (u, v) => {
            const uu = (u - u0) * ca - v * sa, vv = (u - u0) * sa + v * ca;
            if (Math.abs(vv) > W + 0.6 || Math.abs(uu) >= r) return null;
            return [r * 0.75 + Math.sqrt(r * r - uu * uu), m];
          });
        }
        break;
      }
      case 'books': {
        // a pyramid of stacked hard-cover books: up, a flat top, back down (uneven tread depths,
        // so no wheelbase lines up with every step)
        const cols = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22];
        const tiers = 3, depth = [0, 1.25, 0.95], half0 = 0.7 + depth[1] + depth[2];
        for (let st = 0; st < tiers; st++) {
          const col = cols[(q.k + st) % cols.length], rot = (R() - 0.5) * 0.12;
          const hl = half0 - depth.slice(0, st + 1).reduce((x, y) => x + y, 0), wd = 2.6 - st * 0.15;
          this.props.push({ type: 'box', x: q.x + q.tx * 0.3, z: q.z + q.tz * 0.3, y0: q.g0 + f.h * st, h: f.h, w: wd * 2, d: hl * 2, yaw: q.yaw - rot, color: col, book: true });
          this._local(q, 6, (u, v) => {
            const uu = u * Math.cos(rot) - v * Math.sin(rot), vv = u * Math.sin(rot) + v * Math.cos(rot);
            if (Math.abs(uu - 0.3) > hl || Math.abs(vv) > wd) return null;
            return [f.h * (st + 1), 5, col];
          });
        }
        break;
      }
      case 'blocks':
      case 'crates': {
        // toy blocks / wooden crates to drive over; the taller stacks stand beside the gate
        const cols = f.f === 'crates' ? [0xb08850, 0x9a7442, 0xc49a5e, 0x8d6a3e] : [0xe74c3c, 0xf4d03f, 0x3498db, 0x2ecc71, 0xff8c42];
        for (let i = 0; i < 8; i++) {
          const tall = i < 2, sz = 0.4 + R() * 0.1, rot = R() * Math.PI;
          const u0 = (R() - 0.5) * 5, v0 = tall ? (i ? 1 : -1) * (q.half + 0.9 + R()) : (R() - 0.5) * q.half * 2;
          const col = cols[Math.floor(R() * cols.length)], bh = tall ? f.h * 2.4 : f.h * (sz / 0.45);
          this.props.push({ type: 'box', x: q.x + q.tx * u0 + q.tz * v0, z: q.z + q.tz * u0 - q.tx * v0, y0: q.g0, h: bh, w: sz * 2, d: sz * 2, yaw: q.yaw - rot, color: col });
          this._local(q, 7, (u, v) => {
            const du = u - u0, dv = v - v0, uu = du * Math.cos(rot) - dv * Math.sin(rot), vv = du * Math.sin(rot) + dv * Math.cos(rot);
            if (Math.abs(uu) > sz || Math.abs(vv) > sz) return null;
            return [bh, 5, col];
          });
        }
        break;
      }
      // ---- free-roam climbs: true to their signed angle (sign at the foot) ----
      case 'ramp': {
        // straight climb at `deg` to height h, a flat top, and a gentler way back down
        const t1 = Math.tan((f.deg * Math.PI) / 180), t2 = Math.tan((Math.min(f.deg, f.back ?? 18) * Math.PI) / 180);
        const L1 = f.h / t1, L2 = f.h / t2, top = f.top ?? 2.5, u0 = -L1 - top / 2, u3 = top / 2 + L2;
        this._local(q, Math.max(-u0, u3) + W + 1, (u, v) => {
          const sf = sideFade(v);
          if (sf <= 0 || u < u0 || u > u3) return null;
          const s = u < -top / 2 ? (f.h * (u - u0)) / L1 : u > top / 2 ? (f.h * (u3 - u)) / L2 : f.h;
          return [s * sf, rockM];
        });
        this._sign(q, u0 - 0.8, W - 0.3, f.deg);
        break;
      }
      case 'camber': {
        // a long bank to drive along: its face leans `deg` across the way you drive. The face
        // looks to the right of yaw (-v); the back drops away at a gentler angle.
        const t = Math.tan((f.deg * Math.PI) / 180), Wf = f.h / t, Wb = f.h / Math.tan((20 * Math.PI) / 180), len = f.len ?? 11, flat = 1.2;
        this._local(q, len / 2 + Wf + Wb + 6, (u, v) => {
          const end = 1 - smooth(len / 2, len / 2 + 4, Math.abs(u));
          if (end <= 0 || v < -Wf || v > flat + Wb) return null;
          const s = v < 0 ? (f.h * (v + Wf)) / Wf : v < flat ? f.h : f.h * (1 - (v - flat) / Wb);
          return [s * end, rockM];
        });
        this._sign(q, -len / 2 - 1.5, -Wf - 0.6, f.deg);
        break;
      }
      case 'hill':
      case 'bowl': {
        // round dome (or dish): steepest halfway out, at atan(h·π / 2r)
        const hh = f.f === 'hill' ? f.h : -f.d;
        this._local(q, f.r + 1, (u, v) => {
          const d = Math.hypot(u, v) / f.r;
          return d >= 1 ? null : [hh * (0.5 + 0.5 * Math.cos(Math.PI * d)), f.f === 'hill' && th !== 'canyon' ? null : rockM];
        }, f.f === 'bowl' ? 'add' : 'max');
        this._sign(q, -f.r - 0.8, f.f === 'hill' ? 1.2 : 0, (Math.atan((Math.abs(hh) * Math.PI) / (2 * f.r)) * 180) / Math.PI);
        break;
      }
      case 'dune': {
        // crescent sand dune: long gentle back (from -u), crest, steep slip face at `deg` (+u side)
        const L1 = f.h / Math.tan((f.deg * Math.PI) / 180), L2 = f.h / Math.tan((11 * Math.PI) / 180), hw = f.w ?? 7;
        this._local(q, L2 + L1 + hw + 2, (u, v) => {
          const wv = 1 - smooth(hw * 0.55, hw, Math.abs(v));
          if (wv <= 0) return null;
          const uu = u - 1.6 * (v / hw) ** 2; // horns curve forward
          if (uu < -L2 || uu > 0.6 + L1) return null;
          const s = uu < 0 ? (f.h * (uu + L2)) / L2 : uu < 0.6 ? f.h : f.h * (1 - (uu - 0.6) / L1);
          return [s * wv, null];
        });
        this._sign(q, 0.6 + L1 + 1, -2.2, f.deg);
        break;
      }
      case 'mesa': {
        // flat-topped block, a×a on top, each face at its own angle: [+u, +v, -u, -v]
        const T = f.faces.map((d) => Math.tan((d * Math.PI) / 180)), a = f.a;
        this._local(q, a + f.h / Math.min(...T) + 1, (u, v) => {
          const du = Math.max(0, Math.abs(u) - a) * (u > 0 ? T[0] : T[2]), dv = Math.max(0, Math.abs(v) - a) * (v > 0 ? T[1] : T[3]);
          const s = f.h - Math.max(du, dv);
          return s <= 0 ? null : [s + (jag(u * 0.6, v * 0.6) - 0.5) * 0.04, rockM];
        });
        const off = (k) => a + f.h / T[k] + 0.8;
        this._sign(q, off(0), a + 0.8, f.faces[0]); this._sign(q, a + 0.8, off(1), f.faces[1]);
        this._sign(q, -off(2), -a - 0.8, f.faces[2]); this._sign(q, -a - 0.8, -off(3), f.faces[3]);
        break;
      }
      case 'pillow': {
        this._local(q, 5, (u, v) => {
          const d = Math.hypot(u / 2.1, v / 1.7);
          if (d >= 1) return null;
          return [f.h * Math.pow(Math.cos((d * Math.PI) / 2), 1.4), 6, 0xe9d8c4];
        });
        break;
      }
      case 'cushion': {
        // a couch cushion leaning on a book block: ramp up, then a drop
        const L = f.h / Math.tan((f.deg * Math.PI) / 180);
        this._local(q, L + 4, (u, v) => {
          if (Math.abs(v) > 2.6 || u < -L - 0.5 || u > 1.6) return null;
          const s = u < 0 ? f.h * (u + L + 0.5) / (L + 0.5) : f.h;
          return [s, f.plank ? 3 : 6, f.plank ? 0xb08a58 : 0x9a6b4f];
        });
        break;
      }
    }
  }

  /** Free roam: an angle board beside spot q, at (u along, v left). */
  _sign(q, u, v, deg) {
    this.signs.push({ x: q.x + q.tx * u + q.tz * v, z: q.z + q.tz * u - q.tx * v, yaw: q.yaw, deg: Math.round(deg) });
  }

  /** Free roam: is (x, z) on the drivable ground (not out on the flat apron)? */
  inArea(x, z) {
    const m = BLEND + 1.5;
    return x > this.x0 + m && z > this.z0 + m && x < this.x0 + (this.nx - 1) * CELL - m && z < this.z0 + (this.nz - 1) * CELL - m;
  }

  /** A solid upright cylinder the rigs collide with (centre x, z; radius; from y0 up to y1). */
  addCollider(x, z, r, y0, y1) {
    const c = { x, z, r, y0, y1 };
    this.colliders.push(c);
    const key = Math.floor(x / 4) * 4096 + Math.floor(z / 4);
    if (!this.colBk.has(key)) this.colBk.set(key, []);
    this.colBk.get(key).push(c);
  }
  /** Call fn(collider) for the colliders within about `rad` (+ 4 m) of (x, z). */
  collidersNear(x, z, rad, fn) {
    if (!this.colBk?.size) return;
    const n = Math.ceil(rad / 4), bx = Math.floor(x / 4), bz = Math.floor(z / 4);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
      const l = this.colBk.get((bx + a) * 4096 + bz + b);
      if (l) for (const c of l) fn(c);
    }
  }
  /** Flatten ground cover (flowers, ferns, snow lumps) under a tyre at (x, z). */
  crush(x, z, r) {
    for (const cv of this.cover) {
      const l = cv.bk.get(Math.floor(x / 2) * 4096 + Math.floor(z / 2));
      if (!l) continue;
      for (const k of l) {
        const it = cv.list[k];
        if (it.flat || Math.hypot(it.x - x, it.z - z) > r + (it.sx ?? it.s ?? 0.3)) continue;
        it.flat = true;
        cv.m4.compose(cv.v.set(it.x, it.y - (it.sy ?? it.s) * 0.55, it.z), cv.q.setFromEuler(cv.e.set(0, it.ry || 0, 0)), cv.sc.set((it.sx ?? it.s) * 1.3, (it.sy ?? it.s) * 0.25, (it.sz ?? it.s) * 1.3));
        cv.mesh.setMatrixAt(k, cv.m4);
        cv.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
  /** Free roam: keep scenery off the climbs. */
  clearOf(x, z) {
    return !(this.spots || []).some((q) => Math.hypot(x - q.x, z - q.z) < (q.def.r ?? q.def.w ?? 4) + 8);
  }

  // ---- gates: marker positions on the finished terrain ----
  _gates() {
    for (const q of this.gates) {
      const lx = q.tz, lz = -q.tx;
      q.L = { x: q.x + lx * q.half, z: q.z + lz * q.half };
      q.R = { x: q.x - lx * q.half, z: q.z - lz * q.half };
      q.L.y = this.height(q.L.x, q.L.z); q.R.y = this.height(q.R.x, q.R.z);
      q.y = this.height(q.x, q.z);
    }
    const p = this.pointAt(1.6);
    this.start = { x: p.x, z: p.z, yaw: p.yaw };
  }

  /** Did the segment (ax,az)->(bx,bz) cross gate q forwards between its markers? */
  crossed(q, ax, az, bx, bz) {
    const da = (ax - q.x) * q.tx + (az - q.z) * q.tz, db = (bx - q.x) * q.tx + (bz - q.z) * q.tz;
    if (!(da < 0 && db >= 0)) return false;
    const t = da / (da - db);
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const lat = (x - q.x) * q.tz - (z - q.z) * q.tx;
    return Math.abs(lat) <= q.half;
  }

  // ---- vertex colors ----
  _colors() {
    const th = this.theme, { nx, nz, h, mat, tint, col } = this;
    const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
    const g0 = C(th.ground[0]), g1 = C(th.ground[1]), trail = C(th.trail), r0 = C(th.rock[0]), r1 = C(th.rock[1]);
    const wood = C(0x7a5232), fabric = C(0xd8c6b0), tmpC = new THREE.Color(), wY = this.waterY;
    const out = (this.colors = new Float32Array(nx * nz * 3));
    const mix = (a, b, t) => { R0 = a[0] + (b[0] - a[0]) * t; G0 = a[1] + (b[1] - a[1]) * t; B0 = a[2] + (b[2] - a[2]) * t; };
    let R0 = 0, G0 = 0, B0 = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, m = mat[k], t = tint[k];
      if (col[k]) { tmpC.set(col[k]); R0 = tmpC.r; G0 = tmpC.g; B0 = tmpC.b; }
      else if (m === 1 || m === 7) mix(r0, r1, t);
      else if (m === 3) { const f = 0.8 + t * 0.4; R0 = wood[0] * f; G0 = wood[1] * f; B0 = wood[2] * f; }
      else if (m === 4) mix(trail, g0, t * 0.35);
      else if (m === 6) { R0 = fabric[0]; G0 = fabric[1]; B0 = fabric[2]; }
      else mix(g0, g1, t);
      // creases darker, crests lighter (cheap ambient occlusion)
      const kk = Math.min(Math.max(k, nx + 1), nx * nz - nx - 2);
      const lap = (h[kk - 1] + h[kk + 1] + h[kk - nx] + h[kk + nx]) / 4 - h[kk];
      let shade = 1 - Math.max(-0.25, Math.min(0.3, lap * 3));
      // steep faces of rock look darker and streakier
      if (m === 1 || m === 7) {
        const sl = Math.hypot(h[kk + 1] - h[kk - 1], h[kk + nx] - h[kk - nx]) / (2 * CELL);
        shade *= 1 - Math.min(0.25, sl * 0.12);
      }
      if (wY != null && h[k] < wY + 0.08 && m !== 3) shade *= 0.62 + 0.25 * Math.min(1, Math.max(0, (h[k] - wY + 0.3) / 0.38));
      out[k * 3] = R0 * shade; out[k * 3 + 1] = G0 * shade; out[k * 3 + 2] = B0 * shade;
    }
  }

  // ---- 3D build ----
  build() {
    const def = this.def, th = this.theme, group = new THREE.Group();
    // solid scenery (tree trunks, posts, cacti) and flattenable ground cover, set up by the
    // builders below: nothing a rig can reach is a ghost
    this.colliders = []; this.colBk = new Map(); this.cover = [];
    const R = rng(def.id.length * 211 + 5);
    group.add(this._terrainMesh());
    // apron: ground around the heightfield at its edge level, as a frame with a hole where the
    // course is (a full plane would cover every part of the course lower than the edge)
    const at = TEX[th.apron]().clone();
    at.needsUpdate = true; at.repeat.set(80, 80);
    const apronMat = new THREE.MeshStandardMaterial({ map: at, roughness: 0.95, color: def.indoor ? 0xffffff : 0xdddddd });
    const gx0 = this.x0 + 0.5, gz0 = this.z0 + 0.5, gx1 = this.x0 + (this.nx - 1) * CELL - 0.5, gz1 = this.z0 + (this.nz - 1) * CELL - 0.5;
    const cx = (gx0 + gx1) / 2, cz = (gz0 + gz1) / 2, S = 400, y = this.edgeY - 0.03;
    for (const [x0, x1, z0, z1] of [[cx - S, cx + S, cz - S, gz0], [cx - S, cx + S, gz1, cz + S], [cx - S, gx0, gz0, gz1], [gx1, cx + S, gz0, gz1]]) {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      // keep the texture continuous across the four pieces
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, ((x0 + u * (x1 - x0)) - (cx - S)) / (2 * S), (((z1 - v * (z1 - z0))) - (cz - S)) / (2 * S)); }
      const m = new THREE.Mesh(g, apronMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      m.receiveShadow = true;
      group.add(m);
    }
    if (this.waterY != null) group.add(this._water());
    this._buildProps(group);
    this._buildGates(group);
    if (!this.roam) this._buildTape(group);
    this._buildSigns(group);
    this._buildStart(group);
    SCENE[def.theme]?.(this, group, R);
    // sky + lights from the racing tracks
    Track.prototype._buildSky.call(this, group);
    Track.prototype._buildLights.call(this, group);
    this.standCam = new THREE.Vector3(this.start.x, 10, this.start.z);
    return group;
  }

  /**
   * Terrain as 16 m chunks (off-screen ones are culled). Chunks near the trail use every
   * heightfield sample, the out-of-bounds scenery every 4th. Normals come from the heightfield
   * itself so neighbouring chunks shade alike, and short skirts hide the seams between levels.
   */
  _terrainMesh() {
    const { nx, nz, h } = this, CH = 64, group = new THREE.Group();
    group.name = 'terrain';
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detailTexture(), roughness: 0.92, metalness: 0 });
    const nrm = (i, j, out, o) => {
      const k = j * nx + i, a = h[k - (i > 0 ? 1 : 0)], b = h[k + (i < nx - 1 ? 1 : 0)], c = h[k - (j > 0 ? nx : 0)], d = h[k + (j < nz - 1 ? nx : 0)];
      const x = a - b, y = 2 * CELL, z = c - d, l = Math.hypot(x, y, z);
      out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l;
    };
    for (let cj = 0; cj < nz - 1; cj += CH) for (let ci = 0; ci < nx - 1; ci += CH) {
      const i1 = Math.min(nx - 1, ci + CH), j1 = Math.min(nz - 1, cj + CH);
      // detail where anyone can drive (or look closely): any part within reach of the tape
      let near = this.roam; // free roam: you can drive anywhere
      for (let j = cj; j <= j1 && !near; j += 4) for (let i = ci; i <= i1; i += 4) if (this._near(this.x0 + i * CELL, this.z0 + j * CELL) < this.half + 4) { near = true; break; }
      const st = near ? 1 : 4;
      const is = [], js = [];
      for (let i = ci; i < i1; i += st) is.push(i); is.push(i1);
      for (let j = cj; j < j1; j += st) js.push(j); js.push(j1);
      const W = is.length, H = js.length, nv = W * H + 8 * (W + H); // grid + 4 skirt vertices per edge segment
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), colA = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      let v = 0;
      const put = (i, j, dy = 0) => {
        const k = j * nx + i, x = this.x0 + i * CELL, z = this.z0 + j * CELL;
        pos[v * 3] = x; pos[v * 3 + 1] = h[k] - dy; pos[v * 3 + 2] = z;
        nrm(i, j, nor, v * 3);
        colA[v * 3] = this.colors[k * 3]; colA[v * 3 + 1] = this.colors[k * 3 + 1]; colA[v * 3 + 2] = this.colors[k * 3 + 2];
        uv[v * 2] = x / 3; uv[v * 2 + 1] = z / 3;
        return v++;
      };
      for (const j of js) for (const i of is) put(i, j);
      const idx = [];
      for (let b = 0; b < H - 1; b++) for (let a = 0; a < W - 1; a++) {
        const A = b * W + a, B = A + 1, Cc = A + W, E = Cc + 1;
        idx.push(A, E, B, A, Cc, E);
      }
      // skirts along the four edges
      const skirt = (list, flip) => {
        for (let n = 0; n < list.length - 1; n++) {
          const [ia, ja] = list[n], [ib, jb] = list[n + 1];
          const a0 = put(ia, ja), b0 = put(ib, jb), a1 = put(ia, ja, 0.6), b1 = put(ib, jb, 0.6);
          if (flip) idx.push(a0, a1, b0, b0, a1, b1); else idx.push(a0, b0, a1, b0, b1, a1);
        }
      };
      skirt(is.map((i) => [i, cj]), false); skirt(is.map((i) => [i, j1]), true);
      skirt(js.map((j) => [ci, j]), true); skirt(js.map((j) => [i1, j]), false);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(colA.subarray(0, v * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, v * 2), 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      group.add(m);
    }
    return group;
  }

  _buildProps(group) {
    const bark = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.95 });
    const endM = new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.8 });
    const blanket = new THREE.MeshStandardMaterial({ color: 0x5b7bb8, roughness: 1 });
    const blanketEnd = new THREE.MeshStandardMaterial({ color: 0x7d9bd4, roughness: 1 });
    const pipe = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.35, metalness: 0.7 }), pipeEnd = pipe;
    const drift = new THREE.MeshStandardMaterial({ color: 0xcdbfa6, roughness: 0.95 }), driftEnd = new THREE.MeshStandardMaterial({ color: 0xe0d4bc, roughness: 0.9 });
    for (const p of this.props) {
      let m;
      if (p.type === 'log' || p.type === 'blanket' || p.type === 'pipe') {
        const mats = p.type === 'log' ? (this.def.theme === 'beach' ? [drift, driftEnd, driftEnd] : [bark, endM, endM]) : p.type === 'pipe' ? [pipe, pipeEnd, pipeEnd] : [blanket, blanketEnd, blanketEnd];
        m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, p.len, 18, 1, p.type === 'pipe'), mats);
        if (p.type === 'pipe') mats[0].side = THREE.DoubleSide;
        m.position.set(p.x, p.y, p.z);
        m.rotation.set(0, p.yaw, Math.PI / 2, 'YXZ');
      } else {
        const mats = new THREE.MeshStandardMaterial({ color: p.color, roughness: p.book ? 0.55 : 0.35 });
        m = new THREE.Mesh(new THREE.BoxGeometry(p.w + CELL * 0.8, p.h, p.d + CELL * 0.8), mats); // covers the heightfield's edge ramp
        m.position.set(p.x, p.y0 + p.h / 2 + 0.005, p.z);
        m.rotation.y = p.yaw;
        if (p.book) { // page block: a cream band along the spine side
          const pages = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.98, p.h * 0.7, 0.02), new THREE.MeshStandardMaterial({ color: 0xf3ead2, roughness: 0.9 }));
          pages.position.z = -p.d / 2 - 0.006;
          m.add(pages);
        }
      }
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    }
  }

  _water() {
    const b = this.bounds();
    const w = b.maxX - b.minX + MARGIN * 2, d = b.maxZ - b.minZ + MARGIN * 2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x3f7f95, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((b.minX + b.maxX) / 2, this.waterY, (b.minZ + b.maxZ) / 2);
    m.receiveShadow = true;
    m.renderOrder = 2;
    this.waterMesh = m;
    return m;
  }

  _buildGates(group) {
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.5, 8);
    const baseGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.08, 12);
    // flags face the approaching rig and fly outwards from the gate
    const flagGeo = { L: new THREE.PlaneGeometry(0.62, 0.42).translate(-0.31, 0, 0), R: new THREE.PlaneGeometry(0.62, 0.42).translate(0.31, 0, 0) };
    for (const q of this.gates) {
      const last = q.k === this.gates.length - 1;
      q.meshes = [];
      for (const side of ['L', 'R']) {
        const p = q[side];
        const color = side === 'L' ? 0x2f6fe0 : 0xe23b2f;
        const g = new THREE.Group();
        g.position.set(p.x, p.y, p.z);
        const pole = new THREE.Mesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.5 }));
        pole.position.y = 0.75; pole.castShadow = true;
        const base = new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 }));
        base.position.y = 0.04;
        // the finish gate flies chequered flags; the others carry their number
        let tex;
        if (last) { tex = TEX.checker().clone(); tex.needsUpdate = true; tex.repeat.set(0.75, 0.5); }
        else tex = textTexture(String(q.k + 1), { w: 128, h: 96, bg: '#' + new THREE.Color(color).getHexString(), fg: '#ffffff', font: 'bold 64px Trebuchet MS' });
        const flag = new THREE.Mesh(flagGeo[side], new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.7, emissive: 0x000000 }));
        flag.position.y = 1.22;
        flag.rotation.y = q.yaw + Math.PI;
        g.add(pole, base, flag);
        g.userData = { flag, wobble: 0 };
        group.add(g);
        q.meshes.push(g);
      }
      // floating chevron over the next gate
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 4), new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.9 }));
      arrow.rotation.x = Math.PI;
      arrow.position.set(q.x, Math.max(q.L.y, q.R.y, q.y) + 2.3, q.z);
      arrow.visible = false;
      group.add(arrow);
      q.arrow = arrow;
    }
  }

  /** Gate visuals: 'next' (arrow), 'passed' (green-tinted), 'missed' (dim), or idle. */
  setGateState(q, state) {
    q.state = state;
    q.arrow.visible = state === 'next';
    for (const g of q.meshes) {
      const f = g.userData.flag.material;
      // next: lit up; passed: dimmed; missed: faded out
      f.color.setScalar(state === 'passed' ? 0.4 : 1);
      f.emissive.setScalar(state === 'next' ? 0.18 : 0);
      f.opacity = state === 'missed' ? 0.35 : 1;
      f.transparent = state === 'missed';
    }
  }
  wobble(q, side) { q.meshes[side === 'L' ? 0 : 1].userData.wobble = 1; }

  _buildTape(group) {
    // stakes every ~3 m along both corridor edges, tape strung between them
    const posts = [], tape = [];
    const step = Math.round(3 / this.ds);
    for (const side of [1, -1]) {
      let prev = null;
      for (let i = 0; i < this.N; i += step) {
        const p = this.pointAt(i * this.ds, side * this.half);
        const y = this.height(p.x, p.z);
        posts.push([p.x, y, p.z]);
        if (prev) tape.push([prev, [p.x, y + 0.62, p.z]]);
        prev = [p.x, y + 0.62, p.z];
      }
    }
    const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.04, 0.8, 6), new THREE.MeshStandardMaterial({ color: 0xd9c49a, roughness: 0.8 }), posts.length);
    const m4 = new THREE.Matrix4();
    posts.forEach(([x, y, z], k) => pm.setMatrixAt(k, m4.makeTranslation(x, y + 0.36, z)));
    pm.castShadow = true;
    group.add(pm);
    const pos = [];
    for (const [a, b] of tape) {
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], a[0], a[1] - 0.07, a[2], b[0], b[1], b[2], b[0], b[1] - 0.07, b[2], a[0], a[1] - 0.07, a[2]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffd21a, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x332800 })));
  }

  /** Free roam: a board on a post at the foot of each climb, its angle color-coded. */
  _buildSigns(group) {
    if (!this.signs?.length) return;
    const postM = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6 }), postG = new THREE.CylinderGeometry(0.045, 0.05, 1.2, 8);
    const boardG = new THREE.BoxGeometry(0.78, 0.46, 0.04), edgeM = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7 });
    for (const sg of this.signs) {
      const d = sg.deg, bg = d <= 20 ? '#2e9e4f' : d <= 30 ? '#e0b21a' : d <= 40 ? '#e8742a' : '#d23a2a';
      const face = new THREE.MeshStandardMaterial({ map: textTexture(`${d}°`, { w: 256, h: 150, bg, fg: '#ffffff', font: 'bold 104px Trebuchet MS' }), roughness: 0.6 });
      const g = new THREE.Group();
      g.position.set(sg.x, this.height(sg.x, sg.z), sg.z);
      g.rotation.y = sg.yaw + Math.PI; // readable from where you start the climb
      const post = new THREE.Mesh(postG, postM);
      post.position.y = 0.6; post.castShadow = true;
      this.addCollider(sg.x, sg.z, 0.07, g.position.y, g.position.y + 1.45);
      const board = new THREE.Mesh(boardG, [edgeM, edgeM, edgeM, edgeM, face, face]);
      board.position.y = 1.2; board.castShadow = true;
      g.add(post, board);
      group.add(g);
    }
  }

  _buildStart(group) {
    // start banner across the trail behind the rig
    const p = this.pointAt(3.4);
    const y = this.height(p.x, p.z);
    const g = new THREE.Group();
    g.position.set(p.x, y, p.z);
    g.rotation.y = p.yaw + Math.PI; // text faces the rig waiting behind it
    const postM = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3, 8), postM);
      post.position.set(s * 2.6, 1.5, 0); post.castShadow = true;
      g.add(post);
      const c = Math.cos(g.rotation.y), sn = Math.sin(g.rotation.y);
      this.addCollider(p.x + c * s * 2.6, p.z - sn * s * 2.6, 0.1, y, y + 3);
    }
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 0.8), new THREE.MeshStandardMaterial({ map: textTexture('START', { w: 512, h: 96, font: 'bold italic 70px Trebuchet MS' }), side: THREE.DoubleSide }));
    ban.position.y = 2.7;
    g.add(ban);
    group.add(g);
  }

  /** Per-frame animation: chevron bob, marker wobble. */
  update(dt) {
    this.t = (this.t || 0) + dt;
    for (const q of this.gates) {
      if (q.arrow.visible) {
        q.arrow.position.y = Math.max(q.L.y, q.R.y, q.y) + 2.3 + Math.sin(this.t * 3) * 0.15;
        q.arrow.rotation.y += dt * 2;
      }
      for (const g of q.meshes) {
        const u = g.userData;
        if (u.wobble > 0) {
          u.wobble = Math.max(0, u.wobble - dt * 0.8);
          g.rotation.z = Math.sin(this.t * 22) * 0.25 * u.wobble;
        }
      }
    }
    if (this.clouds) this.clouds.rotation.y += dt * 0.004;
  }
  setStartLights() {}
  // sky helpers shared with the racing tracks
  _buildClouds(g) { return Track.prototype._buildClouds.call(this, g); }
  _buildStars(g) { return Track.prototype._buildStars.call(this, g); }
}

// Grain texture multiplied over the vertex colors (keeps the terrain from looking plastic)
let detailTex = null;
function detailTexture() {
  if (detailTex) return detailTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), R = rng(4242);
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 150 + Math.floor(R() * 105);
    g.fillStyle = `rgb(${v},${v},${v})`;
    const s = 1 + R() * 3;
    g.fillRect(R() * 256, R() * 256, s, s);
  }
  detailTex = new THREE.CanvasTexture(c);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.colorSpace = THREE.SRGBColorSpace;
  detailTex.anisotropy = 8;
  return detailTex;
}

// ---------------------------------------------------------------------------
// Scenery around each course (decoration only: everything is outside the tape)
// ---------------------------------------------------------------------------
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
function instances(group, geo, mat, list) {
  if (!list.length) return;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  list.forEach((it, k) => {
    q.setFromEuler(e.set(it.rx || 0, it.ry || 0, it.rz || 0));
    m4.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1));
    m.setMatrixAt(k, m4);
    if (it.color != null) m.setColorAt(k, c.set(it.color));
  });
  m.castShadow = m.receiveShadow = true;
  group.add(m);
  return m;
}
/** Ground cover a tyre flattens (see Course.crush). */
function cover(c, group, geo, mat, list) {
  const mesh = instances(group, geo, mat, list);
  if (!mesh) return;
  const bk = new Map();
  list.forEach((it, k) => { const key = Math.floor(it.x / 2) * 4096 + Math.floor(it.z / 2); if (!bk.has(key)) bk.set(key, []); bk.get(key).push(k); });
  c.cover.push({ mesh, list, bk, m4: new THREE.Matrix4(), v: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler(), sc: new THREE.Vector3() });
}
/** Spots outside the tape (and outside the heightfield for big things when `far`). */
function spots(c, R, n, minD, maxD) {
  const out = [];
  for (let t = 0; t < n * 20 && out.length < n; t++) {
    const s = R() * c.length, side = R() < 0.5 ? -1 : 1, lat = side * (minD + R() * (maxD - minD));
    const p = c.pointAt(s, lat);
    if (c.nearest(p.x, p.z).d < minD - 0.5 || (c.roam && !c.clearOf(p.x, p.z))) continue;
    out.push({ x: p.x, z: p.z, y: c.height(p.x, p.z) });
  }
  return out;
}
function trees(c, group, R, { n, minD, maxD, kind }) {
  const pts = spots(c, R, n, minD, maxD);
  const trunks = [], crowns = [];
  for (const p of pts) {
    const s = 0.8 + R() * 0.7;
    if (kind === 'pine') {
      c.addCollider(p.x, p.z, 0.26 * s, p.y - 0.2, p.y + 3 * s);
      trunks.push({ x: p.x, y: p.y + 1.5 * s, z: p.z, sx: s, sy: 3 * s, sz: s });
      for (let t = 0; t < 3; t++) crowns.push({ x: p.x, y: p.y + (3 + t * 1.6) * s, z: p.z, sx: (2.4 - t * 0.6) * s, sy: 2.6 * s, sz: (2.4 - t * 0.6) * s, color: 0x2f5a34 });
    } else {
      c.addCollider(p.x, p.z, 0.3 * s, p.y - 0.2, p.y + 4 * s);
      trunks.push({ x: p.x, y: p.y + 2 * s, z: p.z, sx: 1.2 * s, sy: 4 * s, sz: 1.2 * s });
      for (let t = 0; t < 3; t++) crowns.push({ x: p.x + (R() - 0.5) * 2 * s, y: p.y + (5 + R() * 1.5) * s, z: p.z + (R() - 0.5) * 2 * s, s: (2 + R()) * s, color: [0x4d8a32, 0x3f7a2a, 0x5a9a3a][t] });
    }
  }
  instances(group, new THREE.CylinderGeometry(0.18, 0.26, 1, 7), std(0x6a4a30), trunks);
  instances(group, kind === 'pine' ? new THREE.ConeGeometry(1, 1, 8) : new THREE.IcosahedronGeometry(1, 1), std(0xffffff, { flatShading: true }), crowns);
}

function mesas(c, group, R, colors, n = 22) {
  const b = c.bounds(), cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, list = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.2, d = 60 + R() * 40;
    list.push({ x: cx + Math.cos(a) * d, y: c.edgeY + 6, z: cz + Math.sin(a) * d, sx: 14 + R() * 18, sy: 12 + R() * 26, sz: 14 + R() * 18, ry: R() * 3, color: colors[i % colors.length] });
  }
  instances(group, new THREE.CylinderGeometry(0.42, 0.5, 1, 7), std(0xffffff, { flatShading: true }), list);
}

const SCENE = {
  quarry(c, group, R) {
    mesas(c, group, R, [0x9a978f, 0x8a8780, 0xaaa69d], 18);
    // a parked dump truck and spoil heaps beyond the tape
    const heaps = spots(c, R, 10, c.half + 4, MARGIN + 4).map((p) => ({ x: p.x, y: p.y, z: p.z, sx: 3 + R() * 3, sy: 1.5 + R() * 2, sz: 3 + R() * 3, color: 0x8f8a80 }));
    instances(group, new THREE.ConeGeometry(1, 1, 9), std(0xffffff, { flatShading: true }), heaps);
  },
  snow(c, group, R) {
    trees(c, group, R, { n: 26, minD: c.half + 5, maxD: MARGIN + 10, kind: 'pine' });
    const caps = spots(c, R, 60, c.half + 1, MARGIN).map((p) => ({ x: p.x, y: p.y + 0.1, z: p.z, sx: 0.6 + R() * 0.8, sy: 0.25, sz: 0.6 + R() * 0.8, color: 0xffffff }));
    cover(c, group, new THREE.IcosahedronGeometry(1, 1), std(0xffffff, { flatShading: true }), caps);
  },
  garage(c, group, R) {
    const gx1 = c.x0 + c.nx * CELL, gz1 = c.z0 + c.nz * CELL;
    const x0 = c.x0 - 6, x1 = gx1 + 18, z0 = c.z0 - 6, z1 = gz1 + 6;
    const wallM = std(0xcfd3d6, { side: THREE.DoubleSide, roughness: 0.95 });
    const wall = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 40), wallM); m.position.set(x, 20, z); m.rotation.y = ry; m.receiveShadow = true; group.add(m); };
    wall(x1 - x0, (x0 + x1) / 2, z0, 0); wall(x1 - x0, (x0 + x1) / 2, z1, Math.PI);
    wall(z1 - z0, x0, (z0 + z1) / 2, Math.PI / 2); wall(z1 - z0, x1, (z0 + z1) / 2, -Math.PI / 2);
    // workbench and shelving along the far wall
    const bench = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 30), std(0x8a5a35, { roughness: 0.7 }));
    bench.position.set(gx1 + 11, 4.5, (z0 + z1) / 2);
    bench.castShadow = bench.receiveShadow = true;
    group.add(bench);
    const tins = [];
    for (let i = 0; i < 14; i++) tins.push({ x: gx1 + 9 + R() * 4, y: 9 + 0.9, z: (z0 + z1) / 2 - 13 + i * 2, sx: 0.7, sy: 1.8, sz: 0.7, color: [0xd32f2f, 0x1976d2, 0xfbc02d, 0x388e3c][i % 4] });
    instances(group, new THREE.CylinderGeometry(1, 1, 1, 14), std(0xffffff, { roughness: 0.4, metalness: 0.4 }), tins);
  },
  beach(c, group, R) {
    // palms, and the sea beyond one side of the beach
    const pts = spots(c, R, 14, c.half + 5, MARGIN + 8), trunks = [], fronds = [];
    for (const p of pts) {
      const s = 0.9 + R() * 0.5;
      c.addCollider(p.x, p.z, 0.26 * s, p.y - 0.2, p.y + 3 * s);
      trunks.push({ x: p.x, y: p.y + 3 * s, z: p.z, sx: s, sy: 6 * s, sz: s, rz: (R() - 0.5) * 0.3 });
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; fronds.push({ x: p.x + Math.cos(a) * 1.6 * s, y: p.y + 6 * s, z: p.z + Math.sin(a) * 1.6 * s, sx: 2.2 * s, sy: 0.15, sz: 0.7 * s, ry: -a, rz: -0.35, color: 0x3f8a3a }); }
    }
    instances(group, new THREE.CylinderGeometry(0.18, 0.26, 1, 7), std(0x8a6a48), trunks);
    instances(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff, { flatShading: true }), fronds);
    const b = c.bounds();
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 400), new THREE.MeshStandardMaterial({ color: 0x2f88b8, roughness: 0.15, metalness: 0.1 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set((b.minX + b.maxX) / 2, c.edgeY - 0.02, b.maxZ + MARGIN + 200);
    group.add(sea);
  },

  garden(c, group, R) {
    trees(c, group, R, { n: 16, minD: c.half + 6, maxD: MARGIN + 6, kind: 'oak' });
    // picket fence around the yard, just outside the heightfield
    const b = c.bounds(), x0 = c.x0 + 1, x1 = c.x0 + (c.nx - 2) * CELL, z0 = c.z0 + 1, z1 = c.z0 + (c.nz - 2) * CELL;
    const pick = [];
    const run = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 0.7);
      for (let i = 0; i <= n; i++) { const t = i / n; pick.push({ x: ax + (bx - ax) * t, y: c.edgeY + 0.9, z: az + (bz - az) * t, sx: 0.32, sy: 1.8, sz: 0.08, ry: Math.atan2(bx - ax, bz - az) + Math.PI / 2 }); }
    };
    run(x0, z0, x1, z0); run(x1, z0, x1, z1); run(x1, z1, x0, z1); run(x0, z1, x0, z0);
    instances(group, new THREE.BoxGeometry(1, 1, 1), std(0xf4f1ea), pick);
    // house wall behind the start
    const house = new THREE.Mesh(new THREE.BoxGeometry(60, 14, 2), std(0xc9a27a));
    house.position.set((b.minX + b.maxX) / 2, c.edgeY + 7, z0 - 9);
    house.castShadow = house.receiveShadow = true;
    group.add(house);
    const winM = std(0x9cc7e8, { roughness: 0.1, metalness: 0.5 });
    for (let i = -2; i <= 2; i++) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.2), winM);
      w.position.set(house.position.x + i * 11, c.edgeY + 8, z0 - 7.9);
      group.add(w);
    }
    // flowers along the tape
    const fl = spots(c, R, 160, c.half + 0.6, c.half + 4).map((p) => ({ x: p.x, y: p.y + 0.12, z: p.z, s: 0.13 + R() * 0.08, color: [0xff5c8a, 0xffd23f, 0xffffff, 0xb06cff][Math.floor(R() * 4)] }));
    cover(c, group, new THREE.IcosahedronGeometry(1, 0), std(0xffffff), fl);
  },
  creek(c, group, R) {
    trees(c, group, R, { n: 26, minD: c.half + 5, maxD: MARGIN + 10, kind: 'pine' });
    const fern = spots(c, R, 120, c.half + 0.8, c.half + 6).map((p) => ({ x: p.x, y: p.y + 0.15, z: p.z, sx: 0.5 + R() * 0.4, sy: 0.25, sz: 0.5 + R() * 0.4, ry: R() * 3, color: [0x3e7a3a, 0x4f8a3c, 0x2f6a34][Math.floor(R() * 3)] }));
    cover(c, group, new THREE.IcosahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), fern);
  },
  canyon(c, group, R) {
    // towering mesas beyond the heightfield
    const b = c.bounds(), cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const mesas = [];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + R() * 0.2, d = 60 + R() * 40;
      mesas.push({ x: cx + Math.cos(a) * d, y: c.edgeY + 6, z: cz + Math.sin(a) * d, sx: 14 + R() * 18, sy: 12 + R() * 26, sz: 14 + R() * 18, ry: R() * 3, color: [0xb4552e, 0xa24a28, 0xc8683a][i % 3] });
    }
    instances(group, new THREE.CylinderGeometry(0.42, 0.5, 1, 7), std(0xffffff, { flatShading: true }), mesas);
    const cact = spots(c, R, 24, c.half + 2, MARGIN - 1).map((p) => ({ x: p.x, y: p.y + 0.8, z: p.z, sx: 0.28, sy: 1.6 + R(), sz: 0.28 }));
    for (const k of cact) c.addCollider(k.x, k.z, 0.3, k.y - 1, k.y + k.sy * 1.5);
    instances(group, new THREE.CapsuleGeometry(1, 1, 4, 8), std(0x4f7a3a), cact);
  },
  fort(c, group, R) {
    // a living room: walls, a sofa, a coffee table
    const gx1 = c.x0 + c.nx * CELL, gz1 = c.z0 + c.nz * CELL;
    const x0 = c.x0 - 6, x1 = gx1 + 22, z0 = c.z0 - 6, z1 = gz1 + 20;
    const wallM = std(0xe8dcc8, { side: THREE.DoubleSide, roughness: 0.95 });
    const wall = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 40), wallM); m.position.set(x, 20, z); m.rotation.y = ry; m.receiveShadow = true; group.add(m); };
    wall(x1 - x0, (x0 + x1) / 2, z0, 0); wall(x1 - x0, (x0 + x1) / 2, z1, Math.PI);
    wall(z1 - z0, x0, (z0 + z1) / 2, Math.PI / 2); wall(z1 - z0, x1, (z0 + z1) / 2, -Math.PI / 2);
    const sofa = new THREE.Group(), fab = std(0x7a4e3a, { roughness: 1 });
    const box = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fab); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; sofa.add(m); };
    box(30, 5, 12, 0, 2.5, 0); box(30, 10, 3, 0, 8, -4.5); box(3, 8, 12, -15, 5, 0); box(3, 8, 12, 15, 5, 0);
    sofa.position.set((x0 + x1) / 2, 0, gz1 + 11);
    sofa.rotation.y = Math.PI;
    group.add(sofa);
    const table = new THREE.Mesh(new THREE.BoxGeometry(14, 0.8, 8), std(0x8a5a35, { roughness: 0.5 }));
    table.position.set(gx1 + 11, 6, (z0 + z1) / 2);
    table.castShadow = true;
    group.add(table);
    for (const [dx, dz] of [[-6, -3.5], [6, -3.5], [-6, 3.5], [6, 3.5]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), std(0x6a4428));
      leg.position.set(table.position.x + dx, 3, table.position.z + dz);
      group.add(leg);
    }
  },
};
