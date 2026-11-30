// Multiplayer lobby + race coordination on top of net.js.
//
// The host's game is authoritative for the lobby: player list, ride colours, the chosen preset
// race, chat relay and starting races. During a race every player simulates their own car and
// sends its state ~20x/s; the host relays states to everyone else. Remote text (names, chat) is
// only ever rendered with textContent.

import { Net, PROTOCOL, normalizeCode } from './net.js';

const MAX_PLAYERS = 8;
const LAP_PRESETS = [3, 4, 5];
const NUMBERS = [7, 3, 12, 21, 44, 88, 9, 16];
// Alternate paint for duplicate rides (first player on a ride keeps its stock colour)
const RIDE_COLORS = [0xff1744, 0x2979ff, 0x00e676, 0xffea00, 0xd500f9, 0x00e5ff, 0xff9100, 0xf5f5f5, 0x8d6e63, 0x263238];
const STATE_HZ = 20;
const CHAT_LIMIT = 200, CHAT_HISTORY = 40;

const $ = (id) => document.getElementById(id);
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) || 'Player';
const cleanText = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_LIMIT);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const colorDist = (a, b) => Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));

export class Multiplayer {
  /**
   * game: { VEHICLES, TRACKS, thumbs, showLobbyScene(track, vehicle, color), startRace(race, players, myId),
   *         localState(), applyRemoteState(id, s), remoteFinish(id, time, best), removeRemote(id),
   *         raceActive(), endRace(), toMenu(), toast(text), store }
   */
  constructor(game) {
    this.game = game;
    this.net = null;
    this.lobby = null;
    this.myId = null;
    this.chat = [];
    this.rate = new Map(); // host: chat rate limiting per peer
    this.stateTimer = null;
    this.buildUI();
  }

  get isHost() { return !!this.net?.isHost; }
  get me() { return this.lobby?.players.find((p) => p.id === this.myId); }

