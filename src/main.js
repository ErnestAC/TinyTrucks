import * as THREE from 'three';
import { VEHICLES, buildVehicle, vehicleStats } from './vehicles.js';
import { TRACKS, Track } from './tracks.js';
import { Car, collideCars, collideRemote } from './physics.js';
import { AIDriver } from './ai.js';
import { Input } from './input.js';
import { Particles, Sound, Rain, SkidMarks } from './effects.js';
import { Multiplayer } from './multiplayer.js';
import { Course, COURSES } from './courses.js';
import { CRAWLERS, buildCrawler, crawlerStats } from './crawlers.js';
import { Rig } from './crawlphysics.js';
import { CrawlRun, CrawlPilot, PENALTY, GHOST_DT } from './crawlrun.js';
import { Damage, Debris } from './damage.js';
import { ARENAS, DERBY_CARS, DERBY_TIME, Derby, DerbyAI, derbySlots, buildDerbyModel, derbyStats } from './derby.js';

const DRIVE_LABEL = { rwd: 'Rear drive', fwd: 'Front drive', '4wd': '4WD' };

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
sound.setVolume((() => { try { const v = JSON.parse(localStorage.getItem('tinytrucks.vol')); return typeof v === 'number' ? v : 1; } catch { return 1; } })());
const particles = new Particles(scene);
const skids = new SkidMarks(scene);
const debris = new Debris(scene);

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
  // crawler mode
  game: ['crawl', 'derby'].includes(store.get('game', 'race')) ? store.get('game', 'race') : 'race',
  rigIdx: store.get('rig', 0), courseIdx: store.get('course', 0),
  crawl: null, crawlPilot: null, crawlCam: store.get('crawlcam', 0), ghost: null,
  // demolition derby
  derbyIdx: store.get('derbyCar', 0), arenaIdx: store.get('arena', 0), derby: null, derbyFoes: DERBY_CARS.length - 1,
  // chosen paint per game mode (null = the vehicle's own color)
  paint: { race: store.get('paint', null), crawl: store.get('rigPaint', null), derby: store.get('derbyPaint', null) },
  insp: { yaw: 0.8, pitch: 0.35, dist: 6, idle: 0 },
};
const PAINTS = [null, 0xe53935, 0xff6d00, 0xffd600, 0x43a047, 0x00bfa5, 0x1e88e5, 0x3949ab, 0x8e24aa, 0xec407a, 0xf5f5f5, 0x263238];
const myPaint = () => S.paint[S.game] ?? undefined;
S.carIdx = clamp(S.carIdx, 0, VEHICLES.length - 1);
S.trackIdx = clamp(S.trackIdx, 0, TRACKS.length - 1);
S.rigIdx = clamp(S.rigIdx, 0, CRAWLERS.length - 1);
S.courseIdx = clamp(S.courseIdx, 0, COURSES.length - 1);
S.crawlCam = clamp(S.crawlCam, 0, 3);
S.derbyIdx = clamp(S.derbyIdx, 0, DERBY_CARS.length - 1);
S.arenaIdx = clamp(S.arenaIdx, 0, ARENAS.length - 1);

function disposeScene() {
  if (S.trackGroup) {
    scene.remove(S.trackGroup);
    S.trackGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    S.trackGroup = null;
  }
}

function loadTrack(idx, list = TRACKS, tag = 'r') {
  disposeScene();
  S.loadedKey = tag + idx;
  const def = list[idx];
  S.track = new Track(def);
  S.trackGroup = S.track.build();
  scene.add(S.trackGroup);
  const indoor = !!def.indoor;
  // weather
  makeWeather();
  S.flashIn = 4 + Math.random() * 6;
  applyShadowQuality();
  sound.rain(0);
  scene.fog = new THREE.Fog(def.fog, indoor ? 150 : 110, indoor ? 420 : 520);
  scene.background = new THREE.Color(def.fog);
  particles.clear();
  debris.clear();
  skids.clear();
  buildMinimap();
}
const ensureTrack = (idx) => { if (S.loadedKey !== 'r' + idx) loadTrack(idx); };
const ensureArena = (idx) => { if (S.loadedKey !== 'a' + idx) loadTrack(idx, ARENAS, 'a'); };
/** The scene for the menu's current mode and selection. */
const ensureScene = () => (S.game === 'crawl' ? ensureCourse(S.courseIdx) : S.game === 'derby' ? ensureArena(S.arenaIdx) : ensureTrack(S.trackIdx));
const showcase = () => (S.game === 'crawl' ? setupCrawlShowcase() : setupShowcase(S.paint[S.game] ?? undefined));
/** Selected vehicle / track index for the menu's mode. */
const curCar = () => (S.game === 'crawl' ? S.rigIdx : S.game === 'derby' ? S.derbyIdx : S.carIdx);
const curTrack = () => (S.game === 'crawl' ? S.courseIdx : S.game === 'derby' ? S.arenaIdx : S.trackIdx);

function clearCars() {
  for (const c of S.cars) scene.remove(c.model.root);
  S.cars = [];
  S.ais = [];
  S.player = null;
  S.derby = null;
}

/** Dents, scrapes and bent wheels (damage.js), sized to the vehicle. */
function attachDamage(c) {
  c.damage = new Damage(c.model, clamp((c.halfLen * 2) / 2.6, 0.8, 1.4));
}

