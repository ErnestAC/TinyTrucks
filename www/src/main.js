import * as THREE from 'three';
import { VEHICLES, buildVehicle, vehicleStats } from './vehicles.js';
import { TRACKS, Track } from './tracks.js';
import { Car, collideCars, collideRemote } from './physics.js';
import { AIDriver } from './ai.js';
import { Input } from './input.js';
import { Particles, Sound, Rain, SkidMarks } from './effects.js';
import { Multiplayer } from './multiplayer.js';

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
// Graphics quality: 'high' (default) or 'perf' (Performance mode for weaker phones), saved per device
const GFX = {
  high: { pixelRatio: 2, shadowMap: 2048, softShadows: true, rain: 1800 },
  perf: { pixelRatio: 1.25, shadowMap: 1024, softShadows: false, rain: 900 },
};
let gfxMode = (() => { try { return localStorage.getItem('tinytrucks.gfx') === '"perf"' ? 'perf' : 'high'; } catch { return 'high'; } })();
renderer.setPixelRatio(Math.min(devicePixelRatio, GFX[gfxMode].pixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = GFX[gfxMode].softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
// near = 0.3 (not 0.1): triples depth precision so stacked track layers don't flicker far away
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 1500);
const input = new Input();
const sound = new Sound();
const particles = new Particles(scene);
const skids = new SkidMarks(scene);

/** Precipitation for the current track: rain (storm) or snow, sized for the graphics mode. */
function makeWeather() {
  if (S.rain) { S.rain.dispose(); S.rain = null; }
  const w = S.track?.def.weather, n = GFX[gfxMode].rain;
  if (w === 'storm') S.rain = new Rain(scene, n);
  else if (w === 'snow') S.rain = new Rain(scene, Math.round(n * 0.8), { fall: 4.5, len: 0.14, wind: { x: 1.2, z: 0.5 }, color: 0xffffff, opacity: 0.9, sway: 1.5 });
  else if (w === 'leaves') S.rain = new Rain(scene, Math.round(n * 0.15), { fall: 2.2, len: 0.22, wind: { x: 2.5, z: 1 }, color: 0xe0801e, opacity: 0.95, sway: 3 });
}

/** Shadow-map size of the current track's sun for the current graphics mode. */
function applyShadowQuality() {
  const sun = S.track?.sun, size = GFX[gfxMode].shadowMap;
  if (!sun || sun.shadow.mapSize.x === size) return;
  sun.shadow.mapSize.set(size, size);
  sun.shadow.map?.dispose();
  sun.shadow.map = null; // re-created at the new size on the next render
}

/** Switch graphics mode at runtime (menu option). */
function setGraphics(mode) {
  if (!GFX[mode] || mode === gfxMode) return;
  gfxMode = mode;
  store.set('gfx', mode);
  const g = GFX[mode];
  renderer.setPixelRatio(Math.min(devicePixelRatio, g.pixelRatio));
  renderer.shadowMap.type = g.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  resize();
  applyShadowQuality();
  if (S.rain) makeWeather();
}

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
const AI_NUMBERS = [3, 12, 21, 44, 5, 88, 9, 16];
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
  makeWeather();
  S.flashIn = 4 + Math.random() * 6;
  applyShadowQuality();
  sound.rain(0);
  scene.fog = new THREE.Fog(TRACKS[idx].fog, indoor ? 150 : 110, indoor ? 420 : 520);
  scene.background = new THREE.Color(TRACKS[idx].fog);
  particles.clear();
  skids.clear();
  buildMinimap();
}

function clearCars() {
  for (const c of S.cars) scene.remove(c.model.root);
  S.cars = [];
  S.ais = [];
  S.player = null;
}

/** Menu showcase: just the selected car on the grid. */
function setupShowcase(color) {
  clearCars();
  const spec = VEHICLES[S.carIdx];
  const car = new Car(spec, S.track, buildVehicle(spec, color ?? undefined), { name: 'You', isPlayer: true });
  scene.add(car.model.root);
  car.placeAt(S.track.pointAt(S.track.length - 6, 0));
  S.cars = [car];
  S.player = car;
}

function resetRaceState() {
  clearCars();
  S.finishOrder = [];
  S.raceTime = 0;
  S.raceId = (S.raceId || 0) + 1;
  skids.clear();
  S.resultsTimer = -1;
  particles.clear();
}

