// Ego-Ansicht: echte Arme + Haende am Gewehr.
// Ein unsichtbarer Kopf/Beine-loser Klon des Soldaten sitzt an der Kamera; seine Haende
// werden per IK an die Griffpunkte der Waffe gezogen. Schultern drehen nur mit der
// Blickrichtung (yaw), die Waffe neigt sich mit -> Arme folgen natuerlich.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';
import { measure, solveIK, orientHand } from './soldier.js';

const EYE = 1.66;

// Griffhaltung je Waffe: rF/rD = Richtung des rechten Handrueckens (vor/runter), rSide/rDrop = Lage
// der Handflaeche zum Griffpunkt, lDrop = linke Hand unter dem Handschutz, Curl = Fingerkruemmung je Glied
const HOLD = {
  default: { rF: 0.55, rD: 0.8, rSide: 0.028, rDrop: 0.035, lDrop: 0.045, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, trigger: true },
  // Pistole beidhaendig: linke Hand legt sich von links um die rechte Faust
  // Pistole einhaendig an der Huefte (wie in vielen Shootern): rechter Arm von unten rechts, linker Arm aus dem Bild
  PISTOLE: { oneHand: true, rF: 0.45, rD: 0.85, rSide: 0.022, rDrop: 0.03, lSide: 0.045, rCurl: 1.1, lCurl: 1.0, thumb: 0.3, trigger: true, left: 'vgrip' },
  GEWEHR: { rF: 0.75, rD: 0.6, rSide: 0.03, rDrop: 0.02, lDrop: 0.04, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, trigger: true },
  'SCHARFSCHÜTZE': { rF: 0.75, rD: 0.6, rSide: 0.03, rDrop: 0.02, lDrop: 0.04, rCurl: 1.05, lCurl: 1.2, thumb: 0.35, trigger: true },
  SCHROTFLINTE: { reach: 0.04, rF: 0.7, rD: 0.7, rSide: 0.028, rDrop: 0.03, lDrop: 0.05, rCurl: 1.05, lCurl: 1.25, thumb: 0.35, trigger: true },
  // Messer in der Faust: Knoechel entlang des Griffs, Klinge nach vorne
  MESSER: { oneHand: true, rF: 0.95, rD: 0.3, rSide: 0.024, rDrop: 0.0, rCurl: 1.3, thumb: 1.2, trigger: false },
  RAKETE: { reach: 0.1, drop: 0.12, rF: 0.4, rD: 0.9, rSide: 0.026, rDrop: 0.04, lSide: 0.02, rCurl: 1.1, lCurl: 1.1, thumb: 0.3, trigger: true, left: 'vgrip' },
};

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
    this.twist = -0.65;       // Oberkoerper seitlich eingedreht (linke Schulter vorne) wie beim echten Anschlag
    this.offset = new THREE.Vector3(0.0, -0.17, 0.02);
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
    });
    const bone = (n) => char.getObjectByName(`mixamorig${n}`) || char.getObjectByName(`mixamorig:${n}`);
    this.B = {
      rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'),
      lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'),
      rMid: bone('RightHandMiddle1'), lMid: bone('LeftHandMiddle1'),
      rThumb: bone('RightHandThumb2'), lThumb: bone('LeftHandThumb2'),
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
    // Kopf und Beine "wegklappen" -> man sieht nur Arme, Haende und (beim Runterschauen) die Brust
    for (const n of ['Head', 'Neck', 'LeftUpLeg', 'RightUpLeg']) bone(n)?.scale.setScalar(0.0001);
    this.mixer = new THREE.AnimationMixer(char);
    const idle = assets.soldier.animations.find((a) => a.name === 'Idle');
    if (idle) this.mixer.clipAction(idle).play();
    this.rig = rig;
    this.baseY = char.position.y;
    this.scene.add(rig);
  }

  update(dt, camera, yaw, weapons, visible, heal = null) {
    if (!this.rig) return;
    this.rig.visible = visible && (!!heal || !!weapons.gripR);
    if (this.syr) this.syr.visible = this.rig.visible && !!heal;
    if (!this.rig.visible) return;
    if (heal) { this.healPose(dt, camera, yaw, heal); return; }
    this.mixer.update(dt);
    this.rig.position.copy(camera.position);
    this.rig.rotation.set(0, yaw + Math.PI + this.twist, 0);
    const hold = HOLD[weapons.spec.name] || HOLD.default;
    // Weit vorne liegende Griffe (Pistole mit gestreckten Armen, Pumpe, RPG): Schultern etwas vor,
    // sonst reichen die Arme (0,47 m) nicht bis dorthin (Figur ist um 180 Grad gedreht -> +z = vorne)
    this.char.position.x = this.offset.x; this.char.position.z = this.offset.z + (hold.reach || 0);
    // drop: Oberkoerper tiefer setzen, damit die Brust nicht ins Bild ragt (RPG liegt hoch auf der Schulter)
    this.char.position.y = this.baseY + this.offset.y - (hold.drop || 0);
    this.rig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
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
    if (hold.left === 'vgrip') {
      fL = fwd.clone().multiplyScalar(hold.rF).addScaledVector(up, -hold.rD).normalize();
      nL = right.clone();
      wristL = gL.clone().addScaledVector(right, -hold.lSide).addScaledVector(up, -0.03).addScaledVector(fL, -0.055);
    } else {
      fL = right.clone().multiplyScalar(0.5).addScaledVector(fwd, 0.55).addScaledVector(up, 0.3).normalize();
      nL = up.clone();
      wristL = gL.clone().addScaledVector(up, -hold.lDrop).addScaledVector(fL, -0.06);
    }
    const tL = new THREE.Vector3().crossVectors(nL, fL);                  // linke Hand: Daumen = Handflaeche x Finger
    // Ellbogen-Richtung: rechts nach unten-aussen, links nach unten
    const poleR = this.rig.localToWorld(new THREE.Vector3(-0.6, -0.9, 0.0));
    const poleL = this.rig.localToWorld(new THREE.Vector3(0.1, -1.0, 0.3));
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
    this.rig.position.copy(camera.position);
    this.rig.rotation.set(0, yaw + Math.PI + this.twist, 0);
    // Schulter etwas hoeher und weiter vor (sonst reicht der Arm nicht bis ins Bild, Arm ist nur ~0,47 m lang)
    this.char.position.set(this.offset.x, this.baseY + this.offset.y + 0.03, this.offset.z + 0.13);
    this.rig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    if (!this.syr) { this.syr = makeSyringe(); this.scene.add(this.syr); }
    const B = this.B, V = () => new THREE.Vector3();
    const p = Math.min(1, heal.t / heal.dur);
    // Blickrichtung mit begrenzter Neigung (Schultern drehen nur mit yaw -> Hand bleibt erreichbar)
    const dir = camera.getWorldDirection(V());
    const pit = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), -0.5, 0.35);
    const U = new THREE.Vector3(0, 1, 0);
    const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(Math.cos(pit)).addScaledVector(U, Math.sin(pit));
    const r = V().crossVectors(f, U).normalize();
    const u = V().crossVectors(r, f).normalize();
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
