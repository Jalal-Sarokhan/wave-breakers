// Ein Spielraum: Lobby, Wellen, Gegner-KI, Drops, Punkte.
// Laeuft im Browser des Hosts (Web Worker). Der Host ist "Chef" ueber Gegner,
// Leben und Punkte -> alle sehen dasselbe.
// send(to, except, ev, data): to = Spieler-ID oder null (= alle), except = auszulassende ID.
import * as C from './config.js';
import { installMission } from './mission.js';
import { heightAt, groundAt, rayObstacles, lineOfSight, resolveCircle, zoneOf, navStep, rayWindows, windowById, windowList, nearby, detour } from './world.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const r2 = (v) => Math.round(v * 100) / 100;

function rotY(x, z, deg) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [x * c - z * s, x * s + z * c];
}

export class Room {
  constructor(code, layout, send) {
    this.send = send;
    this.code = code;
    this.layout = layout;
    this.players = new Map();
    this.host = null;
    this.state = 'LOBBY';               // LOBBY | PLAYING | GAMEOVER | WIN
    this.difficultyName = C.DEFAULT_DIFFICULTY;
    this.level = 1;                     // naechste Mission (1-10)
    this.nextEnemyId = 1;
    this.nextPickupId = 1;
    this.colorsUsed = new Set();
    this.resetGame();
    this.lastTick = Date.now();
    this.snapAcc = 0;
    this.timer = setInterval(() => this.tick(), 1000 / C.TICK_RATE);
  }

  get difficulty() { return C.DIFFICULTIES[this.difficultyName]; }
  emit(ev, data) { this.send(null, null, ev, data); }
  emitTo(id, ev, data) { this.send(id, null, ev, data); }
  emitExcept(id, ev, data) { this.send(null, id, ev, data); }

  handle(id, ev, data) {
    switch (ev) {
      case 'difficulty': return this.setDifficulty(id, data);
      case 'level': return this.setLevel(id, data);
      case 'start': return this.start(id);
      case 'state': return this.onState(id, data);
      case 'shot': return this.onShot(id, data || {});
      case 'hit': return this.onHit(id, data || {});
      case 'boom': return this.onBoom(id, data);
      case 'chat': return this.onChat(id, data);
      case 'enter': return this.enterVehicle(id, data);
      case 'exit': return this.leaveVehicle(this.players.get(id));
      case 'seat': return this.switchSeat(id, data);
      case 'break': return this.onBreak(id, data || {});
      case 'shotobj': return this.onShotObj(id, data || {});
      case 'glass': return this.onGlass(data?.w);
      case 'tyre': return this.onTyre(id, data || {});
      case 'vhit': return this.onVehicleHit(id, data || {});
      case 'nade': return this.onNade(id, data || {});
      case 'smoke': return this.onSmoke(id, data || {});
      case 'drop': return this.onDrop(id, data || {});
      case 'fall': return this.onFall(id, data || {});
      case 'med': return this.onMed(id, data || {});
      case 'talk': return this.onTalk(id, data);
      case 'ping': return this.onPing(id, data || {});
      case 'pause': { const p = this.players.get(id); if (p) p.paused = !!data; return undefined; }
      default: return undefined;
    }
  }

  resetGame() {
    this.wave = 0;
    this.hour = C.START_HOUR;
    this.weather = 'clear'; this.prevWeather = 'clear'; this.weatherBlend = 1;
    this.weatherTimer = C.WEATHER_MIN_S;
    this.vehicles = new Map();
    (this.layout.vehicleSpots || []).forEach((sp, i) => this.vehicles.set(i + 1, this.newVehicle(i + 1, i)));
    this.enemies = new Map();
    this.pickups = new Map();
    this.smokes = [];
    this.corpses = [];
    this.suspicion = new Map();
    this.mission = null;
    this.spawnQueue = 0;
    this.spawnTimer = 0;
    this.breakTimer = 0;
    this.teamScore = 0;
    this.time = 0;
    this.lastCount = null;
    this.nadeCd = 0;
    // zerstoerte Baeume/Kisten/Faesser wieder aufstellen
    this.broken = new Set();
    this.glass = new Set();
    for (const o of this.layout.obstacles) { if (o.dead) delete o.dead; if (o.dmg) delete o.dmg; }
  }

  onGlass(w) {
    if (this.state !== 'PLAYING' || !Number.isInteger(w) || this.glass.has(w) || !windowById(w)) return;
    this.glass.add(w);
    this.emit('glass', { w });
  }

  /** Reifen/Motor k von Fahrzeug v getroffen */
  onTyre(id, d) {
    const p = this.players.get(id), v = this.vehicles.get(d.v | 0);
    if (!p || p.dead || !v || v.dead || this.state !== 'PLAYING') return;
    this.hitTyre(v, d.k | 0, Math.min(6, Math.max(0.5, +d.dmg || 1)));
  }
  hitTyre(v, k, dmg = 1) {
    if (!v.tyres || !(v.tyres[k] > 0)) return;
    v.tyres[k] = Math.max(0, v.tyres[k] - dmg);
    if (v.tyres[k] === 0) this.emit('tyre', { v: v.id, k, x: r2(v.x), y: r2(v.y), z: r2(v.z) });
  }
  /** Explosion: Reifen/Motoren in der Naehe gehen kaputt */
  blastTyres(x, z, radius) {
    for (const v of this.vehicles.values()) {
      if (v.dead || Math.hypot(v.x - x, v.z - z) > radius + 1.5) continue;
      v.tyres.forEach((_, k) => { if (Math.random() < 0.7) this.hitTyre(v, k, 9); });
    }
  }

  /** Treffer auf zerstoerbare Dinge: h = [[Index, Schaden], ...] */
  onShotObj(id, d) {
    const p = this.players.get(id);
    if (!p || p.downed || p.dead || this.state !== 'PLAYING' || !Array.isArray(d.h)) return;
    for (const [i, dmg] of d.h.slice(0, 12)) {
      const o = this.layout.obstacles[i | 0];
      if (!o || !o.brk || o.dead || Math.hypot(o.x - p.x, o.z - p.z) > 320) continue;
      o.dmg = (o.dmg || 0) + Math.min(6, Math.max(0, +dmg || 0));
      if (o.dmg >= C.BREAK_HP[o.brk]) this.destroyObj(i | 0, p, o.x - p.x, o.z - p.z, 3);
    }
  }

  /** Hindernis zerstoeren; Faesser explodieren (Kettenreaktion moeglich). */
  destroyObj(i, by, dx, dz, sp) {
    const o = this.layout.obstacles[i];
    if (!o || o.dead) return;
    o.dead = true;
    this.broken.add(i);
    const L = Math.hypot(dx, dz) || 1;
    this.emit('broken', { i, dx: r2(dx / L), dz: r2(dz / L), sp, ex: o.brk === 'barrel' ? 1 : 0 });
    if (o.brk === 'barrel') {
      const B = C.BARREL_BLAST, y = heightAt(o.x, o.z) + 0.6;
      this.emit('boom', { x: r2(o.x), y: r2(y), z: r2(o.z) });
      if (by) for (const e of this.enemies.values()) {
        if (e.dying) continue;
        const dd = Math.hypot(e.x - o.x, e.y + e.scale - y, e.z - o.z);
        if (dd < B.radius + 0.5 * e.scale) this.damageEnemy(e, B.damage * Math.max(0.35, 1 - dd / B.radius), by, false);
      }
      for (const q of this.players.values()) {
        const dd = Math.hypot(q.x - o.x, q.y + 1 - y, q.z - o.z);
        if (dd < B.radius) this.damagePlayer(q, (B.playerDamage * (1 - dd / B.radius)) / this.difficulty.dmg, { x: o.x, z: o.z }, 'explodierendes Fass');
      }
      setTimeout(() => this.blastObjects(o.x, y, o.z, B.radius * 0.8, by), 120);   // Kettenreaktion
      this.blastTyres(o.x, o.z, B.radius * 0.6);
      this.blastGlass(o.x, y, o.z, B.radius);
    }
  }

