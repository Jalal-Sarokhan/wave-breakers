// Missionen statt Wellen: Die Insel ist von Anfang an besetzt (Wachen am Ziel, Streifen, Scharfschuetzen
// auf Tuermen, Jeep- und Motorrad-Besatzungen). Das Team landet am Strand und erledigt die Mission
// (Gegenstand sichern, Zielperson ausschalten, Sprengen, Abholzone). Entdeckt -> Alarm -> Verstaerkung.
// Wird als Methoden in die Room-Klasse eingebaut (installMission).
import * as C from './config.js';
import { heightAt, groundAt, resolveCircle, zoneOf, rayObstacles, detour } from './world.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const r2 = (n) => Math.round(n * 100) / 100;
const W = (name) => C.ENEMY_WEAPONS.findIndex((w) => w.name === name);
const MT = C.MISSION_TIMES;

/** Punkt am Strand in Richtung a (Bogenmass): an Land, flach genug */
function beachPoint(layout, a) {
  for (let r = C.ISLAND_RADIUS - 6; r > 40; r -= 2) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = heightAt(x, z);
    if (h < 0.6 || h > 4) continue;
    const [rx, rz] = resolveCircle(layout, x, z, 0.6, h + 0.1);
    if (Math.hypot(rx - x, rz - z) > 0.2 || zoneOf(layout, rx, h, rz) !== 'out') continue;
    return { x: rx, z: rz, y: h };
  }
  return { x: 0, z: 0, y: heightAt(0, 0) };
}

/** Punkt im Gebaeude ein Stueck hinter der Tuer Richtung Raummitte (fuer Gegenstand / Ladung / Wache) */
function interiorPoint(layout, n, side = 0, depth = 0.6) {
  const door = n.portals.find((p) => p.door);
  const dx = n.b.x - door.nb.x, dz = n.b.z - door.nb.z, L = Math.hypot(dx, dz) || 1;
  const step = Math.min(3, L * depth);
  let x = door.nb.x + (dx / L) * step + (dz / L) * side, z = door.nb.z + (dz / L) * step - (dx / L) * side;
  [x, z] = resolveCircle(layout, x, z, 0.4, door.nb.y + 0.1);
  return { x, z, y: groundAt(layout, x, z, door.nb.y + 0.3) };
}

