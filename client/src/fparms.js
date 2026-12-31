// Ego-Ansicht: echte Arme + Haende am Gewehr.
// Ein unsichtbarer Kopf/Beine-loser Klon des Soldaten sitzt an der Kamera; seine Haende
// werden per IK an die Griffpunkte der Waffe gezogen. Schultern drehen nur mit der
// Blickrichtung (yaw), die Waffe neigt sich mit -> Arme folgen natuerlich.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';
import { measure, solveIK, orientHand, aimBone } from './soldier.js';

const EYE = 1.66;

// Griffhaltung je Waffe: rF/rD = Richtung des rechten Handrueckens (vor/runter), rSide/rDrop = Lage
// der Handflaeche zum Griffpunkt, lDrop = linke Hand unter dem Handschutz, Curl = Fingerkruemmung je Glied
const HOLD = {
  default: { rF: 0.55, rD: 0.8, rSide: 0.028, rDrop: 0.035, lDrop: 0.045, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, lThumb: 0.9, trigger: true },
  // Pistole beidhaendig: linke Hand legt sich von links um die rechte Faust
  // Pistole einhaendig an der Huefte (wie in vielen Shootern): rechter Arm von unten rechts, linker Arm aus dem Bild
  // Pistole beidhaendig wie in CS/PUBG (Weaver/Isosceles): Arme vorgestreckt, die linke Hand umschliesst
  // die rechte Faust von links, beide Daumen liegen vorne parallel am Rahmen
  PISTOLE: { twist: -0.08, reach: 0.1, drop: 0.14, elbowR: [0.9, -1.0, 0.0], elbowL: [-0.9, -1.0, 0.0], rF: 0.45, rD: 0.85, rSide: 0.022, rDrop: -0.005, lSide: 0.05, lDrop: -0.01, rCurl: 1.1, lCurl: 1.0, thumb: 0.3, lThumb: 0.2, trigger: true, left: 'cup' },
  GEWEHR: { rF: 0.75, rD: 0.6, rSide: 0.03, rDrop: 0.02, lDrop: 0.04, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, lThumb: 0.9, trigger: true },
  'SCHARFSCHÜTZE': { rF: 0.75, rD: 0.6, rSide: 0.03, rDrop: 0.02, lDrop: 0.04, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, lThumb: 0.9, trigger: true },
  SCHROTFLINTE: { reach: 0.04, rF: 0.7, rD: 0.7, rSide: 0.028, rDrop: 0.03, lDrop: 0.05, rCurl: 1.05, lCurl: 1.25, thumb: 0.35, lThumb: 0.9, lFwd: 0, trigger: true },
  // Messer in der Faust: Knoechel entlang des Griffs, Klinge nach vorne
  MESSER: { oneHand: true, rF: 0.95, rD: 0.3, rSide: 0.024, rDrop: 0.0, rCurl: 1.3, thumb: 1.2, trigger: false },
  // Granate in der Faust (Handflaeche umschliesst den Koerper, Daumen ueber dem Buegel)
  GRANATE: { oneHand: true, rF: 0.55, rD: 0.8, rSide: 0.045, rDrop: 0.0, rCurl: 1.35, thumb: 0.9, trigger: false },
  RAKETE: { reach: 0.1, drop: 0.12, rF: 0.4, rD: 0.9, rSide: 0.026, rDrop: 0.04, lSide: 0.02, rCurl: 1.1, lCurl: 1.1, thumb: 0.3, trigger: true, left: 'vgrip' },
};

const _UP = new THREE.Vector3(0, 1, 0);

/**
 * Nur Arme und Haende behalten (wie ein echtes Viewmodel): Dreiecke, deren Ecken nicht ueberwiegend an
 * Arm-/Handknochen haengen, fliegen raus. Kein Rumpf/Kopf/Rucksack mehr, der ins Bild ragen koennte.
 */
function armsOnly(mesh) {
  const geo = mesh.geometry.clone();
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  if (!si || !sw) return;
  const arm = mesh.skeleton.bones.map((b) => /(Left|Right)(Arm|ForeArm|Hand)/.test(b.name));
  const n = si.count, w = new Float32Array(n);
  for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) if (arm[si.getComponent(v, k)]) w[v] += sw.getComponent(v, k);
  const src = geo.index ? geo.index.array : [...Array(n).keys()];
  const keep = [];
  for (let t = 0; t + 2 < src.length; t += 3) {
    const a = src[t], b = src[t + 1], c = src[t + 2];
    if (w[a] > 0.5 && w[b] > 0.5 && w[c] > 0.5) keep.push(a, b, c);
  }
  geo.setIndex(keep);
  slimArms(mesh, geo);
  mesh.geometry = geo;
}

