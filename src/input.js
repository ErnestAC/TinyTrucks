// Unified input: keyboard + Gamepad API (standard pads and generic joysticks) + touch.
// Produces analog driving controls and discrete events (menu navigation, camera, reset, pause).

const DEADZONE = 0.12;
const dz = (v, d = DEADZONE) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

export class Input {
  constructor() {
    this.keys = new Set();
    this.events = [];
    this.steer = 0;       // -1 (left) .. 1 (right)
    this.throttle = 0;    // 0..1
    this.brake = 0;       // 0..1 (also reverse)
    this.handbrake = false;
    this.padName = null;
    this.lastDevice = 'keyboard';
    this._prevButtons = [];
    this._navHeld = { x: 0, y: 0, t: 0 };
    this._kbSteer = 0;
    this.touch = { steer: 0, gas: false, brake: false, active: false };
    this.onPadChange = null;

    addEventListener('keydown', (e) => {
      // Typing in a text field (player name, chat) must not drive the car or trigger menu actions
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      if (e.repeat) return;
      const map = {
        KeyC: 'camera', KeyR: 'reset', KeyM: 'mute', Escape: 'pause', KeyP: 'pause',
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Enter: 'confirm', Backspace: 'back',
      };
      if (map[e.code]) this.events.push(map[e.code]);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', () => this._refreshPad());
    addEventListener('gamepaddisconnected', () => this._refreshPad());
    this._setupTouch();
  }

  _refreshPad() {
    const pad = this._getPad();
    const name = pad ? pad.id.replace(/\(.*?Vendor.*?\)/, '').trim() : null;
    if (name !== this.padName) {
      this.padName = name;
      this.onPadChange && this.onPadChange(name);
    }
  }

  _getPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  _setupTouch() {
    const stick = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    if (!stick) return;
    let id = null;
    const move = (t) => {
      const r = stick.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (t.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      this.touch.steer = dx;
      const c = (stick.clientWidth - knob.offsetWidth) / 2;
      knob.style.left = c + dx * c + 'px';
    };
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; stick.setPointerCapture(id); move(e); this.touch.active = true; this.lastDevice = 'touch'; });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId === id) { id = null; this.touch.steer = 0; knob.style.left = ''; } };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    for (const b of document.querySelectorAll('[data-touch]')) {
      const k = b.dataset.touch;
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.touch[k] = true; this.touch.active = true; });
      b.addEventListener('pointerup', () => (this.touch[k] = false));
      b.addEventListener('pointercancel', () => (this.touch[k] = false));
    }
  }

  /** Call once per frame. */
  poll(dt) {
    const k = this.keys;
    // --- Keyboard (steering ramps so it is not twitchy) ---
    const kbTarget = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const rate = kbTarget === 0 ? 8 : (Math.sign(kbTarget) !== Math.sign(this._kbSteer) ? 9 : 4.5);
    this._kbSteer += Math.max(-rate * dt, Math.min(rate * dt, kbTarget - this._kbSteer));
    let steer = this._kbSteer;
    let throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    let brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    let handbrake = k.has('Space');

    // --- Touch ---
    if (this.touch.active) {
      if (Math.abs(this.touch.steer) > 0.05) steer = this.touch.steer;
      if (this.touch.gas) throttle = 1;
      if (this.touch.brake) brake = 1;
    }

    // --- Gamepad / joystick ---
    const pad = this._getPad();
    if ((pad ? pad.id : null) !== this._lastPadId) { this._lastPadId = pad ? pad.id : null; this._refreshPad(); }
    if (pad) {
      const ax = pad.axes;
      const btn = (i) => (pad.buttons[i] ? pad.buttons[i].value || (pad.buttons[i].pressed ? 1 : 0) : 0);
      const pressed = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
      const sx = dz(ax[0] || 0);
      // Stick-Y throttle needs a deliberate push, so steering with a slightly off-centre
      // stick doesn't add phantom brake/throttle (seen on a real Xbox Series pad).
      const sy = dz(ax[1] || 0, 0.5);
      let pThrottle, pBrake;
      if (pad.mapping === 'standard') {
        pThrottle = btn(7); pBrake = btn(6);
        // Left stick vertical also drives (handy for pads without analog triggers)
        if (pThrottle < 0.05 && pBrake < 0.05) { pThrottle = Math.max(0, -sy); pBrake = Math.max(0, sy); }
        // Right stick vertical as an alternative
        const ry = dz(ax[3] || 0, 0.5);
        if (pThrottle < 0.05 && pBrake < 0.05) { pThrottle = Math.max(0, -ry); pBrake = Math.max(0, ry); }
      } else {
        // Generic joystick / wheel: X = steer, Y = throttle (push forward to go)
        pThrottle = Math.max(0, -sy); pBrake = Math.max(0, sy);
      }
      const anyPad = Math.abs(sx) > 0 || pThrottle > 0.02 || pBrake > 0.02 || pad.buttons.some((b) => b.pressed);
      if (anyPad) this.lastDevice = 'gamepad';
      if (Math.abs(sx) > 0) steer = sx;
      throttle = Math.max(throttle, pThrottle);
      brake = Math.max(brake, pBrake);
      if (pressed(0) || pressed(5)) handbrake = true;

      // Discrete events (edge-triggered)
      const edges = {
        3: 'camera', 1: 'reset', 9: 'pause', 8: 'back',
        12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'confirm',
      };
      if (pad.mapping !== 'standard') { edges[2] = 'camera'; edges[3] = 'reset'; }
      for (const [i, ev] of Object.entries(edges)) {
        const p = pressed(+i);
        if (p && !this._prevButtons[i]) this.events.push(ev);
        this._prevButtons[i] = p;
      }
      // B doubles as "back" in menus
      if (pressed(1) && !this._prevBack) this.events.push('back');
      this._prevBack = pressed(1);

      // Stick-based menu navigation with auto-repeat
      const nx = Math.abs(ax[0] || 0) > 0.6 ? Math.sign(ax[0]) : 0;
      const ny = Math.abs(ax[1] || 0) > 0.6 ? Math.sign(ax[1]) : 0;
      const h = this._navHeld;
      if (nx !== h.x || ny !== h.y) {
        h.x = nx; h.y = ny; h.t = 0.35;
        this._navEvent(nx, ny);
      } else if (nx || ny) {
        h.t -= dt;
        if (h.t <= 0) { h.t = 0.15; this._navEvent(nx, ny); }
      }
    }

    this.steer = Math.max(-1, Math.min(1, steer));
    this.throttle = throttle;
    this.brake = brake;
    this.handbrake = handbrake;
  }

  _navEvent(nx, ny) {
    if (ny < 0) this.events.push('nav-up');
    if (ny > 0) this.events.push('nav-down');
    if (nx < 0) this.events.push('nav-left');
    if (nx > 0) this.events.push('nav-right');
  }

  /** Return and clear this frame's discrete events. */
  consume() {
    const e = this.events;
    this.events = [];
    return e;
  }

  rumble(strength = 0.5, ms = 120) {
    const pad = this._getPad();
    const act = pad && pad.vibrationActuator;
    if (act && act.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }).catch(() => {});
  }
}
