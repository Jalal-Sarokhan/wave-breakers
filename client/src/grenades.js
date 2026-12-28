// Handgranaten: werfen (G), Flugbahn mit Abprallen, Explosion nach Zuendzeit.
// Eigene Granaten melden die Explosion an den Host ('boom', kind 'nade'),
// fremde werden nur zur Anzeige mitgeflogen (der Host schickt die Explosion).
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, groundAt, rayWorld } from '../../shared/world.js';
import { explosion, particles } from './effects.js';
import { audio } from './audio.js';

function makeGrenadeMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.7, metalness: 0.2 }));
  body.scale.y = 1.25; g.add(body);
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.9, roughness: 0.35 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.03, 8), metal); top.position.y = 0.063; g.add(top);
  const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.02), metal); spoon.position.set(0.035, 0.035, 0); spoon.rotation.z = -0.25; g.add(spoon);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export class Grenades {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.list = [];
    this.count = C.GRENADE.start;
    this.cooldown = 0;
  }

  reset() { this.count = C.GRENADE.start; }
  refill() { this.count = Math.min(C.GRENADE.max, this.count + C.GRENADE.perWave); }

  /** Werfen (Blickrichtung, leicht nach oben, Spielertempo addiert). */
  throw() {
    const g = this.game;
    if (this.count <= 0) { audio.play('empty', 0.5); return false; }
    if (this.cooldown > 0) return false;
    this.count--;
    this.cooldown = 0.9;
    const cam = g.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const o = cam.getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 0.4).addScaledVector(right, 0.15).add(new THREE.Vector3(0, -0.1, 0));
    const v = fwd.clone().multiplyScalar(C.GRENADE.speed).add(new THREE.Vector3(0, 3.2, 0));
    v.x += g.player.vel.x * 0.8; v.z += g.player.vel.y * 0.8;
    const r2 = (n) => Math.round(n * 100) / 100;
    g.net.emit('nade', { o: [o.x, o.y, o.z].map(r2), v: [v.x, v.y, v.z].map(r2) });
    this.spawn(o, v, true);
    audio.play('switch', 0.6, 0.2);
    return true;
  }

  spawn(o, v, mine) {
    const mesh = makeGrenadeMesh();
    mesh.position.copy(o);
    this.scene.add(mesh);
    this.list.push({ mesh, v: v.clone(), t: C.GRENADE.fuse, mine, spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, 0), rest: false, bounces: 0 });
  }

  clear() { for (const n of this.list) this.scene.remove(n.mesh); this.list.length = 0; }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    const layout = this.game.layout;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i], p = n.mesh.position;
      n.t -= dt;
      if (!n.rest) {
        const steps = 3, h = dt / steps;
        for (let s = 0; s < steps; s++) {
          n.v.y -= 9.81 * h;
          const sp = n.v.length();
          if (sp > 1e-3) {
            const dir = n.v.clone().divideScalar(sp);
            const hit = rayWorld(layout, p.x, p.y, p.z, dir.x, dir.y, dir.z, sp * h + 0.06);
            if (hit < sp * h + 0.06) {
              // Abprallen: am Boden nach oben, an Waenden/Felsen seitlich zurueck
              const ground = heightAt(p.x + dir.x * hit, p.z + dir.z * hit);
              const atGround = p.y + dir.y * hit <= ground + 0.15 || dir.y < -0.7;
              if (atGround) { n.v.y = Math.abs(n.v.y) * 0.32; n.v.x *= 0.55; n.v.z *= 0.55; }
              else { n.v.x *= -0.35; n.v.z *= -0.35; n.v.y *= 0.6; }
              if (sp > 2.5 && n.bounces++ < 6) audio.playAt('step1', p.x, p.y, p.z, { volume: Math.min(0.6, sp / 15), maxDist: 30 });
              continue;
            }
          }
          p.addScaledVector(n.v, h);
          const gy = groundAt(layout, p.x, p.z, p.y + 0.3) + 0.05;
          if (p.y < gy) {
            p.y = gy;
            if (Math.abs(n.v.y) > 1.5) { n.v.y = Math.abs(n.v.y) * 0.3; n.v.x *= 0.6; n.v.z *= 0.6; }
            else { n.v.y = 0; n.v.x *= 1 - Math.min(1, h * 6); n.v.z *= 1 - Math.min(1, h * 6); }
          }
          // Wasser: sinkt langsam
          if (p.y < C.WATER_LEVEL && heightAt(p.x, p.z) < C.WATER_LEVEL) { n.v.multiplyScalar(0.85); n.v.y = Math.max(n.v.y, -0.8); }
        }
        if (n.v.lengthSq() < 0.01 && Math.abs(p.y - groundAt(layout, p.x, p.z, p.y + 0.3) - 0.05) < 0.02) n.rest = true;
        n.mesh.rotation.x += n.spin.x * dt * Math.min(1, n.v.length() / 4);
        n.mesh.rotation.y += n.spin.y * dt * Math.min(1, n.v.length() / 4);
      }
      if (n.t <= 0) {
        this.scene.remove(n.mesh);
        this.list.splice(i, 1);
        if (n.mine) {
          const pos = p.clone().add(new THREE.Vector3(0, 0.15, 0));
          const water = pos.y < C.WATER_LEVEL + 0.1 && heightAt(pos.x, pos.z) < C.WATER_LEVEL;
          this.boom(pos, water);
          this.game.net.emit('boom', { x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2), kind: 'nade' });
        }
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