/**
 * Aermel schlanker (die Jacke des Modells ist sehr bauschig und wirkt dicht vor der Kamera riesig):
 * Vertices von Ober-/Unterarm werden im Bind-Pose zur Knochenachse hin gezogen.
 */
const SLIM = { Arm: 0.68, ForeArm: 0.8 };
function slimArms(mesh, geo) {
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const bones = mesh.skeleton.bones, inv = mesh.skeleton.boneInverses;
  const joint = (i) => new THREE.Vector3().setFromMatrixPosition(inv[i].clone().invert());
  const idx = (name) => bones.findIndex((b) => b.name.replace(/^mixamorig:?/, '') === name);
  const segs = [];
  for (const side of ['Left', 'Right']) {
    const a = idx(`${side}Arm`), f = idx(`${side}ForeArm`), h = idx(`${side}Hand`);
    if (a >= 0 && f >= 0) segs[a] = { A: joint(a), B: joint(f), k: SLIM.Arm };
    if (f >= 0 && h >= 0) segs[f] = { A: joint(f), B: joint(h), k: SLIM.ForeArm };
  }
  const bindInv = mesh.bindMatrixInverse, bind = mesh.bindMatrix;
  const v = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let best = -1, bw = 0;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    const sg = segs[best];
    if (!sg) continue;
    v.fromBufferAttribute(pos, i).applyMatrix4(bind);
    d.subVectors(sg.B, sg.A);
    const t = THREE.MathUtils.clamp(v.clone().sub(sg.A).dot(d) / d.lengthSq(), 0, 1);
    p.copy(sg.A).addScaledVector(d, t);
    const k = THREE.MathUtils.lerp(1, sg.k, bw);
    v.sub(p).multiplyScalar(k).add(p).applyMatrix4(bindInv);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Medi-Spritze als Auto-Injektor (wie ein Notfall-Pen, ~16 cm): Mitte bei 0, Nadelseite = +y.
 * Blaue Sicherungskappe hinten (wird abgeschnippt), orange Spitze vorne, nach dem Stich faehrt die
 * orange Nadelhuelse aus. userData: cap, shroud
 */
export function makeSyringe() {
  const g = new THREE.Group();
  const cyl = (r, h, y, mat, seg = 16) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.y = y; g.add(m); return m; };
  const body = new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.45 });
  const label = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.5 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.4 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x2a6ad8, roughness: 0.35 });
  const win = new THREE.MeshStandardMaterial({ color: 0x9a1020, roughness: 0.15, emissive: 0x2a0006 });
  cyl(0.0125, 0.13, 0, body);                                    // Gehaeuse
  cyl(0.0128, 0.05, -0.012, label);                              // Etikett
  cyl(0.0129, 0.016, 0.03, win);                                 // Sichtfenster (Medikament)
  cyl(0.011, 0.018, 0.074, orange);                              // orange Spitze
  const shroud = cyl(0.0085, 0.018, 0.085, orange); shroud.visible = false;   // Nadelhuelse nach dem Stich
  const cap = new THREE.Group(); g.add(cap);
  const c1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.022, 16), blue); c1.position.y = -0.076; cap.add(c1);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.006), blue); c2.position.y = -0.092; cap.add(c2);
  g.userData = { cap, shroud };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; o.renderOrder = 10; } });
  return g;
}

