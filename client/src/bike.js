// Militaer-Motorrad (Enduro): Fahrer + Sozius. Lokal: +Z vorne, +X links, Boden y = 0.
import * as THREE from 'three';
import * as C from '../../shared/config.js';

const R = 0.34;                       // Radradius

const box = (g, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
const cyl = (g, r, h, mat, x, y, z, rx = 0, rz = 0, seg = 12) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); g.add(m); return m;
};
/** Rohr von a nach b */
function tube(g, a, b, r, mat) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(Bv), 8), mat);
  m.position.copy(A).add(Bv).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), Bv.clone().sub(A).normalize());
  g.add(m);
  return m;
}

function wheel(m) {
  const g = new THREE.Group();
  const rubber = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95 });
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(R - 0.06, 0.065, 10, 28), rubber);
  tyre.rotation.y = Math.PI / 2; g.add(tyre);
  // Stollen
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const k = box(g, 0.1, 0.03, 0.045, rubber, 0, Math.cos(a) * (R - 0.005), Math.sin(a) * (R - 0.005));
    k.rotation.x = -a;
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.12, 0.014, 6, 24), m.steel); rim.rotation.y = Math.PI / 2; g.add(rim);
  cyl(g, 0.045, 0.14, m.steel, 0, 0, 0, 0, Math.PI / 2, 10);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, sx = i % 2 ? 0.035 : -0.035;
    tube(g, [sx, 0, 0], [0, Math.cos(a) * (R - 0.13), Math.sin(a) * (R - 0.13)], 0.004, m.steel);
  }
  return g;
}

