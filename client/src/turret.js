// Bordgeschuetz (schweres MG auf Lafette): dreht sich mit dem Schuetzen.
// Lokal: Lauf entlang +Z, Griffe hinten (-Z).
import * as THREE from 'three';

export function makeMG(withShield = false) {
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1f21, metalness: 0.7, roughness: 0.45 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a4e52, metalness: 0.85, roughness: 0.35 });
  const olive = new THREE.MeshStandardMaterial({ color: 0x4a5236, metalness: 0.3, roughness: 0.7 });
  const box = (p, w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); p.add(o); return o; };
  const cyl = (p, r, h, m, x, y, z, rx = 0, seg = 12) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.position.set(x, y, z); o.rotation.x = rx; p.add(o); return o; };

  const root = new THREE.Group();            // dreht um die Hochachse
  cyl(root, 0.05, 0.12, steel, 0, 0.0, 0);   // Drehkranz
  const yoke = new THREE.Group(); yoke.position.y = 0.08; root.add(yoke);
  for (const sx of [-1, 1]) box(yoke, 0.03, 0.16, 0.08, steel, sx * 0.09, 0.06, 0);
  const pitch = new THREE.Group(); pitch.position.y = 0.13; yoke.add(pitch);   // dreht um die Querachse
  // Gehaeuse, Lauf mit Kuehlmantel, Muendungsbremse
  box(pitch, 0.13, 0.15, 0.62, dark, 0, 0, 0.0);
  box(pitch, 0.14, 0.04, 0.5, steel, 0, 0.095, 0.02);
  cyl(pitch, 0.04, 0.55, dark, 0, 0, 0.58, Math.PI / 2, 14);
  for (let i = 0; i < 6; i++) cyl(pitch, 0.046, 0.02, steel, 0, 0, 0.36 + i * 0.075, Math.PI / 2, 14);
  cyl(pitch, 0.018, 0.4, steel, 0, 0, 1.0, Math.PI / 2, 8);
  cyl(pitch, 0.03, 0.08, dark, 0, 0, 1.22, Math.PI / 2, 10);
  // Munitionskasten + Gurt, Visier
  box(pitch, 0.12, 0.17, 0.2, olive, -0.14, -0.03, 0.02);
  box(pitch, 0.05, 0.02, 0.12, dark, -0.07, 0.04, 0.02);
  box(pitch, 0.01, 0.06, 0.01, dark, 0, 0.14, 0.24);
  box(pitch, 0.04, 0.04, 0.01, dark, 0, 0.13, -0.2);
  // Spatengriffe hinten
  const gripL = new THREE.Object3D(); gripL.position.set(0.09, -0.02, -0.42); pitch.add(gripL);
  const gripR = new THREE.Object3D(); gripR.position.set(-0.09, -0.02, -0.42); pitch.add(gripR);
  for (const sx of [-1, 1]) {
    box(pitch, 0.02, 0.02, 0.12, steel, sx * 0.05, -0.02, -0.36);
    cyl(pitch, 0.018, 0.1, dark, sx * 0.09, -0.02, -0.42, 0, 8);
  }
  if (withShield) {
    // Schutzschild vor dem Schuetzen
    const sh = box(pitch, 0.62, 0.3, 0.015, olive, 0, -0.06, 0.3);       // reicht bis knapp unter das Visier
    sh.castShadow = true;
  }
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, 1.28); pitch.add(muzzle);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, pitch, muzzle, grips: [gripL, gripR] };
}
