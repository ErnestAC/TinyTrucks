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
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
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
// WebAudio synth: electric-motor whine, impacts, beeps. Starts on first user gesture.
// ---------------------------------------------------------------------------
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Motor: two detuned oscillators -> lowpass -> gain
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1200;
    this.filter.Q.value = 4;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    const gB = ctx.createGain(); gB.gain.value = 0.35;
    this.oscA.connect(this.filter);
    this.oscB.connect(gB).connect(this.filter);
    this.filter.connect(this.motorGain).connect(this.master);
    this.oscA.start(); this.oscB.start();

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
    const f = 90 + r * 520 + throttle * 60;
    this.oscA.frequency.setTargetAtTime(f, t, 0.05);
    this.oscB.frequency.setTargetAtTime(f * 0.501, t, 0.05);
    this.filter.frequency.setTargetAtTime(600 + r * 2600 + throttle * 600, t, 0.05);
    this.motorGain.gain.setTargetAtTime(active && !this.muted ? 0.05 + throttle * 0.07 + r * 0.05 : 0, t, 0.08);
    const rough = surface === 'dirt' || surface === 'verge' ? 0.5 : 0;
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
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.motorGain.gain.setTargetAtTime(0, t, 0.05);
    this.noiseGain.gain.setTargetAtTime(0, t, 0.05);
  }
}
