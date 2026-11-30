import * as THREE from 'three';
import { VEHICLES, buildVehicle, vehicleStats } from './vehicles.js';
import { TRACKS, Track } from './tracks.js';
import { Car, collideCars } from './physics.js';
import { AIDriver } from './ai.js';
import { Input } from './input.js';
import { Particles, Sound, Rain } from './effects.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (t) => {
  if (t == null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
};
const store = {
  get(k, d) { try { const v = localStorage.getItem('tinytrucks.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tinytrucks.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 1500);
const input = new Input();
const sound = new Sound();
const particles = new Particles(scene);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
const AI_NAMES = ['Zippy', 'Turbo Tess', 'Mudflap', 'Sparky', 'Nitro Nan', 'Bolt', 'Gizmo', 'Rascal'];
const AI_COLORS = [0xff1744, 0x2979ff, 0x00e676, 0xffea00, 0xd500f9, 0x00e5ff, 0xff9100, 0xf5f5f5];
const CAM_MODES = ['Chase', 'Far chase', 'Bumper', "Driver's stand"];

const S = {
  mode: 'menu',
  carIdx: store.get('car', 0),
  trackIdx: store.get('track', 0),
  laps: 3, aiCount: 5, difficulty: 0.95,
  track: null, trackGroup: null,
  cars: [], ais: [], player: null,
  raceTime: 0, countdown: 0, camMode: store.get('cam', 0),
  finishOrder: [], resultsTimer: -1,
  shake: 0, orbit: 0,
};
S.carIdx = clamp(S.carIdx, 0, VEHICLES.length - 1);
S.trackIdx = clamp(S.trackIdx, 0, TRACKS.length - 1);

function loadTrack(idx) {
  if (S.trackGroup) {
    scene.remove(S.trackGroup);
    S.trackGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  S.track = new Track(TRACKS[idx]);
  S.trackGroup = S.track.build();
  scene.add(S.trackGroup);
  const indoor = !!TRACKS[idx].indoor;
  // weather
  if (S.rain) { S.rain.dispose(); S.rain = null; }
  if (TRACKS[idx].weather === 'storm') { S.rain = new Rain(scene); S.flashIn = 4 + Math.random() * 6; }
  sound.rain(0);
  scene.fog = new THREE.Fog(TRACKS[idx].fog, indoor ? 150 : 110, indoor ? 420 : 520);
  scene.background = new THREE.Color(TRACKS[idx].fog);
  particles.clear();
  buildMinimap();
}

function clearCars() {
  for (const c of S.cars) scene.remove(c.model.root);
  S.cars = [];
  S.ais = [];
  S.player = null;
}

/** Menu showcase: just the selected car on the grid. */
function setupShowcase() {
  clearCars();
  const spec = VEHICLES[S.carIdx];
  const car = new Car(spec, S.track, buildVehicle(spec), { name: 'You', isPlayer: true });
  scene.add(car.model.root);
  car.placeAt(S.track.pointAt(S.track.length - 6, 0));
  S.cars = [car];
  S.player = car;
}

function setupRace() {
  clearCars();
  S.finishOrder = [];
  S.raceTime = 0;
  S.resultsTimer = -1;
  particles.clear();
  const n = S.aiCount;
  // Opponents: a varied mix of vehicles
  const pool = [];
  while (pool.length < n) {
    const shuffled = [...VEHICLES.keys()].sort(() => Math.random() - 0.5);
    pool.push(...shuffled);
  }
  for (let k = 0; k < n; k++) {
    const spec = VEHICLES[pool[k]];
    const color = AI_COLORS[k % AI_COLORS.length];
    const car = new Car(spec, S.track, buildVehicle(spec, color), { name: AI_NAMES[k % AI_NAMES.length], speedMul: 1 });
    car.color = color;
    S.cars.push(car);
    const skill = S.difficulty * (0.93 + Math.random() * 0.1);
    S.ais.push(new AIDriver(car, S.track, skill, (k + 0.5) / n));
  }
  const pSpec = VEHICLES[S.carIdx];
  const player = new Car(pSpec, S.track, buildVehicle(pSpec), { name: 'You', isPlayer: true });
  player.color = pSpec.color;
  S.cars.push(player);
  S.player = player;
  S.cars.forEach((c, k) => {
    c.placeAt(S.track.gridSlot(k));
    c.lapsDone = 0;
    scene.add(c.model.root);
  });
  S.bestKey = `best.${TRACKS[S.trackIdx].id}.${pSpec.id}`;
  S.best = store.get(S.bestKey, null);
  S.camYaw = player.yaw;
  camera.position.set(player.pos.x - Math.sin(player.yaw) * 8, player.pos.y + 4, player.pos.z - Math.cos(player.yaw) * 8);
}

const isTouch = matchMedia('(pointer: coarse)').matches;
// Running inside the Android app (Capacitor)? The native side already handles fullscreen + landscape.
const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null;

function pauseGame() {
  if (S.mode !== 'race' && S.mode !== 'countdown') return;
  S.pausedFrom = S.mode;
  S.mode = 'paused';
  sound.silence();
  showScreen('pause');
}

/** Phones: go fullscreen (hides browser bars) and lock landscape. Must run inside a user gesture. */
async function enterMobileRaceView() {
  if (!isTouch || native) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch { /* not allowed (e.g. started from a gamepad, or iOS) — portrait fallback below */ }
  setTimeout(() => { if (innerHeight > innerWidth) toast('↻ Rotate your phone for a wider view', 2.5); }, 600);
}

function startRace() {
  sound.init();
  enterMobileRaceView();
  store.set('car', S.carIdx);
  store.set('track', S.trackIdx);
  S.laps = +$('opt-laps').value;
  S.aiCount = +$('opt-ai').value;
  S.difficulty = +$('opt-diff').value;
  if (S.loadedTrack !== S.trackIdx) { loadTrack(S.trackIdx); S.loadedTrack = S.trackIdx; }
  setupRace();
  S.mode = 'countdown';
  S.countdown = 3.999;
  S.lastBeep = 4;
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('hud-of').textContent = '/' + S.cars.length;
  $('touch').classList.toggle('hidden', !matchMedia('(pointer: coarse)').matches);
}

function goMenu() {
  S.mode = 'menu';
  try { screen.orientation.unlock(); } catch { /* unsupported */ }
  sound.silence();
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  $('countdown').classList.add('hidden');
  if (S.loadedTrack !== S.trackIdx) { loadTrack(S.trackIdx); S.loadedTrack = S.trackIdx; }
  setupShowcase();
  showScreen('menu');
  refreshMenu();
}

function showScreen(id) {
  for (const s of ['menu', 'pause', 'results']) $(s).classList.toggle('hidden', s !== id);
  S.overlayFocus = 0;
  updateOverlayFocus();
}

let toastT = 0;
function toast(text, time = 1.6) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  toastT = time;
}

// ---------------------------------------------------------------------------
// Race logic
// ---------------------------------------------------------------------------
const STEP = 1 / 120;
let acc = 0;

function updateRace(dt) {
  const racing = S.mode === 'race';
  const p = S.player;
  if (racing) S.raceTime += dt;

  // Controls
  if (racing && !p.finished) {
    p.controls.steer = input.steer;
    p.controls.throttle = input.throttle;
    p.controls.brake = input.brake;
    p.controls.handbrake = input.handbrake;
  } else if (!p.finished) {
    p.controls.steer = 0; p.controls.throttle = 0; p.controls.brake = 0; p.controls.handbrake = true;
  }
  for (const ai of S.ais) {
    if (racing) ai.update(dt, S.cars, p);
    else Object.assign(ai.car.controls, { steer: 0, throttle: 0, brake: 0, handbrake: true });
  }

  // Physics at a fixed rate
  acc += dt;
  while (acc >= STEP) {
    for (const c of S.cars) c.step(STEP);
    collideCars(S.cars, (a, b, str) => {
      if (a === p || b === p) { sound.hit(str); input.rumble(Math.min(1, str / 12), 120); S.shake = Math.max(S.shake, str * 0.02); }
    });
    acc -= STEP;
  }

  // Car events, effects, laps
  for (const c of S.cars) {
    for (const e of c.events) {
      if (e.type === 'hit' && c === p) { sound.hit(e.strength); input.rumble(Math.min(1, e.strength / 14), 140); S.shake = Math.max(S.shake, e.strength * 0.025); }
      if (e.type === 'land') {
        if (c === p) { sound.hit(e.strength * 0.6); input.rumble(Math.min(1, e.strength / 16), 100); S.shake = Math.max(S.shake, e.strength * 0.012); }
        burst(c, 14);
      }
    }
    c.events.length = 0;
    emitEffects(c, dt);
    c.syncModel(dt);

    if (racing && c.lap > c.lapsDone) {
      c.lapsDone = c.lap;
      const lapTime = S.raceTime - c.lapStart;
      c.lapStart = S.raceTime;
      c.lapTimes.push(lapTime);
      if (c.bestLap == null || lapTime < c.bestLap) c.bestLap = lapTime;
      if (c === p && !c.finished) {
        if (S.best == null || lapTime < S.best) {
          S.best = lapTime;
          store.set(S.bestKey, lapTime);
          if (c.lapsDone < S.laps) toast('BEST LAP  ' + fmt(lapTime));
        }
        if (c.lapsDone === S.laps - 1) setTimeout(() => toast('FINAL LAP'), c.lapsDone && S.best === lapTime ? 1200 : 0);
      }
      if (c.lapsDone >= S.laps && !c.finished) {
        c.finished = true;
        c.finishTime = S.raceTime;
        S.finishOrder.push(c);
        if (c === p) {
          const pos = S.finishOrder.length;
          toast(pos === 1 ? '🏆 YOU WIN!' : `FINISHED ${ordinal(pos)}`, 3);
          sound.beep(880, 0.4);
          // the AI takes the wheel for the cool-down lap
          S.ais.push(new AIDriver(p, S.track, 0.7, 0.5));
          S.resultsTimer = 4;
        }
      }
    }
  }

  if (S.resultsTimer > 0) {
    S.resultsTimer -= dt;
    if (S.resultsTimer <= 0 || S.cars.every((c) => c.finished)) { S.resultsTimer = -1; showResults(); }
  }
}

function standings() {
  const fin = S.finishOrder;
  const rest = S.cars.filter((c) => !c.finished).sort((a, b) => b.progress - a.progress);
  return [...fin, ...rest];
}

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

function showResults() {
  S.mode = 'results';
  sound.silence();
  const rows = standings().map((c, i) => `
    <tr class="${c === S.player ? 'you' : ''}">
      <td>${ordinal(i + 1)}</td><td>${c.name}</td><td>${c.spec.name}</td>
      <td>${c.finished ? fmt(c.finishTime) : 'DNF'}</td><td>${fmt(c.bestLap)}</td>
    </tr>`).join('');
  $('results-table').innerHTML = `<tr><th>Pos</th><th>Driver</th><th>Vehicle</th><th>Time</th><th>Best lap</th></tr>${rows}`;
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  showScreen('results');
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
const DUST = {
  dirt: new THREE.Color(0.55, 0.4, 0.25), sand: new THREE.Color(0.8, 0.68, 0.48), grass: new THREE.Color(0.42, 0.5, 0.28),
  concrete: new THREE.Color(0.7, 0.7, 0.68), wood: new THREE.Color(0.75, 0.65, 0.5), smoke: new THREE.Color(0.85, 0.85, 0.85),
  savanna: new THREE.Color(0.85, 0.7, 0.4), playmat: new THREE.Color(0.9, 0.85, 0.75), soil: new THREE.Color(0.3, 0.22, 0.15),
  tiles: new THREE.Color(0.9, 0.9, 0.88), mud: new THREE.Color(0.33, 0.22, 0.13), splash: new THREE.Color(0.62, 0.6, 0.55),
};
function surfaceColor(c) {
  const def = S.track.def;
  if (c.surface === 'verge') return DUST[def.vergeTex] || DUST.concrete;
  if (c.surface === 'dirt') return DUST.dirt;
  if (c.surface === 'mud') return DUST.mud;
  if (c.surface === 'puddle') return DUST.splash;
  return null;
}
function emitEffects(c, dt) {
  if (!c.grounded) return;
  const sp = c.speed;
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const rx = -fz, rz = fx;
  const back = c.spec.wheelbase / 2;
  const dustCol = surfaceColor(c);
  let rate = 0, col = null, size = 0.6;
  if (c.slip > 2.5 && sp > 3) { rate = Math.min(60, c.slip * 8); col = dustCol || DUST.smoke; size = 0.7; }
  else if (dustCol && sp > 5) { rate = sp * 1.4; col = dustCol; size = 0.55; }
  if (!rate) return;
  const n = rate * dt;
  const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
  for (let k = 0; k < count; k++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = c.pos.x - fx * back + rx * side * c.spec.track * 0.5;
    const z = c.pos.z - fz * back + rz * side * c.spec.track * 0.5;
    particles.emit(x, c.pos.y + 0.15, z,
      -c.vel.x * 0.15 + (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 1.2, -c.vel.z * 0.15 + (Math.random() - 0.5) * 1.5,
      col, size, 0.6 + Math.random() * 0.6, 2.2, 0.45);
  }
}
function burst(c, n) {
  const col = surfaceColor(c) || DUST.smoke;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2;
    particles.emit(c.pos.x + Math.cos(a) * 0.6, c.pos.y + 0.1, c.pos.z + Math.sin(a) * 0.6,
      Math.cos(a) * 4, 1 + Math.random() * 2, Math.sin(a) * 4, col, 0.8, 0.9, 2.5, 0.5);
  }
}

// ---------------------------------------------------------------------------
// Weather: rain + lightning (flash the sky light, thunder follows a moment later)
// ---------------------------------------------------------------------------
function updateWeather(dt) {
  if (!S.rain) return;
  const paused = S.mode === 'paused';
  if (!paused) S.rain.update(dt, camera.position);
  sound.rain(paused || S.mode === 'results' ? 0 : 1);
  const tr = S.track;
  if (paused) return;
  S.flashIn -= dt;
  if (S.flashIn <= 0) {
    S.flashIn = 7 + Math.random() * 10;
    S.flashT = 0.35;
    const delay = 300 + Math.random() * 1500;
    setTimeout(() => { if (S.rain) sound.thunder(0.6 + Math.random() * 0.4); }, delay);
  }
  if (S.flashT > 0) {
    S.flashT -= dt;
    // double-flicker
    const k = S.flashT > 0.22 || (S.flashT > 0.05 && S.flashT < 0.12) ? 1 : 0;
    tr.hemi.intensity = tr.hemiBase + k * 4;
  } else tr.hemi.intensity = tr.hemiBase;
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
const tmpV = new THREE.Vector3();
const lookV = new THREE.Vector3();
function updateCamera(dt) {
  const p = S.player;
  if (!p) return;
  let fov = 65;
  if (S.mode === 'menu') {
    S.orbit += dt * 0.25;
    const r = p.spec.body === 'monster' ? 7.5 : 6;
    camera.position.set(p.pos.x + Math.cos(S.orbit) * r, p.pos.y + 2.4, p.pos.z + Math.sin(S.orbit) * r);
    camera.lookAt(p.pos.x, p.pos.y + 0.6, p.pos.z);
  } else {
    const mode = S.camMode;
    let d = 0;
    d = S.camYaw - p.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    S.camYaw = p.yaw + d * Math.exp(-dt * (mode === 2 ? 20 : 5));
    const fx = Math.sin(S.camYaw), fz = Math.cos(S.camYaw);
    const big = p.spec.body === 'monster' ? 1.3 : 1;
    if (mode === 0 || mode === 1) {
      const dist = (mode === 0 ? 6.2 : 11) * big, h = (mode === 0 ? 2.5 : 5) * big;
      tmpV.set(p.pos.x - fx * dist, p.pos.y + h, p.pos.z - fz * dist);
      // keep the camera inside the barriers and above the track surface under it
      const pr = S.track.project(tmpV.x, tmpV.z, p.hint);
      const maxLat = S.track.wall - 0.4;
      if (Math.abs(pr.lat) > maxLat) {
        const ex = (Math.abs(pr.lat) - maxLat) * Math.sign(pr.lat);
        tmpV.x -= -pr.tz * ex;
        tmpV.z -= pr.tx * ex;
      }
      tmpV.y = Math.max(tmpV.y, pr.h + 1.2);
      camera.position.lerp(tmpV, 1 - Math.exp(-dt * 10));
      lookV.set(p.pos.x + fx * 2.5, p.pos.y + 0.8 * big, p.pos.z + fz * 2.5);
      camera.lookAt(lookV);
      fov = 64 + Math.min(14, p.speed * 0.35);
    } else if (mode === 2) {
      const h = p.spec.ride + 0.55 * big + (p.spec.body === 'monster' ? 0.5 : 0);
      camera.position.set(p.pos.x + fx * 1.0, p.pos.y + h, p.pos.z + fz * 1.0);
      camera.lookAt(p.pos.x + fx * 12, p.pos.y + h - 0.4, p.pos.z + fz * 12);
      fov = 72 + Math.min(12, p.speed * 0.3);
    } else {
      camera.position.copy(S.track.standCam);
      camera.lookAt(p.pos.x, p.pos.y + 0.4, p.pos.z);
      const dist = camera.position.distanceTo(p.pos);
      fov = clamp((2 * Math.atan(9 / dist) * 180) / Math.PI, 7, 60);
    }
    if (S.shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * S.shake;
      camera.position.y += (Math.random() - 0.5) * S.shake;
      S.shake *= Math.exp(-dt * 8);
    }
  }
  // Portrait screens: widen the vertical FOV so the horizontal view stays usable
  if (camera.aspect < 1 && S.camMode !== 3) {
    const hMin = 62 * Math.PI / 180;
    fov = Math.max(fov, (2 * Math.atan(Math.tan(hMin / 2) / camera.aspect) * 180) / Math.PI);
  }
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 6));
  camera.updateProjectionMatrix();

  // Shadow camera follows the player
  const sun = S.track.sun;
  sun.target.position.copy(p.pos);
  sun.position.copy(p.pos).add(S.track.sunOffset);
  S.track.sky.position.copy(camera.position);
}

// ---------------------------------------------------------------------------
// HUD + minimap
// ---------------------------------------------------------------------------
let mapBase = null, mapXf = null;
function buildMinimap() {
  const cv = $('minimap');
  const W = cv.width, tr = S.track;
  const b = tr.bounds();
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 30;
  const sc = W / span;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  // view from above with +Z (forward at yaw 0) pointing up, +X pointing left so it matches the 3D view
  mapXf = (x, z) => [W / 2 - (x - cx) * sc, W / 2 - (z - cz) * sc];
  mapBase = document.createElement('canvas');
  mapBase.width = mapBase.height = W;
  const g = mapBase.getContext('2d');
  g.lineJoin = g.lineCap = 'round';
  const path = () => {
    g.beginPath();
    for (let i = 0; i <= tr.N; i += 2) {
      const [x, y] = mapXf(tr.x[i % tr.N], tr.z[i % tr.N]);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  };
  g.strokeStyle = '#000a'; g.lineWidth = tr.def.width * sc + 6; path(); g.stroke();
  g.strokeStyle = '#ddd'; g.lineWidth = tr.def.width * sc; path(); g.stroke();
  // bridge sections drawn on top, darker
  g.strokeStyle = '#999'; g.lineWidth = tr.def.width * sc;
  g.beginPath();
  for (let i = 0; i < tr.N; i++) {
    const [x, y] = mapXf(tr.x[i], tr.z[i]);
    if (tr.h[i] > 2.5) g.lineTo(x, y); else { g.stroke(); g.beginPath(); g.moveTo(x, y); }
  }
  g.stroke();
  const s0 = tr.pointAt(0, -tr.half), s1 = tr.pointAt(0, tr.half);
  g.strokeStyle = '#ffcc00'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(...mapXf(s0.x, s0.z)); g.lineTo(...mapXf(s1.x, s1.z)); g.stroke();
}

function drawMinimap() {
  const cv = $('minimap');
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(mapBase, 0, 0);
  for (const c of S.cars) {
    if (c === S.player) continue;
    const [x, y] = mapXf(c.pos.x, c.pos.z);
    g.fillStyle = '#' + new THREE.Color(c.color ?? 0xffffff).getHexString();
    g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }
  const p = S.player;
  const [x, y] = mapXf(p.pos.x, p.pos.z);
  g.save();
  g.translate(x, y);
  g.rotate(-p.yaw);
  g.fillStyle = '#ffcc00'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(-5.5, 6); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

function updateHud(dt) {
  const p = S.player;
  const list = standings();
  $('hud-pos').textContent = list.indexOf(p) + 1;
  const lap = clamp(p.lapsDone + 1, 1, S.laps);
  $('hud-lap').textContent = p.finished ? 'FINISHED' : `LAP ${lap}/${S.laps}`;
  $('hud-time').textContent = fmt(p.finished ? p.finishTime : S.raceTime);
  $('hud-best').textContent = 'BEST ' + fmt(S.best);
  $('hud-kmh').textContent = Math.round(p.speed * 2.2);
  drawMinimap();
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
function makeThumbs() {
  const W = 300, H = 180;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, H);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const dl = new THREE.DirectionalLight(0xffffff, 2.2);
  dl.position.set(3, 5, 4);
  sc.add(dl);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 100);
  const out = [];
  for (const spec of VEHICLES) {
    const m = buildVehicle(spec);
    sc.add(m.root);
    m.root.rotation.y = 0.35;
    const big = spec.body === 'monster' ? 1.35 : 1;
    cam.position.set(2.7 * big, 1.5 * big, 3.2 * big);
    cam.lookAt(0, 0.45 * big, 0);
    r.render(sc, cam);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(r.domElement, 0, 0);
    out.push(c);
    sc.remove(m.root);
  }
  r.dispose();
  r.forceContextLoss();
  return out;
}

function trackThumb(def) {
  const tr = new Track(def);
  const c = document.createElement('canvas');
  c.width = 300; c.height = 180;
  const g = c.getContext('2d');
  const bgs = { grass: '#3f7a2c', sand: '#b89260', concrete: '#555a62', wood: '#9a6a3c', playmat: '#3d8ee0', soil: '#3a2a1c', tiles: '#8a8a86' };
  g.fillStyle = bgs[def.ground] || '#333';
  g.fillRect(0, 0, 300, 180);
  const b = tr.bounds();
  const sc = Math.min(260 / (b.maxX - b.minX), 150 / (b.maxZ - b.minZ));
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const xf = (i) => [150 - (tr.x[i] - cx) * sc, 90 - (tr.z[i] - cz) * sc];
  const draw = (color, w, filter) => {
    g.strokeStyle = color; g.lineWidth = w; g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i <= tr.N; i++) {
      const k = i % tr.N;
      if (filter && !filter(k)) { g.stroke(); g.beginPath(); continue; }
      const [x, y] = xf(k);
      g.lineTo(x, y);
    }
    g.stroke();
  };
  const roadCol = { asphalt: '#2d2f33', dirt: '#6b4a2a', carpet: '#3c5a86', sandrug: '#d9c29a', foam: '#3f9a4a', mud: '#6b4a30', linoleum: '#e6e3da' }[def.road] || '#444';
  draw('#000', def.width * sc + 6);
  draw(roadCol, def.width * sc);
  draw('#000', def.width * sc + 6, (k) => tr.h[k] > 2.5);
  draw('#777', def.width * sc, (k) => tr.h[k] > 2.5);
  return c;
}

let carCards = [], trackCards = [];
function buildMenu() {
  const thumbs = makeThumbs();
  const cl = $('car-list');
  carCards = VEHICLES.map((v, i) => {
    const d = document.createElement('div');
    d.className = 'card';
    d.appendChild(thumbs[i]);
    d.insertAdjacentHTML('beforeend', `<div class="name">${v.name}</div><div class="sub">${v.kind}</div>`);
    d.onclick = () => { sound.init(); selectCar(i); S.menuRow = 0; refreshMenu(); };
    cl.appendChild(d);
    return d;
  });
  const tl = $('track-list');
  trackCards = TRACKS.map((t, i) => {
    const d = document.createElement('div');
    d.className = 'card';
    d.appendChild(trackThumb(t));
    d.insertAdjacentHTML('beforeend', `<div class="name">${t.name}</div><div class="sub">${t.desc}</div>`);
    d.onclick = () => { sound.init(); selectTrack(i); S.menuRow = 1; refreshMenu(); };
    tl.appendChild(d);
    return d;
  });
  $('btn-start').onclick = () => startRace();
  for (const id of ['opt-laps', 'opt-ai', 'opt-diff']) $(id).addEventListener('change', (e) => e.target.blur());
  for (const b of document.querySelectorAll('[data-action]')) b.onclick = () => doAction(b.dataset.action);
  S.menuRow = 0;
}

function selectCar(i) {
  S.carIdx = (i + VEHICLES.length) % VEHICLES.length;
  if (S.mode === 'menu') setupShowcase();
}
function selectTrack(i) {
  S.trackIdx = (i + TRACKS.length) % TRACKS.length;
  if (S.mode === 'menu') { loadTrack(S.trackIdx); S.loadedTrack = S.trackIdx; setupShowcase(); }
}

const MENU_ROWS = ['car', 'track', 'opt-laps', 'opt-ai', 'opt-diff', 'btn-start'];
function refreshMenu() {
  carCards.forEach((c, i) => c.classList.toggle('selected', i === S.carIdx));
  trackCards.forEach((c, i) => c.classList.toggle('selected', i === S.trackIdx));
  document.querySelectorAll('#menu .focused').forEach((e) => e.classList.remove('focused'));
  const row = MENU_ROWS[S.menuRow];
  const el = row === 'car' ? carCards[S.carIdx] : row === 'track' ? trackCards[S.trackIdx] : $(row);
  if (el && (input.lastDevice === 'keyboard' || input.lastDevice === 'gamepad')) el.classList.add('focused');
  if (el && input.lastDevice === 'gamepad') el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const stats = vehicleStats(VEHICLES[S.carIdx]);
  $('car-stats').innerHTML = Object.entries(stats).map(([k, v]) =>
    `<div class="stat">${k}<div class="bar"><i style="width:${Math.round(clamp(v, 0.05, 1) * 100)}%"></i></div></div>`).join('');
}

function menuEvent(ev) {
  const row = MENU_ROWS[S.menuRow];
  const dir = ev === 'left' || ev === 'nav-left' ? -1 : ev === 'right' || ev === 'nav-right' ? 1 : 0;
  if (ev === 'up' || ev === 'nav-up') S.menuRow = (S.menuRow + MENU_ROWS.length - 1) % MENU_ROWS.length;
  else if (ev === 'down' || ev === 'nav-down') S.menuRow = (S.menuRow + 1) % MENU_ROWS.length;
  else if (dir) {
    if (row === 'car') selectCar(S.carIdx + dir);
    else if (row === 'track') selectTrack(S.trackIdx + dir);
    else if (row.startsWith('opt')) {
      const sel = $(row);
      sel.selectedIndex = clamp(sel.selectedIndex + dir, 0, sel.options.length - 1);
    }
  } else if (ev === 'confirm') { startRace(); return; }
  else return;
  sound.init();
  sound.beep(dir ? 520 : 440, 0.05, 0.08);
  refreshMenu();
}

function overlayButtons() {
  const id = S.mode === 'paused' ? 'pause' : 'results';
  return [...document.querySelectorAll(`#${id} [data-action]`)];
}
function updateOverlayFocus() {
  document.querySelectorAll('#pause .focused, #results .focused').forEach((e) => e.classList.remove('focused'));
  if (S.mode !== 'paused' && S.mode !== 'results') return;
  const b = overlayButtons()[S.overlayFocus];
  if (b) b.classList.add('focused');
}

function doAction(a) {
  if (a === 'resume') { S.mode = S.pausedFrom || 'race'; showScreen(null); $('hud').classList.remove('hidden'); }
  else if (a === 'restart') startRace();
  else if (a === 'menu') goMenu();
}

function handleEvents(events) {
  for (const ev of events) {
    if (S.mode === 'menu') menuEvent(ev);
    else if (S.mode === 'race' || S.mode === 'countdown') {
      if (ev === 'pause') {
        pauseGame();
      } else if (ev === 'camera') {
        S.camMode = (S.camMode + 1) % CAM_MODES.length;
        store.set('cam', S.camMode);
        toast('📷 ' + CAM_MODES[S.camMode], 1);
      } else if (ev === 'reset' && S.mode === 'race' && !S.player.finished) S.player.respawn();
    } else if (S.mode === 'paused' || S.mode === 'results') {
      const btns = overlayButtons();
      if (ev === 'up' || ev === 'nav-up') S.overlayFocus = (S.overlayFocus + btns.length - 1) % btns.length;
      else if (ev === 'down' || ev === 'nav-down') S.overlayFocus = (S.overlayFocus + 1) % btns.length;
      else if (ev === 'confirm') { doAction(btns[S.overlayFocus].dataset.action); continue; }
      else if ((ev === 'pause' || ev === 'back') && S.mode === 'paused') { doAction('resume'); continue; }
      updateOverlayFocus();
    }
  }
}

// Leaving the app/tab mid-race pauses it
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pauseGame(); sound.silence(); sound.rain(0); }
});

// Android back button: pause → resume, results → menu, menu → exit
if (native) {
  const App = native.Plugins?.App || native.registerPlugin?.('App');
  App?.addListener('backButton', () => {
    if (S.mode === 'race' || S.mode === 'countdown') pauseGame();
    else if (S.mode === 'paused') doAction('resume');
    else if (S.mode === 'results') goMenu();
    else App.exitApp();
  });
  document.body.classList.add('native-app');
}

// mouse use hides the gamepad focus ring
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && input.lastDevice !== 'touch') { input.lastDevice = 'touch'; if (S.mode === 'menu') refreshMenu(); } });
if (isTouch) input.lastDevice = 'touch';
addEventListener('mousemove', () => { if (input.lastDevice !== 'mouse') { input.lastDevice = 'mouse'; if (S.mode === 'menu') refreshMenu(); } });
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => sound.init(), { once: true });
input.onPadChange = (name) => {
  const el = $('pad-status');
  el.textContent = name ? `🎮 Controller connected: ${name}` : '🎮 No controller detected — press any button on your gamepad / joystick';
  el.classList.toggle('on', !!name);
  if (name) toast('🎮 Controller connected', 1.5);
};

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  input.poll(dt);
  handleEvents(input.consume());
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.add('hidden'); }

  if (S.mode === 'countdown') {
    S.countdown -= dt;
    const n = Math.ceil(S.countdown);
    const cd = $('countdown');
    cd.classList.remove('hidden');
    if (n !== S.lastBeep) {
      S.lastBeep = n;
      if (n > 0) { cd.textContent = n; sound.beep(440, 0.18); }
    }
    if (S.countdown <= 0) {
      S.mode = 'race';
      cd.textContent = 'GO!';
      sound.beep(880, 0.35);
      setTimeout(() => cd.classList.add('hidden'), 700);
    }
  }

  if (S.mode === 'race' || S.mode === 'countdown' || S.mode === 'results') {
    updateRace(dt);
    particles.update(dt);
    if (S.mode !== 'results') updateHud(dt);
    const p = S.player;
    sound.engine(p.forwardSpeed, p.spec.maxSpeed, S.mode === 'countdown' ? input.throttle : p.controls.throttle, p.slip, p.surface, S.mode !== 'results');
  } else if (S.mode === 'menu' && S.player) {
    S.player.syncModel(dt);
  }
  updateCamera(dt);
  updateWeather(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
buildMenu();
loadTrack(S.trackIdx);
S.loadedTrack = S.trackIdx;
setupShowcase();
refreshMenu();
$('loading').classList.add('hidden');
window.__game = {
  S, TRACKS, Track, VEHICLES, renderer, camera, input,
  // test hook: skip the countdown and simulate `sec` seconds without rendering (autopilot drives the player)
  sim(sec, autopilot = true) {
    if (S.mode === 'countdown') { S.mode = 'race'; $('countdown').classList.add('hidden'); }
    if (autopilot && !S.ais.some((a) => a.car === S.player)) S.ais.push(new AIDriver(S.player, S.track, S.difficulty, 0.5));
    for (let t = 0; t < sec && S.mode === 'race'; t += 1 / 60) updateRace(1 / 60);
  },
};
requestAnimationFrame(frame);
