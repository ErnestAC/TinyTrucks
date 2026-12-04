import * as THREE from 'three';
import { TEX, rng, textTexture } from './textures.js';
import { SCENERY, roomShell, brickGeo } from './scenery.js';

// ---------------------------------------------------------------------------
// Track definitions. Points are [x, z, height?] control points of a closed
// Catmull-Rom spline, listed in driving order; the first point is the start line.
// features: extra height added along the track (fraction `at` of lap length).
// ---------------------------------------------------------------------------

function figureEight(A, B, n, t0, bridgeH) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const t = t0 + (k / n) * Math.PI * 2;
    // distance (in radians) from the bridge crossing at t = PI
    let d = Math.abs(((t - Math.PI) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
    const h = d < 0.55 ? bridgeH : d < 1.15 ? bridgeH * 0.5 * (1 + Math.cos(((d - 0.55) / 0.6) * Math.PI)) : 0;
    pts.push([A * Math.sin(t), B * Math.sin(2 * t), h]);
  }
  return pts;
}

export const TRACKS = [
  {
    id: 'backyard', name: 'Backyard GP', desc: 'Fast asphalt on the lawn',
    width: 12, verge: 3.5, road: 'asphalt', vergeTex: 'grass', ground: 'grass', barrier: 'tires', curbs: true,
    scenery: 'garden', sky: [0x4f9be6, 0xd6ecff], fog: 0xcfe6ff, sun: { color: 0xfff1dd, intensity: 3.0, dir: [60, 100, 40] },
    hemi: [0xbfdfff, 0x4a6a30, 1.1],
    points: [[-30, -53], [0, -55], [60, -50], [88, -25], [82, 10], [52, 22], [32, 46], [50, 72], [20, 88], [-22, 82], [-42, 56], [-76, 46], [-97, 10], [-92, -30], [-65, -48]],
    features: [],
  },
  {
    id: 'dustbowl', name: 'Dust Bowl', desc: 'Dirt, jumps & whoops',
    width: 13, verge: 4, road: 'dirt', vergeTex: 'sand', ground: 'sand', barrier: 'hay', curbs: false,
    scenery: 'desert', sky: [0x3f6fb0, 0xffc98a], fog: 0xf0c99a, sun: { color: 0xffd1a0, intensity: 2.8, dir: [-80, 60, 30] },
    hemi: [0xffe0b0, 0x7a5a30, 1.0],
    points: [[0, -60, 0], [50, -62, 0], [92, -40, 0], [98, 0, 1.8], [72, 32, 0], [32, 27, 0], [2, 47, 0], [-18, 82, 1.2], [-60, 88, 0], [-92, 52, 0], [-88, 0, 2.2], [-62, -42, 0], [-30, -59, 0]],
    features: [
      { type: 'kicker', at: 0.06, len: 7, h: 1.7 },
      { type: 'whoops', at: 0.36, len: 22, amp: 0.32, period: 3.6 },
      { type: 'kicker', at: 0.55, len: 7, h: 1.5 },
      { type: 'tabletop', at: 0.86, len: 18, h: 1.6 },
    ],
  },
  {
    id: 'overpass', name: 'Overpass Eight', desc: 'Figure-8 with a bridge',
    width: 12, verge: 2.5, road: 'asphalt', vergeTex: 'concrete', ground: 'concrete', barrier: 'concrete', curbs: true,
    scenery: 'city', sky: [0x1d2a50, 0xe0865c], fog: 0x8a6a70, sun: { color: 0xffb98a, intensity: 2.2, dir: [-60, 45, -70] },
    hemi: [0x9aa8d8, 0x40404a, 1.2],
    points: figureEight(105, 62, 22, -0.42, 4.2),
    features: [],
  },
  {
    id: 'livingroom', name: 'Living Room Rally', desc: 'Carpet track around giant furniture',
    width: 11, verge: 2.5, road: 'carpet', vergeTex: 'wood', ground: 'wood', barrier: 'foam', curbs: false,
    scenery: 'room', indoor: true, sky: [0xe9dcc4, 0xe9dcc4], fog: 0xd8c6a6, sun: { color: 0xfff0d8, intensity: 2.4, dir: [70, 120, -30] },
    hemi: [0xfff3e0, 0x8a6a4a, 1.4],
    points: [[-30, -52], [20, -55], [70, -45], [82, -12], [58, 6], [28, -8], [2, 12], [16, 42], [60, 46], [72, 72], [32, 88], [-30, 82], [-52, 52], [-82, 32], [-88, -14], [-66, -46]],
    features: [{ type: 'kicker', at: 0.47, len: 6, h: 1.0 }],
  },
  {
    id: 'bedroom', name: 'Bedroom Savannah', desc: 'Shag-rug plains & plush wildlife',
    width: 11, verge: 3, road: 'sandrug', vergeTex: 'savanna', ground: 'wood', barrier: 'pillows', curbs: false,
    scenery: 'bedroom', indoor: true, sky: [0xbcd3e6, 0xbcd3e6], fog: 0xe9c9a0, sun: { color: 0xffc98a, intensity: 2.6, dir: [-90, 70, 40] },
    hemi: [0xffe6c8, 0x8a6a40, 1.3],
    points: [[-40, -50], [10, -52], [55, -40], [76, -10], [70, 25], [45, 46], [12, 40], [-8, 14], [-34, 22], [-50, 54], [-82, 46], [-92, 8], [-76, -34]],
    features: [
      { type: 'kicker', at: 0.3, len: 6, h: 1.3 },
      { type: 'whoops', at: 0.62, len: 18, amp: 0.28, period: 3.2 },
    ],
  },
  {
    id: 'playroom', name: 'Playroom Jungle', desc: 'Foam mats & a toy-block bridge',
    width: 11, verge: 2.5, road: 'foam', vergeTex: 'playmat', ground: 'playmat', barrier: 'bricks', curbs: false, skirt: 'foam',
    pillarColors: [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047],
    scenery: 'playroom', indoor: true, sky: [0xcfeadb, 0xcfeadb], fog: 0xcfe6d4, sun: { color: 0xfff0d0, intensity: 2.5, dir: [50, 110, 60] },
    hemi: [0xe0ffe8, 0x5a7a50, 1.4],
    // crosses over its own start straight on a raised bridge
    points: [[-45, -44, 0], [-5, -45, 0], [35, -40, 0], [72, -20, 0], [86, 20, 0], [62, 56, 0], [22, 62, 1.6], [2, 36, 3.6], [0, 0, 3.8], [4, -40, 3.8], [8, -76, 3], [-20, -98, 1.4], [-60, -94, 0], [-95, -72, 0], [-80, -48, 0]],
    features: [{ type: 'whoops', at: 0.3, len: 16, amp: 0.25, period: 3 }],
  },
  {
    id: 'planter', name: 'Planter Mud Storm', desc: 'Mud, puddles, rain & thunder',
    width: 12, verge: 3.5, road: 'mud', vergeTex: 'soil', ground: 'soil', barrier: 'stones', curbs: false, skirt: 'mud',
    scenery: 'planter', weather: 'storm', sky: [0x2b323d, 0x68717c], fog: 0x58616c, sun: { color: 0xb8c4d8, intensity: 1.5, dir: [40, 90, -30] },
    hemi: [0x9aa6b8, 0x3a2e22, 1.05],
    points: [[-20, -55], [30, -58], [75, -40], [86, 0], [62, 30], [72, 62], [36, 82], [-4, 62], [-30, 78], [-70, 62], [-86, 20], [-72, -26], [-50, -50]],
    features: [
      { type: 'puddle', at: 0.13, len: 18 },
      { type: 'kicker', at: 0.31, len: 7, h: 1.6 },
      { type: 'whoops', at: 0.48, len: 24, amp: 0.35, period: 3.4 },
      { type: 'puddle', at: 0.68, len: 16 },
      { type: 'tabletop', at: 0.84, len: 16, h: 1.4 },
    ],
  },
  {
    id: 'kitchen', name: 'Kitchen Tile Sprint', desc: 'Slippery lino under the table',
    width: 12, verge: 3, road: 'linoleum', vergeTex: 'tiles', ground: 'tiles', barrier: 'cans', curbs: true,
    scenery: 'kitchen', indoor: true, sky: [0xf3e6c4, 0xf3e6c4], fog: 0xf0e2c0, sun: { color: 0xfff6e8, intensity: 2.6, dir: [60, 120, 50] },
    hemi: [0xffffff, 0x9a8a70, 1.4],
    points: [[-40, -45], [20, -48], [70, -35], [88, 0], [75, 40], [40, 56], [2, 46], [-24, 62], [-60, 58], [-86, 25], [-82, -20], [-66, -40]],
    features: [{ type: 'kicker', at: 0.42, len: 6, h: 1.2 }],
  },
  {
    id: 'garage', name: 'Garage Workshop', desc: 'Epoxy floor, oil drums & tool chests',
    width: 11, verge: 2.5, road: 'garagefloor', vergeTex: 'concrete', ground: 'concrete', barrier: 'barrels', curbs: true, skirt: 'concrete',
    scenery: 'garage', indoor: true, sky: [0xc9ccd1, 0xc9ccd1], fog: 0xb9bec5, sun: { color: 0xf2f6ff, intensity: 2.4, dir: [40, 120, 30] },
    hemi: [0xf0f4ff, 0x5a5f66, 1.3],
    points: [[-40, -42], [25, -46], [62, -26], [58, 8], [22, 14], [12, 44], [46, 60], [22, 86], [-30, 82], [-56, 52], [-34, 22], [-70, 2], [-72, -28]],
    features: [{ type: 'kicker', at: 0.52, len: 6, h: 1.1 }],
  },
  {
    id: 'winter', name: 'Winter Patio', desc: 'Packed snow, snowmen & falling snow',
    width: 12, verge: 3.5, road: 'snow', vergeTex: 'snowfield', ground: 'snowfield', barrier: 'snowbank', curbs: false, skirt: 'snowfield',
    scenery: 'winter', weather: 'snow', sky: [0x7d97b8, 0xe3ebf3], fog: 0xdbe4ee, sun: { color: 0xfff4e6, intensity: 2.2, dir: [60, 70, -40] },
    hemi: [0xe8f0ff, 0x8a96a8, 1.4],
    points: [[-30, -55], [30, -58], [80, -35], [90, 10], [60, 35], [72, 70], [26, 86], [-14, 60], [-50, 80], [-88, 50], [-80, 5], [-62, -35]],
    features: [
      { type: 'whoops', at: 0.22, len: 18, amp: 0.28, period: 3.4 },
      { type: 'kicker', at: 0.6, len: 6, h: 1.2 },
    ],
  },
  {
    id: 'beach', name: 'Sandcastle Beach', desc: 'Packed sand, dunes & the sea',
    width: 13, verge: 4, road: 'sandpack', vergeTex: 'sand', ground: 'sand', barrier: 'buoys', curbs: false, skirt: 'sand',
    scenery: 'beach', sky: [0x3d8fe0, 0xcdeaff], fog: 0xd6ecfa, sun: { color: 0xfff3d6, intensity: 3.0, dir: [50, 110, 60] },
    hemi: [0xcfe8ff, 0xc2a878, 1.1],
    points: [[-35, -50], [25, -55], [78, -38], [95, 0], [70, 30], [86, 65], [40, 82], [0, 62], [-20, 85], [-65, 78], [-92, 40], [-78, -15], [-60, -42]],
    features: [
      { type: 'kicker', at: 0.1, len: 7, h: 1.6 },
      { type: 'whoops', at: 0.4, len: 20, amp: 0.3, period: 3.6 },
      { type: 'tabletop', at: 0.7, len: 16, h: 1.5 },
    ],
  },
  {
    id: 'rooftop', name: 'Neon Rooftop', desc: 'Night racing above the city lights',
    width: 12, verge: 2.5, road: 'asphalt', vergeTex: 'concrete', ground: 'concrete', barrier: 'neon', curbs: true, skirt: 'concrete',
    scenery: 'rooftop', night: true, groundless: true, sky: [0x050816, 0x2a1858], fog: 0x140f30, sun: { color: 0x9fb4ff, intensity: 1.1, dir: [-40, 80, 30] },
    hemi: [0x6a78c0, 0x1c1a2a, 0.9],
    points: [[-40, -48], [20, -50], [60, -35], [45, -8], [10, -12], [-8, 15], [25, 35], [65, 30], [80, 60], [40, 82], [-20, 78], [-55, 55], [-75, 15], [-72, -25]],
    features: [],
  },
  {
    id: 'construction', name: 'Construction Zone', desc: 'Dirt, pipes & giant diggers',
    width: 13, verge: 4, road: 'dirt', vergeTex: 'gravel', ground: 'sand', barrier: 'barricade', curbs: false, skirt: 'dirt',
    scenery: 'construction', sky: [0x5c9ae0, 0xf3dcb8], fog: 0xe8d6bc, sun: { color: 0xffe9c4, intensity: 2.9, dir: [70, 90, -40] },
    hemi: [0xdfe9ff, 0x8a7350, 1.05],
    points: [[-38, -52], [25, -56], [75, -40], [92, -5], [70, 25], [38, 20], [18, 44], [44, 64], [28, 92], [-20, 82], [-45, 55], [-85, 48], [-92, 5], [-70, -35]],
    features: [
      { type: 'kicker', at: 0.08, len: 7, h: 1.7 },
      { type: 'whoops', at: 0.33, len: 20, amp: 0.32, period: 3.4 },
      { type: 'tabletop', at: 0.62, len: 18, h: 1.6 },
      { type: 'kicker', at: 0.86, len: 6, h: 1.3 },
    ],
  },
  {
    id: 'bathroom', name: 'Bathroom Splash', desc: 'Slippery tiles, puddles & rubber ducks',
    width: 11, verge: 2.5, road: 'bathtiles', vergeTex: 'bathmat', ground: 'tiles', barrier: 'soap', curbs: false, skirt: 'bathtiles', puddleColor: 0x8fd0ee,
    scenery: 'bathroom', indoor: true, sky: [0xd6ebf2, 0xd6ebf2], fog: 0xd6ebf2, sun: { color: 0xffffff, intensity: 2.6, dir: [50, 120, 40] },
    hemi: [0xf2fbff, 0x9ab3bd, 1.4],
    points: [[-35, -45], [25, -48], [68, -32], [80, 0], [55, 22], [70, 52], [35, 72], [0, 55], [-28, 78], [-68, 62], [-82, 22], [-65, -25]],
    features: [
      { type: 'puddle', at: 0.12, len: 16 },
      { type: 'puddle', at: 0.45, len: 14 },
      { type: 'kicker', at: 0.6, len: 6, h: 1.1 },
      { type: 'puddle', at: 0.8, len: 18 },
    ],
  },
  {
    id: 'saltflats', name: 'Salt Flats Speedway', desc: 'Two huge straights — drag car territory',
    width: 16, verge: 5, road: 'saltroad', vergeTex: 'salt', ground: 'salt', barrier: 'cones', curbs: false, skirt: 'salt',
    scenery: 'saltflats', sky: [0x2f7fe0, 0xe6f0f7], fog: 0xe6eef4, sun: { color: 0xfff6e6, intensity: 3.2, dir: [40, 120, 50] },
    hemi: [0xdfefff, 0xd8d2c4, 1.1],
    points: [[-40, -55], [40, -55], [105, -52], [130, -25], [130, 25], [105, 52], [40, 55], [-40, 55], [-105, 52], [-130, 25], [-130, -25], [-105, -52]],
    features: [],
  },
  {
    id: 'toystore', name: 'Toy Store Aisles', desc: 'Weave between shelves of toys',
    width: 11, verge: 2.5, road: 'shopfloor', vergeTex: 'concrete', ground: 'shopfloor', barrier: 'bricks', curbs: true, skirt: 'concrete',
    scenery: 'toystore', indoor: true, sky: [0xeef1f4, 0xeef1f4], fog: 0xe4e8ec, sun: { color: 0xffffff, intensity: 2.5, dir: [30, 120, 20] },
    hemi: [0xffffff, 0x8a9098, 1.45],
    points: [[-40, -50], [30, -52], [72, -36], [74, 0], [40, 10], [2, 6], [-30, 24], [0, 46], [45, 44], [76, 62], [50, 88], [-20, 88], [-70, 72], [-82, 22], [-72, -28]],
    features: [{ type: 'kicker', at: 0.55, len: 6, h: 1.0 }],
  },
  {
    id: 'autumn', name: 'Autumn Park', desc: 'Falling leaves, golden trees & a pond',
    width: 12, verge: 3.5, road: 'asphalt', vergeTex: 'leaves', ground: 'leaves', barrier: 'hay', curbs: true, skirt: 'dirt',
    scenery: 'autumn', weather: 'leaves', sky: [0x6a9fd8, 0xf6dcb4], fog: 0xf0dcc0, sun: { color: 0xffd9a8, intensity: 2.7, dir: [-70, 70, 40] },
    hemi: [0xffe8c8, 0x6b5a30, 1.05],
    points: [[-35, -52], [25, -56], [78, -36], [92, 6], [66, 34], [80, 68], [40, 86], [4, 64], [-24, 86], [-66, 74], [-90, 36], [-80, -14], [-62, -42]],
    features: [{ type: 'whoops', at: 0.42, len: 16, amp: 0.22, period: 3.4 }],
  },
];