  blastGlass(x, y, z, radius) {
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos((a / 16) * Math.PI * 2), dz = Math.sin((a / 16) * Math.PI * 2);
      for (const { w } of rayWindows(x, y, z, dx, 0, dz, radius)) this.onGlass(w.id);
    }
  }

  blastObjects(x, y, z, radius, by) {
    if (this.state !== 'PLAYING') return;
    this.layout.obstacles.forEach((o, i) => {
      if (!o.brk || o.dead) return;
      if (Math.hypot(o.x - x, o.z - z) < radius && Math.abs(o.y0 - y) < radius) this.destroyObj(i, by, o.x - x, o.z - z, 8);
    });
  }

  onBreak(id, d) {
    const p = this.players.get(id), i = d.i | 0, o = this.layout.obstacles[i];
    if (!p || !o || !o.brk || o.dead || this.state !== 'PLAYING') return;
    const v = p.vehicle && this.vehicles.get(p.vehicle);
    if (!v || v.dead || v.type === 'boat' || p.seat !== 0 || Math.hypot(v.x - o.x, v.z - o.z) > 4.5) return;
    o.dead = true;
    this.broken.add(i);
    this.emit('broken', { i, dx: r2(Math.sin(v.yaw)), dz: r2(Math.cos(v.yaw)), sp: r2(Math.abs(v.speed)) });
  }

  // ------------------------------------------------------------ Tageszeit + Wetter
  updateSky(dt) {
    this.hour = (this.hour + (dt * 24) / (C.DAY_MINUTES * 60)) % 24;
    this.weatherBlend = Math.min(1, this.weatherBlend + dt / C.WEATHER_BLEND_S);
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      this.weatherTimer = rnd(C.WEATHER_MIN_S, C.WEATHER_MAX_S);
      let r = Math.random(), next = 'clear';
      for (const w of C.WEATHERS) { r -= C.WEATHER_WEIGHTS[w]; if (r <= 0) { next = w; break; } }
      if (next !== this.weather) { this.prevWeather = this.weather; this.weather = next; this.weatherBlend = 0; }
    }
  }

  /** Aktuelle Sichtweite der Gegner (fliessender Uebergang beim Wetterwechsel). */
  enemyVisibility() {
    const night = C.nightFactor(this.hour);
    const a = C.visibility(this.prevWeather, night), b = C.visibility(this.weather, night);
    return a + (b - a) * this.weatherBlend;
  }

  // ------------------------------------------------------------ Fahrzeuge
  newVehicle(id, spot) {
    const sp = this.layout.vehicleSpots[spot];
    const T = C.vehicleType(sp.type);
    const y = sp.type === 'boat' ? C.WATER_LEVEL : heightAt(sp.x, sp.z);
    const nT = sp.type === 'boat' ? 2 : T.seats.length === 2 ? 2 : 4;   // Reifen bzw. Motoren
    return { id, spot, type: sp.type, x: sp.x, y, z: sp.z, yaw: sp.yaw, pitch: 0, roll: 0, speed: 0, steer: 0,
      hp: T.hp, dead: false, seats: T.seats.map(() => null), tyres: new Array(nT).fill(C.TYRE_HP[sp.type] || 1) };
  }

  vehicleLocal(v, x, z) {
    const dx = x - v.x, dz = z - v.z, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    return [dx * c - dz * s, dx * s + dz * c];      // [seitlich, vorwaerts]
  }

  enterVehicle(id, d) {
    const p = this.players.get(id);
    const v = this.vehicles.get(d?.v | 0);
    if (!p || !v || v.dead || p.downed || p.dead || p.vehicle) return;
    if (Math.hypot(p.x - v.x, p.z - v.z) > C.vehicleType(v.type).enterRadius + 0.5) return;
    if (v.crew?.some((id) => id != null && this.enemies.get(id)?.ride)) return;     // Gegner sitzen drin
    const seat = d.seat !== undefined && d.seat >= 0 && d.seat < v.seats.length && v.seats[d.seat] === null ? d.seat | 0 : v.seats.indexOf(null);
    if (seat < 0) return;
    v.seats[seat] = id;
    p.vehicle = v.id; p.seat = seat;
    this.emit('vseat', { v: v.id, seats: v.seats });
  }

  /** Sitz wechseln (z. B. Fahrer -> Bord-MG), nur auf einen freien Sitz und als Fahrer nur fast im Stand. */
  switchSeat(id, d) {
    const p = this.players.get(id);
    const v = p?.vehicle && this.vehicles.get(p.vehicle);
    if (!v || v.dead || p.downed || p.dead) return;
    const to = d?.seat;
    if (!Number.isInteger(to) || to < 0 || to >= v.seats.length || to === p.seat || v.seats[to] !== null) return;
    if (p.seat === 0 && Math.abs(v.speed) > C.SEAT_SWITCH_SPEED + 1) return;
    v.seats[p.seat] = null;
    v.seats[to] = id;
    p.seat = to;
    this.emit('vseat', { v: v.id, seats: v.seats });
  }

  leaveVehicle(p) {
    if (!p?.vehicle) return;
    const v = this.vehicles.get(p.vehicle);
    if (v) { v.seats = v.seats.map((s) => (s === p.id ? null : s)); this.emit('vseat', { v: v.id, seats: v.seats }); }
    p.vehicle = null; p.seat = -1;
  }

  onVehicleHit(id, d) {
    const p = this.players.get(id), v = this.vehicles.get(d.v | 0);
    if (!p || p.dead || p.downed || !v || v.dead || this.state !== 'PLAYING' || p.vehicle === v.id) return;
    if (Math.hypot(v.x - p.x, v.z - p.z) > 320) return;
    this.damageVehicle(v, Math.min(6, Math.max(0.5, +d.dmg || 1)) * C.VEHICLE_HIT, p);
  }

  damageVehicle(v, amount, by = null) {
    if (v.dead) return;
    v.hp -= amount;
    if (v.hp > 0) return;
    v.dead = true; v.speed = 0;
    const B = C.VEHICLE_BLAST, y = v.y + 0.8;
    this.emit('vboom', { v: v.id, x: r2(v.x), y: r2(v.y + 1), z: r2(v.z) });
    for (const id of v.crew || []) {
      const e = id != null && this.enemies.get(id);
      if (!e) continue;
      if (by) this.damageEnemy(e, 999, by, false, 'boom'); else this.enemies.delete(id);
    }
    v.crew = null;
    // Insassen: entweder sofort tot oder fast alles Blut weg
    const inside = new Set();
    for (const pid of v.seats) {
      const p = pid && this.players.get(pid);
      if (!p) continue;
      inside.add(p);
      this.leaveVehicle(p);
      this.emitTo(p.id, 'ejected', { v: v.id });
      if (p.downed || p.dead) continue;
      if (Math.random() < B.killChance) {
        this.damagePlayer(p, 9999, v);
        if (p.downed) { p.downed = false; p.dead = true; this.emit('died', { id: p.id, name: p.name }); this.checkAllDown(); }
      } else {
        const left = 5 + Math.random() * 12;              // 5-17 Leben bleiben
        if (p.hp > left) this.damagePlayer(p, (p.hp - left) / this.difficulty.dmg, v);
      }
    }
    v.seats = v.seats.map(() => null);
    // Druckwelle: Spieler, Gegner, Dinge und andere Fahrzeuge in der Naehe
    for (const q of this.players.values()) {
      if (inside.has(q) || q.dead) continue;
      const dd = Math.hypot(q.x - v.x, q.y + 1 - y, q.z - v.z);
      if (dd < B.radius) this.damagePlayer(q, (B.playerDamage * (1 - dd / B.radius)) / this.difficulty.dmg, { x: v.x, z: v.z }, 'explodierendes Fahrzeug');
    }
    const credit = by || [...this.players.values()][0];
    if (credit) for (const e of [...this.enemies.values()]) {
      if (e.dying) continue;
      const dd = Math.hypot(e.x - v.x, e.y + e.scale - y, e.z - v.z);
      if (dd < B.radius) this.damageEnemy(e, B.enemyDamage * Math.max(0.3, 1 - dd / B.radius), credit, false);
    }
    this.blastObjects(v.x, y, v.z, B.radius * 0.7, credit);
    this.blastGlass(v.x, y, v.z, B.radius);
    setTimeout(() => {                                     // Kettenreaktion bei anderen Fahrzeugen
      if (this.state !== 'PLAYING') return;
      for (const o of this.vehicles.values()) {
        if (o === v || o.dead) continue;
        const dd = Math.hypot(o.x - v.x, o.z - v.z);
        if (dd < B.radius - 1.5) this.damageVehicle(o, B.chain * (1 - dd / B.radius), by);
      }
    }, 250);
  }

  updateVehicles(dt) {
    for (const v of this.vehicles.values()) {
      if (v.dead) continue;
      const V = C.vehicleType(v.type);
      if (!v.seats[0] && !v.crew) v.speed *= Math.max(0, 1 - dt * 2);          // ohne Fahrer rollt er aus
      if (v.type === 'boat' || Math.abs(v.speed) < V.runOverSpeed) continue;
      const driver = this.players.get(v.seats[0]);
      if (!driver) continue;
      for (const e of this.enemies.values()) {
        if (e.dying || Math.abs(e.y - v.y) > 2) continue;
        const [lx, lz] = this.vehicleLocal(v, e.x, e.z);
        if (Math.abs(lx) < V.halfW + 0.45 * e.scale && Math.abs(lz) < V.halfL + 0.5 * e.scale) {
          if (!e.boss) this.damageEnemy(e, 999, driver, false, 'veh');                  // ueberfahren
          else { this.damageEnemy(e, 4 * dt * Math.abs(v.speed), driver, false, 'veh'); v.speed *= 0.5; }
        }
      }
    }
  }

  /** Gegner nicht durch Fahrzeuge laufen lassen. */
  pushFromVehicles(e) {
    for (const v of this.vehicles.values()) {
      if (v.type === 'boat') continue;
      const V = C.vehicleType(v.type);
      const [lx, lz] = this.vehicleLocal(v, e.x, e.z);
      const ex = V.halfW + 0.4 - Math.abs(lx), ez = V.halfL + 0.4 - Math.abs(lz);
      if (ex <= 0 || ez <= 0 || Math.abs(e.y - v.y) > 2) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      // auf der kuerzeren Achse hinausschieben (lokal -> Welt: x = lx*c + lz*s, z = -lx*s + lz*c)
      if (ex < ez) { const d = Math.sign(lx || 1) * ex; e.x += d * c; e.z -= d * s; }
      else { const d = Math.sign(lz || 1) * ez; e.x += d * s; e.z += d * c; }
    }
  }

  // ------------------------------------------------------------ Spieler
  addPlayer(id, name) {
    let colorIdx = 0;
    while (this.colorsUsed.has(colorIdx)) colorIdx++;
    this.colorsUsed.add(colorIdx);
    const p = {
      id, name, colorIdx, color: C.PLAYER_COLORS[colorIdx % C.PLAYER_COLORS.length],
      x: 0, y: heightAt(0, 0), z: 0, yaw: 0, pitch: 0, stance: 'stand', sprint: false, weapon: 0,
      use: false, hp: C.PLAYER_MAX_HEALTH, downed: false, downedT: 0, dead: false, revive: 0,
      kills: 0, headshots: 0, score: 0, combo: 0, lastKill: -99, bestCombo: 0, shots: 0, hits: 0,
      revives: 0, downs: 0, vehicle: null, seat: -1, uw: false, air: C.AIR_TIME, meds: C.MED.start,
    };
    this.players.set(id, p);
    if (this.broken?.size || this.glass?.size) this.emitTo(id, 'brokenAll', { list: [...this.broken], glass: [...this.glass] });
    if (!this.host) this.host = id;
    if (this.state === 'PLAYING') this.spawnPlayer(p, true);
    this.broadcastRoom();
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.leaveVehicle(p);
    this.colorsUsed.delete(p.colorIdx);
    this.players.delete(id);
    if (this.host === id) this.host = this.players.keys().next().value || null;
    this.emit('left', { id, name: p.name });
    this.broadcastRoom();
    if (this.state === 'PLAYING') this.checkAllDown();
  }

  isEmpty() { return this.players.size === 0; }
  destroy() { clearInterval(this.timer); }

  roomInfo() {
    return {
      code: this.code, host: this.host, state: this.state, difficulty: this.difficultyName,
      wave: this.wave, level: this.level, mission: C.MISSIONS[this.level - 1]?.title, missions: C.MISSIONS.length,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color })),
    };
  }
  broadcastRoom() { this.emit('room', this.roomInfo()); }

  spawnPlayer(p, midGame) {
    // Neben einem lebenden Mitspieler erscheinen (oder in der Mitte)
    const mate = [...this.players.values()].find((o) => o !== p && !o.downed && !o.dead);
    const base = midGame && mate ? [mate.x, mate.z] : [0, 0];
    const a = Math.random() * Math.PI * 2;
    const x = base[0] + Math.cos(a) * 2.5, z = base[1] + Math.sin(a) * 2.5;
    Object.assign(p, { x, z, y: heightAt(x, z), hp: C.PLAYER_MAX_HEALTH, downed: false, dead: false, revive: 0, air: C.AIR_TIME, uw: false, inv: [C.START_WEAPON], armor: 0, meds: C.MED.start });
    this.emitTo(p.id, 'respawn', { x, y: p.y, z });
  }

  /** Host waehlt die Mission (bis zur freigeschalteten; das merkt sich sein Browser) */
  setLevel(id, n) {
    if (id !== this.host || this.state === 'PLAYING' || !Number.isInteger(n) || n < 1 || n > C.MISSIONS.length) return;
    this.level = n;
    this.broadcastRoom();
  }

  setDifficulty(id, name) {
    if (id !== this.host || this.state === 'PLAYING' || !C.DIFFICULTIES[name]) return;
    this.difficultyName = name;
    this.broadcastRoom();
  }

  start(id) {
    if (id !== this.host || this.state === 'PLAYING') return;
    this.resetGame();
    this.state = 'PLAYING';
    this.emit('brokenAll', { list: [], glass: [] });
    for (const p of this.players.values()) {
      Object.assign(p, { kills: 0, headshots: 0, score: 0, combo: 0, lastKill: -99, bestCombo: 0,
        shots: 0, hits: 0, revives: 0, downs: 0, paused: false });
      this.spawnPlayer(p, false);
    }
    this.emit('started', { difficulty: this.difficultyName, level: this.level });
    this.broadcastRoom();
    this.startMission();
  }

  onState(id, s) {
    const p = this.players.get(id);
    if (!p || !s || this.state !== 'PLAYING') return;
    if (!Array.isArray(s.p) || s.p.length !== 3 || !s.p.every(Number.isFinite)) return;
    if (p.downed || p.dead) { p.yaw = +s.yaw || 0; p.pitch = +s.pitch || 0; return; }
    const dtS = this.time - (p.stT ?? this.time);
    if (dtS > 0.02) { p.spd = (p.spd || 0) * 0.5 + 0.5 * Math.min(12, Math.hypot(s.p[0] - p.x, s.p[2] - p.z) / dtS); p.stT = this.time; }
    else if (p.stT === undefined) p.stT = this.time;
    p.x = s.p[0]; p.y = s.p[1]; p.z = s.p[2];
    if (Array.isArray(s.gr) && s.gr.length === 2) p.gr = s.gr.map((n) => Math.max(0, Math.min(9, n | 0)));
    p.nvg = !!s.nv;
    // Schritte: wer laeuft (nicht geduckt/liegend), ist zu hoeren -> Gegner in der Naehe wissen ungefaehr, wo
    const n = s.n | 0;
    if (n > 0 && this.time >= (p.noiseT || 0)) {
      p.noiseT = this.time + C.NOISE.every;
      const R = (n === 2 ? C.NOISE.sprint : C.NOISE.walk) * (this.weather === 'rain' ? C.RAIN.hear : 1);
      for (const e of this.enemies.values()) {
        if (e.los || Math.hypot(e.x - p.x, e.z - p.z) > R) continue;
        if (!e.known || e.known.t < this.time - 1 || e.known.vague) e.known = this.guessPos(p, n === 2 ? 3 : 5);
      }
    }
    if (Array.isArray(s.inv)) p.inv = s.inv.filter((i) => Number.isInteger(i) && C.WEAPONS[i]).slice(0, C.WEAPONS.length);
    p.yaw = +s.yaw || 0; p.pitch = +s.pitch || 0;
    p.stance = ['stand', 'crouch', 'prone', 'swim', 'dive', 'climb'].includes(s.st) ? s.st : 'stand';
    p.sprint = !!s.sp;
    p.weapon = Math.max(0, Math.min(C.WEAPONS.length - 1, s.w | 0));
    p.use = !!s.u;
    p.uw = !!s.uw;          // Kopf unter Wasser
    // Fahrer meldet die Lage des Fahrzeugs
    if (p.vehicle && p.seat === 0 && Array.isArray(s.v) && s.v.length === 7 && s.v.every(Number.isFinite)) {
      const v = this.vehicles.get(p.vehicle);
      if (v && !v.dead) [v.x, v.y, v.z, v.yaw, v.pitch, v.roll, v.speed] = s.v;
    }
  }

  onShot(id, s) {
    const p = this.players.get(id);
    if (!p || p.downed || p.dead || this.state !== 'PLAYING') return;
    p.shots++;
    this.emitExcept(id, 'pshot', { id, w: s.w | 0, o: s.o, e: s.e });
    // Schuesse sind zu hoeren -> Gegner in der Naehe wissen ungefaehr, wo er ist (Messer nicht)
    if (!C.WEAPONS[s.w | 0]?.melee) {
      const sw = C.WEAPONS[s.w | 0];
      const H = (sw?.silenced ? C.SILENCED_HEAR : C.ENEMY_INTEL.hear * (sw?.name === 'SCHARFSCHÜTZE' ? 1.6 : 1)) * (this.weather === 'rain' ? C.RAIN.hear : 1);
      for (const e of this.enemies.values()) {
        if (e.los || Math.hypot(e.x - p.x, e.z - p.z) > H) continue;
        if (!e.known || e.known.t < this.time - 0.8 || e.known.vague) { if (!e.known || this.time - e.known.t > 6) this.bark(e, 'shots'); e.known = this.guessPos(p, 4); }
        e.fought = true;
      }
    }
  }

  onHit(id, h) {
    const p = this.players.get(id);
    if (!p || p.downed || p.dead || this.state !== 'PLAYING') return;
    const e = this.enemies.get(h.e);
    if (!e || e.dying) return;
    let spec = C.WEAPONS[h.w | 0] || C.WEAPONS[0];
    if (h.w === 'mg') {
      const v = p.vehicle && this.vehicles.get(p.vehicle);
      if (!v || p.seat !== C.MG_SEAT[v.type]) return;
      spec = C.MOUNTED_MG;
    }
    // Messer nur aus der Naehe (Spielerposition ist hoechstens ein paar Zehntel veraltet)
    if (spec.melee && Math.hypot(e.x - p.x, e.z - p.z) > spec.range + 1.5) return;
    const head = !!h.head, leg = !head && !!h.leg;
    let dmg = Math.min(Number(h.dmg) || 0, spec.damage) * (head ? C.HEADSHOT_MULTIPLIER : leg ? C.LEG_MULTIPLIER : 1);
    // Messer gegen einen ahnungslosen Gegner (sieht einen nicht, nicht gerade alarmiert) oder von hinten: lautlos ausgeschaltet
    if (spec.melee && !e.boss) {
      const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw), dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz) || 1;
      const behind = (fx * dx + fz * dz) / d < -0.2;
      const unaware = !e.los && (!e.known || this.time - e.known.t > 4 || e.known.vague);
      if (behind || unaware) { dmg = 999; this.emitTo(p.id, 'takedown', {}); }
    }
    p.hits++;
    this.damageEnemy(e, dmg, p, head, h.w === 'mg' ? 'mg' : h.w | 0);
  }

  onNade(id, d) {
    const p = this.players.get(id);
    if (!p || p.dead || p.downed || this.state !== 'PLAYING') return;
    if (!Array.isArray(d.o) || !Array.isArray(d.v) || ![...d.o, ...d.v].every(Number.isFinite)) return;
    this.emitExcept(id, 'nade', { o: d.o, v: d.v, k: d.k === 's' ? 's' : undefined });
  }

  /** Rauchgranate gezuendet: Wolke merken (Gegner sehen nicht hindurch) und allen anderen zeigen */
  onSmoke(id, d) {
    const p = this.players.get(id);
    if (!p || p.dead || this.state !== 'PLAYING' || ![d.x, d.y, d.z].every(Number.isFinite)) return;
    if (Math.hypot(d.x - p.x, d.z - p.z) > 80) return;
    this.smokes.push({ x: d.x, y: d.y, z: d.z, t0: this.time });
    this.emitExcept(id, 'smoke', { x: d.x, y: d.y, z: d.z });
  }

  /** Liegt Rauch zwischen a und b (oder steht a/b im Rauch)? Wolke = Zylinder (Radius waechst anfangs). */
  smokeBlocks(ax, ay, az, bx, by, bz) {
    if (!this.smokes?.length) return false;
    const S = C.SMOKE;
    for (const s of this.smokes) {
      const age = this.time - s.t0;
      const r = S.radius * Math.min(1, 0.35 + age / S.grow) * (age > S.duration - 2 ? Math.max(0.2, (S.duration - age) / 2) : 1);
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const t = L2 > 1e-6 ? Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / L2)) : 0;
      const px = ax + dx * t, pz = az + dz * t, py = ay + (by - ay) * t;
      if (Math.hypot(px - s.x, pz - s.z) < r * 0.85 && py > s.y - 0.5 && py < s.y + S.height) return true;
    }
    return false;
  }

  /** Waffe weggeworfen: liegt vor dem Spieler (mit ihrer Munition), er selbst hebt sie nicht sofort wieder auf */
  /** Sturz aus der Hoehe (der Client misst die Aufprallgeschwindigkeit) */
  onFall(id, d) {
    const p = this.players.get(id);
    const v = +d.v;
    if (!p || p.dead || p.downed || this.state !== 'PLAYING' || !Number.isFinite(v) || v <= C.FALL.safe || v > 60) return;
    this.damagePlayer(p, ((v - C.FALL.safe) * C.FALL.perMs) / this.difficulty.dmg, p, 'Sturz');
  }

  onDrop(id, d) {
    const p = this.players.get(id);
    const w = d.w;
    if (!p || p.dead || p.downed || this.state !== 'PLAYING' || !Number.isInteger(w) || !C.WEAPONS[w] || C.WEAPONS[w].melee) return;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let [x, z] = resolveCircle(this.layout, p.x + fx * 1.3, p.z + fz * 1.3, 0.3, p.y + 0.2);
    const y = groundAt(this.layout, x, z, p.y + 0.5);
    const num = (n) => (Number.isFinite(n) && n >= 0 ? Math.min(999, Math.floor(n)) : undefined);
    const pk = { id: this.nextPickupId++, kind: 'weapon', w, x, z, y, age: 0, mag: num(d.mag), res: d.res === null ? null : num(d.res),
      noPick: { id, until: this.time + 1.5 } };
    p.inv = (p.inv || [C.START_WEAPON]).filter((i) => i !== w);
    this.pickups.set(pk.id, pk);
    this.emit('pickup', pk);
  }

  onBoom(id, b) {
    const p = this.players.get(id);
    if (!p || this.state !== 'PLAYING' || !b || ![b.x, b.y, b.z].every(Number.isFinite)) return;
    const nade = b.kind === 'nade';
    const spec = nade ? { splash: C.GRENADE.radius, damage: C.GRENADE.damage } : C.WEAPONS.find((w) => w.splash > 0);
    this.emitExcept(id, 'boom', { x: b.x, y: b.y, z: b.z, kind: nade ? 'nade' : undefined });
    if (nade) {
      // Granaten verletzen auch Spieler in der Naehe (auch den Werfer)
      for (const q of this.players.values()) {
        const dd = Math.hypot(q.x - b.x, q.y + 1 - b.y, q.z - b.z);
        if (dd < spec.splash * 0.8 && !q.vehicle) this.damagePlayer(q, (C.GRENADE.playerDamage * (1 - dd / (spec.splash * 0.8))) / this.difficulty.dmg, { x: b.x, z: b.z }, q === p ? 'eigene Granate' : `Granate von ${p.name}`);
      }
    }
    let any = false;
    for (const e of this.enemies.values()) {
      if (e.dying) continue;
      const d = Math.hypot(e.x - b.x, e.y + 1 * e.scale - b.y, e.z - b.z);
      if (d > spec.splash + 0.5 * e.scale) continue;
      const dmg = spec.damage * Math.max(0.35, 1 - d / spec.splash);
      any = true;
      this.damageEnemy(e, dmg, p, false, nade ? 'nade' : C.WEAPONS.findIndex((w) => w.splash > 0));
    }
    if (any) p.hits++;
    this.blastObjects(b.x, b.y, b.z, spec.splash * 0.8, p);       // Rakete zerlegt Kisten, Faesser, Baeume
    this.blastTyres(b.x, b.z, spec.splash * 0.6);
    this.blastGlass(b.x, b.y, b.z, spec.splash);
    for (const v of [...this.vehicles.values()]) {          // Rakete trifft Fahrzeug
      const dd = Math.hypot(v.x - b.x, v.y + 0.8 - b.y, v.z - b.z);
      if (!v.dead && dd < spec.splash) this.damageVehicle(v, (nade ? C.GRENADE.vehicle : C.ROCKET_VEHICLE) * Math.max(0.25, 1 - dd / spec.splash), p);
    }
  }

  /** Sprechfunk: wer gerade spricht (Ton laeuft direkt zwischen den Browsern, hier nur die Anzeige) */
  onTalk(id, on) {
    const p = this.players.get(id);
    if (!p) return;
    p.talk = !!on;
    this.emitExcept(id, 'talk', { id, on: !!on });
  }

  /** Markierung (Ping) an alle im Team: Ort oder Gegner, mit Farbe des Spielers */
  onPing(id, d) {
    const p = this.players.get(id);
    if (!p || p.dead || !Array.isArray(d.at) || d.at.length !== 3 || !d.at.every(Number.isFinite)) return;
    if (this.time < (p.pingT || 0)) return;                       // nicht spammen
    p.pingT = this.time + 0.4;
    const kind = ['enemy', 'go', 'item', 'veh'].includes(d.k) ? d.k : 'go';
    this.emit('ping', { id, name: p.name, color: p.color, at: d.at.map((n) => Math.round(n * 100) / 100), k: kind });
  }

  onChat(id, text) {
    const p = this.players.get(id);
    if (!p) return;
    const t = String(text || '').slice(0, 120).trim();
    if (t) this.emit('chat', { name: p.name, color: p.color, text: t });
  }

  // ------------------------------------------------------------ Wellen
  alivePlayers() { return [...this.players.values()].filter((p) => !p.downed && !p.dead); }

  startNextWave() {
    this.wave++;
    if (this.wave > C.WIN_WAVE) return this.finish('WIN');
    // tote Mitspieler kommen zur neuen Welle zurueck
    for (const p of this.players.values()) if (p.dead) this.spawnPlayer(p, true);
    const n = Math.max(1, this.players.size);
    const base = C.BASE_ENEMIES + (this.wave - 1) * C.ENEMIES_PER_WAVE;
    this.spawnQueue = Math.round(base * (1 + C.EXTRA_ENEMIES_PER_PLAYER * (n - 1)));
    this.waveOffset = (this.wave - 1) % C.ENEMY_WEAPONS.length;
    this.waveSpawned = 0;
    this.waveTotal = this.spawnQueue;
    const boss = C.BOSS_WAVES.includes(this.wave);
    if (boss) { this.spawnEnemy(true); this.waveTotal++; }
    this.restockWeapons();
    this.restockLoot();
    // zerstoerte Jeeps stehen zur neuen Welle wieder am Parkplatz
    for (const [id, v] of this.vehicles) {
      if (v.dead) this.vehicles.set(id, this.newVehicle(id, v.spot));
      else v.tyres = v.tyres.map(() => C.TYRE_HP[v.type] || 1);           // neue Reifen / Motor repariert
    }
    this.spawnTimer = 0;
    this.emit('wave', { wave: this.wave, total: this.waveTotal, boss, final: this.wave >= C.WIN_WAVE });
  }

  edgePosition() {
    // Grosse Insel: Gegner erscheinen 50-80 m von einem zufaelligen Spieler entfernt
    // (aber nie naeher als 35 m an irgendeinem Spieler und immer an Land)
    const players = this.alivePlayers();
    const R = C.ISLAND_RADIUS - 6;
    let best = [0, R], bestD = -1;
    for (let k = 0; k < 24; k++) {
      let x, z;
      if (players.length) {
        const p = pick(players);
        const a = Math.random() * Math.PI * 2, d = rnd(50, 80);
        x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d;
      } else {
        const a = Math.random() * Math.PI * 2;
        x = Math.cos(a) * R; z = Math.sin(a) * R;
      }
      const r = Math.hypot(x, z);
      if (r > R) { x *= R / r; z *= R / r; }
      const near = players.length ? Math.min(...players.map((p) => Math.hypot(p.x - x, p.z - z))) : 99;
      // nie in einem Haus oder in einem Hindernis erscheinen (sonst findet er manchmal nicht hinaus)
      const h = heightAt(x, z);
      if (h <= 0.3 || zoneOf(this.layout, x, h, z) !== 'out') continue;
      const [cx, cz] = resolveCircle(this.layout, x, z, 0.5, h + 0.1);
      if (Math.hypot(cx - x, cz - z) > 0.01) continue;
      if (near > 35) return [x, z];
      if (near > bestD) { bestD = near; best = [x, z]; }
    }
    return best;
  }

  /** at: {x, z, y?, w?} fester Ort (Besatzung der Insel) und Waffe; sonst am Rand der Insel */
  spawnEnemy(boss, at = null) {
    const diff = this.difficulty;
    const [x, z] = at ? [at.x, at.z] : this.edgePosition();
    const n = Math.max(1, this.players.size);
    let e;
    if (boss) {
      const b = this.wave >= C.WIN_WAVE ? { ...C.BOSS, ...C.BOSS_FINAL } : C.BOSS;
      const hp = Math.round(b.hp * diff.hp * (1 + C.EXTRA_BOSS_HP_PER_PLAYER * (n - 1)));
      e = { boss: true, name: b.name, spec: b.weapon, w: -1, maxHp: hp, scoreValue: b.score, scale: b.scale };
    } else {
      const w = at?.w ?? Math.floor(Math.random() * C.ENEMY_WEAPONS.length);
      e = { boss: false, name: '', spec: C.ENEMY_WEAPONS[w], w, maxHp: Math.round(C.ENEMY_HITS * diff.hp),
        scoreValue: C.ENEMY_SCORE, scale: 1 };
    }
    const speed = (C.ENEMY_SPEED + Math.min(4, this.wave - 1) * 0.15) * diff.speed * (boss ? C.BOSS.speedFactor : 1);
    Object.assign(e, {
      id: this.nextEnemyId++, x, z, y: at?.y ?? heightAt(x, z), yaw: 0, hp: e.maxHp, speed,
      shootTimer: rnd(0.8, e.spec.interval + 0.8), attackTimer: 0, strafeDir: pick([-1, 1]),
      strafeTimer: rnd(1, 3), los: false, losTimer: rnd(0, 0.2), steerTimer: 0, steerKey: null,
      steerAngle: 0, target: null, targetTimer: 0, moving: false, aim: 0, stepAcc: 0,
      // Haeuser stuermen nur MP + Schrotflinte (Boss passt nicht durch Tueren); die anderen halten Stellung
      storm: !e.boss && (e.w === 1 || e.w === 2),
      zone: 'out', lastZone: 'out', wp: null, committed: null, navTimer: Math.random() * 0.3, vx: 0, vz: 0,
      ammo: e.spec.mag ?? 99, reloadT: 0, cover: null, crouch: false, dodge: null, dodgeCd: rnd(1, 3),
      nades: e.boss ? 0 : 1, flank: 0, post: null, postT: 0, postSearch: 0, atPost: false, postWp: null, postWpT: 0,
    });
    // Persoenlichkeit (Rekrut ... Elite), haeufiger gute Leute auf hoeher Schwierigkeit und in spaeten Wellen
    const wts = (C.PROFILE_WEIGHTS[this.difficultyName] || C.PROFILE_WEIGHTS.NORMAL).map((w, i) => w * (1 + (i >= 2 ? (this.wave - 1) * 0.12 : 0)));
    let r = Math.random() * wts.reduce((a, b) => a + b, 0), pi = 0;
    while (pi < wts.length - 1 && (r -= wts[pi]) > 0) pi++;
    e.prof = e.boss ? C.ENEMY_PROFILES[3] : C.ENEMY_PROFILES[pi];
    // Manche kommen nicht geradeaus, sondern schraeg von der Seite (Flanke); im Haus fuehrt die Navigation
    if (!e.boss && e.w !== 3 && Math.random() < 0.45) e.flank = pick([-1, 1]) * rnd(0.5, 0.9);
    this.enemies.set(e.id, e);
    return e;
  }

  /** how = womit (Waffen-Index, 'mg', 'nade', 'boom', 'veh') -> Symbol im Killfeed */
  /**
   * Soldaten sagen etwas (statt "Bemerkt/Entdeckt"-Anzeige): kurze Rufe bei Zustandswechseln.
   * k: sus (wird stutzig), spotted (entdeckt), seen (wieder im Blick), calm (beruhigt sich), lost (verloren),
   *    shots (hoert Schuesse), corpse (Leiche), hit (getroffen), reload, nade (wirft Granate).
   * Jeder Soldat hoechstens alle ~4 s, insgesamt hoechstens alle 0,5 s (wichtige Rufe duerfen eher).
   */
  bark(e, k, urgent = false) {
    if (!e || e.dying) return;
    const t = this.time;
    if (t < (e.barkT || 0) - (urgent ? 2.8 : 0) || t < (this.barkT || 0) - (urgent ? 0.5 : 0)) return;
    e.barkT = t + 4; this.barkT = t + 0.5;
    e.voice ??= Math.floor(Math.random() * 4);
    this.emit('bark', { e: e.id, k, v: e.voice });
  }

  /** nach jedem Gegner-Tick: Zustandswechsel erkennen und passend rufen */
  barkCheck(e) {
    const los = !!e.los, spot = e.spot || 0, t = this.time;
    const pl = !!e._bl, ps = e._bs || 0;
    if (los && !pl) {
      this.bark(e, t - (e.seenT ?? -99) > 10 ? 'spotted' : 'seen', true);
      e.susPend = false; e.fought = true;
    } else if (!los && ps < 0.3 && spot >= 0.3) { this.bark(e, 'sus'); e.susPend = true; }
    else if (!los && e.susPend && spot < 0.02) { e.susPend = false; if (!this.mission?.alarmOn) this.bark(e, 'calm'); }
    if (los) { e.seenT = t; e.lostSaid = false; }
    else if (e.fought && !e.lostSaid && t - (e.seenT ?? t) > 7) { e.lostSaid = true; this.bark(e, 'lost'); }
    if (e.reloadT > 0 && !e._br && e.fought && Math.random() < 0.6) this.bark(e, 'reload');
    e._br = e.reloadT > 0;
    e._bl = los; e._bs = spot;
  }

  damageEnemy(e, dmg, p, head, how = 'boom') {
    e.hp -= dmg;
    if (e.hp > 0) {
      // getroffen: weiss jetzt genau, woher, und wechselt oft die Stellung
      if (p && Number.isFinite(p.x)) e.known = { x: p.x, y: p.y, z: p.z, t: this.time, id: p.id };
      if (e.post && Math.random() < 0.5) e.postT = Math.min(e.postT, rnd(0.3, 1.2));
      e.fought = true;
      this.bark(e, 'hit', true);
      return;
    }
    e.dying = true;
    this.enemies.delete(e.id);
    (this.corpses ||= []).push({ x: e.x, y: e.y, z: e.z, t: this.time, found: false });
    const now = this.time;
    p.combo = now - p.lastKill <= C.COMBO_WINDOW ? Math.min(C.COMBO_MAX, p.combo + 1) : 1;
    p.lastKill = now;
    p.bestCombo = Math.max(p.bestCombo, p.combo);
    p.kills++;
    if (head) p.headshots++;
    const pts = Math.round((e.scoreValue + (head ? C.HEADSHOT_BONUS : 0)) * p.combo * this.difficulty.score);
    p.score += pts;
    this.teamScore += pts;
    if (!p.downed && !p.dead) p.hp = Math.min(C.PLAYER_MAX_HEALTH, p.hp + C.PLAYER_MAX_HEALTH * C.HEAL_PER_KILL_FRACTION);
    this.emit('ekill', { e: e.id, by: p.id, byName: p.name, head, pts, combo: p.combo, boss: e.boss, name: e.name,
      score: this.teamScore, how });
    this.dropLoot(e);
    if (!this.mission && this.enemies.size === 0 && this.spawnQueue === 0) {
      const last = this.wave >= C.WIN_WAVE;
      this.breakTimer = last ? 2.5 : C.WAVE_BREAK;
      this.emit('waveclear', { wave: this.wave, last, break: this.breakTimer });
    }
  }

  /**
   * Ausruestung an festen Fundorten (Haeuser, Gelaende): zu Spielbeginn alle, danach liegt ein
   * aufgehobenes Teil nur mit etwas Glueck zur neuen Welle wieder da (sonst zu viel).
   * spot: -1 = fester Fundort (verschwindet nicht nach Zeit).
   */
  restockLoot(full = false) {
    const present = new Set([...this.pickups.values()].filter((p) => p.loot !== undefined).map((p) => p.loot));
    (this.layout.lootSpots || []).forEach((sp, i) => {
      if (present.has(i) || (!full && this.wave > 1 && Math.random() > C.LOOT_RESPAWN_CHANCE)) return;
      const pk = { id: this.nextPickupId++, kind: sp.kind, x: sp.x, z: sp.z, y: sp.y, age: 0, spot: -1, loot: i };
      this.pickups.set(pk.id, pk);
      this.emit('pickup', pk);
    });
  }

  /** Aufgehobene Kartenwaffen liegen zur neuen Welle wieder am Fundort. */
  restockWeapons() {
    const present = new Set([...this.pickups.values()].filter((p) => p.spot !== undefined && p.loot === undefined).map((p) => p.spot));
    this.layout.weaponSpots.forEach((sp, i) => {
      if (present.has(i)) return;
      const pk = { id: this.nextPickupId++, kind: 'weapon', w: sp.w, x: sp.x, z: sp.z, y: sp.y, age: 0, spot: i };
      this.pickups.set(pk.id, pk);
      this.emit('pickup', pk);
    });
  }

  dropLoot(e) {
    const add = (kind, dx, dz, w) => {
      const x = e.x + dx, z = e.z + dz;
      const pk = { id: this.nextPickupId++, kind, w, x, z, y: e.y, age: 0 };
      this.pickups.set(pk.id, pk);
      this.emit('pickup', pk);
    };
    const widx = (name) => C.WEAPONS.findIndex((w) => w.name === name);
    if (e.boss) { add('health', 1.2, 0); add('ammo', -1.2, 0); add('weapon', 0, 1.2, widx('RAKETE')); add('health', 0, -1.2); return; }
    // die Waffe des Gefallenen liegt manchmal auf dem Boden
    if (Math.random() < C.WEAPON_DROP_CHANCE) add('weapon', 0.6, 0.4, widx(e.spec.name));
    const roll = Math.random();
    if (roll < C.DROP_HEALTH_CHANCE) add('health', 0, 0);
    else if (roll < C.DROP_HEALTH_CHANCE + C.DROP_AMMO_CHANCE) add('ammo', 0, 0);
  }

  /** Wodurch der Spieler getroffen wurde (fuer die Anzeige "Ausgeschaltet durch ..."). */
  describeHit(p, src, cause) {
    const ENEMY = { GEWEHR: 'Gewehrschütze', SMG: 'MP-Schütze', SCHROTFLINTE: 'Schrotflinten-Schütze',
      'SCHARFSCHÜTZE': 'Scharfschütze', RAKETE: 'Raketenschütze' };
    let who = cause;
    if (!who && src?.spec) who = src.boss ? src.name : ENEMY[src.spec.name] || 'Soldat';
    else if (!who && src?.seats) who = 'explodierendes Fahrzeug';
    else if (!who) who = 'Explosion';
    if (src?.spec && cause) who = `${cause} (${src.boss ? src.name : ENEMY[src.spec.name] || 'Soldat'})`;
    const d = src && src !== p && Number.isFinite(src.x) ? Math.round(Math.hypot(src.x - p.x, src.z - p.z)) : null;
    return { who, d };
  }

  damagePlayer(p, amount, src, cause) {
    if (p.downed || p.dead || this.god) return;
    if (p.vehicle) amount *= C.vehicleType(this.vehicles.get(p.vehicle)?.type).occupantDamage;
    let dmg = amount * this.difficulty.dmg;
    // Schutzweste faengt einen Teil ab (nicht bei Sturz / Ertrinken)
    if (p.armor > 0 && cause !== 'Sturz' && cause !== 'Ertrinken') {
      const a = Math.min(p.armor, dmg * C.ARMOR.absorb);
      p.armor -= a; dmg -= a;
    }
    p.hp -= dmg;
    this.emitTo(p.id, 'hurt', { amt: r2(amount), x: r2(src.x), z: r2(src.z) });
    if (p.hp <= 0) {
      p.hp = 0;
      p.downed = true;
      p.downs++;
      p.downedT = C.BLEEDOUT_TIME;
      p.revive = 0;
      if (p.vehicle) { this.leaveVehicle(p); this.emitTo(p.id, 'ejected', {}); }
      const hit = this.describeHit(p, src, cause);
      this.emit('downed', { id: p.id, name: p.name, by: hit.who, d: hit.d });
      this.checkAllDown();
    }
  }

  checkAllDown() {
    if (this.state !== 'PLAYING') return;
    if (this.players.size > 0 && this.alivePlayers().length === 0) this.finish('GAMEOVER');
  }

  finish(result) {
    this.state = result;
    const stats = [...this.players.values()].map((p) => ({
      name: p.name, color: p.color, score: p.score, kills: p.kills, headshots: p.headshots,
      bestCombo: p.bestCombo, acc: p.shots ? Math.round((100 * p.hits) / p.shots) : 0, revives: p.revives,
      downs: p.downs,
    }));
    const def = this.mission?.def;
    const level = this.level;
    if (result === 'WIN') this.level = level >= C.MISSIONS.length ? 1 : level + 1;   // danach wieder von vorn
    this.emit('finish', { result, reason: this.mission?.timeout ? 'time' : null, wave: level, level, title: def?.title, stealth: !!this.mission?.stealth, bonus: this.mission?.bonus || 0,
      alarms: this.mission?.everAlarm ? 1 : 0, mtime: Math.round(this.time), campaign: result === 'WIN' && level >= C.MISSIONS.length,
      next: C.MISSIONS[this.level - 1]?.title, nextLevel: this.level, score: this.teamScore,
      time: Math.round(this.time), difficulty: this.difficultyName, stats });
    this.mission = null;
    this.enemies.clear();
    this.pickups.clear();
    this.state = 'LOBBY';
    this.broadcastRoom();
  }

  // ------------------------------------------------------------ Simulation
  tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (this.state !== 'PLAYING') return;
    // Einzelspieler im Pause-Menue: alles anhalten (Gegner, Wellen, Uhrzeit)
    if (this.players.size === 1 && this.players.values().next().value.paused) return;
    this.time += dt;

    // Gegner nachschieben (nur im alten Wellen-Modus)
    if (!this.mission && this.spawnQueue > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.size < C.MAX_ALIVE_ENEMIES) {
        const burst = Math.min(this.spawnQueue, this.enemies.size === 0 ? 6 : 2);
        for (let i = 0; i < burst; i++) this.spawnEnemy(false);
        this.spawnQueue -= burst;
        this.spawnTimer = 1.2;
      }
    }

    this.nadeCd = Math.max(0, (this.nadeCd || 0) - dt);
    if (this.smokes?.length) this.smokes = this.smokes.filter((s) => this.time - s.t0 < C.SMOKE.duration);
    if (this.corpses?.length) this.corpses = this.corpses.filter((c) => this.time - c.t < C.CORPSE.stay);
    this.updateSky(dt);
    this.updateVehicles(dt);
    this.updateEnemyVehicles(dt);
    this.suspicion.clear();
    for (const e of [...this.enemies.values()]) { this.updateEnemy(e, dt); this.barkCheck(e); }
    this.updatePlayers(dt);
    this.updatePickups(dt);
    this.updateMission(dt);
    if (this.state !== 'PLAYING') return;

    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      const left = Math.max(0, Math.ceil(this.breakTimer));
      if (left !== this.lastCount) { this.lastCount = left; this.emit('countdown', { left }); }
      if (this.breakTimer <= 0) { this.lastCount = null; this.startNextWave(); }
    }

    this.snapAcc += dt;
    if (this.snapAcc >= 1 / C.SNAPSHOT_RATE) {
      this.snapAcc = 0;
      this.sendSnapshot();
    }
  }

  updatePlayers(dt) {
    const players = [...this.players.values()];
    for (const p of players) {
      if (p.combo > 0 && this.time - p.lastKill > C.COMBO_WINDOW) p.combo = 0;
      if (p.dead) continue;
      const deep = heightAt(p.x, p.z) < C.WATER_LEVEL - 1.1 && !p.vehicle;
      if (!p.downed) {
        // Luft anhalten / ertrinken
        if (p.uw && deep) {
          p.air -= dt;
          if (p.air <= 0) { p.air = 0; this.damagePlayer(p, (C.DROWN_DPS * dt) / this.difficulty.dmg, p, 'ertrunken'); }
        } else p.air = Math.min(C.AIR_TIME, p.air + dt * 4);
        continue;
      }
      p.downedT -= dt * (deep ? 6 : 1);       // bewusstlos im Wasser -> ertrinkt schnell
      // Wiederbeleben: ein Mitspieler steht daneben und haelt E
      const helper = players.find((o) => o !== p && !o.downed && !o.dead && o.use &&
        Math.hypot(o.x - p.x, o.z - p.z) <= C.REVIVE_RADIUS);
      if (helper) {
        p.revive += dt;
        if (p.revive >= C.REVIVE_TIME) {
          p.downed = false; p.revive = 0; p.hp = C.REVIVE_HEALTH; p.air = C.AIR_TIME;
          helper.revives++;
          this.emit('revived', { id: p.id, name: p.name, by: helper.name });
        }
      } else {
        p.revive = Math.max(0, p.revive - dt * 2);
      }
      if (p.downed && p.downedT <= 0) {
        p.downed = false; p.dead = true;
        this.emit('died', { id: p.id, name: p.name });
      }
    }
  }

  /** Medi-Spritze benutzt (Animation lief beim Spieler): sich selbst / Mitspieler heilen, Mitspieler am Boden wiederbeleben */
  onMed(id, d) {
    const p = this.players.get(id);
    if (!p || p.downed || p.dead || !(p.meds > 0) || this.state !== 'PLAYING') return;
    const t = d.t && d.t !== id ? this.players.get(d.t) : p;
    if (!t || t.dead) return;
    if (t !== p && Math.hypot(t.x - p.x, t.z - p.z) > C.MED.range + 1) return;
    if (!t.downed && t.hp >= C.PLAYER_MAX_HEALTH) return;
    p.meds--;
    if (t.downed) {
      t.downed = false; t.revive = 0; t.hp = C.MED.heal; t.air = C.AIR_TIME;
      p.revives++;
      this.emit('revived', { id: t.id, name: t.name, by: p.name });
    } else t.hp = Math.min(C.PLAYER_MAX_HEALTH, t.hp + C.MED.heal);
    this.emit('medused', { by: p.id, to: t.id, byName: p.name, toName: t.name });
  }

  updatePickups(dt) {
    for (const pk of this.pickups.values()) {
      pk.age += dt;
      if (pk.spot === undefined && pk.age >= C.PICKUP_LIFETIME) { this.pickups.delete(pk.id); this.emit('pickupgone', { id: pk.id }); continue; }
      for (const p of this.players.values()) {
        if (p.downed || p.dead) continue;
        if ((p.x - pk.x) ** 2 + (p.z - pk.z) ** 2 > C.PICKUP_RADIUS ** 2 || Math.abs(p.y - pk.y) > 1.6) continue;
        if (pk.kind === 'weapon') {
          if (pk.noPick && pk.noPick.id === p.id && this.time < pk.noPick.until) continue;   // gerade selbst weggeworfen
          const inv = p.inv || [C.START_WEAPON];
          if (!inv.includes(pk.w) && ((C.isPrimary(pk.w) && inv.filter(C.isPrimary).length >= C.MAX_PRIMARY) ||
            (C.isSecondary(pk.w) && inv.some(C.isSecondary)))) {
            if (!p.fullHint || this.time > p.fullHint) { p.fullHint = this.time + 2; this.emitTo(p.id, 'invfull', { w: pk.w }); }
            continue;
          }
        }
        if (pk.kind === 'nade' && (p.gr?.[0] ?? 0) >= C.GRENADE.max) continue;
        if (pk.kind === 'smoke' && (p.gr?.[1] ?? 0) >= C.SMOKE.max) continue;
        if (pk.kind === 'nvg' && p.nvg) continue;
        if (pk.kind === 'armor' && (p.armor || 0) >= C.ARMOR.max * 0.95) continue;
        // Medi-Spritze wird eingesteckt (nicht sofort verbraucht)
        if (pk.kind === 'health') {
          if ((p.meds || 0) >= C.MED.max) continue;
          p.meds = (p.meds || 0) + 1;
        }
        this.pickups.delete(pk.id);
        if (pk.kind === 'weapon') p.inv = [...new Set([...(p.inv || [C.START_WEAPON]), pk.w])];
        if (pk.kind === 'nade' || pk.kind === 'smoke') { p.gr = [...(p.gr || [0, 0])]; p.gr[pk.kind === 'nade' ? 0 : 1]++; }
        if (pk.kind === 'nvg') p.nvg = true;
        if (pk.kind === 'armor') p.armor = C.ARMOR.max;
        this.emit('pickupgone', { id: pk.id, by: p.id, kind: pk.kind, w: pk.w, mag: pk.mag, res: pk.res });
        break;
      }
    }
  }

  aimPoint(p) {
    return [p.x, p.y + C.PLAYER_EYE[p.stance] - 0.15, p.z];
  }

  /** Naechster Streifenpunkt: 25-60 m weiter, an Land, draussen (etwas zur Inselmitte hin) */
  patrolPoint(e) {
    const R = C.ISLAND_RADIUS - 12;
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * Math.PI * 2, d = rnd(25, 60);
      let x = e.x + Math.cos(a) * d - e.x * 0.15, z = e.z + Math.sin(a) * d - e.z * 0.15;
      if (e.area) { const b = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * e.area.r; x = e.area.x + Math.cos(b) * r; z = e.area.z + Math.sin(b) * r; }
      const r = Math.hypot(x, z);
      if (r > R) { x *= R / r; z *= R / r; }
      const h = heightAt(x, z);
      if (h < 0.5 || zoneOf(this.layout, x, h, z) !== 'out') continue;
      return { x, y: h, z, until: this.time + 40, vague: true };
    }
    return { x: e.x * 0.6, y: heightAt(e.x * 0.6, e.z * 0.6), z: e.z * 0.6, until: this.time + 30, vague: true };
  }

  /** Ungefaehre Position eines Spielers (mit Fehler in Metern) fuer das Wissen der Gegner */
  guessPos(p, err) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * err;
    return { x: p.x + Math.cos(a) * d, y: p.y, z: p.z + Math.sin(a) * d, t: this.time, id: p.id, vague: err > 6 };
  }

  chooseTarget(e) {
    let best = null, bd = Infinity;
    for (const p of this.alivePlayers()) {
      if (p.uw) continue;                   // abgetaucht -> unsichtbar
      const d = Math.hypot(p.x - e.x, p.z - e.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /**
   * Eigene Stellung fuer einen Gegner: ein Platz im Wunschabstand zum Spieler (je nach Waffe), mit
   * freier Schusslinie, moeglichst nahe an Deckung (Fels, Baum, Kiste), Scharfschuetzen bevorzugt
   * erhoeht, nicht zu dicht an anderen Gegnern und ungefaehr auf seiner Seite (er laeuft nicht
   * quer durch die Schusslinie). Gibt {x, z} oder null.
   */
  findPost(e, p, ps) {
    const vis = this.enemyVisibility();
    const maxD = Math.max(6, Math.min(ps.max, e.spec.range - 2, vis - 3));
    const minD = Math.min(ps.min, maxD - 2);
    const eyeY = p.y + (C.PLAYER_EYE[p.stance] ?? 1.75) - 0.15;
    const R = C.ISLAND_RADIUS - 5;
    const side = Math.atan2(e.z - p.z, e.x - p.x);
    let best = null, bs = -Infinity;
    for (let k = 0; k < 22; k++) {
      const a = side + rnd(-ps.spread, ps.spread), d = rnd(minD, maxD);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > R) continue;
      const h = heightAt(x, z);
      if (h <= 0.3 || zoneOf(this.layout, x, h, z) !== 'out') continue;
      const [rx, rz] = resolveCircle(this.layout, x, z, 0.45, h + 0.1);
      if (Math.hypot(rx - x, rz - z) > 0.3) continue;
      if (!lineOfSight(this.layout, rx, h + 1.2, rz, p.x, eyeY, p.z) || this.smokeBlocks(rx, h + 1.2, rz, p.x, eyeY, p.z)) continue;        // von dort aus schiessen koennen
      let s = rnd(0, 1.5);
      s -= Math.hypot(rx - e.x, rz - e.z) * 0.07;                                      // nicht ewig laufen
      s += Math.max(-4, Math.min(8, h - p.y)) * ps.high * 0.6;                           // Anhoehe
      // Deckung in der Naehe (Fels / Baum / Kiste / Mauer)
      let cover = 0;
      for (const i of nearby(this.layout, rx, rz, 3)) {
        const o = this.layout.obstacles[i];
        if (o.dead) continue;
        const od = Math.hypot(o.x - rx, o.z - rz) - (o.r ?? Math.max(o.hw || 0, o.hd || 0));
        if (od < 2.2) { cover = 1; break; }
      }
      s += cover * ps.cover;
      // echte Deckung: geduckt unsichtbar, stehend freie Schusslinie -> verstecken und zum Schiessen hochkommen
      const hidden = !lineOfSight(this.layout, rx, h + 0.8, rz, p.x, eyeY, p.z);
      if (hidden) s += ps.cover * 1.5 + 1.5;
      // nicht alle auf einem Haufen
      for (const o of this.enemies.values()) {
        if (o === e) continue;
        const t = o.post || o, dd = Math.hypot(t.x - rx, t.z - rz);
        if (dd < 7) s -= (7 - dd) * 0.7;
      }
      if (s > bs) { bs = s; best = { x: rx, z: rz, hidden }; }
    }
    return best;
  }

  /**
   * Stellung im Haus neben einem Fenster: Stehplatz direkt vor dem Fenster (Schusslinie hinaus zum
   * Spieler) und ein Versteck daneben hinter der Wand. Bevorzugt hoehere Stockwerke, nicht zwei
   * Gegner im selben Haus. Gibt {x, z (Versteck), px, pz (am Fenster), y, win, b, zone, hidden} oder null.
   */
  findWindowPost(e, p, ps) {
    const vis = this.enemyVisibility();
    const maxD = Math.max(8, Math.min(ps.max + 8, e.spec.range - 2, vis - 3));
    const minD = Math.min(ps.min, maxD - 2);
    const eyeY = p.y + (C.PLAYER_EYE[p.stance] ?? 1.75) - 0.15;
    let best = null, bs = -Infinity;
    for (const w of windowList()) {
      const ox = p.x - w.cx, oz = p.z - w.cz, d = Math.hypot(ox, oz);
      if (d < minD || d > maxD) continue;
      if ((ox * w.nx + oz * w.nz) / d < 0.35) continue;                 // Spieler draussen vor dem Fenster, nicht zu schraeg
      const travel = Math.hypot(w.cx - e.x, w.cz - e.z);
      if (travel > 75) continue;
      if (zoneOf(this.layout, p.x, p.y + 0.1, p.z) !== 'out') continue;
      const px = w.cx - w.nx * 0.95, pz = w.cz - w.nz * 0.95;
      const fy = groundAt(this.layout, px, pz, w.bottom);
      const sill = w.bottom - fy;
      if (sill < 0.3 || sill > 1.05) continue;                            // Bruestung zum Hinausschiessen passend (Brusthoehe 1,2 m)
      const zone = zoneOf(this.layout, px, fy + 0.1, pz);
      if (zone === 'out') continue;
      // freie Schusslinie aus Brusthoehe (so prueft er spaeter auch die Sicht) durchs Fenster
      if (!lineOfSight(this.layout, px, fy + 1.2, pz, p.x, eyeY, p.z) || !lineOfSight(this.layout, px, fy + 1.45, pz, p.x, eyeY, p.z) || this.smokeBlocks(px, fy + 1.2, pz, p.x, eyeY, p.z)) continue;
      let hide = null;
      for (const sd of [1, -1]) {
        const hx = px + w.ax * sd * (w.hw + 0.55), hz = pz + w.az * sd * (w.hw + 0.55);
        const [rx, rz] = resolveCircle(this.layout, hx, hz, 0.35, fy + 0.1);
        if (Math.hypot(rx - hx, rz - hz) > 0.25 || zoneOf(this.layout, rx, fy + 0.1, rz) !== zone) continue;
        if (lineOfSight(this.layout, rx, fy + 1.2, rz, p.x, eyeY, p.z) || lineOfSight(this.layout, rx, fy + 1.6, rz, p.x, eyeY, p.z)) continue;   // daneben muss die Wand decken
        hide = { x: rx, z: rz }; break;
      }
      if (!hide) continue;
      let s = rnd(0, 1.5) - travel * 0.05 + Math.max(0, fy - p.y) * 0.4 * (ps.high + 0.3);
      for (const o of this.enemies.values()) if (o !== e && o.post?.b === w.b) s -= 4;
      if (s > bs) { bs = s; best = { x: hide.x, z: hide.z, px, pz, y: fy, win: w.id, b: w.b, zone, hidden: true }; }
    }
    return best;
  }

  /**
   * Deckung zum Nachladen: hinter einem Felsen / dicken Baum / einer Kiste oder Wand in der Naehe, auf der
   * dem Spieler abgewandten Seite und ohne Sicht auf ihn. Gibt {x, z} oder null.
   */
  findCover(e, p) {
    let best = null, bd = 12;
    const eyeY = p.y + C.PLAYER_EYE[p.stance] - 0.1;
    for (const i of nearby(this.layout, e.x, e.z, 10)) {
      const o = this.layout.obstacles[i];
      if (o.dead) continue;
      const dx = o.x - p.x, dz = o.z - p.z, L = Math.hypot(dx, dz);
      if (L < 3) continue;
      const ux = dx / L, uz = dz / L;
      let r;
      if (o.t === 'sph') { if (o.r < 0.8) continue; r = o.r; }
      else if (o.t === 'cyl') { if (o.r < 0.33) continue; r = o.r; }
      else {
        const g = heightAt(o.x, o.z);
        if (o.h < 1.0 || o.y0 > g + 0.4 || o.y0 + o.h < g + 1.1) continue;            // zu niedrig / schwebt (Fenster, Decke)
        const cs = Math.cos(o.rot || 0), sn = Math.sin(o.rot || 0);
        r = Math.abs(ux * cs + uz * sn) * o.hw + Math.abs(-ux * sn + uz * cs) * o.hd;
      }
      const cx = o.x + ux * (r + 0.75), cz = o.z + uz * (r + 0.75);
      const d = Math.hypot(cx - e.x, cz - e.z);
      if (d >= bd) continue;
      const h = heightAt(cx, cz);
      if (h <= 0.3 || zoneOf(this.layout, cx, h, cz) !== 'out') continue;
      const [rx, rz] = resolveCircle(this.layout, cx, cz, 0.4, h + 0.1);
      if (Math.hypot(rx - cx, rz - cz) > 0.3) continue;
      if (lineOfSight(this.layout, rx, h + 1.0, rz, p.x, eyeY, p.z)) continue;            // geduckt dahinter: unsichtbar?
      bd = d; best = { x: rx, z: rz };
    }
    return best;
  }

  /** Granate auf den versteckten Spieler: Flugbahn zum Ziel (mit etwas Streuung), Explosion nach der Zuendzeit */
  enemyNade(e, p) {
    const N = C.ENEMY_NADE;
    const a = Math.random() * Math.PI * 2, miss = rnd(0.5, 2.2);
    const tx = p.x + Math.cos(a) * miss, tz = p.z + Math.sin(a) * miss;
    const ty = heightAt(tx, tz) + 0.1;
    const ox = e.x, oy = e.y + 1.7 * e.scale, oz = e.z;
    const T = Math.min(1.6, Math.max(0.8, Math.hypot(tx - ox, tz - oz) / 13));
    const v = [(tx - ox) / T, (ty - oy + 0.5 * 9.81 * T * T) / T, (tz - oz) / T];
    this.emit('nade', { o: [r2(ox), r2(oy), r2(oz)], v: v.map(r2), enemy: 1, at: [r2(tx), r2(tz)] });
    this.nadeCd = N.roomCooldown / this.difficulty.nade;
    const fuse = C.GRENADE.fuse;
    setTimeout(() => {
      if (this.state !== 'PLAYING') return;
      const y = heightAt(tx, tz) + 0.15;
      this.emit('boom', { x: r2(tx), y: r2(y), z: r2(tz), kind: 'nade' });
      const R = C.GRENADE.radius * 0.8;
      for (const q of this.players.values()) {
        const dd = Math.hypot(q.x - tx, q.y + 1 - y, q.z - tz);
        if (dd < R && !q.vehicle && lineOfSight(this.layout, tx, y + 0.3, tz, q.x, q.y + 1, q.z)) {
          this.damagePlayer(q, N.playerDamage * (1 - dd / R), { x: tx, z: tz }, 'Granate eines Soldaten');
        }
      }
      this.blastObjects(tx, y, tz, C.GRENADE.radius * 0.6, null);
      this.blastGlass(tx, y, tz, C.GRENADE.radius);
    }, fuse * 1000);
  }

  steered(e, dx, dz) {
    const L = C.ENEMY_AVOID_DISTANCE * e.scale;
    for (const ang of [0, 35, -35, 70, -70, 110, -110]) {
      const [x, z] = rotY(dx, dz, ang);
      // Pruefhoehe knapp ueber der Stufenhoehe (0.42 m): alles, was ihn aufhaelt, liegt darueber.
      // Vorher 0.8 m -> niedrige Sandsack-Mauern galten als frei und er drueckte endlos dagegen
      if (rayObstacles(this.layout, e.x, e.y + 0.5, e.z, x, 0, z, L) === Infinity) return ang;
    }
    return 0;
  }

  /** Freie Sicht + kein Rauch dazwischen */
  lineOfSightE(ax, ay, az, bx, by, bz) { return lineOfSight(this.layout, ax, ay, az, bx, by, bz) && !this.smokeBlocks(ax, ay, az, bx, by, bz); }

  updateEnemy(e, dt) {
    if (e.ride) return this.updateRider(e, dt);
    if (e.vault) {
      // klettert durchs Fenster: hoch auf die Bruestung, durch, runter
      const V = e.vault;
      V.t += dt / 1.0;
      const k = Math.min(1, V.t), sm = (x) => x * x * (3 - 2 * x);
      const hk = sm(Math.min(1, Math.max(0, (k - 0.2) / 0.7)));
      e.x = V.a.x + (V.b.x - V.a.x) * hk; e.z = V.a.z + (V.b.z - V.a.z) * hk;
      const endY = groundAt(this.layout, V.b.x, V.b.z, V.sill + 0.3);
      e.y = k < 0.45 ? V.a.y + (V.sill + 0.1 - V.a.y) * sm(k / 0.45) : V.sill + 0.1 + (endY - V.sill - 0.1) * sm((k - 0.45) / 0.55);
      e.yaw = Math.atan2(V.b.x - V.a.x, V.b.z - V.a.z);
      e.vx = e.vz = 0; e.moving = false; e.vaulting = true;
      if (k >= 1) {
        e.vault = null; e.vaulting = false; e.committed = null;
        [e.x, e.z] = resolveCircle(this.layout, e.x, e.z, 0.4 * e.scale, e.y + 0.1);
        e.y = groundAt(this.layout, e.x, e.z, e.y + 0.3);
        e.navTimer = 0;
      }
      return;
    }
    e.targetTimer -= dt;
    if (!e.target || e.targetTimer <= 0 || !this.players.has(e.target.id) || e.target.downed || e.target.dead) {
      e.target = this.chooseTarget(e);
      e.targetTimer = rnd(0.6, 1.2);
    }
    const p = e.target;
    e.y = groundAt(this.layout, e.x, e.z, e.y);
    if (!p) { e.moving = false; return; }

    const tx = p.x - e.x, tz = p.z - e.z;
    const dist = Math.hypot(tx, tz);
    const fx = dist > 1e-3 ? tx / dist : 0, fz = dist > 1e-3 ? tz / dist : 1;
    // ---- Wissen: Wo vermutet er den Spieler? Er kennt nur die zuletzt bekannte Stelle (gesehen,
    // Schuesse gehoert, getroffen worden, Meldung eines Kameraden). Ohne neue Infos gibt es ab und
    // zu eine ungenaue Funkmeldung, damit sich niemand ewig verstecken kann.
    const I = C.ENEMY_INTEL;
    if (e.los) e.known = { x: p.x, y: p.y, z: p.z, t: this.time, id: p.id };
    // Neu erschienen: weiss nichts -> Streife. Erst sehen / hoeren / Meldung eines Kameraden beendet sie;
    // nach langer Zeit ohne jede Info kommt eine ungenaue Funkmeldung
    e.born ??= this.time;
    if (!e.known) { if (this.time - e.born > I.radio) e.known = this.guessPos(p, I.radioErr); }
    else if (this.time - e.known.t > I.radio) e.known = this.guessPos(p, I.radioErr);
    const patrol = !e.known;
    if (patrol && e.guard) e.patrolPt = { x: e.guard.x, y: e.y, z: e.guard.z, vague: true, guard: true };      // Wache: bleibt auf ihrem Platz
    else if (patrol && (!e.patrolPt || Math.hypot(e.patrolPt.x - e.x, e.patrolPt.z - e.z) < 2 || this.time > e.patrolPt.until)) e.patrolPt = this.patrolPoint(e);
    const K = e.known || e.patrolPt, kAge = patrol ? Infinity : this.time - K.t;
    const kdx = K.x - e.x, kdz = K.z - e.z, kd = Math.hypot(kdx, kdz) || 1;
    const kx = kdx / kd, kz = kdz / kd;
    e.yaw = e.los ? Math.atan2(fx, fz) : Math.atan2(kx, kz);        // ohne Sicht: dorthin, wo er ihn vermutet
    const target = { x: K.x, y: K.y, z: K.z, stance: e.los ? p.stance : 'stand' };

    // ---- Weg in / durch Gebaeude (Tuer, Zwischenwand, Treppe)
    e.navTimer -= dt;
    let replan = false;
    if (e.navTimer <= 0) {
      e.navTimer = 0.25;
      e.zone = zoneOf(this.layout, e.x, e.y, e.z);
      // Durch eine Tuer erst ganz hindurchgehen: Die Zonengrenze liegt mitten in der Tuer,
      // sonst kehrt er auf der Schwelle um und pendelt endlos hin und her
      if (e.exit && (Math.hypot(e.exit.wp.x - e.x, e.exit.wp.z - e.z) < 0.45 || this.time > e.exit.until)) e.exit = null;
      replan = !e.exit;
    }
    if (replan) {
      if (e.zone !== e.lastZone) { e.committed = null; e.lastZone = e.zone; }
      const tzone = zoneOf(this.layout, K.x, K.y, K.z);
      e.pzone = tzone;
      const postZone = e.post ? e.post.zone || 'out' : null;
      // Weg zur eigenen Stellung (ins Haus / Treppe / hinaus); ist er schon im Raum seiner Fensterstellung,
      // braucht er keinen Weg mehr (sonst plante er Richtung Spieler wieder zur Tuer hinaus)
      e.wp = postZone && postZone !== e.zone ? navStep(this.layout, e.x, e.z, e.zone, postZone, e.committed, e.post.x, e.post.z)
        : postZone && postZone !== 'out' ? null
        : navStep(this.layout, e.x, e.z, e.zone, tzone, e.committed, K.x, K.z);
      if (e.wp?.through) {
        e.committed = e.wp.portal;
        if (e.wp.win === undefined) e.exit = { wp: e.wp, until: this.time + 2.5 };
      }
      // Fenster erreicht -> hindurchklettern (Scheibe geht dabei kaputt)
      if (e.wp?.through && e.wp.win !== undefined && Math.hypot(e.wp.near.x - e.x, e.wp.near.z - e.z) < 1.2) {
        const w = e.wp;
        const out = e.zone === 'out';
        e.vault = { t: 0, a: { x: e.x, y: e.y, z: e.z }, b: out ? w.far : w.far, sill: w.sill };
        this.onGlass(w.win);
        return;
      }
    }
    const inside = e.zone !== 'out';

    let mx = 0, mz = 0;
    const steer = (dx, dz, key) => {
      e.steerTimer -= dt;
      if (e.steerTimer <= 0 || e.steerKey !== key) {
        e.steerAngle = this.steered(e, dx, dz);
        e.steerTimer = rnd(0.15, 0.3);
        e.steerKey = key;
      }
      return rotY(dx, dz, e.steerAngle);
    };
    // Ohne Sicht nicht ewig am Wunschabstand warten (Scharfschuetzen standen sonst minutenlang
    // hinter einem Haus/Huegel und die Welle endete nie): nach 3 s naeher heran, bis er wieder sieht
    e.blind = e.los || e.hiding ? 0 : (e.blind || 0) + dt;   // versteckt sich absichtlich -> zaehlt nicht als 'sieht nichts'
    e.hiding = false;
    // Nachladen (Magazin leer) - dazu laeuft er, wenn moeglich, in Deckung
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { e.ammo = e.spec.mag ?? 99; e.cover = null; } }
    // Zielt der Spieler genau auf ihn, springt er manchmal zur Seite
    e.dodgeCd -= dt;
    if (!e.dodge && e.dodgeCd <= 0 && e.los && !inside && !e.boss && !e.cover && !(e.atPost && e.post?.hidden) && dist > 4 && dist < 45) {
      const lx = -Math.sin(p.yaw), lz = -Math.cos(p.yaw);
      const onMe = (lx * -fx + lz * -fz) > 0.995;                     // Blick des Spielers zeigt (fast) auf ihn
      if (onMe && Math.random() < 0.55) { e.dodge = { s: pick([-1, 1]), until: this.time + rnd(0.45, 0.8) }; e.dodgeCd = rnd(2.5, 5); }
      else e.dodgeCd = 0.3;
    }
    if (e.dodge && this.time > e.dodge.until) e.dodge = null;
    const stop = inside ? (e.storm ? 1.6 : Math.min(e.spec.stop, 4)) : e.boss && e.blind > 3 ? Math.min(e.spec.stop, 3) : e.spec.stop;
    // ---- eigene Stellung (statt dem Spieler hinterherzulaufen)
    const ps0 = !patrol && !e.boss && (!inside || e.post?.zone) && !(e.storm && e.pzone && e.pzone !== 'out') && C.ENEMY_POSTS[e.spec.name];
    const ak = 1.2 - 0.4 * (e.prof?.aggr ?? 0.5);              // aggressiv -> naeher dran, zaghaft -> weiter weg
    const ps = ps0 && { ...ps0, min: ps0.min * ak, max: ps0.max * ak };
    if (!ps) { e.post = null; e.atPost = false; }
    else {
      // Haltezeit laeuft erst richtig, wenn er dort ist (sonst gibt er den Weg ins Haus unterwegs auf);
      // nach 30 s Anlauf ohne Ankunft sucht er etwas anderes
      e.postT -= e.atPost ? dt : dt * 0.25;
      if (e.post && !e.atPost && this.time - (e.postSince || 0) > 30) e.postT = 0;
      const pd = e.post ? Math.hypot(e.post.x - K.x, e.post.z - K.z) : 0;
      const outOfRange = e.post && (pd > Math.min(e.spec.range, this.enemyVisibility()) - 1 || pd < ps.min * 0.45);
      // Sicht verloren (Spieler hat sich versteckt / bewegt) -> neuen Blickwinkel suchen
      const lost = e.atPost && e.blind > (e.w === 3 ? 3.5 : 2);
      if (e.tower) e.post = e.tower;                               // Turm-Schuetze bleibt oben
      else if ((!e.post || e.postT <= 0 || outOfRange || lost) && this.time >= e.postSearch) {
        e.postSearch = this.time + rnd(0.8, 1.4);
        // erst in der Naehe suchen, sonst im weiten Bogen -> nur wenn gar nichts geht, rueckt er naeher
        // Keine frischen Infos -> vorsichtig naeher an die vermutete Stelle (suchen), aber nie direkt hin
        const q = lost && kAge > 4 ? { ...ps, min: ps.min * 0.6, max: Math.max(ps.min * 0.6 + 4, ps.max * 0.7) } : ps;
        const win = Math.random() < (ps.win || 0) ? this.findWindowPost(e, target, q) : null;   // manchmal: im Haus am Fenster
        const np = win || this.findPost(e, target, q) || this.findPost(e, target, { ...q, spread: Math.PI, min: q.min * 0.75, max: q.max * 1.25 });
        if (np) { e.post = np; e.postT = rnd(ps.hold[0], ps.hold[1]) * (np.win !== undefined ? 1.6 : 1); e.atPost = false; e.postWpT = 0; e.postSince = this.time; e.committed = null; }
        else if (!e.post || outOfRange || lost) e.post = null;   // nichts gefunden -> naeher heran (alter Anlauf)
        else e.postT = 2;
      }
    }
    let atCover = false;
    if (e.cover) {
      // in Deckung laufen (Blick bleibt beim Spieler), dort geduckt nachladen
      const cx = e.cover.x - e.x, cz = e.cover.z - e.z, cd = Math.hypot(cx, cz);
      if (cd > 0.45) { const [sx, sz] = steer(cx / cd, cz / cd, 'cover'); mx = sx * e.speed * 1.15; mz = sz * e.speed * 1.15; }
      else atCover = true;
    } else if (e.dodge) {
      const [sx, sz] = steer(fz * e.dodge.s, -fx * e.dodge.s, 'dodge' + e.dodge.s);
      mx = sx * e.speed * 1.35; mz = sz * e.speed * 1.35;
    } else if (patrol && !e.exit && e.guard && Math.hypot(e.guard.x - e.x, e.guard.z - e.z) < 0.7) {
      // Wache auf ihrem Platz: steht, schaut sich langsam um (Sichtfeld!)
      e.yaw = e.guard.yaw + Math.sin(this.time * 0.35 + e.id * 1.7) * 1.1;
      e.crouch = !!e.tower;
    } else if (patrol && !e.exit) {
      // Streife: in ruhigem Gehtempo zum naechsten Punkt (um Haeuser herum)
      e.postWpT -= dt;
      if (e.postWpT <= 0) { e.postWp = detour(this.layout, e.x, e.z, K.x, K.z); e.postWpT = 0.5; }
      const g = e.postWp || K;
      const gx = g.x - e.x, gz = g.z - e.z, gd = Math.hypot(gx, gz) || 1;
      const [sx, sz] = inside ? [gx / gd, gz / gd] : steer(gx / gd, gz / gd, 'patrol');
      mx = sx * e.speed * 0.55; mz = sz * e.speed * 0.55;
      e.yaw = Math.atan2(sx, sz);
    } else if (e.post && !e.exit && e.zone !== (e.post.zone || 'out') && e.wp && !(e.post.win !== undefined && e.atPost)) {
      // erst ins Haus / die Treppe hoch / hinaus: Wegpunkte (Tuer, Treppe)
      e.atPost = false;
      const wx = e.wp.x - e.x, wz = e.wp.z - e.z, wd = Math.hypot(wx, wz) || 1;
      let [sx, sz] = [wx / wd, wz / wd];
      if (!inside && !e.wp.through) [sx, sz] = steer(sx, sz, 'nav');
      const sp = e.speed * (inside ? 0.85 : 1);
      mx = sx * sp; mz = sz * sp;
      if (!e.los) e.yaw = Math.atan2(sx, sz);
    } else if (e.post && !e.exit) {
      const W = e.post.win !== undefined;
      const cx = e.post.x - e.x, cz = e.post.z - e.z, cd = Math.hypot(cx, cz);
      if (W && (e.atPost || cd <= 0.45)) {
        // am Fenster: neben dem Fenster hinter der Wand warten, zum Schiessen davortreten, wieder zur Seite
        e.atPost = true;
        if (e.reloadT > 0) e.hiding = true;
        else {
          e.peekT = (e.peekT ?? rnd(0.5, 2)) - dt;
          if (e.peeking) {
            if (e.justShot || e.peekT <= 0) { e.peeking = false; e.peekT = rnd(1.6, 3.6) * (e.w === 3 ? 1.4 : 1) * (1.3 - 0.6 * (e.prof?.aggr ?? 0.5)); }
          } else if (e.peekT <= 0) { e.peeking = true; e.peekT = 2.6 + this.difficulty.react; }
          e.hiding = !e.peeking;
        }
        e.justShot = false;
        const g = e.peeking ? { x: e.post.px, z: e.post.pz } : e.post;
        const gx = g.x - e.x, gz = g.z - e.z, gd = Math.hypot(gx, gz);
        if (gd > 0.12) { const sp = Math.min(e.speed * 0.8, gd * 6); mx = (gx / gd) * sp; mz = (gz / gd) * sp; }
        if (cd > 2.5 && !e.peeking) e.atPost = false;          // weggedraengt -> neu anlaufen
      } else if (W) {
        e.atPost = false;
        const sp = e.speed * 0.85;
        mx = (cx / (cd || 1)) * sp; mz = (cz / (cd || 1)) * sp;
        if (!e.los) e.yaw = Math.atan2(cx, cz);
      } else if (cd > 0.9) {
        e.atPost = false;
        // Haus im Weg? -> aussen herum (Ecken), sonst direkt
        e.postWpT -= dt;
        if (e.postWpT <= 0) { e.postWp = detour(this.layout, e.x, e.z, e.post.x, e.post.z); e.postWpT = 0.5; }
        const g = e.postWp || e.post;
        const gx = g.x - e.x, gz = g.z - e.z, gd = Math.hypot(gx, gz) || 1;
        const [sx, sz] = steer(gx / gd, gz / gd, 'post');
        // unter Beschuss bzw. mit Sicht vorsichtiger, sonst zuegig
        const sp = e.speed * (e.los ? 0.85 : 1.1);
        mx = sx * sp; mz = sz * sp;
        if (!e.los) e.yaw = Math.atan2(sx, sz);
      } else {
        e.atPost = true;
        if (e.post.hidden) {
          // in Deckung: geduckt warten, kurz hochkommen und schiessen, wieder abtauchen
          if (e.reloadT > 0) e.hiding = true;                                 // nachladen hinter der Deckung
          else {
            e.peekT = (e.peekT ?? rnd(0.5, 2)) - dt;
            if (e.peeking) {
              if (e.justShot || e.peekT <= 0) { e.peeking = false; e.peekT = rnd(1.4, 3.4) * (e.w === 3 ? 1.4 : 1) * (1.3 - 0.6 * (e.prof?.aggr ?? 0.5)); }
            } else if (e.peekT <= 0) { e.peeking = true; e.peekT = 2.4 + this.difficulty.react; }
            e.hiding = !e.peeking;
          }
          e.justShot = false;
        } else if (e.w !== 3) {
          // kurze Seitschritte in der offenen Stellung (nicht beim Scharfschuetzen: der liegt still)
          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) { e.strafeDir = pick([-1, 0, 0, 1]); e.strafeTimer = rnd(0.8, 2); }
          if (e.strafeDir) { const [sx, sz] = steer(fz * e.strafeDir, -fx * e.strafeDir, 'pstrafe' + e.strafeDir); mx = sx * e.speed * 0.3; mz = sz * e.speed * 0.3; }
        }
      }
    } else if (e.wp && (e.storm || !e.los || e.exit)) {
      // zum naechsten Wegpunkt (Tuer / Treppe / Ecke ums Haus)
      const wx = e.wp.x - e.x, wz = e.wp.z - e.z, wd = Math.hypot(wx, wz) || 1;
      let [sx, sz] = [wx / wd, wz / wd];
      if (!inside && !e.wp.through) [sx, sz] = steer(sx, sz, 'nav');
      const sp = e.speed * (inside ? 0.85 : 1);
      mx = sx * sp; mz = sz * sp;
      if (!e.los) e.yaw = Math.atan2(sx, sz);          // ohne Sicht: in Laufrichtung schauen
    } else if (ps ? kd > ps.min * 0.8 : dist > stop) {
      // ohne Stellung: Richtung vermutete Stelle (nicht bis an den Spieler heran), Flanke von weitem
      const [bx, bz] = ps ? [kx, kz] : [fx, fz], bd = ps ? kd : dist;
      let [ax, az] = [bx, bz];
      if (e.flank && !inside && bd > 14) [ax, az] = rotY(bx, bz, e.flank * 57.3 * Math.min(1, (bd - 14) / 20));
      const [sx, sz] = inside ? [fx, fz] : steer(ax, az, 'chase');
      mx = sx * e.speed; mz = sz * e.speed;
    } else if (inside) {
      // im selben Raum: stehen bleiben und feuern
    } else {
      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) { e.strafeDir = pick([-1, 0, 1]); e.strafeTimer = rnd(1, 2.6); }
      if (e.strafeDir) {
        const [sx, sz] = steer(fz * e.strafeDir, -fx * e.strafeDir, 'strafe' + e.strafeDir);
        mx = sx * e.speed * 0.45; mz = sz * e.speed * 0.45;
      }
    }
    // Geduckt: in der Deckung und beim Schiessen auf Distanz (Gewehr/Scharfschuetze) -> kleineres Ziel
    const peekPost = e.atPost && e.post?.hidden;            // dort steht er zum Schiessen auf und duckt sich zum Verstecken
    e.crouch = !e.boss && !inside && (atCover || e.hiding || (!peekPost && ((e.atPost && e.w === 3) || (!!e.spec.crouch && e.los && dist > 14 && Math.hypot(mx, mz) < 0.5))));
    // Festgeklemmt (z. B. zwischen Kistenstapel und Schuppenwand, alle Ausweichrichtungen zu)?
    // Er will laufen, kommt aber kaum vom Fleck -> ein paar Schritte in eine zufaellige Richtung
    if (e.unstick && this.time < e.unstick.until) { mx = e.unstick.x * e.speed; mz = e.unstick.z * e.speed; }
    else {
      e.unstick = null;
      const want = Math.hypot(mx, mz), got = Math.hypot(e.vx, e.vz);
      e.stuckT = want > 0.5 && got < 0.25 * want ? (e.stuckT || 0) + dt : Math.max(0, (e.stuckT || 0) - dt);
      if (e.stuckT > 1.2) {
        const a = Math.atan2(mx, mz) + Math.PI * (0.5 + Math.random()) * (Math.random() < 0.5 ? -1 : 1);
        e.unstick = { x: Math.sin(a), z: Math.cos(a), until: this.time + rnd(0.8, 1.4) };
        e.stuckT = 0; e.steerTimer = 0;
      }
    }
    // Abstand zu anderen Gegnern
    for (const o of this.enemies.values()) {
      if (o === e) continue;
      const dx = e.x - o.x, dz = e.z - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1e-4 && d2 < 4) {
        const d = Math.sqrt(d2);
        mx += (dx / d) * (2 - d); mz += (dz / d) * (2 - d);
      }
    }
    // weich beschleunigen / abbremsen statt ruckartiger Richtungswechsel
    const acc = Math.min(1, dt * (Math.hypot(mx, mz) > Math.hypot(e.vx, e.vz) ? 5 : 8));
    e.vx += (mx - e.vx) * acc; e.vz += (mz - e.vz) * acc;
    const bx = e.x, bz = e.z;
    e.x += e.vx * dt; e.z += e.vz * dt;
    [e.x, e.z] = resolveCircle(this.layout, e.x, e.z, 0.4 * e.scale, e.y + 0.1);
    this.pushFromVehicles(e);
    // an Hindernissen abgebremst? -> Geschwindigkeit an die echte Bewegung angleichen
    if (dt > 0 && Math.hypot(e.x - bx - e.vx * dt, e.z - bz - e.vz * dt) > 1e-4) {
      e.vx = (e.x - bx) / dt; e.vz = (e.z - bz) / dt;
    }
    const lim = C.ISLAND_RADIUS - 2, rr = Math.hypot(e.x, e.z);
    if (rr > lim) { e.x *= lim / rr; e.z *= lim / rr; }
    e.y = groundAt(this.layout, e.x, e.z, e.y);
    e.moving = Math.hypot(e.vx, e.vz) > 0.4;

    const chestY = e.y + (e.crouch ? 0.85 : 1.2) * e.scale;
    const [ax, ay, az] = this.aimPoint(p);
    e.aim = Math.atan2(ay - chestY, Math.max(0.5, dist));

    // Sicht pruefen (nicht jeden Tick)
    e.losTimer -= dt;
    if (e.losTimer <= 0) {
      const had = e.los;
      const step = e.losStep || 0.2;
      const raw = dist <= e.spec.range && lineOfSight(this.layout, e.x, chestY, e.z, ax, ay, az) && !this.smokeBlocks(e.x, chestY, e.z, ax, ay, az);
      // Sichtfeld: nur was vor ihm liegt (ganz nah merkt er es auch von der Seite / hinten)
      const S = C.SPOT;
      const inFov = had || dist < S.near || fx * Math.sin(e.yaw) + fz * Math.cos(e.yaw) > Math.cos((S.fov * Math.PI) / 360);
      if (raw && inFov) {
        if (had) e.los = true;
        else {
          // Entdecken dauert: weit weg, geduckt/liegend, still, nachts -> laenger; schon alarmiert -> schneller
          const stanceF = p.stance === 'prone' ? S.prone : p.stance === 'crouch' ? S.crouch : 1;
          const still = (p.spd || 0) < 0.6 ? S.still : 1;
          const torch = dist < C.ENEMY_TORCH.range ? C.ENEMY_TORCH.night : 1;              // nachts: Taschenlampe leuchtet nur nah
          const night = (1 + S.night * C.nightFactor(this.hour) * torch) * (this.weather === 'rain' ? C.RAIN.spot : 1);
          const alert = kAge < 3 && !K.vague ? S.alert : 1;
          const tSpot = ((S.base + dist / S.perM) * still * night) / (stanceF * alert * (e.prof?.skill ?? 1));
          e.spot = (e.spot || 0) + step / tSpot;
          e.los = e.spot >= 1;
        }
      } else {
        e.los = false;
        e.spot = Math.max(0, (e.spot || 0) - step * 0.6);
      }
      e.losStep = e.losTimer = rnd(0.15, 0.25);
      // Gerade erst entdeckt (z. B. Spieler kommt um die Ecke): erst reagieren, dann schiessen.
      // Vorher lief der Schuss-Timer hinter der Deckung weiter -> sofortiger Treffer beim Hervorschauen
      if (e.los && !had) e.shootTimer = Math.max(e.shootTimer, this.difficulty.react * (e.prof?.react ?? 1) * rnd(0.8, 1.25));
    }
    const vis = this.enemyVisibility();
    // tote Kameraden entdecken -> Alarm (wer leise vorgeht, sollte sie nicht offen liegen lassen)
    if (this.corpses?.length && !e.los && this.time > (e.corpseT || 0)) {
      e.corpseT = this.time + 0.6;
      const fy = Math.sin(e.yaw), fz2 = Math.cos(e.yaw);
      for (const c of this.corpses) {
        if (c.found) continue;
        const dx = c.x - e.x, dz = c.z - e.z, d = Math.hypot(dx, dz);
        if (d > C.CORPSE.see || d < 0.5 || (dx * fy + dz * fz2) / d < 0.5) continue;
        if (!this.lineOfSightE(e.x, e.y + 1.5, e.z, c.x, c.y + 0.3, c.z)) continue;
        c.found = true;
        this.bark(e, 'corpse', true);
        e.known = this.guessPosAt(c, 15);
        this.raiseAlarm?.(c);
        this.emit('corpse', { x: c.x, z: c.z });
        break;
      }
    }
    // Spieler wird gerade bemerkt (Entdeckungs-Balken waechst) -> Anzeige fuer ihn
    if (!e.los && (e.spot || 0) > 0.12) this.suspicion.set(p.id, Math.max(this.suspicion.get(p.id) || 0, e.spot));
    else if (e.los) this.suspicion.set(p.id, 1);
    // sieht ihn -> ruft es den Kameraden in der Naehe zu (etwas ungenau)
    if (e.los && this.time > (e.shareT || 0)) {
      e.shareT = this.time + 1.5;
      for (const o of this.enemies.values()) {
        if (o === e || o.los || Math.hypot(o.x - e.x, o.z - e.z) > I.share * (e.prof?.team ?? 1)) continue;
        if (!o.known || o.known.t < this.time - 1) o.known = this.guessPos(p, I.shareErr);
      }
    }
    // Scharfschuetze legt gleich an: Zielfernrohr blitzt (Warnung fuer den Spieler, Zeit fuer Deckung)
    e.sights = e.w === 3 && e.los && e.reloadT <= 0 && dist <= Math.min(e.spec.range, vis) && e.shootTimer < 1.4;
    if (dist <= Math.min(e.spec.range, vis) && e.los && e.reloadT <= 0) {
      e.shootTimer -= dt;
      if (e.shootTimer <= 0) {
        this.enemyShoot(e, p, dist);
        e.justShot = true;
        e.shootTimer = e.spec.interval * rnd(0.85, 1.2);
        if (--e.ammo <= 0) {
          e.reloadT = e.spec.reload ?? 2;
          if (!e.boss && !inside && !(e.atPost && e.post?.hidden)) e.cover = this.findCover(e, p);   // in der Stellung laedt er hinter seiner Deckung
        }
      }
    }
    // Spieler versteckt sich laenger (keine Sicht, nicht im Haus): Granate werfen
    const N = C.ENEMY_NADE;
    if (e.nades > 0 && this.nadeCd <= 0 && !inside && !e.los && kAge < 6 && !K.vague && e.blind > N.minBlind && kd > N.minDist && kd < N.maxDist) {
      e.nadeCheck = (e.nadeCheck || 0) - dt;
      if (e.nadeCheck <= 0) {
        e.nadeCheck = 1;
        if (Math.random() < N.chance * this.difficulty.nade && zoneOf(this.layout, K.x, K.y, K.z) === 'out') {
          e.nades--; this.enemyNade(e, K); this.bark(e, 'nade', true);   // dorthin, wo er ihn zuletzt gesehen/gehoert hat e.shootTimer = Math.max(e.shootTimer, 1);
        }
      }
    }
    if (dist <= C.ENEMY_ATTACK_RANGE * e.scale && Math.abs(p.y - e.y) < 1.5) {
      // Nahkampf nur ohne Wand dazwischen (vorher ging der Schlag durch Hauswaende)
      e.meleeTimer = (e.meleeTimer || 0) - dt;
      if (e.meleeTimer <= 0) {
        e.meleeLos = lineOfSight(this.layout, e.x, e.y + 1.0, e.z, p.x, p.y + 1.0, p.z) &&
          lineOfSight(this.layout, e.x, e.y + 0.5, e.z, p.x, p.y + 0.5, p.z);
        e.meleeTimer = 0.2;
      }
      if (!e.meleeLos) { e.attackTimer = Math.max(e.attackTimer, 0.3); return; }
      e.attackTimer -= dt;
      if (e.attackTimer <= 0) {
        this.damagePlayer(p, C.ENEMY_DAMAGE, e, 'Nahkampf');
        e.attackTimer = C.ENEMY_ATTACK_COOLDOWN;
      }
    }
  }

  enemyShoot(e, p, dist) {
    const spec = e.spec;
    let acc = spec.accuracy * this.difficulty.acc * (e.prof?.skill ?? 1) * (1 - (0.3 * dist) / Math.max(1, spec.range));
    if (p.sprint) acc *= 0.65;
    if (p.stance === 'prone') acc *= 0.8;
    // Nebel/Regen/Nacht: schlechter zielen
    const vis = this.enemyVisibility();
    if (vis < 999) acc *= 0.65 + 0.35 * Math.min(1, vis / 120);
    const hit = Math.random() < acc;
    let boom = null;
    if (spec.explosive) {
      const a = Math.random() * Math.PI * 2, r = rnd(1.8, 3.5);
      const bx = p.x + Math.cos(a) * r, bz = p.z + Math.sin(a) * r;
      boom = [r2(bx), r2(heightAt(bx, bz) + 0.3), r2(bz)];
      for (const v of this.vehicles.values()) if (Math.hypot(v.x - bx, v.z - bz) < 3.5) this.damageVehicle(v, 30);
    }
    this.emit('eshot', { e: e.id, t: p.id, hit, n: spec.pellets || 1, boom, seed: Math.floor(Math.random() * 1e6) });
    {
      const ey = e.y + 1.5 * e.scale, ty = p.y + 1.3, dx = p.x - e.x, dy = ty - ey, dz = p.z - e.z, L = Math.hypot(dx, dy, dz) || 1;
      for (const { w } of rayWindows(e.x, ey, e.z, dx / L, dy / L, dz / L, L)) this.onGlass(w.id);
    }
    if (p.vehicle && hit) { const v = this.vehicles.get(p.vehicle); if (v) this.damageVehicle(v, spec.damage * 0.6); }
    if (p.vehicle && !hit && Math.random() < 0.12) {
      const v = this.vehicles.get(p.vehicle);
      if (v) this.hitTyre(v, Math.floor(Math.random() * v.tyres.length), 1);
    }
    if (hit) this.damagePlayer(p, spec.damage, e);
  }

  sendSnapshot() {
    const players = [...this.players.values()].map((p) => [
      p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), p.stance, p.weapon,
      Math.ceil(p.hp), p.downed ? 1 : 0, p.dead ? 1 : 0, r2(p.revive / C.REVIVE_TIME), p.sprint ? 1 : 0,
      p.score, p.kills, p.combo, r2(Math.max(0, p.downedT)), Math.ceil(p.armor || 0), p.meds || 0,
    ]);
    const enemies = [];
    for (const e of this.enemies.values()) {
      enemies.push([e.id, r2(e.x), r2(e.y), r2(e.z), r2(e.yaw), Math.ceil(e.hp * 10) / 10, e.vaulting ? 2 : e.moving ? 1 : 0,
        e.w, e.maxHp, e.scale, r2(e.aim), (e.crouch ? 1 : 0) | (e.reloadT > 0 ? 2 : 0) | (e.sights ? 4 : 0) | (e.los ? 8 : 0)]);
    }
    const pickups = [...this.pickups.values()].map((k) => [k.id, k.kind, r2(k.x), r2(k.y), r2(k.z), r2(k.age), k.w ?? -1, k.spot !== undefined ? 1 : 0]);
    const vehicles = [...this.vehicles.values()].map((v) => [v.id, r2(v.x), r2(v.y), r2(v.z), r2(v.yaw), r2(v.pitch), r2(v.roll),
      r2(v.speed), Math.ceil(v.hp), v.dead ? 1 : 0, v.tyres.reduce((m, h, k) => (h <= 0 ? m | (1 << k) : m), 0), ...v.seats.map((q) => q || '')]);
    this.emit('snap', {
      env: [r2(this.hour), C.WEATHERS.indexOf(this.weather), C.WEATHERS.indexOf(this.prevWeather), r2(this.weatherBlend)],
      vehicles,
      t: Date.now(), wave: this.wave, left: this.enemies.size + this.spawnQueue, score: this.teamScore,
      players, enemies, pickups, boss: this.bossInfo(), m: this.missionSnap(), sus: [...this.suspicion].map(([id, v]) => [id, r2(Math.min(1, v))]),
    });
  }

  bossInfo() {
    for (const e of this.enemies.values()) if (e.boss) return { name: e.name, hp: e.hp, max: e.maxHp };
    return null;
  }
}

installMission(Room);