/** Menu showcase: just the selected car on the grid. */
function setupShowcase(color) {
  clearCars();
  const entry = S.game === 'derby' ? DERBY_CARS[S.derbyIdx] : null;
  const spec = entry ? entry.spec : VEHICLES[S.carIdx];
  const model = entry ? buildDerbyModel(entry, color ?? undefined, 7) : buildVehicle(spec, color ?? undefined);
  const car = new Car(spec, S.track, model, { name: 'You', isPlayer: true });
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
  debris.clear();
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
  const player = new Car(pSpec, S.track, buildVehicle(pSpec, S.paint.race ?? undefined), { name: 'You', isPlayer: true });
  player.color = S.paint.race ?? pSpec.color;
  S.cars.push(player);
  S.player = player;
  S.cars.forEach((c, k) => {
    c.placeAt(S.track.gridSlot(k));
    c.lapsDone = 0;
    scene.add(c.model.root);
    attachDamage(c);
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
  store.set('game', 'race');
  endCrawl();
  ensureTrack(S.trackIdx);
  S.mpRace = false;
  document.body.classList.remove('mp');
  setupRace();
  beginCountdown();
}

/** Demolition derby: the player plus a mix of every other vehicle, backed up round the arena. */
function setupDerby() {
  resetRaceState();
  const me = DERBY_CARS[S.derbyIdx];
  const pool = DERBY_CARS.filter((e) => e !== me).sort(() => Math.random() - 0.5).slice(0, S.derbyFoes);
  pool.forEach((e, k) => {
    const car = new Car(e.spec, S.track, buildDerbyModel(e, undefined, AI_NUMBERS[k % AI_NUMBERS.length]), { name: e.spec.name });
    car.color = e.spec.color;
    S.cars.push(car);
  });
  const player = new Car(me.spec, S.track, buildDerbyModel(me, S.paint.derby ?? undefined, 7), { name: 'You', isPlayer: true });
  player.color = S.paint.derby ?? me.spec.color;
  S.cars.push(player);
  S.player = player;
  // a random spot each time, so you don't always start next to the same cars
  const slots = derbySlots(S.track, S.cars.length).sort(() => Math.random() - 0.5);
  S.cars.forEach((c, k) => {
    c.placeAt(slots[k]);
    c.lapsDone = 0;
    scene.add(c.model.root);
    attachDamage(c);
  });
  S.derby = new Derby(S.cars);
  S.ais = S.cars.filter((c) => c !== player).map((c, k, a) => new DerbyAI(c, S.derby, S.track, S.difficulty, (k + 0.5) / a.length));
  S.camYaw = player.yaw;
  camera.position.set(player.pos.x - Math.sin(player.yaw) * 8, player.pos.y + 4, player.pos.z - Math.cos(player.yaw) * 8);
}

function startDerby() {
  sound.init();
  enterMobileRaceView();
  S.game = 'derby';
  store.set('game', 'derby');
  store.set('derbyCar', S.derbyIdx);
  store.set('arena', S.arenaIdx);
  S.derbyFoes = +$('opt-foes').value;
  S.difficulty = +$('opt-diff').value;
  endCrawl();
  ensureArena(S.arenaIdx);
  S.mpRace = false;
  document.body.classList.remove('mp');
  setupDerby();
  beginCountdown();
}

function beginCountdown() {
  const crawl = !!S.crawl;
  $('hud-left').hidden = crawl; $('hud-speed').hidden = crawl;
  $('hud-crawl').hidden = !crawl; $('incline').hidden = !crawl;
  const roam = crawl && S.track?.roam;
  $('hud-hint').textContent = crawl ? `C camera · R reset${roam ? '' : ' (+15 s)'} · Space rear dig · M mute · Esc ${roam ? 'pause / quit' : 'pause'}` : S.derby ? 'C camera · R reset (−5 health) · M mute · Esc pause' : 'C camera · R reset · M mute · Esc pause';
  $('hud-pos-label').textContent = S.derby ? 'STILL RUNNING' : 'POSITION';
  $('hud-hp').hidden = !S.derby;
  $('touch-brake').textContent = crawl ? '◀ REVERSE' : '◀ BRAKE';
  for (const b of document.querySelectorAll('#results [data-action="restart"]')) b.textContent = crawl ? 'RUN AGAIN' : S.derby ? 'GO AGAIN' : 'RACE AGAIN';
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
  endCrawl();
  if (S.game === 'crawl') { S.game = 'race'; applyGameUI(); } // multiplayer is racing only (for now)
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
  endCrawl();
  ensureTrack(race.track);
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
/** Compact snapshot of the local car: [x,y,z, yaw, vx,vy,vz, steer, progress, laps, grounded, slip, handbrake, pitch]. */
function localState() {
  const p = S.player;
  if (!p || !S.mpRace) return null;
  return [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r3(p.poseYaw ?? p.yaw), r2(p.vel.x), r2(p.vel.y), r2(p.vel.z), r3(p.steerAngle),
    Math.round(p.progress * 10) / 10, p.lapsDone, p.grounded ? 1 : 0, Math.round(p.slip * 10) / 10, p.controls.handbrake ? 1 : 0, r3(p.pitch), r3(p.roll)];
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
    // pitch (sent from v0.8; older peers leave it out): drives the car's angle in the air
    c.pitch = st.length > 13 && b?.s.length > 13 ? lerp(13) : latest[13] ?? 0;
    // roll (from v0.8.4): a car rolling over on its owner's screen
    c.roll = st.length > 14 && b?.s.length > 14 ? lerpAngle(st[14], b.s[14], f) : latest[14] ?? 0;
    c.airWheel = c.forwardSpeed;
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
    if (S.loadedKey !== 'r' + track) { S.trackIdx = track; loadTrack(track); S.lobbyKey = null; }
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
  endCrawl();
  applyGameUI();
  ensureScene();
  showcase();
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
  if (racing && !p.finished && !S.mpPaused && !p.wrecked) {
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
  const onHit = (a, b, str, x, z, nx, nz) => {
    if (a === p || b === p) { sound.hit(str); input.rumble(Math.min(1, str / 12), 120); S.shake = Math.max(S.shake, Math.max(0, str - 5) * 0.008); }
    if (S.derby && racing) S.derby.carHit(a, b, str, x, z);
    crashFx(a, b, str, x, z, nx, nz);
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
      if (e.type === 'hit' && c === p) { sound.hit(e.strength); input.rumble(Math.min(1, e.strength / 14), 140); S.shake = Math.max(S.shake, Math.max(0, e.strength - 6) * 0.01); }
      if (e.type === 'hit' && e.wall) {
        c.damage?.dent(e.x, c.pos.y + c.cgH, e.z, e.dx, 0, e.dz, e.strength * 0.8);
        if (S.derby && racing) S.derby.wallHit(c, e.strength, e.x, e.z);
      }
      if (e.type === 'land') {
        if (c === p) { sound.hit(e.strength * 0.6); input.rumble(Math.min(1, e.strength / 16), 100); S.shake = Math.max(S.shake, Math.max(0, e.strength - 4) * 0.008); }
        burst(c, 14);
      }
      if (e.type === 'tumble') {
        burst(c, 20);
        c.damage?.dentLocal(0, c.topY, 0, 0, -1, 0, 12);       // roof crushed on the way over
        if (S.derby && racing) S.derby.rolled(c);
        if (c === p) { toast('ROLLED OVER!', 1.2); input.rumble(1, 260); S.shake = Math.max(S.shake, 0.12); }
      }
    }
    c.events.length = 0;
    emitEffects(c, dt);
    c.syncModel(dt);

    if (S.derby) { damageFx(c, dt); continue; }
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

  if (S.derby) updateDerby(racing, dt);
  if (S.resultsTimer > 0) {
    S.resultsTimer -= dt;
    if (S.resultsTimer <= 0 || S.cars.every((c) => c.finished)) { S.resultsTimer = -1; showResults(); }
  }
}

/** Derby rules: wrecks, the winner, how battered each car looks. */
function updateDerby(racing, dt) {
  const D = S.derby, p = S.player;
  if (racing) D.update(dt);
  for (const e of D.events) {
    if (e.type === 'wreck') {
      const c = e.car;
      burst(c, 26);
      sound.hit(16);
      for (let k = 0; k < 4; k++) debris.burst(c.pos.x, c.pos.y + c.cgH, c.pos.z, Math.random() - 0.5, Math.random() - 0.5, 14, [c.color ?? 0x888888, 0x222222]);
      if (c === p) {
        toast('💥 WRECKED!', 2.5);
        input.rumble(1, 400);
        S.shake = Math.max(S.shake, 0.15);
        if (S.resultsTimer < 0) S.resultsTimer = 3.5;
      } else if (e.by === p) toast(`💥 You wrecked ${c.name}!`, 1.6);
      else if (D.alive <= 5 && D.alive > 1) toast(`${c.name} is out · ${D.alive} left`, 1.4);
    }
    if (e.type === 'over') {
      const win = e.winner === p, key = `derbywins.${ARENAS[S.arenaIdx].id}`;
      if (win) store.set(key, store.get(key, 0) + 1);
      toast(win ? '🏆 LAST ONE RUNNING!' : D.time >= DERBY_TIME ? `⏱ TIME! ${e.winner.name} wins` : `🏆 ${e.winner.name} wins`, 3);
      if (win) sound.beep(880, 0.4);
      if (S.resultsTimer < 0) S.resultsTimer = 3.5;
    }
  }
  D.events.length = 0;
  for (const c of S.cars) c.damage?.setLevel(1 - c.hp / 100);
}

// smoke from a battered engine, fire from a wreck
const SMOKE = new THREE.Color(0.3, 0.3, 0.3), SOOT = new THREE.Color(0.1, 0.1, 0.1);
const FIRE = [new THREE.Color(1, 0.55, 0.1), new THREE.Color(1, 0.8, 0.25), new THREE.Color(0.95, 0.3, 0.05)];
const SPARK = new THREE.Color(1, 0.85, 0.4), _col = new THREE.Color();
function damageFx(c, dt) {
  const lvl = 1 - c.hp / 100;
  if (lvl < 0.45) return;
  const age = c.wrecked ? S.derby.time - c.wreckT : 0;
  const rate = c.wrecked ? 3 + 22 * Math.exp(-age / 8) : (lvl - 0.45) * 36;
  const n = rate * dt, count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), up = c.tumble ? 0.3 : c.topY * 0.75;
  const x = c.pos.x + fx * c.halfLen * 0.55, y = c.pos.y + up, z = c.pos.z + fz * c.halfLen * 0.55;
  _col.copy(SMOKE).lerp(SOOT, Math.min(1, (lvl - 0.45) * 2));
  for (let k = 0; k < count; k++) {
    particles.emit(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, c.vel.x * 0.3 + (Math.random() - 0.5) * 0.6, 1.4 + Math.random() * 1.2, c.vel.z * 0.3 + (Math.random() - 0.5) * 0.6, _col, 0.7, 1.5 + Math.random(), 2.4, 0.5);
  }
  if (c.wrecked && age < 14) {
    const f = 30 * dt * (1 - age / 14), m = Math.floor(f) + (Math.random() < f % 1 ? 1 : 0);
    for (let k = 0; k < m; k++) particles.emit(x + (Math.random() - 0.5) * 0.5, y - 0.1, z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.6, 2 + Math.random() * 1.5, (Math.random() - 0.5) * 0.6, FIRE[k % 3], 0.45, 0.35 + Math.random() * 0.25, 1.2, 0.85);
  }
}

/** A car-to-car crash: dents on both, sparks, and bits flying off a hard one. */
function crashFx(a, b, str, x, z, nx, nz) {
  if (str < 4) return;
  const y = (a.pos.y + a.cgH + b.pos.y + b.cgH) / 2;
  a.damage?.dent(x, a.pos.y + a.cgH, z, -nx, 0, -nz, str);
  b.damage?.dent(x, b.pos.y + b.cgH, z, nx, 0, nz, str);
  const sparks = Math.min(14, Math.floor(str));
  for (let k = 0; k < sparks; k++) particles.emit(x, y, z, (Math.random() - 0.5) * 7, 1 + Math.random() * 3, (Math.random() - 0.5) * 7, SPARK, 0.14, 0.25 + Math.random() * 0.2, 0, 1);
  if (str > 9) {
    const s = Math.random() < 0.5 ? 1 : -1;                        // thrown out sideways from the crash
    debris.burst(x, y, z, -nz * s, nx * s, str, [a.color ?? 0x888888, b.color ?? 0x888888, 0x1d1f22, 0x9fc7e8]);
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
  if (S.derby) {
    const D = S.derby, mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    table.replaceChildren(
      row(['Pos', 'Vehicle', 'Status', 'Wrecks', 'Damage dealt'], 'th'),
      ...D.standings().map((c, i) => row([ordinal(i + 1), c === S.player ? `${c.spec.name} (you)` : c.spec.name, c.wrecked ? `Wrecked at ${mmss(c.wreckT)}` : `Running · ${Math.ceil(c.hp)}%`, String(c.kos), String(Math.round(c.dealt))], 'td', c === S.player ? 'you' : '')),
    );
  } else table.replaceChildren(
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
/** The car model's bounding box in its own frame (measured once per car, at rest). */
function boxOf(car) {
  if (car.localBox) return car.localBox;
  const root = car.model.root, pos = root.position.clone(), rot = root.rotation.clone();
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);
  car.localBox = new THREE.Box3().setFromObject(root);
  root.position.copy(pos); root.rotation.copy(rot);
  root.updateMatrixWorld(true);
  return car.localBox;
}
/** How far the model reaches ahead of the car's centre. */
const noseOf = (car) => boxOf(car).max.z;
/** Is world point (x, y, z) inside car's model box, grown by `pad`? */
function insideCar(car, x, y, z, pad) {
  const b = boxOf(car), dx = x - car.pos.x, dz = z - car.pos.z, s = Math.sin(car.yaw), c = Math.cos(car.yaw);
  const lz = dx * s + dz * c, lx = dx * c - dz * s, ly = y - car.pos.y;
  return lx > b.min.x - pad && lx < b.max.x + pad && lz > b.min.z - pad && lz < b.max.z + pad && ly > b.min.y - pad && ly < b.max.y + pad;
}
/**
 * Keep the camera out of other cars: chase cameras pull in towards the player when a car is in
 * the way; if the camera still ends up inside one (bumper cam in a crash), that car is hidden.
 */
function cameraClearOfCars(p, lookFrom, chase, dt = 0) {
  const others = S.cars.filter((c) => c !== p && c.model.root.parent && c.model.root.visible);
  if (chase) {
    const ax = lookFrom.x, ay = lookFrom.y, az = lookFrom.z, bx = camera.position.x, by = camera.position.y, bz = camera.position.z;
    // first blocked point along the line from the player to the camera (as a fraction), or 1
    const clear = (lift) => {
      for (let k = 1; k <= 12; k++) {
        const t = k / 12, x = ax + (bx - ax) * t, y = ay + (by + lift - ay) * t, z = az + (bz - az) * t;
        if (others.some((c) => insideCar(c, x, y, z, 0.35))) return (k - 1) / 12;
      }
      return 1;
    };
    // target: rise over the car in the way; only if that is blocked too, pull in towards the player
    let lift = 0, pull = 1;
    if (others.length && clear(0) < 1) {
      lift = [0.8, 1.6, 2.4].find((l) => clear(l) === 1) ?? 2.4;
      if (clear(lift) < 1) pull = Math.max(0.25, clear(lift));
    }
    // ease towards it (rising quickly, settling back slowly) instead of snapping every frame
    const kUp = 1 - Math.exp(-dt * 6), kDown = 1 - Math.exp(-dt * 1.5);
    S.camLift += (lift - S.camLift) * (lift > S.camLift ? kUp : kDown);
    S.camPull += (pull - S.camPull) * (pull < S.camPull ? kUp : kDown);
    const t = S.camPull;
    camera.position.set(ax + (bx - ax) * t, ay + (by + S.camLift - ay) * t, az + (bz - az) * t);
  }
  if (!others.length) return;
  for (const c of others) if (insideCar(c, camera.position.x, camera.position.y, camera.position.z, 0.35)) { c.model.root.visible = false; S.camHidden.push(c); }
}
const lookV = new THREE.Vector3();
function updateCamera(dt) {
  const p = S.player;
  if (!p) return;
  let fov = 65;
  camera.up.set(0, 1, 0);
  // cars hidden last frame because the camera was inside them come back
  for (const c of S.camHidden || []) c.model.root.visible = true;
  S.camHidden = [];
  if (S.mode === 'inspect') {
    fov = inspectCamera(p, dt);
  } else if (S.mode === 'menu' || S.mode === 'mp') {
    S.orbit += dt * 0.25;
    const r = p.spec.body === 'monster' ? 7.5 : p.spec.top ? 6.5 : 6;
    camera.position.set(p.pos.x + Math.cos(S.orbit) * r, p.pos.y + 2.4, p.pos.z + Math.sin(S.orbit) * r);
    if (S.track.isCourse) camera.position.y = Math.max(camera.position.y, S.track.height(camera.position.x, camera.position.z) + 1);
    camera.lookAt(p.pos.x, p.pos.y + 0.6, p.pos.z);
  } else if (S.crawl) {
    fov = updateCrawlCamera(dt);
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
      // the camera's own smoothed path, kept apart from the dodge-other-cars offset below so the
      // two never feed back into each other (that made it shudder when bumped)
      if (!S.camBase || S.camBaseKey !== `${S.raceId}|${mode}`) { S.camBase = camera.position.clone(); S.camBaseKey = `${S.raceId}|${mode}`; S.camLift = 0; S.camPull = 1; }
      S.camBase.lerp(tmpV, 1 - Math.exp(-dt * 10));
      camera.position.copy(S.camBase);
      lookV.set(p.pos.x + fx * 2.5, p.pos.y + 0.8 * big, p.pos.z + fz * 2.5);
      cameraClearOfCars(p, tmpV.set(p.pos.x, p.pos.y + 0.8 * big, p.pos.z), true, dt);
      camera.lookAt(lookV);
      fov = 64 + Math.min(14, p.speed * 0.35);
    } else if (mode === 2) {
      // just ahead of the car's own nose, so its grille and lamps stay out of the shot
      const h = p.spec.ride + 0.55 * big + (p.spec.body === 'monster' ? 0.5 : 0);
      const ahead = noseOf(p) + 0.08;
      camera.position.set(p.pos.x + fx * ahead, p.pos.y + h, p.pos.z + fz * ahead);
      cameraClearOfCars(p, null, false);
      camera.lookAt(p.pos.x + fx * (ahead + 11), p.pos.y + h - 0.4, p.pos.z + fz * (ahead + 11));
      fov = 72 + Math.min(12, p.speed * 0.3);
    } else {
      camera.position.copy(S.track.standCam);
      camera.lookAt(p.pos.x, p.pos.y + 0.4, p.pos.z);
      const dist = camera.position.distanceTo(p.pos);
      fov = clamp((2 * Math.atan(9 / dist) * 180) / Math.PI, 7, 60);
    }
    if (S.shake > 0.001) {
      // a short smooth wobble on hard hits only (white-noise jitter was distracting)
      const t = performance.now() / 1000, sh = Math.min(0.12, S.shake);
      camera.position.x += Math.sin(t * 29) * sh * 0.5;
      camera.position.y += Math.sin(t * 23 + 1.3) * sh * 0.5;
      S.shake *= Math.exp(-dt * 10);
    }
  }
  // Portrait screens: widen the vertical FOV so the horizontal view stays usable
  if (camera.aspect < 1 && (S.crawl ? S.crawlCam : S.camMode) !== 3) {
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
  if (tr.def.arena) return;                       // derby arenas have no start line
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
    g.fillStyle = c.wrecked ? '#444' : (c.mapColor ||= '#' + new THREE.Color(c.color ?? 0xffffff).getHexString());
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

function updateDerbyHud() {
  const p = S.player, D = S.derby;
  setHud('hud-pos', D.alive);
  setHud('hud-lap', p.wrecked ? 'WRECKED' : `HEALTH ${Math.ceil(p.hp)}%`);
  const left = Math.ceil(Math.max(0, DERBY_TIME - D.time));
  setHud('hud-time', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
  if (hudCache.best !== 'ko' + p.kos) { hudCache.best = 'ko' + p.kos; $('hud-best').textContent = `WRECKS ${p.kos}`; }
  const hp = Math.round(p.hp);
  if (hudCache.hp !== hp) {
    hudCache.hp = hp;
    const bar = $('hud-hp').firstElementChild;
    bar.style.width = hp + '%';
    bar.style.background = hp > 60 ? '#43d65a' : hp > 30 ? '#ffc107' : '#ff3d2e';
  }
  setHud('hud-kmh', Math.round(p.speed * 2.2));
  drawMinimap();
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
function makeThumbs(list = VEHICLES, build = (spec) => buildVehicle(spec), bigOf = (spec) => ({ monster: 1.35, crawler: 1.2, stadium: 1.12 }[spec.body] ?? 1), lookY = (spec, big) => 0.45 * big) {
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
  for (const spec of list) {
    const m = build(spec);
    sc.add(m.root);
    m.root.rotation.y = 0.35;
    const big = bigOf(spec);
    cam.position.set(2.7 * big, 1.5 * big, 3.2 * big);
    cam.lookAt(0, lookY(spec, big), 0);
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
  pick('car-prev', () => { selectCar(curCar() - 1); S.menuRow = 0; });
  pick('car-next', () => { selectCar(curCar() + 1); S.menuRow = 0; });
  pick('track-prev', () => { selectTrack(curTrack() - 1); S.menuRow = 1; });
  pick('track-next', () => { selectTrack(curTrack() + 1); S.menuRow = 1; });
  for (const b of document.querySelectorAll('#mode-row .mode')) b.onclick = () => { sound.init(); setGame(b.dataset.game); };
  // swipe the preview left/right on touch screens
  for (const [view, sel, get] of [['car-view', selectCar, curCar], ['track-view', selectTrack, curTrack]]) {
    let x0 = null;
    $(view).addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    $(view).addEventListener('pointerup', (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 30) { sound.init(); sel(get() + (dx < 0 ? 1 : -1)); refreshMenu(); }
    });
  }
  $('btn-start').onclick = () => (S.game === 'crawl' ? startCrawl() : S.game === 'derby' ? startDerby() : startRace());
  // derby: "All" opponents means every other vehicle in the game
  const all = $('opt-foes').options[0];
  all.value = String(DERBY_CARS.length - 1);
  all.textContent = `All (${DERBY_CARS.length - 1})`;
  $('btn-view').onclick = (e) => { e.stopPropagation(); sound.init(); openInspect(); };
  $('btn-view').addEventListener('pointerdown', (e) => e.stopPropagation());
  $('insp-back').onclick = () => closeInspect();
  setupInspectPointer();
  // model editor: only offered when the game runs on the dev machine, and only with the words
  const devHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && !native;
  $('edit-link').hidden = !devHost;
  $('edit-link').onclick = (e) => {
    e.preventDefault();
    const w = prompt('Enter the words to open the model editor');
    if (w != null && w.trim().toLowerCase().replace(/[’`]/g, "'") === "let's edit") { sessionStorage.setItem('tt-edit', 'ok'); location.href = 'editor/'; }
    else if (w != null) toast('Not quite', 1.2);
  };
  $('btn-mp').onclick = () => openMultiplayer();
  for (const id of ['opt-laps', 'opt-ai', 'opt-diff', 'opt-gfx', 'opt-ghost', 'opt-vol', 'opt-foes']) $(id).addEventListener('change', (e) => e.target.blur());
  $('opt-vol').value = String(sound.volume);
  $('opt-vol').addEventListener('change', (e) => setVolume(+e.target.value));
  $('opt-ghost').value = store.get('ghost', true) ? '1' : '0';
  $('opt-ghost').addEventListener('change', (e) => store.set('ghost', e.target.value === '1'));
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
  if (S.game === 'crawl') { S.rigIdx = (i + CRAWLERS.length) % CRAWLERS.length; if (S.mode === 'menu') setupCrawlShowcase(); return; }
  if (S.game === 'derby') { S.derbyIdx = (i + DERBY_CARS.length) % DERBY_CARS.length; if (S.mode === 'menu') showcase(); return; }
  S.carIdx = (i + VEHICLES.length) % VEHICLES.length;
  if (S.mode === 'menu') setupShowcase();
}
function selectTrack(i) {
  if (S.game === 'crawl') {
    S.courseIdx = (i + COURSES.length) % COURSES.length;
    if (S.mode === 'menu') { ensureCourse(S.courseIdx); setupCrawlShowcase(); }
    return;
  }
  if (S.game === 'derby') {
    S.arenaIdx = (i + ARENAS.length) % ARENAS.length;
    if (S.mode === 'menu') { ensureArena(S.arenaIdx); showcase(); }
    return;
  }
  S.trackIdx = (i + TRACKS.length) % TRACKS.length;
  if (S.mode === 'menu') { ensureTrack(S.trackIdx); setupShowcase(); }
}

// The mode switch is drawn at the top but sits last in the focus order, so "up" from the
// vehicle row wraps onto it.
const menuRows = () => (S.game === 'crawl'
  ? ['car', 'paint', 'track', 'opt-ghost', 'opt-vol', 'opt-gfx', 'btn-start', 'mode']
  : S.game === 'derby'
    ? ['car', 'paint', 'track', 'opt-foes', 'opt-diff', 'opt-vol', 'opt-gfx', 'btn-start', 'mode']
    : ['car', 'paint', 'track', 'opt-laps', 'opt-ai', 'opt-diff', 'opt-vol', 'opt-gfx', 'btn-start', 'btn-mp', 'mode']);
const GAMES = ['race', 'crawl', 'derby'];

/** Switch the menu between racing, crawling and the demolition derby. */
function setGame(g) {
  if (!GAMES.includes(g)) return;
  const onMode = menuRows()[S.menuRow] === 'mode';
  if (S.game !== g) {
    S.game = g;
    store.set('game', g);
    applyGameUI();
    if (S.mode === 'menu') { ensureScene(); showcase(); }
  }
  if (onMode) S.menuRow = menuRows().indexOf('mode');
  S.menuRow = clamp(S.menuRow, 0, menuRows().length - 1);
  refreshMenu();
}
function applyGameUI() {
  const g = S.game, crawl = g === 'crawl', derby = g === 'derby';
  document.body.classList.toggle('crawl', crawl);
  document.body.classList.toggle('derby', derby);
  // race options that also apply to the derby carry the class derby-too
  for (const e of document.querySelectorAll('.race-only')) e.hidden = crawl || (derby && !e.classList.contains('derby-too'));
  for (const e of document.querySelectorAll('.crawl-only')) e.hidden = !crawl;
  for (const e of document.querySelectorAll('.derby-only')) e.hidden = !derby;
  for (const id of GAMES) { const on = id === g; $('mode-' + id).classList.toggle('on', on); $('mode-' + id).setAttribute('aria-checked', on); }
  $('car-h').textContent = crawl ? 'Rig' : 'Vehicle';
  $('track-h').textContent = crawl ? 'Course' : derby ? 'Arena' : 'Track';
  $('btn-start').textContent = crawl ? 'START RUN' : derby ? 'START DERBY' : 'START RACE';
}

function refreshMenu() {
  document.querySelectorAll('#menu .focused').forEach((e) => e.classList.remove('focused'));
  const row = menuRows()[S.menuRow];
  const el = row === 'car' ? $('car-picker') : row === 'track' ? $('track-picker') : row === 'mode' ? $('mode-row') : row === 'paint' ? $('car-paint') : $(row);
  drawSwatches();
  if (el && (input.lastDevice === 'keyboard' || input.lastDevice === 'gamepad')) el.classList.add('focused');
  if (S.game === 'crawl') { refreshCrawlMenu(); return; }
  if (S.game === 'derby') { refreshDerbyMenu(); return; }
  const v = VEHICLES[S.carIdx], t = TRACKS[S.trackIdx];
  drawThumb('car-thumb', paintedThumb(v, S.carIdx) || menuThumbs[S.carIdx]);
  drawThumb('track-thumb', trackThumbs[S.trackIdx]);
  $('car-name').textContent = v.name;
  $('car-kind').textContent = `${v.kind} · ${DRIVE_LABEL[v.drive] ?? '4WD'}`;
  $('car-count').textContent = `${S.carIdx + 1} / ${VEHICLES.length}`;
  $('track-name').textContent = t.name;
  $('track-desc').textContent = t.desc;
  $('track-count').textContent = `${S.trackIdx + 1} / ${TRACKS.length}`;
  const best = store.get(`best.${t.id}.${v.id}`, null);
  $('track-best').textContent = best ? `Your best lap here: ${fmt(best)}` : '';
  const stats = vehicleStats(v);
  $('car-stats').innerHTML = Object.entries(stats).map(([k, x]) =>
    `<div class="stat">${k}<div class="bar"><i style="width:${Math.round(clamp(x, 0.05, 1) * 100)}%"></i></div></div>`).join('');
}

function menuEvent(ev) {
  const rows = menuRows(), row = rows[S.menuRow];
  const dir = ev === 'left' || ev === 'nav-left' ? -1 : ev === 'right' || ev === 'nav-right' ? 1 : 0;
  const crawl = S.game === 'crawl';
  if (ev === 'up' || ev === 'nav-up') S.menuRow = (S.menuRow + rows.length - 1) % rows.length;
  else if (ev === 'down' || ev === 'nav-down') S.menuRow = (S.menuRow + 1) % rows.length;
  else if (row === 'mode' && (dir || ev === 'confirm')) { sound.init(); setGame(GAMES[(GAMES.indexOf(S.game) + (dir || 1) + GAMES.length) % GAMES.length]); sound.beep(520, 0.05, 0.08); return; }
  else if (dir) {
    if (row === 'car') selectCar(curCar() + dir);
    else if (row === 'paint') { const i = PAINTS.indexOf(S.paint[S.game] ?? null); setPaint(PAINTS[(i + dir + PAINTS.length) % PAINTS.length]); }
    else if (row === 'track') selectTrack(curTrack() + dir);
    else if (row.startsWith('opt')) {
      const sel = $(row);
      sel.selectedIndex = clamp(sel.selectedIndex + dir, 0, sel.options.length - 1);
      sel.dispatchEvent(new Event('change')); // controller changes apply like mouse/touch ones
    }
  } else if (ev === 'confirm') { if (row === 'btn-mp') openMultiplayer(); else if (row === 'car' || row === 'paint') openInspect(); else if (crawl) startCrawl(); else if (S.game === 'derby') startDerby(); else startRace(); return; }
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
  else if (a === 'restart') (S.crawl ? startCrawl() : S.derby ? startDerby() : startRace());
  else if (a === 'menu') goMenu();
}

/** Master volume (menu option, M key), remembered per device. */
function setVolume(v) {
  sound.setVolume(v);
  store.set('vol', v);
  const sel = $('opt-vol');
  if (sel && [...sel.options].some((o) => +o.value === v)) sel.value = String(v);
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev === 'mute') {
      if (sound.volume > 0) { S.volBeforeMute = sound.volume; setVolume(0); toast('🔇 Sound off', 1.2); }
      else { setVolume(S.volBeforeMute || 1); toast('🔊 Sound on', 1.2); }
      continue;
    }
    if (S.mode === 'inspect') { inspectEvent(ev); continue; }
    if (S.mode === 'menu' && ev === 'camera') { openInspect(); continue; }
    if (S.mode === 'menu') menuEvent(ev);
    else if ((S.mode === 'race' || S.mode === 'countdown') && !S.mpPaused) {
      if (ev === 'pause') {
        pauseGame();
      } else if (ev === 'camera' && S.crawl) {
        S.crawlCam = (S.crawlCam + 1) % CRAWL_CAMS.length;
        store.set('crawlcam', S.crawlCam);
        toast('📷 ' + CRAWL_CAMS[S.crawlCam], 1);
      } else if (ev === 'camera') {
        S.camMode = (S.camMode + 1) % CAM_MODES.length;
        store.set('cam', S.camMode);
        toast('📷 ' + CAM_MODES[S.camMode], 1);
      } else if (ev === 'reset' && S.crawl) {
        if (S.mode === 'race') for (const e of S.crawl.reset('RESET')) crawlEvent(e);
      } else if (ev === 'reset' && S.mode === 'race' && !S.player.finished && !S.player.wrecked) {
        S.player.respawn();
        S.derby?.hurt(S.player, 5);
      }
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
    if (S.mode === 'inspect') closeInspect();
    else if (S.mode === 'race' || S.mode === 'countdown') pauseGame();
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
// Crawler mode: courses.js (terrain, gates), crawlers.js (rigs), crawlphysics.js (rigid-body
// physics), crawlrun.js (gates, penalties, ghost). Solo runs against your best-run ghost.
// ---------------------------------------------------------------------------
const CRAWL_CAMS = ['Chase', 'High chase', 'Cab', 'Spotter'];
const courseCache = [];
const getCourse = (i) => (courseCache[i] ||= new Course(COURSES[i]));
const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion();
const SPLASH = new THREE.Color(0.85, 0.92, 0.95);

function loadCourse(idx) {
  disposeScene();
  S.loadedKey = 'c' + idx;
  const c = getCourse(idx);
  S.track = c;
  S.trackGroup = c.build();
  scene.add(S.trackGroup);
  makeWeather();
  applyShadowQuality();
  sound.rain(0);
  const indoor = !!c.def.indoor;
  scene.fog = new THREE.Fog(c.def.fog, indoor ? 70 : 60, indoor ? 260 : 320);
  scene.background = new THREE.Color(c.def.fog);
  S.crawlDust = new THREE.Color(c.theme.dust);
  particles.clear();
  skids.clear();
  buildCrawlMap();
}
function ensureCourse(idx) { if (S.loadedKey !== 'c' + idx) loadCourse(idx); }

/** Menu showcase: the selected rig parked at the start of the selected course. */
function setupCrawlShowcase() {
  clearCars();
  removeGhost();
  const spec = CRAWLERS[S.rigIdx], c = S.track;
  const rig = new Rig(spec, c, buildCrawler(spec, { color: S.paint.crawl ?? undefined }));
  rig.place(c.start.x, c.start.z, c.start.yaw);
  for (let i = 0; i < 90; i++) rig.step(1 / 60);
  rig.syncModel();
  scene.add(rig.model.root);
  S.cars = [rig];
  S.player = rig;
  for (const q of c.gates) { q.passed = q.missed = false; }
  syncGates();
}

function removeGhost() {
  if (S.ghost) scene.remove(S.ghost.model.root);
  S.ghost = null;
}
/** Leave crawler gameplay (going to the menu, a race or multiplayer). */
function endCrawl() {
  saveRoamBest();
  S.crawl = null;
  S.crawlPilot = null;
  removeGhost();
}

/** Free roam: keep this run's records as the best for this course and rig, where better. */
function saveRoamBest() {
  const run = S.crawl, b = S.roamBest;
  if (!run?.course.roam || !b) return;
  for (const k of ['climb', 'tilt', 'height']) b[k] = Math.max(b[k], run.stats[k]);
  store.set('crawlroam.' + S.crawlKey, b);
}

function startCrawl() {
  sound.init();
  enterMobileRaceView();
  S.game = 'crawl';
  store.set('game', 'crawl');
  store.set('rig', S.rigIdx);
  store.set('course', S.courseIdx);
  ensureCourse(S.courseIdx);
  resetRaceState();
  endCrawl();
  S.mpRace = false;
  document.body.classList.remove('mp');
  const spec = CRAWLERS[S.rigIdx], c = S.track;
  const model = buildCrawler(spec, { color: S.paint.crawl ?? undefined });
  S.crawl = new CrawlRun(c, spec, model);
  const rig = S.crawl.rig;
  scene.add(model.root);
  for (let i = 0; i < 60; i++) rig.step(1 / 60); // settle onto the ground before the countdown
  rig.syncModel();
  S.cars = [rig];
  S.player = rig;
  S.crawlKey = `${COURSES[S.courseIdx].id}.${spec.id}`;
  S.best = store.get('crawlbest.' + S.crawlKey, null);
  S.roamBest = c.roam ? store.get('crawlroam.' + S.crawlKey, { climb: 0, tilt: 0, height: 0 }) : null;
  const frames = $('opt-ghost').value === '1' ? store.get('crawlghost.' + S.crawlKey, null) : null;
  if (Array.isArray(frames) && frames.length > 2) {
    S.ghost = { frames, model: buildCrawler(spec, { ghost: true }) };
    scene.add(S.ghost.model.root);
    updateGhost();
  }
  S.crawlRolledToast = false;
  S.roamSpot = null;
  syncGates();
  S.camYaw = rig.yaw;
  camera.position.set(rig.pos.x - Math.sin(rig.yaw) * 6, rig.pos.y + 3, rig.pos.z - Math.cos(rig.yaw) * 6);
  beginCountdown();
}

function syncGates() {
  const run = S.crawl, c = S.track;
  if (!c?.isCourse) return;
  c.gates.forEach((q, k) => c.setGateState(q, q.passed ? 'passed' : q.missed ? 'missed' : k === (run ? run.next : 0) ? 'next' : 'idle'));
}

function updateCrawl(dt) {
  const run = S.crawl, rig = run.rig, ctl = rig.controls;
  const live = S.mode === 'race' && !run.finished;
  if (live && S.crawlPilot) S.crawlPilot.update(dt);
  else if (live) {
    ctl.steer = input.steer; ctl.throttle = input.throttle; ctl.brake = input.brake; ctl.handbrake = input.handbrake;
  } else { ctl.steer = 0; ctl.throttle = 0; ctl.brake = 0; ctl.handbrake = false; }
  if (S.mode === 'race') { for (const e of run.update(dt)) crawlEvent(e); }
  else rig.step(dt); // countdown / results: the physics keeps running, the clock doesn't
  if (S.mode === 'race' && run.rolled && !run.finished) {
    if (!S.crawlRolledToast && !run.flip) { toast('ROLLED OVER — hold on…', 1.5); S.crawlRolledToast = true; }
  } else S.crawlRolledToast = false;
  // knocks against solid scenery; tyres flatten the flowers / ferns they roll over
  for (const e of rig.events) if (e.type === 'hit') { sound.hit(e.strength); input.rumble(Math.min(1, e.strength / 12), 120); }
  rig.events.length = 0;
  if (S.track.cover?.length) for (const w of rig.wheels) if (w.contact) S.track.crush(w.cp.x, w.cp.z, rig.spec.wheelW * 0.6);
  rig.syncModel();
  crawlEffects(rig, dt);
  updateGhost();
  if (S.resultsTimer > 0) {
    S.resultsTimer -= dt;
    if (S.resultsTimer <= 0) { S.resultsTimer = -1; showCrawlResults(); }
  }
}

function crawlEvent(e) {
  const c = S.track;
  if (e.type === 'gate') { sound.beep(660, 0.12, 0.12); toast(`GATE ${e.gate + 1} ✓`, 0.9); }
  else if (e.type === 'touch') { sound.hit(4); c.wobble(c.gates[e.gate], e.side); input.rumble(0.3, 100); toast(e.text, 1.4); }
  else if (e.type === 'miss') { sound.beep(220, 0.25); toast(e.text, 1.8); }
  else if (e.type === 'reset') { sound.beep(300, 0.2); toast(e.text, 1.6); S.camYaw = S.player.yaw; }
  else if (e.type === 'flip') { sound.beep(440, 0.15, 0.1); input.rumble(0.5, 160); toast(e.text, 1.8); }
  else if (e.type === 'finish') finishCrawl(e);
  else if (e.type === 'record') {
    // free roam: a new 5° step on a climb or a side tilt; kept per course and rig
    const b = S.roamBest, st = S.crawl.stats, better = st[e.key] > b[e.key] + 0.5;
    sound.beep(better ? 880 : 700, 0.1, 0.1);
    toast(better ? `🏆 ${e.text} — new best` : e.text, 1.4);
    if (better) { for (const k of ['climb', 'tilt', 'height']) b[k] = Math.max(b[k], st[k]); store.set('crawlroam.' + S.crawlKey, b); }
  }
  syncGates();
}

function finishCrawl(e) {
  const run = S.crawl;
  sound.beep(880, 0.4);
  if (e.timeout) toast('⏱ TIME LIMIT', 2.5);
  else {
    const sc = run.score, better = S.best == null || sc < S.best;
    if (better) {
      S.best = Math.round(sc * 1000) / 1000;
      store.set('crawlbest.' + S.crawlKey, S.best);
      store.set('crawlghost.' + S.crawlKey, run.ghost);
    }
    toast(better ? `🏆 NEW BEST  ${fmt(sc)}` : `FINISHED  ${fmt(sc)}`, 3);
  }
  S.resultsTimer = 3;
}

function showCrawlResults() {
  S.mode = 'results';
  sound.silence();
  const run = S.crawl, P = PENALTY;
  const row = (cells, cls = '') => {
    const tr = document.createElement('tr');
    if (cls) tr.className = cls;
    for (const text of cells) { const c = document.createElement('td'); c.textContent = text; tr.appendChild(c); }
    return tr;
  };
  const th = document.createElement('tr');
  for (const t of [COURSES[S.courseIdx].name, run.spec.name]) { const c = document.createElement('th'); c.textContent = t; th.appendChild(c); }
  $('results-table').replaceChildren(th,
    row(['Time', fmt(run.time) + (run.dnf ? '  (time limit)' : '')]),
    row([`Gate markers touched (+${P.touch} s)`, `${run.pen.touch}  → +${run.pen.touch * P.touch} s`]),
    row([`Resets (+${P.reset} s)`, `${run.pen.reset}  → +${run.pen.reset * P.reset} s`]),
    row([`Roll-overs (+${P.flip} s)`, `${run.pen.flip}  → +${run.pen.flip * P.flip} s`]),
    row([`Skipped gates (+${P.miss} s)`, `${run.pen.miss}  → +${run.pen.miss * P.miss} s`]),
    row(['Score', run.dnf ? 'DNF' : fmt(run.score)], 'you'),
    row(['Your best', S.best == null ? '—' : fmt(S.best)]),
  );
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  showScreen('results');
}

/** Dust from spinning tyres, spray from wheels in the water. */
function crawlEffects(rig, dt) {
  const c = S.track;
  for (const w of rig.wheels) {
    if (!w.contact) continue;
    const wet = c.waterDepth(w.cp.x, w.cp.z) > 0.03;
    const rate = wet ? (rig.speed > 0.8 ? rig.speed * 3 : 0) : w.slip > 0.8 ? Math.min(30, w.slip * 9) : 0;
    const n = rate * dt, count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    for (let k = 0; k < count; k++) {
      particles.emit(w.cp.x, (wet ? c.waterY : w.cp.y) + 0.08, w.cp.z,
        (Math.random() - 0.5) * 1.4, 0.6 + Math.random() * (wet ? 2.4 : 1), (Math.random() - 0.5) * 1.4,
        wet ? SPLASH : S.crawlDust, wet ? 0.18 : 0.5, wet ? 0.35 + Math.random() * 0.2 : 0.5 + Math.random() * 0.4, wet ? 0.8 : 2, wet ? 0.8 : 0.45);
    }
  }
}

/** Best-run ghost: interpolate its recorded centre of mass + orientation at the run's clock. */
function updateGhost() {
  const g = S.ghost;
  if (!g) return;
  const t = S.mode === 'countdown' ? 0 : S.crawl.time, fr = g.frames;
  const f = t / GHOST_DT, i = Math.min(fr.length - 1, Math.floor(f)), j = Math.min(fr.length - 1, i + 1), u = Math.min(1, f - i);
  const a = fr[i], b = fr[j];
  tmpQ.set(a[3], a[4], a[5], a[6]).normalize().slerp(tmpQ2.set(b[3], b[4], b[5], b[6]).normalize(), u);
  const root = g.model.root;
  root.quaternion.copy(tmpQ);
  root.position.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u)
    .add(tmpV.set(0, -S.crawl.spec.comY, 0).applyQuaternion(tmpQ));
}

function updateCrawlCamera(dt) {
  const rig = S.player, c = S.track, mode = S.crawlCam, p = rig.pos;
  const f = rig.forward, yaw = Math.atan2(f.x, f.z);
  let d = S.camYaw - yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  S.camYaw = yaw + d * Math.exp(-dt * 2.5);
  const fx = Math.sin(S.camYaw), fz = Math.cos(S.camYaw);
  let fov = 60;
  if (mode === 0 || mode === 1) {
    const dist = mode === 0 ? 5.4 : 8.5, h = mode === 0 ? 2.6 : 6;
    tmpV.set(p.x - fx * dist, p.y + h, p.z - fz * dist);
    // keep the rig in sight over rocks: lift the camera until the line of sight clears the ground
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, x = p.x + (tmpV.x - p.x) * t, z = p.z + (tmpV.z - p.z) * t, y = p.y + 0.3 + (tmpV.y - p.y - 0.3) * t;
      const g = c.height(x, z) + 0.4;
      if (y < g) tmpV.y += (g - y) / t;
    }
    tmpV.y = Math.max(tmpV.y, c.height(tmpV.x, tmpV.z) + 0.8, c.waterY != null ? c.waterY + 0.6 : -Infinity);
    camera.position.lerp(tmpV, 1 - Math.exp(-dt * 6));
    camera.lookAt(lookV.set(p.x + fx * 1.5, p.y + 0.3, p.z + fz * 1.5));
  } else if (mode === 2) {
    // cab: rides the chassis, pitch and roll included
    rig.toWorld(0, rig.spec.top * 0.85, rig.spec.hullL * 0.4, tmpV);
    camera.position.copy(tmpV);
    camera.up.copy(rig.up);
    camera.lookAt(lookV.copy(tmpV).addScaledVector(f, 6).addScaledVector(rig.up, -0.7));
    fov = 75;
  } else {
    // spotter: standing beside the trail at the next gate, watching the rig come
    const run = S.crawl;
    if (c.roam) {
      // free roam: the spotter walks over to stand ~6 m off the rig's side when it gets far away
      const sp = (S.roamSpot ||= { x: p.x + 6, z: p.z });
      if (Math.hypot(sp.x - p.x, sp.z - p.z) > 11) { const y = rig.yaw + Math.PI / 2; sp.x = p.x + Math.sin(y) * 6 + Math.sin(rig.yaw) * 3; sp.z = p.z + Math.cos(y) * 6 + Math.cos(rig.yaw) * 3; }
      tmpV.set(sp.x, 0, sp.z);
    } else {
      const q = c.gates[Math.min(run.next, c.gates.length - 1)], side = q.k % 2 ? 1 : -1;
      tmpV.set(q.x + q.tz * side * 5 - q.tx * 2.5, 0, q.z - q.tx * side * 5 - q.tz * 2.5);
    }
    tmpV.y = c.height(tmpV.x, tmpV.z) + 2.4;
    camera.position.lerp(tmpV, 1 - Math.exp(-dt * 3));
    camera.lookAt(p.x, p.y + 0.2, p.z);
    fov = clamp((2 * Math.atan(4.5 / camera.position.distanceTo(p)) * 180) / Math.PI, 18, 60);
  }
  if (S.shake > 0.001) S.shake *= Math.exp(-dt * 8);
  return fov;
}

function updateCrawlHud() {
  const run = S.crawl, c = S.track;
  if (c.roam) {
    // free roam: this run's records, with your best on this course in this rig
    const st = run.stats, b = S.roamBest, d = (x) => `${Math.round(x)}°`;
    const t = Math.floor(run.time);
    setHud('hud-lap', 'FREE ROAM');
    setHud('hud-time', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    if (hudCache.best !== 'roam') { hudCache.best = 'roam'; $('hud-best').textContent = 'no gates · no clock'; }
    setHud('hud-pen', `CLIMB ${d(st.climb)}  ·  BEST ${d(Math.max(b.climb, st.climb))}`);
    setHud('hud-score', `TILT ${d(st.tilt)}  ·  BEST ${d(Math.max(b.tilt, st.tilt))}  ·  UP ${st.height.toFixed(1)} m`);
    drawIncline(run.rig);
    drawCrawlMap();
    return;
  }
  setHud('hud-lap', run.finished ? (run.dnf ? 'TIME LIMIT' : 'FINISHED') : `GATE ${Math.min(run.next + 1, c.gates.length)}/${c.gates.length}`);
  setHud('hud-time', fmt(Math.floor(run.time * 20) / 20));
  if (hudCache.best !== S.best) { hudCache.best = S.best; $('hud-best').textContent = 'BEST ' + fmt(S.best); }
  setHud('hud-pen', `PENALTIES +${run.penalties} s`);
  setHud('hud-score', `SCORE ${fmt(Math.floor(run.score * 20) / 20)}`);
  drawIncline(run.rig);
  drawCrawlMap();
}

/** Two little gauges: the rig from behind (roll) and from the side (pitch). Red near tipping. */
function drawIncline(rig) {
  const cv = $('incline'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const { pitch, roll } = rig.attitude;
  const key = Math.round(pitch * 120) + ',' + Math.round(roll * 120);
  if (cv.dataset.k === key) return;
  cv.dataset.k = key;
  g.clearRect(0, 0, W, H);
  const gauge = (cx, label, ang, side) => {
    const deg = Math.round((ang * 180) / Math.PI), a = Math.abs(deg);
    const col = a > 42 ? '#ff4040' : a > 30 ? '#ffb030' : '#7dff9a';
    const r = H / 2 - 4;
    g.fillStyle = '#0009'; g.beginPath(); g.arc(cx, H / 2, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(cx, H / 2, r - 2, 0, Math.PI * 2); g.stroke();
    g.save();
    g.translate(cx, H / 2 + 6);
    g.rotate(side ? -ang : ang);
    g.fillStyle = col;
    if (side) { g.fillRect(-22, -16, 44, 12); g.fillRect(-8, -26, 18, 10); for (const x of [-15, 15]) { g.beginPath(); g.arc(x, 0, 7, 0, Math.PI * 2); g.fill(); } }
    else { g.fillRect(-14, -24, 28, 18); for (const x of [-17, 17]) g.fillRect(x - 4, -8, 8, 16); }
    g.restore();
    g.fillStyle = '#fff'; g.font = 'bold 13px monospace'; g.textAlign = 'center';
    g.fillText(`${label} ${deg}°`, cx, H - 2);
  };
  gauge(W * 0.25, 'ROLL', roll, false);
  gauge(W * 0.75, 'PITCH', pitch, true);
}

/**
 * Shaded relief map of a course (menu thumbnail and HUD minimap): terrain colors lit from the
 * north-west, the taped corridor, the trail and the gates.
 */
function renderCourseMap(c, W, H, { pad = 6, numbers = false } = {}) {
  const b = c.bounds(), m = c.half + 1;
  const sc = Math.min((W - pad * 2) / (b.maxX - b.minX + m * 2), (H - pad * 2) / (b.maxZ - b.minZ + m * 2));
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const xf = (x, z) => [W / 2 - (x - cx) * sc, H / 2 - (z - cz) * sc];
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const img = g.createImageData(W, H), px = img.data, n = new THREE.Vector3(), L = new THREE.Vector3(0.45, 0.8, 0.4).normalize();
  const apron = new THREE.Color(c.theme.ground[0]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = cx - (x - W / 2) / sc, wz = cz - (y - H / 2) / sc, k = c.vertexAt(wx, wz), o = (y * W + x) * 4;
    let r = apron.r, gg = apron.g, bb = apron.b, sh = 0.8;
    if (k >= 0) {
      r = c.colors[k * 3]; gg = c.colors[k * 3 + 1]; bb = c.colors[k * 3 + 2];
      c.normal(wx, wz, n);
      sh = 0.45 + 0.75 * Math.max(0, n.dot(L));
      if (c.waterY != null && c.height(wx, wz) < c.waterY) { r = r * 0.5 + 0.1; gg = gg * 0.5 + 0.22; bb = bb * 0.5 + 0.3; }
    }
    px[o] = Math.min(255, Math.sqrt(r) * 255 * sh); px[o + 1] = Math.min(255, Math.sqrt(gg) * 255 * sh); px[o + 2] = Math.min(255, Math.sqrt(bb) * 255 * sh); px[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.lineJoin = g.lineCap = 'round';
  const line = (lat, style, w, dash = []) => {
    g.strokeStyle = style; g.lineWidth = w; g.setLineDash(dash); g.beginPath();
    for (let i = 0; i < c.N; i += 2) { const p = c.pointAt(i * c.ds, lat), [x, y] = xf(p.x, p.z); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke(); g.setLineDash([]);
  };
  if (!c.roam) { line(c.half, '#ffd21acc', 1.5); line(-c.half, '#ffd21acc', 1.5); line(0, '#ffffff99', Math.max(1.2, W / 160), [4, 4]); }
  for (const sg of c.signs || []) {
    // free roam: each climb's angle where its sign stands
    const [x, y] = xf(sg.x, sg.z), d = sg.deg;
    g.fillStyle = d <= 20 ? '#2e9e4f' : d <= 30 ? '#e0b21a' : d <= 40 ? '#e8742a' : '#d23a2a';
    g.beginPath(); g.arc(x, y, numbers ? 8 : 4, 0, 7); g.fill();
    if (numbers) { g.fillStyle = '#fff'; g.font = 'bold 9px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(d, x, y + 0.5); g.textBaseline = 'alphabetic'; }
  }
  for (const q of c.gates) {
    const [ax, ay] = xf(q.L.x, q.L.z), [bx, by] = xf(q.R.x, q.R.z);
    g.strokeStyle = '#000'; g.lineWidth = 5; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    g.fillStyle = '#2f6fe0'; g.beginPath(); g.arc(ax, ay, 3, 0, 7); g.fill();
    g.fillStyle = '#e23b2f'; g.beginPath(); g.arc(bx, by, 3, 0, 7); g.fill();
    if (numbers) { g.fillStyle = '#fff'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(q.k + 1, (ax + bx) / 2, (ay + by) / 2 - 6); }
  }
  const [sx, sy] = xf(c.start.x, c.start.z);
  g.fillStyle = '#7dff9a'; g.beginPath(); g.arc(sx, sy, 4, 0, 7); g.fill();
  return { canvas: cv, xf };
}

let crawlMap = null;
function buildCrawlMap() { crawlMap = renderCourseMap(S.track, $('minimap').width, $('minimap').width, { pad: 6 }); }
function drawCrawlMap() {
  const cv = $('minimap'), g = cv.getContext('2d'), run = S.crawl, c = S.track, { xf } = crawlMap;
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(crawlMap.canvas, 0, 0);
  if (!run.finished && c.gates.length) {
    const q = c.gates[run.next], [x, y] = xf(q.x, q.z);
    g.strokeStyle = '#ffd400'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(x, y, 7 + Math.sin(performance.now() / 150) * 1.5, 0, 7); g.stroke();
  }
  if (S.ghost) {
    const [x, y] = xf(S.ghost.model.root.position.x, S.ghost.model.root.position.z);
    g.fillStyle = '#8fd3ffcc'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
  }
  const p = S.player, [x, y] = xf(p.pos.x, p.pos.z);
  g.save(); g.translate(x, y); g.rotate(-p.yaw);
  g.fillStyle = '#ffcc00'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

let rigThumbs = null, courseThumbs = null;
function refreshCrawlMenu() {
  // framed by the rig's whole size; course maps are drawn the first time each course is shown
  // framed on the whole rig, roof included
  rigThumbs ||= makeThumbs(CRAWLERS, (spec) => buildCrawler(spec), (spec) => Math.max(spec.wheelbase + spec.wheelR * 2, spec.hullL, spec.top * 1.45, spec.track + spec.wheelW) / 2.3, (spec) => spec.top * 0.5);
  courseThumbs ||= [];
  courseThumbs[S.courseIdx] ||= renderCourseMap(getCourse(S.courseIdx), 300, 180, { numbers: true }).canvas;
  const v = CRAWLERS[S.rigIdx], t = COURSES[S.courseIdx];
  drawThumb('car-thumb', paintedThumb(v, S.rigIdx) || rigThumbs[S.rigIdx]);
  drawThumb('track-thumb', courseThumbs[S.courseIdx]);
  $('car-name').textContent = v.name;
  $('car-kind').textContent = v.kind;
  $('car-count').textContent = `${S.rigIdx + 1} / ${CRAWLERS.length}`;
  $('track-name').textContent = t.name;
  $('track-desc').textContent = t.desc;
  $('track-count').textContent = `${S.courseIdx + 1} / ${COURSES.length}`;
  const best = store.get(`crawlbest.${t.id}.${v.id}`, null);
  const stars = `${'★'.repeat(t.difficulty)}${'☆'.repeat(3 - t.difficulty)}`;
  if (t.roam) {
    const rb = store.get(`crawlroam.${t.id}.${v.id}`, null);
    $('track-best').textContent = rb ? `Your best here: ${Math.round(rb.climb)}° climb · ${Math.round(rb.tilt)}° side tilt` : `Free roam · no gates, no clock · ${stars}`;
  } else $('track-best').textContent = best ? `Your best score here: ${fmt(best)}` : `${t.gates.length} gates · ${stars}`;
  $('car-stats').innerHTML = Object.entries(crawlerStats(v)).map(([k, x]) =>
    `<div class="stat">${k}<div class="bar"><i style="width:${Math.round(clamp(x, 0.05, 1) * 100)}%"></i></div></div>`).join('');
}

let arenaThumbs = null;
const getRigThumbs = () => (rigThumbs ||= makeThumbs(CRAWLERS, (spec) => buildCrawler(spec), RIG_BIG, RIG_LOOK));
function refreshDerbyMenu() {
  const e = DERBY_CARS[S.derbyIdx], a = ARENAS[S.arenaIdx], v = e.spec;
  arenaThumbs ||= ARENAS.map((d) => trackThumb(d));
  drawThumb('car-thumb', paintedThumb(v, S.derbyIdx) || (e.rig ? getRigThumbs()[e.idx] : menuThumbs[e.idx]));
  drawThumb('track-thumb', arenaThumbs[S.arenaIdx]);
  $('car-name').textContent = v.name;
  $('car-kind').textContent = e.rig ? `${v.kind} · Crawler` : `${v.kind} · ${DRIVE_LABEL[v.drive] ?? '4WD'}`;
  $('car-count').textContent = `${S.derbyIdx + 1} / ${DERBY_CARS.length}`;
  $('track-name').textContent = a.name;
  $('track-desc').textContent = a.desc;
  $('track-count').textContent = `${S.arenaIdx + 1} / ${ARENAS.length}`;
  const wins = store.get(`derbywins.${a.id}`, 0);
  $('track-best').textContent = wins ? `Your wins here: ${wins}` : 'Last one running wins';
  $('car-stats').innerHTML = Object.entries(derbyStats(v)).map(([k, x]) =>
    `<div class="stat">${k}<div class="bar"><i style="width:${Math.round(clamp(x, 0.05, 1) * 100)}%"></i></div></div>`).join('');
}

// ---------------------------------------------------------------------------
// Paint and the fly-around view of your ride
// ---------------------------------------------------------------------------
const RIG_BIG = (spec) => Math.max(spec.wheelbase + spec.wheelR * 2, spec.hullL, spec.top * 1.45, spec.track + spec.wheelW) / 2.3;
const RIG_LOOK = (spec) => spec.top * 0.5;
const hexCss = (c) => '#' + new THREE.Color(c).getHexString();

/** Swatch rows in the menu and in the fly-around view. */
function drawSwatches() {
  const cur = S.paint[S.game] ?? null;
  for (const id of ['car-paint', 'insp-paint']) {
    const box = $(id);
    if (box.children.length !== PAINTS.length) {
      box.replaceChildren(...PAINTS.map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'swatch' + (c == null ? ' auto' : '');
        if (c != null) b.style.background = hexCss(c);
        b.title = c == null ? 'Original colors' : 'Paint';
        b.setAttribute('role', 'radio');
        b.onclick = (e) => { e.stopPropagation(); sound.init(); setPaint(c); };
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        return b;
      }));
    }
    [...box.children].forEach((b, i) => { const on = PAINTS[i] === cur; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  }
}

/** Repaint the player's ride for the current mode (null = its own colors). */
function setPaint(c) {
  S.paint[S.game] = c;
  store.set({ crawl: 'rigPaint', derby: 'derbyPaint' }[S.game] ?? 'paint', c);
  if (S.mode === 'menu' || S.mode === 'inspect') showcase();
  sound.beep(600, 0.04, 0.06);
  if (S.mode === 'menu') refreshMenu(); else drawSwatches();
}

/** Menu thumbnail of the selected ride in the chosen paint (rendered once per color). */
const paintThumbs = new Map();
function paintedThumb(spec, idx) {
  const c = S.paint[S.game];
  if (c == null) return null;
  const key = `${S.game}|${idx}|${c}`;
  if (!paintThumbs.has(key)) {
    const rig = S.game === 'crawl' ? spec : S.game === 'derby' ? spec.rig : null;   // derby crawlers carry their crawler spec
    paintThumbs.set(key, rig
      ? makeThumbs([rig], (sp) => buildCrawler(sp, { color: c }), RIG_BIG, RIG_LOOK)[0]
      : makeThumbs([spec], (sp) => buildVehicle(sp, c))[0]);
  }
  return paintThumbs.get(key);
}

function openInspect() {
  if (S.mode !== 'menu' || !S.player) return;
  const p = S.player, size = p.spec.hullL || (p.spec.wheelbase + p.spec.wheelR * 2 + 0.6);
  Object.assign(S.insp, { yaw: -p.yaw + Math.PI / 2 + 0.7, pitch: 0.32, dist: size * 1.9 + 1.2, idle: 0 });
  S.mode = 'inspect';
  showScreen(null);
  $('inspect').classList.remove('hidden');
  const v = p.spec;
  $('insp-name').textContent = v.name;
  $('insp-kind').textContent = v.kind;
  drawSwatches();
}
function closeInspect() {
  if (S.mode !== 'inspect') return;
  S.mode = 'menu';
  $('inspect').classList.add('hidden');
  showScreen('menu');
  refreshMenu();
}
function inspectEvent(ev) {
  if (ev === 'back' || ev === 'pause' || ev === 'camera' || ev === 'confirm') closeInspect();
}

/** Orbit camera for the fly-around: stick/keys/drag turn it, triggers/wheel/pinch zoom. */
function inspectCamera(p, dt) {
  const I = S.insp;
  const turn = input.steer, zoom = input.brake - input.throttle;
  if (Math.abs(turn) > 0.05 || Math.abs(zoom) > 0.05) I.idle = 0;
  I.yaw -= turn * dt * 1.8;
  I.dist *= Math.exp(zoom * dt * 1.4);
  I.idle += dt;
  if (I.idle > 2.5) I.yaw += dt * 0.35 * Math.min(1, (I.idle - 2.5) / 1.5);   // drifts round on its own
  const size = p.spec.hullL || (p.spec.wheelbase + p.spec.wheelR * 2 + 0.6);
  I.dist = clamp(I.dist, size * 0.75 + 0.8, size * 4 + 4);
  I.pitch = clamp(I.pitch, -0.08, 1.3);
  const look = tmpV.copy(p.pos);
  look.y += p.spec.top ? 0.25 : p.spec.ride + 0.3;
  const cp = Math.cos(I.pitch);
  camera.position.set(look.x + Math.cos(I.yaw) * cp * I.dist, look.y + Math.sin(I.pitch) * I.dist, look.z + Math.sin(I.yaw) * cp * I.dist);
  const ground = S.track.isCourse ? S.track.height(camera.position.x, camera.position.z) : S.track.project(camera.position.x, camera.position.z, p.hint).h;
  camera.position.y = Math.max(camera.position.y, ground + 0.25);
  camera.lookAt(look);
  return 42;
}

function setupInspectPointer() {
  const cv = $('game'), pts = new Map();
  let pinch = 0;
  cv.addEventListener('pointerdown', (e) => {
    if (S.mode !== 'inspect') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cv.setPointerCapture?.(e.pointerId);
    S.insp.idle = 0;
  });
  cv.addEventListener('pointermove', (e) => {
    if (S.mode !== 'inspect' || !pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    S.insp.idle = 0;
    if (pts.size === 1) { S.insp.yaw += dx * 0.008; S.insp.pitch += dy * 0.006; }
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) S.insp.dist *= pinch / d;
      pinch = d;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { if (S.mode !== 'inspect') return; e.preventDefault(); S.insp.dist *= Math.exp(e.deltaY * 0.0012); S.insp.idle = 0; }, { passive: false });
}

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

  if (S.crawl && (S.mode === 'race' || S.mode === 'countdown' || S.mode === 'results')) {
    updateCrawl(dt);
    particles.update(dt);
    if (S.mode !== 'results') updateCrawlHud();
    const p = S.player, c = p.controls;
    sound.engine(p.forwardSpeed, p.spec.maxSpeed, S.mode === 'countdown' ? input.throttle : Math.max(c.throttle, c.brake), p.slip || 0, p.surface === 'dirt' ? 'dirt' : p.surface, S.mode !== 'results');
  } else if (S.mode === 'race' || S.mode === 'countdown' || S.mode === 'results') {
    updateRace(dt);
    particles.update(dt);
    if (S.mode !== 'results') (S.derby ? updateDerbyHud() : updateHud(dt));
    if (S.mode !== 'paused') debris.update(dt, (x, z, hint) => S.track.project(x, z, hint));
    const p = S.player;
    sound.engine(p.forwardSpeed, p.spec.maxSpeed, S.mode === 'countdown' ? input.throttle : p.controls.throttle, p.slip, p.surface, S.mode !== 'results');
  } else if ((S.mode === 'menu' || S.mode === 'mp' || S.mode === 'inspect') && S.player) {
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
applyGameUI();
ensureScene();
showcase();
refreshMenu();
$('loading').classList.add('hidden');
const joinCode = new URLSearchParams(location.search).get('join');
if (joinCode) openMultiplayer(joinCode);
window.__game = {
  S, TRACKS, Track, VEHICLES, COURSES, CRAWLERS, renderer, camera, input,
  get mp() { return mp; },
  get crawl() { return S.crawl; },
  setGame, startCrawl: () => startCrawl(),
  // test hook: skip the countdown and run `sec` seconds of a crawl (the autopilot drives unless told not to)
  crawlSim(sec, autopilot = true) {
    if (!S.crawl) return;
    if (S.mode === 'countdown') { S.mode = 'race'; $('countdown').classList.add('hidden'); }
    if (autopilot && !S.crawlPilot) S.crawlPilot = new CrawlPilot(S.crawl);
    for (let t = 0; t < sec && S.mode === 'race'; t += 1 / 60) updateCrawl(1 / 60);
  },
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
