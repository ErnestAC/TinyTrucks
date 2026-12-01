import { Rig } from './crawlphysics.js';

// ---------------------------------------------------------------------------
// One crawler run: gates in order, penalties, resets, finish. No rendering here, so tests can
// drive whole runs without a browser.
//
// Score = time + penalties (lower is better):
//   touching a gate marker  +5 s (each marker, once)
//   reset (R button, rolled over, out of the tape)  +15 s, back to the last gate passed
//   skipping a gate  +30 s
// ---------------------------------------------------------------------------
export const PENALTY = { touch: 5, reset: 15, miss: 30 };
export const TIME_LIMIT = 8 * 60;
export const GHOST_DT = 0.2;
const MARKER_R = 0.1;

export class CrawlRun {
  constructor(course, spec, model = null) {
    this.course = course;
    this.spec = spec;
    this.rig = new Rig(spec, course, model);
    this.restart();
  }

  restart() {
    const c = this.course;
    this.time = 0;
    this.next = 0;                       // index of the next gate
    this.pen = { touch: 0, reset: 0, miss: 0 };
    this.log = [];                       // [{t, type, text}] for the HUD / results
    this.finished = false;
    this.dnf = false;
    this.lastSafe = { x: c.start.x, z: c.start.z, yaw: c.start.yaw };
    this.rolledT = 0;
    this.oobT = 0;
    this.hint = -1;
    this.ghost = [];                     // recorded every 0.2 s: [x,y,z, qx,qy,qz,qw] (centre of mass)
    this.recT = 0;
    for (const q of c.gates) { q.passed = false; q.missed = false; q.touched = [false, false]; }
    this.rig.place(c.start.x, c.start.z, c.start.yaw);
  }

  get penalties() { return this.pen.touch * PENALTY.touch + this.pen.reset * PENALTY.reset + this.pen.miss * PENALTY.miss; }
  get score() { return this.time + this.penalties; }
  get rolled() { return this.rig.up.y < 0.25; }

  /** Advance the run by dt (the caller sets rig.controls). Returns events for sound/HUD. */
  update(dt) {
    const ev = [];
    if (this.finished) { this.rig.controls.throttle = this.rig.controls.brake = 0; }
    const r = this.rig, c = this.course;
    const px = r.pos.x, pz = r.pos.z;
    r.step(dt);
    if (this.finished) return ev;
    this.time += dt;

    // gates: crossing any later gate counts; the ones skipped on the way are missed
    for (let k = this.next; k < c.gates.length; k++) {
      const q = c.gates[k];
      if (!c.crossed(q, px, pz, r.pos.x, r.pos.z)) continue;
      for (let j = this.next; j < k; j++) {
        c.gates[j].missed = true;
        this.pen.miss++;
        ev.push({ type: 'miss', gate: j, text: `MISSED GATE ${j + 1}  +${PENALTY.miss}s` });
      }
      q.passed = true;
      this.next = k + 1;
      this.lastSafe = this._levelSpot(q);
      if (this.next >= c.gates.length) {
        this.finished = true;
        ev.push({ type: 'finish', gate: k });
      } else ev.push({ type: 'gate', gate: k });
      break;
    }

    // marker touches: tyres or chassis within reach of a pole
    for (let k = Math.max(0, this.next - 1); k < Math.min(c.gates.length, this.next + 2); k++) {
      const q = c.gates[k];
      ['L', 'R'].forEach((side, si) => {
        if (q.touched[si]) return;
        if (this._touches(q[side])) {
          q.touched[si] = true;
          this.pen.touch++;
          ev.push({ type: 'touch', gate: k, side, text: `GATE MARKER  +${PENALTY.touch}s` });
        }
      });
    }

    // rolled over for a while, or out of the tape: reset with a penalty
    this.rolledT = this.rolled && r.speed < 2 ? this.rolledT + dt : 0;
    const nr = c.nearest(r.pos.x, r.pos.z, this.hint);
    this.hint = nr.i;
    this.oobT = nr.d > c.half + 0.4 ? this.oobT + dt : 0;
    if (this.rolledT > 3) ev.push(...this.reset('ROLLED OVER'));
    else if (this.oobT > 0.6) ev.push(...this.reset('OUT OF BOUNDS'));
    if (this.time >= TIME_LIMIT && !this.finished) {
      this.finished = this.dnf = true;
      for (let j = this.next; j < c.gates.length; j++) { c.gates[j].missed = true; this.pen.miss++; }
      ev.push({ type: 'finish', timeout: true });
    }

    // ghost track
    this.recT -= dt;
    if (this.recT <= 0) {
      this.recT += GHOST_DT;
      const q = r.q, p = r.pos, k = (v) => Math.round(v * 1000) / 1000;
      this.ghost.push([k(p.x), k(p.y), k(p.z), k(q.x), k(q.y), k(q.z), k(q.w)]);
    }
    for (const e of ev) if (e.text) this.log.push({ t: this.time, ...e });
    return ev;
  }

