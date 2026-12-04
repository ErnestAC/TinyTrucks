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
  maxSteer: (spec) => Math.min(spec.steer, spec.lock ?? 0.5), // largest visual steering angle (per-vehicle lock)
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

// Front weight share at rest, by drive layout (a spec's `front` overrides it)
const FRONT_WEIGHT = { rwd: 0.45, fwd: 0.58, '4wd': 0.5 };
// Share of the drive force on the [front, rear] tyres
const DRIVE_SPLIT = { rwd: [0, 1], fwd: [1, 0], '4wd': [0.5, 0.5] };
const BRAKE_SPLIT = [0.7, 0.3];   // front-biased brakes, as on most RC cars: stable under braking
const LONG_MU = 1.3;          // tyres grip ~30% more along the tread than sideways
const COMBINED = 0.25;        // how much sideways grip a fully used tyre loses to driving/braking
const TRACTION = 1.5;         // traction control strength (drive cut per unit of rear slide past the peak)
const FALLOFF = [0.12, 0.07]; // [front, rear] grip lost when sliding well past the peak
const REAR_BIAS = 1.05;       // a touch more rear grip than front: stable, mild understeer
const STABILITY = 2.5;        // arcade+ assist: pulls the yaw rate toward what the steering asks for (1/s)
const CATCH = 5;              // ... extra while the rear slides (not with the handbrake: drifts stay possible)
// In the air, speeding the wheels up tips the nose up and braking them tips it down (the wheels'
// reaction torque, as on a real RC car); the body also eases toward its flight path (arcade+).
const AIR_REACT = 0.055;      // pitch rate (rad/s) per m/s of wheel-speed change
const AIR_LEVEL = 3;          // pull toward the flight path (rad/s² per rad)
const LAND_TOLERANCE = 0.25;  // landing this far (rad) off the ground's angle costs nothing
// Rolling over: a hard side-on slam (wall or car) or landing a jump far off the ground's angle
// starts a tumble, simulated as a rigid box until it settles. Tall, narrow vehicles go over
// sooner: the side-hit speed needed is TIP_SPEED x (half track / centre-of-gravity height).
const TIP_SPEED = 11;         // m/s of sideways hit per unit of that ratio (a square-on hit needs ~1.8x)
const TIP_LAND = 0.85;        // landing this far (rad) off the ground's angle, hard, flips the car
const RIGHT_TIME = 0.75;      // seconds to hop back onto the wheels after coming to rest off them
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

/** Tyre force curve: 0 at no slip, 1 at the peak slip angle (x = 1), easing down past it. */
function tyre(x, falloff) {
  const ax = Math.abs(x);
  const f = ax <= 1 ? ax * (1.5 - 0.5 * ax * ax) : 1 - falloff * Math.min(1, (ax - 1) / 2);
  return x < 0 ? -f : f;
}