export function installMission(Room) {
  const P = Room.prototype;

  P.missionDef = function () { return C.MISSIONS[Math.min(C.MISSIONS.length, this.level || 1) - 1]; };

  /** Neue Mission: Orte waehlen, Team an den Strand, Insel besetzen, Briefing schicken */
  P.startMission = function () {
    const def = this.missionDef();
    this.wave = this.level;                      // fuer Anzeige/Bosswerte (alte Wellen-Logik ist aus)
    if (def.hour !== undefined) this.hour = def.hour;
    this.spawnQueue = 0; this.breakTimer = 0;
    const L = this.layout;
    // Landepunkt: jede Mission von einer anderen Seite
    const a0 = (this.level * 2.39 + 0.7) % (Math.PI * 2);
    const insert = beachPoint(L, a0);
    // Ziel: Gebaeude des verlangten Typs, moeglichst weit weg vom Landepunkt
    const cands = L.buildings.map((b, i) => ({ b, i })).filter(({ b }) => b.type === def.target)
      .sort((p, q) => Math.hypot(q.b.x - insert.x, q.b.z - insert.z) - Math.hypot(p.b.x - insert.x, p.b.z - insert.z));
    const far = cands.filter(({ b }) => Math.hypot(b.x - insert.x, b.z - insert.z) >= 90);
    const pool = far.length ? far : cands.slice(0, 1);
    const tb = pool[this.level % pool.length]?.b || L.buildings[0];
    const nav = L.nav.find((n) => n.b === tb) || null;
    // Abholzone: eigener Strandabschnitt, nicht zu nah und nicht zu weit vom Ziel (nicht der lange Weg zurueck)
    let extract = insert, bestE = Infinity;
    for (let k = 0; k < 32; k++) {
      const p = beachPoint(L, (k / 32) * Math.PI * 2);
      const d = Math.hypot(p.x - tb.x, p.z - tb.z);
      if (d < 75 || Math.hypot(p.x - insert.x, p.z - insert.z) < 60) continue;
      const score = Math.abs(d - 105);
      if (score < bestE) { bestE = score; extract = p; }
    }
    const M = this.mission = {
      def, step: 0, insert, extract, b: tb, nav, prog: 0, carrier: null, item: null, obj: null, charge: null,
      bossId: null, alarm: 0, alarmPos: null, alarmOn: false, reinT: 0, extra: 0, done: false,
      baseY: heightAt(tb.x, tb.z),
      limit: C.missionLimit(this.level, this.difficultyName), timeLeft: 0, warned: 0,
    };
    M.timeLeft = M.limit;
    if (def.item || def.object) {
      const spot = nav ? interiorPoint(L, nav, 0.4, 0.75) : { x: tb.x + 2, z: tb.z, y: heightAt(tb.x + 2, tb.z) };
      if (def.item) M.item = { kind: def.item, ...spot };
      if (def.object) M.obj = { kind: def.object, ...spot };
    }
    // Team an den Strand
    for (const p of this.players.values()) this.placeAtInsert(p);
    this.spawnGarrison(def);
    this.restockWeapons();
    this.restockLoot(true);
    for (const [id, v] of this.vehicles) if (v.dead) this.vehicles.set(id, this.newVehicle(id, v.spot));
    this.emit('mission', this.missionInfo());
  };

  P.missionInfo = function () {
    const M = this.mission, def = M.def;
    return { level: this.level, total: C.MISSIONS.length, title: def.title, text: def.text,
      steps: def.steps.map((s) => s.label), insert: [r2(M.insert.x), r2(M.insert.z)], target: [r2(M.b.x), r2(M.b.z)],
      item: def.item || def.object || null, extract: [r2(M.extract.x), r2(M.extract.z)], limit: M.limit };
  };

  P.placeAtInsert = function (p) {
    const M = this.mission;
    const a = Math.random() * Math.PI * 2;
    let x = M.insert.x + Math.cos(a) * 2.5, z = M.insert.z + Math.sin(a) * 2.5;
    [x, z] = resolveCircle(this.layout, x, z, 0.5, heightAt(x, z) + 0.1);
    Object.assign(p, { x, z, y: heightAt(x, z), hp: C.PLAYER_MAX_HEALTH, downed: false, dead: false, revive: 0, air: C.AIR_TIME,
      uw: false, inv: [C.START_WEAPON], armor: 0, deadT: 0, meds: Math.max(C.MED.start, p.dead ? 0 : p.meds || 0) });
    this.emitTo(p.id, 'respawn', { x, y: p.y, z });
  };

  // ------------------------------------------------------------ Besatzung der Insel
  P.spawnGarrison = function (def) {
    const L = this.layout, M = this.mission;
    const n = Math.max(1, this.players.size);
    let total = Math.min(36, Math.round(def.garrison * (1 + 0.35 * (n - 1))));
    const tx = M.b.x, tz = M.b.z;
    const weapon = () => {
      const r = Math.random();
      return r < 0.32 ? W('GEWEHR') : r < 0.56 ? W('SMG') : r < 0.72 ? W('SCHROTFLINTE') : r < 0.86 ? W('SCHARFSCHÜTZE') : W('RAKETE');
    };
    // 1) Zielperson im Zielgebaeude
    if (def.boss) {
      const at = M.nav ? interiorPoint(L, M.nav, -0.6, 0.9) : { x: tx, z: tz, y: heightAt(tx, tz) };
      const e = this.spawnEnemy(true, { ...at });
      e.name = def.boss;
      if (def.boss === 'GENERAL') Object.assign(e, { maxHp: Math.round(C.BOSS_FINAL.hp * this.difficulty.hp), hp: Math.round(C.BOSS_FINAL.hp * this.difficulty.hp), spec: C.BOSS_FINAL.weapon });
      e.scale = 1.12;                 // Mensch in normaler Groesse (passt durch Tueren, Kopf nicht in der Decke)
      e.guard = { x: at.x, z: at.z, yaw: Math.atan2(tx - at.x, tz - at.z) + Math.PI };
      M.bossId = e.id;
    }
    // 2) Scharfschuetzen auf Wachtuermen nahe am Ziel (nicht auf dem Zielturm selbst)
    const towers = L.buildings.filter((b) => b.type === 'tower' && b !== M.b)
      .sort((p, q) => Math.hypot(p.x - tx, p.z - tz) - Math.hypot(q.x - tx, q.z - tz)).slice(0, def.towers);
    for (const t of towers) {
      if (total <= 0) break;
      const y = heightAt(t.x, t.z) + 4.61;
      const e = this.spawnEnemy(false, { x: t.x, z: t.z, y, w: W('SCHARFSCHÜTZE') });
      e.tower = { x: t.x, z: t.z, y, hidden: true };
      e.post = e.tower; e.guard = { x: t.x, z: t.z, yaw: Math.atan2(tx - t.x, tz - t.z) };
      total--;
    }
    // 3) Fahrzeug-Besatzungen (geparkte Jeeps/Motorraeder nahe am Ziel, weit weg vom Landepunkt)
    const crews = [['jeep', def.jeeps, [W('GEWEHR'), W('SMG'), W('GEWEHR')]], ['bike', def.bikes, [W('SMG'), W('GEWEHR')]]];
    for (const [type, count, ws] of crews) {
      const vs = [...this.vehicles.values()].filter((v) => v.type === type && !v.dead && !v.seats.some(Boolean) &&
        Math.hypot(v.x - M.insert.x, v.z - M.insert.z) > 60).sort((p, q) => Math.hypot(p.x - tx, p.z - tz) - Math.hypot(q.x - tx, q.z - tz));
      for (const v of vs.slice(0, count)) {
        if (total < ws.length) break;
        v.crew = [];
        v.mode = 'patrol'; v.route = null; v.stuckT = 0;
        ws.forEach((w, seat) => {
          const e = this.spawnEnemy(false, { x: v.x, z: v.z, y: v.y, w });
          this.boardEnemy(e, v, seat);
        });
        total -= ws.length;
      }
    }
    // 4) Wachen: im Zielgebaeude und rundherum
    const inside = M.nav ? Math.min(total, this.level >= 3 ? 3 : 2) : 0;
    for (let k = 0; k < inside; k++) {
      const at = interiorPoint(L, M.nav, (k - 1) * 1.2, 0.35 + k * 0.25);
      const e = this.spawnEnemy(false, { ...at, w: pick([W('SMG'), W('SCHROTFLINTE'), W('GEWEHR')]) });
      e.guard = { x: at.x, z: at.z, yaw: Math.atan2(at.x - tx, at.z - tz) };
      total--;
    }
    const ring = Math.round(total * 0.45);
    for (let k = 0; k < ring; k++) {
      for (let tries = 0; tries < 12; tries++) {
        const a = Math.random() * Math.PI * 2, d = rnd(7, 22);
        let x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
        const h = heightAt(x, z);
        if (h < 0.5 || zoneOf(L, x, h, z) !== 'out') continue;
        [x, z] = resolveCircle(L, x, z, 0.45, h + 0.1);
        const e = this.spawnEnemy(false, { x, z, y: h, w: weapon() });
        e.guard = { x, z, yaw: a };                   // schaut vom Ziel weg nach aussen
        break;
      }
      total--;
    }
    // 5) Streifen: meist rund ums Ziel, ein Teil ueber die ganze Insel
    for (let k = 0; k < total; k++) {
      const near = Math.random() < 0.6;
      const area = near ? { x: tx, z: tz, r: 60 } : { x: 0, z: 0, r: C.ISLAND_RADIUS - 15 };
      for (let tries = 0; tries < 12; tries++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * area.r;
        const x = area.x + Math.cos(a) * d, z = area.z + Math.sin(a) * d, h = heightAt(x, z);
        if (h < 0.5 || zoneOf(L, x, h, z) !== 'out' || Math.hypot(x - M.insert.x, z - M.insert.z) < 55) continue;
        const e = this.spawnEnemy(false, { x, z, y: h, w: weapon() });
        e.area = area;
        break;
      }
    }
  };

  // ------------------------------------------------------------ Fahrzeuge in Gegnerhand
  P.boardEnemy = function (e, v, seat) {
    e.ride = { v: v.id, seat };
    e.baseSpec = e.spec;
    if (v.type === 'jeep' && seat === C.MG_SEAT.jeep) e.spec = C.ENEMY_MG;
    e.ammo = e.spec.mag ?? 99;
    v.crew[seat] = e.id;
    this.syncRider(e, v);
  };

  P.syncRider = function (e, v) {
    const T = C.vehicleType(v.type);
    const [sx, sy, sz] = T.seats[e.ride.seat];
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    e.x = v.x + sx * c + sz * s; e.z = v.z - sx * s + sz * c;
    e.y = v.y + sy - (v.type === 'jeep' && e.ride.seat === C.MG_SEAT.jeep ? 0.2 : 0.75);
    e.vx = e.vz = 0;
  };

  /** Absteigen (Fahrzeug haelt, ist kaputt oder der Fahrer ist weg): neben das Fahrzeug, wieder Fussvolk */
  P.dismount = function (e) {
    const v = this.vehicles.get(e.ride.v);
    if (v?.crew) v.crew[e.ride.seat] = null;
    e.spec = e.baseSpec || e.spec;
    e.ammo = Math.min(e.ammo, e.spec.mag ?? 99);
    if (v) {
      const T = C.vehicleType(v.type), side = T.seats[e.ride.seat][0] >= 0 ? 1 : -1;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      let x = v.x + side * (T.halfW + 0.9) * c, z = v.z - side * (T.halfW + 0.9) * s;
      [x, z] = resolveCircle(this.layout, x, z, 0.4, heightAt(x, z) + 0.1);
      e.x = x; e.z = z; e.y = groundAt(this.layout, x, z, heightAt(x, z) + 0.5);
    }
    e.ride = null; e.crouch = false; e.post = null; e.navTimer = 0;
  };

  /** Mitfahrer: sitzt im Fahrzeug, schaut sich um, Schuetze am Bord-MG schiesst, Beifahrer auch */
  P.updateRider = function (e, dt) {
    const v = this.vehicles.get(e.ride.v);
    if (!v || v.dead) { this.dismount(e); return; }
    this.syncRider(e, v);
    const driver = e.ride.seat === 0;
    const mg = v.type === 'jeep' && e.ride.seat === C.MG_SEAT.jeep;
    e.crouch = !mg; e.moving = false;
    e.targetTimer -= dt;
    if (!e.target || e.targetTimer <= 0 || !this.players.has(e.target.id) || e.target.downed || e.target.dead) { e.target = this.chooseTarget(e); e.targetTimer = rnd(0.6, 1.2); }
    const p = e.target;
    if (!p) return;
    const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz);
    const chestY = e.y + 1.2;
    const [ax, ay, az] = this.aimPoint(p);
    e.losTimer -= dt;
    if (e.losTimer <= 0) {
      const had = e.los;
      const raw = dist <= Math.max(e.spec.range, 40) && this.lineOfSightE(e.x, chestY, e.z, ax, ay, az);
      if (raw) {
        if (had) e.los = true;
        else {
          const S = C.SPOT;
          const stanceF = p.stance === 'prone' ? S.prone : p.stance === 'crouch' ? S.crouch : 1;
          const night = 1 + S.night * C.nightFactor(this.hour);
          const tSpot = ((S.base + dist / S.perM) * 1.3 * night) / (stanceF * (e.prof?.skill ?? 1));   // aus dem fahrenden Wagen schwerer
          e.spot = (e.spot || 0) + 0.2 / tSpot;
          e.los = e.spot >= 1;
        }
      } else { e.los = false; e.spot = Math.max(0, (e.spot || 0) - 0.12); }
      e.losTimer = 0.2;
      if (e.los && !had) e.shootTimer = Math.max(e.shootTimer, this.difficulty.react * (e.prof?.react ?? 1) * rnd(0.9, 1.4));
    }
    if (e.los) {
      e.known = { x: p.x, y: p.y, z: p.z, t: this.time, id: p.id };
      e.yaw = Math.atan2(dx, dz);
      this.raiseAlarm(p);
      if (v.mode !== 'halt') { v.mode = 'halt'; }
    } else e.yaw = v.yaw;
    e.aim = Math.atan2(ay - chestY, Math.max(0.5, dist));
    // schiessen: MG-Schuetze immer, Beifahrer erst wenn der Wagen fast steht, Fahrer nie
    const canShoot = !driver && (mg || Math.abs(v.speed) < 3);
    if (canShoot && e.los && dist <= e.spec.range && e.reloadT <= 0) {
      e.shootTimer -= dt;
      if (e.shootTimer <= 0) {
        this.enemyShoot(e, p, dist);
        e.shootTimer = e.spec.interval * rnd(0.85, 1.2);
        if (--e.ammo <= 0) e.reloadT = e.spec.reload ?? 2;
      }
    }
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) e.ammo = e.spec.mag ?? 99; }
    // Wagen steht (angehalten wegen Feind / am Ziel angekommen): Fahrer und Beifahrer steigen aus, das MG bleibt besetzt
    if (v.mode === 'halt' && Math.abs(v.speed) < 1 && !mg) { this.dismount(e); if (p) e.known = e.known || this.guessPos(p, 6); }
  };

  /** Gegner-Fahrzeuge fahren auf dem Host (einfaches Lenken zum Ziel, Hindernissen ausweichen) */
  P.updateEnemyVehicles = function (dt) {
    const L = this.layout;
    for (const v of this.vehicles.values()) {
      if (!v.crew || v.dead) continue;
      const driverId = v.crew[0];
      const driver = driverId != null && this.enemies.get(driverId);
      if (!driver || !driver.ride) { v.speed *= Math.max(0, 1 - dt * 2); if (!v.crew.some((id) => id != null && this.enemies.get(id)?.ride)) v.crew = null; continue; }
      const T = C.vehicleType(v.type);
      // Ziel: Streife (zufaellige Punkte) / Alarm (zur gemeldeten Stelle) / halten
      const M = this.mission;
      if (v.mode === 'patrol' && M?.alarmOn && M.alarmPos && Math.hypot(M.alarmPos.x - v.x, M.alarmPos.z - v.z) < 160) { v.mode = 'respond'; v.route = { x: M.alarmPos.x, z: M.alarmPos.z }; }
      if (!v.route || (v.mode === 'patrol' && Math.hypot(v.route.x - v.x, v.route.z - v.z) < 8)) {
        for (let k = 0; k < 12; k++) {
          const a = Math.random() * Math.PI * 2, d = rnd(40, 90);
          let x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
          const r = Math.hypot(x, z), R = C.ISLAND_RADIUS - 14;
          if (r > R) { x *= R / r; z *= R / r; }
          if (heightAt(x, z) < 0.8 || zoneOf(L, x, heightAt(x, z), z) !== 'out') continue;
          // Streifenziel im freien Gelaende (nicht zwischen den Haeusern eines Dorfs)
          if (L.buildings.some((b) => b.type !== 'wall' && b.type !== 'sandbags' && Math.hypot(b.x - x, b.z - z) < b.rad + 9)) continue;
          v.route = { x, z }; break;
        }
      }
      let want = 0;
      if (v.mode !== 'halt' && v.route) {
        const dx = v.route.x - v.x, dz = v.route.z - v.z, d = Math.hypot(dx, dz);
        if (v.mode === 'respond' && d < 22) v.mode = 'halt';
        if (v.mode === 'respond' && v.respondT === undefined) v.respondT = this.time;
        if (v.mode === 'respond' && this.time - v.respondT > 45) v.mode = 'halt';     // kommt nicht hin -> aussteigen und zu Fuss
        want = v.mode === 'respond' ? (v.type === 'bike' ? 15 : 13) : (v.type === 'bike' ? 9 : 7.5);
        if (d < 15) want *= 0.5;
        // Richtung + Ausweichen (Hindernisse, Wasser, Haeuser); steht ein Haus im Weg, ueber dessen Ecken
        v.detT = (v.detT || 0) - dt;
        if (v.detT <= 0) { v.det = detour(L, v.x, v.z, v.route.x, v.route.z); v.detT = 0.6; }
        const gx = v.det ? v.det.x - v.x : dx, gz = v.det ? v.det.z - v.z : dz;
        let goal = Math.atan2(gx, gz);
        const free = (yaw) => {
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          if (rayObstacles(L, v.x, v.y + 0.7, v.z, fx, 0, fz, 7) < 7) return false;
          const px = v.x + fx * 7, pz = v.z + fz * 7, h = heightAt(px, pz);
          return h > 0.6 && zoneOf(L, px, h, pz) === 'out';
        };
        for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2]) if (free(goal + off)) { goal += off; break; }
        let dy = goal - v.yaw;
        while (dy > Math.PI) dy -= 2 * Math.PI;
        while (dy < -Math.PI) dy += 2 * Math.PI;
        if (Math.abs(dy) > 1.2) want = Math.min(want, 4);
        const turn = (v.type === 'bike' ? 1.6 : 1.1) * Math.min(1, Math.abs(v.speed) / 3 + 0.2);
        v.yaw += Math.max(-turn * dt, Math.min(turn * dt, dy)) * Math.sign(v.speed >= 0 ? 1 : -1);
        v.steer = Math.max(-1, Math.min(1, dy));
      }
      // festgefahren: kurz zurueck und eindrehen
      if (v.reverseT > 0) { v.reverseT -= dt; want = -3; v.yaw += dt * 0.8; }
      else if (want > 2 && Math.abs(v.speed) < 0.8) { v.stuckT = (v.stuckT || 0) + dt; if (v.stuckT > 2.5) { v.reverseT = 1.6; v.stuckT = 0; } }
      else v.stuckT = 0;
      const acc = want > v.speed ? T.accel * 0.7 : (T.brake || 12);
      v.speed += Math.max(-acc * dt, Math.min(acc * dt, want - v.speed));
      const bx = v.x, bz = v.z;
      v.x += Math.sin(v.yaw) * v.speed * dt; v.z += Math.cos(v.yaw) * v.speed * dt;
      const [rx, rz] = resolveCircle(L, v.x, v.z, T.halfW + 0.25, heightAt(v.x, v.z) + 0.45);
      if (Math.hypot(rx - v.x, rz - v.z) > 0.02) { v.x = rx; v.z = rz; v.speed *= 0.6; }
      if (heightAt(v.x, v.z) < C.WATER_LEVEL + 0.2) { v.x = bx; v.z = bz; v.speed = 0; v.reverseT = 1.4; }
      v.y = heightAt(v.x, v.z);
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), lx = Math.cos(v.yaw), lz = -Math.sin(v.yaw);
      const hl = T.halfL * 0.8, hw = T.halfW * 0.9;
      const tp = Math.atan2(heightAt(v.x + fx * hl, v.z + fz * hl) - heightAt(v.x - fx * hl, v.z - fz * hl), 2 * hl);
      const tr = v.type === 'bike' ? -v.steer * Math.min(1, Math.abs(v.speed) / 10) * 0.35
        : Math.atan2(heightAt(v.x + lx * hw, v.z + lz * hw) - heightAt(v.x - lx * hw, v.z - lz * hw), 2 * hw);
      v.pitch += (tp - v.pitch) * Math.min(1, dt * 6); v.roll += (tr - v.roll) * Math.min(1, dt * 6);
    }
  };

  // ------------------------------------------------------------ Alarm + Verstaerkung
  P.raiseAlarm = function (p) {
    const M = this.mission;
    if (!M) return;
    M.alarm = this.time; M.alarmPos = { x: p.x, z: p.z };
    if (!M.alarmOn) {
      M.alarmOn = true; M.everAlarm = true; M.reinT = C.ALARM.reinforceEvery * 0.6;
      this.emit('alarm', { on: true });
      // Streifen in der Naehe hoeren die Schuesse/Rufe
      for (const o of this.enemies.values()) if (!o.ride && !o.known && Math.hypot(o.x - p.x, o.z - p.z) < 70) o.known = this.guessPos(p, 12);
    }
  };

  P.updateMission = function (dt) {
    const M = this.mission;
    if (!M || M.done) return;
    // Zeitlimit: Warnungen, bei 0 ist die Mission gescheitert
    M.timeLeft -= dt;
    const warn = C.MISSION_LIMIT.warn;
    while (M.warned < warn.length && M.timeLeft <= warn[M.warned]) { this.emit('mtime', { left: warn[M.warned] }); M.warned++; }
    if (M.timeLeft <= 0) { M.timeLeft = 0; M.timeout = true; this.finish('TIMEOUT'); return; }
    // Alarm halten / beenden / Verstaerkung
    for (const e of this.enemies.values()) if (e.los && e.target) { this.raiseAlarm(e.target); break; }
    if (M.alarmOn) {
      if (this.time - M.alarm > C.ALARM.duration) { M.alarmOn = false; this.emit('alarm', { on: false }); }
      else if ((M.reinT -= dt) <= 0 && M.extra < C.ALARM.maxExtra + this.level) {
        M.reinT = C.ALARM.reinforceEvery;
        const k = C.ALARM.reinforce + Math.floor(this.level / 4);
        for (let i = 0; i < k; i++) {
          const e = this.spawnEnemy(false);
          e.known = { ...this.guessPosAt(M.alarmPos, 10), t: this.time, id: e.target?.id };
          M.extra++;
        }
        this.emit('reinforce', { n: k });
      }
    }
    // Gefallene kommen nach einer Weile am Landepunkt zurueck (solange noch jemand kaempft)
    if (this.alivePlayers().length) for (const p of this.players.values()) {
      if (!p.dead) continue;
      p.deadT = (p.deadT || 0) + dt;
      if (p.deadT > MT.respawn) this.placeAtInsert(p);
    }
    const st = M.def.steps[M.step];
    if (!st) return;
    const alive = this.alivePlayers();
    const holding = (x, z, r, y) => alive.filter((p) => p.use && Math.hypot(p.x - x, p.z - z) < r && (y === undefined || Math.abs(p.y - y) < 1.6));
    // Gegenstand: Traeger am Boden / weg -> faellt hin
    if (M.carrier) {
      const c = this.players.get(M.carrier);
      if (!c || c.downed || c.dead) {
        M.item = { kind: M.def.item, x: c ? c.x : M.extract.x, z: c ? c.z : M.extract.z, y: c ? c.y : M.extract.y };
        M.carrier = null; M.prog = 0;
        this.emit('mevent', { kind: 'dropped', name: C.ITEM_NAMES[M.def.item] });
      }
    }
    let advance = false;
    if (st.t === 'reach') {
      const top = M.baseY + (M.b.type === 'tower' ? 3.6 : 0);
      if (alive.some((p) => Math.hypot(p.x - M.b.x, p.z - M.b.z) < (M.b.type === 'tower' ? 2.6 : MT.reachR) && p.y > top - 0.5)) advance = true;
    } else if (st.t === 'secure' || (st.t === 'extract' && M.def.item && !M.carrier)) {
      const it = M.item;
      if (it) {
        const hs = holding(it.x, it.z, 1.9, it.y);
        if (hs.length) {
          M.prog += dt / (st.t === 'secure' ? MT.secure : MT.repick);
          if (M.prog >= 1) {
            M.carrier = hs[0].id; M.item = null; M.prog = 0;
            if (st.t === 'secure') advance = true;
            else this.emit('mevent', { kind: 'picked', name: C.ITEM_NAMES[M.def.item], by: hs[0].name });
          }
        } else M.prog = Math.max(0, M.prog - dt * 0.5);
      }
    } else if (st.t === 'extract') {
      const E = M.extract;
      const ok = M.def.item ? (() => { const c = this.players.get(M.carrier); return c && Math.hypot(c.x - E.x, c.z - E.z) < MT.extractR; })()
        : alive.length && alive.every((p) => Math.hypot(p.x - E.x, p.z - E.z) < MT.extractR * 1.6) || alive.some((p) => Math.hypot(p.x - E.x, p.z - E.z) < MT.extractR && alive.length === 1);
      if (ok) advance = true;
    } else if (st.t === 'eliminate') {
      if (!this.enemies.has(M.bossId)) {
        advance = true;
        // der General hatte den Atomkoffer bei sich -> liegt jetzt dort
        const next = M.def.steps[M.step + 1];
        if (next?.t === 'secure' && M.item) { const b = M.lastBoss; if (b) Object.assign(M.item, { x: b.x, z: b.z, y: b.y }); }
      } else { const b = this.enemies.get(M.bossId); M.lastBoss = { x: b.x, y: b.y, z: b.z }; }
    } else if (st.t === 'destroy') {
      const o = M.obj;
      if (!M.charge) {
        const hs = holding(o.x, o.z, 1.9, o.y);
        if (hs.length) {
          M.prog += dt / MT.plant;
          if (M.prog >= 1) { M.charge = { t: MT.fuse, by: hs[0].id }; M.prog = 0; this.emit('mevent', { kind: 'planted', t: MT.fuse }); }
        } else M.prog = Math.max(0, M.prog - dt * 0.5);
      } else if ((M.charge.t -= dt) <= 0) {
        const by = this.players.get(M.charge.by) || alive[0];
        this.emit('boom', { x: o.x, y: o.y + 0.5, z: o.z, kind: 'nade' });
        this.emit('mevent', { kind: 'blast', x: o.x, y: o.y, z: o.z });
        for (const p of alive) { const d = Math.hypot(p.x - o.x, p.z - o.z); if (d < MT.blast) this.damagePlayer(p, (140 * (1 - d / MT.blast)) / this.difficulty.dmg, { x: o.x, z: o.z }, 'Sprengladung'); }
        for (const e of [...this.enemies.values()]) { const d = Math.hypot(e.x - o.x, e.z - o.z); if (d < MT.blast * 1.2 && by) this.damageEnemy(e, 999, by, false, 'nade'); }
        this.blastObjects?.(o.x, o.y, o.z, MT.blast * 0.6, null);
        M.obj = null; M.charge = null;
        advance = true;
      }
    }
    if (advance) {
      M.step++; M.prog = 0;
      const nx = M.def.steps[M.step];
      this.emit('mstep', { step: M.step, done: st.label, next: nx ? nx.label : null });
      if (!nx) {
        M.done = true;
        const bonus = Math.round(250 * this.level * this.difficulty.score * (M.everAlarm ? 1 : 2));   // unentdeckt: doppelt
        M.stealth = !M.everAlarm; M.bonus = bonus;
        this.teamScore += bonus;
        for (const p of this.players.values()) p.score += Math.round(bonus / Math.max(1, this.players.size));
        this.finish('WIN');
      }
    }
  };

  P.guessPosAt = function (pos, err) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * err;
    return { x: pos.x + Math.cos(a) * d, y: heightAt(pos.x, pos.z), z: pos.z + Math.sin(a) * d, t: this.time, vague: err > 6 };
  };

  /** Zielpunkt fuer die Anzeige (Pfeil, Entfernung, Markierung) und Fortschritt -> in jeden Snapshot */
  P.missionSnap = function () {
    const M = this.mission;
    if (!M) return null;
    const st = M.def.steps[M.step];
    let x = M.b.x, z = M.b.z, y = M.baseY, kind = st?.t || 'done';
    if (st?.t === 'secure' || (st?.t === 'extract' && M.def.item && !M.carrier)) { if (M.item) ({ x, y, z } = M.item); }
    else if (st?.t === 'extract') ({ x, y, z } = M.extract);
    else if (st?.t === 'destroy' && M.obj) ({ x, y, z } = M.obj);
    else if (st?.t === 'eliminate') { const b = this.enemies.get(M.bossId); if (b) ({ x, y, z } = b); }
    else if (st?.t === 'reach' && M.b.type === 'tower') y = M.baseY + 4.6;
    return [M.step, kind, r2(x), r2(y), r2(z), r2(M.prog), M.carrier || '', M.alarmOn ? 1 : 0,
      M.item ? [M.item.kind, r2(M.item.x), r2(M.item.y), r2(M.item.z)] : null,
      M.obj ? [M.obj.kind, r2(M.obj.x), r2(M.obj.y), r2(M.obj.z)] : null,
      M.charge ? r2(M.charge.t) : 0, r2(M.extract.x), r2(M.extract.z), Math.ceil(M.timeLeft)];
  };
}
