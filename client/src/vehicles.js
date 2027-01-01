// Jeep: Modell (offener Militaer-Gelaendewagen), Fahrphysik fuer den Fahrer, Motorsound.
// Reifen und Benzinkanister sind echte Poly-Haven-Modelle (CC0), die Karosserie ist modelliert.
// Lokale Achsen: +Z vorne, +X links, Yaw wie bei den Gegnern (vorne = (sin yaw, cos yaw)).
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, resolveCircle } from '../../shared/world.js';
import { assets } from './assets.js';
import { audio } from './audio.js';
import { makeBike } from './bike.js';
import { mergeStaticParts } from './perfutil.js';
import { makeMG } from './turret.js';
import { addJeepDetails, addBoatDetails, mudMaterial, Particles } from './vehiclefx.js';

let FX = null;          // gemeinsamer Partikel-Pool (Staub, Rauch, Gischt)
export function updateVehicleFx(dt) { FX?.update(dt); }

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

export function makeJeep(id = 0) {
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
  for (const [x, y, z] of C.VEHICLE.seats.filter((_, i) => i !== C.MG_SEAT.jeep)) {   // Schuetze steht, kein Sitz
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
  const details = addJeepDetails(body, m, id);
  // Lack mit Schmutz unten (eigenes Material pro Jeep)
  const mud = mudMaterial(m.paint);
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material === m.paint) o.material = mud;
    o.castShadow = !o.material.transparent; o.receiveShadow = true;
  });
  return { root, body, wheels, steeringWheel: wheel, mud, ...details };
}


// ---------------------------------------------------------------- Boot (Schlauchboot / RIB)
// Rumpf aus Querschnitten "gelofted", Schlauchwulst als Rohr entlang der Bordkante.
function halfWidth(z) {      // Bordbreite (halbe) entlang der Laenge, z von -2.7 (Heck) bis 2.95 (Bug)
  if (z < 1.0) return 1.05 + 0.05 * Math.cos(((z + 2.7) / 3.7) * Math.PI);
  const t = (z - 1.0) / 1.95;
  return Math.max(0.02, 1.0 * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.15 * t));
}
function hullGeometry() {
  const zs = [];
  for (let i = 0; i <= 26; i++) zs.push(-2.7 + (i / 26) * 5.65);
  const ring = (z) => {
    const w = halfWidth(z), bow = THREE.MathUtils.smoothstep(z, 1.2, 2.95);
    const keel = -0.42 + bow * 0.3, chine = -0.18 + bow * 0.2;
    return [[-w, 0.32], [-w * 0.86, chine], [0, keel], [w * 0.86, chine], [w, 0.32]];
  };
  const pos = [], idx = [];
  zs.forEach((z) => ring(z).forEach(([x, y]) => pos.push(x, y, z)));
  const n = 5;
  for (let i = 0; i < zs.length - 1; i++) for (let k = 0; k < n - 1; k++) {
    const a = i * n + k, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // Heckspiegel
  const base = 0;
  idx.push(base + 0, base + 1, base + 4, base + 1, base + 3, base + 4, base + 1, base + 2, base + 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Unterwasserschiff dunkelrot (Antifouling), darueber grau
  const col = [];
  for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1]; if (y < -0.05) col.push(0.34, 0.12, 0.1); else col.push(1, 1, 1); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function makeBoat() {
  const m = mats();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x4b5358, roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide, vertexColors: true });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.75 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.9 });
  body.add(new THREE.Mesh(hullGeometry(), hullMat));
  // Deck
  const deckShape = new THREE.Shape();
  for (let i = 0; i <= 20; i++) { const z = -2.65 + (i / 20) * 5.4; const w = halfWidth(z) * 0.92; i ? deckShape.lineTo(w, z) : deckShape.moveTo(w, z); }
  for (let i = 20; i >= 0; i--) { const z = -2.65 + (i / 20) * 5.4; deckShape.lineTo(-halfWidth(z) * 0.92, z); }
  deckMat.side = THREE.DoubleSide;
  const deck = new THREE.Mesh(new THREE.ShapeGeometry(deckShape).rotateX(Math.PI / 2), deckMat);   // Form-y -> +z (Bug vorne)
  deck.position.y = 0.12; body.add(deck);
  // Schlauchwulst rundherum (offen am Heck)
  const pts = [];
  for (let i = 0; i <= 30; i++) { const z = -2.75 + (i / 30) * 5.7; pts.push(new THREE.Vector3(halfWidth(z) * 1.02 + 0.02, 0.42, z)); }
  for (let i = 30; i >= 0; i--) { const z = -2.75 + (i / 30) * 5.7; pts.push(new THREE.Vector3(-(halfWidth(z) * 1.02 + 0.02), 0.42, z)); }
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.23, 10, false), rubber);
  body.add(tube);
  for (const sx of [-1, 1]) {                        // Endkappen am Heck
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), rubber);
    cap.position.set(sx * (halfWidth(-2.75) * 1.02 + 0.02), 0.42, -2.75); body.add(cap);
  }
  // Steuerkonsole mit Scheibe, Lenkrad, Sitze
  box(body, 0.75, 0.75, 0.6, m.paint, 0.05, 0.5, -0.55);
  const ws = box(body, 0.78, 0.38, 0.02, m.glass, 0.05, 1.05, -0.3); ws.rotation.x = -0.35;
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 18), m.dark);
  wheel.position.set(0.3, 0.92, -0.86); wheel.rotation.x = -0.7; body.add(wheel);
  for (const [x, y, z] of C.BOAT.seats.filter((_, i) => i !== C.MG_SEAT.boat)) {
    box(body, 0.46, 0.32, 0.44, m.seat, x, y - 0.2, z);
    if (z < 0) box(body, 0.46, 0.4, 0.08, m.seat, x, y + 0.16, z - 0.24);
  }
  // Aussenborder
  const motor = new THREE.Group(); motor.position.set(0, 0.35, -2.9); body.add(motor);
  box(motor, 0.42, 0.55, 0.5, m.dark, 0, 0.35, -0.05);
  box(motor, 0.44, 0.06, 0.52, m.paint, 0, 0.6, -0.05);
  cyl(motor, 0.06, 0.9, m.dark, 0, -0.25, -0.1);
  const prop = box(motor, 0.36, 0.05, 0.05, m.steel, 0, -0.65, -0.12);
  // Antenne + Reling vorne
  cyl(body, 0.008, 1.5, m.dark, -0.3, 1.5, -0.6);
  cyl(body, 0.02, 1.1, m.steel, 0, 0.85, 2.0, 0, Math.PI / 2);
  const details = addBoatDetails(body, m, halfWidth);
  const searchPos = new THREE.Object3D(); searchPos.position.set(0, 1.95, -1.4); body.add(searchPos);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; } });
  return { root, body, wheels: [], steeringWheel: wheel, prop, motor, headlightPos: searchPos, ...details };
}

