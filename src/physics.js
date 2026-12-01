import * as THREE from 'three';

export const GRAVITY = 24;

/**
 * Limits of the visual body motion (suspension pitch/roll/compression) and of the steered front
 * wheels. Shared with the model tests, which check wheels never pass through the bodywork
 * anywhere inside these limits.
 */
export const VISUAL = {
  maxPitch: 0.05,
  maxRoll: 0.06,
  steerFactor: 1,                                     // front-wheel angle = steer angle x this
  maxSteer: (spec) => Math.min(spec.steer, 0.5),      // largest visual steering angle
  minComp: () => -0.03,                               // deepest suspension compression (landing)
};
// Grip multipliers for sealed road surfaces (loose ones — dirt, mud — depend on the vehicle).
const ROAD_GRIP = { asphalt: 1, carpet: 1.08, sandrug: 1.02, foam: 1.04, linoleum: 0.8, garagefloor: 0.96, bathtiles: 0.8, saltroad: 0.95, shopfloor: 0.92 };
// Loose surfaces: [grip base, grip per offroad, top-speed base, top-speed per offroad]
const LOOSE = {
  dirt: [0.66, 0.3, 0.74, 0.26],
  mud: [0.56, 0.3, 0.64, 0.34],
  snow: [0.56, 0.26, 0.86, 0.14],     // slippery for everyone, but you keep your speed
  sandpack: [0.7, 0.28, 0.76, 0.24],
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * One RC vehicle: arcade physics + visual model sync.
 * Heading convention: yaw = 0 faces +Z; forward = (sin yaw, cos yaw); right = (-cos yaw, sin yaw).
 * Steering right makes yaw decrease.
 */
export class Car {
  constructor(spec, track, model, { name = 'CPU', isPlayer = false, speedMul = 1 } = {}) {
    this.spec = spec;
    this.track = track;
    this.model = model;
    this.name = name;
    this.isPlayer = isPlayer;
    this.speedMul = speedMul;
    this.mass = spec.mass ?? (spec.body === 'monster' ? 1.8 : spec.body === 'sct' ? 1.3 : 1);
    this.radius = Math.max(spec.wheelbase, spec.track) * 0.62 + 0.2;
    this.halfWidth = spec.track / 2 + spec.wheelW / 2;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.controls = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.events = [];
    this.reset();
  }

  reset() {
    this.yaw = 0;
    this.yawRate = 0;
    this.vel.set(0, 0, 0);
    this.grounded = true;
    this.airTime = 0;
    this.hint = -1;
    this.lap = 0;
    this.progress = 0;
    this.finished = false;
    this.finishTime = null;
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.steerAngle = 0;
    this.slip = 0;
    this.surface = 'road';
    this.comp = 0;     // suspension compression (visual)
    this.compV = 0;
    this.pitchV = 0; this.rollV = 0;
    this.accelF = 0;
    this.wheelSpin = 0;
    this.wheelSpinRate = 0;
    this.lastGround = 0;
  }

  placeAt(p) {
    this.pos.set(p.x, p.h + 0.05, p.z);
    this.yaw = p.yaw;
    this.vel.set(0, 0, 0);
    this.yawRate = 0;
    const pr = this.track.project(p.x, p.z, -1, p.h);
    this.hint = pr.i;
    this.lastGround = pr.h;
    // grid slots sit just before the line, i.e. still on the "previous" lap
    this.lap = pr.s > this.track.length / 2 ? -1 : 0;
    this.progress = this.lap * this.track.length + pr.s;
    this.syncModel(0);
  }

  /** Put the car back on the racing line at its current progress (R key / stuck AI). */
  respawn() {
    const pr = this.track.project(this.pos.x, this.pos.z, this.hint, this.pos.y);
    const p = this.track.pointAt(pr.s, clamp(pr.lat, -this.track.half * 0.5, this.track.half * 0.5));
    this.pos.set(p.x, p.h + 0.4, p.z);
    this.yaw = p.yaw;
    this.vel.set(0, 0, 0);
    this.yawRate = 0;
    this.hint = pr.i;
    this.lastGround = p.h;
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get forwardSpeed() { return this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw); }

  step(dt) {
    const s = this.spec, tr = this.track, c = this.controls;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * rx + this.vel.z * rz;

    // ---- surface ----
    const pr = tr.project(this.pos.x, this.pos.z, this.hint);
    const onRoad = Math.abs(pr.lat) <= tr.half + 0.2;
    const road = tr.def.road;
    let grip = 1, cap = 1, drag = 0.25;
    if (!onRoad) {
      this.surface = 'verge';
      grip = 0.6 + 0.35 * s.offroad;
      cap = 0.5 + 0.48 * s.offroad;
      drag = 0.9 - 0.6 * s.offroad;
    } else if (LOOSE[road]) {
      // loose surfaces: off-road vehicles barely notice, road cars bog down / slide
      const [g0, gk, c0, ck] = LOOSE[road];
      this.surface = road;
      grip = g0 + gk * s.offroad;
      cap = c0 + ck * s.offroad;
      if (s.ride < 0.1) { grip *= 0.86; cap *= 0.86; } // pan cars bottom out on loose ground
    } else {
      this.surface = road;
      grip = ROAD_GRIP[road] ?? 1;
    }
    if (onRoad && tr.puddles.length && tr.inPuddle(pr.s)) {
      // standing water: aquaplaning, and big tyres push through better
      this.surface = 'puddle';
      grip *= 0.55 + 0.2 * s.offroad;
      cap *= 0.8 + 0.18 * s.offroad;
    }
    const maxV = s.maxSpeed * this.speedMul * cap;

    // ---- steering (shrinks with speed) ----
    const steerTarget = -c.steer * s.steer / (1 + Math.abs(vF) * 0.032);
    this.steerAngle += clamp(steerTarget - this.steerAngle, -6 * dt, 6 * dt);

    let aF = 0;
    if (this.grounded) {
      // engine / brakes
      if (c.throttle > 0.01) {
        if (vF < -0.5) aF += 34 * c.throttle; // braking out of reverse
        else if (vF < maxV) aF += s.accel * c.throttle * (1 - Math.pow(Math.max(0, vF) / maxV, 2) * 0.85);
      }
      if (c.brake > 0.01) {
        if (vF > 0.5) aF -= 34 * c.brake;
        else if (vF > -maxV * 0.4) aF -= s.accel * 0.65 * c.brake;
      }
      aF -= vF * drag;
      if (c.throttle < 0.01 && c.brake < 0.01) aF -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 2.5);
      if (vF > maxV) aF -= (vF - maxV) * 2.5;
      if (c.handbrake) aF -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 9);
      vF += aF * dt;

      // lateral grip — handbrake breaks traction to drift
      const g = s.grip * grip * (c.handbrake ? 0.22 : 1);
      const before = vR;
      vR *= Math.exp(-g * dt);
      this.slip = Math.abs(before);

      // yaw from bicycle model
      let target = (vF * Math.tan(this.steerAngle)) / s.wheelbase;
      // Tyres can only provide so much sideways force: beyond it the car understeers
      // (the handbrake lets you exceed it and rotate the car into a drift).
      this.latMax = (12 + s.grip) * grip;
      if (c.handbrake) target *= 1.6;
      else {
        const lim = this.latMax / Math.max(2, Math.abs(vF));
        target = clamp(target, -lim, lim);
      }
      const resp = clamp(dt * 12 * grip, 0, 1);
      this.yawRate += (target - this.yawRate) * resp;
    } else {
      // in the air: keep momentum, a little air control
      aF = 0;
      this.yawRate *= Math.exp(-1.5 * dt);
      this.yawRate += -c.steer * 0.6 * dt;
      this.slip = 0;
    }
    this.accelF = aF;

    this.yaw += this.yawRate * dt;
    this.vel.x = fx * vF + rx * vR;
    this.vel.z = fz * vF + rz * vR;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // ---- vertical ----
    this.vel.y -= GRAVITY * dt;
    this.pos.y += this.vel.y * dt;
    const p2 = tr.project(this.pos.x, this.pos.z, this.hint);
    this.hint = p2.i;
    const ground = p2.h;
    if (this.pos.y <= ground) {
      const terrainVy = clamp((ground - this.lastGround) / dt, -30, 30);
      const impact = terrainVy - this.vel.y;
      if (!this.grounded && impact > 3) {
        this.events.push({ type: 'land', strength: impact });
        this.compV -= impact * 0.25;
        if (s.bounce > 0.3 && impact > 7) {
          // bouncy trucks hop a little on hard landings
          this.pos.y = ground + 0.01;
          this.vel.y = terrainVy + impact * s.bounce * 0.25;
          this.lastGround = ground;
          this.grounded = false;
          this.airTime = 0;
          this._walls(p2);
          this._progress(p2);
          return;
        }
      }
      this.pos.y = ground;
      this.vel.y = terrainVy;
      if (!this.grounded) this.airTime = 0;
      this.grounded = true;
    } else {
      // Stay glued over small crests and sample kinks; only launch when leaving the
      // surface fast (ramp lips, big crests at speed).
      const terrainVy = clamp((ground - this.lastGround) / dt, -30, 30);
      if (this.grounded && this.pos.y - ground < 0.3 && this.vel.y - terrainVy < 3.5) {
        this.pos.y = ground;
        this.vel.y = terrainVy;
      } else {
        this.grounded = false;
        this.airTime += dt;
      }
    }
    this.lastGround = ground;

    this._walls(p2);
    this._progress(p2);
  }

  /**
   * Re-seat the car after something other than its own physics step moved it (car-to-car
   * collisions): never inside the ground (e.g. shoved back into a ramp) or outside the walls.
   */
  settle() {
    const p = this.track.project(this.pos.x, this.pos.z, this.hint);
    this.hint = p.i;
    if (this.pos.y < p.h) {
      this.pos.y = p.h;
      if (this.vel.y < 0) this.vel.y = 0;
      this.lastGround = p.h;
    }
    this._walls(p);
  }

  _walls(p) {
    const tr = this.track;
    const limit = tr.wall - this.halfWidth;
    if (Math.abs(p.lat) <= limit) return;
    const side = Math.sign(p.lat);
    const nx = -p.tz * side, nz = p.tx * side; // outward normal
    const pen = Math.abs(p.lat) - limit;
    this.pos.x -= nx * pen;
    this.pos.z -= nz * pen;
    const vn = this.vel.x * nx + this.vel.z * nz;
    if (vn > 0) {
      this.vel.x -= nx * vn * 1.35;
      this.vel.z -= nz * vn * 1.35;
      // scrub speed along the wall
      this.vel.x *= 0.985; this.vel.z *= 0.985;
      if (vn > 4) this.events.push({ type: 'hit', strength: vn });
      // gently turn the car to follow the wall instead of sticking into it
      const along = Math.atan2(p.tx, p.tz);
      const fwd = this.forwardSpeed >= 0 ? along : along + Math.PI;
      let d = fwd - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 1.3) this.yaw += d * 0.08;
    }
  }

  _progress(p) {
    const tr = this.track;
    const prevS = this.progress - this.lap * tr.length;
    // crossing the start/finish line in either direction
    if (prevS > tr.length * 0.75 && p.s < tr.length * 0.25) this.lap++;
    else if (prevS < tr.length * 0.25 && p.s > tr.length * 0.75) this.lap--;
    this.progress = this.lap * tr.length + p.s;
    this.lat = p.lat;
    this.trackS = p.s;
  }

  /** Update the 3D model from the physics state. */
  syncModel(dt) {
    const m = this.model, s = this.spec, tr = this.track;
    if (m.animate) m.animate(performance.now() / 1000);
    m.root.position.copy(this.pos);
    m.root.rotation.order = 'YXZ';
    m.root.rotation.y = this.yaw;

    // Ground-following pitch/roll from heights under the wheels
    let pitch = 0;
    if (this.grounded) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const hb = s.wheelbase / 2;
      const front = tr.project(this.pos.x + fx * hb, this.pos.z + fz * hb, this.hint).h;
      const back = tr.project(this.pos.x - fx * hb, this.pos.z - fz * hb, this.hint).h;
      pitch = -Math.atan2(front - back, s.wheelbase);
    } else {
      pitch = clamp(-Math.atan2(this.vel.y, Math.max(4, this.speed)) * 0.7, -0.5, 0.5);
    }
    m.root.rotation.x += (pitch - m.root.rotation.x) * clamp(dt * (this.grounded ? 18 : 3), 0, 1);

    // Suspension: body squats/leans with acceleration
    const softness = 0.012 + s.bounce * 0.02;
    const pitchT = clamp(-this.accelF * softness * 0.6, -VISUAL.maxPitch, VISUAL.maxPitch);
    const rollT = clamp(this.yawRate * this.forwardSpeed * softness * 0.35, -VISUAL.maxRoll, VISUAL.maxRoll);
    m.body.rotation.x += (pitchT - m.body.rotation.x) * clamp(dt * 8, 0, 1);
    m.body.rotation.z += (rollT - m.body.rotation.z) * clamp(dt * 8, 0, 1);
    // spring-damper for landings
    const k = 160, damp = 10 - s.bounce * 7;
    this.compV += (-k * this.comp - damp * this.compV) * dt;
    this.comp += this.compV * dt;
    this.comp = clamp(this.comp, VISUAL.minComp(s), 0.3);
    m.body.position.y = s.ride + this.comp;

    // Wheels
    const vF = this.forwardSpeed;
    const spinRate = this.grounded ? vF / s.wheelR : this.wheelSpinRate * Math.exp(-dt) + this.controls.throttle * 40 * dt;
    this.wheelSpinRate = spinRate;
    this.wheelSpin += spinRate * dt;
    for (const w of m.wheels) {
      w.spin.rotation.x = this.wheelSpin * (s.wheelR / (w.r || s.wheelR)); // smaller wheels turn faster
      if (w.front) w.pivot.rotation.y = clamp(this.steerAngle * VISUAL.steerFactor, -VISUAL.maxSteer(s), VISUAL.maxSteer(s));
      w.pivot.position.y = (w.r || s.wheelR) + (this.grounded ? 0 : -0.06);
    }
  }
}