function setupRace() {
  resetRaceState();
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
    const car = new Car(spec, S.track, buildVehicle(spec, color, { number: AI_NUMBERS[k % AI_NUMBERS.length] }), { name: AI_NAMES[k % AI_NAMES.length], speedMul: 1 });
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
  if (S.mpRace) { // can't freeze other players' race: toggle an overlay instead
    S.mpPaused = !S.mpPaused;
    if (S.mpPaused) showScreen('pause'); else showScreen(null);
    return;
  }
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
  S.mpRace = false;
  document.body.classList.remove('mp');
  setupRace();
  beginCountdown();
}

function beginCountdown() {
  S.mode = 'countdown';
  S.countdown = 3.999;
  S.lastBeep = 4;
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('hud-of').textContent = '/' + S.cars.length;
  $('touch').classList.toggle('hidden', !matchMedia('(pointer: coarse)').matches);
}

// ---------------------------------------------------------------------------
// Multiplayer (peer-to-peer; see multiplayer.js / net.js)
// ---------------------------------------------------------------------------
let mp = null;

function openMultiplayer(code) {
  mp ||= new Multiplayer(gameAPI);
  sound.init();
  S.mpRace = false;
  S.mpPaused = false;
  S.mode = 'mp';
  document.body.classList.add('mp');
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  $('countdown').classList.add('hidden');
  sound.silence();
  showScreen('mp');
  mp.open(code);
  if (!mp.lobby) { S.lobbyKey = null; setupShowcase(); }
}

/** Start a multiplayer race: one local car, the other players' cars driven by network state. */
function startRaceMP(race, players, myId) {
  sound.init();
  enterMobileRaceView();
  S.mpRace = true;
  S.mpPaused = false;
  S.lobbyKey = null;
  S.trackIdx = race.track;
  S.laps = race.laps;
  if (S.loadedTrack !== race.track) { loadTrack(race.track); S.loadedTrack = race.track; }
  resetRaceState();
  players.forEach((pl, k) => {
    const spec = VEHICLES[pl.vehicle] ?? VEHICLES[0];
    const local = pl.id === myId;
    const car = new Car(spec, S.track, buildVehicle(spec, pl.color ?? undefined, { number: pl.number }), { name: pl.name, isPlayer: local });
    car.color = pl.color ?? spec.color;
    car.netId = pl.id;
    car.remote = !local;
    if (car.remote) car.net = { buf: [] };
    car.placeAt(S.track.gridSlot(k));
    car.lapsDone = 0;
    scene.add(car.model.root);
    S.cars.push(car);
    if (local) S.player = car;
  });
  const p = S.player;
  S.bestKey = `best.${TRACKS[S.trackIdx].id}.${p.spec.id}`;
  S.best = store.get(S.bestKey, null);
  S.camYaw = p.yaw;
  camera.position.set(p.pos.x - Math.sin(p.yaw) * 8, p.pos.y + 4, p.pos.z - Math.cos(p.yaw) * 8);
  beginCountdown();
}

const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
/** Compact snapshot of the local car: [x,y,z, yaw, vx,vy,vz, steer, progress, laps, grounded, slip, handbrake]. */
function localState() {
  const p = S.player;
  if (!p || !S.mpRace) return null;
  return [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r3(p.yaw), r2(p.vel.x), r2(p.vel.y), r2(p.vel.z), r3(p.steerAngle),
    Math.round(p.progress * 10) / 10, p.lapsDone, p.grounded ? 1 : 0, Math.round(p.slip * 10) / 10, p.controls.handbrake ? 1 : 0];
}

const remoteCar = (id) => S.cars.find((c) => c.remote && c.netId === id);

function applyRemoteState(id, s) {
  const c = remoteCar(id);
  if (!c || !Array.isArray(s) || s.length < 13 || !s.every(Number.isFinite)) return;
  const buf = c.net.buf;
  buf.push({ t: performance.now(), s });
  if (buf.length > 10) buf.shift();
  c.progress = s[8];
  c.lapsDone = s[9];
}