/** Wellenhoehe (passt grob zum Wasser-Shader). */
export function waveAt(x, z, t) {
  return Math.sin(x * 0.35 + t * 1.3) * Math.cos(z * 0.3 - t * 1.1) * 0.09 + Math.sin((x + z) * 0.9 + t * 2.0) * 0.03;
}

/** Bootsphysik (nur der Fahrer): Schub entlang des Bugs, seitliches Driften, Auflaufen am Strand. */
export function boatStep(v, input, dt, t) {
  const B = C.BOAT;
  v.vx ??= 0; v.vz ??= 0;
  const motors = 2 - ((v.flat || 0) & 1) - (((v.flat || 0) >> 1) & 1);
  const thrust = motors === 2 ? 1 : motors === 1 ? 0.55 : 0.06;
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  let fwd = v.vx * fx + v.vz * fz;
  const side = v.vx * fz - v.vz * fx;
  // Schub / Rueckwaerts
  if (input.throttle > 0) fwd += B.accel * thrust * input.throttle * (1 - Math.max(0, fwd) / (B.maxSpeed * (motors === 2 ? 1 : 0.62))) * dt;
  else if (input.throttle < 0) fwd += B.accel * thrust * 0.55 * input.throttle * dt;
  fwd -= fwd * B.drag * dt * (input.handbrake ? 4 : 1);
  fwd = THREE.MathUtils.clamp(fwd, -B.maxReverse, B.maxSpeed);
  // seitliches Gleiten wird langsam vom Wasser abgebremst -> Driften in Kurven
  const sideNew = side * Math.max(0, 1 - dt * 1.7);
  // Ruder: wirkt erst mit Fahrt, rueckwaerts umgekehrt
  const rudder = Math.min(1, Math.abs(fwd) / 4 + 0.15) * Math.sign(fwd || 1);
  v.steer += (input.steer * 0.5 - v.steer) * Math.min(1, dt * 5);
  v.yaw += v.steer * B.turn * rudder * dt * 2;
  const nfx = Math.sin(v.yaw), nfz = Math.cos(v.yaw);
  v.vx = nfx * fwd + nfz * sideNew;
  v.vz = nfz * fwd - nfx * sideNew;
  let nx = v.x + v.vx * dt, nz = v.z + v.vz * dt;
  // Strand / Untiefe: nicht an Land fahren; aeusserer Rand vor dem Gebirge
  const shallow = (x, z) => heightAt(x, z) > C.WATER_LEVEL - 0.55;
  if (shallow(nx + nfx * 2.6, nz + nfz * 2.6) || shallow(nx, nz) || Math.hypot(nx, nz) > C.ISLAND_RADIUS + 75) {
    if (Math.abs(fwd) > 4) audio.play('land', Math.min(0.8, Math.abs(fwd) / 15));
    v.vx *= -0.25; v.vz *= -0.25;
    nx = v.x; nz = v.z;
  }
  v.x = nx; v.z = nz;
  v.speed = v.vx * nfx + v.vz * nfz;
  // Schwimmen: Wellen + Bug hebt sich bei Tempo + in die Kurve legen
  const w0 = waveAt(v.x + nfx * 1.8, v.z + nfz * 1.8, t), w1 = waveAt(v.x - nfx * 1.8, v.z - nfz * 1.8, t);
  const wl = waveAt(v.x + nfz * 0.9, v.z - nfx * 0.9, t), wr = waveAt(v.x - nfz * 0.9, v.z + nfx * 0.9, t);
  const plane = THREE.MathUtils.clamp(v.speed / B.maxSpeed, 0, 1);
  // Auftrieb als gedaempfte Feder -> bei Tempo springt das Boot ueber Wellen und klatscht auf
  v.vy ??= 0;
  const target = C.WATER_LEVEL + (w0 + w1) / 2 + 0.02 + plane * 0.14;
  if (v.y > target + 0.08) v.vy -= 9.81 * dt;                       // in der Luft
  else v.vy += ((target - v.y) * 55 - v.vy * 6) * dt;              // im Wasser
  const before = v.vy;
  v.y += v.vy * dt;
  if (v.y < target - 0.05 && before < -2.2) { v.slam = true; v.vy *= 0.3; }
  // Gleitfahrt: zuerst hebt sich der Bug ("Buckel"), bei voller Fahrt liegt das Boot flacher
  const hump = Math.sin(Math.min(1, Math.abs(v.speed) / 11) * Math.PI) * 0.15 + plane * 0.04;
  // Wellen kippen das Boot staerker, je schneller es faehrt
  const waveTilt = Math.atan2(w0 - w1, 3.6) * (1 + plane * 2.5);
  v.pitch += (waveTilt + hump - v.vy * 0.015 - v.pitch) * Math.min(1, dt * 4);
  v.roll += (Math.atan2(wl - wr, 1.8) - v.steer * plane * 0.35 - v.roll) * Math.min(1, dt * 4);
  return v;
}