export function makeBike(m, id = 0) {
  const root = new THREE.Group();
  const body = new THREE.Group();          // neigt sich in Kurven (inkl. Fahrer)
  root.add(body);
  const frameMat = m.paint;
  const lights = {
    head: new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff0c8, emissiveIntensity: 0.3, roughness: 0.15 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff1010, emissiveIntensity: 0.15, roughness: 0.3 }),
    reverse: new THREE.MeshStandardMaterial({ color: 0x222222 }),
  };
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 1, roughness: 0.2 });

  // Raeder
  const wheels = [];
  for (const [z, front] of [[0.72, true], [-0.72, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(0, R, z); body.add(pivot);
    const t = wheel(m); pivot.add(t);
    wheels.push({ pivot, tire: t, front });
  }
  // Rahmen (Rohre), Motorblock, Tank, Sitzbank
  tube(body, [0, 1.0, 0.55], [0, 0.48, 0.05], 0.03, frameMat);        // Unterzug
  tube(body, [0, 1.0, 0.55], [0, 0.9, -0.3], 0.028, frameMat);         // Oberrohr
  tube(body, [0, 0.9, -0.3], [0, 0.45, -0.18], 0.025, frameMat);
  for (const sx of [-1, 1]) tube(body, [sx * 0.09, 0.47, -0.15], [sx * 0.07, R, -0.72], 0.022, m.dark);   // Schwinge
  tube(body, [0.08, 0.88, -0.35], [0.07, R + 0.05, -0.65], 0.025, m.steel);   // Federbein
  const engine = box(body, 0.26, 0.3, 0.38, m.dark, 0, 0.5, 0.05);
  for (let i = 0; i < 5; i++) box(body, 0.3, 0.012, 0.3, m.steel, 0, 0.58 + i * 0.035, 0.12);       // Kuehlrippen Zylinder
  cyl(body, 0.08, 0.3, m.steel, 0, 0.42, -0.08, 0, Math.PI / 2, 14);                                  // Kurbelgehaeuse
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), frameMat);
  tank.scale.set(0.95, 0.6, 1.5); tank.position.set(0, 0.98, 0.25); body.add(tank);
  cyl(body, 0.04, 0.03, chrome, 0, 1.1, 0.3);                                                          // Tankdeckel
  const seat = box(body, 0.28, 0.08, 0.92, m.seat, 0, 0.88, -0.38); seat.rotation.x = -0.04;
  box(body, 0.3, 0.05, 0.5, m.dark, 0, 0.83, -0.95);                                                   // Gepaecktraeger
  box(body, 0.26, 0.04, 0.22, m.steel, 0, 0.94, -1.02);
  // Seitendeckel, Startnummerntafel, Kennzeichen
  for (const sx of [-1, 1]) box(body, 0.02, 0.2, 0.3, frameMat, sx * 0.14, 0.72, -0.35).rotation.x = -0.2;
  // Schutzbleche
  const fGeo = new THREE.TorusGeometry(R + 0.05, 0.07, 4, 14, Math.PI * 0.55);
  const ff = new THREE.Mesh(fGeo, frameMat); ff.scale.set(1, 1, 0.9); ff.rotation.y = Math.PI / 2; ff.rotation.x = 0;
  ff.position.set(0, R, 0.72); ff.rotation.z = 0; ff.rotation.order = 'YXZ'; ff.rotation.x = 0.45; body.add(ff);
  const rf = new THREE.Mesh(fGeo, frameMat); rf.rotation.order = 'YXZ'; rf.rotation.y = Math.PI / 2; rf.rotation.x = -0.25;
  rf.position.set(0, R + 0.04, -0.72); body.add(rf);
  // Auspuff rechts (-X) hoch verlegt
  tube(body, [-0.08, 0.55, 0.15], [-0.17, 0.5, -0.2], 0.03, m.steel);
  tube(body, [-0.17, 0.5, -0.2], [-0.19, 0.72, -0.75], 0.045, m.steel);
  const exhaust = new THREE.Object3D(); exhaust.position.set(-0.19, 0.74, -0.85); body.add(exhaust);
  // Fussrasten
  for (const [sx, z] of [[1, -0.05], [-1, -0.05], [1, -0.55], [-1, -0.55]]) cyl(body, 0.015, 0.14, m.steel, sx * 0.17, z < -0.3 ? 0.52 : 0.36, z, 0, Math.PI / 2, 6);
  // Ruecklicht + Kennzeichen
  box(body, 0.1, 0.05, 0.04, lights.brake, 0, 0.92, -1.2);
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g2 = c.getContext('2d'); g2.fillStyle = '#e8e6dc'; g2.fillRect(0, 0, 64, 32); g2.fillStyle = '#111'; g2.font = 'bold 15px monospace'; g2.textAlign = 'center'; g2.fillText(`WB-${String(id).padStart(2, '0')}`, 32, 21);
  const plateTex = new THREE.CanvasTexture(c); plateTex.colorSpace = THREE.SRGBColorSpace;
  const plate = box(body, 0.2, 0.1, 0.01, new THREE.MeshStandardMaterial({ map: plateTex }), 0, 0.8, -1.22); plate.rotation.y = Math.PI;

  // Lenkkopf: Gabel, Lenker, Scheinwerfer (dreht beim Lenken)
  const steer = new THREE.Group(); steer.position.set(0, 1.02, 0.6); body.add(steer);
  for (const sx of [-1, 1]) {
    tube(steer, [sx * 0.07, 0.05, 0], [sx * 0.07, R - 1.02, 0.12], 0.024, chrome);
    tube(steer, [sx * 0.07, -0.35, 0.065], [sx * 0.07, R - 1.02, 0.12], 0.032, m.dark);          // Tauchrohre
  }
  box(steer, 0.2, 0.04, 0.08, m.dark, 0, 0.04, 0);
  tube(steer, [0.38, 0.2, -0.12], [-0.38, 0.2, -0.12], 0.014, m.dark);                          // Lenker
  tube(steer, [0.1, 0.05, 0], [0.12, 0.2, -0.12], 0.014, m.dark);
  tube(steer, [-0.1, 0.05, 0], [-0.12, 0.2, -0.12], 0.014, m.dark);
  for (const sx of [-1, 1]) {
    cyl(steer, 0.022, 0.12, m.seat, sx * 0.36, 0.2, -0.12, 0, Math.PI / 2, 8);                   // Griffe
    tube(steer, [sx * 0.28, 0.2, -0.12], [sx * 0.33, 0.42, -0.14], 0.006, m.dark);               // Spiegel
    box(steer, 0.1, 0.06, 0.015, chrome, sx * 0.34, 0.45, -0.14);
  }
  const lampHouse = cyl(steer, 0.1, 0.1, m.dark, 0, -0.05, 0.12, Math.PI / 2, 0, 16);
  const lamp = cyl(steer, 0.085, 0.02, lights.head, 0, -0.05, 0.18, Math.PI / 2, 0, 16);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 18), chrome); ring.position.set(0, -0.05, 0.18); steer.add(ring);
  const headlightPos = new THREE.Object3D(); headlightPos.position.set(0, -0.05, 0.25); steer.add(headlightPos);
  // Werkzeugtaschen + Kanister am Gepaecktraeger
  for (const sx of [-1, 1]) box(body, 0.08, 0.2, 0.3, m.canvas, sx * 0.2, 0.68, -0.9);

  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  void lampHouse; void lamp; void engine; void C;
  return { root, body, wheels, steeringWheel: steer, steerAxis: 'y', lights, exhaust, headlightPos, wheelR: R };
}
