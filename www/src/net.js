// Peer-to-peer transport over PeerJS (WebRTC data channels).
//
// Star topology: the player who creates a lobby is the host and acts as the server; everyone
// else opens one data connection to the host. The public PeerJS broker (0.peerjs.com) is only
// used to introduce peers; game data then flows browser-to-browser (or via PeerJS's public TURN
// relay when a direct path isn't possible). Nothing here runs until Multiplayer is opened.

export const PROTOCOL = 1;
const ID_PREFIX = 'tinytrucks-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
const JOIN_TIMEOUT_MS = 15000;

let peerLib = null;
/** Load the vendored PeerJS script on demand (single-player never loads it). */
export function loadPeerJS() {
  if (window.Peer) return Promise.resolve();
  return (peerLib ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/peerjs/peerjs.min.js';
    s.onload = () => resolve();
    s.onerror = () => { peerLib = null; reject(new Error('Could not load the networking library')); };
    document.head.appendChild(s);
  }));
}

export function makeCode() {
  const r = crypto.getRandomValues(new Uint8Array(5));
  return [...r].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
export const normalizeCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

// Optional self-hosted broker: ?peerhost=host[:port] (defaults to the public PeerJS cloud)
function peerOptions() {
  const o = { debug: 0 };
  const q = new URLSearchParams(location.search);
  if (q.get('ice') === 'local') o.config = { iceServers: [] }; // tests: same-machine peers, no STUN/TURN
  const h = q.get('peerhost');
  if (h) { const [host, port] = h.split(':'); Object.assign(o, { host, port: +(port || 443), secure: (port || '443') === '443', path: '/' }); }
  return o;
}

function describe(err) {
  switch (err?.type) {
    case 'unavailable-id': return 'That room code is already in use — try again';
    case 'peer-unavailable': return 'No lobby found with that code';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      return 'Can\'t reach the matchmaking service — check your internet connection';
    case 'browser-incompatible': return 'This browser doesn\'t support peer-to-peer connections';
    default: return err?.message || 'Connection error';
  }
}

/**
 * Events (EventTarget): 'message' {from, msg}, 'peer-open' {id}, 'peer-close' {id},
 * 'host-close', 'error' {message}.
 */
export class Net extends EventTarget {
  constructor() {
    super();
    this.peer = null;
    this.conns = new Map(); // host: peerId -> DataConnection
    this.hostConn = null;   // client: connection to the host
    this.isHost = false;
    this.myId = null;
    this.code = null;
  }

  _emit(type, detail = {}) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  /** Create a lobby. Resolves with the room code. */
  async host() {
    await loadPeerJS();
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = makeCode();
      try {
        await new Promise((resolve, reject) => {
          const peer = new window.Peer(ID_PREFIX + code, peerOptions());
          const fail = (err) => { peer.destroy(); reject(err); };
          peer.once('open', (id) => {
            peer.off('error', fail);
            this.peer = peer; this.isHost = true; this.myId = id; this.code = code;
            peer.on('connection', (conn) => this._accept(conn));
            peer.on('error', (err) => this._emit('error', { message: describe(err) }));
            // lost the broker: existing player connections keep working; re-register so new players can join
            peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
            resolve();
          });
          peer.once('error', fail);
        });
        return this.code;
      } catch (err) {
        if (err?.type !== 'unavailable-id') throw new Error(describe(err));
      }
    }
    throw new Error('Could not create a lobby — try again');
  }

  _accept(conn) {
    conn.on('open', () => { this.conns.set(conn.peer, conn); this._emit('peer-open', { id: conn.peer }); });
    conn.on('data', (msg) => this._emit('message', { from: conn.peer, msg }));
    const gone = () => { if (this.conns.delete(conn.peer)) this._emit('peer-close', { id: conn.peer }); };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  /** Join a lobby by code. */
  async join(code) {
    await loadPeerJS();
    code = normalizeCode(code);
    if (code.length !== 5) throw new Error('Room codes have 5 characters');
    await new Promise((resolve, reject) => {
      const peer = new window.Peer(peerOptions());
      const timer = setTimeout(() => { peer.destroy(); reject(new Error('The lobby didn\'t answer — check the code')); }, JOIN_TIMEOUT_MS);
      const fail = (err) => { clearTimeout(timer); peer.destroy(); reject(new Error(describe(err))); };
      peer.once('error', fail);
      peer.once('open', (id) => {
        const conn = peer.connect(ID_PREFIX + code, { reliable: true, serialization: 'json' });
        conn.once('open', () => {
          clearTimeout(timer);
          peer.off('error', fail);
          this.peer = peer; this.hostConn = conn; this.isHost = false; this.myId = id; this.code = code;
          conn.on('data', (msg) => this._emit('message', { from: 'host', msg }));
          const gone = () => { if (this.hostConn === conn) { this.hostConn = null; this._emit('host-close'); } };
          conn.on('close', gone);
          conn.on('error', gone);
          peer.on('error', (err) => { if (err.type !== 'peer-unavailable') this._emit('error', { message: describe(err) }); });
          resolve();
        });
      });
    });
  }

  /** Client: send to host. Host: send to one peer. */
  send(msg, to) {
    if (this.isHost) { const c = this.conns.get(to); if (c?.open) c.send(msg); }
    else if (this.hostConn?.open) this.hostConn.send(msg);
  }

  /** Host only: send to every connected player (optionally except one). */
  broadcast(msg, except) {
    for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
  }

  /** Host only: drop a player. */
  kick(id) { this.conns.get(id)?.close(); this.conns.delete(id); }

  close() {
    this.hostConn = null;
    this.conns.clear();
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
    this.peer = null;
  }
}