const WAKE_GEO = new THREE.CircleGeometry(0.9, 12);

// ---------------------------------------------------------------- Darstellung
export class VehicleView {
  static night = 0;
  constructor(scene, id, type = 'jeep') {
    this.id = id;
    this.type = type;
    this.T = C.vehicleType(type);
    this.model = type === 'boat' ? makeBoat() : type === 'bike' ? makeBike(mats(), id) : makeJeep(id);
    this.wheelR = this.model.wheelR || 0.42;
    // Bordgeschuetz
    if (C.MG_MOUNT[type]) {
      this.mg = makeMG(type === 'jeep');
      this.mg.root.position.set(...C.MG_MOUNT[type]);
      this.model.body.add(this.mg.root);
    }
    // Einzelteile pro Material verschmelzen (bewegliche Teile bleiben einzeln) -> ~10x weniger Zeichenaufrufe
    const keep = [];
    const collect = (v, d = 0) => {
      if (!v || d > 4) return;
      if (v.isObject3D) { keep.push(v); return; }
      if (Array.isArray(v)) v.forEach((x) => collect(x, d + 1));
      else if (typeof v === 'object' && !v.isMaterial && !v.isVector3) Object.values(v).forEach((x) => collect(x, d + 1));
    };
    collect(this.model); collect(this.mg);
    mergeStaticParts(this.model.root, keep.filter((o) => o !== this.model.root));
    FX ||= new Particles(scene);
    this.prevSpeed = 0; this.accel = 0; this.bounce = 0; this.bounceV = 0;
    this.fxT = 0; this.input = null;
    this.wheelY = [0.42, 0.42, 0.42, 0.42];
    this.wake = [];
    this.wakeT = 0;
    scene.add(this.model.root);
    this.scene = scene;
    this.s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 };
    this.target = null;
    this.spin = 0;
    this.steer = 0;
    this.seats = this.T.seats.map(() => '');
    this.flat = 0;                       // Bitmaske: kaputte Reifen bzw. Motoren
    this.dead = false;
  }

  /** MG ausrichten: Blickrichtung des Schuetzen (Welt-Gierwinkel wie player.yaw) und Neigung */
  aimMG(yaw, pitch, dt) {
    if (!this.mg) return;
    let ly = yaw + Math.PI - this.s.yaw;
    ly = Math.atan2(Math.sin(ly), Math.cos(ly));
    if (this.type === 'boat') ly = THREE.MathUtils.clamp(ly, -1.9, 1.9);   // nicht ins eigene Boot
    const cur = this.mg.root.rotation.y, d = Math.atan2(Math.sin(ly - cur), Math.cos(ly - cur));
    this.mg.root.rotation.y = cur + d * Math.min(1, dt * 14);
    this.mg.pitch.rotation.x += (-THREE.MathUtils.clamp(pitch, -0.35, 0.65) - this.mg.pitch.rotation.x) * Math.min(1, dt * 14);
  }

  /** Wo der Schuetze steht (Fuesse, Welt): hinter dem MG, dreht mit */
  gunnerFeet() {
    const [up, back] = C.MG_STAND[this.type];
    this.model.root.updateMatrixWorld(true);
    const w = this.mg.root.localToWorld(new THREE.Vector3(0, up, -back));
    if (this.type !== 'jeep') return w;
    // im Jeep: auf der Ladeflaeche bleiben
    const l = this.model.body.worldToLocal(w);
    l.x = THREE.MathUtils.clamp(l.x, -0.5, 0.5); l.z = THREE.MathUtils.clamp(l.z, -1.65, -0.15);
    return this.model.body.localToWorld(l);
  }

  /** Strahl gegen den Karosserie-Kasten (nur Gierwinkel), Rueckgabe Abstand oder Infinity */
  rayBody(o, d, maxT) {
    const s = this.s, T = this.T, c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const [y0, y1] = this.type === 'boat' ? [-0.3, 0.9] : this.type === 'bike' ? [0.3, 1.15] : [0.35, 1.7];
    // in lokale Koordinaten (x seitlich, z vorne)
    const rx = o.x - s.x, rz = o.z - s.z;
    const ox = rx * c - rz * sn, oz = rx * sn + rz * c, oy = o.y - s.y;
    const dx = d.x * c - d.z * sn, dz = d.x * sn + d.z * c, dy = d.y;
    let t0 = 0, t1 = maxT;
    for (const [p, q, lo, hi] of [[ox, dx, -T.halfW, T.halfW], [oz, dz, -T.halfL, T.halfL], [oy, dy, y0, y1]]) {
      if (Math.abs(q) < 1e-8) { if (p < lo || p > hi) return Infinity; continue; }
      let a = (lo - p) / q, b = (hi - p) / q;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
    return t0 > 0 ? t0 : Infinity;
  }

  /** Wrack: verkohlt (eigene, dunkle Materialien), Boote sinken */
  setWreck() {
    if (this.wrecked) return;
    this.wrecked = true;
    this.model.root.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      m.material = m.material.clone();
      m.material.color?.multiplyScalar(0.12);
      if (m.material.emissive) m.material.emissiveIntensity = 0;
      m.material.roughness = 1; m.material.metalness = 0.2;
    });
  }

  /** Rauch und Feuer bei starkem Schaden */
  updateDamageFx(dt) {
    if (!FX || this.hp === undefined) return;
    const k = this.dead ? 0 : this.hp / this.T.hp;
    const burning = this.dead || k < 0.25, smoking = k < 0.55;
    if (!smoking) return;
    this.dmgT = (this.dmgT || 0) - dt;
    if (this.dmgT > 0) return;
    this.dmgT = burning ? 0.05 : 0.12;
    const s = this.s, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const front = this.type === 'boat' ? -2.4 : this.type === 'bike' ? 0.1 : 1.2;   // Motor
    const p = new THREE.Vector3(s.x + fx * front + (Math.random() - 0.5) * 0.4, s.y + (this.type === 'boat' ? 0.9 : 1.2), s.z + fz * front + (Math.random() - 0.5) * 0.4);
    FX.spawn(p, new THREE.Vector3((Math.random() - 0.5) * 0.5, 1.4 + Math.random(), (Math.random() - 0.5) * 0.5),
      { size: 0.5, grow: 5, life: 2.6, color: burning ? 0x1c1c1c : 0x777777, opacity: burning ? 0.55 : 0.35, drag: 0.5 });
    if (burning && (!this.dead || (this.deadT || 0) < 25)) {
      FX.spawn(p.clone().add(new THREE.Vector3(0, -0.3, 0)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.8, (Math.random() - 0.5) * 0.4),
        { size: 0.35, grow: 1.2, life: 0.5, color: Math.random() < 0.5 ? 0xff7a1c : 0xffc040, opacity: 0.85, drag: 0.5 });
    }
  }

  /** Trefferzonen fuer Schuesse: Reifen bzw. Aussenborder (Weltposition + Radius) */
  hitTargets() {
    this.model.root.updateMatrixWorld(true);
    if (this.type === 'boat') {
      return [this.model.motor, this.model.motor2].map((m, k) => m && ({ k, r: 0.42, pos: m.localToWorld(new THREE.Vector3(0, 0.3, 0)) })).filter(Boolean);
    }
    return this.model.wheels.map((w, k) => ({ k, r: this.wheelR + 0.04, pos: w.pivot.getWorldPosition(new THREE.Vector3()) }));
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
    if (this.dead) { this.setWreck(); this.deadT = (this.deadT || 0) + dt; }
    r.visible = !(this.dead && this.type === 'boat' && this.deadT > 12);
    this.updateDamageFx(dt);
    r.position.set(s.x, s.y, s.z);
    r.rotation.set(0, s.yaw, 0);
    // Traegheit: Nicken beim Gasgeben/Bremsen, Neigen in Kurven, Nachfedern
    const acc = (s.speed - this.prevSpeed) / Math.max(dt, 1e-3);
    this.prevSpeed = s.speed;
    this.accel += (THREE.MathUtils.clamp(acc, -25, 25) - this.accel) * Math.min(1, dt * 6);
    const steerNow = local ? local.steer : this.steer;
    const lat = s.speed * s.speed * Math.tan(steerNow) / this.T.wheelbase;     // Querbeschleunigung
    this.bounceV += (-this.bounce * 140 - this.bounceV * 9) * dt;
    this.bounce += this.bounceV * dt;
    if (local?.landed) { this.bounceV -= local.landed; local.landed = 0; }
    const isJeep = this.type !== 'boat';
    if (this.type === 'bike') {
      this.model.body.rotation.set(-s.pitch + this.accel * 0.004, 0, s.roll);   // roll = Schraeglage
      this.model.body.position.y = this.bounce * 0.6;
    } else if (isJeep) {
      this.model.body.rotation.set(-s.pitch + this.accel * 0.006, 0, s.roll - THREE.MathUtils.clamp(lat, -14, 14) * 0.006);
      this.model.body.position.y = this.bounce;
      if (this.model.mud) this.model.mud.userData.uRootY.value = s.y;
    } else this.model.body.rotation.set(-s.pitch, 0, s.roll);
    this.spin += (s.speed * dt) / this.wheelR;
    // Raeder folgen einzeln dem Gelaende (Federweg begrenzt)
    const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
    this.model.wheels.forEach((w, i) => {
      w.pivot.rotation.set(0, w.front ? steerNow : 0, 0);
      w.tire.rotation.x = this.spin;
      const lx = w.pivot.position.x, lz = w.pivot.position.z;
      const wx = s.x + lx * cy + lz * sy, wz = s.z - lx * sy + lz * cy;
      const R0 = this.wheelR;
      const isFlat = (this.flat >> i) & 1;
      const target = THREE.MathUtils.clamp(heightAt(wx, wz) - s.y + R0 - (local?.air ? 0.12 : 0) - (isFlat ? 0.13 : 0), R0 - 0.3, R0 + 0.2);
      w.tire.rotation.z = isFlat ? Math.sin(this.spin * 1.3) * 0.05 : 0;          // platter Reifen eiert
      w.tire.scale.y = isFlat ? 0.86 : 1;
      this.wheelY[i] += (target - this.wheelY[i]) * Math.min(1, dt * 18);
      w.pivot.position.y = this.wheelY[i];
    });
    if (isJeep) this.updateJeepFx(dt, local);
    if (this.model.steerAxis === 'y') this.model.steeringWheel.rotation.y = steerNow;
    else this.model.steeringWheel.rotation.z = -(local ? local.steer : this.steer) * 2.5;
    if (this.type === 'boat') this.updateBoat(dt, local);
    if (this.dead && this.type === 'boat') this.model.body.position.y -= Math.min(2.5, this.deadT * 0.2);   // Wrack sinkt
  }

  updateJeepFx(dt, local) {
    const s = this.s, M = this.model, night = VehicleView.night;
    const braking = local ? (local.braking || false) : this.accel < -6 && Math.abs(s.speed) > 1;
    M.lights.head.emissiveIntensity = 0.3 + night * 3.2;
    M.lights.brake.emissiveIntensity = braking ? 2.4 : 0.15 + night * 0.6;
    M.lights.reverse.emissiveIntensity = s.speed < -0.5 ? 1.8 : 0;
    if (this.dead || !FX) return;
    this.fxT -= dt;
    if (this.fxT > 0) return;
    this.fxT = 0.045;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), lx = Math.cos(s.yaw), lz = -Math.sin(s.yaw);
    const sp = Math.abs(s.speed);
    // Staub hinter den Hinterraedern (am Strand heller, sonst erdig)
    if (sp > 3 && !(local?.air)) {
      for (const side of [-1, 1]) {
        if (Math.random() > 0.35 + sp / 40) continue;
        const px = s.x - fx * 1.3 + lx * side * 0.85, pz = s.z - fz * 1.3 + lz * side * 0.85;
        const sand = Math.hypot(px, pz) > C.ISLAND_RADIUS - 10;
        FX.spawn(new THREE.Vector3(px, heightAt(px, pz) + 0.25, pz),
          new THREE.Vector3(-fx * sp * 0.25 + (Math.random() - 0.5), 0.6 + Math.random() * 0.8, -fz * sp * 0.25 + (Math.random() - 0.5)),
          { size: 0.7, grow: 3 + sp * 0.12, life: 1.4 + Math.random(), color: sand ? 0xd8c8a0 : 0x9a8a6a, opacity: Math.min(0.42, 0.12 + sp * 0.018), drag: 1.8 });
      }
    }
    // Auspuffrauch (mehr bei Gas)
    if (s.speed !== 0 || this.seats?.[0]) {
      const ex = M.exhaust.getWorldPosition(new THREE.Vector3());
      if (Math.random() < 0.35 + (local ? Math.abs(local.throttle || 0) * 0.5 : 0.1)) {
        FX.spawn(ex, new THREE.Vector3(-fx * 0.6 + (Math.random() - 0.5) * 0.3, 0.35, -fz * 0.6), { size: 0.18, grow: 4, life: 1.1, color: 0x6a6a6a, opacity: 0.25, drag: 1 });
      }
    }
  }

  updateBoat(dt, local) {
    const s = this.s, t = performance.now() / 1000;
    if (!local) {
      // fremde / leere Boote schaukeln auf den Wellen
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      const w0 = waveAt(s.x + fx * 1.8, s.z + fz * 1.8, t), w1 = waveAt(s.x - fx * 1.8, s.z - fz * 1.8, t);
      this.model.body.position.y = (w0 + w1) / 2;
      this.model.body.rotation.x = -(Math.atan2(w0 - w1, 3.6) + s.pitch);
    } else this.model.body.position.y = 0;
    const motorsDead = (this.flat & 1) + ((this.flat >> 1) & 1);
    if (this.model.prop && motorsDead < 2) this.model.prop.rotation.z += s.speed * dt * 3;
    // kaputter Aussenborder qualmt
    if (FX && this.flat & 3 && !this.dead && Math.random() < dt * 6) {
      for (const [k, m] of [[0, this.model.motor], [1, this.model.motor2]]) {
        if (!m || !((this.flat >> k) & 1)) continue;
        FX.spawn(m.localToWorld(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.2, (Math.random() - 0.5) * 0.4), { size: 0.3, grow: 4, life: 2, color: 0x2a2a2a, opacity: 0.45, drag: 0.6 });
      }
    }
    if (this.model.nav) {
      const n = VehicleView.night;
      this.model.nav.red.emissiveIntensity = 0.2 + n * 3; this.model.nav.green.emissiveIntensity = 0.2 + n * 3; this.model.nav.top.emissiveIntensity = 0.1 + n * 3;
    }
    // Gischt am Bug (seitlich weggespritzt), staerker bei Tempo und beim Aufklatschen
    const sp = Math.abs(s.speed);
    if (FX && !this.dead && (sp > 5 || local?.slam)) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), lx = Math.cos(s.yaw), lz = -Math.sin(s.yaw);
      const n = local?.slam ? 10 : sp > 11 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const p = new THREE.Vector3(s.x + fx * 1.5 + lx * side * 0.95, C.WATER_LEVEL + 0.15, s.z + fz * 1.5 + lz * side * 0.95);
        FX.spawn(p, new THREE.Vector3(lx * side * (1.5 + sp * 0.15) - fx * 0.5, 1.5 + Math.random() * (local?.slam ? 3 : 1.5), lz * side * (1.5 + sp * 0.15) - fz * 0.5),
          { size: 0.35, grow: 2.5, life: 0.8, color: 0xf2f6f8, opacity: 0.6, gravity: 7, drag: 0.6 });
      }
      if (local?.slam) { audio.play('land', 0.25, 0.2); local.slam = false; }
    }
    if (this.model.motor) this.model.motor.rotation.y = -(local ? local.steer : this.steer) * 0.8;
    // Kielwasser / Gischt
    this.wakeT -= dt;
    if (Math.abs(s.speed) > 2.5 && this.wakeT <= 0 && !this.dead) {
      this.wakeT = 0.06;
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      const foam = new THREE.Mesh(WAKE_GEO, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
      foam.position.set(s.x - fx * 3.1, C.WATER_LEVEL + 0.03, s.z - fz * 3.1);
      foam.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
      foam.userData = { t: 0, life: 1.6, grow: 1.5 + Math.abs(s.speed) * 0.08 };
      this.scene.add(foam);
      this.wake.push(foam);
    }
    for (let i = this.wake.length - 1; i >= 0; i--) {
      const f = this.wake[i], u = f.userData;
      u.t += dt;
      const k = u.t / u.life;
      f.scale.setScalar(0.6 + k * u.grow);
      f.material.opacity = 0.55 * (1 - k);
      if (k >= 1) { this.scene.remove(f); f.material.dispose(); this.wake.splice(i, 1); }
    }
  }

  seatWorld(i, out = new THREE.Vector3()) {
    const [x, y, z] = this.T.seats[i];
    this.model.root.updateMatrixWorld(true);
    return this.model.body.localToWorld(out.set(x, y, z));
  }

  dispose() { this.scene.remove(this.model.root); for (const f of this.wake) this.scene.remove(f); this.wake = []; }
}

