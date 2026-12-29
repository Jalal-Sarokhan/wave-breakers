// Lokaler Spieler: Laufen, Sprinten, Springen, Ducken/Hinlegen, Kamera, Maus.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, resolveCircle, groundAt, rayWorld, vaultWindow, ladderList } from '../../shared/world.js';
import { audio } from './audio.js';

export class LocalPlayer {
  constructor(camera, layout) {
    this.camera = camera;
    this.layout = layout;
    this.pos = new THREE.Vector3(0, heightAt(0, 0), 0);
    this.velY = 0;
    this.onGround = true;
    this.yaw = 0;
    this.pitch = 0;
    this.recoil = 0;
    this.stance = 'stand';
    this.eye = C.PLAYER_EYE.stand;
    this.stamina = C.STAMINA_MAX;
    this.exhausted = false;
    this.sprinting = false;
    this.moving = false;
    this.view = 'first';
    this.keys = new Set();
    this.stick = null;
    this.vel = new THREE.Vector2();      // horizontale Geschwindigkeit (Traegheit)
    this.swayX = 0; this.swayY = 0;      // Waffen-Nachschwingen
    this.roll = 0;                       // Neigen beim Seitwaertsgehen
    this.dip = 0; this.dipV = 0;         // Einfedern bei der Landung
    this.lastStepPhase = 0;
    this.time = 0;
    this.bob = 0;
    this.stepT = 0;
    this.sensitivity = 1;
    this.weaponSpeed = 1;                // Tempo-Faktor der Waffe in der Hand (main.js setzt ihn)
    this.speedNow = 0;
    this.swimming = false;               // im tiefen Wasser
    this.diving = false;                 // abgetaucht (C), Leertaste = auftauchen
    this.underwater = false;             // Kopf unter Wasser
    this.air = C.AIR_TIME;
  }

  reset(x, y, z) {
    this.pos.set(x, y, z);
    this.velY = 0;
    this.stance = 'stand';
    this.stamina = C.STAMINA_MAX;
    this.exhausted = false;
    this.vel?.set(0, 0);
    this.swimming = this.diving = this.underwater = false;
    this.air = C.AIR_TIME;
  }

