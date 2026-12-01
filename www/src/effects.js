import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Pooled particle system (dust, tyre smoke) drawn as soft round points.
// ---------------------------------------------------------------------------
export class Particles {
  constructor(scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { scale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying float vA; varying vec3 vC; uniform float scale;
        void main() {
          vA = alpha; vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.1, d));
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.geo = g;
  }

  emit(x, y, z, vx, vy, vz, color, size, life, grow = 1.5, alpha = 0.6) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const k = i * 3; // direct writes: no temporary arrays per particle
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = color.r; this.col[k + 1] = color.g; this.col[k + 2] = color.b;
    this.size[i] = size;
    this.grow[i] = grow;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.alpha[i] = alpha;
    this._a0 = this._a0 || new Float32Array(this.max);
    this._a0[i] = alpha;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= 1.5 * dt;
      const drag = Math.exp(-2.5 * dt);
      this.vel[k] *= drag; this.vel[k + 1] *= drag; this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = this._a0[i] * t;
    }
    for (const n of ['position', 'size', 'alpha', 'color']) this.geo.attributes[n].needsUpdate = true;
  }

  clear() { this.life.fill(0); this.alpha.fill(0); }
}

// ---------------------------------------------------------------------------
// Skid marks: a ring buffer of flat dark quads (one draw call for all of them).
// ---------------------------------------------------------------------------
export class SkidMarks {
  constructor(scene, max = 1400) {
    this.max = max;
    this.next = 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.setColorAt(0, new THREE.Color()); // allocate instanceColor
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._c = new THREE.Color();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  /** A mark segment from (x1,z1) to (x2,z2) at height y. */
  add(x1, z1, x2, z2, y, width, color) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    this._q.setFromEuler(this._e.set(0, Math.atan2(x2 - x1, z2 - z1), 0));
    this._m.compose(this._p.set((x1 + x2) / 2, y, (z1 + z2) / 2), this._q, this._s.set(width, 1, len + 0.04));
    this.mesh.setMatrixAt(this.next, this._m);
    this.mesh.setColorAt(this.next, this._c.set(color));
    this.next = (this.next + 1) % this.max;
    this.mesh.count = Math.min(this.max, this.mesh.count + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.mesh.count = 0; this.next = 0; }
}

// ---------------------------------------------------------------------------
// Rain: streaks in a box that travels with the camera (wrapped, so it never runs out).
// ---------------------------------------------------------------------------
export class Rain {
  /** opts: fall speed, streak length, wind, colour/opacity, sway (side-to-side drift, for snow). */
  constructor(scene, count = 1800, { fall = 38, len = 1.1, wind = { x: 4, z: 2 }, color = 0xb8c8dc, opacity = 0.45, sway = 0 } = {}) {
    this.n = count;
    this.fall = fall; this.len = len; this.sway = sway; this.t = 0;
    this.size = { x: 70, y: 40, z: 70 };
    this.drops = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * this.size.x;
      this.drops[i * 3 + 1] = Math.random() * this.size.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * this.size.z;
    }
    this.pos = new Float32Array(count * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.wind = wind;
    scene.add(this.lines);
    this.scene = scene;
  }

  update(dt, cam) {
    const { x: sx, y: sy, z: sz } = this.size, fall = this.fall, len = this.len;
    this.t += dt;
    const d = this.drops, p = this.pos;
    const wrap = (v, size) => ((((v + size / 2) % size) + size) % size) - size / 2;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      d[k] += (this.wind.x + (this.sway ? Math.sin(this.t * 1.3 + i) * this.sway : 0)) * dt;
      d[k + 2] += this.wind.z * dt;
      d[k + 1] -= fall * dt;
      if (d[k + 1] < 0) d[k + 1] += sy;
      const x = cam.x + wrap(d[k] - cam.x, sx);
      const z = cam.z + wrap(d[k + 2] - cam.z, sz);
      const y = cam.y - 12 + d[k + 1];
      const o = i * 6;
      p[o] = x; p[o + 1] = y; p[o + 2] = z;
      p[o + 3] = x - this.wind.x * 0.03 * len; p[o + 4] = y + len; p[o + 5] = z - this.wind.z * 0.03 * len;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.lines);
    this.lines.geometry.dispose();
  }
}