function remoteFinish(id, time, best) {
  const c = remoteCar(id);
  if (!c || c.finished || !(time > 0)) return;
  c.finished = true;
  c.finishTime = time;
  c.bestLap = best > 0 ? best : null;
  S.finishOrder.push(c);
  if (S.mode === 'results') showResults();
}

function removeRemote(id) {
  const c = remoteCar(id);
  if (!c) return;
  // A player who already finished keeps their result on everyone's results screen; only hide the car
  if (c.finished) { c.model.root.visible = false; return; }
  scene.remove(c.model.root);
  S.cars = S.cars.filter((x) => x !== c);
  S.finishOrder = S.finishOrder.filter((x) => x !== c);
  $('hud-of').textContent = '/' + S.cars.length;
  if (S.mode === 'results') showResults();
}

const lerpAngle = (a, b, f) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;
const INTERP_DELAY = 100; // ms: render remote cars slightly in the past so there are two snapshots to blend

/** Place a remote car from its snapshot buffer (interpolate, or briefly extrapolate). */
function updateRemote(c, dt) {
  const buf = c.net.buf;
  if (buf.length) {
    const rt = performance.now() - INTERP_DELAY;
    let i = buf.length - 1;
    while (i > 0 && buf[i].t > rt) i--;
    const a = buf[i], b = buf[i + 1];
    let st = a.s, f = 0, ext = 0;
    if (b && rt > a.t) f = Math.min(1, (rt - a.t) / Math.max(1, b.t - a.t));
    else if (!b && rt > a.t) ext = Math.min(0.25, (rt - a.t) / 1000);
    const lerp = (k) => (b ? st[k] + (b.s[k] - st[k]) * f : st[k]);
    c.pos.set(lerp(0) + st[4] * ext, lerp(1), lerp(2) + st[6] * ext);
    c.yaw = b ? lerpAngle(st[3], b.s[3], f) : st[3];
    c.vel.set(lerp(4), lerp(5), lerp(6));
    c.steerAngle = lerp(7);
    const latest = buf[buf.length - 1].s;
    c.grounded = !!latest[10];
    c.slip = latest[11];
    c.controls.handbrake = !!latest[12];
    c.controls.brake = 0;
  }
  const pr = S.track.project(c.pos.x, c.pos.z, c.hint, c.pos.y);
  c.hint = pr.i;
  c.trackS = pr.s; // used by the autopilot's lane-dodging after you finish
  c.lat = pr.lat;
  const road = S.track.def.road;
  c.surface = Math.abs(pr.lat) > S.track.half + 0.2 ? 'verge' : S.track.puddles.length && S.track.inPuddle(pr.s) ? 'puddle' : road;
  c.syncModel(dt);
}

const gameAPI = {
  VEHICLES, TRACKS, store, toast,
  get thumbs() { return menuThumbs; },
  showLobbyScene(track, vehicle, color) {
    if (S.mode !== 'mp') return;
    if (S.loadedTrack !== track) { S.trackIdx = track; loadTrack(track); S.loadedTrack = track; S.lobbyKey = null; }
    const key = `${vehicle}|${color}`;
    if (S.lobbyKey !== key || !S.player) { S.carIdx = vehicle; setupShowcase(color); S.lobbyKey = key; }
  },
  startRace: startRaceMP,
  localState, applyRemoteState, remoteFinish, removeRemote,
  raceActive: () => !!S.mpRace && ['countdown', 'race', 'results'].includes(S.mode),
  endRace() { S.mpRace = false; S.mpPaused = false; },
  toMenu() { S.mpRace = false; document.body.classList.remove('mp'); goMenu(); },
  openMultiplayer: () => openMultiplayer(),
};

