// Mit dem Jeep zerstoerbare Dinge: kleine Baeume fallen um, Kisten zersplittern,
// Faesser fliegen weg. Grafik = Instanzen in InstancedMeshes (refs je Hindernis).
import * as THREE from 'three';
import { heightAt } from '../../shared/world.js';
import { audio } from './audio.js';

const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const up = new THREE.Vector3(0, 1, 0);

export class Breakables {
  /** refs: { tree: [[{im,j}..] je Baum], crate: [..je Kiste], barrel: [..je Fass] } */
  constructor(scene, layout, refs) {
    this.scene = scene;
    this.layout = layout;
    this.refs = refs;
    this.orig = new Map();          // im -> Float32Array Kopie der Ausgangsmatrizen
    this.anims = [];
    this.debris = [];
    this.done = new Set();
    const plank = new THREE.BoxGeometry(0.9, 0.06, 0.18);
    const mat = new THREE.MeshLambertMaterial({ color: 0x8a6a42 });
    this.pool = [];
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(plank, mat); m.visible = false; m.castShadow = true; scene.add(m); this.pool.push(m);
    }
    for (const list of Object.values(refs)) for (const rs of list) for (const r of rs || []) {
      if (!this.orig.has(r.im)) this.orig.set(r.im, r.im.instanceMatrix.array.slice());
    }
  }

  getOrig(r, out) { return out.fromArray(this.orig.get(r.im), r.j * 16); }
  setM(r, m) { r.im.setMatrixAt(r.j, m); r.im.instanceMatrix.needsUpdate = true; }

  /** alles wieder aufstellen, dann die Liste sofort (ohne Animation) entfernen */
  reset(list = []) {
    for (const o of this.layout.obstacles) if (o.dead) delete o.dead;
    for (const [im, arr] of this.orig) { im.instanceMatrix.array.set(arr); im.instanceMatrix.needsUpdate = true; }
    this.anims.length = 0;
    for (const d of this.debris) d.m.visible = false;
    this.debris.length = 0;
    this.done.clear();
    for (const i of list) this.breakIt(i, 0, 1, 0, true);
  }

  breakIt(i, dx, dz, sp, instant = false, exploded = false) {
    const o = this.layout.obstacles[i];
    if (!o || !o.brk || this.done.has(i)) return;
    this.done.add(i);
    o.dead = true;
    const rs = (o.refs || []).map((k) => this.refs[o.brk]?.[k]).flat().filter(Boolean);
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (o.brk === 'tree') {
      const base = new THREE.Vector3(o.x, heightAt(o.x, o.z) - 0.25, o.z);
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      const a = { kind: 'tree', rs, base, axis, ang: instant ? 1.45 : 0.04, w: 0.2 + sp * 0.04, m0: rs.map((r) => this.getOrig(r, new THREE.Matrix4())) };
      this.applyTree(a);
      if (!instant) { this.anims.push(a); audio.play('land', 0.5, 0.3); }
    } else if (o.brk === 'crate') {
      for (const r of rs) this.setM(r, HIDE);
      if (!instant) {
        audio.play('land', 0.7, 0.4);
        for (let k = 0; k < 10; k++) {
          const m = this.pool.find((p) => !p.visible); if (!m) break;
          m.visible = true;
          m.position.set(o.x + (Math.random() - 0.5) * 0.8, heightAt(o.x, o.z) + 0.3 + Math.random() * (o.h - 0.4), o.z + (Math.random() - 0.5) * 0.8);
          m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
          const v = new THREE.Vector3(dx * sp * (0.4 + Math.random() * 0.5) + (Math.random() - 0.5) * 3, 2 + Math.random() * 3, dz * sp * (0.4 + Math.random() * 0.5) + (Math.random() - 0.5) * 3);
          this.debris.push({ m, v, spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10), t: 0 });
        }
      }
    } else if (o.brk === 'barrel' && exploded) {
      for (const r of rs) this.setM(r, HIDE);              // in Stuecke gerissen
    } else if (o.brk === 'barrel') {
      const r = rs[0]; if (!r) return;
      const m0 = this.getOrig(r, new THREE.Matrix4());
      const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      m0.decompose(pos, q, s);
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      const a = { kind: 'barrel', r, pos, q0: q, s, axis, roll: 0, tilt: instant ? Math.PI / 2 : 0,
        v: new THREE.Vector3(dx * sp * 0.9, instant ? 0 : 2.5 + sp * 0.15, dz * sp * 0.9), rest: instant };
      if (instant) { pos.x += dx * 2; pos.z += dz * 2; pos.y = heightAt(pos.x, pos.z) + 0.38; }
      this.applyBarrel(a);
      if (!instant) { this.anims.push(a); audio.play('land', 0.6, 0.5); }
    }
  }

  applyTree(a) {
    const R = new THREE.Matrix4().makeTranslation(a.base.x, a.base.y, a.base.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(a.axis, a.ang))
      .multiply(new THREE.Matrix4().makeTranslation(-a.base.x, -a.base.y, -a.base.z));
    a.rs.forEach((r, k) => this.setM(r, R.clone().multiply(a.m0[k])));
  }

  applyBarrel(a) {
    const q = new THREE.Quaternion().setFromAxisAngle(a.axis, a.tilt).multiply(a.q0);
    // Rollen um die eigene (jetzt liegende) Achse
    const rollAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(rollAxis, a.roll));
    this.setM(a.r, new THREE.Matrix4().compose(a.pos, q, a.s));
  }

  update(dt) {
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      if (a.kind === 'tree') {
        // faellt immer schneller (wie ein Pendel), federt beim Aufschlag kurz nach
        a.w += Math.sin(a.ang + 0.1) * 5.5 * dt;
        a.ang += a.w * dt;
        if (a.ang >= 1.45) {
          a.ang = 1.45;
          if (a.w > 0.6) { a.w *= -0.22; audio.play('land', 0.6, 0.25); } else { this.anims.splice(i, 1); }
        }
        this.applyTree(a);
      } else if (a.kind === 'barrel') {
        a.v.y -= 9.81 * dt;
        a.pos.addScaledVector(a.v, dt);
        a.tilt = Math.min(Math.PI / 2, a.tilt + dt * 4.5);
        const gy = heightAt(a.pos.x, a.pos.z) + Math.sin(a.tilt) * 0.38;
        if (a.pos.y < gy) {
          a.pos.y = gy;
          if (a.v.y < -2) audio.play('land', 0.3, 0.6);
          a.v.y = Math.abs(a.v.y) > 2 ? -a.v.y * 0.3 : 0;
          a.v.x *= 0.9; a.v.z *= 0.9;
        }
        a.roll += Math.hypot(a.v.x, a.v.z) * dt / 0.38;
        a.v.x *= 1 - dt * 0.8; a.v.z *= 1 - dt * 0.8;
        this.applyBarrel(a);
        if (Math.hypot(a.v.x, a.v.z) < 0.1 && a.v.y === 0 && a.tilt >= Math.PI / 2) this.anims.splice(i, 1);
      }
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      d.v.y -= 9.81 * dt;
      d.m.position.addScaledVector(d.v, dt);
      const gy = heightAt(d.m.position.x, d.m.position.z) + 0.04;
      if (d.m.position.y < gy) { d.m.position.y = gy; d.v.multiplyScalar(0.35); d.v.y = Math.abs(d.v.y) * 0.3; d.spin.multiplyScalar(0.4); }
      d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
      if (d.t > 9) d.m.position.y -= dt * 0.3;            // versinkt langsam im Boden
      if (d.t > 11) { d.m.visible = false; this.debris.splice(i, 1); }
    }
  }
}