/**
 * Resolve one pair of overlapping cars with mass-weighted impulses.
 * With `onlyA` (multiplayer: b is another player's car, simulated on their device) only `a` reacts.
 */
function collidePair(a, b, onHit, onlyA = false) {
  if (Math.abs(a.pos.y - b.pos.y) > 1.4) return;
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const r = a.radius + b.radius;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r || d2 < 1e-6) return;
  const d = Math.sqrt(d2);
  const nx = dx / d, nz = dz / d;
  const pen = r - d;
  const wa = onlyA ? 1 : b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
  a.pos.x -= nx * pen * wa; a.pos.z -= nz * pen * wa;
  a.settle();
  if (!onlyA) { b.pos.x += nx * pen * wb; b.pos.z += nz * pen * wb; b.settle(); }
  const rv = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
  if (rv < 0) {
    const jImp = (-(1 + 0.4) * rv) / (1 / a.mass + 1 / b.mass);
    a.vel.x -= (jImp / a.mass) * nx; a.vel.z -= (jImp / a.mass) * nz;
    a.yawRate += (Math.random() - 0.5) * jImp * 0.08; // a little spin from glancing blows
    if (!onlyA) {
      b.vel.x += (jImp / b.mass) * nx; b.vel.z += (jImp / b.mass) * nz;
      b.yawRate += (Math.random() - 0.5) * jImp * 0.08;
    }
    if (-rv > 3) onHit && onHit(a, b, -rv);
  }
}

/** Resolve overlaps between locally simulated cars. */
export function collideCars(cars, onHit) {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collidePair(cars[i], cars[j], onHit);
}

/** Bump local cars against remote players' cars (only the local car is moved). */
export function collideRemote(locals, remotes, onHit) {
  for (const a of locals) for (const b of remotes) collidePair(a, b, onHit, true);
}