  onMouse(dx, dy) {
    const k = 0.0022 * this.sensitivity;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -1.5, 1.5);
    // Waffe schwingt der Bewegung leicht hinterher
    this.swayX = THREE.MathUtils.clamp(this.swayX + dx * k, -0.12, 0.12);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * k, -0.12, 0.12);
  }

  toggleStance(s) {
    if (this.swimming) { this.diving = !this.diving; return; }
    this.stance = this.stance === s ? 'stand' : s;
  }

  /** Leiter in Reichweite: {L, up} (unten davor oder oben an der Kante) */
  ladderNear() {
    if (this.inVehicle || this.swimming || this.vault || this.ladder) return null;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const L of ladderList()) {
      const bx = L.x + L.nx * 0.45, bz = L.z + L.nz * 0.45;
      if (Math.hypot(this.pos.x - bx, this.pos.z - bz) < 0.75 && Math.abs(this.pos.y - L.bottom) < 0.6 &&
        -(fx * L.nx + fz * L.nz) > 0.3) return { L, up: true };
      if (Math.hypot(this.pos.x - L.tx, this.pos.z - L.tz) < 0.75 && Math.abs(this.pos.y - L.top) < 0.4) return { L, up: false };
    }
    return null;
  }

  grabLadder(L, fromTop) {
    this.ladder = L;
    this.vel.set(0, 0); this.velY = 0;
    this.pos.x = L.x + L.nx * 0.42; this.pos.z = L.z + L.nz * 0.42;
    if (fromTop) this.pos.y = L.top - 0.9;
    this.ladderYaw = Math.atan2(L.nx, L.nz);        // Blick zur Leiter (Figur)
    this.climbT = 0;
  }

  /** Fenster vor mir, durch das ich klettern kann (oder null) */
  windowAhead() {
    if (this.inVehicle || this.swimming || this.vault || !this.onGround) return null;
    return vaultWindow(this.pos.x, this.pos.y, this.pos.z, -Math.sin(this.yaw), -Math.cos(this.yaw));
  }

  /** Durchs Fenster steigen: Haende auf die Bruestung, Beine durch, auf der anderen Seite runter */
  startVault(hit) {
    const { w, side } = hit;
    const out = -side;                                  // auf die andere Seite
    const da = (this.pos.x - w.cx) * w.ax + (this.pos.z - w.cz) * w.az;
    const ex = w.cx + w.ax * da + w.nx * out * 0.75, ez = w.cz + w.az * da + w.nz * out * 0.75;
    const ey = groundAt(this.layout, ex, ez, w.bottom + 0.3);
    this.vault = { t: 0, w, sx: this.pos.x, sy: this.pos.y, sz: this.pos.z, ex, ey, ez, peak: w.bottom + 0.12 };
    this.vel.set(0, 0); this.velY = 0;
    this.stamina = Math.max(0, this.stamina - 8);
    audio.play('crawl', 0.45);
    return w;
  }

  jump() {
    if (this.ladder) {
      // von der Leiter abspringen (nach hinten weg)
      const L = this.ladder; this.ladder = null;
      this.vel.set(L.nx * 2.5, L.nz * 2.5); this.velY = 2.5; this.onGround = false;
      return;
    }
    const win = this.windowAhead();
    if (win) { this.onVault?.(this.startVault(win)); return; }
    if (this.swimming) { this.diving = false; this.velY = Math.max(this.velY, 1.5); return; }
    if (this.stance !== 'stand') { this.stance = 'stand'; return; }
    // Springen kostet Ausdauer; erschoepft geht es nicht
    if (this.onGround && this.stamina >= 12) {
      this.velY = C.JUMP_SPEED;
      this.onGround = false;
      this.stamina -= 12;
      this.vel.multiplyScalar(1.05);
    }
  }

  /**
   * Rueckstoss klingt ab - aber erst nach dem Loslassen schnell. Waehrend einer Salve bleibt er fast
   * stehen (vorher war er zwischen zwei Schuessen schon wieder weg -> Dauerfeuer stieg nie an).
   */
  decayRecoil(dt) {
    this.recoilHold = Math.max(0, (this.recoilHold || 0) - dt);
    const k = this.recoilHold > 0 ? 0.015 : 2.2;
    this.recoil = Math.max(0, this.recoil - dt * (k + this.recoil * (this.recoilHold > 0 ? 0.3 : 5)));
    const y = this.recoilYaw || 0;
    this.recoilYaw = Math.sign(y) * Math.max(0, Math.abs(y) - dt * (this.recoilHold > 0 ? 0.02 : 1.6 + Math.abs(y) * 5));
  }

  forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt, canMove) {
    if (this.inVehicle) {
      // sitzt im Jeep: Position kommt vom Fahrzeug
      this.decayRecoil(dt);
      this.stamina = Math.min(C.STAMINA_MAX, this.stamina + C.STAMINA_REGEN * dt);
      this.vel.set(0, 0); this.moving = false; this.speedNow = 0; this.sprinting = false;
      this.stance = 'crouch'; this.eye = this.gunnerEye || C.PLAYER_EYE.crouch; this.onGround = true; this.velY = 0;
      this.swimming = this.diving = this.underwater = false; this.air = Math.min(C.AIR_TIME, this.air + dt * 4);
      this.time += dt;
      return;
    }
    if (!this.ladder && canMove) {
      const ln = this.ladderNear();
      if (ln && ((ln.up && this.keys.has('KeyW')) || (!ln.up && this.keys.has('KeyS')) || (ln.up && this.stick?.z < -0.5) || (!ln.up && this.stick?.z > 0.5))) this.grabLadder(ln.L, !ln.up);
    }
    if (this.ladder) {
      // klettern: W/Joystick vor = hoch, S/zurueck = runter
      const L = this.ladder, st = this.stick;
      let dir = 0;
      if (canMove) dir = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) || (st && Math.abs(st.z) > 0.3 ? -Math.sign(st.z) : 0);
      const before = this.pos.y;
      this.pos.y += dir * 2.2 * dt;
      this.climbT += Math.abs(this.pos.y - before);
      if (Math.floor(this.climbT / 0.42) !== Math.floor((this.climbT - Math.abs(this.pos.y - before)) / 0.42)) audio.play(`step${1 + Math.floor(Math.random() * 4)}`, 0.25);
      this.stance = 'stand'; this.moving = false; this.speedNow = 0; this.sprinting = false; this.onGround = true; this.velY = 0;
      this.eye += (C.PLAYER_EYE.stand - this.eye) * Math.min(1, dt * 10);
      this.time += dt;
      if (this.pos.y >= L.top - 0.05) {        // oben angekommen: auf Plattform/Dach steigen
        this.ladder = null;
        this.pos.set(L.tx, L.top + 0.02, L.tz);
      } else if (this.pos.y <= L.bottom) {     // unten angekommen
        this.ladder = null; this.pos.y = groundAt(this.layout, this.pos.x, this.pos.z, L.bottom + 0.3);
      }
      return;
    }
    if (this.vault) {
      // 0..0,45: hoch auf die Bruestung, 0,45..1: hinueber und auf der anderen Seite runter
      const V = this.vault;
      V.t += dt / 0.8;
      const k = Math.min(1, V.t), sm = (x) => x * x * (3 - 2 * x);
      const hk = sm(Math.min(1, Math.max(0, (k - 0.15) / 0.75)));
      this.pos.x = V.sx + (V.ex - V.sx) * hk;
      this.pos.z = V.sz + (V.ez - V.sz) * hk;
      const endY = Math.max(V.ey, V.peak - 0.7);
      this.pos.y = k < 0.45 ? V.sy + (V.peak - V.sy) * sm(k / 0.45) : V.peak + (endY - V.peak) * sm((k - 0.45) / 0.55);
      this.stance = 'crouch';
      this.eye += (0.95 - this.eye) * Math.min(1, dt * 12);
      this.dip = Math.sin(k * Math.PI) * -0.08;
      this.time += dt; this.moving = false; this.speedNow = 0;
      if (k >= 1) {
        this.vault = null; this.stance = 'stand'; this.onGround = this.pos.y <= V.ey + 0.05;
        [this.pos.x, this.pos.z] = resolveCircle(this.layout, this.pos.x, this.pos.z, C.PLAYER_RADIUS, this.pos.y);   // nicht in Moebeln landen
      }
      return;
    }
    const k = this.keys;
    let mx = 0, mz = 0;
    const st = this.stick;            // Handy: virtueller Joystick (x, z je -1..1)
    if (canMove) {
      if (k.has('KeyW')) mz -= 1;
      if (k.has('KeyS')) mz += 1;
      if (k.has('KeyA')) mx -= 1;
      if (k.has('KeyD')) mx += 1;
      if (st && (st.x || st.z)) { mx = st.x; mz = st.z; }
    }
    let len = Math.hypot(mx, mz);
    if (len < 0.12) { mx = 0; mz = 0; len = 0; }
    this.moving = len > 0;
    // Sprinten + Ausdauer (Handy: Joystick ganz nach vorne druecken)
    const stickSprint = st && st.sprint;
    const wantSprint = canMove && (k.has('ShiftLeft') || stickSprint) && mz < 0 && this.stance === 'stand';
    if (this.exhausted && this.stamina >= C.STAMINA_MIN_TO_SPRINT) this.exhausted = false;
    this.sprinting = wantSprint && !this.exhausted && this.stamina > 0;
    if (this.sprinting) {
      this.stamina -= C.STAMINA_DRAIN * dt;
      if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    } else {
      this.stamina = Math.min(C.STAMINA_MAX, this.stamina + C.STAMINA_REGEN * dt);
    }
    let speed = C.PLAYER_SPEED * C.STANCE_SPEED[this.stance] * (this.sprinting ? C.PLAYER_SPRINT_FACTOR : 1) * (this.weaponSpeed || 1);
    // getroffen: kurz ausgebremst (man kann nicht einfach durch Feuer hindurchsprinten)
    this.tagT = Math.max(0, (this.tagT || 0) - dt);
    if (this.tagT > 0) speed *= 0.55 + 0.45 * (1 - this.tagT / 0.4);
    if (this.swimming) speed = this.sprinting ? 3.4 : 2.3;       // Kraulen ist langsamer
    if (this.aiming) speed *= 0.6;
    // Rueckwaerts und seitwaerts ist man langsamer als vorwaerts
    let tx = 0, tz = 0;
    if (len > 0) {
      const amount = Math.min(1, len);  // Joystick halb gedrueckt = langsamer
      mx = (mx / len) * amount; mz = (mz / len) * amount;
      const dirK = mz > 0.3 ? 0.72 : Math.abs(mx) > 0.7 && Math.abs(mz) < 0.3 ? 0.86 : 1;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      tx = (mx * c + mz * s) * speed * dirK;
      tz = (-mx * s + mz * c) * speed * dirK;
    }
    // Traegheit: am Boden schnelles, in der Luft kaum Umsteuern
    const accel = this.swimming ? 2.2 : this.onGround ? (len > 0 ? 9 : 12) : 1.6;
    const a = Math.min(1, accel * dt);
    this.vel.x += (tx - this.vel.x) * a;
    this.vel.y += (tz - this.vel.y) * a;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.y * dt;
    const vNow = this.vel.length();
    this.moving = vNow > 0.35;
    this.speedNow = vNow;
    // seitliche Geschwindigkeit relativ zur Blickrichtung -> leichtes Neigen
    const side = this.vel.x * Math.cos(this.yaw) - this.vel.y * Math.sin(this.yaw);
    this.roll += (-side * 0.006 - this.roll) * Math.min(1, dt * 6);
    const bx = this.pos.x, bz = this.pos.z;
    [this.pos.x, this.pos.z] = resolveCircle(this.layout, this.pos.x, this.pos.z, C.PLAYER_RADIUS, this.pos.y);
    // an Waenden Geschwindigkeit abbauen (kein "Kleben" mit voller Wucht)
    if (dt > 0) { this.vel.x += ((this.pos.x - bx) / dt) * 0.5; this.vel.y += ((this.pos.z - bz) / dt) * 0.5; }

    // Schwerkraft + Boden
    const g = groundAt(this.layout, this.pos.x, this.pos.z, this.pos.y);
    // Wasser: tiefer als Brusthoehe -> schwimmen
    const SURF = C.WATER_LEVEL - 1.38;              // Fuesse, wenn der Kopf gerade herausschaut
    const depth = C.WATER_LEVEL - g;
    const wasSwim = this.swimming;
    this.swimming = depth > 1.45 && this.pos.y < SURF + 0.4;
    if (this.swimming) {
      if (!wasSwim) { audio.play('land', 0.5, 0.15); this.diving = false; }
      this.stance = 'stand'; this.onGround = false;
      // Auftrieb: zur Oberflaeche treiben, abgetaucht langsam nach unten
      const targetV = this.diving ? -1.6 : (SURF - this.pos.y) * 3;
      this.velY += (THREE.MathUtils.clamp(targetV, -2, 2.2) - this.velY) * Math.min(1, dt * 3);
      this.pos.y += this.velY * dt;
      if (this.pos.y < g + 0.05) { this.pos.y = g + 0.05; this.velY = Math.max(0, this.velY); }
      if (this.pos.y > SURF + 0.05 && !this.diving) this.pos.y = SURF + 0.05;
      const eyeY = this.pos.y + C.PLAYER_EYE.stand;
      this.underwater = eyeY < C.WATER_LEVEL - 0.08;
      if (this.underwater) this.air = Math.max(0, this.air - dt);
      else this.air = Math.min(C.AIR_TIME, this.air + dt * 4);
      // Schwimmzuege: sanftes Wippen + Plaetschern
      this.time += dt;
      if (this.moving) {
        this.bob += vNow * dt * 1.6;
        const ph = Math.floor(this.bob / Math.PI);
        if (ph !== this.lastStepPhase) { this.lastStepPhase = ph; if (!this.underwater) audio.play('land', 0.12, 0.08); }
      }
      this.sprinting = this.sprinting && this.moving;
      this.decayRecoil(dt);
      this.eye += (C.PLAYER_EYE.stand - this.eye) * Math.min(1, dt * 10);
      this.dip = Math.sin(this.time * 1.7) * 0.04;
      return;
    }
    this.underwater = false; this.diving = false;
    this.air = Math.min(C.AIR_TIME, this.air + dt * 4);
    this.velY -= C.GRAVITY * dt;
    this.pos.y += this.velY * dt;
    if (this.pos.y <= g) {
      if (!this.onGround && this.velY < -6) audio.play('land', 0.4);
      if (!this.onGround && -this.velY > C.FALL.safe && !this.swimming) this.fallImpact = -this.velY;   // main meldet es dem Host
      if (!this.onGround && this.velY < -2.5) this.dipV -= Math.min(2.2, -this.velY * 0.22);   // Einfedern
      this.pos.y = g;
      this.velY = 0;
      this.onGround = true;
    } else if (this.pos.y > g + 0.05) {
      this.onGround = false;
    }

    // Schritte: Kopf-Phase laeuft mit der zurueckgelegten Strecke (ca. 0,75 m pro Schritt)
    this.time += dt;
    if (this.onGround && this.moving) {
      const stride = this.stance === 'prone' ? 0.45 : this.sprinting ? 1.0 : 0.75;
      this.bob += (vNow * dt * Math.PI) / stride;
      const phase = Math.floor(this.bob / Math.PI);
      if (phase !== this.lastStepPhase) {
        this.lastStepPhase = phase;
        if (this.stance === 'prone') audio.play('crawl', 0.25);
        else audio.play(`step${1 + Math.floor(Math.random() * 4)}`, (this.sprinting ? 0.35 : 0.22) * (this.stance === 'crouch' ? 0.5 : 1));
      }
    }
    // Landung federt nach (gedaempfte Feder)
    this.dipV += (-this.dip * 60 - this.dipV * 11) * dt;
    this.dip += this.dipV * dt;
    // Waffen-Nachschwingen klingt ab
    const sd = Math.min(1, dt * 7);
    this.swayX -= this.swayX * sd; this.swayY -= this.swayY * sd;

    this.decayRecoil(dt);
    this.eye += (C.PLAYER_EYE[this.stance] - this.eye) * Math.min(1, dt * 10);
  }

  /** Kamera setzen. dead/downed -> tiefer bzw. Zuschauer. */
  placeCamera(mode = 'normal') {
    const cam = this.camera;
    // Kopfbewegung: hoch/runter je Schritt, leicht seitlich je Doppelschritt; weniger beim Zielen
    const k = (this.onGround ? Math.min(1, this.speedNow / 5) : 0) * (this.aiming ? 0.25 : 1);
    const amp = this.sprinting ? 0.065 : this.stance === 'crouch' ? 0.025 : 0.04;
    const bobY = -Math.abs(Math.sin(this.bob)) * amp * k + amp * 0.5 * k;
    const bobX = Math.sin(this.bob * 0.5) * amp * 0.6 * k;
    const eye = mode === 'downed' ? 0.35 : this.eye;
    const sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw);
    const head = new THREE.Vector3(this.pos.x + sx * bobX, this.pos.y + eye + bobY + this.dip, this.pos.z + sz * bobX);
    // Atmen: beim Zielen (v. a. Zielfernrohr) wandert das Fadenkreuz ganz leicht
    const breath = this.aiming ? (this.scoped ? 1 : 0.35) * (this.exhausted ? 2.5 : 1) : 0;
    const bp = Math.sin(this.time * 1.25) * 0.0022 * breath, by = Math.sin(this.time * 0.8 + 1) * 0.0018 * breath;
    const roll = this.roll + Math.sin(this.bob * 0.5) * 0.004 * k;
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.pitch + this.recoil + bp, this.yaw + (this.recoilYaw || 0) + by, mode === 'downed' ? 0.25 : roll);
    if (this.view === 'third' && mode === 'normal') {
      const back = new THREE.Vector3(0.7, 0.35, 3.2).applyEuler(cam.rotation);
      const L = back.length();
      back.normalize();
      const t = rayWorld(this.layout, head.x, head.y, head.z, back.x, back.y, back.z, L);
      cam.position.copy(head).addScaledVector(back, Math.min(L, t - 0.2));
    } else {
      cam.position.copy(head);
    }
    return head;
  }

  aimPoint() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eye - 0.15, this.pos.z);
  }
}