// ---------------------------------------------------------------- Fahrphysik (nur der Fahrer)
export function driveStep(v, input, dt, layout, V = C.VEHICLE) {
  const bike = V === C.BIKE;
  // platte Reifen: langsamer, zieht zur Seite (Jeep) bzw. eiert (Motorrad)
  const F = v.flat || 0, bit = (k) => (F >> k) & 1;
  const nFlat = bit(0) + bit(1) + bit(2) + bit(3);
  const speedK = bike ? (bit(0) || bit(1) ? 0.42 : 1) : 1 - 0.17 * nFlat;
  const pull = bike ? (bit(0) ? Math.sin(performance.now() / 110) * 0.12 : 0) : (bit(0) + bit(2) - bit(1) - bit(3)) * 0.1;
  V = { ...V, maxSpeed: V.maxSpeed * speedK, accel: V.accel * (1 - 0.1 * nFlat) };
  v.vx ??= Math.sin(v.yaw) * v.speed; v.vz ??= Math.cos(v.yaw) * v.speed; v.vy ??= 0;
  let fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  const lx = Math.cos(v.yaw), lz = -Math.sin(v.yaw);           // lokal +X (links)
  let fwd = v.vx * fx + v.vz * fz, lat = v.vx * lx + v.vz * lz;
  const grounded = !v.air;
  // Antrieb / Bremse (nur mit Bodenkontakt)
  v.braking = false;
  if (grounded) {
    if (input.throttle > 0) {
      if (fwd < -0.3) { fwd += V.brake * input.throttle * dt; v.braking = true; }
      else fwd += V.accel * input.throttle * (1 - Math.max(0, fwd) / V.maxSpeed * 0.7) * dt;
    } else if (input.throttle < 0) {
      if (fwd > 0.3) { fwd -= V.brake * -input.throttle * dt; v.braking = true; }
      else fwd -= V.accel * 0.6 * -input.throttle * dt;
    } else fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), V.drag * dt);
    if (input.handbrake) { fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), V.brake * 0.6 * dt); v.braking = true; }
    // Hangabtrieb: bergauf langsamer, bergab schneller
    fwd -= 9.81 * Math.sin(v.pitch) * 0.75 * dt;
    // Seitenhaftung: normal fest, mit Handbremse rutscht das Heck (Driften)
    const grip = input.handbrake ? (bike ? 2.5 : 1.4) : bike ? 12 : 9;
    lat *= Math.exp(-grip * dt);
  }
  fwd = THREE.MathUtils.clamp(fwd, -V.maxReverse, V.maxSpeed);
  // Lenkung: bei Tempo weniger Einschlag; in der Luft keine Wirkung
  const maxSteer = V.maxSteer * (1 - Math.min(0.6, Math.abs(fwd) / V.maxSpeed * 0.6));
  v.steer += (input.steer * maxSteer + (Math.abs(fwd) > 1 ? pull : 0) - v.steer) * Math.min(1, dt * 6);
  if (grounded) v.yaw += (fwd * Math.tan(v.steer) / V.wheelbase) * dt * (input.handbrake ? 1.6 : 1);
  fx = Math.sin(v.yaw); fz = Math.cos(v.yaw);
  const nlx = Math.cos(v.yaw), nlz = -Math.sin(v.yaw);
  v.vx = fx * fwd + nlx * lat; v.vz = fz * fwd + nlz * lat;
  v.skid = grounded ? Math.min(1, Math.abs(lat) / 6) : 0;
  const nx = v.x + v.vx * dt, nz = v.z + v.vz * dt;
  if (heightAt(nx, nz) < C.WATER_LEVEL - 0.5) { v.vx *= -0.2; v.vz *= -0.2; v.speed = 0; return v; }
  // Kollision: zwei Kreise (vorne/hinten)
  let x = nx, z = nz, hit = 0;
  for (const off of bike ? [0.55, -0.55] : [1.15, -1.1]) {
    const cx = x + fx * off, cz = z + fz * off;
    const [rx, rz] = resolveCircle(layout, cx, cz, bike ? 0.45 : 1.0, v.y + 0.45);
    hit = Math.max(hit, Math.hypot(rx - cx, rz - cz));
    x += rx - cx; z += rz - cz;
  }
  if (hit > 0.04) {
    if (Math.hypot(v.vx, v.vz) > 6) audio.play('land', Math.min(1, Math.hypot(v.vx, v.vz) / 15));
    const k = hit > 0.25 ? -0.25 : 0.6;
    v.vx *= k; v.vz *= k;
    v.landed = (v.landed || 0) + 0.6;
  }
  v.x = x; v.z = z;
  v.speed = v.vx * fx + v.vz * fz;
  // Gelaende unter den Raedern -> Hoehe, Nicken, Rollen; ueber Kuppen hebt er ab
  const h = (llx, llz) => heightAt(v.x + nlx * llx + fx * llz, v.z + nlz * llx + fz * llz);
  const wx = bike ? 0 : 0.86, wf = bike ? 0.72 : 1.3, wb = bike ? -0.72 : -1.2;
  const sink = (k) => (bit(k) ? 0.12 : 0);
  const fl = h(wx, wf) - sink(0), fr = h(-wx, wf) - sink(bike ? 0 : 1), bl = h(wx, wb) - sink(bike ? 1 : 2), br = h(-wx, wb) - sink(bike ? 1 : 3);
  const ground = (fl + fr + bl + br) / 4;
  if (!v.air) {
    const vyTerrain = (ground - v.y) / Math.max(dt, 1e-3);
    // Kuppe: Boden faellt schneller weg als die Schwerkraft zieht -> Sprung
    if (vyTerrain < v.vy - 9.81 * dt * 2.2 && Math.abs(v.speed) > 9) v.air = true;
    else { v.vy = vyTerrain; v.y = ground; }
  }
  if (v.air) {
    v.vy -= 9.81 * dt;
    v.y += v.vy * dt;
    if (v.y <= ground) {
      if (v.vy < -3) { audio.play('land', Math.min(0.9, -v.vy / 10)); v.landed = (v.landed || 0) + Math.min(2.5, -v.vy * 0.35); }
      v.y = ground; v.vy = 0; v.air = false;
    }
  }
  const k2 = Math.min(1, dt * (v.air ? 2 : 10));
  v.pitch += (Math.atan2((fl + fr) / 2 - (bl + br) / 2, wf - wb) - v.pitch) * k2;
  if (bike) {
    // Schraeglage: in die Kurve legen (Fliehkraft gegen Schwerkraft), im Stand leicht auf den Seitenstaender
    const latA = v.speed * v.speed * Math.tan(v.steer) / V.wheelbase;
    const lean = Math.abs(v.speed) < 0.8 && !input.throttle ? 0.12 : THREE.MathUtils.clamp(Math.atan2(latA, 9.81), -0.75, 0.75);
    v.roll += (lean - v.roll) * Math.min(1, dt * 5);
  } else v.roll += (Math.atan2((fl + bl) / 2 - (fr + br) / 2, 1.72) - v.roll) * k2;
  v.throttle = input.throttle;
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
    // Reifenquietschen: gefiltertes Rauschen, Lautstaerke nach Rutschen
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1500; nf.Q.value = 3;
    const skidG = ctx.createGain(); skidG.gain.value = 0;
    ns.connect(nf).connect(skidG).connect(ctx.destination); ns.start();
    Object.assign(this, { ctx, o1, o2, f, g, skidG });
  }
  update(speed, throttle, type = 'jeep', skid = 0) {
    const boat = type === 'boat' || type === true, bike = type === 'bike';
    if (!this.ctx) return;
    this.skidG.gain.setTargetAtTime(audio.enabled && !boat ? Math.max(0, skid - 0.25) * 0.12 * Math.min(1, Math.abs(speed) / 6) : 0, this.ctx.currentTime, 0.05);
    const rpm = 0.25 + Math.min(1, Math.abs(speed) / (boat ? 17 : bike ? 26 : 21)) * 0.75 + Math.abs(throttle) * 0.12;
    const t = this.ctx.currentTime;
    const k = boat ? 1.7 : bike ? 1.55 : 1;                    // Aussenborder dreht hoeher
    this.o1.frequency.setTargetAtTime((38 + rpm * 85) * k, t, 0.08);
    this.o2.frequency.setTargetAtTime((19 + rpm * 42) * k, t, 0.08);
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
