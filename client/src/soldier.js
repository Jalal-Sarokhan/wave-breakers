// Realistischer Soldat: animiertes Mixamo-Modell (Idle/Walk/Run) mit echtem Gewehr.
// Die Arme werden per Inverser Kinematik (IK) an das Gewehr gezogen -> er haelt es
// beim Laufen wirklich fest und zielt auf sein Ziel. Gleiche Schnittstelle wie makeSoldier().
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';

const HEIGHT = 1.82;                 // Koerpergroesse in Metern
const RIFLE_LEN = 1.12;
let base = null;                     // einmal berechnete Masse des Original-Modells

export function measure() {
  if (base) return base;
  const src = assets.soldier.scene;
  src.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(src, true);
  const h = box.max.y - box.min.y;
  const rb = new THREE.Box3().setFromObject(assets.rifle, true);
  base = { scale: HEIGHT / h, minY: box.min.y, rifleMinX: rb.min.x, rifleLen: rb.max.x - rb.min.x };
  return base;
}

// ---------------------------------------------------------------- IK-Hilfen
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _bq = new THREE.Quaternion();

/** Dreht bone so, dass sein Kind (childPos) Richtung desired zeigt (alles in Weltkoordinaten). */
export function aimBone(bone, childPos, desired) {
  bone.getWorldPosition(_a);
  const from = _b.copy(childPos).sub(_a).normalize();
  const to = _c.copy(desired).sub(_a).normalize();
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(from, to);
  bone.getWorldQuaternion(_bq);
  bone.parent.getWorldQuaternion(_pq);
  _bq.premultiply(_q);
  bone.quaternion.copy(_pq.invert().multiply(_bq));
  bone.updateMatrixWorld(true);
}

const _s = new THREE.Vector3(), _e = new THREE.Vector3(), _h = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
/** Zwei-Knochen-IK (Oberarm/Unterarm bzw. Oberschenkel/Unterschenkel). */
export function solveIK(upper, lower, end, target, pole) {
  upper.getWorldPosition(_s);
  lower.getWorldPosition(_e);
  end.getWorldPosition(_h);
  const l1 = _s.distanceTo(_e), l2 = _e.distanceTo(_h);
  _d.copy(target).sub(_s);
  const dist = THREE.MathUtils.clamp(_d.length(), 0.05, (l1 + l2) * 0.999);
  _d.normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _p.copy(pole).sub(_s);
  _p.addScaledVector(_d, -_p.dot(_d)).normalize();
  const elbow = _t.copy(_s).addScaledVector(_d, cosA * l1).addScaledVector(_p, sinA * l1);
  aimBone(upper, _e, elbow);
  end.getWorldPosition(_h);
  const goal = _c.copy(_s).addScaledVector(_d, dist);
  aimBone(lower, _h, goal.clone());
}

