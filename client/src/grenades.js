// Handgranaten (wie in PUBG/CS): Platz 4 (Splitter) / 5 (Rauch) nimmt die Granate in die Hand,
// Feuer halten = Ring ziehen + ausholen (Flugbahn + Aufprallstelle werden angezeigt), loslassen = werfen.
// Rauchgranate: nach kurzer Zeit dichte Rauchwolke, durch die Gegner nicht hindurchsehen.
// Eigene Granaten melden die Explosion an den Host ('boom', kind 'nade') bzw. den Rauch ('smoke');
// fremde werden nur zur Anzeige mitgeflogen (der Host schickt Explosion / Rauch).
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, groundAt, rayWorld } from '../../shared/world.js';
import { explosion, particles } from './effects.js';
import { audio } from './audio.js';

export function makeGrenadeMesh(kind) {
  const g = new THREE.Group();
  const smoke = kind === 'smoke';
  const body = new THREE.Mesh(
    smoke ? new THREE.CylinderGeometry(0.035, 0.035, 0.12, 12) : new THREE.SphereGeometry(0.045, 12, 10),
    new THREE.MeshStandardMaterial({ color: smoke ? 0x8a8f94 : 0x3d4a2c, roughness: 0.7, metalness: 0.2 }));
  if (!smoke) body.scale.y = 1.25;
  g.add(body);
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.9, roughness: 0.35 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.03, 8), metal); top.position.y = smoke ? 0.075 : 0.063; g.add(top);
  const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.02), metal); spoon.position.set(0.035, 0.035, 0); spoon.rotation.z = -0.25; g.add(spoon);
  // Sicherungsring mit Splint (wird vor dem Wurf gezogen)
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0025, 6, 16), metal);
  pin.position.set(-0.024, smoke ? 0.075 : 0.063, 0); pin.rotation.y = Math.PI / 2; g.add(pin);
  g.userData.pin = pin;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/**
 * Ein Physik-Schritt einer fliegenden Granate (Schwerkraft, Abprallen an Boden/Waenden, Wasser).
 * Wird fuer die echte Granate UND fuer die Vorschau der Flugbahn benutzt -> Vorschau = echte Bahn.
 * Gibt true zurueck, wenn sie aufgeprallt ist (fuer das Geraeusch).
 */
function stepNade(layout, p, v, h) {
  let bounced = false;
  v.y -= 9.81 * h;
  const sp = v.length();
  if (sp > 1e-3) {
    const dx = v.x / sp, dy = v.y / sp, dz = v.z / sp;
    const hit = rayWorld(layout, p.x, p.y, p.z, dx, dy, dz, sp * h + 0.06);
    if (hit < sp * h + 0.06) {
      // Abprallen: am Boden nach oben, an Waenden/Felsen seitlich zurueck
      const ground = heightAt(p.x + dx * hit, p.z + dz * hit);
      const atGround = p.y + dy * hit <= ground + 0.15 || dy < -0.7;
      if (atGround) { v.y = Math.abs(v.y) * 0.32; v.x *= 0.55; v.z *= 0.55; }
      else { v.x *= -0.35; v.z *= -0.35; v.y *= 0.6; }
      return sp > 2.5;
    }
  }
  p.addScaledVector(v, h);
  const gy = groundAt(layout, p.x, p.z, p.y + 0.3) + 0.05;
  if (p.y < gy) {
    p.y = gy;
    if (Math.abs(v.y) > 1.5) { v.y = Math.abs(v.y) * 0.3; v.x *= 0.6; v.z *= 0.6; bounced = Math.abs(v.y) > 1; }
    else { v.y = 0; v.x *= 1 - Math.min(1, h * 6); v.z *= 1 - Math.min(1, h * 6); }
  }
  // Wasser: sinkt langsam
  if (p.y < C.WATER_LEVEL && heightAt(p.x, p.z) < C.WATER_LEVEL) { v.multiplyScalar(0.85); v.y = Math.max(v.y, -0.8); }
  return bounced;
}

// weiche, runde Rauch-Textur (einmal erzeugt)
let smokeTex = null;
function smokeTexture() {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  smokeTex = new THREE.CanvasTexture(c);
  smokeTex.colorSpace = THREE.SRGBColorSpace;
  return smokeTex;
}

