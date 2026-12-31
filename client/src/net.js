// Netzwerk ohne eigenen Server: Peer-to-Peer ueber WebRTC (PeerJS).
//
// Host:      erstellt den Raum. Sein Browser startet die Spiel-Simulation (host.worker.js)
//            und ist ueber die Peer-ID "<PREFIX><CODE>" erreichbar.
// Mitspieler: verbinden sich direkt mit dem Host.
//
// Der oeffentliche PeerJS-Vermittlungsdienst (0.peerjs.com) wird nur fuer den
// Verbindungsaufbau gebraucht. Die Spieldaten laufen direkt zwischen den Browsern
// (bei strengen Firewalls ueber die TURN-Relays von PeerJS).
import { Peer } from 'peerjs';
import { MAX_PLAYERS } from '../../shared/config.js';

const PREFIX = 'wave-breakers-r1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const randomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export class Net {
  constructor() {
    this.handlers = new Map();
    this.reset();
  }

  reset() {
    this.mode = null;        // 'host' | 'client'
    this.id = null;
    this.peer = null;
    this.worker = null;
    this.conns = new Map();  // nur Host: Peer-ID -> DataConnection
    this.hostConn = null;    // nur Mitspieler
    this.pendingAck = null;
  }

  on(ev, fn) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, []);
    this.handlers.get(ev).push(fn);
  }

  dispatch(ev, data) {
    if (ev === 'joined') {
      const ack = this.pendingAck;
      this.pendingAck = null;
      ack?.(data);
      return;
    }
    for (const fn of this.handlers.get(ev) || []) fn(data);
  }

  emit(ev, data, ack) {
    if (ev === 'create') return this.create(data?.name, ack);
    if (ev === 'join') return this.join(data?.code, data?.name, ack);
    if (ev === 'leave') return this.leave();
    if (this.mode === 'host') this.worker?.postMessage({ t: 'msg', id: this.id, ev, data });
    else if (this.hostConn?.open) this.hostConn.send({ ev, data });
  }

  // ------------------------------------------------------------ Host
  create(name, ack, tries = 0) {
    this.leave();
    const code = randomCode();
    const peer = new Peer(PREFIX + code);
    this.peer = peer;
    peer.on('open', (id) => {
      this.mode = 'host';
      this.id = id;
      this.code = code;
      const worker = new Worker(new URL('./host.worker.js', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.onmessage = ({ data: m }) => this.route(m);
      // Test-Schalter (?debug&mission=N): gleich mit Mission N anfangen
      const q = new URLSearchParams(location.search);
      worker.postMessage({ t: 'init', code, level: q.has('debug') ? Number(q.get('mission')) || 1 : 1, god: q.has('debug') && q.has('god'), debug: q.has('debug') });
      this.pendingAck = ack;
      worker.postMessage({ t: 'join', id, name });
    });
    peer.on('connection', (conn) => this.acceptConnection(conn));
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && tries < 5) { peer.destroy(); return this.create(name, ack, tries + 1); }
      if (this.mode !== 'host') { ack?.({ ok: false, error: errorText(err) }); this.leave(); }
    });
    peer.on('disconnected', () => { if (this.mode === 'host' && !peer.destroyed) peer.reconnect(); });
  }

  acceptConnection(conn) {
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (this.conns.size + 1 >= MAX_PLAYERS) {
          conn.send({ ev: 'joined', data: { ok: false, error: 'Raum ist voll.' } });
          setTimeout(() => conn.close(), 500);
          return;
        }
        this.conns.set(conn.peer, conn);
        this.worker?.postMessage({ t: 'join', id: conn.peer, name: String(m.name || '').slice(0, 16) });
        return;
      }
      if (this.conns.has(conn.peer) && typeof m.ev === 'string') {
        this.worker?.postMessage({ t: 'msg', id: conn.peer, ev: m.ev, data: m.data });
      }
    });
    const drop = () => {
      if (!this.conns.has(conn.peer)) return;
      this.conns.delete(conn.peer);
      this.worker?.postMessage({ t: 'leave', id: conn.peer });
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  /** Nachricht aus der Simulation an die richtigen Spieler verteilen. */
  route({ to, except, ev, data }) {
    if (to) {
      if (to === this.id) this.dispatch(ev, data);
      else this.sendTo(this.conns.get(to), ev, data);
      return;
    }
    if (except !== this.id) this.dispatch(ev, data);
    for (const [id, conn] of this.conns) if (id !== except) this.sendTo(conn, ev, data);
  }

  sendTo(conn, ev, data) {
    if (conn?.open) {
      try { conn.send({ ev, data }); } catch { /* Verbindung bricht gerade ab */ }
    }
  }

  // ------------------------------------------------------------ Mitspieler
  join(code, name, ack) {
    this.leave();
    code = String(code || '').toUpperCase().trim();
    const peer = new Peer();
    this.peer = peer;
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ack?.(res);
      if (!res.ok) this.leave();
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Keine Antwort vom Host. Stimmt der Code?' }), 15000);
    peer.on('open', (id) => {
      this.mode = 'client';
      this.id = id;
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      this.hostConn = conn;
      conn.on('open', () => {
        this.pendingAck = (res) => finish(res);
        conn.send({ t: 'hello', name });
      });
      conn.on('data', (m) => { if (m && typeof m.ev === 'string') this.dispatch(m.ev, m.data); });
      conn.on('close', () => {
        if (this.hostConn === conn) { this.leave(); this.dispatch('disconnect', { reason: 'host' }); }
      });
    });
    peer.on('error', (err) => {
      if (!done) finish({ ok: false, error: errorText(err) });
      // nur wenn der HOST weg ist (ein fehlgeschlagener Sprechfunk-Anruf zu einem Mitspieler ist kein Grund zu gehen)
      else if ((err.type === 'peer-unavailable' && String(err.message || '').includes(PREFIX)) || (err.type === 'webrtc' && !this.hostConn?.open)) {
        this.leave();
        this.dispatch('disconnect', { reason: 'host' });
      }
    });
  }

  // ------------------------------------------------------------ Aufraeumen
  leave() {
    // erst alles vergessen, dann schliessen -> die close-Ereignisse loesen nichts mehr aus
    const { worker, conns, hostConn, peer } = this;
    this.reset();
    worker?.terminate();
    for (const c of conns.values()) c.close();
    hostConn?.close();
    if (peer && !peer.destroyed) peer.destroy();
  }
}

function errorText(err) {
  switch (err?.type) {
    case 'peer-unavailable': return 'Raum nicht gefunden. Stimmt der Code und ist der Host noch online?';
    case 'browser-incompatible': return 'Dein Browser unterstützt kein WebRTC.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      return 'Keine Verbindung zum Vermittlungsdienst. Bitte Internet prüfen und nochmal versuchen.';
    default: return `Verbindung fehlgeschlagen (${err?.type || 'unbekannt'}).`;
  }
}
