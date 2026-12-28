// Jeep: Modell (offener Militaer-Gelaendewagen), Fahrphysik fuer den Fahrer, Motorsound.
// Reifen und Benzinkanister sind echte Poly-Haven-Modelle (CC0), die Karosserie ist modelliert.
// Lokale Achsen: +Z vorne, +X links, Yaw wie bei den Gegnern (vorne = (sin yaw, cos yaw)).
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, resolveCircle } from '../../shared/world.js';
import { assets } from './assets.js';
import { audio } from './audio.js';

const BASE = import.meta.env.BASE_URL;
let M = null;
function mats() {
  if (M) return M;
  const tl = new THREE.TextureLoader();
  const t = (n, rep) => { const x = tl.load(`${BASE}tex/${n}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rep, rep); x.colorSpace = THREE.SRGBColorSpace; return x; };
  M = {
    paint: new THREE.MeshStandardMaterial({ map: t('olive_diff', 2), color: 0x7d8a5a, roughness: 0.62, metalness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.7, metalness: 0.4 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.35, metalness: 0.85 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x2e2a22, roughness: 0.95 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x5e6146, roughness: 1 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9ab0bc, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xfff0c8, emissiveIntensity: 0.6, roughness: 0.2 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0x400000, roughness: 0.4 }),
  };
  return M;
}

function profileZ(g, pts, w, mat, x = 0, bevel = 0.03) {
  // Seitenprofil [vorne(z), hoehe(y)] -> Koerper der Breite w (entlang x)
  const s = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  geo.translate(0, 0, -(w - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2);            // Profil-x -> +z (vorne), Extrusion -> x
  const m = new THREE.Mesh(geo, mat);
  m.position.x = x;
  g.add(m);
  return m;
}
const box = (g, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
const cyl = (g, r, h, mat, x, y, z, rx = 0, rz = 0, seg = 14) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); g.add(m); return m;
};

function tire() {
  const t = assets.tyre.clone(true);          // Radius 0.3, Achse entlang Z
  t.scale.setScalar(0.42 / 0.3);
  t.rotation.y = Math.PI / 2;                 // Achse -> X
  const g = new THREE.Group();
  g.add(t);
  const rim = cyl(g, 0.22, 0.2, mats().dark, 0, 0, 0, 0, Math.PI / 2, 16);
  rim.scale.set(1, 1, 1);
  cyl(g, 0.08, 0.24, mats().steel, 0, 0, 0, 0, Math.PI / 2, 10);
  return g;
}

export function makeJeep() {
  const m = mats();
  const root = new THREE.Group();
  const body = new THREE.Group();              // federt / neigt sich
  root.add(body);
  // Wanne + Motorhaube (Seitenprofil), Kotfluegel, Kuehlergrill
  profileZ(body, [[-1.85, 0.55], [-1.85, 1.12], [0.55, 1.12], [0.75, 1.18], [1.95, 1.2], [2.02, 1.1], [2.02, 0.62], [1.7, 0.55]], 1.62, m.paint);
  for (const sx of [-1, 1]) {
    box(body, 0.28, 0.06, 1.05, m.paint, sx * 0.86, 1.0, 1.35);     // vorderer Kotfluegel
    box(body, 0.26, 0.06, 1.0, m.paint, sx * 0.86, 1.02, -1.2);     // hinterer Kotfluegel
    box(body, 0.04, 0.3, 0.6, m.paint, sx * 0.83, 0.86, -0.45);     // Trittstufe/Seitenwand
  }
  box(body, 1.4, 0.48, 0.06, m.dark, 0, 0.86, 2.04);               // Grill
  for (let k = -4; k <= 4; k++) box(body, 0.05, 0.42, 0.04, m.paint, k * 0.14, 0.86, 2.075);
  for (const sx of [-1, 1]) {
    const hl = cyl(body, 0.11, 0.08, m.lamp, sx * 0.55, 0.95, 2.09, Math.PI / 2);
    hl.material = m.lamp;
    box(body, 0.1, 0.06, 0.03, m.red, sx * 0.7, 0.85, -1.88);       // Ruecklicht
  }
  box(body, 1.75, 0.14, 0.16, m.dark, 0, 0.55, 2.12);              // Stossstange vorne
  box(body, 1.7, 0.14, 0.14, m.dark, 0, 0.55, -1.94);              // hinten
  box(body, 1.6, 0.04, 2.6, m.dark, 0, 0.75, -0.35);               // Boden
  // Windschutzscheibe (Rahmen + Glas), leicht geneigt
  const ws = new THREE.Group(); ws.position.set(0, 1.18, 0.62); ws.rotation.x = -0.18; body.add(ws);
  box(ws, 1.56, 0.05, 0.05, m.paint, 0, 0.55, 0); box(ws, 1.56, 0.05, 0.05, m.paint, 0, 0, 0);
  for (const sx of [-1, 1]) box(ws, 0.05, 0.6, 0.05, m.paint, sx * 0.76, 0.28, 0);
  box(ws, 1.46, 0.5, 0.01, m.glass, 0, 0.28, 0);
  // Ueberrollbuegel
  for (const sx of [-1, 1]) {
    cyl(body, 0.035, 0.85, m.steel, sx * 0.72, 1.55, -0.45);
    cyl(body, 0.035, 0.85, m.steel, sx * 0.72, 1.55, -1.55);
    cyl(body, 0.035, 1.1, m.steel, sx * 0.72, 1.98, -1.0, Math.PI / 2);
  }
  cyl(body, 0.035, 1.44, m.steel, 0, 1.98, -0.45, 0, Math.PI / 2);
  // Sitze
  for (const [x, y, z] of C.VEHICLE.seats) {
    box(body, 0.48, 0.1, 0.48, m.seat, x, y - 0.03, z);
    const back = box(body, 0.48, 0.55, 0.09, m.seat, x, y + 0.27, z - 0.25); back.rotation.x = -0.12;
  }
  // Lenkrad + Armaturenbrett
  box(body, 1.5, 0.22, 0.18, m.dark, 0, 1.1, 0.55);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 20), m.dark);
  wheel.position.set(0.42, 1.36, 0.36); wheel.rotation.x = -1.0; body.add(wheel);
  cyl(body, 0.025, 0.36, m.dark, 0.42, 1.24, 0.46, -1.0);
  // Ersatzrad + Kanister hinten, Antenne, Plane zusammengerollt
  const spare = tire(); spare.rotation.y = Math.PI / 2; spare.position.set(0.35, 1.05, -2.05); body.add(spare);
  if (assets.jerrycan) { const j = assets.jerrycan.clone(true); j.scale.setScalar(1.15); j.rotation.y = Math.PI / 2; j.position.set(-0.45, 0.62, -2.06); body.add(j); }
  cyl(body, 0.006, 1.6, m.dark, -0.78, 1.95, -1.75);
  cyl(body, 0.09, 1.4, m.canvas, 0, 1.2, -1.82, 0, Math.PI / 2);
  // Raeder (drehen sich, vordere lenken)
  const wheels = [];
  for (const [x, z, front] of [[0.86, 1.32, true], [-0.86, 1.32, true], [0.86, -1.2, false], [-0.86, -1.2, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.42, z); root.add(pivot);
    const t = tire(); pivot.add(t);
    wheels.push({ pivot, tire: t, front });
  }
  root.traverse((o) => { if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });
  return { root, body, wheels, steeringWheel: wheel };
}

// ---------------------------------------------------------------- Darstellung
export class VehicleView {
  constructor(scene, id) {
    this.id = id;
    this.model = makeJeep();
    scene.add(this.model.root);
    this.scene = scene;
    this.s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 };
    this.target = null;
    this.spin = 0;
    this.steer = 0;
    this.seats = ['', '', '', ''];
    this.dead = false;
  }

  setTarget(t) { if (!this.target) Object.assign(this.s, t); this.target = t; }

  update(dt, local) {
    const s = this.s;
    if (local) Object.assign(s, local);
    else if (this.target) {
      const k = Math.min(1, dt * 10), t = this.target;
      s.x += (t.x - s.x) * k; s.y += (t.y - s.y) * k; s.z += (t.z - s.z) * k;
      const dy = Math.atan2(Math.sin(t.yaw - s.yaw), Math.cos(t.yaw - s.yaw));
      s.yaw += dy * k; s.pitch += (t.pitch - s.pitch) * k; s.roll += (t.roll - s.roll) * k; s.speed = t.speed;
      this.steer += (THREE.MathUtils.clamp(dy * 8, -0.5, 0.5) - this.steer) * Math.min(1, dt * 5);
    }
    const r = this.model.root;
    r.visible = !this.dead;
    r.position.set(s.x, s.y, s.z);
    r.rotation.set(0, s.yaw, 0);
    this.model.body.rotation.set(-s.pitch, 0, s.roll);
    this.spin += (s.speed * dt) / 0.42;
    for (const w of this.model.wheels) {
      w.pivot.rotation.set(0, w.front ? (local ? local.steer : this.steer) : 0, 0);
      w.tire.rotation.x = this.spin;
      w.pivot.position.y = 0.42;
    }
    this.model.steeringWheel.rotation.z = -(local ? local.steer : this.steer) * 2.5;
  }

  seatWorld(i, out = new THREE.Vector3()) {
    const [x, y, z] = C.VEHICLE.seats[i];
    this.model.root.updateMatrixWorld(true);
    return this.model.body.localToWorld(out.set(x, y, z));
  }

  dispose() { this.scene.remove(this.model.root); }
}

// ---------------------------------------------------------------- Fahrphysik (nur der Fahrer)
export function driveStep(v, input, dt, layout) {
  const V = C.VEHICLE;
  const fwd = Math.sign(v.speed);
  // Gas / Bremse / Rueckwaerts
  if (input.throttle > 0) v.speed += (v.speed < 0 ? V.brake : V.accel * (1 - Math.max(0, v.speed) / V.maxSpeed * 0.6)) * input.throttle * dt;
  else if (input.throttle < 0) v.speed -= (v.speed > 0.5 ? V.brake : V.accel * 0.6) * -input.throttle * dt;
  else v.speed -= fwd * Math.min(Math.abs(v.speed), V.drag * dt);
  if (input.handbrake) v.speed -= fwd * Math.min(Math.abs(v.speed), V.brake * 1.2 * dt);
  v.speed = THREE.MathUtils.clamp(v.speed, -V.maxReverse, V.maxSpeed);
  // Lenkung: bei Tempo weniger Einschlag
  const maxSteer = V.maxSteer * (1 - Math.min(0.6, Math.abs(v.speed) / V.maxSpeed * 0.6));
  v.steer += (input.steer * maxSteer - v.steer) * Math.min(1, dt * 6);
  v.yaw += (v.speed * Math.tan(v.steer) / V.wheelbase) * dt * (input.handbrake ? 1.5 : 1);
  const sx = Math.sin(v.yaw), sz = Math.cos(v.yaw);
  const nx = v.x + sx * v.speed * dt, nz = v.z + sz * v.speed * dt;
  // kein tiefes Wasser
  if (heightAt(nx, nz) < C.WATER_LEVEL - 0.5) { v.speed *= -0.2; return v; }
  // Kollision: zwei Kreise (vorne/hinten)
  let x = nx, z = nz, hit = 0;
  for (const off of [1.15, -1.1]) {
    const cx = x + sx * off, cz = z + sz * off;
    const [rx, rz] = resolveCircle(layout, cx, cz, 1.0, v.y + 0.45);
    hit = Math.max(hit, Math.hypot(rx - cx, rz - cz));
    x += rx - cx; z += rz - cz;
  }
  if (hit > 0.04) {
    if (Math.abs(v.speed) > 6) audio.play('land', Math.min(1, Math.abs(v.speed) / 15));
    v.speed *= hit > 0.25 ? -0.25 : 0.6;
  }
  v.x = x; v.z = z;
  // Gelaende unter den vier Raedern -> Hoehe, Nicken, Rollen
  const cx = Math.cos(v.yaw), cz = -Math.sin(v.yaw);   // lokal +X (links) in Welt
  const h = (lx, lz) => heightAt(v.x + cx * lx + sx * lz, v.z + cz * lx + sz * lz);
  const fl = h(0.86, 1.3), fr = h(-0.86, 1.3), bl = h(0.86, -1.2), br = h(-0.86, -1.2);
  const ty = (fl + fr + bl + br) / 4;
  v.y += (ty - v.y) * Math.min(1, dt * 12);
  v.pitch += (Math.atan2((fl + fr) / 2 - (bl + br) / 2, 2.5) - v.pitch) * Math.min(1, dt * 10);
  v.roll += (Math.atan2((fl + bl) / 2 - (fr + br) / 2, 1.72) - v.roll) * Math.min(1, dt * 10);
  return v;
}

// ---------------------------------------------------------------- Motorsound (Web Audio, synthetisch)
export class Engine {
  constructor() { this.ctx = null; }
  start() {
    if (this.ctx || !audio.enabled) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
    const g = ctx.createGain(); g.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g).connect(ctx.destination);
    o1.start(); o2.start();
    Object.assign(this, { ctx, o1, o2, f, g });
  }
  update(speed, throttle) {
    if (!this.ctx) return;
    const rpm = 0.25 + Math.min(1, Math.abs(speed) / 21) * 0.75 + Math.abs(throttle) * 0.12;
    const t = this.ctx.currentTime;
    this.o1.frequency.setTargetAtTime(38 + rpm * 85, t, 0.08);
    this.o2.frequency.setTargetAtTime(19 + rpm * 42, t, 0.08);
    this.f.frequency.setTargetAtTime(300 + rpm * 900, t, 0.1);
    this.g.gain.setTargetAtTime(audio.enabled ? 0.05 + rpm * 0.07 : 0, t, 0.1);
  }
  stop() {
    if (!this.ctx) return;
    this.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    const c = this.ctx; this.ctx = null;
    setTimeout(() => c.close(), 400);
  }
}