export class Grenades {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.list = [];
    this.clouds = [];
    this.count = C.GRENADE.start;
    this.smoke = C.SMOKE.start;
    this.cooldown = 0;
    this.aiming = null;                 // 'frag' | 'smoke' solange die Taste gehalten wird
    // Vorschau: Flugbahn (Linie) + Ring an der Aufprallstelle (Splitter- bzw. Rauchradius)
    const N = 90;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.arc = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.85, depthTest: false }));
    this.arc.frustumCulled = false; this.arc.renderOrder = 999; this.arc.visible = false;
    this.arcMax = N;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.55, depthTest: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 999; this.ring.visible = false;
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.25, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.9, depthTest: false }));
    this.dot.renderOrder = 999; this.dot.visible = false;
    scene.add(this.arc, this.ring, this.dot);
  }

  reset() { this.count = C.GRENADE.start; this.smoke = C.SMOKE.start; this.cancelAim(); }
  refill() {
    this.count = Math.min(C.GRENADE.max, this.count + C.GRENADE.perWave);
    this.smoke = Math.min(C.SMOKE.max, this.smoke + C.SMOKE.perWave);
  }
  left(kind) { return kind === 'smoke' ? this.smoke : this.count; }

  /** Startpunkt + Startgeschwindigkeit aus Blickrichtung (leicht nach oben, Spielertempo addiert) */
  launch() {
    const g = this.game, cam = g.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const o = cam.getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 0.4).addScaledVector(right, 0.15).add(new THREE.Vector3(0, -0.1, 0));
    const v = fwd.clone().multiplyScalar(C.GRENADE.speed).add(new THREE.Vector3(0, 3.2, 0));
    v.x += g.player.vel.x * 0.8; v.z += g.player.vel.y * 0.8;
    return { o, v };
  }

  /** Taste gedrueckt: Zielen beginnen (zeigt die Bahn). false, wenn keine Granate dieser Art da ist. */
  startAim(kind) {
    if (this.left(kind) <= 0) { audio.play('empty', 0.5); return false; }
    if (this.cooldown > 0 || (this.game.weapons?.throwT || 0) > 0) return false;      // Wurf laeuft noch
    this.aiming = kind;
    audio.play('empty', 0.6);                                     // Ring gezogen (Klick)
    return true;
  }

  cancelAim() {
    this.aiming = null;
    this.arc.visible = this.ring.visible = this.dot.visible = false;
  }

  /** Taste losgelassen: werfen. */
  release() {
    const kind = this.aiming;
    this.cancelAim();
    if (!kind) return false;
    return this.throw(kind);
  }

  throw(kind = 'frag') {
    const g = this.game;
    if (this.left(kind) <= 0) { audio.play('empty', 0.5); return false; }
    if (this.cooldown > 0) return false;
    if (kind === 'smoke') this.smoke--; else this.count--;
    this.cooldown = 0.9;
    const { o, v } = this.launch();
    const r2 = (n) => Math.round(n * 100) / 100;
    g.net.emit('nade', { o: [o.x, o.y, o.z].map(r2), v: [v.x, v.y, v.z].map(r2), k: kind === 'smoke' ? 's' : undefined });
    this.spawn(o, v, true, kind);
    if (g.weapons) g.weapons.throwT = C.GRENADE.throwAnim;        // Wurfbewegung der Hand
    audio.play('switch', 0.6, 0.2);
    return true;
  }

  spawn(o, v, mine, kind = 'frag') {
    const mesh = makeGrenadeMesh(kind);
    mesh.position.copy(o);
    this.scene.add(mesh);
    this.list.push({ mesh, v: v.clone(), t: kind === 'smoke' ? C.SMOKE.fuse : C.GRENADE.fuse, mine, kind,
      spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, 0), rest: false, bounces: 0 });
  }

  clear() {
    for (const n of this.list) this.scene.remove(n.mesh);
    this.list.length = 0;
    for (const c of this.clouds) this.scene.remove(c.group);
    this.clouds.length = 0;
    this.cancelAim();
  }

  /** Vorschau der Flugbahn mit derselben Physik wie die echte Granate */
  updatePreview() {
    const kind = this.aiming;
    const { o, v } = this.launch();
    const layout = this.game.layout;
    const pos = this.arc.geometry.attributes.position;
    const fuse = kind === 'smoke' ? C.SMOKE.fuse : C.GRENADE.fuse;
    const h = 1 / 60, every = 2;
    let n = 0, t = 0, still = 0;
    pos.setXYZ(n++, o.x, o.y, o.z);
    for (let k = 0; t < fuse && n < this.arcMax; k++) {
      stepNade(layout, o, v, h);
      t += h;
      if (k % every === 0) pos.setXYZ(n++, o.x, o.y, o.z);
      if (v.lengthSq() < 0.01) { if (++still > 3) break; } else still = 0;
    }
    pos.setXYZ(n++, o.x, o.y, o.z);
    pos.needsUpdate = true;
    this.arc.geometry.setDrawRange(0, n);
    this.arc.material.color.setHex(kind === 'smoke' ? 0xd8dde2 : 0xffd23c);
    const r = kind === 'smoke' ? C.SMOKE.radius : C.GRENADE.radius;
    this.ring.position.set(o.x, o.y + 0.08, o.z);
    this.ring.scale.setScalar(r);
    this.ring.material.color.setHex(kind === 'smoke' ? 0xbfc6cc : 0xff5a3c);
    this.dot.position.set(o.x, o.y + 0.1, o.z);
    this.arc.visible = this.ring.visible = this.dot.visible = true;
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.aiming) this.updatePreview();
    const layout = this.game.layout;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i], p = n.mesh.position;
      n.t -= dt;
      if (!n.rest) {
        const steps = 3, h = dt / steps;
        for (let s = 0; s < steps; s++) {
          const sp = n.v.length();
          if (stepNade(layout, p, n.v, h) && n.bounces++ < 6) audio.playAt('step1', p.x, p.y, p.z, { volume: Math.min(0.6, sp / 15), maxDist: 30 });
        }
        if (n.v.lengthSq() < 0.01 && Math.abs(p.y - groundAt(layout, p.x, p.z, p.y + 0.3) - 0.05) < 0.02) n.rest = true;
        n.mesh.rotation.x += n.spin.x * dt * Math.min(1, n.v.length() / 4);
        n.mesh.rotation.y += n.spin.y * dt * Math.min(1, n.v.length() / 4);
      }
      if (n.t <= 0) {
        this.scene.remove(n.mesh);
        this.list.splice(i, 1);
        if (!n.mine) continue;
        if (n.kind === 'smoke') {
          const pos = p.clone();
          this.addSmoke(pos);
          this.game.net.emit('smoke', { x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2) });
          continue;
        }
        const pos = p.clone().add(new THREE.Vector3(0, 0.15, 0));
        const water = pos.y < C.WATER_LEVEL + 0.1 && heightAt(pos.x, pos.z) < C.WATER_LEVEL;
        this.boom(pos, water);
        this.game.net.emit('boom', { x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2), kind: 'nade' });
      }
    }
    this.updateClouds(dt);
  }

  /** Rauchwolke: viele weiche graue Flecken, die anschwellen, langsam treiben und am Ende verblassen */
  addSmoke(pos) {
    const S = C.SMOKE;
    const group = new THREE.Group();
    group.position.copy(pos);
    const puffs = [];
    const n = 34;
    for (let k = 0; k < n; k++) {
      const mat = new THREE.SpriteMaterial({ map: smokeTexture(), color: new THREE.Color().setScalar(0.62 + Math.random() * 0.2),
        transparent: true, opacity: 0, depthWrite: false, fog: true });
      const sp = new THREE.Sprite(mat);
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * S.radius * 0.8;
      const target = new THREE.Vector3(Math.cos(a) * rr, 0.6 + Math.random() * (S.height - 1.2), Math.sin(a) * rr);
      sp.position.set(0, 0.3, 0);
      group.add(sp);
      puffs.push({ sp, target, size: 2.8 + Math.random() * 2.4, drift: new THREE.Vector3((Math.random() - 0.5) * 0.15, 0.04, (Math.random() - 0.5) * 0.15) });
    }
    this.scene.add(group);
    this.clouds.push({ group, puffs, age: 0 });
    audio.playAt('switch', pos.x, pos.y, pos.z, { volume: 0.5, maxDist: 40 });
    particles(pos.clone().setY(pos.y + 0.3), 0xcfd4d8, 16, 3, 0.12);
  }

  updateClouds(dt) {
    const S = C.SMOKE;
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.age += dt;
      const grow = Math.min(1, c.age / S.grow);
      const fade = c.age > S.duration - 3 ? Math.max(0, (S.duration - c.age) / 3) : 1;
      for (const p of c.puffs) {
        p.sp.position.lerp(p.target, Math.min(1, dt * 1.6));
        p.target.addScaledVector(p.drift, dt);
        p.sp.scale.setScalar(p.size * (0.4 + 0.6 * grow) * (1 + c.age * 0.015));
        p.sp.material.opacity = 0.82 * Math.min(1, c.age * 2) * fade;
      }
      if (c.age >= S.duration) {
        this.scene.remove(c.group);
        for (const p of c.puffs) p.sp.material.dispose();
        this.clouds.splice(i, 1);
      }
    }
  }

  /** Explosion anzeigen (eigene Granate oder Meldung vom Host) */
  boom(pos, water = false) {
    if (water) particles(pos.clone().setY(C.WATER_LEVEL + 0.2), 0xe8f4f8, 30, 6, 0.09);
    else { explosion(pos, false); particles(pos, 0x6a5a40, 14, 6, 0.07); }
    audio.playAt('explosion', pos.x, pos.y, pos.z, { volume: 0.85, maxDist: 110 });
    // Wackeln der Kamera je nach Abstand
    const d = pos.distanceTo(this.game.camera.position);
    if (d < 20) this.game.player.recoil += (1 - d / 20) * 0.06;
  }
}
