import * as THREE from 'three';
import { VEHICLES, buildVehicle } from './vehicles.js';
import { CRAWLERS, buildCrawler } from './crawlers.js';

// ---------------------------------------------------------------------------
// Demolition derby: every vehicle in the game in a walled bowl, last one running wins.
//
// The arenas are ring-shaped "tracks" (a wide road around an island piled with wrecks), so the
// race physics, walls, tumbles and collisions all work unchanged. Crawlers join in on the race
// physics through an adapted spec (slower, heavier, 4WD) and their own models.
// ---------------------------------------------------------------------------

const ring = (A, B, n = 24) => Array.from({ length: n }, (_, k) => {
  const t = (k / n) * Math.PI * 2;
  return [A * Math.sin(t), B * Math.cos(t)];
});

export const ARENAS = [
  {
    id: 'scrapyard', name: 'Scrapyard Bowl', desc: 'Dirt oval around a pile of wrecks', arena: true,
    width: 22, verge: 1.5, road: 'dirt', vergeTex: 'sand', ground: 'sand', barrier: 'tires', curbs: false, skirt: 'dirt',
    scenery: 'scrapyard', sky: [0x4f86c6, 0xf3d9b0], fog: 0xe6d2b0, sun: { color: 0xffe2b8, intensity: 2.9, dir: [60, 90, -30] },
    hemi: [0xffe6c0, 0x6a5030, 1.05],
    points: ring(31, 22), features: [],
  },
  {
    id: 'mudpit', name: 'Mud Pit', desc: 'Round mud bowl in a thunderstorm', arena: true,
    width: 22, verge: 1.5, road: 'mud', vergeTex: 'soil', ground: 'soil', barrier: 'stones', curbs: false, skirt: 'mud',
    scenery: 'scrapyard', weather: 'storm', sky: [0x2b323d, 0x68717c], fog: 0x58616c, sun: { color: 0xb8c4d8, intensity: 1.5, dir: [40, 90, -30] },
    hemi: [0x9aa6b8, 0x3a3026, 1.1],
    points: ring(25, 25), features: [],
  },
  {
    id: 'icebowl', name: 'Ice Bowl', desc: 'Packed snow: nobody can stop', arena: true,
    width: 22, verge: 1.5, road: 'snow', vergeTex: 'snowfield', ground: 'snowfield', barrier: 'snowbank', curbs: false, skirt: 'snowfield',
    scenery: 'scrapyard', weather: 'snow', sky: [0x7d97b8, 0xe3ebf3], fog: 0xdbe4ee, sun: { color: 0xfff4e6, intensity: 2.2, dir: [60, 70, -40] },
    hemi: [0xdde8f5, 0x6a7a8a, 1.2],
    points: ring(28, 24), features: [],
  },
];

/** A crawler as a derby car: its size and looks, on the race physics (slow, heavy, 4WD). */
function rigSpec(c) {
  return {
    id: 'rig-' + c.id, name: c.name, kind: c.kind, body: 'rig', rig: c,
    color: c.color, accent: c.accent, rim: c.rim,
    maxSpeed: 21 + c.maxSpeed, accel: 13 + c.motor * 3, grip: 8.5 * c.grip, steer: Math.min(0.6, c.steer), offroad: 1, bounce: 0.45, drive: '4wd',
    wheelR: c.wheelR, wheelW: c.wheelW, wheelbase: c.wheelbase, track: c.track, ride: c.belly, mass: 0.9 + c.mass * 0.5,
  };
}

/** Every vehicle in the game: the race cars and trucks, then the crawlers. */
export const DERBY_CARS = [
  ...VEHICLES.map((spec, i) => ({ spec, rig: false, idx: i })),
  ...CRAWLERS.map((c, i) => ({ spec: rigSpec(c), rig: true, idx: i })),
];

export function derbyStats(spec) {
  const mass = spec.mass ?? (spec.body === 'monster' ? 1.8 : spec.body === 'sct' ? 1.3 : 1);
  return {
    Speed: Math.max(0.05, (spec.maxSpeed - 22) / 14),
    Accel: Math.max(0.05, (spec.accel - 12) / 15),
    Weight: Math.min(1, (mass - 0.5) / 1.8),
    Handling: Math.min(1, (spec.grip / 11) * 0.6 + (spec.steer / 0.75) * 0.4),
  };
}

/**
 * The model for a derby entry, shaped like a race model ({ root, body, wheels }). A crawler
 * model sits inside the sprung body group, lowered by the ride height the race physics lifts it by;
 * its wheel pivots are handed over for steering only (their height stays with the axles).
 */
export function buildDerbyModel(entry, color, number) {
  if (!entry.rig) return buildVehicle(entry.spec, color, { number });
  const spec = entry.spec, m = buildCrawler(spec.rig, { color });
  m.update?.();
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  body.position.y = spec.ride;
  m.root.position.y = -spec.ride;
  body.add(m.root);
  const wheels = m.wheels.map((w) => ({ spin: w.spin, pivot: { rotation: w.pivot.rotation, position: new THREE.Vector3(), real: w.pivot }, front: w.front, r: w.r }));
  return { root, body, wheels, animate: null };
}