// Ablauf des Stichs: Anteil der Dauer -> Lage der Faust (Kamera-Raum: vor f, rechts r, oben u) und Richtung der Nadel
const STAB_SELF = [
  { p: 0.0, at: [0.22, 0.2, -0.55], ax: [1, 0, -0.2] },
  { p: 0.16, at: [0.32, 0.1, -0.21], ax: [0.75, -0.55, 0.1] },     // hochgenommen, schraeg im Blick
  { p: 0.3, at: [0.33, 0.1, -0.2], ax: [0.75, -0.55, 0.1] },       // Kappe ab
  { p: 0.38, at: [0.32, 0.11, -0.17], ax: [0.8, -0.4, -0.45] },   // ausholen, Nadel kippt nach unten
  { p: 0.44, at: [0.24, 0.16, -0.5], ax: [0.25, -0.05, -0.97] },   // Stich in den Oberschenkel
  { p: 0.76, at: [0.24, 0.16, -0.52], ax: [0.25, -0.05, -0.97] },  // halten (Medikament laeuft)
  { p: 0.88, at: [0.32, 0.12, -0.23], ax: [0.7, -0.6, -0.1] },     // raus, benutzt ansehen
  { p: 1.0, at: [0.22, 0.3, -0.6], ax: [0.6, -0.4, -0.7] },        // weg
];
const STAB_MATE = [
  { p: 0.0, at: [0.22, 0.2, -0.55], ax: [1, 0, -0.2] },
  { p: 0.2, at: [0.33, 0.1, -0.21], ax: [0.75, -0.55, 0.1] },
  { p: 0.32, at: [0.33, 0.1, -0.2], ax: [0.75, -0.55, 0.1] },
  { p: 0.4, at: [0.36, 0.1, -0.17], ax: [0.75, -0.15, -0.65] },
  { p: 0.47, at: [0.4, 0.06, -0.33], ax: [0.6, -0.1, -0.8] },      // nach vorne unten in den Kameraden
  { p: 0.78, at: [0.4, 0.06, -0.34], ax: [0.6, -0.1, -0.8] },
  { p: 0.9, at: [0.32, 0.12, -0.23], ax: [0.7, -0.6, -0.1] },
  { p: 1.0, at: [0.22, 0.3, -0.6], ax: [0.6, -0.4, -0.7] },
];
function sampleKeys(keys, p) {
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1].p) i++;
  const A = keys[i], B = keys[i + 1], t = sstep(A.p, B.p, p);
  const mix = (a, b) => a.map((v, k) => v + (b[k] - v) * t);
  return { at: mix(A.at, B.at), ax: mix(A.ax, B.ax) };
}

export class FirstPersonArms {
  constructor(scene) {
    this.scene = scene;
    this.rig = null;
    this.tmpA = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();
    this.twist = -0.45;       // Oberkoerper seitlich eingedreht (linke Schulter vorne) wie beim echten Anschlag
    // Schulter-Mitte relativ zur Kamera (vor, rechts, oben): knapp unter und hinter den Augen wie beim echten
    // Anschlag. Die Figur dreht wie ein Viewmodel in CS/PUBG mit der ganzen Blickrichtung (auch hoch/runter),
    // dadurch bleibt der Oberkoerper immer ausserhalb des Bildes und die Arme liegen in jeder Lage gleich.
    this.shoulder = [-0.07, 0.0, -0.27];
    this.armK = 1.25;         // Arme strecken: das Modell hat nur 0,47 m Arm, ein Mensch ~0,6 m
    this.qTwist = new THREE.Quaternion();
  }