/**
 * One RC vehicle: arcade+ physics + visual model sync.
 *
 * Ground handling is a two-axle ("bicycle") model: each axle's sideways force comes from its
 * slip angle through a tyre curve, capped by the load on it. Weight moves forward under braking
 * and back under power, and driving / braking use up some of a tyre's sideways grip, so
 * rear-drive cars can be steered on the throttle and front-drive cars push wide. Gravity acts
 * along slopes. In the air the car pitches (throttle lifts the nose, brake drops it) and
 * landing at an angle to the ground costs speed.
 *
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
    // solid footprint for collisions: bumper to bumper, tyre to tyre
    this.halfLen = spec.wheelbase / 2 + spec.wheelR * 0.9 + 0.15;
    this.inertia = (this.mass * ((this.halfLen * 2) ** 2 + (this.halfWidth * 2) ** 2)) / 12;
    // handling: drive layout, weight split, centre of gravity height, brakes, yaw inertia
    this.drive = DRIVE_SPLIT[spec.drive] ? spec.drive : '4wd';
    this.frontW = spec.front ?? FRONT_WEIGHT[this.drive];
    this.cgA = spec.wheelbase * (1 - this.frontW); // centre of gravity to the front axle
    this.cgB = spec.wheelbase * this.frontW;       // ... and to the rear axle
    this.cgH = spec.ride * 0.5 + spec.wheelR * 0.6 + 0.12;
    this.brakeDecel = 34 / Math.pow(this.mass, 0.4);   // heavy trucks stop later
    // yaw radius of gyration² (per unit mass): heavier vehicles take longer to turn in
    this.yawK2 = this.cgA * this.cgB * (0.85 + 0.2 * this.mass);
    // peak slip angle: grippy tyres bite sooner, soft / tall ones are more progressive
    this.slipPeak = clamp(0.2 - spec.grip * 0.007, 0.1, 0.17);
    // body box for tumbling: roof height from the model when there is one
    let top = spec.wheelR * 2 + 0.45;
    if (model?.root?.children?.length) { const b = new THREE.Box3().setFromObject(model.root); if (Number.isFinite(b.max.y)) top = b.max.y - model.root.position.y; }
    this.topY = clamp(top, spec.wheelR * 2, 2.5);
    this.tipSpeed = Math.max(11, TIP_SPEED * (spec.track / 2) / this.cgH);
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
    this.pitch = 0;      // nose-up angle (rad): follows the ground, free in the air
    this.pitchRate = 0;
    this.slideR = 0;     // rear slip angle / peak (> 1: the rear is sliding)
    this.spinSlip = 0;   // driven wheels spinning faster than the ground (m/s)
    this.landMiss = 0;   // last landing: angle between the car and the ground (rad)
    this.airWheel = 0;   // wheel surface speed in the air (m/s)
    this.wheelSpin = 0;
    this.lastGround = 0;
    this.roll = 0;       // body roll (rad, + = left side up): only while tumbling / from the network
    this.tumble = null;  // rigid-body state while rolling over
  }

  placeAt(p) {
    this.pos.set(p.x, p.h + 0.05, p.z);
    this.yaw = p.yaw;
    this.vel.set(0, 0, 0);
    this.yawRate = 0;
    const pr = this.track.project(p.x, p.z, -1, p.h);
    this.hint = pr.i;
    this.lastGround = pr.h;
    this.pitch = 0; this.pitchRate = 0;
    this.tumble = null; this.roll = 0;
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
    this.pitch = 0; this.pitchRate = 0;
    this.tumble = null; this.roll = 0;
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get forwardSpeed() { return this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw); }

  step(dt) {
    if (this.tumble) { this._tumbleStep(dt); return; }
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

    // slope along the car's heading (rise per metre); `pr` is reused by the next project()
    const slope = pr.dh * (fx * pr.tx + fz * pr.tz);
    const latMax = (this.latMax = (12 + s.grip) * grip); // sideways grip limit (m/s²), also used by the AI

    // ---- steering: shrinks with speed, and (arcade+ assist) never asks the front tyres for much
    // more than they can give, except to catch a slide with opposite lock ----
    const vAbs = Math.abs(vF);
    let steerTarget = -c.steer * s.steer / (1 + vAbs * 0.032);
    if (vAbs > 4) {
      const beta = Math.atan2(-vR, vAbs);                // body slip angle (+ = sliding toward +yaw)
      const lim = Math.atan(s.wheelbase * latMax / (vF * vF)) + this.slipPeak * 0.8;
      steerTarget = clamp(steerTarget, Math.min(0, beta) - lim, Math.max(0, beta) + lim);
    }
    this.steerAngle += clamp(steerTarget - this.steerAngle, -6 * dt, 6 * dt);

    let aF = 0;
    if (this.grounded) {
      const d = this.steerAngle, cd = Math.cos(d), sd = Math.sin(d);
      let vL = -vR;                                       // sideways speed toward +yaw ("left")
      const w = this.yawRate;

      // ---- longitudinal: engine, brakes, drag, gravity along the slope ----
      let aDrive = 0, aBrake = 0;
      if (c.throttle > 0.01) {
        if (vF < -0.5) aBrake += this.brakeDecel * c.throttle; // braking out of reverse
        else if (vF < maxV) aDrive += s.accel * c.throttle * (1 - Math.pow(Math.max(0, vF) / maxV, 2) * 0.85);
      }
      if (c.brake > 0.01) {
        if (vF > 0.5) aBrake += this.brakeDecel * c.brake;
        else if (vF > -maxV * 0.4) aDrive -= s.accel * 0.65 * c.brake; // reverse
      }
      // arcade+ traction control: ease the power off while the rear is sliding past its peak,
      // so a power slide stays catchable instead of turning into a spin
      if (this.slideR > 1 && !c.handbrake && DRIVE_SPLIT[this.drive][1] > 0) aDrive /= 1 + TRACTION * (this.slideR - 1);
      aF = aDrive - Math.sign(vF) * aBrake;
      aF -= vF * drag;
      if (c.throttle < 0.01 && c.brake < 0.01) aF -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 2.5);
      if (vF > maxV) aF -= (vF - maxV) * 2.5;
      if (c.handbrake) aF -= Math.sign(vF) * Math.min(Math.abs(vF) / dt, 9);
      aF -= GRAVITY * slope / Math.sqrt(1 + slope * slope);

      // ---- load on each axle: weight moves forward under braking, back under power ----
      const shift = clamp(-this.accelF * this.cgH / (GRAVITY * s.wheelbase) * 0.25, -0.06, 0.06);
      const wF = this.frontW + shift, wR = 1 - wF;
      // how much of each axle's grip driving and braking use (friction circle, softened)
      const [dF, dR] = DRIVE_SPLIT[this.drive];
      const capLF = LONG_MU * latMax * wF, capLR = LONG_MU * latMax * wR;
      const useF = (Math.abs(aDrive) * dF + aBrake * BRAKE_SPLIT[0]) / capLF;
      const useR = (Math.abs(aDrive) * dR + aBrake * BRAKE_SPLIT[1]) / capLR + (c.handbrake ? 1 : 0);
      // wheelspin: drive beyond what the tyres hold (smoke, sound) — on slippery ground it also
      // costs acceleration
      const over = Math.max(0, dF > 0 ? useF - 1 : 0, dR > 0 && !c.handbrake ? useR - 1 : 0);
      this.spinSlip = Math.min(over, 1.5) * 3;
      if (over > 0 && grip < 0.9) aF -= Math.sign(aDrive) * Math.abs(aDrive) * Math.min(0.5, over * (0.9 - grip) * 2);
      const capF = latMax * wF * (1 - COMBINED * Math.min(1, useF) ** 2);
      const capR = latMax * wR * REAR_BIAS * (s.balance ?? 1) * (1 - COMBINED * Math.min(1, useR) ** 2) * (c.handbrake ? 0.3 : 1);

      // ---- sideways: slip angle at each axle -> tyre force ----
      const vLf = vL + w * this.cgA, vLr = vL - w * this.cgB;
      const longF = vF * cd + vLf * sd, latF = vLf * cd - vF * sd;    // front wheel frame
      const pk = this.slipPeak;
      const aFr = Math.atan2(latF, Math.max(Math.abs(longF), 3));
      const aRr = Math.atan2(vLr, Math.max(Math.abs(vF), 3)) * 1.15; // stiffer rear: stable
      const fyF = -capF * tyre(aFr / pk, FALLOFF[0]);
      const fyR = -capR * tyre(aRr / pk, FALLOFF[1]);
      this.slideR = Math.abs(aRr) / pk;
      // sliding speed past the peak (skid marks, smoke, tyre squeal)
      const past = Math.max(Math.abs(aFr) - pk * 1.3, Math.abs(aRr) - pk * 1.2, 0);
      this.slip = past * Math.hypot(vF, vL) * 1.4 + this.spinSlip;

      // ---- integrate (body frame; converted back to world with the pre-step heading below) ----
      vF += (aF - fyF * sd) * dt;
      vL += (fyF * cd + fyR) * dt;
      let wDot = (this.cgA * fyF * cd - this.cgB * fyR) / this.yawK2;
      if (!c.handbrake && vAbs > 2) {
        // stability assist: ease the yaw rate toward the path the steering asks for
        // (never faster than the tyres can carry: past that the car should understeer)
        const lim = (latMax * 0.95) / vAbs;
        const want = clamp((vF * Math.tan(d)) / s.wheelbase, -lim, lim);
        // ... and harder while the rear is sliding past its peak (catches the slide)
        const catchK = STABILITY + CATCH * clamp(this.slideR - 1, 0, 1);
        wDot -= (w - want) * catchK * Math.min(1, vAbs / 10);
      }
      this.yawRate = w + wDot * dt;
      vR = -vL;
      if (Math.abs(vF) < 0.05 && c.throttle < 0.01 && c.brake < 0.01) { this.yawRate *= 0.8; vR *= 0.8; }
    } else {
      // in the air: keep momentum, a little air control; throttle / brake pitch the car
      aF = 0;
      this.yawRate *= Math.exp(-1.5 * dt);
      this.yawRate += -c.steer * 0.6 * dt;
      // wheels spin up under throttle, stop under brake, slowly coast down otherwise
      const wTarget = c.throttle > 0.01 ? maxV * 1.1 * c.throttle : c.brake > 0.01 ? 0 : this.airWheel;
      const wRate = c.throttle > 0.01 ? s.accel * 1.5 : c.brake > 0.01 ? 80 : 0;
      const dw = clamp(wTarget - this.airWheel, -wRate * dt, wRate * dt) - Math.sign(this.airWheel) * Math.min(Math.abs(this.airWheel), 2 * dt);
      this.airWheel += dw;
      const path = Math.atan2(this.vel.y, Math.max(4, this.speed));
      this.pitchRate += dw * AIR_REACT + (path * 0.5 - this.pitch) * AIR_LEVEL * dt;
      this.pitchRate *= Math.exp(-1.2 * dt);
      this.pitchRate = clamp(this.pitchRate, -4, 4);
      this.pitch = clamp(this.pitch + this.pitchRate * dt, -1.3, 1.3);
      this.slip = 0;
      this.spinSlip = 0;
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
    const fx2 = Math.sin(this.yaw), fz2 = Math.cos(this.yaw);
    const slope2 = p2.dh * (fx2 * p2.tx + fz2 * p2.tz);
    const groundPitch = Math.atan(slope2);
    if (this.pos.y <= ground) {
      const terrainVy = clamp((ground - this.lastGround) / dt, -30, 30);
      const impact = terrainVy - this.vel.y;
      if (!this.grounded) {
        // Landing. The speed along the landing surface carries on (a landing ramp turns the fall
        // into forward speed); landing nose- or tail-first scrubs some of it off.
        const vF0 = this.vel.x * fx2 + this.vel.z * fz2, vR0 = this.vel.x * -fz2 + this.vel.z * fx2;
        const miss = Math.abs(this.pitch - groundPitch);
        const keep = 1 - clamp((miss - LAND_TOLERANCE) * 0.8, 0, 0.4);
        const vF1 = ((vF0 + this.vel.y * slope2) / (1 + slope2 * slope2)) * keep;
        this.vel.x = fx2 * vF1 - fz2 * vR0 * keep;
        this.vel.z = fz2 * vF1 + fx2 * vR0 * keep;
        this.landMiss = miss;
        if (miss > TIP_LAND && impact > 5) {
          // nose- or tail-first into the ground: over it goes, end over end
          this.pos.y = ground;
          this._startTumble(0, 0);
          this.events.push({ type: 'land', strength: impact * 1.5 });
          return;
        }
        const hit = impact * (1 + Math.max(0, miss - LAND_TOLERANCE));
        if (hit > 3) {
          this.events.push({ type: 'land', strength: hit });
          this.compV -= impact * 0.25;
        }
        if (s.bounce > 0.3 && impact > 7) {
          // bouncy trucks hop a little on hard landings
          this.pos.y = ground + 0.01;
          this.vel.y = terrainVy + impact * s.bounce * 0.25;
          this.pitch = groundPitch;
          this.pitchRate = -(this.pitch - groundPitch) * 2;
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
        if (this.grounded) { this.pitchRate = 0; this.airWheel = vF; } // take-off: leave at the ramp's angle
        this.grounded = false;
        this.airTime += dt;
      }
    }
    if (this.grounded) {
      this.pitchRate = clamp((groundPitch - this.pitch) / dt, -6, 6);
      this.pitch = groundPitch;
    }
    this.lastGround = ground;

    this._walls(p2);
    this._progress(p2);
  }

  /**
   * Start rolling over. (dx, dz): a sideways shove at wheel height of `dv` m/s (wall slam, car
   * hit) that tips the car toward that side; (0, 0) keeps the car's own pitch rate (a bad landing).
   */
  _startTumble(dx, dz, dv = 0) {
    const s = this.spec, cg = this.cgH;
    const q = new THREE.Quaternion().setFromEuler(_e.set(-this.pitch, this.yaw, this.roll, 'YXZ'));
    const up = _a.set(0, 1, 0).applyQuaternion(q), left = _b.set(1, 0, 0).applyQuaternion(q);
    // angular velocity: the yaw spin, the pitch rate (nose up = about -x) and the tip
    const w = new THREE.Vector3().addScaledVector(up, this.yawRate).addScaledVector(left, -this.pitchRate * 0.8);
    if (dv > 0) {
      const over = dv / this.tipSpeed; // 1 at the threshold
      w.add(_c.crossVectors(up, _c.set(dx, 0, dz)).multiplyScalar(3.2 + 2.6 * (over - 1)));
      this.vel.y = Math.max(this.vel.y, 2.5 + 1.2 * over);
    }
    const com = new THREE.Vector3(0, cg, 0).applyQuaternion(q).add(this.pos);
    // inverse inertia of the body box (unit mass), about its own axes
    const W = this.halfWidth * 2, H = this.topY, L = this.halfLen * 2;
    const Iinv = new THREE.Vector3(12 / (H * H + L * L), 12 / (W * W + L * L), 12 / (W * W + H * H));
    // contact points (model coords): the wheels' footprint, the shoulders and a narrower roof
    const hw = this.halfWidth, hl = this.halfLen, pts = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      pts.push([x * hw * 0.92, 0.02, z * hl * 0.85], [x * hw, H * 0.5, z * hl * 0.9], [x * hw * 0.7, H, z * hl * 0.55]);
    }
    this.tumble = { q, w, com, Iinv, pts, t: 0, rest: 0, right: null, hint: this.hint };
    this.grounded = false;
    this.slip = this.spinSlip = 0;
    this.events.push({ type: 'tumble', strength: dv });
    this._tumblePose();
  }

  /** Rigid-body tumble: gravity, box corners against the ground and the walls, until it settles. */
  _tumbleStep(dt) {
    const T = this.tumble, tr = this.track, q = T.q, w = T.w, com = T.com, v = this.vel;
    T.t += dt;
    if (T.right) {
      // back onto the wheels: a little hop while the body turns upright
      const R = T.right, k = Math.min(1, (R.t += dt) / RIGHT_TIME), e = k * k * (3 - 2 * k);
      q.slerpQuaternions(R.q0, R.q1, e);
      const g = tr.project(com.x, com.z, T.hint);
      T.hint = g.i;
      com.y = Math.max(R.y0 + (g.h + this.cgH - R.y0) * e, g.h + this.cgH) + Math.sin(Math.PI * k) * 0.55;
      v.set(v.x * 0.9, 0, v.z * 0.9);
      com.x += v.x * dt; com.z += v.z * dt;
      if (k >= 1) return this._endTumble();
      this._tumblePose();
      return;
    }
    const n = 4, h = dt / n, Ii = (x) => { // world-space inverse inertia times x
      _q.copy(q).invert();
      return x.applyQuaternion(_q).multiply(T.Iinv).applyQuaternion(q);
    };
    let touching = false, hitJ = 0;
    // scraping on the roof or a door bites hard; landed on the wheels it rolls on
    const mu = _a.set(0, 1, 0).applyQuaternion(q).y > 0.85 ? 0.35 : 1.1;
    for (let it = 0; it < n; it++) {
      v.y -= GRAVITY * h;
      let deepest = 0;
      for (const [px, py, pz] of T.pts) {
        const r = _a.set(px, py - this.cgH, pz).applyQuaternion(q);
        const x = com.x + r.x, y = com.y + r.y, z = com.z + r.z;
        const g = tr.project(x, z, T.hint).h;
        if (y >= g) continue;
        touching = true;
        deepest = Math.max(deepest, g - y);
        // velocity of the point; impulse along +y with restitution, then friction
        const vy = _b.copy(w).cross(r).add(v).y;
        if (vy < 0) {
          const rn = _c.copy(r).cross(_b.set(0, 1, 0)), kN = 1 + Ii(rn.clone()).dot(rn);
          const e = vy < -4 ? 0.28 : 0;
          const j = (-(1 + e) * vy) / kN;
          v.y += j;
          w.add(Ii(_c.copy(r).cross(_b.set(0, j, 0))));
          // sliding friction on the bodywork, capped by the normal impulse
          const vp2 = _b.copy(w).cross(r).add(v), vt = Math.hypot(vp2.x, vp2.z);
          if (vt > 1e-4) {
            const dir = new THREE.Vector3(-vp2.x / vt, 0, -vp2.z / vt), rd = _c.copy(r).cross(dir), kT = 1 + Ii(rd.clone()).dot(rd);
            const jt = Math.min(vt / kT, mu * j);
            v.addScaledVector(dir, jt);
            w.add(Ii(_c.copy(r).cross(dir.multiplyScalar(jt))));
          }
          hitJ = Math.max(hitJ, j);
        }
      }
      com.y += deepest * 0.8;
      w.multiplyScalar(1 - 0.25 * h);
      if (w.length() > 16) w.setLength(16);
      com.addScaledVector(v, h);
      const wl = w.length();
      if (wl > 1e-6) { _q.setFromAxisAngle(_a.copy(w).multiplyScalar(1 / wl), wl * h); q.premultiply(_q).normalize(); }
    }
    if (hitJ > 3) this.events.push({ type: 'hit', strength: hitJ * 1.4 });
    // walls: keep the centre a body half-width inside, bounce off them
    const p = tr.project(com.x, com.z, T.hint);
    T.hint = p.i;
    const lim = tr.wall - this.halfWidth;
    if (Math.abs(p.lat) > lim) {
      const side = Math.sign(p.lat), nx = -p.tz * side, nz = p.tx * side, pen = Math.abs(p.lat) - lim;
      com.x -= nx * pen; com.z -= nz * pen;
      const vn = v.x * nx + v.z * nz;
      if (vn > 0) { v.x -= nx * vn * 1.3; v.z -= nz * vn * 1.3; w.multiplyScalar(0.8); }
    }
    if (com.y < p.h - 1) com.y = p.h + this.cgH; // never fall through the world
    // settled? on its wheels it drives on; anywhere else it hops back over after a moment
    const up = _a.set(0, 1, 0).applyQuaternion(q);
    // (back on its wheels it may still be rolling: hand the controls back straight away)
    const calm = touching && Math.abs(v.y) < 1.5 && w.length() < 1.6;
    T.rest = calm && (this.speed < 1.5 || up.y > 0.85) ? T.rest + dt : 0;
    if (T.rest > 0.2 && up.y > 0.85) return this._endTumble();
    if ((T.rest > 0.45 && up.y <= 0.85) || T.t > 6) {
      const f = _b.set(0, 0, 1).applyQuaternion(q);
      // keep the heading the car was pointing (or its travel, if the nose points up or down)
      const yaw = Math.hypot(f.x, f.z) > 0.3 ? Math.atan2(f.x, f.z) : this.yaw;
      T.right = { t: 0, q0: q.clone(), q1: new THREE.Quaternion().setFromAxisAngle(_c.set(0, 1, 0), yaw), y0: com.y };
      this.events.push({ type: 'righted' });
    }
    this._tumblePose();
  }

  /** Root position, heading (eased: the cameras follow it), pitch and roll from the tumble body. */
  _tumblePose() {
    const T = this.tumble;
    this.pos.set(0, -this.cgH, 0).applyQuaternion(T.q).add(T.com);
    (T.root ||= new THREE.Vector3()).copy(this.pos);
    _e.setFromQuaternion(T.q, 'YXZ');
    this.pitch = -_e.x; this.roll = _e.z; this.poseYaw = _e.y;
    const f = _a.set(0, 0, 1).applyQuaternion(T.q);
    if (Math.hypot(f.x, f.z) > 0.3) {
      let d = Math.atan2(f.x, f.z) - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * 0.1;
    }
    const p = this.track.project(this.pos.x, this.pos.z, this.hint);
    this.hint = p.i;
    this._progress(p);
  }

  _endTumble() {
    const T = this.tumble, f = _a.set(0, 0, 1).applyQuaternion(T.q);
    this.yaw = Math.atan2(f.x, f.z);
    this.tumble = null;
    this.roll = 0; this.pitch = 0; this.pitchRate = 0; this.poseYaw = undefined;
    this.yawRate = 0;
    const p = this.track.project(T.com.x, T.com.z, this.hint);
    this.hint = p.i;
    this.pos.set(T.com.x, p.h, T.com.z);
    this.vel.y = 0;
    this.lastGround = p.h;
    this.grounded = true;
    this.airTime = 0;
    this.events.push({ type: 'land', strength: 4 });
    this._walls(p);
    this._progress(p);
  }

  /**
   * Re-seat the car after something other than its own physics step moved it (car-to-car
   * collisions): never inside the ground (e.g. shoved back into a ramp) or outside the walls.
   */
  settle() {
    if (this.tumble) { // shoved while rolling: move the body by the same amount
      const T = this.tumble;
      T.com.x += this.pos.x - T.root.x; T.com.z += this.pos.z - T.root.z; T.root.copy(this.pos);
      return;
    }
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
    // how far the car's footprint reaches across the track at its current angle (a car angled
    // into the barrier puts its nose there first)
    const nxL = -p.tz, nzL = p.tx;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const reach = this.halfLen * Math.abs(fx * nxL + fz * nzL) + this.halfWidth * Math.abs(-fz * nxL + fx * nzL);
    const limit = tr.wall - reach;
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
      // friction along the wall, in proportion to how hard the car hit it: a glancing brush
      // costs little, a square-on hit scrubs a lot
      const tx = this.vel.x, tz = this.vel.z, vt = Math.hypot(tx, tz);
      if (vt > 1e-6) {
        const k = Math.max(0, vt - 0.3 * vn * 1.35) / vt;
        this.vel.x *= k; this.vel.z *= k;
      }
      // contact point on the footprint's wall side, and the direction the blow pushes (inward)
      if (vn > 4) this.events.push({ type: 'hit', strength: vn, wall: true, x: this.pos.x + nx * reach, z: this.pos.z + nz * reach, dx: -nx, dz: -nz });
      // slammed in sideways: the wheels trip and the car barrels back off the wall
      // (nose first, it flips back over its tail instead)
      const sideOn = Math.abs(-fz * nx + fx * nz), hard = vn * (0.55 + 0.45 * sideOn);
      if (this.grounded && hard > this.tipSpeed) { this._startTumble(-nx, -nz, hard); return; }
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
    if (this.tumble) {
      m.root.quaternion.copy(this.tumble.q);
      m.body.rotation.set(0, 0, 0);
      this.wheelSpin += this.airWheel * 0.97 * dt / s.wheelR;
      this.airWheel *= Math.exp(-dt);
      for (const w of m.wheels) { w.spin.rotation.x = this.wheelSpin; w.pivot.position.y = (w.r || s.wheelR) - 0.06; }
      return;
    }
    m.root.rotation.order = 'YXZ';
    m.root.rotation.y = this.poseYaw ?? this.yaw;
    m.root.rotation.z += (this.roll - m.root.rotation.z) * clamp(dt * 18, 0, 1);

    // Ground-following pitch/roll from heights under the wheels
    let pitch = 0;
    if (this.grounded) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const hb = s.wheelbase / 2;
      const front = tr.project(this.pos.x + fx * hb, this.pos.z + fz * hb, this.hint).h;
      const back = tr.project(this.pos.x - fx * hb, this.pos.z - fz * hb, this.hint).h;
      pitch = -Math.atan2(front - back, s.wheelbase);
    } else {
      pitch = -this.pitch; // the physics pitch (rotation.x is nose-down positive)
    }
    m.root.rotation.x += (pitch - m.root.rotation.x) * clamp(dt * 18, 0, 1);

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
    const spinRate = (this.grounded ? vF + Math.sign(this.controls.throttle - this.controls.brake) * this.spinSlip : this.airWheel) / s.wheelR;
    this.wheelSpin += spinRate * dt;
    for (const w of m.wheels) {
      w.spin.rotation.x = this.wheelSpin * (s.wheelR / (w.r || s.wheelR)); // smaller wheels turn faster
      if (w.front) w.pivot.rotation.y = clamp(this.steerAngle * VISUAL.steerFactor, -VISUAL.maxSteer(s), VISUAL.maxSteer(s));
      w.pivot.position.y = (w.r || s.wheelR) + (this.grounded ? 0 : -0.06);
    }
  }
}