  // -------------------------------------------------------------------------
  // UI
  // -------------------------------------------------------------------------
  buildUI() {
    const { VEHICLES, TRACKS, store } = this.game;
    $('mp-name').value = store.get('mpName', 'Player ' + Math.floor(10 + Math.random() * 90));
    $('mp-name').addEventListener('change', () => store.set('mpName', cleanName($('mp-name').value)));
    $('mp-create').onclick = () => this.create();
    $('mp-join').onclick = () => this.join($('mp-code').value);
    $('mp-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.join($('mp-code').value); });
    $('mp-back').onclick = () => this.game.toMenu();
    $('mp-leave').onclick = () => this.leave();
    $('mp-copy').onclick = () => this.copyInvite();
    $('mp-ready').onclick = () => this.setReady(!this.me?.ready);
    $('mp-start').onclick = () => this.hostStart();
    $('mp-chat-form').addEventListener('submit', (e) => { e.preventDefault(); this.sendChat($('mp-chat-input').value); $('mp-chat-input').value = ''; });

    // Preset races: every track at 3, 4 or 5 laps
    const sel = $('mp-race');
    TRACKS.forEach((t, ti) => {
      const g = document.createElement('optgroup');
      g.label = t.name;
      for (const laps of LAP_PRESETS) {
        const o = document.createElement('option');
        o.value = `${ti}:${laps}`;
        o.textContent = `${t.name} — ${laps} laps`;
        g.appendChild(o);
      }
      sel.appendChild(g);
    });
    sel.addEventListener('change', () => { const [track, laps] = sel.value.split(':').map(Number); this.hostSetRace(track, laps); sel.blur(); });

    // Ride picker (copies of the menu thumbnails)
    this.rideCards = VEHICLES.map((v, i) => {
      const d = document.createElement('div');
      d.className = 'card';
      const c = document.createElement('canvas');
      c.width = this.game.thumbs[i].width; c.height = this.game.thumbs[i].height;
      c.getContext('2d').drawImage(this.game.thumbs[i], 0, 0);
      d.appendChild(c);
      const n = document.createElement('div'); n.className = 'name'; n.textContent = v.name;
      const k = document.createElement('div'); k.className = 'sub'; k.textContent = v.kind;
      d.append(n, k);
      d.onclick = () => this.pick(i);
      $('mp-rides').appendChild(d);
      return d;
    });
    if (window.Capacitor?.isNativePlatform?.()) $('mp-copy').textContent = 'Copy room code';
  }

  /** Show the multiplayer screen (connect step, or the lobby if already in one). */
  open(prefillCode) {
    if (prefillCode) $('mp-code').value = normalizeCode(prefillCode);
    $('mp-connect').classList.toggle('hidden', !!this.lobby);
    $('mp-lobby').classList.toggle('hidden', !this.lobby);
    this.status('');
    if (this.lobby) this.render();
  }

  status(text, isError = false) {
    const el = $('mp-status');
    el.textContent = text;
    el.classList.toggle('error', isError);
  }

  setBusy(busy) { for (const id of ['mp-create', 'mp-join']) $(id).disabled = busy; }

  render() {
    const L = this.lobby, me = this.me;
    if (!L || !me) return;
    const { VEHICLES, TRACKS } = this.game;
    $('mp-room').textContent = this.net.code;
    $('mp-count').textContent = `${L.players.length}/${MAX_PLAYERS}`;
    // race
    const sel = $('mp-race');
    sel.value = `${L.race.track}:${L.race.laps}`;
    sel.disabled = !this.isHost || L.phase !== 'lobby';
    $('mp-race-note').textContent = this.isHost ? 'You\'re the host — pick the race.' : 'The host picks the race.';
    // players
    const ul = $('mp-players');
    ul.replaceChildren(...L.players.map((p) => {
      const li = document.createElement('li');
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = hex(p.color ?? VEHICLES[p.vehicle].color);
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = `#${p.number} ${p.name}`;
      const ride = document.createElement('span');
      ride.className = 'pride';
      ride.textContent = VEHICLES[p.vehicle].name + (p.color != null ? ' (repainted)' : '');
      const badges = document.createElement('span');
      badges.className = 'badges';
      const tags = [];
      if (p.id === this.myId) tags.push(['you', 'YOU']);
      if (p.host) tags.push(['host', 'HOST']);
      if (p.status === 'racing') tags.push(['racing', 'IN RACE']);
      else if (p.host || p.ready) tags.push(['ready', 'READY']);
      for (const [cls, label] of tags) { const b = document.createElement('b'); b.className = cls; b.textContent = label; badges.appendChild(b); }
      li.append(sw, name, ride, badges);
      return li;
    }));
    // ride cards
    this.rideCards.forEach((c, i) => c.classList.toggle('selected', i === me.vehicle));
    const twin = me.color != null && L.players.find((p) => p.id !== me.id && p.vehicle === me.vehicle && p.color == null);
    $('mp-ride-note').textContent = twin ? `${twin.name} picked this ride first — yours gets a new paint job.` : '';
    // actions
    $('mp-ready').classList.toggle('hidden', this.isHost);
    $('mp-ready').textContent = me.ready ? 'NOT READY' : 'READY';
    $('mp-start').classList.toggle('hidden', !this.isHost);
    const [ok, why] = this.canStart();
    $('mp-start').disabled = !ok;
    $('mp-hint').textContent = this.isHost ? why : (L.phase === 'racing' ? 'A race is running — wait for it to finish.' : me.ready ? 'Waiting for the host to start…' : 'Pick your ride, then press READY.');
    // 3D preview behind the lobby: the chosen track with my ride on the grid
    this.game.showLobbyScene(L.race.track, me.vehicle, me.color);
  }

  renderChat() {
    const box = $('mp-chat');
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
    box.replaceChildren(...this.chat.map((m) => {
      const line = document.createElement('div');
      line.className = m.system ? 'sys' : 'msg';
      if (!m.system) {
        const who = document.createElement('b');
        who.textContent = m.name + ': ';
        if (m.color != null) who.style.color = hex(m.color);
        line.appendChild(who);
      }
      line.appendChild(document.createTextNode(m.text));
      return line;
    }));
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  addChat(m) {
    this.chat.push(m);
    if (this.chat.length > CHAT_HISTORY) this.chat.shift();
    this.renderChat();
    if (!m.system && m.id !== this.myId && this.game.raceActive()) this.game.toast(`💬 ${m.name}: ${m.text}`, 3);
  }

  async copyInvite() {
    const native = window.Capacitor?.isNativePlatform?.();
    const text = native ? this.net.code : `${location.origin}${location.pathname}?join=${this.net.code}`;
    try { await navigator.clipboard.writeText(text); this.game.toast(native ? 'Room code copied' : 'Invite link copied', 1.5); }
    catch { this.game.toast(`Room code: ${this.net.code}`, 3); }
  }

  // -------------------------------------------------------------------------
  // Connecting
  // -------------------------------------------------------------------------
  attachNet() {
    this.net.addEventListener('message', (e) => this.onMessage(e.detail.from, e.detail.msg));
    this.net.addEventListener('peer-close', (e) => this.hostRemove(e.detail.id));
    this.net.addEventListener('host-close', () => this.lost('The host closed the lobby'));
    this.net.addEventListener('error', (e) => this.status(e.detail.message, true));
  }

  async create() {
    const name = cleanName($('mp-name').value);
    this.game.store.set('mpName', name);
    this.setBusy(true);
    this.status('Creating lobby…');
    this.net = new Net();
    try {
      await this.net.host();
    } catch (err) {
      this.net.close(); this.net = null;
      this.setBusy(false);
      return this.status(err.message, true);
    }
    this.attachNet();
    this.myId = this.net.myId;
    this.chat = [];
    this.lobby = {
      phase: 'lobby', raceId: 0,
      race: { track: this.game.store.get('track', 0), laps: 3 },
      players: [{ id: this.myId, name, vehicle: this.game.store.get('car', 0), color: null, number: NUMBERS[0], ready: true, host: true, status: 'lobby' }],
    };
    this.setBusy(false);
    this.open();
    this.addChat({ system: true, text: `Lobby created. Share the room code ${this.net.code} with your friends.` });
  }

  async join(code) {
    const name = cleanName($('mp-name').value);
    this.game.store.set('mpName', name);
    this.setBusy(true);
    this.status('Connecting…');
    this.net = new Net();
    try {
      await this.net.join(code);
    } catch (err) {
      this.net.close(); this.net = null;
      this.setBusy(false);
      return this.status(err.message, true);
    }
    this.attachNet();
    this.myId = this.net.myId;
    this.status('Joining lobby…');
    this.net.send({ t: 'hello', v: PROTOCOL, name, vehicle: this.game.store.get('car', 0) });
    this.welcomeTimer = setTimeout(() => this.lost('The lobby didn\'t respond'), 10000);
  }

  leave() {
    if (this.game.raceActive()) this.game.endRace();
    this.stopStates();
    this.net?.close();
    this.net = null;
    this.lobby = null;
    this.chat = [];
    this.setBusy(false);
    this.game.toMenu();
  }

  lost(reason) {
    clearTimeout(this.welcomeTimer);
    const inRace = this.game.raceActive();
    this.leave();
    this.game.toast(reason, 3);
    if (!inRace) { this.game.openMultiplayer(); this.status(reason, true); }
  }

  // -------------------------------------------------------------------------
  // Player actions (local)
  // -------------------------------------------------------------------------
  pick(vehicle) {
    if (!this.lobby || this.lobby.phase !== 'lobby') return; // can't change rides while a race is running
    this.game.store.set('car', vehicle);
    if (this.isHost) this.hostApply(this.myId, { t: 'pick', vehicle });
    else { this.me.vehicle = vehicle; this.render(); this.net.send({ t: 'pick', vehicle }); }
  }

  setReady(ready) {
    if (this.isHost || !this.lobby) return;
    this.me.ready = ready; this.render();
    this.net.send({ t: 'ready', ready });
  }

  sendChat(text) {
    text = cleanText(text);
    if (!text || !this.lobby) return;
    if (this.isHost) this.hostApply(this.myId, { t: 'chat', text });
    else this.net.send({ t: 'chat', text });
  }

  /** Back to the lobby after a race (results screen / leave race). */
  returnToLobby() {
    this.stopStates();
    if (!this.lobby) return this.game.toMenu();
    if (this.isHost) this.hostApply(this.myId, { t: 'back' });
    else { this.me.status = 'lobby'; this.me.ready = false; this.net.send({ t: 'back' }); }
    this.game.openMultiplayer();
  }

  // -------------------------------------------------------------------------
  // Host logic
  // -------------------------------------------------------------------------
  canStart() {
    const L = this.lobby;
    if (L.players.length < 2) return [false, 'Waiting for at least one more player to join…'];
    if (L.players.some((p) => p.status === 'racing')) return [false, 'Waiting for everyone to come back from the last race…'];
    const notReady = L.players.filter((p) => !p.host && !p.ready);
    if (notReady.length) return [false, `Waiting for ${notReady.map((p) => p.name).join(', ')} to be ready…`];
    return [true, 'Everyone is ready — start the race!'];
  }

  /** Give every duplicate ride (after the first player to pick it) its own paint. */
  assignColors() {
    const { VEHICLES } = this.game;
    const used = new Map();
    for (const p of this.lobby.players) {
      const stock = VEHICLES[p.vehicle].color;
      const taken = used.get(p.vehicle);
      if (!taken) { used.set(p.vehicle, [stock]); p.color = null; continue; }
      const keep = p.color != null && taken.every((c) => colorDist(c, p.color) > 90) ? p.color : null;
      p.color = keep ?? RIDE_COLORS.find((c) => taken.every((t) => colorDist(t, c) > 90)) ?? RIDE_COLORS[taken.length % RIDE_COLORS.length];
      taken.push(p.color);
    }
  }

  hostBroadcastLobby() {
    this.assignColors();
    this.net.broadcast({ t: 'lobby', lobby: this.lobby });
    this.render();
  }

  hostSetRace(track, laps) {
    if (!this.isHost || this.lobby.phase !== 'lobby') return;
    if (!(track >= 0 && track < this.game.TRACKS.length) || !LAP_PRESETS.includes(laps)) return;
    this.lobby.race = { track, laps };
    this.hostBroadcastLobby();
  }

  hostStart() {
    if (!this.isHost || !this.canStart()[0]) return;
    const L = this.lobby;
    L.phase = 'racing';
    L.raceId++;
    for (const p of L.players) { p.status = 'racing'; p.finished = null; }
    const msg = { t: 'start', race: L.race, players: L.players, raceId: L.raceId };
    this.net.broadcast(msg);
    this.hostBroadcastLobby();
    this.beginRace(msg);
  }

  hostSystem(text) {
    const m = { system: true, text };
    this.net.broadcast({ t: 'chat', m });
    this.addChat(m);
  }

  hostRemove(id) {
    if (!this.isHost) return;
    const i = this.lobby.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [p] = this.lobby.players.splice(i, 1);
    this.net.broadcast({ t: 'left', id });
    this.game.removeRemote(id);
    this.hostSystem(`${p.name} left`);
    this.hostCheckPhase();
    this.hostBroadcastLobby();
  }

  hostCheckPhase() {
    if (this.lobby.phase === 'racing' && !this.lobby.players.some((p) => p.status === 'racing')) this.lobby.phase = 'lobby';
  }

  /** Apply a message from a player (`from` = peer id, or the host's own id for local actions). */
  hostApply(from, msg) {
    const L = this.lobby, { VEHICLES } = this.game;
    if (msg.t === 'hello') {
      const reject = (reason) => { this.net.send({ t: 'reject', reason }, from); setTimeout(() => this.net.kick(from), 300); };
      if (msg.v !== PROTOCOL) return reject('Different game version — update and try again');
      if (L.players.length >= MAX_PLAYERS) return reject('The lobby is full');
      if (L.phase === 'racing') return reject('A race is in progress — try again in a moment');
      if (L.players.some((p) => p.id === from)) return;
      const usedNums = new Set(L.players.map((p) => p.number));
      const vehicle = Number.isInteger(msg.vehicle) && msg.vehicle >= 0 && msg.vehicle < VEHICLES.length ? msg.vehicle : 0;
      const p = { id: from, name: cleanName(msg.name), vehicle, color: null, number: NUMBERS.find((n) => !usedNums.has(n)) ?? 99, ready: false, host: false, status: 'lobby' };
      L.players.push(p);
      this.assignColors();
      this.net.send({ t: 'welcome', id: from, lobby: L, chat: this.chat }, from);
      this.hostSystem(`${p.name} joined`);
      return this.hostBroadcastLobby();
    }
    const p = L.players.find((q) => q.id === from);
    if (!p) return;
    switch (msg.t) {
      case 'pick':
        if (L.phase !== 'lobby' || !Number.isInteger(msg.vehicle) || msg.vehicle < 0 || msg.vehicle >= VEHICLES.length) return;
        p.vehicle = msg.vehicle;
        return this.hostBroadcastLobby();
      case 'ready':
        p.ready = !!msg.ready;
        return this.hostBroadcastLobby();
      case 'chat': {
        const text = cleanText(msg.text);
        if (!text) return;
        const now = performance.now(), hist = (this.rate.get(from) || []).filter((t) => now - t < 3000);
        if (hist.length >= 5) return; // max 5 messages / 3 s per player
        hist.push(now); this.rate.set(from, hist);
        const m = { id: from, name: p.name, color: p.color ?? VEHICLES[p.vehicle].color, text };
        this.net.broadcast({ t: 'chat', m });
        return this.addChat(m);
      }
      case 'state':
        if (p.status !== 'racing' || !Array.isArray(msg.s)) return;
        if (from !== this.myId) this.game.applyRemoteState(from, msg.s);
        return this.net.broadcast({ t: 'state', id: from, s: msg.s }, from);
      case 'finish':
        if (p.status !== 'racing' || p.finished != null || !(msg.time > 0)) return;
        p.finished = msg.time;
        if (from !== this.myId) this.game.remoteFinish(from, msg.time, msg.best);
        return this.net.broadcast({ t: 'finish', id: from, time: msg.time, best: msg.best }, from);
      case 'back':
        p.status = 'lobby'; p.ready = !!p.host;
        if (from !== this.myId) this.game.removeRemote(from);
        this.net.broadcast({ t: 'left-race', id: from }, from);
        this.hostCheckPhase();
        return this.hostBroadcastLobby();
    }
  }

  // -------------------------------------------------------------------------
  // Messages
  // -------------------------------------------------------------------------
  onMessage(from, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (this.isHost) return this.hostApply(from, msg);
    switch (msg.t) {
      case 'welcome':
        clearTimeout(this.welcomeTimer);
        this.myId = msg.id;
        this.lobby = msg.lobby;
        this.chat = Array.isArray(msg.chat) ? msg.chat.slice(-CHAT_HISTORY) : [];
        this.setBusy(false);
        this.open();
        this.renderChat();
        break;
      case 'reject':
        clearTimeout(this.welcomeTimer);
        this.net.close(); this.net = null;
        this.setBusy(false);
        this.status(String(msg.reason || 'Rejected'), true);
        break;
      case 'lobby': {
        const mine = this.me;
        this.lobby = msg.lobby;
        // keep my local "back in lobby" status until the host has processed it
        if (mine && mine.status === 'lobby' && this.me?.status === 'racing' && !this.game.raceActive()) this.me.status = 'lobby';
        if (!this.game.raceActive()) this.render();
        break;
      }
      case 'chat':
        if (msg.m) this.addChat({ ...msg.m, text: cleanText(msg.m.text), name: cleanName(msg.m.name) });
        break;
      case 'start':
        this.beginRace(msg);
        break;
      case 'state':
        this.game.applyRemoteState(msg.id, msg.s);
        break;
      case 'finish':
        this.game.remoteFinish(msg.id, msg.time, msg.best);
        break;
      case 'left':
      case 'left-race':
        this.game.removeRemote(msg.id);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Racing
  // -------------------------------------------------------------------------
  beginRace(msg) {
    const players = msg.players.map((p) => ({ ...p, name: cleanName(p.name) }));
    this.game.startRace(msg.race, players, this.myId);
    this.stopStates();
    this.stateTimer = setInterval(() => {
      if (!this.game.raceActive()) return;
      const s = this.game.localState();
      if (!s) return;
      if (this.isHost) this.hostApply(this.myId, { t: 'state', s });
      else this.net.send({ t: 'state', s });
    }, 1000 / STATE_HZ);
  }

  stopStates() { clearInterval(this.stateTimer); this.stateTimer = null; }

  /** Called by the game when the local player crosses the finish line. */
  localFinished(time, best) {
    if (this.isHost) this.hostApply(this.myId, { t: 'finish', time, best });
    else this.net?.send({ t: 'finish', time, best });
  }
}