function goMenu() {
  S.mode = 'menu';
  S.mpRace = false;
  S.mpPaused = false;
  document.body.classList.remove('mp');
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
  for (const s of ['menu', 'pause', 'results', 'mp']) $(s).classList.toggle('hidden', s !== id);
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
  if (racing && !p.finished && !S.mpPaused) {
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
  const locals = S.mpRace ? S.cars.filter((c) => !c.remote) : S.cars;
  const remotes = S.mpRace ? S.cars.filter((c) => c.remote) : null;
  const onHit = (a, b, str) => {
    if (a === p || b === p) { sound.hit(str); input.rumble(Math.min(1, str / 12), 120); S.shake = Math.max(S.shake, str * 0.02); }
  };
  while (acc >= STEP) {
    for (const c of locals) c.step(STEP);
    collideCars(locals, onHit);
    if (remotes) collideRemote(locals, remotes, onHit);
    acc -= STEP;
  }

  // Car events, effects, laps
  for (const c of S.cars) {
    if (c.remote) { updateRemote(c, dt); emitEffects(c, dt); continue; }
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
        const raceId = S.raceId; // ignore if the race was restarted before the timer fires
        if (c.lapsDone === S.laps - 1) setTimeout(() => { if (S.raceId === raceId && S.mode === 'race') toast('FINAL LAP'); }, c.lapsDone && S.best === lapTime ? 1200 : 0);
      }
      if (c.lapsDone >= S.laps && !c.finished) {
        c.finished = true;
        c.finishTime = S.raceTime;
        S.finishOrder.push(c);
        if (c === p) {
          if (S.mpRace) mp?.localFinished(c.finishTime, c.bestLap);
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
  const fin = [...S.finishOrder].sort((a, b) => a.finishTime - b.finishTime);
  const rest = S.cars.filter((c) => !c.finished).sort((a, b) => b.progress - a.progress);
  return [...fin, ...rest];
}

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

function showResults() {
  S.mode = 'results';
  sound.silence();
  const table = $('results-table');
  const row = (cells, tag = 'td', cls = '') => {
    const tr = document.createElement('tr');
    if (cls) tr.className = cls;
    for (const text of cells) { const c = document.createElement(tag); c.textContent = text; tr.appendChild(c); }
    return tr;
  };
  table.replaceChildren(
    row(['Pos', 'Driver', 'Vehicle', 'Time', 'Best lap'], 'th'),
    ...standings().map((c, i) => row([ordinal(i + 1), c.name, c.spec.name, c.finished ? fmt(c.finishTime) : S.mpRace ? 'racing…' : 'DNF', fmt(c.bestLap)], 'td', c === S.player ? 'you' : '')),
  );
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  if (S.mpPaused) S.mpPaused = false;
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
  snowfield: new THREE.Color(0.96, 0.98, 1), snow: new THREE.Color(0.93, 0.96, 1), sandpack: new THREE.Color(0.78, 0.64, 0.42),
  gravel: new THREE.Color(0.62, 0.58, 0.52), bathmat: new THREE.Color(0.75, 0.88, 0.95),
  salt: new THREE.Color(0.97, 0.96, 0.93), leaves: new THREE.Color(0.8, 0.45, 0.15),
};
function surfaceColor(c) {
  const def = S.track.def;
  if (c.surface === 'verge') return DUST[def.vergeTex] || DUST.concrete;
  if (c.surface === 'dirt') return DUST.dirt;
  if (c.surface === 'mud') return DUST.mud;
  if (c.surface === 'puddle') return DUST.splash;
  if (c.surface === 'snow') return DUST.snow;
  if (c.surface === 'sandpack') return DUST.sandpack;
  return null;
}
const SKID = { asphalt: 0x111111, linoleum: 0x2a2a2a, carpet: 0x172238, sandrug: 0x6b5232, foam: 0x1d4a22, dirt: 0x2a1a0c, mud: 0x1a0f06, puddle: 0x1a0f06, garagefloor: 0x1a1a1a, snow: 0x8fa2b6, sandpack: 0x6b4f2a, bathtiles: 0x8aa0a8, saltroad: 0x7c766a, shopfloor: 0x3a3f44 };
function skidColor(c) {
  if (c.surface === 'verge') return { grass: 0x2c4418, sand: 0x7a5a32, soil: 0x1a120a, savanna: 0x6a4a14, playmat: 0x333333, snowfield: 0xa3b4c6, concrete: 0x333333, gravel: 0x4a453e, bathmat: 0x4f7f99, salt: 0xa8a294, leaves: 0x3d3416 }[S.track.def.vergeTex] ?? 0x222222;
  return SKID[c.surface] ?? 0x151515;
}
/** Dark tyre streaks under the rear wheels while sliding, handbraking or braking hard. */
function emitSkids(c) {
  const vF = c.forwardSpeed;
  const skidding = c.grounded && (c.slip > 3 || (c.controls.handbrake && Math.abs(vF) > 3) || (c.controls.brake > 0.6 && vF > 8));
  if (!skidding) { c.skidPrev = null; return; }
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  const back = c.spec.wheelbase / 2, half = c.spec.track / 2;
  const pts = (c._skidPts ||= [[0, 0], [0, 0]]);
  for (let k = 0; k < 2; k++) { const sd = k ? 1 : -1; pts[k][0] = c.pos.x - fx * back + rx * sd * half; pts[k][1] = c.pos.z - fz * back + rz * sd * half; }
  if (c.skidPrev) {
    const a = c.skidPrev[0];
    if (Math.hypot(pts[0][0] - a[0], pts[0][1] - a[1]) < 0.3) return;
    const col = skidColor(c), w = c.spec.wheelW * 0.8;
    for (let k = 0; k < 2; k++) skids.add(c.skidPrev[k][0], c.skidPrev[k][1], pts[k][0], pts[k][1], c.pos.y + 0.045, w, col);
  }
  const prev = (c._skidPrevBuf ||= [[0, 0], [0, 0]]);
  for (let k = 0; k < 2; k++) { prev[k][0] = pts[k][0]; prev[k][1] = pts[k][1]; }
  c.skidPrev = prev;
}
function emitEffects(c, dt) {
  emitSkids(c);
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
  const tr = S.track;
  if (tr.def.weather !== 'storm') return; // snow: no rain hiss, no lightning
  sound.rain(paused || S.mode === 'results' ? 0 : 1);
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
  if (S.mode === 'menu' || S.mode === 'mp') {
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
  S.track.stars?.position.copy(camera.position);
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
    g.fillStyle = c.mapColor ||= '#' + new THREE.Color(c.color ?? 0xffffff).getHexString();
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

const hudCache = {};
/** Write HUD text only when it changed (avoids per-frame DOM writes and string churn). */
function setHud(id, value) {
  if (hudCache[id] === value) return;
  hudCache[id] = value;
  $(id).textContent = value;
}
function updateHud(dt) {
  const p = S.player;
  setHud('hud-pos', standings().indexOf(p) + 1);
  const lap = clamp(p.lapsDone + 1, 1, S.laps);
  setHud('hud-lap', p.finished ? 'FINISHED' : `LAP ${lap}/${S.laps}`);
  // the clock only needs ~20 updates a second, not one per frame
  const t = p.finished ? p.finishTime : Math.floor(S.raceTime * 20) / 20;
  setHud('hud-time', fmt(t));
  if (hudCache.best !== S.best) { hudCache.best = S.best; $('hud-best').textContent = 'BEST ' + fmt(S.best); }
  setHud('hud-kmh', Math.round(p.speed * 2.2));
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
    const big = { monster: 1.35, crawler: 1.2, stadium: 1.12 }[spec.body] ?? 1;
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
  const bgs = { grass: '#3f7a2c', sand: '#b89260', concrete: '#555a62', wood: '#9a6a3c', playmat: '#3d8ee0', soil: '#3a2a1c', tiles: '#8a8a86', snowfield: '#dfe7f0', gravel: '#8a8378', bathtiles: '#cfe3ea', salt: '#efece4', shopfloor: '#9aa1a8', leaves: '#8a6a2a' };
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
  const roadCol = { asphalt: '#2d2f33', dirt: '#6b4a2a', carpet: '#3c5a86', sandrug: '#d9c29a', foam: '#3f9a4a', mud: '#6b4a30', linoleum: '#e6e3da', garagefloor: '#8b939e', snow: '#9fb3c8', sandpack: '#a8814a', bathtiles: '#f2f7f9', saltroad: '#b9b4a8', shopfloor: '#6f767d' }[def.road] || '#444';
  draw('#000', def.width * sc + 6);
  draw(roadCol, def.width * sc);
  draw('#000', def.width * sc + 6, (k) => tr.h[k] > 2.5);
  draw('#777', def.width * sc, (k) => tr.h[k] > 2.5);
  return c;
}

let menuThumbs = [], trackThumbs = [];
function buildMenu() {
  menuThumbs = makeThumbs();
  trackThumbs = TRACKS.map((t) => trackThumb(t));
  const pick = (id, fn) => { $(id).onclick = () => { sound.init(); fn(); refreshMenu(); }; };
  pick('car-prev', () => { selectCar(S.carIdx - 1); S.menuRow = 0; });
  pick('car-next', () => { selectCar(S.carIdx + 1); S.menuRow = 0; });
  pick('track-prev', () => { selectTrack(S.trackIdx - 1); S.menuRow = 1; });
  pick('track-next', () => { selectTrack(S.trackIdx + 1); S.menuRow = 1; });
  // swipe the preview left/right on touch screens
  for (const [view, sel, get] of [['car-view', selectCar, () => S.carIdx], ['track-view', selectTrack, () => S.trackIdx]]) {
    let x0 = null;
    $(view).addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    $(view).addEventListener('pointerup', (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 30) { sound.init(); sel(get() + (dx < 0 ? 1 : -1)); refreshMenu(); }
    });
  }
  $('btn-start').onclick = () => startRace();
  $('btn-mp').onclick = () => openMultiplayer();
  for (const id of ['opt-laps', 'opt-ai', 'opt-diff', 'opt-gfx']) $(id).addEventListener('change', (e) => e.target.blur());
  $('opt-gfx').value = gfxMode;
  $('opt-gfx').addEventListener('change', (e) => setGraphics(e.target.value));
  for (const b of document.querySelectorAll('[data-action]')) b.onclick = () => doAction(b.dataset.action);
  S.menuRow = 0;
}

function drawThumb(id, src) {
  const c = $(id), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  if (src) g.drawImage(src, 0, 0, c.width, c.height);
}

function selectCar(i) {
  S.carIdx = (i + VEHICLES.length) % VEHICLES.length;
  if (S.mode === 'menu') setupShowcase();
}
function selectTrack(i) {
  S.trackIdx = (i + TRACKS.length) % TRACKS.length;
  if (S.mode === 'menu') { loadTrack(S.trackIdx); S.loadedTrack = S.trackIdx; setupShowcase(); }
}

const MENU_ROWS = ['car', 'track', 'opt-laps', 'opt-ai', 'opt-diff', 'opt-gfx', 'btn-start', 'btn-mp'];
function refreshMenu() {
  const v = VEHICLES[S.carIdx], t = TRACKS[S.trackIdx];
  drawThumb('car-thumb', menuThumbs[S.carIdx]);
  drawThumb('track-thumb', trackThumbs[S.trackIdx]);
  $('car-name').textContent = v.name;
  $('car-kind').textContent = v.kind;
  $('car-count').textContent = `${S.carIdx + 1} / ${VEHICLES.length}`;
  $('track-name').textContent = t.name;
  $('track-desc').textContent = t.desc;
  $('track-count').textContent = `${S.trackIdx + 1} / ${TRACKS.length}`;
  const best = store.get(`best.${t.id}.${v.id}`, null);
  $('track-best').textContent = best ? `Your best lap here: ${fmt(best)}` : '';
  document.querySelectorAll('#menu .focused').forEach((e) => e.classList.remove('focused'));
  const row = MENU_ROWS[S.menuRow];
  const el = row === 'car' ? $('car-picker') : row === 'track' ? $('track-picker') : $(row);
  if (el && (input.lastDevice === 'keyboard' || input.lastDevice === 'gamepad')) el.classList.add('focused');
  const stats = vehicleStats(v);
  $('car-stats').innerHTML = Object.entries(stats).map(([k, x]) =>
    `<div class="stat">${k}<div class="bar"><i style="width:${Math.round(clamp(x, 0.05, 1) * 100)}%"></i></div></div>`).join('');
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
      sel.dispatchEvent(new Event('change')); // controller changes apply like mouse/touch ones
    }
  } else if (ev === 'confirm') { if (row === 'btn-mp') openMultiplayer(); else startRace(); return; }
  else return;
  sound.init();
  sound.beep(dir ? 520 : 440, 0.05, 0.08);
  refreshMenu();
}

function overlayButtons() {
  const id = S.mode === 'paused' || S.mpPaused ? 'pause' : 'results';
  return [...document.querySelectorAll(`#${id} [data-action]`)].filter((b) => b.offsetParent !== null);
}
function updateOverlayFocus() {
  document.querySelectorAll('#pause .focused, #results .focused').forEach((e) => e.classList.remove('focused'));
  if (S.mode !== 'paused' && S.mode !== 'results' && !S.mpPaused) return;
  const b = overlayButtons()[S.overlayFocus];
  if (b && (input.lastDevice === 'keyboard' || input.lastDevice === 'gamepad')) b.classList.add('focused');
}

function doAction(a) {
  if (a === 'resume') {
    if (S.mpPaused) { S.mpPaused = false; showScreen(null); return; }
    S.mode = S.pausedFrom || 'race'; showScreen(null); $('hud').classList.remove('hidden');
  }
  else if (a === 'leave' || a === 'lobby') { S.mpPaused = false; mp?.returnToLobby(); }
  else if (a === 'restart') startRace();
  else if (a === 'menu') goMenu();
}

function handleEvents(events) {
  for (const ev of events) {
    if (S.mode === 'menu') menuEvent(ev);
    else if ((S.mode === 'race' || S.mode === 'countdown') && !S.mpPaused) {
      if (ev === 'pause') {
        pauseGame();
      } else if (ev === 'camera') {
        S.camMode = (S.camMode + 1) % CAM_MODES.length;
        store.set('cam', S.camMode);
        toast('📷 ' + CAM_MODES[S.camMode], 1);
      } else if (ev === 'reset' && S.mode === 'race' && !S.player.finished) S.player.respawn();
    } else if (S.mode === 'paused' || S.mode === 'results' || S.mpPaused) {
      const btns = overlayButtons();
      if (!btns.length) continue;
      if (ev === 'up' || ev === 'nav-up') S.overlayFocus = (S.overlayFocus + btns.length - 1) % btns.length;
      else if (ev === 'down' || ev === 'nav-down') S.overlayFocus = (S.overlayFocus + 1) % btns.length;
      else if (ev === 'confirm') { doAction(btns[S.overlayFocus].dataset.action); continue; }
      else if ((ev === 'pause' || ev === 'back') && (S.mode === 'paused' || S.mpPaused)) { doAction('resume'); continue; }
      updateOverlayFocus();
    }
  }
}

// Leaving the app/tab mid-race pauses it
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (!S.mpRace) pauseGame(); sound.silence(); sound.rain(0); }
});