// ---------------------------------------------------------------------------
// Rules: health, damage by where a car is hit, wrecks and the winner
// ---------------------------------------------------------------------------
export const DERBY_TIME = 180;      // seconds; then the healthiest car still running wins
const ZONE = { front: 0.45, rear: 0.8, side: 1.25 }; // bumpers are strong, doors are not

export class Derby {
  constructor(cars) {
    this.cars = cars;
    this.time = 0;
    this.over = false;
    this.events = [];
    this.wrecks = [];                // in the order they went out
    for (const c of cars) Object.assign(c, { hp: 100, wrecked: false, kos: 0, dealt: 0, lastBy: null, lastByT: -99, wreckT: null });
  }

  /** Which part of a car a point (world x, z) is on: 'front', 'rear' or 'side'. */
  zone(car, x, z) {
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const along = (x - car.pos.x) * fx + (z - car.pos.z) * fz;
    return along > car.halfLen * 0.45 ? 'front' : along < -car.halfLen * 0.45 ? 'rear' : 'side';
  }

  hurt(car, amount, by = null) {
    if (car.wrecked || this.over || amount <= 0) return;
    car.hp = Math.max(0, car.hp - amount);
    if (by && by !== car && !by.wrecked) { by.dealt += amount; car.lastBy = by; car.lastByT = this.time; }
    if (car.hp > 0) return;
    car.wrecked = true;
    car.wreckT = this.time;
    // knocked out by whoever hit it last, if that was recent
    const killer = by && by !== car ? by : this.time - car.lastByT < 4 ? car.lastBy : null;
    if (killer) killer.kos++;
    this.wrecks.push(car);
    this.events.push({ type: 'wreck', car, by: killer });
  }

  /** Two cars hit at closing speed `str` (m/s) at world point (x, z). */
  carHit(a, b, str, x, z) {
    const base = Math.max(0, str - 4) ** 1.2 * 0.65;
    if (!base) return;
    // one crash counts once: two cars grinding together don't keep scoring on every physics step
    const pair = (a.crashT ||= new Map()), last = pair.get(b) ?? -9;
    if (this.time - last < 0.4 && base < (a.crashS?.get(b) ?? 0) * 1.5) return;
    pair.set(b, this.time);
    a.bumpT = b.bumpT = this.time;
    (a.crashS ||= new Map()).set(b, base);
    const za = this.zone(a, x, z), zb = this.zone(b, x, z);
    this.hurt(a, base * ZONE[za] * Math.sqrt(b.mass / a.mass), b);
    this.hurt(b, base * ZONE[zb] * Math.sqrt(a.mass / b.mass), a);
    return { za, zb };
  }

  wallHit(car, str, x, z) { this.hurt(car, Math.max(0, str - 5) * 0.9 * ZONE[this.zone(car, x, z)]); }
  rolled(car) { this.hurt(car, 6); }

  update(dt) {
    if (this.over) return;
    this.time += dt;
    for (const c of this.cars) {
      if (c.wrecked) { Object.assign(c.controls, { steer: 0, throttle: 0, brake: 0, handbrake: true }); continue; }
      c.speedMul = 0.6 + 0.4 * c.hp / 100;      // a battered car can't reach its top speed
    }
    const alive = this.cars.filter((c) => !c.wrecked);
    if (alive.length <= 1 || this.time >= DERBY_TIME) {
      this.over = true;
      this.events.push({ type: 'over', winner: this.standings()[0] });
    }
  }

  get alive() { return this.cars.filter((c) => !c.wrecked).length; }

  /** Still running (healthiest first), then the wrecks, last one out first. */
  standings() {
    const alive = this.cars.filter((c) => !c.wrecked).sort((a, b) => b.hp - a.hp || b.dealt - a.dealt);
    return [...alive, ...[...this.wrecks].reverse()];
  }
}

