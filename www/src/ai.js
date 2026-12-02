const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Simple racing AI: pure-pursuit steering on the centre line + curvature-based speed control. */
export class AIDriver {
  constructor(car, track, skill = 1, seed = Math.random()) {
    this.car = car;
    this.track = track;
    this.skill = skill;
    this.seed = seed * 100;
    this.laneBase = (seed - 0.5) * track.half * 0.9;
    this.stuck = 0;
    this.reverseT = 0;
    this.t = 0;
    this._p = {};
  }

  update(dt, cars, player) {
    const car = this.car, tr = this.track, c = car.controls;
    this.t += dt;
    if (car.finished && car.speed < 0.5) { c.throttle = 0; c.brake = 0; c.handbrake = true; return; }
    const s = car.trackS ?? 0;
    const speed = Math.max(0, car.forwardSpeed);

    // Lane: wander slowly, dodge cars directly ahead
    let lane = this.laneBase + Math.sin(this.t * 0.23 + this.seed) * tr.half * 0.25;
    for (const o of cars) {
      if (o === car) continue;
      const ds = ((o.trackS - s) % tr.length + tr.length) % tr.length;
      if (ds > 0 && ds < 9 && Math.abs((o.lat ?? 0) - (car.lat ?? 0)) < 2.2) {
        lane = (o.lat ?? 0) + ((car.lat ?? 0) >= (o.lat ?? 0) ? 3 : -3);
      }
    }
    lane = clamp(lane, -tr.half + 1.5, tr.half - 1.5);

    // Corner detection drives the target speed — and the lane: hug the inside
    const turn = tr.turnAhead(s + 3, 8 + speed * 0.9);
    const insideLane = clamp(lane - Math.sign(turn) * Math.min(1, Math.abs(turn)) * tr.half * 0.55, -tr.half + 1.2, tr.half - 1.2);

    const look = 5 + speed * 0.38;
    const tgt = tr.pointAt(s + look, insideLane, this._p);
    const desired = Math.atan2(tgt.x - car.pos.x, tgt.z - car.pos.z);
    const err = wrap(desired - car.yaw);

    // Rubber band: a bit of help when far behind the player, a bit of restraint when far ahead
    let band = 1;
    if (player && player !== car) {
      const gap = player.progress - car.progress;
      band = clamp(1 + gap * 0.0012, 0.92, 1.08);
    }
    // Corner speed from the car's own grip limit: v = sqrt(aLat * radius), checked near and far
    const latMax = car.latMax || 12 + car.spec.grip;
    const brake = (car.brakeDecel || 34) * 0.76;
    let vCorner = Infinity;
    for (const d of [0, 6, 12, 20, 30, 42]) {
      const span = 10;
      const ang = Math.abs(tr.turnAhead(s + d, span));
      const radius = span / Math.max(0.01, ang);
      const vc = Math.sqrt(latMax * radius) * 0.97;
      // can we brake down to vc in distance d? (with a margin on this car's brakes)
      vCorner = Math.min(vCorner, Math.sqrt(vc * vc + 2 * brake * d));
    }
    const targetSpeed = Math.min(car.spec.maxSpeed * car.speedMul, vCorner) * this.skill * band;

    if (this.reverseT > 0) {
      this.reverseT -= dt;
      c.throttle = 0; c.brake = 1; c.handbrake = false;
      c.steer = clamp(err * 2, -1, 1); // reversing: opposite steering effect
      return;
    }

    c.steer = clamp(-err * 2.4, -1, 1);
    c.handbrake = false;
    if (speed < targetSpeed) { c.throttle = 1; c.brake = 0; }
    else if (speed > targetSpeed + 2.5) { c.throttle = 0; c.brake = clamp((speed - targetSpeed) / 8, 0.2, 1); }
    else { c.throttle = 0.3; c.brake = 0; }
    // pointing the wrong way? slow down to turn around
    if (Math.abs(err) > 1.2) { c.throttle = 0.5; c.steer = err > 0 ? -1 : 1; }
    // in the air: land level with the ground ahead. Braking the wheels drops the nose.
    if (!car.grounded) {
      const a = tr.pointAt(s + speed * 0.25, 0, this._p).h, b = tr.pointAt(s + speed * 0.25 + 1, 0, this._p).h;
      const nose = car.pitch + car.pitchRate * 0.15 - Math.atan(b - a);
      c.brake = nose > 0.12 ? 1 : 0;
      c.throttle = c.brake ? 0 : 1;
      c.steer = 0;
    }

    // Stuck detection
    if (car.speed < 1.2 && c.throttle > 0.5 && car.grounded) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (car.speed > 8) this.stuckCount = 0;
    if (this.stuck > 1.2) { this.reverseT = 0.9; this.stuck = 0; this.stuckCount = (this.stuckCount || 0) + 1; }
    if (this.stuckCount >= 3) { car.respawn(); this.stuckCount = 0; }
  }
}
