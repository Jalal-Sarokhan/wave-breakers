// Waffen des lokalen Spielers: Magazin, Reserve, Nachladen, Streuung, Treffer-Erkennung, Waffe in der Hand.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { rayWorld, rayWindows } from '../../shared/world.js';
import { glassIntact, shatterGlass } from './buildings.js';
import { audio } from './audio.js';
import { tracer, particles, explosion, rocket, bulletHole } from './effects.js';
import { assets } from './assets.js';
import { makeGun } from './guns.js';
import { makeGrenadeMesh } from './grenades.js';

/** Strahl gegen einen stehenden Zylinder (Gegner-Trefferzone). Gibt Abstand oder Infinity. */
/** Ab dieser Hoehe (lokal) ist es ein Kopftreffer - geduckt sitzt der Kopf tiefer */
const headH = (e) => (e.crouch ? C.ENEMY_HEAD_HEIGHT - 0.5 : C.ENEMY_HEAD_HEIGHT);

/** Geduckt/liegend springt die Waffe weniger (wie in klassischen Taktik-Shootern). */
const crouchKick = (p) => (p.stance === 'prone' ? 0.6 : p.stance === 'crouch' ? 0.8 : 1);

/** Flaechennormale an einem Treffpunkt (Hindernis aus world.js oder - ohne o - der Boden). */
function surfaceNormal(o, p, d) {
  if (!o) return new THREE.Vector3(0, 1, 0);
  if (o.t === 'sph') return new THREE.Vector3(p.x - o.x, p.y - o.y, p.z - o.z).normalize();
  if (o.t === 'cyl') return new THREE.Vector3(p.x - o.x, 0, p.z - o.z).normalize();
  // Kasten (gedreht um rot): Seite mit dem groessten relativen Abstand vom Mittelpunkt
  const cs = Math.cos(o.rot || 0), sn = Math.sin(o.rot || 0), rx = p.x - o.x, rz = p.z - o.z;
  const lx = rx * cs + rz * sn, lz = -rx * sn + rz * cs, ly = p.y - (o.y0 + o.h / 2);
  const ax = Math.abs(lx) / Math.max(0.01, o.hw), az = Math.abs(lz) / Math.max(0.01, o.hd), ay = Math.abs(ly) / Math.max(0.01, o.h / 2);
  if (ay >= ax && ay >= az) return new THREE.Vector3(0, Math.sign(ly) || 1, 0);
  const [nx, nz] = ax >= az ? [Math.sign(lx), 0] : [0, Math.sign(lz)];
  const n = new THREE.Vector3(nx * cs - nz * sn, 0, nx * sn + nz * cs);
  return n.lengthSq() > 0.5 ? n : d.clone().negate();
}

function rayEnemy(o, d, e) {
  const s = e.scale;
  const r = 0.42 * s, y0 = e.y, y1 = e.y + (e.crouch ? 1.3 : C.ENEMY_HEIGHT) * s;      // geduckt deutlich kleiner
  const px = o.x - e.x, pz = o.z - e.z;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return Infinity;
  const b = 2 * (px * d.x + pz * d.z);
  const c = px * px + pz * pz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t < 0) continue;
    const y = o.y + d.y * t;
    if (y >= y0 && y <= y1) return t;
  }
  return Infinity;
}

// Lage der Waffe in der Ego-Ansicht (Hueftanschlag): weiter vorne/hoeher als "echt", damit beide
// Haende im Bild sind (vorher lag die rechte Hand unter dem Bildrand)
// Hueftanschlag wie in CS/PUBG: Gewehre unten rechts mit dem Kolben an der Schulter, Lauf fast parallel
// zur Blickrichtung; Pistolen mit vorgestreckten Armen beidhaendig etwas rechts unter der Bildmitte.
const VIEW_HIP = {
  default: [0.125, -0.175, -0.26],
  PISTOLE: [0.09, -0.085, -0.25],
  SCHROTFLINTE: [0.125, -0.175, -0.24],
  RAKETE: [0.17, -0.175, -0.36],
  MESSER: [0.14, -0.16, -0.3],
};

