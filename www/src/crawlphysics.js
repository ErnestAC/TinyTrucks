import * as THREE from 'three';

/**
 * Rock-crawler physics: a real rigid body (position, orientation, linear + angular velocity) on a
 * heightfield course, with four independent suspension corners.
 *
 * - Each wheel is a circle in its own plane. Its height comes from the highest terrain under its
 *   whole footprint, so a tyre rides up onto a ledge face in front of it. The contact normal
 *   then tilts backwards, and only traction pushes the rig up the step.
 * - Springs push along the chassis "up" axis. Tyre and drive forces are velocity-level impulses
 *   capped by mu * load, so a parked rig doesn't creep down a slope. The drive works like a
 *   crawler speed controller: zero throttle means "hold this wheel speed at zero" (drag brake).
 * - Hull points (belly, bumpers, cage) collide with the terrain too. They make the rig high-centre
 *   on rocks, scrape on sliders, and land on its roof when it rolls over.
 *
 * Model-local axes match the racing models: +z forward, +y up, +x = the vehicle's left side.
 * `pos` is the centre of mass. The model root sits `spec.comY` below it, at the ground under the
 * rig at static ride height.
 */
export const CRAWL_G = 24;
const SUB = 240;                // physics substeps per second
const NL = 4, ARC = 1.35, LAT = [-0.5, -0.25, 0, 0.25, 0.5], NS = (NL * 2 + 1) * LAT.length; // tyre samples: lower arc +-77 deg x tread
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _r = new THREE.Vector3();
const _n = new THREE.Vector3(), _t = new THREE.Vector3(), _l = new THREE.Vector3();
const _d = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _q = new THREE.Quaternion();