  /**
   * Where to put the rig back after gate q: the most level spot just past the gate (a reset
   * onto a rock would just roll it over again).
   */
  _levelSpot(q) {
    const c = this.course, s = this.spec, hw = s.track / 2, hb = s.wheelbase / 2;
    let best = null, bestScore = Infinity;
    for (const along of [1.2, 2, 3, 4.2, 5.5]) for (const lat of [0, -0.8, 0.8, -1.5, 1.5]) {
      const p = c.pointAt(q.s + along, lat);
      if (c.nearest(p.x, p.z).d > c.half - 1.5) continue;
      const fx = p.tx, fz = p.tz, lx = p.tz, lz = -p.tx;
      const h = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([f, l]) => c.height(p.x + fx * hb * f + lx * hw * l, p.z + fz * hb * f + lz * hw * l));
      const fl = h[0] + h[1] - h[2] - h[3], lr = h[0] + h[2] - h[1] - h[3], twist = Math.abs(h[0] - h[1] - h[2] + h[3]);
      const score = Math.abs(lr) * 3 + Math.abs(fl) + twist * 2 + Math.abs(lat) * 0.05 + along * 0.02;
      if (score < bestScore) { bestScore = score; best = { x: p.x, z: p.z, yaw: Math.atan2(p.tx, p.tz) }; }
    }
    return best || { x: q.x + q.tx * 1.2, z: q.z + q.tz * 1.2, yaw: q.yaw };
  }

  _touches(m) {
    const r = this.rig, s = this.spec;
    const reach = (x, y, z, rad) => Math.hypot(x - m.x, z - m.z) < rad + MARKER_R && y > m.y - 0.2 && y < m.y + 1.5;
    for (const w of r.wheels) {
      const p = r.toWorld(w.x, s.wheelR, w.z, this._tmp ||= r.pos.clone());
      if (reach(p.x, p.y, p.z, s.wheelR * 0.95)) return true;
    }
    for (const h of r.hull) {
      const p = r.toWorld(h[0], h[1], h[2], this._tmp);
      if (reach(p.x, p.y, p.z, 0.05)) return true;
    }
    return false;
  }

  /** Back to the last gate passed (or the start), upright, +15 s. */
  reset(reason = 'RESET') {
    if (this.finished) return [];
    this.pen.reset++;
    const s = this.lastSafe;
    this.rig.place(s.x, s.z, s.yaw);
    this.rolledT = this.oobT = 0;
    this.hint = -1;
    const e = { type: 'reset', text: `${reason}  +${PENALTY.reset}s` };
    this.log.push({ t: this.time, ...e });
    return [e];
  }
}

/**
 * Autopilot (tests and the menu showcase): aims through the next gate, crawls, backs off and
 * tries another line when stuck, and resets after repeated failures.
 */
export class CrawlPilot {
  constructor(run) { this.run = run; this.stuckT = 0; this.backT = 0; this.tries = 0; this.lastD = Infinity; this.gate = -1; this.side = 1; }
  update(dt) {
    const run = this.run, r = run.rig, c = run.course, ctl = r.controls;
    const q = c.gates[Math.min(run.next, c.gates.length - 1)];
    if (run.next !== this.gate) { this.gate = run.next; this.tries = 0; this.lastD = Infinity; this.stuckT = 0; }
    // aim at a point just past the gate centre, shifted a little per retry
    const shift = this.tries ? ((this.tries % 2) * 2 - 1) * Math.min(q.half - 0.7, 0.45 * this.tries) : 0;
    const ax = q.x + q.tx * 1.6 + q.tz * shift, az = q.z + q.tz * 1.6 - q.tx * shift;
    const dx = ax - r.pos.x, dz = az - r.pos.z, d = Math.hypot(dx, dz);
    const f = r.forward;
    let err = Math.atan2(dx, dz) - Math.atan2(f.x, f.z);
    err = Math.atan2(Math.sin(err), Math.cos(err));
    if (this.backT > 0) {
      this.backT -= dt;
      ctl.throttle = 0; ctl.brake = 0.7; ctl.steer = this.side * 0.8;
      return;
    }
    ctl.steer = Math.max(-1, Math.min(1, -err * 2.2));
    ctl.brake = 0;
    ctl.throttle = Math.abs(err) > 0.9 ? 0.45 : 0.75;
    ctl.handbrake = false;
    // progress check: closer to the target every couple of seconds?
    this.stuckT += dt;
    if (this.stuckT > 2.5) {
      if (d > this.lastD - 0.4 && d > 1.5) {
        this.tries++;
        this.side = -this.side;
        this.backT = 1.2;
        if (this.tries > 5) { run.reset('PILOT RESET'); this.tries = 0; }
      }
      this.lastD = d;
      this.stuckT = 0;
    }
  }
}