// Corners of a car's footprint (x, z pairs), and its forward / right axes
function footprint(c) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  const L = c.halfLen, W = c.halfWidth, out = [];
  for (const [l, w] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) out.push([c.pos.x + fx * L * l + rx * W * w, c.pos.z + fz * L * l + rz * W * w]);
  return { pts: out, axes: [[fx, fz], [rx, rz]] };
}
const inside = (c, x, z) => {
  const dx = x - c.pos.x, dz = z - c.pos.z, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  return Math.abs(dx * fx + dz * fz) <= c.halfLen && Math.abs(-dx * fz + dz * fx) <= c.halfWidth;
};

/**
 * Resolve one pair of overlapping cars as solid boxes: separating-axis test on the two
 * footprints, push apart along the axis of least overlap, then an impulse at the contact
 * point, so a hit on a corner or a door also spins the car.
 * With `onlyA` (multiplayer: b is another player's car, simulated on their device) only `a` reacts.
 */
function collidePair(a, b, onHit, onlyA = false) {
  if (Math.abs(a.pos.y - b.pos.y) > 1.4) return;
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const reach = Math.hypot(a.halfLen, a.halfWidth) + Math.hypot(b.halfLen, b.halfWidth);
  if (dx * dx + dz * dz >= reach * reach) return;
  const A = footprint(a), B = footprint(b);
  let pen = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of [...A.axes, ...B.axes]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of A.pts) { const d = x * ax + z * az; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const [x, z] of B.pts) { const d = x * ax + z * az; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    const o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return;                                   // a separating axis: no contact
    if (o < pen) { pen = o; nx = ax; nz = az; }
  }
  if (nx * dx + nz * dz < 0) { nx = -nx; nz = -nz; }        // normal points from a to b
  // contact point: corners of one car inside the other (else the midpoint)
  let cx = 0, cz = 0, n = 0;
  for (const [x, z] of B.pts) if (inside(a, x, z)) { cx += x; cz += z; n++; }
  for (const [x, z] of A.pts) if (inside(b, x, z)) { cx += x; cz += z; n++; }
  if (n) { cx /= n; cz /= n; } else { cx = (a.pos.x + b.pos.x) / 2; cz = (a.pos.z + b.pos.z) / 2; }
  // separate (mass-weighted)
  const wa = onlyA ? 1 : b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
  a.pos.x -= nx * pen * wa; a.pos.z -= nz * pen * wa;
  a.settle();
  if (!onlyA) { b.pos.x += nx * pen * wb; b.pos.z += nz * pen * wb; b.settle(); }
  // impulse at the contact point (2D rigid bodies; yaw rate is the spin about +y)
  const rax = cx - a.pos.x, raz = cz - a.pos.z, rbx = cx - b.pos.x, rbz = cz - b.pos.z;
  const va = [a.vel.x + a.yawRate * raz, a.vel.z - a.yawRate * rax];
  const vb = [b.vel.x + b.yawRate * rbz, b.vel.z - b.yawRate * rbx];
  const vn = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * nz;
  if (vn >= 0) return;                                    // already moving apart
  const ca = raz * nx - rax * nz, cb = rbz * nx - rbx * nz;
  const invB = onlyA ? 0 : 1 / b.mass + (cb * cb) / b.inertia;
  const j = (-(1 + 0.3) * vn) / (1 / a.mass + (ca * ca) / a.inertia + invB);
  a.vel.x -= (j / a.mass) * nx; a.vel.z -= (j / a.mass) * nz;
  a.yawRate -= Math.max(-3, Math.min(3, (j * ca) / a.inertia));
  if (!onlyA) {
    b.vel.x += (j / b.mass) * nx; b.vel.z += (j / b.mass) * nz;
    b.yawRate += Math.max(-3, Math.min(3, (j * cb) / b.inertia));
  }
  // (contact point and normal a -> b: the blow pushes a along -n and b along +n)
  if (-vn > 3) onHit && onHit(a, b, -vn, cx, cz, nx, nz);
  // T-boned: a hard hit square on a car's side trips it over (away from the hit)
  for (const [c, dv, sx, sz] of [[a, j / a.mass, -nx, -nz], [b, onlyA ? 0 : j / b.mass, nx, nz]]) {
    if (!c.grounded || c.tumble || c.remote) continue;
    const sideOn = Math.abs(-Math.cos(c.yaw) * sx + Math.sin(c.yaw) * sz);
    if (dv * sideOn > c.tipSpeed) c._startTumble(sx, sz, dv * sideOn);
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