  build(color = 0x7a8058) {
    if (!assets.soldier) return;
    if (this.rig) this.scene.remove(this.rig);
    const m = measure();
    const rig = new THREE.Group();
    const char = SkeletonUtils.clone(assets.soldier.scene);
    char.scale.setScalar(m.scale);
    char.rotation.y = Math.PI;
    char.position.set(0, -m.minY * m.scale - EYE, 0);
    this.char = char;
    rig.add(char);
    const tint = new THREE.Color(0x7a8058).lerp(new THREE.Color(color), 0.45);
    char.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (/visor/i.test(o.material.name) || /visor/i.test(o.name)) { o.visible = false; return; }
      o.material.color.copy(tint);
      o.castShadow = false;
      o.frustumCulled = false;
      o.renderOrder = 9;
      if (o.isSkinnedMesh) armsOnly(o);
    });
    const bone = (n) => char.getObjectByName(`mixamorig${n}`) || char.getObjectByName(`mixamorig:${n}`);
    this.B = {
      rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'),
      lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'),
      rMid: bone('RightHandMiddle1'), lMid: bone('LeftHandMiddle1'),
      rThumb: bone('RightHandThumb2'), lThumb: bone('LeftHandThumb2'),
      lThumb1: bone('LeftHandThumb1'), lThumb2: bone('LeftHandThumb2'), lThumb3: bone('LeftHandThumb3'),
    };
    // Fingerglieder zum Krummen (um Griff bzw. Handschutz legen)
    this.fingers = { R: [], L: [] };
    for (const side of ['Right', 'Left']) {
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        for (let k = 1; k <= 3; k++) { const b = bone(`${side}Hand${f}${k}`); if (b) this.fingers[side[0]].push({ b, f, k }); }
      }
      for (let k = 2; k <= 3; k++) { const b = bone(`${side}HandThumb${k}`); if (b) this.fingers[side[0]].push({ thumb: true, b }); }
    }
    this.curlAxis = new THREE.Vector3(0, 0, 1);
    this.mixer = new THREE.AnimationMixer(char);
    const idle = assets.soldier.animations.find((a) => a.name === 'Idle');
    if (idle) this.mixer.clipAction(idle).play();
    this.rig = rig;
    this.baseY = char.position.y;
    this.armRest = ['rFore', 'rHand', 'lFore', 'lHand'].map((k) => [this.B[k], this.B[k].position.clone()]);
    this.scene.add(rig);
  }

  /** Figur an die Kamera haengen: dreht mit der Blickrichtung, Schultern an festem Platz, Arme gestreckt */
  placeBody(camera, df = 0, du = 0, twist = this.twist) {
    this.rig.position.copy(camera.position);
    this.qTwist.setFromAxisAngle(_UP, Math.PI + twist);
    this.rig.quaternion.copy(camera.quaternion).multiply(this.qTwist);
    this.char.position.set(0, this.baseY, 0);
    for (const [b, rest] of this.armRest) b.position.copy(rest).multiplyScalar(this.armK);
    this.rig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const S = this.B.rArm.getWorldPosition(this.tmpA).add(this.B.lArm.getWorldPosition(this.tmpB)).multiplyScalar(0.5);
    const [f, r, u] = this.shoulder;
    const D = new THREE.Vector3(r, u + du, -(f + df)).applyQuaternion(camera.quaternion).add(camera.position);
    const d = D.sub(S).applyQuaternion(this.rig.quaternion.clone().invert());
    this.char.position.add(d);
    this.rig.updateMatrixWorld(true);
  }

  update(dt, camera, yaw, weapons, visible, heal = null) {
    if (!this.rig) return;
    this.rig.visible = visible && (!!heal || !!weapons.gripR);
    if (this.syr) this.syr.visible = this.rig.visible && !!heal;
    if (!this.rig.visible) return;
    if (heal) { this.healPose(dt, camera, yaw, heal); return; }
    this.mixer.update(dt);
    const hold = weapons.nadeView ? HOLD.GRANATE : HOLD[weapons.spec.name] || (weapons.spec.secondary ? HOLD.PISTOLE : HOLD.default);
    // reach: Schultern etwas vor (weit vorne liegende Griffe), drop: tiefer (RPG liegt hoch auf der Schulter)
    this.placeBody(camera, hold.reach || 0, -(hold.drop || 0), hold.twist ?? this.twist);
    const B = this.B;
    // Achsen der Waffe (folgen Schwingen/Rueckstoss des Halters)
    weapons.holder.updateMatrixWorld(true);
    const gR = weapons.gripR.getWorldPosition(this.tmpA).clone();
    const gL = weapons.gripL.getWorldPosition(this.tmpB).clone();
    const fwd = weapons.muzzleWorld().sub(gR).normalize();
    const right = new THREE.Vector3(1, 0, 0).transformDirection(weapons.holder.matrixWorld);
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    right.crossVectors(fwd, up).normalize();
    // Rechte Hand: Handflaeche an der rechten Seite des Griffs, Handruecken nach aussen,
    // Finger legen sich vorne um den Griff, Daumen oben drueber. Handgelenk hinter/unter dem Griffpunkt.
    const fR = fwd.clone().multiplyScalar(hold.rF).addScaledVector(up, -hold.rD).normalize();
    const nR = right.clone().negate();                                   // Handflaeche zeigt zum Griff
    const tR = new THREE.Vector3().crossVectors(fR, nR);                  // rechte Hand: Daumen = Finger x Handflaeche
    const palmR = gR.clone().addScaledVector(right, hold.rSide).addScaledVector(up, -hold.rDrop);
    const wristR = palmR.addScaledVector(fR, -0.055);
    // Linke Hand: je nach Waffe von unten unter dem Handschutz (Finger um die rechte Seite, Daumen
    // links nach vorne) oder an einem senkrechten Griff (RPG)
    let fL, nL, wristL;
    if (hold.left === 'cup') {
      // Stuetzhand: Handballen links an der Schusshand, Finger schraeg nach vorne-rechts-unten um deren Finger
      fL = fwd.clone().multiplyScalar(0.7).addScaledVector(right, 0.55).addScaledVector(up, -0.3).normalize();
      nL = right.clone().multiplyScalar(0.85).addScaledVector(up, 0.3).normalize();
      wristL = gR.clone().addScaledVector(right, -hold.lSide).addScaledVector(up, -hold.lDrop).addScaledVector(fwd, -0.015).addScaledVector(fL, -0.06);
    } else if (hold.left === 'vgrip') {
      fL = fwd.clone().multiplyScalar(hold.rF).addScaledVector(up, -hold.rD).normalize();
      nL = right.clone();
      wristL = gL.clone().addScaledVector(right, -hold.lSide).addScaledVector(up, -0.03).addScaledVector(fL, -0.055);
    } else {
      fL = right.clone().multiplyScalar(0.5).addScaledVector(fwd, 0.55).addScaledVector(up, 0.3).normalize();
      nL = up.clone();
      // etwas weiter vorne am Handschutz greifen (nicht am Magazin), Daumen liegt links am Schaft
      wristL = gL.clone().addScaledVector(fwd, hold.lFwd ?? 0.13).addScaledVector(up, -hold.lDrop).addScaledVector(fL, -0.06);
    }
    const tL = new THREE.Vector3().crossVectors(nL, fL);                  // linke Hand: Daumen = Handflaeche x Finger
    // Ellbogen-Richtung: rechts nach unten-aussen, links nach unten
    // Ellbogen (Kamera-Raum): rechts nach unten aussen, links nach unten und etwas nach innen
    const cq = camera.quaternion;
    // Pistole: Ellbogen weit nach aussen (Arme kommen schraeg von links/rechts unten wie in CS)
    const poleR = new THREE.Vector3(...(hold.elbowR || [0.6, -0.9, -0.1])).applyQuaternion(cq).add(camera.position);
    const poleL = new THREE.Vector3(...(hold.elbowL || [-0.2, -1.0, -0.35])).applyQuaternion(cq).add(camera.position);
    solveIK(B.rArm, B.rFore, B.rHand, wristR, poleR);
    // einhaendig: linken Arm zusammenklappen (Schulter liegt unter/hinter der Kamera -> unsichtbar)
    B.lArm.scale.setScalar(hold.oneHand ? 0.0001 : 1);
    if (!hold.oneHand) solveIK(B.lArm, B.lFore, B.lHand, wristL, poleL);
    if (B.rMid) orientHand(B.rHand, B.rMid, B.rThumb, fR, tR);
    if (B.lMid) orientHand(B.lHand, B.lMid, B.lThumb, fL, tL);
    // Finger um Griff / Handschutz schliessen (Zeigefinger rechts etwas gestreckt am Abzug)
    const q = new THREE.Quaternion();
    for (const side of ['R', 'L']) {
      const sign = side === 'R' ? 1 : -1;
      for (const f of this.fingers[side]) {
        // Daumen knickt andersherum als die Finger ein (sonst stand er wie beim Trampen nach oben ab)
        let a = f.thumb ? -(side === 'L' ? hold.lThumb ?? 0.25 : hold.thumb) : side === 'R' ? hold.rCurl : hold.lCurl;
        if (side === 'R' && f.f === 'Index' && hold.trigger) a *= f.k === 1 ? 0.55 : 0.7;
        q.setFromAxisAngle(this.curlAxis, a * sign);
        f.b.quaternion.multiply(q);
      }
    }    // linker Daumen liegt vorne am Handschutz an (zeigt in Laufrichtung) statt nach oben abzustehen
    if (!hold.oneHand && B.lThumb1 && B.lThumb2) {
      const t1 = B.lThumb1.getWorldPosition(new THREE.Vector3());
      const dir = hold.left === 'vgrip' ? up.clone().multiplyScalar(0.3).addScaledVector(fwd, 1) : fwd.clone().addScaledVector(up, 0.1).addScaledVector(right, 0.45);
      aimBone(B.lThumb1, B.lThumb2.getWorldPosition(new THREE.Vector3()), t1.clone().addScaledVector(dir.normalize(), 0.05));
      if (B.lThumb3) aimBone(B.lThumb2, B.lThumb3.getWorldPosition(new THREE.Vector3()), B.lThumb2.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.04));
    }
  }

  /**
   * Medi-Spritze setzen (wie in Taktik-Shootern): Auto-Injektor in der Faust hochnehmen, Kappe mit dem
   * Daumen abschnippen, ausholen und kraeftig in den eigenen Oberschenkel stechen, halten, herausziehen
   * (Nadelhuelse ausgefahren) und wegwerfen. Bei einem Mitspieler sticht die Hand nach vorne unten.
   * Die Faust nutzt dieselbe Griffhaltung wie das Messer.
   */
  healPose(dt, camera, yaw, heal) {
    this.mixer.update(dt);
    this.placeBody(camera);
    if (!this.syr) { this.syr = makeSyringe(); this.scene.add(this.syr); }
    const B = this.B, V = () => new THREE.Vector3();
    const p = Math.min(1, heal.t / heal.dur);
    // Kamera-Achsen (die Figur dreht mit der Blickrichtung mit)
    const U = new THREE.Vector3(0, 1, 0);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const r = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const k = sampleKeys(heal.target ? STAB_MATE : STAB_SELF, p);
    // kleines Zittern beim Druecken (Feder des Injektors)
    const hold = p > 0.44 && p < 0.76 ? Math.sin(p * 220) * 0.003 : 0;
    const grip = camera.position.clone().addScaledVector(f, k.at[0]).addScaledVector(r, k.at[1]).addScaledVector(u, k.at[2] + hold);
    const ax = V().addScaledVector(f, k.ax[0]).addScaledVector(r, k.ax[1]).addScaledVector(u, k.ax[2]).normalize();
    // Rahmen wie bei einer Waffe: vorne = Nadel, rechts ~ Kamera-rechts, oben senkrecht dazu
    const right = r.clone().addScaledVector(ax, -r.dot(ax)).normalize();
    const up = V().crossVectors(right, ax).normalize();
    const hd = { rF: 0.95, rD: 0.3, rSide: 0.024, rDrop: 0.0 };          // = Messer-Griff
    const fR = ax.clone().multiplyScalar(hd.rF).addScaledVector(up, -hd.rD).normalize();
    const nR = right.clone().negate();
    const tR = V().crossVectors(fR, nR);
    const wristR = grip.clone().addScaledVector(right, hd.rSide).addScaledVector(up, -hd.rDrop).addScaledVector(fR, -0.055);
    // Ellbogen nach unten aussen: Arm kommt von unten ins Bild, die Faust bleibt frei sichtbar
    const poleR = camera.position.clone().addScaledVector(r, 0.45).addScaledVector(u, -1.2).addScaledVector(f, -0.05);
    B.lArm.scale.setScalar(0.0001);                                     // linker Arm aus dem Bild
    solveIK(B.rArm, B.rFore, B.rHand, wristR, poleR);
    if (B.rMid) orientHand(B.rHand, B.rMid, B.rThumb, fR, tR);
    // Injektor an die TATSAECHLICHE Hand haengen (falls die IK nicht ganz hinreicht, bleibt er trotzdem in der Faust)
    const handPos = B.rHand.getWorldPosition(V());
    const inFist = handPos.addScaledVector(fR, 0.055).addScaledVector(right, -hd.rSide);
    this.syr.position.copy(inFist).addScaledVector(ax, 0.01);
    this.syr.quaternion.setFromUnitVectors(U, ax);
    const { cap, shroud } = this.syr.userData;
    // Kappe: mit dem Daumen nach hinten weggeschnippt (fliegt hinten aus der Faust und faellt)
    const flick = sstep(0.24, 0.36, p);
    cap.visible = flick < 0.98;
    cap.position.set(flick * 0.05, -flick * 0.09, 0);
    cap.rotation.z = flick * 2.5;
    shroud.visible = p > 0.5;
    // Finger zur Faust schliessen, Daumen ueber dem Ende
    const q = new THREE.Quaternion();
    for (const fi of this.fingers.R) {
      const a = fi.thumb ? -(p > 0.24 && p < 0.34 ? 0.4 : 1.2) : 1.3;      // Daumen schnippt kurz
      q.setFromAxisAngle(this.curlAxis, a);
      fi.b.quaternion.multiply(q);
    }
  }
}
