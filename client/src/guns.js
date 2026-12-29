// Realistische Waffenmodelle (nach echten Vorbildern), alle mit gleicher Konvention:
//   Kolben-Ende bei z = 0, Lauf zeigt nach -Z, Laufachse bei y = 0, x = rechts.
// Rueckgabe: { group, length, gripR, gripL, muzzle, sightY, view: {x,y,z}, pump?, warhead? }
// Gewehr/Scharfschuetze: Poly-Haven-Modell (CC0). MP, Schrotflinte, RPG: hier modelliert
// aus Seitenprofilen (Extrusion mit Fase), Zylindern und Drehkoerpern mit PBR-Materialien.
import * as THREE from 'three';
import { assets } from './assets.js';

const BASE = import.meta.env.BASE_URL;
const loader = new THREE.TextureLoader();
let M = null;
function mats() {
  if (M) return M;
  const tex = (n, rep = 3, srgb = true) => {
    const t = loader.load(`${BASE}tex/${n}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep, rep);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const rough = tex('gunmetal_rough', 6, false);
  M = {
    metal: new THREE.MeshStandardMaterial({ color: 0x5a5e66, metalness: 0.55, roughness: 0.5, roughnessMap: rough, map: tex('gunmetal_diff', 6), envMapIntensity: 1.6 }),
    blued: new THREE.MeshStandardMaterial({ color: 0x353a44, metalness: 0.88, roughness: 0.28, roughnessMap: rough, envMapIntensity: 1.8 }),
    poly: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, metalness: 0.05, roughness: 0.7, envMapIntensity: 1.2 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0f0f10, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ map: tex('gunwood_diff', 7), color: 0xd0a070, roughness: 0.55 }),
    olive: new THREE.MeshStandardMaterial({ map: tex('olive_diff', 2), color: 0x8a9a6a, metalness: 0.45, roughness: 0.6 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a3a, metalness: 0.9, roughness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.2, roughness: 0.05 }),
  };
  return M;
}

/** Seitenprofil (Punkte [vorwaerts, hoehe]) -> Koerper mit Breite w, mittig auf x. */
function profile(g, pts, w, mat, bevel = 0.004) {
  const s = new THREE.Shape();
  pts.forEach(([d, y], i) => (i ? s.lineTo(d, y) : s.moveTo(d, y)));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0, 0, -(w - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2);         // Profil-x (vorwaerts) -> -z, Extrusion -> x
  const m = new THREE.Mesh(geo, mat);
  g.add(m);
  return m;
}
/** Zylinder entlang der Laufachse von "from" bis "from + len" (vorwaerts). */
function cyl(g, r, from, len, mat, y = 0, x = 0, seg = 18, r2 = r) {
  const geo = new THREE.CylinderGeometry(r2, r, len, seg).rotateX(-Math.PI / 2);   // +y -> -z
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, -(from + len / 2));
  g.add(m);
  return m;
}
function box(g, w, h, d, mat, x, y, zFwd) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, -zFwd);
  g.add(m);
  return m;
}
const v = (x, y, zFwd) => new THREE.Vector3(x, y, -zFwd);

// ---------------------------------------------------------------- Modelle
function pistol(variant) {   // Dienstpistole (Poly Haven, CC0): liegt entlang +X, Muendung bei +X
  const g = new THREE.Group();
  const p = assets.pistol.clone(true);
  const bb = new THREE.Box3();
  assets.pistol.updateMatrixWorld(true);
  assets.pistol.traverse((o) => { if (o.isMesh && o.visible && o.parent.visible !== false) bb.expandByObject(o); });
  p.rotation.y = Math.PI / 2;
  p.position.set(0, -0.058, bb.min.x);
  g.add(p);
  let L = bb.max.x - bb.min.x;
  // Varianten aus demselben Modell: Revolver groesser + hell (Stahl), Automatik dunkel mit langem Magazin
  if (variant) {
    const tint = variant === 'REVOLVER' ? new THREE.Color(0.95, 0.95, 1.0) : new THREE.Color(0.35, 0.35, 0.38);
    p.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.multiply(tint); if (variant === 'REVOLVER') o.material.metalness = 0.9; } });
    if (variant === 'REVOLVER') { g.scale.setScalar(1.15); L *= 1.15; }
    else if (variant === 'SD-PISTOLE') {
      // Schalldaempfer: mattschwarzes Rohr vor dem Lauf
      const sd = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.5, metalness: 0.4 }));
      sd.position.set(0, -0.004, L + 0.075); g.add(sd);
      L += 0.15;
    } else {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.09, 0.03), new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.6 }));
      mag.position.set(0, -0.15, 0.04); g.add(mag);
    }
  }
  // beidhaendiger Griff: rechte Hand am Griffstueck, linke Hand stuetzt von unten-links
  return { group: g, length: L, gripR: v(0.0, -0.085, 0.045), gripL: v(-0.012, -0.095, 0.07), muzzle: v(0, 0, L + 0.01),
    sightY: 0.012, view: { x: -0.03, y: 0.02, z: -0.42 } };
}

function rifle(scope) {
  const g = new THREE.Group();
  const r = assets.rifle.clone(true);
  const bb = new THREE.Box3().setFromObject(assets.rifle, true);
  const L = 1.15, rs = L / (bb.max.x - bb.min.x);
  r.scale.setScalar(rs);
  r.rotation.y = Math.PI / 2;                  // Modell liegt entlang +X -> nach -Z drehen
  r.position.set(0, -0.03, bb.min.x * rs);
  if (!scope) r.traverse((o) => { if (/scope/i.test(o.name)) o.visible = false; });
  g.add(r);
  return { group: g, length: L, gripR: v(0, -0.055, 0.32), gripL: v(0, -0.03, 0.6), muzzle: v(0, 0, L + 0.02),
    sightY: scope ? 0.09 : 0.04, view: { x: 0, y: 0, z: 0 } };
}

function smg() {      // im Stil einer MP5
  const m = mats(), g = new THREE.Group();
  profile(g, [[0, -0.07], [0, 0.03], [0.04, 0.032], [0.2, 0.022], [0.21, -0.03], [0.13, -0.045], [0.05, -0.06]], 0.038, m.poly);  // Schulterstuetze
  box(g, 0.04, 0.012, 0.02, m.rubber, 0, -0.02, 0.006);
  profile(g, [[0.2, -0.035], [0.2, 0.036], [0.49, 0.036], [0.52, 0.022], [0.52, -0.03], [0.3, -0.035]], 0.046, m.metal);           // Gehaeuse
  cyl(g, 0.012, 0.36, 0.26, m.blued, 0.047);                                                                                 // Spannhebel-Rohr
  for (let k = 0; k < 6; k++) box(g, 0.048, 0.004, 0.006, m.blued, 0, 0.01, 0.23 + k * 0.035);                               // Sicken
  box(g, 0.05, 0.006, 0.27, m.blued, 0, 0.037, 0.36);                                                                        // Oberkante
  box(g, 0.006, 0.03, 0.05, m.blued, -0.026, 0.04, 0.52);                                                                    // Spannhebel
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.03, 14).rotateZ(Math.PI / 2), m.blued);              // Trommel-Visier
  drum.position.set(0, 0.058, -0.24); g.add(drum);
  profile(g, [[0.265, -0.034], [0.325, -0.034], [0.31, -0.14], [0.255, -0.135], [0.25, -0.07]], 0.034, m.poly);                // Pistolengriff
  profile(g, [[0.33, -0.035], [0.345, -0.035], [0.35, -0.075], [0.29, -0.078], [0.29, -0.068], [0.338, -0.066]], 0.012, m.poly, 0.002); // Abzugsbuegel
  profile(g, [[0.4, -0.034], [0.445, -0.034], [0.49, -0.16], [0.455, -0.175], [0.43, -0.12]], 0.026, m.metal, 0.003);           // gebogenes Magazin
  profile(g, [[0.5, -0.042], [0.5, 0.03], [0.605, 0.026], [0.61, -0.038]], 0.058, m.poly);                                    // Handschutz
  for (let k = 0; k < 4; k++) box(g, 0.06, 0.004, 0.012, m.rubber, 0, -0.01 + k * 0.01, 0.53 + k * 0.012);
  cyl(g, 0.009, 0.6, 0.085, m.blued);                                                                                        // Lauf
  const hood = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.003, 6, 16), m.blued);                                         // Korn-Tunnel
  hood.position.set(0, 0.05, -0.635); g.add(hood);
  box(g, 0.004, 0.03, 0.01, m.blued, 0, 0.033, 0.635);
  return { group: g, length: 0.69, gripR: v(0, -0.075, 0.29), gripL: v(0, -0.03, 0.56), muzzle: v(0, 0, 0.7),
    sightY: 0.055, view: { x: 0, y: 0, z: 0.02 } };
}

function shotgun() {  // Vorderschaft-Repetierflinte
  const m = mats(), g = new THREE.Group();
  profile(g, [[0.012, -0.095], [0.012, 0.03], [0.05, 0.036], [0.27, 0.022], [0.33, 0.004], [0.37, -0.012], [0.37, -0.048],
    [0.33, -0.052], [0.28, -0.07], [0.24, -0.06], [0.1, -0.075]], 0.042, m.wood, 0.006);                                     // Holzschaft
  profile(g, [[0, -0.098], [0, 0.034], [0.014, 0.034], [0.014, -0.098]], 0.044, m.rubber, 0.003);                              // Schaftkappe
  profile(g, [[0.36, -0.04], [0.36, 0.02], [0.38, 0.03], [0.575, 0.03], [0.585, 0.018], [0.585, -0.036], [0.5, -0.042]], 0.046, m.blued, 0.006); // Verschluss
  box(g, 0.002, 0.03, 0.08, m.metal, 0.026, 0.0, 0.5);                                                                        // Auswurf
  profile(g, [[0.41, -0.05], [0.47, -0.05], [0.475, -0.085], [0.4, -0.088], [0.4, -0.078], [0.465, -0.076]], 0.012, m.blued, 0.002); // Abzugsbuegel
  box(g, 0.006, 0.025, 0.01, m.metal, 0, -0.062, 0.435);                                                                      // Abzug
  cyl(g, 0.0125, 0.585, 0.42, m.blued, 0.014);                                                                               // Lauf
  cyl(g, 0.0125, 0.585, 0.33, m.blued, -0.022);                                                                              // Magazinrohr
  box(g, 0.012, 0.012, 0.03, m.blued, 0, -0.004, 0.9);                                                                        // Laufschelle
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), m.brass); bead.position.set(0, 0.03, -0.995); g.add(bead);
  const pump = new THREE.Group(); g.add(pump);                                                                               // Vorderschaft (bewegt sich beim Repetieren)
  cyl(pump, 0.026, 0.64, 0.18, m.wood, -0.02, 0, 20);
  for (let k = 0; k < 7; k++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0035, 6, 18), m.wood);
    ring.position.set(0, -0.02, -(0.66 + k * 0.022)); pump.add(ring);
  }
  const gripL = new THREE.Object3D(); gripL.position.copy(v(0, -0.04, 0.73)); pump.add(gripL);
  return { group: g, length: 1.0, gripR: v(0, -0.065, 0.335), gripL, muzzle: v(0, 0.014, 1.01), sightY: 0.032,
    view: { x: 0, y: 0, z: 0.04 }, pump };
}

function rpg() {      // im Stil einer RPG-7
  const m = mats(), g = new THREE.Group();
  cyl(g, 0.05, 0.0, 0.13, m.blued, 0, 0, 20, 0.034);                                                                         // Duese hinten (aufgeweitet)
  cyl(g, 0.034, 0.13, 0.82, m.blued);                                                                                        // Rohr
  cyl(g, 0.044, 0.33, 0.16, m.wood, 0, 0, 20);                                                                               // Hitzeschutz hinten (Holz)
  cyl(g, 0.044, 0.52, 0.22, m.wood, 0, 0, 20);                                                                               // Hitzeschutz vorne (Holz)
  cyl(g, 0.038, 0.93, 0.03, m.blued);                                                                                        // Muendungsring
  profile(g, [[0.5, -0.03], [0.55, -0.03], [0.54, -0.15], [0.495, -0.145]], 0.032, m.wood);                                 // Abzugsgriff
  profile(g, [[0.53, -0.032], [0.545, -0.032], [0.55, -0.07], [0.49, -0.072], [0.49, -0.062], [0.54, -0.06]], 0.012, m.blued, 0.002);
  profile(g, [[0.36, -0.03], [0.4, -0.03], [0.395, -0.12], [0.355, -0.118]], 0.03, m.poly);                                 // hinterer Griff
  box(g, 0.022, 0.05, 0.12, m.blued, -0.04, 0.035, 0.52);                                                                     // Optik-Halter
  cyl(g, 0.016, 0.47, 0.13, m.blued, 0.07, -0.05, 14);                                                                       // Zielfernrohr (links)
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.013, 14), m.glass); lens.position.set(-0.05, 0.07, -0.6); g.add(lens);
  box(g, 0.004, 0.035, 0.006, m.blued, 0, 0.05, 0.9);                                                                         // Kimme/Korn
  // Gefechtskopf (Drehkoerper) + Leitflossen - verschwindet nach dem Schuss bis zum Nachladen
  const warhead = new THREE.Group(); g.add(warhead);
  const pts = [[0.0, 0], [0.028, 0.0], [0.03, 0.08], [0.044, 0.11], [0.046, 0.2], [0.032, 0.27], [0.014, 0.37], [0.004, 0.41], [0, 0.415]]
    .map(([r, h]) => new THREE.Vector2(r, h));
  const head = new THREE.Mesh(new THREE.LatheGeometry(pts, 24).rotateX(-Math.PI / 2), m.olive);
  head.position.z = -0.96; warhead.add(head);
  for (let k = 0; k < 4; k++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.03, 0.06), m.blued);
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    fin.position.set(Math.cos(a) * 0.04, Math.sin(a) * 0.04, -0.99);
    fin.rotation.z = a; warhead.add(fin);
  }
  return { group: g, length: 0.95, gripR: v(0, -0.085, 0.52), gripL: v(0, -0.08, 0.38), muzzle: v(0, 0, 1.0), sightY: 0.055,
    view: { x: -0.02, y: 0.06, z: 0.3 }, warhead };
}

function knife() {    // Kampfmesser: Griff hinten (z = 0..0.12), Klinge nach vorne (-Z)
  const m = mats(), g = new THREE.Group();
  cyl(g, 0.016, 0.0, 0.012, m.blued, 0, 0, 14, 0.019);                                                                    // Knauf
  cyl(g, 0.017, 0.012, 0.11, m.rubber, 0, 0, 14, 0.015);                                                                  // Griff (gummiert)
  for (let k = 0; k < 5; k++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.002, 4, 14), m.poly); r.position.z = -(0.025 + k * 0.02); g.add(r); }
  box(g, 0.026, 0.07, 0.008, m.blued, 0, -0.003, 0.126);                                                                 // Parierstange
  // Klinge: Seitenprofil mit Spitze und Ruecken (Profil-x = vorwaerts, y = hoch)
  profile(g, [[0.13, -0.016], [0.13, 0.016], [0.25, 0.016], [0.3, 0.004], [0.315, -0.002], [0.29, -0.012], [0.2, -0.019]], 0.006, m.metal, 0.0015);
  box(g, 0.0065, 0.004, 0.12, m.blued, 0, 0.012, 0.19);                                                                  // Blutrille
  return { group: g, length: 0.315, gripR: v(0, -0.004, 0.06), gripL: v(-0.24, -0.12, -0.05), muzzle: v(0, 0, 0.3), sightY: 0.02,
    view: { x: 0, y: 0, z: 0 }, melee: true };
}

/** Waffenmodell nach Name (wie in shared/config.js). */
export function makeGun(name) {
  let gun;
  switch (name) {
    case 'PISTOLE': gun = pistol(); break;
    case 'REVOLVER': case 'AUTOMATIK': case 'SD-PISTOLE': gun = pistol(name); break;
    case 'SMG': gun = smg(); break;
    case 'SCHROTFLINTE': gun = shotgun(); break;
    case 'RAKETE': case 'BOSS-KANONE': gun = rpg(); break;
    case 'SCHARFSCHÜTZE': gun = rifle(true); break;
    case 'MESSER': gun = knife(); break;
    default: gun = rifle(false);
  }
  gun.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // Griff-/Muendungspunkte immer als Objekte (folgen beweglichen Teilen wie dem Vorderschaft)
  for (const k of ['gripR', 'gripL', 'muzzle']) {
    if (gun[k].isVector3) { const o = new THREE.Object3D(); o.position.copy(gun[k]); gun.group.add(o); gun[k] = o; }
  }
  return gun;
}