// ---------------------------------------------------------------------------
// AI: pick a victim (nearby, weak, now and then the player), lead it, go round the island when
// it's on the far side, ram it — or back into it to save the front end — and keep off the walls.
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class DerbyAI {
  constructor(car, derby, track, skill = 1, seed = Math.random()) {
    this.car = car;
    this.derby = derby;
    this.track = track;
    this.skill = skill;
    this.rand = (() => { let s = Math.floor(seed * 2 ** 31) || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    this.target = null;
    this.retarget = 0;
    this.reverseT = 0;
    this.stuck = 0;
    this.forwardT = 0;
    this.backRam = this.rand() < 0.5;   // some drivers protect their engine and hit with the tail
    this._p = {};
  }

  update(dt) {
    const car = this.car, c = car.controls, tr = this.track, R = this.rand;
    if (car.wrecked || car.tumble) return;
    const others = this.derby.cars.filter((o) => o !== car && !o.wrecked);
    if (!others.length) { Object.assign(c, { steer: 0, throttle: 0, brake: 0, handbrake: true }); return; }
    this.retarget -= dt;
    if (!this.target || this.target.wrecked || this.retarget <= 0) {
      let best = null, bs = Infinity;
      for (const o of others) {
        const d = Math.hypot(o.pos.x - car.pos.x, o.pos.z - car.pos.z);
        const sc = d * (0.6 + R() * 0.8) * (o.isPlayer ? 0.8 : 1) + o.hp * 0.06;
        if (sc < bs) { bs = sc; best = o; }
      }
      this.target = best;
      this.retarget = 3 + R() * 4;
    }
    const T = this.target;
    const dx0 = T.pos.x - car.pos.x, dz0 = T.pos.z - car.pos.z, dist = Math.hypot(dx0, dz0);
    // lead the target a little; go round the island if it's well along the ring
    const lead = clamp(dist / Math.max(6, car.speed), 0, 1.2) * 0.6;
    let ax = T.pos.x + T.vel.x * lead, az = T.pos.z + T.vel.z * lead;
    const L = tr.length;
    const ds = (((T.trackS ?? 0) - (car.trackS ?? 0)) % L + L * 1.5) % L - L / 2;
    if (Math.abs(ds) > 10) {
      // running away round the ring? turn back and meet it head-on (keep the choice a while)
      this.ringT -= dt;
      if (!(this.ringT > 0)) {
        const pt = tr.pointAt(T.trackS ?? 0, 0, this._p), tv = T.vel.x * pt.tx + T.vel.z * pt.tz;
        this.ringDir = Math.sign(tv) === Math.sign(ds) && Math.abs(tv) > 3 && Math.abs(ds) > 18 ? -Math.sign(ds) : Math.sign(ds);
        this.ringT = 3;
      }
      const p = tr.pointAt((car.trackS ?? 0) + this.ringDir * 10, ((car.lat ?? 0) + (T.lat ?? 0)) * 0.3, this._p);
      ax = p.x; az = p.z;
    }
    const desired = Math.atan2(ax - car.pos.x, az - car.pos.z);
    let err = wrap(desired - car.yaw);

    // just crashed into something: back off for a run-up (tail-rammers pull forward instead)
    if (this.derby.time - (car.bumpT ?? -9) < 0.02 && car.speed < 4 && this.reverseT <= 0 && this.forwardT <= 0) {
      if (Math.abs(err) > 2.3 && this.backRam) this.forwardT = 0.6 + R() * 0.5;
      else this.reverseT = 0.5 + R() * 0.6;
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      Object.assign(c, { throttle: 0, brake: 1, handbrake: false, steer: clamp(err * 2, -1, 1) });
      return;
    }
    // close behind us: back into it
    this.forwardT -= dt;
    if (this.backRam && this.forwardT <= 0 && dist < 8 && Math.abs(err) > 2.3 && car.hp > 25) {
      const errR = wrap(desired - car.yaw - Math.PI);
      Object.assign(c, { throttle: 0, brake: 1, handbrake: false, steer: clamp(errR * 2, -1, 1) });
    } else {
      // keep off the barriers: heading out near a wall, aim back along the ring instead
      const pr = tr.project(car.pos.x, car.pos.z, car.hint);
      const side = Math.sign(pr.lat), ox = -pr.tz * side, oz = pr.tx * side;
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      if (Math.abs(pr.lat) > tr.wall - 3.2 && fx * ox + fz * oz > 0.45 && dist > 6) {
        const dir = fx * pr.tx + fz * pr.tz >= 0 ? 1 : -1;
        const q = tr.pointAt(pr.s + dir * 8, -side * 2, this._p);
        err = wrap(Math.atan2(q.x - car.pos.x, q.z - car.pos.z) - car.yaw);
      }
      const hurry = (0.88 + 0.12 * R()) * this.skill;
      c.steer = clamp(-err * 2.2, -1, 1);
      c.throttle = clamp((Math.abs(err) > 1.4 ? 0.55 : 1) * hurry, 0, 1);
      c.brake = 0;
      c.handbrake = Math.abs(err) > 1.3 && car.speed > 9;
    }
    // stuck against something: reverse out
    if (car.speed < 1 && (c.throttle > 0.5 || c.brake > 0.5)) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.1) {
      this.stuck = 0;
      if (c.brake > 0.5) this.forwardT = 1.5;          // stuck backing up: drive out forward
      else this.reverseT = 0.6 + R() * 0.6;
    }
  }
}

/** Starting spots: spread round the ring, backed up against the walls, facing across. */
export function derbySlots(track, n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const s = (k / n) * track.length, side = k % 2 ? 1 : -1;
    const p = track.pointAt(s, side * (track.wall - 2.6));
    // +lat is the right-hand side: face away from the wall we're backed up against
    const yaw = side > 0 ? Math.atan2(p.tz, -p.tx) : Math.atan2(-p.tz, p.tx);
    out.push({ ...p, yaw });
  }
  return out;
}
