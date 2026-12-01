import * as THREE from 'three';

// Procedural canvas textures — no external assets needed.

export function rng(seed) {
  // mulberry32
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map();

function canvasTex(key, size, draw, repeat = true) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size, rng(key.length * 9973 + size));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

function noise(g, s, r, base, spread, count, size = 2) {
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < count; i++) {
    const v = (r() - 0.5) * spread;
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v)})`;
    const w = size * (0.5 + r());
    g.fillRect(r() * s, r() * s, w, w);
  }
}

function blotches(g, s, r, color, count, minR, maxR) {
  for (let i = 0; i < count; i++) {
    const x = r() * s, y = r() * s, rad = minR + r() * (maxR - minR);
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    // draw wrapped so it tiles
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) g.fillRect(x - rad + ox, y - rad + oy, rad * 2, rad * 2);
  }
}

export const TEX = {
  asphalt: () => canvasTex('asphalt', 512, (g, s, r) => {
    noise(g, s, r, '#3b3d42', 0.25, 26000, 2);
    blotches(g, s, r, 'rgba(0,0,0,0.12)', 18, 20, 70);
  }),
  dirt: () => canvasTex('dirt', 512, (g, s, r) => {
    noise(g, s, r, '#8a6440', 0.3, 22000, 3);
    blotches(g, s, r, 'rgba(60,35,15,0.25)', 30, 15, 60);
    blotches(g, s, r, 'rgba(200,160,110,0.18)', 20, 10, 40);
    // tyre ruts
    g.strokeStyle = 'rgba(50,30,15,0.18)'; g.lineWidth = 14;
    for (const x of [s * 0.3, s * 0.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }),
  carpet: () => canvasTex('carpet', 512, (g, s, r) => {
    noise(g, s, r, '#3c5a86', 0.22, 60000, 1.5);
    blotches(g, s, r, 'rgba(0,0,0,0.08)', 14, 30, 80);
  }),
  grass: () => canvasTex('grass', 512, (g, s, r) => {
    noise(g, s, r, '#4d8a35', 0.28, 40000, 2);
    blotches(g, s, r, 'rgba(30,70,20,0.25)', 25, 20, 80);
    blotches(g, s, r, 'rgba(150,190,80,0.15)', 20, 15, 60);
  }),
  sand: () => canvasTex('sand', 512, (g, s, r) => {
    noise(g, s, r, '#c9a66b', 0.22, 30000, 2);
    blotches(g, s, r, 'rgba(120,80,40,0.15)', 25, 20, 70);
  }),
  gravel: () => canvasTex('gravel', 256, (g, s, r) => {
    noise(g, s, r, '#9a8f80', 0.4, 9000, 4);
  }),
  concrete: () => canvasTex('concrete', 512, (g, s, r) => {
    noise(g, s, r, '#8c8c88', 0.18, 25000, 2);
    blotches(g, s, r, 'rgba(0,0,0,0.08)', 20, 20, 90);
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
    g.strokeRect(0, 0, s, s);
  }),
  wood: () => canvasTex('wood', 512, (g, s, r) => {
    const plankH = s / 8;
    for (let i = 0; i < 8; i++) {
      const l = 40 + r() * 18;
      g.fillStyle = `hsl(28, 45%, ${l}%)`;
      g.fillRect(0, i * plankH, s, plankH);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(60,30,10,${0.05 + r() * 0.1})`;
        g.lineWidth = 1;
        g.beginPath();
        const y = i * plankH + r() * plankH;
        g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + r() * 6 - 3, s * 0.6, y + r() * 6 - 3, s, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(0, i * plankH, s, 2);
      g.fillRect(((i * 0.37) % 1) * s, i * plankH, 2, plankH);
    }
  }),
  rug: () => canvasTex('rug', 256, (g, s, r) => {
    noise(g, s, r, '#a3423a', 0.2, 12000, 2);
    g.strokeStyle = 'rgba(255,220,150,0.5)'; g.lineWidth = 6;
    g.strokeRect(20, 20, s - 40, s - 40);
  }),
  // ---- indoor / scale-world surfaces ----
  sandrug: () => canvasTex('sandrug', 512, (g, s, r) => {
    noise(g, s, r, '#c8ad84', 0.18, 70000, 1.5);
    blotches(g, s, r, 'rgba(90,60,30,0.08)', 16, 30, 90);
  }),
  savanna: () => canvasTex('savanna', 512, (g, s, r) => {
    // golden shag rug: lots of short fibre strokes
    g.fillStyle = '#b8902f'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const x = r() * s, y = r() * s, l = 3 + r() * 7, a = r() * Math.PI * 2;
      g.strokeStyle = `hsla(${38 + r() * 12}, ${55 + r() * 20}%, ${35 + r() * 30}%, 0.8)`;
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }),
  foam: () => canvasTex('foam', 512, (g, s, r) => {
    noise(g, s, r, '#3f9a4a', 0.12, 30000, 1.5);
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 3;
    g.strokeRect(0, 0, s, s); // mat seams
    blotches(g, s, r, 'rgba(255,255,255,0.05)', 10, 40, 100);
  }),
  playmat: () => canvasTex('playmat', 512, (g, s, r) => {
    // interlocking foam puzzle tiles in 4 colours
    const cols = ['#e94b4b', '#f2c230', '#3d8ee0', '#4cbf5a'];
    const n = 2, t = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = cols[(x + y * 2) % 4];
      g.fillRect(x * t, y * t, t, t);
    }
    // jigsaw knobs: a circle of the neighbour's colour on each shared edge
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = cols[(x + y * 2) % 4];
      g.beginPath(); g.arc((x + 1) * t, y * t + t / 2, t * 0.12, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x * t + t / 2, (y + 1) * t, t * 0.12, 0, Math.PI * 2); g.fill();
    }
    noise(g, s, r, 'rgba(0,0,0,0)', 0.1, 20000, 1.5);
    g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 2;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, s); g.moveTo(0, i * t); g.lineTo(s, i * t); g.stroke(); }
  }),
  mud: () => canvasTex('mud', 512, (g, s, r) => {
    noise(g, s, r, '#4a3020', 0.3, 26000, 3);
    blotches(g, s, r, 'rgba(25,14,6,0.4)', 30, 20, 70);
    blotches(g, s, r, 'rgba(140,110,80,0.18)', 18, 6, 22); // wet sheen
    g.strokeStyle = 'rgba(20,10,4,0.35)'; g.lineWidth = 16;
    for (const x of [s * 0.28, s * 0.72]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }),
  soil: () => canvasTex('soil', 512, (g, s, r) => {
    noise(g, s, r, '#3a2a1c', 0.3, 30000, 2.5);
    for (let i = 0; i < 260; i++) { // perlite / pebble specks
      g.fillStyle = r() > 0.5 ? 'rgba(235,235,225,0.8)' : 'rgba(120,100,80,0.8)';
      g.beginPath(); g.arc(r() * s, r() * s, 1 + r() * 3, 0, Math.PI * 2); g.fill();
    }
  }),
  terracotta: () => canvasTex('terracotta', 256, (g, s, r) => {
    noise(g, s, r, '#b85c38', 0.18, 12000, 2);
    blotches(g, s, r, 'rgba(255,230,200,0.12)', 10, 20, 60);
  }),
  linoleum: () => canvasTex('linoleum', 512, (g, s, r) => {
    noise(g, s, r, '#d9d6cc', 0.1, 40000, 1.5);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '80,80,90' : '170,140,110'},0.35)`; g.fillRect(r() * s, r() * s, 2 + r() * 3, 2 + r() * 3); }
  }),
  tiles: () => canvasTex('tiles', 256, (g, s) => {
    const n = 2, t = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.fillStyle = (x + y) % 2 ? '#2b2d33' : '#ecebe4'; g.fillRect(x * t, y * t, t, t); }
    g.strokeStyle = '#9a978d'; g.lineWidth = 4;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, s); g.moveTo(0, i * t); g.lineTo(s, i * t); g.stroke(); }
  }),
  garagefloor: () => canvasTex('garagefloor', 512, (g, s, r) => {
    // grey epoxy floor with oil stains and a painted lane line
    noise(g, s, r, '#7d8590', 0.12, 40000, 1.5);
    blotches(g, s, r, 'rgba(20,18,15,0.35)', 8, 18, 55);
    blotches(g, s, r, 'rgba(255,255,255,0.06)', 12, 30, 90);
    g.fillStyle = 'rgba(255,204,0,0.55)';
    for (let y = 0; y < s; y += 64) g.fillRect(s / 2 - 4, y, 8, 34);
  }),
  snow: () => canvasTex('snow', 512, (g, s, r) => {
    // packed, rutted snow
    // darker, icy blue-grey so the racing line stands out against the fresh snow around it
    noise(g, s, r, '#a9bccf', 0.14, 30000, 2);
    blotches(g, s, r, 'rgba(90,115,145,0.22)', 22, 15, 60);
    blotches(g, s, r, 'rgba(255,255,255,0.18)', 16, 10, 40);
    g.strokeStyle = 'rgba(80,100,128,0.4)'; g.lineWidth = 12;
    for (const x of [s * 0.3, s * 0.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }),
  snowfield: () => canvasTex('snowfield', 512, (g, s, r) => {
    noise(g, s, r, '#f4f7fb', 0.08, 25000, 2.5);
    blotches(g, s, r, 'rgba(170,190,215,0.16)', 26, 25, 90);
    for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(r() * s, r() * s, 1.5, 1.5); }
  }),
  sandpack: () => canvasTex('sandpack', 512, (g, s, r) => {
    // damp, packed sand with tyre ruts and ripples
    noise(g, s, r, '#b8925a', 0.22, 30000, 2.5);
    blotches(g, s, r, 'rgba(90,60,25,0.2)', 24, 18, 60);
    g.strokeStyle = 'rgba(120,85,40,0.18)'; g.lineWidth = 3;
    for (let y = 8; y < s; y += 22) { g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= s; x += 32) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 4); g.stroke(); }
    g.strokeStyle = 'rgba(80,55,25,0.25)'; g.lineWidth = 14;
    for (const x of [s * 0.3, s * 0.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }),
  bathtiles: () => canvasTex('bathtiles', 256, (g, s, r) => {
    // small glazed tiles, white with the odd pale-blue one, light grout
    const n = 4, t = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = r() < 0.2 ? '#cfe8f2' : '#f4f8fa';
      g.fillRect(x * t, y * t, t, t);
    }
    g.strokeStyle = '#a9bfc8'; g.lineWidth = 3;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, s); g.moveTo(0, i * t); g.lineTo(s, i * t); g.stroke(); }
    blotches(g, s, r, 'rgba(255,255,255,0.25)', 8, 10, 30); // glaze highlights
  }),
  bathmat: () => canvasTex('bathmat', 256, (g, s, r) => {
    noise(g, s, r, '#7fb8d8', 0.22, 20000, 2.5); // fluffy pile
    blotches(g, s, r, 'rgba(255,255,255,0.12)', 14, 10, 40);
  }),
  saltroad: () => canvasTex('saltroad', 512, (g, s, r) => {
    // compacted salt racing line: off-white with tyre-polished lanes
    noise(g, s, r, '#dcd8cf', 0.1, 30000, 2);
    g.strokeStyle = 'rgba(120,115,105,0.25)'; g.lineWidth = 18;
    for (const x of [s * 0.3, s * 0.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  }),
  salt: () => canvasTex('salt', 512, (g, s, r) => {
    // dazzling white crust with hexagonal cracks
    noise(g, s, r, '#f3f1ea', 0.06, 20000, 2);
    g.strokeStyle = 'rgba(150,145,130,0.35)'; g.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      const cx = r() * s, cy = r() * s, rad = 18 + r() * 26;
      g.beginPath();
      for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2 + r() * 0.3; const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad; k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke();
    }
  }),
  shopfloor: () => canvasTex('shopfloor', 512, (g, s, r) => {
    // polished grey concrete with soft reflections
    noise(g, s, r, '#9aa1a8', 0.08, 30000, 2);
    blotches(g, s, r, 'rgba(255,255,255,0.12)', 14, 40, 110);
    g.strokeStyle = 'rgba(60,65,70,0.3)'; g.lineWidth = 2; g.strokeRect(0, 0, s, s);
  }),
  leaves: () => canvasTex('leaves', 512, (g, s, r) => {
    // grass covered in fallen leaves
    noise(g, s, r, '#5d6b2f', 0.2, 20000, 2);
    const cols = ['#c8501e', '#e08a1e', '#b23a12', '#e3b23c', '#8a3a12'];
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      g.save(); g.translate(r() * s, r() * s); g.rotate(r() * 6);
      g.beginPath(); g.ellipse(0, 0, 5 + r() * 4, 2.5 + r() * 2, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }),
  curb: () => canvasTex('curb', 64, (g, s) => {
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#d32f2f'; g.fillRect(0, 0, s, s / 2);
  }),
  checker: () => canvasTex('checker', 128, (g, s) => {
    const n = 8;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5';
      g.fillRect((x * s) / n, (y * s) / n, s / n, s / n);
    }
  }),
};

export function textTexture(text, { w = 512, h = 128, bg = '#111', fg = '#ffcc00', font = 'bold italic 80px Trebuchet MS' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
