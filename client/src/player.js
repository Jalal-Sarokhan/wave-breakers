// Lokaler Spieler: Laufen, Sprinten, Springen, Ducken/Hinlegen, Kamera, Maus.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, resolveCircle, groundAt, rayWorld } from '../../shared/world.js';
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
    this.bob = 0;
    this.stepT = 0;
    this.sensitivity = 1;
    this.speedNow = 0;
  }

  reset(x, y, z) {
    this.pos.set(x, y, z);
    this.velY = 0;
    this.stance = 'stand';
    this.stamina = C.STAMINA_MAX;
    this.exhausted = false;
  }

  onMouse(dx, dy) {
    const k = 0.0022 * this.sensitivity;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -1.5, 1.5);
  }

  toggleStance(s) {
    this.stance = this.stance === s ? 'stand' : s;
  }

  jump() {
    if (this.stance !== 'stand') { this.stance = 'stand'; return; }
    if (this.onGround) { this.velY = C.JUMP_SPEED; this.onGround = false; }
  }

  forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt, canMove) {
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
    let speed = C.PLAYER_SPEED * C.STANCE_SPEED[this.stance] * (this.sprinting ? C.PLAYER_SPRINT_FACTOR : 1);
    if (this.aiming) speed *= 0.6;
    if (len > 0) {
      const amount = Math.min(1, len);  // Joystick halb gedrueckt = langsamer
      mx = (mx / len) * amount; mz = (mz / len) * amount;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const wx = mx * c + mz * s, wz = -mx * s + mz * c;
      this.pos.x += wx * speed * dt;
      this.pos.z += wz * speed * dt;
    }
    this.speedNow = len > 0 ? speed : 0;
    [this.pos.x, this.pos.z] = resolveCircle(this.layout, this.pos.x, this.pos.z, C.PLAYER_RADIUS, this.pos.y);

    // Schwerkraft + Boden
    const g = groundAt(this.layout, this.pos.x, this.pos.z, this.pos.y);
    this.velY -= C.GRAVITY * dt;
    this.pos.y += this.velY * dt;
    if (this.pos.y <= g) {
      if (!this.onGround && this.velY < -6) audio.play('land', 0.4);
      this.pos.y = g;
      this.velY = 0;
      this.onGround = true;
    } else if (this.pos.y > g + 0.05) {
      this.onGround = false;
    }
    // nicht ins tiefe Wasser
    if (this.pos.y < C.WATER_LEVEL - 0.6) this.pos.y = C.WATER_LEVEL - 0.6;

    // Schritte
    if (this.onGround && len > 0) {
      this.bob += dt * speed * 1.6;
      this.stepT -= dt * speed;
      if (this.stepT <= 0) {
        this.stepT = 2.6;
        if (this.stance === 'prone') audio.play('crawl', 0.25);
        else audio.play(`step${1 + Math.floor(Math.random() * 4)}`, this.sprinting ? 0.35 : 0.22);
      }
    }

    this.recoil = Math.max(0, this.recoil - dt * (2.2 + this.recoil * 5));
    this.eye += (C.PLAYER_EYE[this.stance] - this.eye) * Math.min(1, dt * 10);
  }

  /** Kamera setzen. dead/downed -> tiefer bzw. Zuschauer. */
  placeCamera(mode = 'normal') {
    const cam = this.camera;
    const bobY = this.moving && this.onGround ? Math.abs(Math.sin(this.bob)) * 0.05 : 0;
    const eye = mode === 'downed' ? 0.35 : this.eye;
    const head = new THREE.Vector3(this.pos.x, this.pos.y + eye + bobY, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.pitch + this.recoil, this.yaw, mode === 'downed' ? 0.25 : 0);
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
