// Ego-Ansicht: echte Arme + Haende am Gewehr.
// Ein unsichtbarer Kopf/Beine-loser Klon des Soldaten sitzt an der Kamera; seine Haende
// werden per IK an die Griffpunkte der Waffe gezogen. Schultern drehen nur mit der
// Blickrichtung (yaw), die Waffe neigt sich mit -> Arme folgen natuerlich.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';
import { measure, solveIK, aimBone } from './soldier.js';

const EYE = 1.66;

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
    };
    // Fingerglieder zum Krummen (Faust um den Griff)
    this.fingers = { R: [], L: [] };
    for (const side of ['Right', 'Left']) {
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        for (let k = 1; k <= 3; k++) { const b = bone(`${side}Hand${f}${k}`); if (b) this.fingers[side[0]].push(b); }
      }
      for (let k = 2; k <= 3; k++) { const b = bone(`${side}HandThumb${k}`); if (b) this.fingers[side[0]].push({ thumb: true, b }); }
    }
    this.curl = 1.15;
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
    this.char.position.x = this.offset.x; this.char.position.z = this.offset.z;
    this.char.position.y = this.baseY + this.offset.y;
    this.rig.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const B = this.B;
    const gR = weapons.gripR.getWorldPosition(this.tmpA).clone();
    const gL = weapons.gripL.getWorldPosition(this.tmpB).clone();
    // Ellbogen-Richtung: rechts nach unten-aussen, links nach unten
    const poleR = this.rig.localToWorld(new THREE.Vector3(-0.6, -0.9, 0.0));
    const poleL = this.rig.localToWorld(new THREE.Vector3(0.1, -1.0, 0.3));
    solveIK(B.rArm, B.rFore, B.rHand, gR, poleR);
    solveIK(B.lArm, B.lFore, B.lHand, gL, poleL);
    // Haende ausrichten: rechts entlang des Gewehrs nach vorne, links quer unter den Handschutz
    const fwd = weapons.muzzleWorld().sub(gR).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(camera.quaternion);
    if (B.rMid) aimBone(B.rHand, B.rMid.getWorldPosition(new THREE.Vector3()), gR.clone().addScaledVector(fwd, 0.08).addScaledVector(down, 0.06));
    if (B.lMid) aimBone(B.lHand, B.lMid.getWorldPosition(new THREE.Vector3()), gL.clone().addScaledVector(right, 0.09).addScaledVector(fwd, 0.03).addScaledVector(down, 0.02));
    // Finger um den Griff schliessen
    const q = new THREE.Quaternion();
    for (const side of ['R', 'L']) {
      const sign = side === 'R' ? 1 : -1;
      for (const f of this.fingers[side]) {
        const b = f.thumb ? f.b : f;
        q.setFromAxisAngle(this.curlAxis, (f.thumb ? 0.5 : this.curl) * sign);
        b.quaternion.multiply(q);
      }
    }
  }
}