// ---------------------------------------------------------------------------
// How much each layout is stretched (measured: AI lap times on the original layouts)
const LAP_SCALE = { backyard: 1.2, dustbowl: 1.08, bedroom: 1.3, playroom: 1.2, kitchen: 1.35, garage: 1.12, rooftop: 1.12, bathroom: 1.21, saltflats: 1.12, autumn: 1.13 };

export class Track {
  constructor(def) {
    this.def = def;
    this.half = def.width / 2;
    this.wall = this.half + def.verge;
    // layouts are drawn small and scaled up so every lap is about 26 s (a 3-lap race ~75-85 s)
    const k = LAP_SCALE[def.id] ?? 1;
    const pts = def.points.map((p) => new THREE.Vector3(p[0] * k, p[2] || 0, p[1] * k));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const len = curve.getLength();
    const N = Math.round(len / 0.8);
    const sp = curve.getSpacedPoints(N);
    this.N = N;
    this.length = len;
    this.ds = len / N;
    this.x = new Float32Array(N);
    this.z = new Float32Array(N);
    this.h = new Float32Array(N);
    this.tx = new Float32Array(N);
    this.tz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.x[i] = sp[i].x;
      this.z[i] = sp[i].z;
      this.h[i] = Math.max(0, sp[i].y) + this._feature(i * this.ds);
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz);
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    this._res = { i: 0, f: 0, lat: 0, h: 0, dh: 0, s: 0, tx: 0, tz: 1 };
    this.puddles = def.features.filter((f) => f.type === 'puddle').map((f) => [f.at * len, f.at * len + f.len]);
  }

  /** Is arc length s inside a puddle zone? */
  inPuddle(s) {
    for (const [a, b] of this.puddles) if (s >= a && s <= b) return true;
    return false;
  }

  _feature(s) {
    let add = 0;
    for (const f of this.def.features) {
      const s0 = f.at * this.length;
      const t = (s - s0) / f.len;
      if (t < 0 || t >= 1) continue;
      if (f.type === 'kicker') add += f.h * Math.pow(t, 1.25);
      else if (f.type === 'whoops') add += f.amp * 0.5 * (1 - Math.cos(((s - s0) / f.period) * Math.PI * 2));
      else if (f.type === 'tabletop') {
        // up-ramp, flat top, down-ramp (landing)
        add += f.h * (t < 0.3 ? t / 0.3 : t > 0.7 ? (1 - t) / 0.3 : 1);
      }
    }
    return add;
  }

  /**
   * Project a world point onto the track centre line.
   * hint: last known sample index (-1 for a global search). y (optional) disambiguates stacked sections.
   */
  project(px, pz, hint = -1, y = null, win = 26) {
    const { N, x, z, h } = this;
    let best = 0, bd = Infinity, bf = 0;
    const from = hint < 0 ? 0 : hint - win;
    const to = hint < 0 ? N : hint + win;
    for (let k = from; k < to; k++) {
      const i = ((k % N) + N) % N, j = (i + 1) % N;
      const dx = x[j] - x[i], dz = z[j] - z[i];
      const l2 = dx * dx + dz * dz;
      let f = ((px - x[i]) * dx + (pz - z[i]) * dz) / l2;
      f = f < 0 ? 0 : f > 1 ? 1 : f;
      const qx = x[i] + dx * f - px, qz = z[i] + dz * f - pz;
      let d = qx * qx + qz * qz;
      if (y !== null) { const dy = (h[i] + (h[j] - h[i]) * f - y) * 4; d += dy * dy; }
      if (d < bd) { bd = d; best = i; bf = f; }
    }
    const i = best, j = (i + 1) % N;
    const r = this._res;
    const dx = x[j] - x[i], dz = z[j] - z[i];
    const l = Math.hypot(dx, dz);
    r.i = i; r.f = bf;
    r.tx = dx / l; r.tz = dz / l;
    const cx = x[i] + dx * bf, cz = z[i] + dz * bf;
    // right-hand vector = (-tz, tx)
    r.lat = (px - cx) * -r.tz + (pz - cz) * r.tx;
    r.h = h[i] + (h[j] - h[i]) * bf;
    r.dh = (h[j] - h[i]) / l; // climb per metre along the track direction
    r.s = (i + bf) * this.ds;
    return r;
  }

  /** Sample the track at arc length s with a lateral offset. */
  pointAt(s, lat = 0, out = {}) {
    const N = this.N;
    let u = (s / this.ds) % N;
    if (u < 0) u += N;
    const i = Math.floor(u), j = (i + 1) % N, f = u - i;
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * f;
    const tz = this.tz[i] + (this.tz[j] - this.tz[i]) * f;
    const l = Math.hypot(tx, tz);
    out.tx = tx / l; out.tz = tz / l;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * f - out.tz * lat;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * f + out.tx * lat;
    out.h = this.h[i] + (this.h[j] - this.h[i]) * f;
    out.yaw = Math.atan2(out.tx, out.tz);
    return out;
  }

  /** Curvature-ish measure: heading change (radians) between s and s+ahead. */
  turnAhead(s, ahead) {
    const a = this.pointAt(s), b = this.pointAt(s + ahead);
    let d = Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  gridSlot(k) {
    const row = Math.floor(k / 2), col = k % 2;
    const s = this.length - 5 - row * 5.5 - col * 2.5;
    return this.pointAt(s, col ? 2.6 : -2.6);
  }

  /** Debug: smallest distance between non-neighbouring parts of the track at similar height. */
  selfCheck() {
    const { N, x, z, h } = this;
    const skip = Math.ceil((this.wall * 2 + 10) / this.ds);
    let min = Infinity, at = null;
    for (let i = 0; i < N; i += 2) for (let j = i + skip; j < N - skip + i && j < N; j += 2) {
      if (Math.abs(h[i] - h[j]) > 2.5) continue;
      const d = Math.hypot(x[i] - x[j], z[i] - z[j]);
      if (d < min) { min = d; at = [i, j]; }
    }
    return { min, needed: this.wall * 2 + 1.5, at };
  }

  // -------------------------------------------------------------------------
  // Scene construction
  // -------------------------------------------------------------------------
  build() {
    const def = this.def;
    const group = new THREE.Group();
    const R = rng(def.id.length * 131 + 7);

    // Strip helper: two edges given as functions i -> [lat, y]
    const strip = (edgeA, edgeB, material, uSpan, vScale) => {
      const N = this.N;
      const pos = new Float32Array((N + 1) * 2 * 3);
      const uv = new Float32Array((N + 1) * 2 * 2);
      const idx = [];
      for (let k = 0; k <= N; k++) {
        const i = k % N;
        const rx = -this.tz[i], rz = this.tx[i];
        const [la, ya] = edgeA(i);
        const [lb, yb] = edgeB(i);
        pos.set([this.x[i] + rx * la, ya, this.z[i] + rz * la, this.x[i] + rx * lb, yb, this.z[i] + rz * lb], k * 6);
        const v = (k * this.ds) / vScale;
        uv.set([0, v, uSpan, v], k * 4);
        if (k < N) {
          const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
          idx.push(a, b, c, b, d, c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, material);
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const texMat = (name, extra = {}) => new THREE.MeshStandardMaterial({ map: TEX[name](), roughness: 0.92, metalness: 0, ...extra });

    const H = (i) => this.h[i];
    const half = this.half, wall = this.wall;
    const deckBottom = (i) => (this.h[i] > 1.4 ? this.h[i] - 0.7 : -0.1);

    // Road, verges, curbs
    // Stacked flat layers get a polygon offset so they never z-fight at a distance (or on low-precision mobile depth buffers)
    const layer = (n) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
    strip((i) => [-half, H(i) + 0.03], (i) => [half, H(i) + 0.03], texMat(def.road, layer(1)), def.width / 8, 8);
    const vm = texMat(def.vergeTex);
    strip((i) => [-wall - 1.2, H(i) + 0.02], (i) => [-half, H(i) + 0.02], vm, (def.verge + 1.2) / 6, 6);
    strip((i) => [half, H(i) + 0.02], (i) => [wall + 1.2, H(i) + 0.02], vm, (def.verge + 1.2) / 6, 6);
    if (def.curbs) {
      const cm = texMat('curb', { roughness: 0.6, ...layer(2) });
      strip((i) => [-half - 0.4, H(i) + 0.045], (i) => [-half + 0.5, H(i) + 0.045], cm, 1, 2.4);
      strip((i) => [half - 0.5, H(i) + 0.045], (i) => [half + 0.4, H(i) + 0.045], cm, 1, 2.4);
    }
    // Puddles: glossy water patches with wobbly edges
    for (const [a, b] of this.puddles) {
      const i0 = Math.floor(a / this.ds), i1 = Math.ceil(b / this.ds);
      const pos = [], idx = [];
      for (let k = i0; k <= i1; k++) {
        const i = k % this.N, u = (k - i0) / (i1 - i0);
        const taper = Math.sin(u * Math.PI) ** 0.5;
        const wl = (half - 0.6) * taper * (0.75 + 0.25 * Math.sin(k * 0.9)), wr = (half - 0.6) * taper * (0.75 + 0.25 * Math.cos(k * 0.7));
        const rx = -this.tz[i], rz = this.tx[i];
        pos.push(this.x[i] - rx * wl, this.h[i] + 0.06, this.z[i] - rz * wl, this.x[i] + rx * wr, this.h[i] + 0.06, this.z[i] + rz * wr);
        if (k < i1) { const o = (k - i0) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: def.puddleColor ?? 0x3b3326, roughness: 0.05, metalness: 0.5, transparent: true, opacity: def.puddleColor ? 0.7 : 0.88, ...layer(3) }));
      water.receiveShadow = true;
      group.add(water);
    }

    // Side skirts (embankments under ramps / bridge fascia) + deck underside
    const skirtTex = def.skirt || (def.road === 'dirt' ? 'dirt' : def.road === 'carpet' ? 'wood' : 'concrete');
    const sm = texMat(skirtTex, { side: THREE.DoubleSide });
    strip((i) => [-wall - 1.2, H(i) + 0.02], (i) => [-wall - 1.2, deckBottom(i)], sm, 1, 6);
    strip((i) => [wall + 1.2, H(i) + 0.02], (i) => [wall + 1.2, deckBottom(i)], sm, 1, 6);
    strip((i) => [wall + 1.2, deckBottom(i)], (i) => [-wall - 1.2, deckBottom(i)], sm, 4, 6);

    // Ground
    const groundTex = TEX[def.ground]().clone();
    groundTex.needsUpdate = true;
    groundTex.repeat.set(70, 70);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.06;
    ground.receiveShadow = true;
    if (!def.groundless) group.add(ground); // groundless: the scenery provides its own floor (rooftop)

    this._buildBarriers(group, R);
    this._buildPillars(group);
    if (!def.arena) this._buildStart(group); // derby arenas: no start line or lights
    this._buildSky(group);
    this._buildScenery(group, R);
    this._buildLights(group);
    this.group = group;
    return group;
  }

  _edgePlacements(lat, spacing) {
    // Walk along the offset edge, placing items every `spacing` of edge length.
    const out = [];
    let acc = spacing, px = null, pz = null;
    for (let i = 0; i < this.N; i++) {
      const x = this.x[i] - this.tz[i] * lat, z = this.z[i] + this.tx[i] * lat;
      if (px !== null) acc += Math.hypot(x - px, z - pz);
      px = x; pz = z;
      if (acc >= spacing) {
        acc = 0;
        out.push({ x, z, y: this.h[i], yaw: Math.atan2(this.tx[i], this.tz[i]) });
      }
    }
    return out;
  }

  _buildBarriers(group, R) {
    const type = this.def.barrier;
    const cfg = {
      tires: { geo: new THREE.CylinderGeometry(0.45, 0.45, 0.85, 14), spacing: 0.92, colors: [0x151515, 0x151515, 0xeeeeee, 0x151515, 0x151515, 0xd32f2f] },
      hay: { geo: new THREE.BoxGeometry(0.9, 0.85, 1.9), spacing: 2.0, colors: [0xd8b25a, 0xcfa84e, 0xe0bd6a] },
      concrete: { geo: new THREE.BoxGeometry(0.55, 1.0, 2.4), spacing: 2.45, colors: [0xb8b8b2, 0xa8a8a2, 0xd32f2f, 0xeeeeee] },
      foam: { geo: new THREE.BoxGeometry(0.8, 0.8, 1.5), spacing: 1.55, colors: [0xff4f9a, 0xffd23f, 0x3fd2ff, 0x7cff5a, 0xff8a3f] },
      pillows: { geo: new THREE.SphereGeometry(1, 14, 10).scale(0.75, 0.55, 1.25), h: 1.1, spacing: 2.2, colors: [0xf8bbd0, 0xbbdefb, 0xfff9c4, 0xc8e6c9, 0xe1bee7] },
      bricks: { geo: brickGeo(0.9, 0.9, 1.8), h: 0.9, spacing: 1.85, colors: [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047] },
      stones: { geo: new THREE.DodecahedronGeometry(0.7, 0), h: 1.0, spacing: 1.05, colors: [0x8d8a84, 0xa8a49c, 0x6f6b66, 0xbdb7ad], jitter: true },
      cans: { geo: new THREE.CylinderGeometry(0.5, 0.5, 1.25, 16), spacing: 1.05, colors: [0xd32f2f, 0xeeeeee, 0xb0bec5, 0xd32f2f, 0xffc107] },
      barrels: { geo: new THREE.CylinderGeometry(0.46, 0.46, 1.05, 16), spacing: 0.96, colors: [0x1565c0, 0xc62828, 0xf9a825, 0x2e7d32] },
      snowbank: { geo: new THREE.SphereGeometry(1, 12, 8).scale(0.85, 0.6, 1.45), h: 1.1, spacing: 2.3, colors: [0xffffff, 0xf0f6ff, 0xe4edf7] },
      buoys: { geo: new THREE.SphereGeometry(0.5, 14, 10), h: 1.0, spacing: 1.05, colors: [0xe53935, 0xffffff, 0xff9800, 0xffffff] },
      neon: { geo: new THREE.BoxGeometry(0.28, 0.5, 1.9), spacing: 2.0, colors: [0xff2bd6, 0x00e5ff, 0x7c4dff, 0x00ff9c], glow: true },
      barricade: { geo: new THREE.BoxGeometry(0.4, 0.95, 2.0), spacing: 2.05, colors: [0xff6d00, 0xffffff] },
      soap: { geo: new THREE.BoxGeometry(0.75, 0.5, 1.3), spacing: 1.4, colors: [0xf8bbd0, 0xb2ebf2, 0xfff59d, 0xc8e6c9, 0xd1c4e9] },
      cones: { geo: new THREE.ConeGeometry(0.45, 1.1, 14), spacing: 2.4, colors: [0xff6d00, 0xff6d00, 0xffffff] },
    }[type];
    // On the inside of tight corners the offset edge folds back across the road; drop any barrier
    // that would end up inside the drivable corridor (the physics walls are already correct there).
    const places = [...this._edgePlacements(-this.wall - 0.5, cfg.spacing), ...this._edgePlacements(this.wall + 0.5, cfg.spacing)]
      .filter((p) => Math.abs(this.project(p.x, p.z, -1, p.y).lat) >= this.wall + 0.3);
    this.barrierPlaces = places; // kept for tests
    // glowing barriers (neon) are unlit so they read as light sources at night
    const bMat = cfg.glow ? new THREE.MeshBasicMaterial({ toneMapped: false }) : new THREE.MeshStandardMaterial({ roughness: type === 'tires' ? 0.9 : 0.75 });
    const mesh = new THREE.InstancedMesh(cfg.geo, bMat, places.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    const hgt = cfg.h ?? cfg.geo.parameters.height;
    places.forEach((p, k) => {
      if (cfg.jitter) e.set(R() * 3, R() * 6, R() * 3);
      else e.set(0, p.yaw + (type === 'hay' || type === 'pillows' || type === 'snowbank' ? (R() - 0.5) * 0.15 : 0), 0);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(p.x, p.y + hgt / 2, p.z), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(k, m4);
      mesh.setColorAt(k, c.set(cfg.colors[k % cfg.colors.length]));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    // Tyre walls get a second, offset layer on top
    if (type === 'tires') {
      const top = new THREE.InstancedMesh(cfg.geo, mesh.material, places.length);
      places.forEach((p, k) => {
        m4.compose(new THREE.Vector3(p.x, p.y + hgt * 1.5, p.z), q.setFromEuler(e.set(0, p.yaw, 0)), new THREE.Vector3(1, 1, 1));
        top.setMatrixAt(k, m4);
        top.setColorAt(k, c.set(cfg.colors[(k + 3) % cfg.colors.length]));
      });
      top.castShadow = true;
      group.add(top);
    }
  }

  _buildPillars(group) {
    const places = [];
    for (let i = 0; i < this.N; i += Math.round(9 / this.ds)) {
      if (this.h[i] < 1.6) continue;
      for (const lat of [-this.half + 1, this.half - 1]) {
        const x = this.x[i] - this.tz[i] * lat, z = this.z[i] + this.tx[i] * lat;
        // keep clear of any low road below
        let clear = true;
        for (let j = 0; j < this.N; j += 2) {
          if (this.h[j] > 1) continue;
          if (Math.hypot(this.x[j] - x, this.z[j] - z) < this.wall + 2.5) { clear = false; break; }
        }
        if (clear) places.push({ x, z, h: this.h[i] - 0.7 });
      }
    }
    if (!places.length) return;
    const cols = this.def.pillarColors;
    const geo = cols ? new THREE.BoxGeometry(1.8, 1, 1.8) : new THREE.CylinderGeometry(0.7, 0.9, 1, 12);
    const mat = cols ? new THREE.MeshStandardMaterial({ roughness: 0.4 }) : new THREE.MeshStandardMaterial({ map: TEX.concrete(), roughness: 0.9 });
    const mesh = new THREE.InstancedMesh(geo, mat, places.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    places.forEach((p, k) => {
      m4.makeScale(1, p.h, 1).setPosition(p.x, p.h / 2, p.z);
      mesh.setMatrixAt(k, m4);
      if (cols) mesh.setColorAt(k, c.set(cols[k % cols.length]));
    });
    mesh.castShadow = true;
    group.add(mesh);
  }

  _buildStart(group) {
    const p = this.pointAt(0);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(this.def.width, 1.6), new THREE.MeshStandardMaterial({ map: TEX.checker(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    TEX.checker().repeat.set(1, 1);
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = p.yaw;
    line.position.set(p.x, p.h + 0.05, p.z);
    line.material.map = TEX.checker().clone();
    line.material.map.needsUpdate = true;
    line.material.map.repeat.set(this.def.width / 1.6, 1);
    line.receiveShadow = true;
    group.add(line);

    const gantry = new THREE.Group();
    const postM = new THREE.MeshStandardMaterial({ color: 0x333840, roughness: 0.5, metalness: 0.5 });
    const span = (this.wall + 0.6) * 2;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7, 0.5), postM);
      post.position.set((sx * span) / 2, 3.5, 0);
      post.castShadow = true;
      gantry.add(post);
    }
    const bannerTex = textTexture('TINY TRUCKS', { w: 1024, h: 128 });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 1.4, 0.3), [postM, postM, postM, postM, new THREE.MeshStandardMaterial({ map: bannerTex, emissive: 0x222222 }), new THREE.MeshStandardMaterial({ map: bannerTex, emissive: 0x222222 })]);
    banner.position.y = 7;
    banner.castShadow = true;
    gantry.add(banner);
    // Start lights: 5 lamps on each face, red one by one during the countdown, all green at GO
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.9, 0.36), postM);
    panel.position.y = 5.85;
    panel.castShadow = true;
    gantry.add(panel);
    this.startLamps = [];
    const lampGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.08, 18);
    lampGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0x000000, roughness: 0.3 });
      for (const face of [-1, 1]) {
        const lamp = new THREE.Mesh(lampGeo, mat);
        lamp.position.set(-1.44 + i * 0.72, 5.85, face * 0.2);
        gantry.add(lamp);
      }
      this.startLamps.push(mat);
    }
    gantry.position.set(p.x, p.h, p.z);
    gantry.rotation.y = p.yaw;
    group.add(gantry);
  }

  /** Start lights: 'off', a count of red lamps (0..5), or 'go' (all green). */
  setStartLights(state) {
    if (!this.startLamps || state === this._lampState) return;
    this._lampState = state;
    this.startLamps.forEach((m, i) => {
      const on = state === 'go' || (typeof state === 'number' && i < state);
      const col = state === 'go' ? 0x22ff55 : 0xff2222;
      m.color.set(on ? col : 0x220808);
      m.emissive.set(on ? col : 0x000000);
      m.emissiveIntensity = on ? 2.2 : 0;
    });
  }

  /** Per-frame scenery animation (drifting clouds). */
  update(dt) {
    if (this.clouds) this.clouds.rotation.y += dt * 0.004;
  }

  _buildSky(group) {
    const [top, bottom] = this.def.sky;
    const geo = new THREE.SphereGeometry(600, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float t = clamp(vP.y*1.6+0.1,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, t),1.0); }',
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    this.sky = sky;
    group.add(sky);
    if (this.def.night) this._buildStars(group);
    else if (!this.def.indoor) this._buildClouds(group);
  }

  _buildStars(group) {
    const R = rng(97), n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, el = 0.08 + Math.pow(R(), 0.7) * 1.45; // denser towards the horizon
      pos.set([Math.cos(a) * Math.cos(el) * 560, Math.sin(el) * 560, Math.sin(a) * Math.cos(el) * 560], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.stars.renderOrder = -1;
    group.add(this.stars);
  }

  _buildClouds(group) {
    const R = rng(this.def.id.length * 71 + 3);
    const storm = this.def.weather === 'storm';
    const puffs = [];
    const n = storm ? 26 : 16;
    for (let c = 0; c < n; c++) {
      const a = (c / n) * Math.PI * 2 + R() * 0.3, dist = 260 + R() * 200, y = 120 + R() * 70;
      const cx = Math.cos(a) * dist, cz = Math.sin(a) * dist;
      const blobs = 4 + Math.floor(R() * 4);
      for (let k = 0; k < blobs; k++) {
        const s = 14 + R() * 18;
        puffs.push({ x: cx + (k - blobs / 2) * s * 0.9 + R() * 8, y: y + R() * 8, z: cz + (R() - 0.5) * 20, sx: s * 1.3, sy: s * 0.6, sz: s });
      }
    }
    const shade = storm ? 0x4a525e : 0xffffff;
    const mat = new THREE.MeshLambertMaterial({ color: shade, emissive: storm ? 0x15181d : 0x6a7488, flatShading: true, fog: false });
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, puffs.length);
    const m4 = new THREE.Matrix4();
    puffs.forEach((p, k) => mesh.setMatrixAt(k, m4.compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(), new THREE.Vector3(p.sx, p.sy, p.sz))));
    this.clouds = new THREE.Group();
    this.clouds.add(mesh);
    group.add(this.clouds);
  }

  _buildLights(group) {
    const d = this.def;
    const hemi = new THREE.HemisphereLight(d.hemi[0], d.hemi[1], d.hemi[2]);
    group.add(hemi);
    this.hemi = hemi;
    this.hemiBase = d.hemi[2];
    const sun = new THREE.DirectionalLight(d.sun.color, d.sun.intensity);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 300;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.sunOffset = new THREE.Vector3(...d.sun.dir).normalize().multiplyScalar(120);
    group.add(sun, sun.target);
    this.sun = sun;
  }

  /** Is (x,z) clear of the track corridor by `margin`? */
  isClear(x, z, margin) {
    const lim = (this.wall + margin) ** 2;
    for (let i = 0; i < this.N; i += 2) {
      const dx = this.x[i] - x, dz = this.z[i] - z;
      if (dx * dx + dz * dz < lim) return false;
    }
    return true;
  }

  bounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.N; i++) {
      minX = Math.min(minX, this.x[i]); maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]); maxZ = Math.max(maxZ, this.z[i]);
    }
    return { minX, maxX, minZ, maxZ };
  }

  _scatter(R, count, margin, area, fn) {
    const b = this.bounds();
    let placed = 0;
    for (let tries = 0; tries < count * 12 && placed < count; tries++) {
      const x = b.minX - area + R() * (b.maxX - b.minX + area * 2);
      const z = b.minZ - area + R() * (b.maxZ - b.minZ + area * 2);
      if (!this.isClear(x, z, margin)) continue;
      fn(x, z, placed++);
    }
  }

  _instanced(group, geo, material, list, { cast = true } = {}) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    list.forEach((it, k) => {
      q.setFromEuler(new THREE.Euler(it.rx || 0, it.ry || 0, it.rz || 0));
      m4.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1));
      mesh.setMatrixAt(k, m4);
      if (it.color !== undefined) mesh.setColorAt(k, c.set(it.color));
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  _buildScenery(parent, R) {
    // all scenery lives in its own group (tests ray-cast against it and check it stays off the road)
    const group = new THREE.Group();
    parent.add(group);
    this.sceneryGroup = group;
    const kind = this.def.scenery;
    const b = this.bounds();
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

    if (SCENERY[kind]) {
      SCENERY[kind](this, group, R);
    } else if (kind === 'garden') {
      const trunks = [], leaves = [], bushes = [], flowers = [];
      this._scatter(R, 60, 6, 40, (x, z) => {
        const s = 0.8 + R() * 0.8;
        trunks.push({ x, y: 2 * s, z, s });
        const hue = 0.27 + R() * 0.06, lt = 0.25 + R() * 0.1;
        leaves.push({ x, y: 5.2 * s, z, s: s * (0.9 + R() * 0.3), ry: R() * 6, color: new THREE.Color().setHSL(hue, 0.5, lt) });
        for (let k = 0; k < 2; k++) {
          const a = R() * Math.PI * 2;
          leaves.push({ x: x + Math.cos(a) * 1.6 * s, y: (4.3 + R() * 1.2) * s, z: z + Math.sin(a) * 1.6 * s, s: s * (0.55 + R() * 0.2), ry: R() * 6, color: new THREE.Color().setHSL(hue, 0.5, lt + 0.05) });
        }
      });
      this._scatter(R, 90, 2, 30, (x, z) => bushes.push({ x, y: 0.5, z, s: 0.8 + R() * 1.2, color: new THREE.Color().setHSL(0.28 + R() * 0.05, 0.55, 0.22 + R() * 0.1) }));
      this._scatter(R, 220, 1.5, 25, (x, z) => flowers.push({ x, y: 0.25, z, s: 0.3 + R() * 0.25, color: [0xff5a7a, 0xffd23f, 0xffffff, 0xb07aff][Math.floor(R() * 4)] }));
      this._instanced(group, new THREE.CylinderGeometry(0.35, 0.5, 4, 8), std(0x6b4a2e), trunks);
      this._instanced(group, new THREE.IcosahedronGeometry(2.6, 0), std(0xffffff, { flatShading: true }), leaves);
      this._instanced(group, new THREE.IcosahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), bushes);
      this._instanced(group, new THREE.OctahedronGeometry(1, 0), std(0xffffff), flowers, { cast: false });
      // garden fence around everything
      const fence = [];
      const pad = 30;
      const W = b.maxX - b.minX + pad * 2, D = b.maxZ - b.minZ + pad * 2;
      for (let a = 0; a < W; a += 1.2) for (const zz of [b.minZ - pad, b.maxZ + pad]) fence.push({ x: b.minX - pad + a, y: 1.5, z: zz });
      for (let a = 0; a < D; a += 1.2) for (const xx of [b.minX - pad, b.maxX + pad]) fence.push({ x: xx, y: 1.5, z: b.minZ - pad + a, ry: Math.PI / 2 });
      this._instanced(group, new THREE.BoxGeometry(1.0, 3, 0.15), std(0xc8a27a), fence);
    } else if (kind === 'desert') {
      const rocks = [], mounds = [], flags = [], poles = [];
      this._scatter(R, 80, 3, 50, (x, z) => rocks.push({ x, y: 0.2, z, s: 0.6 + R() * 2.4, rx: R() * 3, ry: R() * 3, color: new THREE.Color().setHSL(0.07, 0.3, 0.3 + R() * 0.15) }));
      this._scatter(R, 30, 16, 60, (x, z) => mounds.push({ x, y: -0.5, z, sx: 6 + R() * 8, sy: 1.5 + R() * 2.5, sz: 6 + R() * 8, color: 0xc29a62 }));
      this._scatter(R, 30, 1.5, 6, (x, z) => {
        poles.push({ x, y: 1.6, z });
        flags.push({ x: x + 0.45, y: 2.9, z, color: [0xff3d3d, 0xffd23f, 0x3d8bff][Math.floor(R() * 3)] });
      });
      this._instanced(group, new THREE.DodecahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), rocks);
      this._instanced(group, new THREE.SphereGeometry(1, 16, 8), std(0xffffff), mounds);
      // saguaro cacti: trunk + two arms (elbow + upright)
      const trunks = [], arms = [], caps = [];
      this._scatter(R, 26, 4, 45, (x, z) => {
        const h = 4 + R() * 4, ry = R() * 6;
        trunks.push({ x, y: h / 2, z, sy: h });
        caps.push({ x, y: h, z });
        for (const side of [-1, 1]) {
          if (R() < 0.25) continue;
          const ay = h * (0.4 + R() * 0.25), ox = Math.cos(ry) * side, oz = Math.sin(ry) * side;
          arms.push({ x: x + ox * 0.7, y: ay, z: z + oz * 0.7, sy: 1.4, rz: Math.PI / 2, ry: -ry });
          arms.push({ x: x + ox * 1.35, y: ay + 1, z: z + oz * 1.35, sy: 2.2 });
          caps.push({ x: x + ox * 1.35, y: ay + 2.1, z: z + oz * 1.35, s: 0.85 });
        }
      });
      const cactus = std(0x4f7d3a, { flatShading: true });
      this._instanced(group, new THREE.CylinderGeometry(0.55, 0.6, 1, 8), cactus, trunks);
      this._instanced(group, new THREE.CylinderGeometry(0.38, 0.38, 1, 8), cactus, arms);
      this._instanced(group, new THREE.SphereGeometry(0.58, 8, 6), cactus, caps);
      // flat-topped mesas on the horizon
      const mesas = [];
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + R() * 0.4, d = 330 + R() * 90, w = 50 + R() * 70, h = 25 + R() * 35;
        mesas.push({ x: cx + Math.cos(a) * d, y: h / 2 - 2, z: cz + Math.sin(a) * d, sx: w, sy: h, sz: w * (0.5 + R() * 0.5), ry: R() * 3, color: new THREE.Color().setHSL(0.05 + R() * 0.03, 0.45, 0.42 + R() * 0.1) });
      }
      this._instanced(group, new THREE.CylinderGeometry(0.42, 0.5, 1, 7), std(0xffffff, { flatShading: true }), mesas, { cast: false });
      this._instanced(group, new THREE.CylinderGeometry(0.05, 0.05, 3.2, 5), std(0x333333), poles);
      this._instanced(group, new THREE.BoxGeometry(0.9, 0.55, 0.04), std(0xffffff), flags);
    } else if (kind === 'city') {
      const blds = [], lampPoles = [], lampHeads = [], cones = [];
      const ring = 70;
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        const rx = (b.maxX - b.minX) / 2 + ring + R() * 40, rz = (b.maxZ - b.minZ) / 2 + ring + R() * 40;
        const h = 20 + R() * 60;
        blds.push({ x: cx + Math.cos(a) * rx, y: h / 2, z: cz + Math.sin(a) * rz, sx: 14 + R() * 14, sy: h, sz: 14 + R() * 14, ry: R(), color: new THREE.Color().setHSL(0.6, 0.1, 0.2 + R() * 0.2) });
      }
      const winTex = this._windowTexture();
      const bm = new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: winTex, emissive: 0xffd9a0, emissiveIntensity: 0.6, roughness: 0.8 });
      this._instanced(group, new THREE.BoxGeometry(1, 1, 1), bm, blds, { cast: false });
      for (const p of this._edgePlacements(this.wall + 2.2, 24)) {
        if (p.y > 0.5) continue;
        lampPoles.push({ x: p.x, y: 3, z: p.z });
        lampHeads.push({ x: p.x, y: 6.1, z: p.z });
      }
      this._scatter(R, 50, 1.6, 8, (x, z) => cones.push({ x, y: 0.4, z, s: 1 }));
      this._instanced(group, new THREE.CylinderGeometry(0.1, 0.14, 6, 6), std(0x2a2d33, { metalness: 0.6 }), lampPoles);
      this._instanced(group, new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd88a, emissiveIntensity: 2 }), lampHeads, { cast: false });
      this._instanced(group, new THREE.ConeGeometry(0.35, 0.8, 10), std(0xff6d00), cones);
    } else if (kind === 'room') {
      // The track sits on the floor of a gigantic (to an RC car) living room.
      const { z0 } = roomShell(this, group, { color: 0xe8dcc6, extra: { z0: 46 } }); // room for the sofa behind the start straight
      // giant sofa along the back wall
      const sofa = new THREE.Group();
      const fabric = std(0x5b6f8a, { roughness: 1 });
      const sb = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fabric); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; sofa.add(m); };
      sb(80, 12, 30, 0, 6, 0); sb(80, 22, 8, 0, 17, -11); sb(10, 18, 30, -45, 9, 0); sb(10, 18, 30, 45, 9, 0);
      sb(38, 5, 24, -19, 14.5, 2); sb(38, 5, 24, 19, 14.5, 2);
      sofa.position.set(cx, 0, z0 + 17);
      group.add(sofa);
      // props: soda cans, book stacks, toy blocks
      const cans = [], books = [], blocks = [];
      this._scatter(R, 10, 5, 10, (x, z) => cans.push({ x, y: 3, z, color: [0xd32f2f, 0x1e88e5, 0x43a047][Math.floor(R() * 3)] }));
      // book stacks are up to ~9 x 12 and turned, so they need more clearance than their centre
      this._scatter(R, 14, 8.5, 10, (x, z) => {
        let y = 0;
        const n = 2 + Math.floor(R() * 4);
        const ry = R() * 3;
        for (let k = 0; k < n; k++) {
          const th = 0.9 + R() * 0.6;
          books.push({ x: x + (R() - 0.5), y: y + th / 2, z: z + (R() - 0.5), sx: 7 + R() * 2, sy: th, sz: 10 + R() * 2, ry: ry + (R() - 0.5) * 0.4, color: new THREE.Color().setHSL(R(), 0.55, 0.45) });
          y += th;
        }
      });
      this._scatter(R, 40, 3, 15, (x, z) => blocks.push({ x, y: 1.2, z, s: 2.4, ry: R() * 3, color: [0xff4f4f, 0xffd23f, 0x3f8cff, 0x5adf5a][Math.floor(R() * 4)] }));
      this._instanced(group, new THREE.CylinderGeometry(2.2, 2.2, 6, 20), std(0xffffff, { metalness: 0.7, roughness: 0.3 }), cans);
      this._instanced(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff), books);
      this._instanced(group, new THREE.BoxGeometry(1, 1, 1), std(0xffffff, { roughness: 0.5 }), blocks);
      // a big rug in the middle
      const rugT = TEX.rug().clone(); rugT.needsUpdate = true; rugT.repeat.set(1, 1); rugT.wrapS = rugT.wrapT = THREE.ClampToEdgeWrapping;
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshStandardMaterial({ map: rugT, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      rug.rotation.x = -Math.PI / 2; rug.position.set(cx + 5, -0.04, cz + 5); rug.receiveShadow = true;
      group.add(rug);
    }

    // Driver's stand: a raised platform outside the track, overlooking it (RC-style camera spot).
    // pick the first spot near the start that is clear of every part of the track
    let p0 = null;
    for (const u of [0.02, 0.06, 0.97, 0.1, 0.5]) {
      for (const lat of [-(this.wall + 9), this.wall + 9]) {
        const c = this.pointAt(this.length * u, lat);
        if (this.isClear(c.x, c.z, 6)) { p0 = c; break; }
      }
      if (p0) break;
    }
    p0 = p0 || this.pointAt(this.length * 0.02, -(this.wall + 9));
    const stand = new THREE.Group();
    const standM = std(0x7a7f88, { metalness: 0.4 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 5), standM);
    deck.position.y = 5; deck.castShadow = true;
    stand.add(deck);
    for (const [lx, lz] of [[-4.5, -2], [4.5, -2], [-4.5, 2], [4.5, 2]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5, 0.3), standM);
      leg.position.set(lx, 2.5, lz); leg.castShadow = true;
      stand.add(leg);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(10, 0.15, 0.15), std(0xffcc00));
    rail.position.set(0, 6.2, 2.4);
    stand.add(rail);
    stand.position.set(p0.x, 0, p0.z);
    stand.rotation.y = p0.yaw + Math.PI / 2;
    group.add(stand);
    this.standCam = new THREE.Vector3(p0.x, 8.5, p0.z);
    if (!this.def.indoor && this.def.weather !== 'storm' && !this.def.arena) this._buildPits(group, R, p0);
  }

  /** Pit area next to the driver's stand: team gazebos with tables, a tyre stack. */
  _buildPits(group, R, p0) {
    const fx = Math.sin(p0.yaw), fz = Math.cos(p0.yaw);     // along the track
    const ox = -Math.cos(p0.yaw), oz = Math.sin(p0.yaw);    // track's right-hand direction
    const away = Math.sign(this.project(p0.x, p0.z, -1).lat) || 1; // the stand's side; tents go further out
    const legs = [], roofs = [], tables = [], tyres = [];
    const teamCols = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047];
    let placed = 0;
    for (let k = -3; k <= 3 && placed < 4; k++) {
      if (k === 0) continue; // the stand itself
      const x = p0.x + fx * k * 9 + ox * away * 3, z = p0.z + fz * k * 9 + oz * away * 3;
      if (!this.isClear(x, z, 4)) continue;
      const col = teamCols[placed++ % teamCols.length];
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) legs.push({ x: x + a * 2.6, y: 1.6, z: z + b * 2.6 });
      roofs.push({ x, y: 3.6, z, ry: Math.PI / 4, color: col });
      tables.push({ x, y: 1.0, z, ry: p0.yaw, color: 0xd7ccc8 });
      if (R() < 0.7) for (let t = 0; t < 3; t++) tyres.push({ x: x + 3.8, y: 0.25 + t * 0.5, z: z + 1, rx: Math.PI / 2 });
    }
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    this._instanced(group, new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6), std(0xbfc4ca, { metalness: 0.6 }), legs);
    this._instanced(group, new THREE.ConeGeometry(4.1, 1.3, 4), std(0xffffff, { side: THREE.DoubleSide }), roofs);
    this._instanced(group, new THREE.BoxGeometry(3, 0.12, 1.2), std(0xffffff), tables);
    this._instanced(group, new THREE.TorusGeometry(0.5, 0.22, 8, 16), std(0x1a1a1a, { roughness: 0.95 }), tyres);
  }

  _windowTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#20242c'; g.fillRect(0, 0, 64, 128);
    const r = rng(42);
    for (let y = 4; y < 128; y += 10) for (let x = 4; x < 64; x += 10) {
      g.fillStyle = r() > 0.55 ? `rgba(255,${200 + r() * 40},${120 + r() * 60},${0.6 + r() * 0.4})` : '#2c3440';
      g.fillRect(x, y, 6, 6);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
}