export class Rig {
  constructor(spec, course, model = null, { name = 'You' } = {}) {
    this.spec = spec;
    this.course = course;
    this.model = model;
    this.name = name;
    const m = (this.mass = spec.mass);
    // box inertia around the centre of mass (a lot of the mass is low, in the wheels)
    const W = spec.track + spec.wheelW, H = 0.9, L = spec.wheelbase + spec.wheelR * 2;
    this.Iinv = new THREE.Vector3(12 / (m * (H * H + L * L)), 12 / (m * (W * W + L * L)), 12 / (m * (W * W + H * H)));
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.w = new THREE.Vector3();
    this.controls = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.steerAngle = 0;
    // spring: holds a quarter of the weight with `droop` of travel below ride height; the damping ratio is ~0.55
    this.k = (m * CRAWL_G) / 4 / spec.droop;
    this.c = 2 * 0.55 * Math.sqrt(this.k * m / 4);
    this.cMax = spec.droop + spec.bump;           // travel from full droop to the bump stop
    this.wheels = [];
    for (const front of [true, false]) for (const side of [1, -1]) {
      this.wheels.push({
        front, side,
        x: side * spec.track / 2, z: (front ? 1 : -1) * spec.wheelbase / 2,
        comp: spec.droop, compPrev: spec.droop, load: 0, contact: false,
        spin: 0, spinRate: 0, slip: 0, steer: 0, mu: 1,
        cp: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0),
      });
    }
    this.hull = hullPoints(spec);
    this.hullHits = 0;          // hull points touching the ground this step (belly drag, roof)
    this.events = [];
    this.surface = 'rock';
    this.acc = 0;
  }

  /** Model-root position (ground under the rig) from the centre of mass. */
  rootPos(out) {
    return out.set(0, -this.spec.comY, 0).applyQuaternion(this.q).add(this.pos);
  }
  /** Local point (model coords) to world. */
  toWorld(x, y, z, out) {
    return out.set(x, y - this.spec.comY, z).applyQuaternion(this.q).add(this.pos);
  }
  get up() { return _v2.set(0, 1, 0).applyQuaternion(this.q); }
  get forward() { return new THREE.Vector3(0, 0, 1).applyQuaternion(this.q); }
  get speed() { return this.vel.length(); }
  get forwardSpeed() { return this.vel.dot(_v.set(0, 0, 1).applyQuaternion(this.q)); }
  /** Heading of the chassis in the ground plane (racing yaw convention). */
  get yaw() { const f = _v.set(0, 0, 1).applyQuaternion(this.q); return Math.atan2(f.x, f.z); }
  /** Pitch (+ nose up) and roll (+ left side up) of the chassis, radians. */
  get attitude() {
    const f = _v.set(0, 0, 1).applyQuaternion(this.q), lft = _v2.set(1, 0, 0).applyQuaternion(this.q);
    return { pitch: Math.asin(clamp(f.y, -1, 1)), roll: Math.asin(clamp(lft.y, -1, 1)) };
  }

  /** Put the rig at (x, z) facing `yaw`, upright and settled onto the terrain. */
  place(x, z, yaw) {
    const tr = this.course;
    this.q.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    // tilt to the ground under the wheels so it lands evenly
    const s = this.spec, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hF = tr.height(x + fx * s.wheelbase / 2, z + fz * s.wheelbase / 2), hB = tr.height(x - fx * s.wheelbase / 2, z - fz * s.wheelbase / 2);
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    const hL = tr.height(x + lx * s.track / 2, z + lz * s.track / 2), hR = tr.height(x - lx * s.track / 2, z - lz * s.track / 2);
    const pitch = -Math.atan2(hF - hB, s.wheelbase), roll = Math.atan2(hL - hR, s.track);
    this.q.setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
    let top = -Infinity;
    for (const w of this.wheels) top = Math.max(top, tr.height(x + fx * w.z + lx * w.x, z + fz * w.z + lz * w.x));
    this.pos.set(x, Math.max(top, (hF + hB) / 2) + s.comY + 0.08, z);
    this.vel.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.steerAngle = 0;
    for (const w of this.wheels) { w.comp = w.compPrev = s.droop; w.spinRate = 0; }
    this.acc = 0;
  }

  step(dt) {
    this.acc += dt;
    const h = 1 / SUB;
    while (this.acc >= h) { this._sub(h); this.acc -= h; }
  }

  _sub(dt) {
    const s = this.spec, tr = this.course, c = this.controls, m = this.mass;
    const q = this.q;
    const up = _v2.set(0, 1, 0).applyQuaternion(q).clone();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(q);

    // steering (rate-limited; some rigs steer the rear axle the opposite way)
    const target = -c.steer * s.steer;
    this.steerAngle += clamp(target - this.steerAngle, -3 * dt, 3 * dt);

    const F = new THREE.Vector3(0, -CRAWL_G * m, 0), T = new THREE.Vector3();
    const addForce = (f, p) => { F.add(f); T.add(_r.subVectors(p, this.pos).cross(f)); };

    // ---- wheels: suspension and normal force ----
    const R = s.wheelR, contacts = [], tipPts = [];
    for (const w of this.wheels) {
      w.steer = w.front ? this.steerAngle : -this.steerAngle * (s.rearSteer || 0);
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      // wheel rolling direction and axle in world space
      const wf = new THREE.Vector3(sn, 0, cs).applyQuaternion(q);
      const wa = new THREE.Vector3(cs, 0, -sn).applyQuaternion(q);
      // A tyre tipped far over (rig on its side) is a rigid cylinder against the ground: no
      // suspension geometry, no drive, just support + sliding friction. Lets a rig fall over.
      const Cw = this.toWorld(w.x, R - s.droop + Math.min(w.comp, this.cMax), w.z, new THREE.Vector3());
      const ntw = tr.normal(Cw.x, Cw.z, new THREE.Vector3());
      if (Math.abs(wa.dot(ntw)) > 0.55 || up.y < 0.4) { // tyre cambered > ~33 deg to the ground, or the rig is nearly on its side
        w.contact = false; w.load = 0; w.compPrev = w.comp;
        // the tyre as a rigid drum: points around both sidewall rims collide like hull points
        const wu = _n.crossVectors(wf, wa);
        for (let k = 0; k < 12; k++) {
          const ca = Math.cos(k * Math.PI / 6) * R, sa = Math.sin(k * Math.PI / 6) * R;
          for (const side of [-0.5, 0, 0.5]) tipPts.push(Cw.clone().addScaledVector(wf, ca).addScaledVector(wu, sa).addScaledVector(wa, side * s.wheelW));
        }
        continue;
      }
      // wheel centre at full droop
      const C0 = this.toWorld(w.x, R - s.droop, w.z, new THREE.Vector3());
      // Travel needed so no point of the tyre's lower half is below the ground. The points are
      // real 3D points on the (pitched / rolled / steered) tyre, 9 around the lower arc x 5 across
      // the full tread, lifted along the strut; ground is looked up where each point actually is.
      let need = -Infinity, bestI = 0, bestA = 0, bestH = 0, bestX = 0, bestZ = 0;
      const lift = this._lift || (this._lift = new Float32Array(NL * 2 + 1));
      const samp = this._samp || (this._samp = new Float32Array(NS * 3)); // d, ground height, centre-line y
      const upY = Math.max(0.25, up.y);
      const cPrev = Math.min(w.comp, this.cMax);
      let si = 0;
      for (let i = -NL; i <= NL; i++) {
        const ph = (i / NL) * ARC, d = R * Math.sin(ph), dn = R * Math.cos(ph);
        let L = -Infinity, LA = 0, LH = 0, LX = 0, LZ = 0;
        for (const a of LAT) {
          const ox = wf.x * d - up.x * dn + wa.x * a * s.wheelW, oy = wf.y * d - up.y * dn + wa.y * a * s.wheelW, oz = wf.z * d - up.z * dn + wa.z * a * s.wheelW;
          const px = C0.x + ox + up.x * cPrev, pz = C0.z + oz + up.z * cPrev;
          const hh = tr.height(px, pz);
          samp[si++] = d; samp[si++] = hh; samp[si++] = C0.y + wf.y * d + wa.y * a * s.wheelW;
          const v = (hh - (C0.y + oy)) / upY;
          if (v > L) { L = v; LA = a; LH = hh; LX = px; LZ = pz; }
        }
        lift[i + NL] = L;
        if (L > need) { need = L; bestI = i; bestA = LA; bestH = LH; bestX = LX; bestZ = LZ; }
      }
      // sub-sample peak (parabola through the best sample and its neighbours)
      let ph = (bestI / NL) * ARC;
      const bi = bestI + NL;
      if (bi > 0 && bi < NL * 2) {
        const a = lift[bi - 1], b = lift[bi], cc = lift[bi + 1], den = a - 2 * b + cc;
        if (den < -1e-6) ph += clamp((0.5 * (a - cc)) / den, -0.5, 0.5) * ARC / NL;
      }
      const bestD = R * Math.sin(ph);
      const comp = need;                          // compression from full droop, along the strut
      w.compPrev = w.comp;
      if (comp <= 0) {
        w.contact = false; w.load = 0;
        w.comp = Math.max(0, w.comp - dt * 4);  // the wheel drops to full droop
        continue;
      }
      w.comp = Math.min(comp, this.cMax);
      w.contact = true;
      // contact point and normal: in-plane geometry plus the cross-slope of the ground
      const cp = w.cp.set(bestX, bestH, bestZ);
      const rise = R * Math.cos(ph);
      const n = w.n.copy(wf).multiplyScalar(-bestD).addScaledVector(up, rise).normalize();
      const nt = tr.normal(cp.x, cp.z, _n);
      n.addScaledVector(wa, nt.dot(wa) - n.dot(wa)).normalize();
      const surf = tr.surfaceAt(cp.x, cp.z);
      w.mu = surf.mu * s.grip;
      w.surface = surf.name;
      // spring + damper (travel limited to the bump stop)
      const rate = clamp((w.comp - w.compPrev) / dt, -8, 8);
      const Fs = clamp(this.k * w.comp + this.c * rate, 0, m * CRAWL_G * 2);
      let N = Fs / Math.max(0.35, n.dot(up));
      addForce(_v.copy(n).multiplyScalar(N), cp);
      // Past the bump stop the tyre itself is pushed out of the obstacle, along the shortest way:
      // a ledge face above the wheel centre pushes straight back, a rock under it pushes up.
      if (comp > this.cMax) {
        const lift0 = up.y * this.cMax;
        let pen = 0, pd = 0, py = 0;
        for (let k = 0; k < NS; k++) {
          const d = samp[k * 3], hs = samp[k * 3 + 1], cy = samp[k * 3 + 2] + lift0;  // centre line at the bump stop
          const hy = Math.min(hs, cy), dist = Math.hypot(d, cy - hy);
          if (R - dist > pen) { pen = R - dist; pd = d; py = cy - hy; }
        }
        if (pen > 0) {
          const np = _t.copy(wf).multiplyScalar(-pd).addScaledVector(_l.set(0, 1, 0), py);
          if (np.lengthSq() < 1e-8) np.set(0, 1, 0); else np.normalize();
          const cpp = this.toWorld(w.x, R - s.droop + this.cMax, w.z, _r).addScaledVector(np, -R);
          const vp = _v.copy(this.w).cross(_n.subVectors(cpp, this.pos)).add(this.vel);
          const Fp = clamp(m * CRAWL_G * 110 * pen - m * 14 * vp.dot(np), 0, m * CRAWL_G * 5);
          addForce(_v.copy(np).multiplyScalar(Fp), cpp);
          n.multiplyScalar(N).addScaledVector(np, Fp).normalize();
          N += Fp;
        }
      }
      w.load = N;
      contacts.push({ w, wf, n: n.clone(), cp: cp.clone(), N });
    }

    // ---- hull: belly, bumpers, cage ----
    const hullC = [];
    this.hullHits = 0;
    const pts = this.hull.map((hp) => this.toWorld(hp[0], hp[1], hp[2], new THREE.Vector3()));
    const nHull = pts.length;
    pts.push(...tipPts);
    for (let pi = 0; pi < pts.length; pi++) {
      const p = pts[pi];
      const g = tr.height(p.x, p.z);
      if (p.y >= g) continue;
      // Shortest way out: straight up, or sideways out of a ledge face (a point that slid over
      // a step edge is "deep" vertically but only centimetres into the face).
      const n = tr.normal(p.x, p.z, new THREE.Vector3());
      let depth = (g - p.y) * n.y;
      if (g - p.y > 0.06) {
        let best = Infinity, bx = 0, bz = 0;
        for (const rr of [0.08, 0.16, 0.26, 0.4]) {
          for (let a = 0; a < 8; a++) {
            const ca = Math.cos(a * Math.PI / 4), sa = Math.sin(a * Math.PI / 4);
            if (tr.height(p.x + ca * rr, p.z + sa * rr) <= p.y + 0.01 && rr < best) { best = rr; bx = ca; bz = sa; }
          }
          if (best < Infinity) break;
        }
        if (best < g - p.y) { depth = best; n.set(bx, 0.15, bz).normalize(); }
      }
      const vp = _v.copy(this.w).cross(_r.subVectors(p, this.pos)).add(this.vel);
      const vn = vp.dot(n);
      const Fn = clamp(m * 900 * depth - m * 22 * Math.min(0, vn) - m * 6 * Math.max(0, vn), 0, m * CRAWL_G * 3);
      addForce(_v.copy(n).multiplyScalar(Fn), p);
      hullC.push({ p, n, N: Fn, mu: pi < nHull ? 0.3 : 0.8, jt: 0 });   // skid plates slide, tipped tyres grip
      if (pi < nHull) this.hullHits++;
    }

    // ---- solid scenery (tree trunks, posts, cacti): upright cylinders against the hull points
    // and the tyres (as circles), pushed out sideways with friction like the hull ----
    if (tr.colBk?.size) {
      const probes = [];
      for (let i = 0; i < nHull; i++) probes.push([pts[i], 0]);
      for (const w of this.wheels) probes.push([this.toWorld(w.x, R, w.z, new THREE.Vector3()), R]);
      tr.collidersNear(this.pos.x, this.pos.z, 3, (cl) => {
        for (const [p, rp] of probes) {
          if (p.y < cl.y0 - rp || p.y > cl.y1 + rp) continue;
          const dx = p.x - cl.x, dz = p.z - cl.z, d = Math.hypot(dx, dz), depth = cl.r + rp - d;
          if (depth <= 0 || d < 1e-5) continue;
          const n = new THREE.Vector3(dx / d, 0, dz / d), cp = p.clone().addScaledVector(n, -rp);
          const vn = _v.copy(this.w).cross(_r.subVectors(cp, this.pos)).add(this.vel).dot(n);
          const Fn = clamp(m * 900 * depth - m * 22 * Math.min(0, vn) - m * 6 * Math.max(0, vn), 0, m * CRAWL_G * 6);
          addForce(_v.copy(n).multiplyScalar(Fn), cp);
          hullC.push({ p: cp, n, N: Fn, mu: 0.45, jt: 0 });
          if (vn < -1.2 && !(this.bumpT > 0)) { this.events.push({ type: 'hit', strength: -vn * 3 }); this.bumpT = 0.3; }
        }
      });
    }
    if (this.bumpT > 0) this.bumpT -= dt;

    // ---- integrate forces ----
    this.vel.addScaledVector(F, dt / m);
    this.w.add(this._applyIinv(T).multiplyScalar(dt));

    // ---- tyre impulses: drive (speed control) + lateral grip, capped by mu * load ----
    const vmax = s.maxSpeed;
    let Vt = c.throttle > 0.02 ? c.throttle * vmax : c.brake > 0.02 ? -c.brake * vmax * 0.75 : 0;
    const motorMax = s.motor * m * CRAWL_G / 4 * dt;      // per-wheel motor impulse limit
    let slipSum = 0;
    for (const k of contacts) { k.jt = 0; k.jl = 0; }
    for (let it = 0; it < 2; it++) {
      for (const k of contacts) {
        const { w, n, cp, N } = k;
        const r = _r.subVectors(cp, this.pos);
        const vp = _v.copy(this.w).cross(r).add(this.vel);
        // tangent along the wheel's rolling direction, lateral across it
        const t = _t.copy(k.wf).addScaledVector(n, -k.wf.dot(n)).normalize();
        const l = _l.crossVectors(n, t).normalize();
        const vt = vp.dot(t), vl = vp.dot(l);
        const target = !w.front && c.handbrake ? 0 : Vt;          // dig: lock the rear axle
        // accumulated impulses this step, clamped as a whole (motor limit, friction circle)
        let jt = k.jt + (target - vt) * this._effMass(r, t), jl = k.jl - vl * this._effMass(r, l);
        jt = clamp(jt, -motorMax, motorMax);
        const lim = w.mu * N * dt;
        const mag = Math.hypot(jt, jl);
        if (mag > lim) { jt *= lim / mag; jl *= lim / mag; }
        const J = new THREE.Vector3().copy(t).multiplyScalar(jt - k.jt).addScaledVector(l, jl - k.jl);
        k.jt = jt; k.jl = jl;
        this._impulse(J, r);
        if (it === 1) {
          w.slip = Math.abs(target - vt);
          const sat = mag > lim * 0.98;
          // a wheel that can't put its speed down spins at the motor's target speed
          w.spinRate = (sat && Math.abs(target) > Math.abs(vt)) ? target / s.wheelR : vt / s.wheelR;
          slipSum += sat ? w.slip : 0;
        }
      }
      for (const k of hullC) {
        const r = _r.subVectors(k.p, this.pos);
        const vp = _v.copy(this.w).cross(r).add(this.vel);
        const vt = vp.addScaledVector(k.n, -vp.dot(k.n));
        const sp = vt.length();
        if (sp < 1e-5) continue;
        // (own scratch vector: _effMass and _impulse both overwrite _v)
        const dir = _d.copy(vt).multiplyScalar(1 / sp);
        const j = Math.min(sp * this._effMass(r, dir), Math.max(0, k.mu * k.N * dt - k.jt));
        k.jt += j;
        this._impulse(dir.multiplyScalar(-j), r);
      }
    }
    for (const w of this.wheels) if (!w.contact) w.spinRate += ((Vt / s.wheelR) - w.spinRate) * Math.min(1, dt * 6);
    this.slip = slipSum;

    // light air/rolling damping, and a hard cap so a bad frame can't explode
    this.w.multiplyScalar(1 - 0.4 * dt);
    if (this.w.length() > 14) this.w.setLength(14);
    if (this.vel.length() > 40) this.vel.setLength(40);

    // ---- integrate pose ----
    this.pos.addScaledVector(this.vel, dt);
    const wq = new THREE.Quaternion(this.w.x * dt * 0.5, this.w.y * dt * 0.5, this.w.z * dt * 0.5, 0).multiply(q);
    q.set(q.x + wq.x, q.y + wq.y, q.z + wq.z, q.w + wq.w).normalize();

    for (const w of this.wheels) w.spin += w.spinRate * dt;
    const any = this.wheels.find((w) => w.contact);
    this.surface = any ? any.surface : this.surface;
    this.grounded = !!any || this.hullHits > 0;
  }

  _applyIinv(v) {
    // world -> local, scale by the inverse inertia, back to world
    _q.copy(this.q).invert();
    const lv = v.clone().applyQuaternion(_q);
    lv.multiply(this.Iinv);
    return lv.applyQuaternion(this.q);
  }
  _effMass(r, dir) {
    const rc = _v.copy(r).cross(dir);
    const k = 1 / this.mass + this._applyIinv(rc).dot(rc);
    return 1 / k;
  }
  _impulse(J, r) {
    this.vel.addScaledVector(J, 1 / this.mass);
    this.w.add(this._applyIinv(_v.copy(r).cross(J)));
  }

  /** Update the 3D model: chassis pose, axles articulating, wheels steering and spinning. */
  syncModel() {
    const m = this.model, s = this.spec;
    if (!m) return;
    this.rootPos(m.root.position);
    m.root.quaternion.copy(this.q);
    const R = s.wheelR;
    for (const w of this.wheels) w.y = R - s.droop + Math.min(w.comp, this.cMax + 0.02); // local wheel-centre height
    for (const ax of m.axles) {
      const [L, Rt] = this.wheels.filter((w) => w.front === ax.front).sort((a, b) => b.side - a.side);
      ax.group.position.y = (L.y + Rt.y) / 2;
      ax.group.rotation.z = Math.atan2(L.y - Rt.y, s.track);
    }
    for (const mw of m.wheels) {
      const w = this.wheels.find((x) => x.front === mw.front && x.side === mw.side);
      mw.pivot.rotation.y = w.steer;
      mw.spin.rotation.x = w.spin;
    }
    m.update?.();
  }
}

/** Chassis collision points (model coords) from a rig's dimensions. */
export function hullPoints(s) {
  const hw = s.hullW / 2, hl = s.hullL / 2, b = s.belly, top = s.top;
  const pts = [
    [0, b, 0], [hw * 0.7, b, hl * 0.55], [-hw * 0.7, b, hl * 0.55], [hw * 0.7, b, -hl * 0.55], [-hw * 0.7, b, -hl * 0.55],
    [0, b + 0.06, hl * 0.25], [0, b + 0.06, -hl * 0.25],
    [hw, b + 0.12, hl], [-hw, b + 0.12, hl], [hw, b + 0.12, -hl], [-hw, b + 0.12, -hl],     // bumper corners
    [0, b + 0.14, hl + 0.04], [0, b + 0.14, -hl - 0.04],
    [hw, (b + top) / 2, 0], [-hw, (b + top) / 2, 0],                                        // flanks
    [hw * 0.9, top, hl * 0.5], [-hw * 0.9, top, hl * 0.5], [hw * 0.9, top, -hl * 0.5], [-hw * 0.9, top, -hl * 0.5], // roof / cage
    [0, top + 0.05, 0],
  ];
  return pts;
}