// Android back button: pause → resume, results → menu, menu → exit
if (native) {
  const App = native.Plugins?.App || native.registerPlugin?.('App');
  App?.addListener('backButton', () => {
    if (S.mode === 'race' || S.mode === 'countdown') pauseGame();
    else if (S.mode === 'paused') doAction('resume');
    else if (S.mode === 'results') S.mpRace ? mp?.returnToLobby() : goMenu();
    else if (S.mode === 'mp') mp?.lobby ? mp.leave() : goMenu();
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
    S.track.setStartLights(clamp(Math.floor((3.999 - S.countdown) / 0.65), 0, 5));
    if (S.countdown <= 0) {
      S.track.setStartLights('go');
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
  } else if ((S.mode === 'menu' || S.mode === 'mp') && S.player) {
    S.player.syncModel(dt);
  }
  updateCamera(dt);
  updateWeather(dt);
  if (S.track) {
    S.track.update(dt);
    if (S.mode !== 'countdown' && !(S.mode === 'race' && S.raceTime < 2.5)) S.track.setStartLights('off');
  }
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
const joinCode = new URLSearchParams(location.search).get('join');
if (joinCode) openMultiplayer(joinCode);
window.__game = {
  S, TRACKS, Track, VEHICLES, renderer, camera, input,
  get mp() { return mp; },
  // test hook: process one input frame (poll devices + handle events) without waiting for a render
  inputFrame(dt = 1 / 60) { input.poll(dt); handleEvents(input.consume()); },
  // test hook: skip the countdown and simulate `sec` seconds without rendering (autopilot drives the player)
  sim(sec, autopilot = true) {
    if (S.mode === 'countdown') { S.mode = 'race'; $('countdown').classList.add('hidden'); }
    if (autopilot && !S.ais.some((a) => a.car === S.player)) S.ais.push(new AIDriver(S.player, S.track, S.difficulty, 0.5));
    for (let t = 0; t < sec && S.mode === 'race'; t += 1 / 60) updateRace(1 / 60);
  },
};
requestAnimationFrame(frame);