export class Weapons {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.cooldown = 0;
    this.reloading = 0;
    this.aim = 0;            // 0..1 wie stark angelegt
    this.kick = 0;
    this.switchAnim = 0;
    this.reset();
    this.view = this.makeViewModel();
  }

  get spec() { return this.mounted ? this.mounted.spec : C.WEAPONS[this.index]; }

  /** Neustart (Spielbeginn / Rueckkehr nach dem Tod): nur die Pistole. */
  reset() {
    this.owned = C.WEAPONS.map((w, i) => i === C.START_WEAPON || !!w.melee);     // Messer hat man immer
    this.mags = C.WEAPONS.map((w) => w.mag);
    this.reserves = C.WEAPONS.map((w) => w.reserve);
    this.reloading = 0;
    this.cooldown = 0;
    this.index = C.START_WEAPON;
    this.mounted = null; this.heat = 0; this.overheat = 0;
  }

  /**
   * Waffe aufgehoben: neu -> ausruesten (volles Magazin + Startreserve bzw. die Munition, die eine
   * weggeworfene Waffe noch hatte), schon vorhanden -> Munition.
   */
  give(i, mag, res) {
    const w = C.WEAPONS[i];
    if (!w) return null;
    if (!this.owned[i]) {
      if (C.isPrimary(i) && this.primaryCount() >= C.MAX_PRIMARY) return 'full';
      if (C.isSecondary(i) && this.owned.some((o, k) => o && C.isSecondary(k))) return 'full';
      this.owned[i] = true;
      this.mags[i] = Number.isFinite(mag) ? Math.min(w.mag, mag) : w.mag;
      this.reserves[i] = w.reserve === null ? null : Number.isFinite(res) ? Math.min((w.reserve || 0) * 2, res) : w.reserve;
      this.switchTo(i);
      return 'new';
    }
    if (this.reserves[i] !== null) {
      const add = Number.isFinite(mag) || Number.isFinite(res) ? (mag || 0) + (res || 0) : (w.crate || w.mag) * 2;
      this.reserves[i] = Math.min((w.reserve || 0) * 2, this.reserves[i] + add);
    }
    return 'ammo';
  }

  /** Platz waehlen: 1 Messer, 2 Pistole, 3 Hauptwaffen (nochmal 3 = die andere) */
  selectSlot(n) {
    if (this.mounted) return;
    if (n === 1) return this.switchTo(C.KNIFE);
    if (n === 2) { const s = this.owned.findIndex((o, k) => o && C.isSecondary(k)); if (s >= 0) this.switchTo(s); return; }
    if (n === 3) {
      const prim = this.owned.map((o, k) => (o && C.isPrimary(k) ? k : -1)).filter((k) => k >= 0);
      if (!prim.length) return;
      const at = prim.indexOf(this.index);
      this.switchTo(prim[at < 0 ? 0 : (at + 1) % prim.length]);
    }
  }

  primaryCount() { return this.owned.filter((o, i) => o && C.isPrimary(i)).length; }
  /** Indizes aller Waffen, die man gerade hat (geht an den Host -> volles Inventar = nichts aufheben) */
  inventory() { return this.owned.map((o, i) => (o ? i : -1)).filter((i) => i >= 0); }

  /**
   * Aktuelle Waffe wegwerfen (nicht das Messer, nicht am Bord-MG). Gibt {w, mag, res} zurueck
   * (die Munition bleibt an der Waffe) und wechselt zur naechsten Waffe.
   */
  drop() {
    const i = this.index;
    if (this.mounted || !C.WEAPONS[i] || C.WEAPONS[i].melee || !this.owned[i]) return null;
    const out = { w: i, mag: this.mags[i], res: this.reserves[i] };
    this.owned[i] = false;
    this.reloading = 0;
    // naechste Waffe: lieber eine Hauptwaffe, dann Pistole, sonst Messer
    const next = this.owned.findIndex((o, k) => o && C.isPrimary(k));
    const sec = this.owned.findIndex((o, k) => o && C.isSecondary(k));
    const to = next >= 0 ? next : sec >= 0 ? sec : C.KNIFE;
    this.index = -1;
    this.switchTo(to);
    return out;
  }

  totalLeft(i) {
    return this.reserves[i] === null ? Infinity : this.mags[i] + this.reserves[i];
  }

  switchTo(i) {
    if (i === this.index || i < 0 || i >= C.WEAPONS.length || !this.owned[i]) return;
    this.index = i;
    this.reloading = 0;
    this.cooldown = Math.max(this.cooldown, 0.25);
    this.switchAnim = 1;
    audio.play('switch', 0.5);
    this.buildGun();
  }

  cycle(step) {
    const n = C.WEAPONS.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.index + step * k + n * 10) % n;
      if (this.owned[i] && this.totalLeft(i) > 0) return this.switchTo(i);
    }
  }

  addCrate() {
    C.WEAPONS.forEach((w, i) => {
      if (!this.owned[i] || this.reserves[i] === null) return;
      this.reserves[i] = Math.min((w.reserve || 0) * 2, this.reserves[i] + (w.crate || w.mag));
    });
  }

  reload() {
    if (this.mounted) return;
    const i = this.index;
    if (this.reloading > 0 || this.mags[i] >= this.spec.mag) return;
    if (this.reserves[i] === 0) return;
    this.reloading = this.spec.reload;
    audio.play('reload', 0.6);
  }

  finishReload() {
    const i = this.index, need = this.spec.mag - this.mags[i];
    if (this.reserves[i] === null) this.mags[i] = this.spec.mag;
    else {
      const take = Math.min(need, this.reserves[i]);
      this.reserves[i] -= take;
      this.mags[i] += take;
    }
  }

  /**
   * Aktuelle Streuung in Grad: Grundstreuung der Waffe, Laufen/Sprinten/Springen machen ungenau,
   * Ducken/Liegen genauer, Dauerfeuer laesst sie anwachsen. Das Fadenkreuz zeigt genau diesen Wert.
   */
  currentSpread() {
    const p = this.game.player, spec = this.spec;
    if (this.mounted || spec.melee || spec.splash > 0) return 0;
    let s = spec.spread * (1 - 0.6 * this.aim);
    // Praezisionswaffe still angelegt: der erste Schuss sitzt genau
    if (spec.spread === 0 && this.aim > 0.8 && !p.moving) s = 0;
    if (p.moving) s += 2 * (1 - 0.5 * this.aim);
    if (p.sprinting) s += 3;
    if (!p.onGround && !p.swimming) s += 6;                                  // im Sprung kaum zu treffen
    s += this.bloom || 0;
    if (p.onGround && p.stance === 'crouch') s *= 0.75;
    else if (p.onGround && p.stance === 'prone') s *= 0.6;
    return s;
  }

  get scoped() { return !!this.spec.scope && this.aim > 0.85; }

  update(dt, firing, aiming, canAct) {
    this.cooldown -= dt;
    this.heat = Math.max(0, this.heat - (this.mounted?.spec.cool || 0.4) * dt);
    this.overheat = Math.max(0, this.overheat - dt);
    this.aim += ((aiming && canAct && this.reloading <= 0 && !this.spec.melee ? 1 : 0) - this.aim) * Math.min(1, dt * 12);
    this.slash = Math.max(0, (this.slash || 0) - dt / 0.34);
    if (this.cooldown < -0.05) this.bloom = Math.max(0, (this.bloom || 0) - dt * 6);   // Feuerpause -> wieder genau
    if (this.cooldown < -0.2) this.sprayN = 0;                                         // neue Salve beginnt mit dem Muster von vorn
    this.kick = Math.max(0, this.kick - dt * 8);
    this.switchAnim = Math.max(0, this.switchAnim - dt * 4);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this.finishReload();
    }
    if (canAct && firing && this.spec.auto) this.tryShoot();
    this.animateView(dt);
  }

  /** Messer: kurzer Schnitt, trifft den naechsten Soldaten vor einem (kleiner Kegel, 2,3 m). */
  melee() {
    const g = this.game, i = this.index, spec = this.spec;
    if (this.cooldown > 0) return;
    this.cooldown = spec.fireRate;
    this.slash = 1;
    this.slashSide = -(this.slashSide || 1);              // abwechselnd von rechts und von links
    audio.play('switch', 0.6, 0.15);
    const cam = g.camera;
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(fwd, cam.up).normalize();
    const wallT = rayWorld(g.layout, origin.x, origin.y, origin.z, fwd.x, fwd.y, fwd.z, spec.range);
    let best = null, bestT = Math.min(spec.range, wallT + 0.2), head = false;
    for (const a of [0, -0.25, 0.25, -0.12, 0.12]) {          // Kegel: Schnitt geht etwas in die Breite
      const d = fwd.clone().addScaledVector(right, a).normalize();
      for (const e of g.enemies.values()) {
        if (e.dying) continue;
        const t = rayEnemy(origin, d, e);
        if (t < bestT) { bestT = t; best = e; head = (origin.y + d.y * t - e.y) / e.scale >= headH(e); }
      }
    }
    if (best) {
      const hitPoint = origin.clone().addScaledVector(fwd, bestT);
      g.net.emit('hit', { e: best.id, dmg: spec.damage, head, w: i });
      best.model.hitFlash();
      particles(hitPoint, 0xb81c1c, 9, 3, 0.07);
      g.hud.hitmarker(head, false);
      audio.play(head ? 'headshot' : 'hit', 0.55, 0.1);
    }
    g.net.emit('shot', { w: i, o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)], e: [] });
  }

  tryShoot() {
    const g = this.game, i = this.index, spec = this.spec;
    if (!this.mounted && spec.melee) return this.melee();
    if (this.mounted) {
      // Bord-MG: unbegrenzt Munition, aber der Lauf wird heiss
      if (this.cooldown > 0 || this.overheat > 0) return;
      this.heat += spec.heatPerShot;
      if (this.heat >= 1) { this.overheat = spec.lock; this.heat = 1; audio.play('empty', 0.6); g.hud?.notify?.('MG ÜBERHITZT!', 1.2); }
    } else {
      if (this.cooldown > 0 || this.reloading > 0) return;
      if (this.mags[i] <= 0) {
        if (this.reserves[i] !== 0) this.reload();
        else { audio.play('empty', 0.5); this.cooldown = 0.25; this.cycle(1); }
        return;
      }
      this.mags[i]--;
    }
    const netW = this.mounted ? 'mg' : i;
    this.cooldown = spec.fireRate;
    this.shotRecently = true;
    this.kick = 1;
    // Rueckstoss-Muster (immer gleich -> lernbar): die ersten Schuesse steigen gerade nach oben,
    // ab dem 4. Schuss pendelt die Salve seitlich (erst nach rechts, dann nach links), der Anstieg flacht ab
    const n = this.sprayN = (this.sprayN || 0) + 1;
    const kick = THREE.MathUtils.degToRad(spec.recoil) * (1 - 0.4 * this.aim) * (crouchKick(g.player));
    g.player.recoil += kick * (n <= 3 ? 1 : n <= 8 ? 0.65 : 0.45);
    if (spec.auto && n >= 4) g.player.recoilYaw = (g.player.recoilYaw || 0) - kick * 0.8 * Math.sin((n - 4) * 0.45 + 0.6);
    g.player.recoilHold = spec.fireRate + 0.12;
    audio.play(spec.sound, spec.silenced ? 0.14 : 0.55);

    const cam = g.camera;
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const muzzle = this.muzzleWorld();
    const ends = [];
    const spread = this.currentSpread();
    // Dauerfeuer: jeder Schuss streut den naechsten etwas mehr (erholt sich in Feuerpausen)
    this.bloom = Math.min(spec.auto ? 4 : 3, (this.bloom || 0) + (spec.auto ? 0.45 : spec.pellets > 1 ? 0.3 : 0.9));
    const right = new THREE.Vector3().crossVectors(fwd, cam.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

    let anyHit = false, head = false;
    const objHits = new Map();          // zerstoerbare Dinge, die getroffen wurden
    const rayOut = { i: -1 };
    for (let p = 0; p < spec.pellets; p++) {
      const d = fwd.clone();
      if (spread > 0) {
        const t = Math.tan(THREE.MathUtils.degToRad(spread));
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * t;
        d.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      }
      const worldT = rayWorld(g.layout, origin.x, origin.y, origin.z, d.x, d.y, d.z, spec.range, rayOut);
      const objI = rayOut.i;
      let best = null, bestT = Math.min(worldT, spec.range);
      for (const e of g.enemies.values()) {
        if (e.dying) continue;
        const t = rayEnemy(origin, d, e);
        if (t < bestT) { bestT = t; best = e; }
      }
      // Reifen / Aussenborder getroffen?
      let tyreHit = null;
      for (const v of g.vehicles.values()) {
        if (v.dead || v.s && Math.hypot(v.s.x - origin.x, v.s.z - origin.z) > spec.range + 5) continue;
        for (const tg of v.hitTargets()) {
          if ((v.flat >> tg.k) & 1) continue;
          const oc = tg.pos.clone().sub(origin), tc = oc.dot(d);
          if (tc < 0) continue;
          const d2 = oc.lengthSq() - tc * tc;
          if (d2 > tg.r * tg.r) continue;
          const th = tc - Math.sqrt(tg.r * tg.r - d2);
          if (th < bestT) { bestT = th; best = null; tyreHit = { v: v.id, k: tg.k }; }
        }
      }
      // Karosserie getroffen? (Kasten um das Fahrzeug, eigenes Fahrzeug ausgenommen)
      let bodyHit = null;
      for (const v of g.vehicles.values()) {
        if (v.dead || g.myVeh?.id === v.id || Math.hypot(v.s.x - origin.x, v.s.z - origin.z) > spec.range + 5) continue;
        const th = v.rayBody(origin, d, bestT);
        if (th < bestT) { bestT = th; best = null; tyreHit = null; bodyHit = v.id; }
      }
      // Glasscheiben auf dem Weg zersplittern
      for (const { w } of rayWindows(origin.x, origin.y, origin.z, d.x, d.y, d.z, bestT)) {
        if (glassIntact(w.id)) { shatterGlass(w.id); g.net.emit('glass', { w: w.id }); }
      }
      const hitPoint = origin.clone().addScaledVector(d, bestT);
      if (bodyHit && spec.splash === 0) {
        g.net.emit('vhit', { v: bodyHit, dmg: spec.damage });
        particles(hitPoint, 0xffd27a, 6, 4, 0.04);                 // Funken am Blech
        audio.playAt('hit', hitPoint.x, hitPoint.y, hitPoint.z, { volume: 0.35 });
      }
      if (tyreHit && spec.splash === 0) {
        g.net.emit('tyre', { ...tyreHit, dmg: spec.damage });
        particles(hitPoint, 0x1a1a1a, 8, 3, 0.06);
        audio.play('hit', 0.35, 0.3);
      }
      ends.push([+hitPoint.x.toFixed(2), +hitPoint.y.toFixed(2), +hitPoint.z.toFixed(2)]);

      if (spec.splash > 0) {
        rocket(muzzle, hitPoint, () => {
          explosion(hitPoint, false);
          audio.playAt('explosion', hitPoint.x, hitPoint.y, hitPoint.z, { volume: 0.9, maxDist: 120 });
          g.net.emit('boom', { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z });
          const near = [...g.enemies.values()].some((e) => !e.dying &&
            Math.hypot(e.x - hitPoint.x, e.y + 1 - hitPoint.y, e.z - hitPoint.z) < spec.splash);
          if (near) g.hud.hitmarker(false, false);
        });
        continue;
      }
      tracer(muzzle, hitPoint, 0xffd27a, spec.scope ? 0.05 : 0.03, spec.scope ? 0.16 : 0.07);
      if (best) {
        const localH = (hitPoint.y - best.y) / best.scale;
        const isHead = localH >= headH(best), isLeg = localH < (best.crouch ? 0.45 : C.ENEMY_LEG_HEIGHT);
        const fo = this.mounted ? 1 : C.falloff(spec, muzzle.distanceTo(hitPoint));            // weiter weg = weniger Schaden
        g.net.emit('hit', { e: best.id, dmg: spec.damage * fo, head: isHead, leg: isLeg, w: netW });
        best.model.hitFlash();
        particles(hitPoint, 0xb81c1c, 6, 3.5, 0.07);
        anyHit = true;
        head = head || isHead;
      } else if (!tyreHit && !bodyHit && worldT < spec.range) {
        const o = objI >= 0 ? g.layout.obstacles[objI] : null;
        if (o?.brk) {
          objHits.set(objI, (objHits.get(objI) || 0) + spec.damage);
          particles(hitPoint, o.brk === 'barrel' ? 0xffd080 : 0xb08a58, 7, 3.5, 0.06);   // Funken bzw. Splitter
        } else {
          particles(hitPoint, 0x9a8a6a, 4, 2.5, 0.06);
          bulletHole(hitPoint, surfaceNormal(o, hitPoint, d));      // Einschussloch an Wand / Fels / Boden
        }
      }
    }
    if (objHits.size) g.net.emit('shotobj', { h: [...objHits].map(([k, v]) => [k, +v.toFixed(2)]) });
    if (anyHit) {
      g.hud.hitmarker(head, false);
      audio.play(head ? 'headshot' : 'hit', head ? 0.55 : 0.4, 0);
    }
    g.net.emit('shot', { w: netW, o: [+muzzle.x.toFixed(2), +muzzle.y.toFixed(2), +muzzle.z.toFixed(2)], e: ends });
    if (this.mags[i] === 0 && this.reserves[i] !== 0) setTimeout(() => this.reload(), 150);
  }

  // ------------------------------------------------------------ Waffe in der Hand
  makeViewModel() {
    const holder = new THREE.Group();
    // Echte Groesse: Waffe sitzt an der rechten Schulter, die Haende (fparms.js) greifen zu
    this.game.camera.add(holder);
    this.holder = holder;
    this.buildGun();
    return holder;
  }

  buildGun() {
    if (this.nadeView) { const k = this.nadeView; this.nadeView = null; this.setNade(k); return; }   // Granate bleibt in der Hand
    const h = this.holder;
    while (h.children.length) h.remove(h.children[0]);
    const spec = this.spec;
    this.gun = null;
    if (assets.rifle) {
      // realistische Modelle (guns.js): Kolben 0,25 m hinter dem Halte-Punkt
      const gun = makeGun(spec.name);
      gun.group.position.set(gun.view.x, gun.view.y, 0.25 + gun.view.z);
      // Messer: Drehpunkt in der Faust (Griffmitte), sonst fliegt es beim Schnitt aus der Hand
      if (gun.melee) gun.group.position.set(0, 0.004, 0.06);
      gun.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
      h.add(gun.group);
      this.gun = gun;
      this.gripR = gun.gripR;
      this.gripL = gun.gripL;
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      flash.position.z = -0.03;
      gun.muzzle.add(flash);
      this.flash = flash;
      this.muzzleLocal = null;
      return;
    }
    // etwas heller + Eigenleuchten, sonst wirkt die Waffe vor der Kamera fast schwarz
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 });
    const body = mat(new THREE.Color(spec.color).lerp(new THREE.Color(0x8a8f98), 0.45).getHex());
    const dark = mat(0x33363c), wood = mat(0x8a5a32);
    const box = (m, x, y, z, sx, sy, sz) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
      b.position.set(x, y, z);
      h.add(b);
      return b;
    };
    let len = { GEWEHR: 0.75, SMG: 0.5, SCHROTFLINTE: 0.8, 'SCHARFSCHÜTZE': 1.0, RAKETE: 0.95 }[spec.name] || 0.7;
    let muzzleY = 0.012;
    const realRifle = !!assets.rifle && (spec.name === 'GEWEHR' || !!spec.scope);
    if (realRifle) {
      // echtes Repetiergewehr (Poly Haven, CC0): liegt entlang +X, Lauf bei +X
      const r = assets.rifle.clone(true);
      const bb = new THREE.Box3().setFromObject(assets.rifle, true);
      len = spec.scope ? 1.05 : 0.95;
      const rs = (len + 0.25) / (bb.max.x - bb.min.x);
      r.scale.setScalar(rs);
      r.rotation.y = Math.PI / 2;                 // +X -> -Z (vom Spieler weg)
      r.position.set(0, -0.03, 0.25 + bb.min.x * rs);
      if (!spec.scope) r.traverse((o) => { if (/scope/i.test(o.name)) o.visible = false; });
      h.add(r);
      muzzleY = -0.03 + 0.03;
    } else if (spec.name === 'RAKETE') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, len, 12).rotateX(Math.PI / 2), body);
      tube.position.set(0, 0.02, -len / 2);
      h.add(tube);
      box(dark, 0, -0.08, -0.25, 0.05, 0.12, 0.06);
      box(dark, 0, 0.1, -0.35, 0.03, 0.06, 0.12);
    } else {
      box(body, 0, 0, -len / 2, 0.06, 0.09, len);
      box(spec.name === 'SCHROTFLINTE' || spec.name === 'SCHARFSCHÜTZE' ? wood : body, 0, -0.03, 0.08, 0.055, 0.1, 0.28);
      box(dark, 0, -0.1, -len * 0.4, 0.04, spec.name === 'SMG' ? 0.2 : 0.12, 0.06);
      box(dark, 0, 0.012, -len - 0.08, 0.025, 0.025, 0.18);
      if (spec.scope) {
        const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.32, 10).rotateX(Math.PI / 2), dark);
        sc.position.set(0, 0.08, -len * 0.45);
        h.add(sc);
      } else {
        box(dark, 0, 0.06, -len * 0.75, 0.015, 0.03, 0.015);
      }
    }
    h.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
    this.muzzleLocal = new THREE.Vector3(0, muzzleY, -len - 0.18);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.copy(this.muzzleLocal);
    h.add(flash);
    this.flash = flash;
    // Griffpunkte fuer die Haende (rechts Abzug/Pistolengriff, links vorne)
    const grips = spec.name === 'RAKETE' ? [[0, -0.12, -0.25], [0, -0.07, -0.55]]
      : realRifle ? [[0, -0.085, -0.07], [0, -0.06, -0.36]]
        : [[0, -0.075, -0.04], [0, -0.05, -Math.min(0.36, len * 0.55)]];
    this.gripR = new THREE.Object3D(); this.gripR.position.set(...grips[0]); h.add(this.gripR);
    this.gripL = new THREE.Object3D(); this.gripL.position.set(...grips[1]); h.add(this.gripL);
  }

  /**
   * Granate in der Hand (Platz 4/5) statt der Waffe. kind = 'frag' | 'smoke' | null (zurueck zur Waffe).
   * Die rechte Faust umschliesst die Granate (fparms: Griff GRANATE), die linke Hand ist aus dem Bild.
   */
  setNade(kind) {
    if (this.nadeView === kind) return;
    this.nadeView = kind;
    if (!kind) { this.buildGun(); return; }
    const h = this.holder;
    while (h.children.length) h.remove(h.children[0]);
    this.gun = null;
    const g = makeGrenadeMesh(kind);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
    g.position.set(0, 0.01, 0);
    h.add(g);
    this.nadeMesh = g;
    this.gripR = new THREE.Object3D(); this.gripR.position.set(0.0, -0.01, -0.005); h.add(this.gripR);
    this.gripL = this.gripR;
    this.muzzleLocal = new THREE.Vector3(0, 0, -0.25);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.01), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
    flash.visible = false; h.add(flash); this.flash = flash;
  }

  muzzleWorld() {
    if (this.mounted) return this.mounted.muzzle.getWorldPosition(new THREE.Vector3());
    if (this.gun) { this.holder.updateMatrixWorld(true); return this.gun.muzzle.getWorldPosition(new THREE.Vector3()); }
    return this.holder.localToWorld(this.muzzleLocal.clone());
  }

  animateView(dt) {
    const p = this.game.player;
    const h = this.holder;
    if (this.nadeView) { this.animateNade(dt, p, h); return; }
    const sightY = this.gun ? this.gun.sightY + this.gun.view.y : 0.04 + (this.spec.scope ? 0.05 : 0);
    const hip = new THREE.Vector3(...(VIEW_HIP[this.spec.name] || (this.spec.secondary ? VIEW_HIP.PISTOLE : VIEW_HIP.default))), ads = new THREE.Vector3(0, -0.025 - sightY, -0.19);
    const pos = hip.lerp(ads, this.aim);
    const t = performance.now() / 1000;
    const bob = p.moving && p.onGround ? 1 : 0;
    // Waffe im Schritt-Takt (liegende Acht) + Nachschwingen hinter der Maus + leichtes Atmen
    const wk = Math.min(1, p.speedNow / 5) * (p.onGround ? 1 : 0) * (1 - this.aim * 0.85);
    // Schritt-Wippen deutlich sichtbar: runter bei jedem Auftreten (alle pi), seitlich langsam (wie die Kamera)
    pos.x += Math.sin(p.bob * 0.5) * 0.022 * wk - p.swayX * 0.35 * (1 - this.aim * 0.7);
    pos.y += -Math.abs(Math.sin(p.bob)) * 0.02 * wk + p.swayY * 0.3 * (1 - this.aim * 0.7) + Math.sin(t * 1.6) * 0.002 + p.dip * 0.4;
    pos.z += this.kick * 0.04;
    pos.y -= this.switchAnim * 0.3;
    if (this.reloading > 0) pos.y -= 0.12 * Math.sin(Math.PI * Math.min(1, 1 - this.reloading / this.spec.reload));
    // Sprinten: Waffe tief und schraeg vor dem Koerper, schwingt kraeftig im Lauftakt
    this.sprintK = (this.sprintK || 0) + ((p.sprinting ? 1 : 0) - (this.sprintK || 0)) * Math.min(1, dt * 7);
    const sk = this.sprintK, run = Math.sin(p.bob);           // ein Schwung je zwei Schritte
    pos.x += sk * (-0.01 + run * 0.025); pos.y += sk * (-0.07 - Math.abs(run) * 0.02); pos.z += sk * 0.05;
    // Messer: diagonaler Schnitt (von oben aussen nach unten innen), abwechselnd links/rechts
    let sx = 0, sy = 0, sz = 0;
    if (this.spec.melee && !this.mounted) {
      const k = this.slash > 0 ? Math.sin(Math.PI * (1 - this.slash)) : 0, side = this.slashSide || 1;
      // Bogen um die Schulter (Arm ist nur 0,47 m lang): quer vor dem Koerper, kaum nach vorne
      pos.x -= k * 0.13 * side; pos.y += k * 0.03; pos.z += k * 0.02;
      // Ruhehaltung: Klinge leicht nach oben und zur Mitte (Klinge sieht man, Faust darunter)
      sx = 0.28 - k * 0.35; sy = 0.32 + k * 0.55 * side; sz = -0.25 + k * 0.35 * side;
    }
    h.position.copy(pos);
    // im Hueftanschlag Muendung leicht zur Bildmitte gedreht und etwas gekantet (wirkt natuerlicher)
    const hipK = 1 - this.aim;
    // Pistole: etwas zur Bildmitte gedreht und gekantet -> man sieht Schlitten und beide Haende von der Seite
    const pist = this.spec.secondary && !this.mounted ? hipK : 0;
    sy += 0.13 * pist; sz -= 0.12 * pist;
    h.rotation.set(this.kick * 0.12 - sk * (0.22 + Math.abs(run) * 0.05) - p.swayY * 0.6 + 0.025 * hipK + sx,
      sk * (0.3 + run * 0.07) - p.swayX * 0.8 + 0.04 * hipK + sy,
      -p.swayX * 0.6 + Math.sin(p.bob * 0.5) * 0.035 * wk + sk * (0.2 + run * 0.08) - 0.05 * hipK + sz);
    h.visible = !this.scoped && p.view === 'first';
    if (this.gun?.pump) {
      // Repetieren: kurz nach dem Schuss Vorderschaft zurueck und wieder vor (linke Hand geht mit)
      const prog = 1 - Math.max(0, this.cooldown) / this.spec.fireRate;
      const k = this.shotRecently && prog > 0.12 && prog < 0.85 ? Math.sin(((prog - 0.12) / 0.73) * Math.PI) : 0;
      this.gun.pump.position.z = k * 0.085;
      if (prog >= 0.85) this.shotRecently = false;
    }
    if (this.gun?.warhead) {
      const loaded = this.mags[this.index] > 0 || (this.reloading > 0 && this.reloading < this.spec.reload * 0.45);
      this.gun.warhead.visible = loaded;
    }
    this.flash.material.opacity = this.kick > 0.6 ? 1 : 0;
    this.flash.scale.setScalar(0.7 + Math.random() * 0.8);
  }

  /**
   * Granate: in der Faust vor dem Koerper -> (Feuer halten) Ring ab, Arm holt hinter den Kopf aus
   * -> (loslassen) Arm schwingt nach vorne, Granate verlaesst die Hand, Hand geht runter, naechste kommt hoch.
   */
  animateNade(dt, p, h) {
    const gr = this.game.grenades;
    const cock = gr.aiming ? 1 : 0;
    this.cockK = (this.cockK || 0) + (cock - (this.cockK || 0)) * Math.min(1, dt * 9);
    this.throwT = Math.max(0, (this.throwT || 0) - dt);
    const T = C.GRENADE.throwAnim, tt = this.throwT > 0 ? 1 - this.throwT / T : 0;   // 0..1 Wurf
    const lerp3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
    const ease = (k) => k * k * (3 - 2 * k);
    const HOLD = [0.16, -0.2, -0.45], HROT = [0.25, 0.25, -0.15];          // in der Faust vor dem Koerper
    const COCK = [0.26, -0.01, -0.33], CROT = [-0.6, 0.15, -0.4];           // ausgeholt, Hand hinter/neben dem Kopf
    const FWD = [0.04, -0.14, -0.55], FROT = [0.7, 0.15, 0.2];              // Arm vorne, Granate losgelassen
    const DOWN = [0.12, -0.5, -0.35];
    let pos, rot;
    if (this.throwT > 0) {
      // Wurf: schnell nach vorne (erste 35 %), dann Hand runter und neue Granate wieder hoch
      if (tt < 0.35) { const k = ease(tt / 0.35); pos = lerp3(COCK, FWD, k); rot = lerp3(CROT, FROT, k); }
      else if (tt < 0.7) { const k = ease((tt - 0.35) / 0.35); pos = lerp3(FWD, DOWN, k); rot = FROT; }
      else { const k = ease((tt - 0.7) / 0.3); pos = lerp3(DOWN, HOLD, k); rot = lerp3(FROT, HROT, k); }
    } else { pos = lerp3(HOLD, COCK, ease(this.cockK)); rot = lerp3(HROT, CROT, ease(this.cockK)); }
    // Laufen: leichtes Wippen wie bei den Waffen
    const wk = Math.min(1, p.speedNow / 5) * (p.onGround ? 1 : 0);
    pos[0] += Math.sin(p.bob * 0.5) * 0.02 * wk - p.swayX * 0.3;
    pos[1] += -Math.abs(Math.sin(p.bob)) * 0.02 * wk + p.swayY * 0.25 + p.dip * 0.4 - this.switchAnim * 0.3;
    h.position.set(...pos);
    h.rotation.set(...rot);
    // Granate weg, sobald sie geworfen ist; neue erst, wenn die Hand wieder unten war (und noch welche da sind)
    const left = gr.left(this.nadeView);
    this.nadeMesh.visible = this.throwT > 0 ? tt > 0.7 && left > 0 : true;
    if (this.nadeMesh.userData.pin) this.nadeMesh.userData.pin.visible = !gr.aiming && !(this.throwT > 0 && tt < 0.7);
    h.visible = !this.scoped && p.view === 'first';
  }
}