// ---------------------------------------------------------------------------
// WebAudio synth: electric-motor whine, impacts, beeps. Starts on first user gesture.
// ---------------------------------------------------------------------------
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 1;      // 0..1 from the menu (0 = sound off)
  }

  /** Master volume 0..1 (0 mutes everything). */
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.setTargetAtTime(0.5 * this.volume, this.ctx.currentTime, 0.05);
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5 * this.volume;
    this.master.connect(ctx.destination);

    // Electric RC motor: a clean whine that rises with wheel speed (oscA), the spur/pinion gear
    // mesh a few times higher (oscB), and the speed controller's faint PWM hum under load (oscC).
    // Silent when standing still: no idle, no exhaust.
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 5000;
    this.filter.Q.value = 0.7;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sine';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'triangle';
    this.gearGain = ctx.createGain(); this.gearGain.gain.value = 0.18;
    this.oscA.connect(this.filter);
    this.oscB.connect(this.gearGain).connect(this.filter);
    this.filter.connect(this.motorGain).connect(this.master);
    this.oscC = ctx.createOscillator(); this.oscC.type = 'square'; this.oscC.frequency.value = 1960;
    const escF = ctx.createBiquadFilter(); escF.type = 'bandpass'; escF.frequency.value = 1960; escF.Q.value = 6;
    this.escGain = ctx.createGain(); this.escGain.gain.value = 0;
    this.oscC.connect(escF).connect(this.escGain).connect(this.master);
    this.oscA.start(); this.oscB.start(); this.oscC.start();

    // Tyre/gravel noise
    const buf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
    this.noiseFilter = ctx.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.frequency.value = 900; this.noiseFilter.Q.value = 0.8;
    this.noiseGain = ctx.createGain(); this.noiseGain.gain.value = 0;
    n.connect(this.noiseFilter).connect(this.noiseGain).connect(this.master);
    n.start();
  }

  engine(speed, maxSpeed, throttle, slip, surface, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const r = Math.min(1.2, Math.abs(speed) / maxSpeed);
    const on = active && !this.muted;
    // motor pitch follows wheel speed; a little extra under throttle (the motor loads up)
    const f = 140 + r * 2300 + throttle * 120;
    this.oscA.frequency.setTargetAtTime(f, t, 0.04);
    this.oscB.frequency.setTargetAtTime(f * 3.2, t, 0.04);
    this.filter.frequency.setTargetAtTime(2500 + r * 4000, t, 0.05);
    const move = Math.min(1, r * 4);                       // fades in from a standstill
    this.motorGain.gain.setTargetAtTime(on ? move * (0.035 + r * 0.05) + throttle * move * 0.02 : 0, t, 0.06);
    this.escGain.gain.setTargetAtTime(on ? throttle * (0.012 + 0.02 * (1 - Math.min(1, r * 2))) : 0, t, 0.05);
    const rough = ['dirt', 'verge', 'mud', 'puddle', 'snow', 'sandpack'].includes(surface) ? 0.5 : 0;
    const ng = active && !this.muted ? Math.min(0.25, slip * 0.025 + rough * r * 0.15) : 0;
    this.noiseGain.gain.setTargetAtTime(ng, t, 0.06);
    this.noiseFilter.frequency.setTargetAtTime(rough ? 500 : 1400, t, 0.1);
  }

  hit(strength) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400 + strength * 40;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.8, 0.12 + strength * 0.04), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, 0.3);
  }

  /** Rolling thunder: low-passed noise with a long, uneven decay. */
  thunder(strength = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.7 * strength, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.25 * strength, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.4 * strength, t + 0.9);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + 3.3);
  }

  /** Continuous rain hiss (0 = off). */
  rain(level) {
    if (!this.ctx) return;
    if (!this.rainGain) {
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      n.connect(f).connect(this.rainGain).connect(this.master);
      n.start();
    }
    this.rainGain.gain.setTargetAtTime(this.muted ? 0 : level * 0.12, this.ctx.currentTime, 0.3);
  }

  beep(freq = 660, dur = 0.15, vol = 0.25) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  silence() {
    if (this.escGain) this.escGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.motorGain.gain.setTargetAtTime(0, t, 0.05);
    this.noiseGain.gain.setTargetAtTime(0, t, 0.05);
  }
}