// ---------------------------------------------------------------- Soldat
export function makeRealSoldier(opts = {}) {
  const m = measure();
  const root = new THREE.Group();
  const body = new THREE.Group();          // fuer Umfallen/Hinlegen
  root.add(body);

  const char = SkeletonUtils.clone(assets.soldier.scene);
  char.scale.setScalar(m.scale);
  char.position.y = -m.minY * m.scale;
  char.rotation.y = Math.PI;               // Modell schaut nach -Z -> umdrehen (+Z = vorne)
  body.add(char);

  // Material pro Figur (Toenung je Gegnertyp + Treffer-Aufblitzen)
  // weisse Ruestung -> Tarnfarbe: Oliv als Grundton, dazu die Typ-/Spielerfarbe
  const tint = new THREE.Color(opts.boss ? 0x4a2a5c : 0x7a8058)
    .lerp(new THREE.Color(opts.body ?? 0x7a8058), opts.boss ? 0.3 : opts.player ? 0.45 : 0.3);
  const mats = [];
  char.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    if (!/visor/i.test(o.material.name)) o.material.color.copy(tint);
    else if (opts.boss) { o.material.emissive = new THREE.Color(0xff2040); o.material.emissiveIntensity = 0.8; }
    mats.push(o.material);
  });

  const bone = (n) => char.getObjectByName(`mixamorig${n}`) || char.getObjectByName(`mixamorig:${n}`);
  const B = {
    hips: bone('Hips'), spine: bone('Spine1'), spine2: bone('Spine2'), head: bone('Head'),
    rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'),
    lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'),
    rUp: bone('RightUpLeg'), rLeg: bone('RightLeg'), rFoot: bone('RightFoot'),
    lUp: bone('LeftUpLeg'), lLeg: bone('LeftLeg'), lFoot: bone('LeftFoot'),
  };
  const hipsRestY = B.hips.position.y;

  // Animationen
  const mixer = new THREE.AnimationMixer(char);
  const clip = (n) => assets.soldier.animations.find((a) => a.name === n);
  const actions = { idle: mixer.clipAction(clip('Idle')), walk: mixer.clipAction(clip('Walk')), run: mixer.clipAction(clip('Run')) };
  for (const a of Object.values(actions)) { a.play(); a.setEffectiveWeight(0); }
  actions.idle.setEffectiveWeight(1);
  mixer.update(Math.random() * 2);
  const weights = { idle: 1, walk: 0, run: 0 };

  // Gewehr (Poly Haven) - liegt entlang +X im Original, Lauf am +X-Ende
  const rifle = assets.rifle.clone(true);
  const rs = RIFLE_LEN / m.rifleLen;
  rifle.scale.setScalar(rs);
  rifle.rotation.y = -Math.PI / 2;         // +X -> +Z (nach vorne)
  rifle.position.z = -m.rifleMinX * rs;    // Kolben-Ende an den Ursprung
  if (!opts.scope) rifle.traverse((o) => { if (/scope/i.test(o.name)) o.visible = false; });
  const rifleHolder = new THREE.Group();   // Ursprung = Kolben an der Schulter
  rifleHolder.add(rifle);
  body.add(rifleHolder);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.05, RIFLE_LEN + 0.03);
  rifleHolder.add(muzzle);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffdc64, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  muzzle.add(flash);
  // Griffpunkte: rechte Hand am Pistolengriff/Abzug, linke Hand vorne am Handschutz
  const gripR = new THREE.Object3D(); gripR.position.set(0.0, -0.06, 0.3); rifleHolder.add(gripR);
  const gripL = new THREE.Object3D(); gripL.position.set(0.0, -0.035, 0.64); rifleHolder.add(gripL);

  root.scale.setScalar(opts.scale ?? 1);
  const state = { flash: 0, muzzle: 0, speed: 0 };
  const tmpT = new THREE.Vector3(), tmpP = new THREE.Vector3();

  function blendTo(dt, speed) {
    const target = speed < 0.3 ? 'idle' : speed < 3.8 ? 'walk' : 'run';
    const k = Math.min(1, dt * 6);
    for (const n of Object.keys(weights)) {
      weights[n] += ((n === target ? 1 : 0) - weights[n]) * k;
      actions[n].setEffectiveWeight(weights[n]);
    }
    actions.walk.timeScale = THREE.MathUtils.clamp(speed / 1.8, 0.6, 1.8);
    actions.run.timeScale = THREE.MathUtils.clamp(speed / 5.5, 0.7, 1.5);
  }

  return {
    root, body, muzzle, head: B.head, arms: rifleHolder, spine: B.spine,
    animate(dt, speed, aimPitch = 0, stance = 'stand', dead = false) {
      state.speed += (speed - state.speed) * Math.min(1, dt * 8);
      blendTo(dt, dead ? 0 : state.speed);
      mixer.update(dt);
      const crouch = stance === 'crouch';
      if (stance === 'prone') { body.rotation.x = Math.PI / 2 - 0.05; body.position.set(0, 0.25, -0.9); }
      else { body.rotation.x = 0; body.position.set(0, 0, 0); }
      // Haltung: geduckt -> Huefte runter, Beine per IK auf den Boden
      B.hips.position.y = hipsRestY * (crouch ? 0.66 : 1);
      // Gewehr-Kolben in der RECHTEN Schulter (Blick +Z -> rechts = -X), Richtung Ziel geneigt.
      // Beim Rennen: Gewehr gesenkt und schraeg vor dem Koerper ("low ready").
      const run = weights.run;
      const sy = crouch ? 1.06 : 1.4;
      rifleHolder.position.set(-0.15 + run * 0.05, sy - run * 0.14, 0.04 + run * 0.06);
      rifleHolder.rotation.set(-THREE.MathUtils.clamp(aimPitch, -0.9, 0.9) * (1 - run) + run * 0.55, 0.05 + run * 0.45, run * 0.25);
      if (!dead && B.spine) B.spine.rotation.x += -aimPitch * 0.3;
      char.updateMatrixWorld(true);
      rifleHolder.updateMatrixWorld(true);
      if (crouch) {
        for (const [up, leg, foot, sx] of [[B.rUp, B.rLeg, B.rFoot, -1], [B.lUp, B.lLeg, B.lFoot, 1]]) {
          body.localToWorld(tmpT.set(sx * 0.13, 0.1, sx > 0 ? 0.15 : -0.25));
          body.localToWorld(tmpP.set(sx * 0.15, 0.5, 1.5));
          solveIK(up, leg, foot, tmpT.clone(), tmpP.clone());
        }
      }
      if (!dead) {
        // Ellbogen: rechts nach unten-aussen, links nach unten unter das Gewehr
        solveIK(B.rArm, B.rFore, B.rHand, gripR.getWorldPosition(tmpT).clone(), body.localToWorld(tmpP.set(-0.75, sy - 0.55, -0.15)).clone());
        solveIK(B.lArm, B.lFore, B.lHand, gripL.getWorldPosition(tmpT).clone(), body.localToWorld(tmpP.set(0.25, sy - 0.75, 0.35)).clone());
      }
      if (state.muzzle > 0) {
        state.muzzle = Math.max(0, state.muzzle - dt);
        flash.material.opacity = state.muzzle / 0.08;
        flash.scale.setScalar(0.6 + Math.random() * 0.9);
      }
      if (state.flash > 0) {
        state.flash = Math.max(0, state.flash - dt);
        const k = (state.flash / 0.15) * 0.7;
        for (const mm of mats) if (!/visor/i.test(mm.name)) mm.emissive.setRGB(k, k * 0.9, k * 0.9);
      }
    },
    shootFlash(color = 0xffdc64) { flash.material.color.setHex(color); state.muzzle = 0.08; },
    hitFlash() { state.flash = 0.15; },
    dispose() {
      mixer.stopAllAction();
      for (const mm of mats) mm.dispose();
    },
  };
}
