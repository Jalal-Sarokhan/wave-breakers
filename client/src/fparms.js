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

  update(dt, camera, yaw, weapons, visible) {
    if (!this.rig) return;
    this.rig.visible = visible && !!weapons.gripR;
    if (!this.rig.visible) return;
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
}
