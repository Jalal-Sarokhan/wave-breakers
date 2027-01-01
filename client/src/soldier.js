// Realistischer Soldat: animiertes Mixamo-Modell (Idle/Walk/Run) mit echtem Gewehr.
// Die Arme werden per Inverser Kinematik (IK) an das Gewehr gezogen -> er haelt es
// beim Laufen wirklich fest und zielt auf sein Ziel. Gleiche Schnittstelle wie makeSoldier().
import * as THREE from 'three';
import { mergeStaticParts } from './perfutil.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';
import { makeGun } from './guns.js';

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

/**
 * Hand komplett ausrichten: Handruecken (Gelenk -> Mittelfinger-Ansatz) zeigt nach fingerDir,
 * der Daumen so gut wie moeglich nach thumbDir (Drehung um die Handachse). Sonst ist nur eine
 * Achse festgelegt und die Handflaeche zeigt zufaellig nach oben/aussen.
 */
const _o1 = new THREE.Vector3(), _o2 = new THREE.Vector3(), _o3 = new THREE.Vector3(), _oq = new THREE.Quaternion();
export function orientHand(hand, mid, thumb, fingerDir, thumbDir) {
  hand.getWorldPosition(_a);
  aimBone(hand, mid.getWorldPosition(_o1), _o2.copy(_a).add(fingerDir));
  if (!thumb) return;
  const axis = _o3.copy(fingerDir).normalize();
  const cur = thumb.getWorldPosition(_o1).sub(hand.getWorldPosition(_a));
  cur.addScaledVector(axis, -cur.dot(axis));
  const want = _o2.copy(thumbDir).addScaledVector(axis, -thumbDir.dot(axis));
  if (cur.lengthSq() < 1e-10 || want.lengthSq() < 1e-10) return;
  cur.normalize(); want.normalize();
  const ang = Math.atan2(_c.crossVectors(cur, want).dot(axis), cur.dot(want));
  hand.getWorldQuaternion(_bq);
  hand.parent.getWorldQuaternion(_pq);
  _bq.premultiply(_oq.setFromAxisAngle(axis, ang));
  hand.quaternion.copy(_pq.invert().multiply(_bq));
  hand.updateMatrixWorld(true);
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


// ---------------------------------------------------------------- Tarnmuster
// Je Gegnertyp ein eigenes Muster (man erkennt den Typ weiterhin von weitem).
const CAMO = {
  GEWEHR: [0x5b6340, 0x3e4a2c, 0x6e5a3c, 0x23251d],          // Wald
  SMG: [0xb8a27a, 0x9a845c, 0x7a6a4c, 0xd0c09a],             // Wueste
  SCHROTFLINTE: [0x6a5236, 0x4a3a26, 0x7a6a44, 0x2a241a],    // Braun/Dschungel
  'SCHARFSCHÜTZE': [0x4a5a32, 0x33422a, 0x5f6e3c, 0x232c1a], // Tarngruen
  RAKETE: [0x8a8c8e, 0x5a5c60, 0x3a3c40, 0xa8aaac],          // Stadt
  'BOSS-KANONE': [0x2a2430, 0x3e2c4a, 0x17141b, 0x4a3a56],    // Nacht
};
function camoPalette(opts) {
  if (opts.player) {
    const pc = new THREE.Color(opts.body ?? 0x3fa9f5);
    return CAMO.GEWEHR.map((c, i) => new THREE.Color(c).lerp(pc, i === 1 ? 0.45 : 0.18));
  }
  return (CAMO[opts.weapon] || CAMO.GEWEHR).map((c) => new THREE.Color(c));
}
function camoMaterial(base, palette, scale) {
  const mat = base.clone();
  mat.color.set(0xffffff);
  mat.roughness = 0.85;
  mat.metalness = 0.05;
  const uniforms = {
    uC0: { value: palette[0] }, uC1: { value: palette[1] }, uC2: { value: palette[2] }, uC3: { value: palette[3] },
    uCamoScale: { value: scale },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCamoPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamoPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCamoPos;
        uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform float uCamoScale;
        float ch(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float cn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 q = vCamoPos * uCamoScale;
          float a = cn(q) * 0.65 + cn(q * 2.3 + 7.1) * 0.35;
          float b = cn(q * 1.7 + 19.3) * 0.6 + cn(q * 3.9 + 3.3) * 0.4;
          vec3 camo = uC0;
          camo = mix(camo, uC1, step(0.52, a));
          camo = mix(camo, uC2, step(0.6, b) * (1.0 - step(0.62, a)));
          camo = mix(camo, uC3, step(0.7, a) * step(0.45, b));
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = camo * (0.45 + 0.75 * lum);   // Details der Original-Textur bleiben sichtbar
        }`);
  };
  mat.customProgramCacheKey = () => 'soldier-camo';
  return mat;
}

/** Bone um die Welt-Hochachse drehen (fuer Oberkoerper-Drehung). */
const _wq = new THREE.Quaternion(), _pq2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function rotateBoneWorld(bone, axis, angle) {
  if (!bone || !angle) return;
  bone.parent.getWorldQuaternion(_pq2);
  _wq.setFromAxisAngle(axis, angle);
  const local = _pq2.clone().invert().multiply(_wq).multiply(_pq2);
  bone.quaternion.premultiply(local);
}

/** Ausruestung (Rucksack, Taschen, Antenne) fest an einen Knochen haengen, Masse in Koerper-Metern. */
function attachGear(body, bone, build) {
  body.updateMatrixWorld(true);
  const g = new THREE.Group();
  build(g);
  const bw = new THREE.Vector3(), bq = new THREE.Quaternion(), bs = new THREE.Vector3();
  bone.matrixWorld.decompose(bw, bq, bs);
  const bodyQ = body.getWorldQuaternion(new THREE.Quaternion());
  g.position.copy(bone.worldToLocal(body.localToWorld(new THREE.Vector3())));
  g.quaternion.copy(bq.clone().invert().multiply(bodyQ));
  const bodyS = body.getWorldScale(new THREE.Vector3());
  g.scale.set(bodyS.x / bs.x, bodyS.y / bs.y, bodyS.z / bs.z);
  bone.add(g);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  mergeStaticParts(g);   // Rucksack/Taschen: ein Mesh je Material
  return g;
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

  // Material pro Figur: Tarnmuster je Gegnertyp, dunkle Schutzbrille statt Sci-Fi-Visier
  const palette = camoPalette(opts);
  const mats = [];
  char.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    if (/visor/i.test(o.material.name)) {
      o.material = new THREE.MeshStandardMaterial({ color: 0x0d1014, metalness: 0.6, roughness: 0.12, envMapIntensity: 1.5 });
      if (opts.boss) { o.material.emissive = new THREE.Color(0xff2040); o.material.emissiveIntensity = 0.8; }
      o.material.name = 'visor';
    } else {
      // Mesh-Einheiten -> Meter: Geometrie-Hoehe entspricht der Koerpergroesse; ca. 3 Flecken pro Meter
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const gb = o.geometry.boundingBox;
      const unitsPerMeter = Math.max(gb.max.x - gb.min.x, gb.max.y - gb.min.y, gb.max.z - gb.min.z) / HEIGHT;
      o.material = camoMaterial(o.material, palette, 3.2 / unitsPerMeter);
    }
    mats.push(o.material);
  });
  const bone = (n) => char.getObjectByName(`mixamorig${n}`) || char.getObjectByName(`mixamorig:${n}`);
  const B = {
    hips: bone('Hips'), spine0: bone('Spine'), spine: bone('Spine1'), spine2: bone('Spine2'), head: bone('Head'),
    rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'),
    lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'),
    rUp: bone('RightUpLeg'), rLeg: bone('RightLeg'), rFoot: bone('RightFoot'),
    lUp: bone('LeftUpLeg'), lLeg: bone('LeftLeg'), lFoot: bone('LeftFoot'),
  };
  const hipsRestY = B.hips.position.y;
  // Fingerglieder (zum Zugreifen) und Mittelfinger-Ansatz (zum Ausrichten der Hand)
  const fingers = { R: [], L: [] };
  for (const side of ['Right', 'Left']) {
    for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
      for (let k = 1; k <= 3; k++) { const b = bone(`${side}Hand${f}${k}`); if (b) fingers[side[0]].push({ b, a: 1.15 }); }
    }
    for (let k = 2; k <= 3; k++) { const b = bone(`${side}HandThumb${k}`); if (b) fingers[side[0]].push({ b, a: 0.5 }); }
  }
  const midR = bone('RightHandMiddle1'), midL = bone('LeftHandMiddle1');
  const curlAxis = new THREE.Vector3(0, 0, 1), curlQ = new THREE.Quaternion();
  const grip = () => {
    for (const side of ['R', 'L']) {
      const sign = side === 'R' ? 1 : -1;
      for (const f of fingers[side]) f.b.quaternion.multiply(curlQ.setFromAxisAngle(curlAxis, f.a * sign));
    }
  };


  // Animationen
  const mixer = new THREE.AnimationMixer(char);
  const clip = (n) => assets.soldier.animations.find((a) => a.name === n);
  const actions = { idle: mixer.clipAction(clip('Idle')), walk: mixer.clipAction(clip('Walk')), run: mixer.clipAction(clip('Run')) };
  for (const a of Object.values(actions)) { a.play(); a.setEffectiveWeight(0); }
  actions.idle.setEffectiveWeight(1);
  mixer.update(Math.random() * 2);
  const weights = { idle: 1, walk: 0, run: 0 };

  // ---- Ausruestung: Rucksack mit Schlafrolle + Antenne, Magazintaschen an der Weste
  const fabric = new THREE.MeshStandardMaterial({ color: palette[1].clone().multiplyScalar(0.9), roughness: 0.95 });
  const fabric2 = new THREE.MeshStandardMaterial({ color: palette[0].clone().multiplyScalar(0.8), roughness: 0.95 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x1e1f1a, roughness: 0.9 });
  const gearMesh = (g, geo, mm, x, y, z) => { const o = new THREE.Mesh(geo, mm); o.position.set(x, y, z); g.add(o); return o; };
  if (B.spine2) {
    attachGear(body, B.spine2, (g) => {
      gearMesh(g, new THREE.BoxGeometry(0.34, 0.42, 0.18), fabric, 0, 1.3, -0.24);
      gearMesh(g, new THREE.BoxGeometry(0.28, 0.16, 0.06), fabric2, 0, 1.2, -0.35);
      const roll = gearMesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.38, 12).rotateZ(Math.PI / 2), fabric2, 0, 1.56, -0.24);
      roll.castShadow = true;
      gearMesh(g, new THREE.CylinderGeometry(0.004, 0.004, 0.65, 5), strap, 0.13, 1.82, -0.28);
      for (const sx of [-1, 1]) gearMesh(g, new THREE.BoxGeometry(0.04, 0.46, 0.02), strap, sx * 0.1, 1.33, 0.14);
    });
  }
  if (B.spine) {
    attachGear(body, B.spine, (g) => {
      for (const x of [-0.11, 0, 0.11]) gearMesh(g, new THREE.BoxGeometry(0.085, 0.12, 0.05), fabric, x, 1.13, 0.17);
      gearMesh(g, new THREE.BoxGeometry(0.36, 0.05, 0.26), strap, 0, 1.0, 0.0);
    });
  }

  // Waffe (guns.js): Kolben am Ursprung des Halters = rechte Schulter, Lauf nach vorne (+Z)
  const rifleHolder = new THREE.Group();
  body.add(rifleHolder);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffdc64, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  let gun = null, gripR = null, gripL = null, gunName = null;
  const muzzle = new THREE.Object3D();      // folgt der Muendung der aktuellen Waffe
  function setWeapon(name) {
    if (name === gunName) return;
    gunName = name;
    if (gun) rifleHolder.remove(gun.group);
    gun = makeGun(name);
    // unbewegte Waffenteile verschmelzen (Vorderschaft, Griffpunkte, Muendung bleiben einzeln)
    mergeStaticParts(gun.group, Object.values(gun).filter((v) => v && v.isObject3D && v !== gun.group));
    gun.group.rotation.y = Math.PI;           // Modelle zeigen nach -Z -> umdrehen
    gun.group.position.set(-gun.view.x, gun.view.y * 0.8, -gun.view.z);   // RPG liegt auf der Schulter
    if (gun.melee) gun.group.position.set(0.02, -0.3, 0.34);               // Messer vor der Brust statt an der Schulter
    rifleHolder.add(gun.group);
    gun.muzzle.add(muzzle);
    muzzle.add(flash);
    gripR = gun.gripR; gripL = gun.gripL;
  }
  setWeapon(opts.weapon || (opts.scope ? 'SCHARFSCHÜTZE' : 'GEWEHR'));

  root.scale.setScalar(opts.scale ?? 1);
  const state = { flash: 0, muzzle: 0, speed: 0, twist: 0, flinch: 0, drop: 0, up: 1, raiseT: 0 };
  const tmpT = new THREE.Vector3(), tmpP = new THREE.Vector3();

  function blendTo(dt, speed) {
    const target = speed < 0.3 ? 'idle' : speed < 3.8 ? 'walk' : 'run';
    const k = Math.min(1, dt * 6);
    for (const n of Object.keys(weights)) {
      weights[n] += ((n === target ? 1 : 0) - weights[n]) * k;
      actions[n].setEffectiveWeight(weights[n]);
    }
    actions.walk.timeScale = THREE.MathUtils.clamp(speed / 1.8, 0.6, 1.8) * (state.back ? -1 : 1);
    actions.run.timeScale = THREE.MathUtils.clamp(speed / 5.5, 0.7, 1.5);
  }

  return {
    root, body, muzzle, head: B.head, arms: rifleHolder, spine: B.spine, setWeapon,
    animate(dt, speed, aimPitch = 0, stance = 'stand', dead = false, moveAngle = 0, seat = null) {
      const sit = !dead && stance === 'sit' && seat;
      state.speed += (speed - state.speed) * Math.min(1, dt * 8);
      // Laufrichtung relativ zur Blickrichtung: Beine laufen dorthin, Oberkoerper bleibt beim Ziel
      let want = dead || state.speed < 0.6 ? 0 : Math.atan2(Math.sin(moveAngle), Math.cos(moveAngle));
      state.back = Math.abs(want) > 1.95;
      if (state.back) want -= Math.sign(want) * Math.PI;
      want = THREE.MathUtils.clamp(want, -1.2, 1.2);
      state.twist += (want - state.twist) * Math.min(1, dt * 7);
      const swim = !dead && (stance === 'swim' || stance === 'dive');
      const climb = !dead && stance === 'climb';
      if (climb) state.climbT = (state.climbT || 0) + dt * 4.2;
      blendTo(dt, dead || swim || climb || sit ? 0 : state.speed);
      mixer.update(dt);
      const crouch = stance === 'crouch';
      // Schwimmen: 0 = Wassertreten (aufrecht), 1 = Kraulen (waagerecht)
      const swimK = state.swimK = THREE.MathUtils.lerp(state.swimK || 0, swim ? Math.min(1, state.speed / 1.4) : 0, Math.min(1, dt * 3));
      if (swim) state.swimT = (state.swimT || 0) + dt * (1.6 + Math.min(3, state.speed) * 0.9);
      const holding = !dead && seat?.hands;          // Haende am Lenker / Steuer / MG
      rifleHolder.visible = !swim && !climb && !holding;
      if (stance === 'prone') { body.rotation.x = Math.PI / 2 - 0.05; body.position.set(0, 0.25, -0.9); }
      else if (swim) {
        body.rotation.x = THREE.MathUtils.lerp(0.22, Math.PI / 2 - 0.22, swimK) + (stance === 'dive' ? 0.3 * swimK : 0);
        body.position.set(0, THREE.MathUtils.lerp(0, 1.2, swimK) + Math.sin(state.swimT * 2) * 0.03, THREE.MathUtils.lerp(0, -0.85, swimK));
      }
      else if (sit) { body.rotation.x = seat.lean || 0; body.position.set(0, 0, 0); }
      else { body.rotation.x = 0; body.position.set(0, 0, 0); }
      // Haltung: geduckt -> Huefte runter, Beine per IK auf den Boden
      B.hips.position.y = hipsRestY;
      if (sit || (crouch && !dead)) {
        // Huefte absenken: Sitzflaeche bzw. Hocke (Achsen des Skeletts sind gedreht -> ueber Weltkoordinaten)
        char.updateMatrixWorld(true);
        const hp = body.worldToLocal(B.hips.getWorldPosition(new THREE.Vector3()));
        hp.y = sit ? seat.sitH : 0.6; hp.z -= sit ? 0.08 : 0.14;
        B.hips.position.copy(B.hips.parent.worldToLocal(body.localToWorld(hp)));
        if (crouch && !sit) {
          // Oberkoerper leicht nach vorne (Schwerpunkt ueber den Fuessen)
          char.updateMatrixWorld(true);
          const rt = new THREE.Vector3(1, 0, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
          rotateBoneWorld(B.spine0, rt, 0.18);
          rotateBoneWorld(B.spine, rt, 0.12);
        }
      }
      // Gewehr-Kolben in der RECHTEN Schulter (Blick +Z -> rechts = -X), Richtung Ziel geneigt.
      // Beim Rennen: Gewehr gesenkt und schraeg vor dem Koerper ("low ready").
      const run = weights.run;
      let sy = sit ? seat.sitH + 0.42 : crouch ? 1.06 : 1.4;
      if (!dead) rifleHolder.position.set(-0.15 + run * 0.05, sy - run * 0.14, 0.04 + run * 0.06);
      if (!dead) rifleHolder.rotation.set(-THREE.MathUtils.clamp(aimPitch, -0.9, 0.9) * (1 - run) + run * 0.55, 0.05 + run * 0.45, run * 0.25);
      // sitzender Mitfahrer: Becken bleibt im Sitz, nur Oberkoerper + Waffe drehen zum Ziel
      const aimYaw = sit && !seat.hands ? THREE.MathUtils.clamp(seat.aimYaw || 0, -1.7, 1.7) : 0;
      if (aimYaw) {
        const rp = rifleHolder.position, c = Math.cos(aimYaw), s2 = Math.sin(aimYaw);
        rifleHolder.position.set(rp.x * c + rp.z * s2, rp.y, -rp.x * s2 + rp.z * c);
        rifleHolder.rotation.order = 'YXZ';
        rifleHolder.rotation.y += aimYaw;
      } else rifleHolder.rotation.order = 'XYZ';
      if (!dead && !swim && !climb && !holding && B.spine) B.spine.rotation.x += -aimPitch * 0.3;
      // Unterkoerper drehen, Wirbelsaeule gegendrehen
      char.rotation.y = Math.PI + state.twist;
      char.updateMatrixWorld(true);
      if (state.twist) {
        rotateBoneWorld(B.spine0, _up, -state.twist * 0.4);
        rotateBoneWorld(B.spine, _up, -state.twist * 0.35);
        rotateBoneWorld(B.spine2, _up, -state.twist * 0.25);
      }
      // Treffer: kurzes Zusammenzucken
      if (state.flinch > 0) {
        state.flinch = Math.max(0, state.flinch - dt * 5);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
        rotateBoneWorld(B.spine2, right, Math.sin(state.flinch * Math.PI) * 0.35);
      }
      // Echter Anschlag: Oberkoerper seitlich eingedreht (linke Schulter vorne), Kolben in der
      // Schultertasche, Wange am Schaft. Wer laeuft und nicht schiesst, traegt die Waffe gesenkt
      // ("low ready"); stehen bleiben oder schiessen -> Waffe hoch.
      if (!dead && !sit && !swim && !climb && !holding) {
        state.raiseT = Math.max(0, state.raiseT - dt);
        const wantUp = run > 0.5 || state.lowered ? 0 : state.raiseT > 0 || state.speed < 0.6 ? 1 : 0;
        state.up += (wantUp - state.up) * Math.min(1, dt * (wantUp > state.up ? 8 : 2.5));
        const up = state.up, low = (1 - up) * (1 - run);
        char.updateMatrixWorld(true);
        const bq = body.getWorldQuaternion(new THREE.Quaternion());
        const bUp = new THREE.Vector3(0, 1, 0).applyQuaternion(bq);
        const bSide = new THREE.Vector3(1, 0, 0).applyQuaternion(bq);
        const bFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bq);
        const blade = 0.5 * up + 0.3 * low + 0.15 * run;
        rotateBoneWorld(B.spine, bUp, -blade * 0.45);
        rotateBoneWorld(B.spine2, bUp, -blade * 0.55);
        // Kopf schaut weiter geradeaus und legt sich im Anschlag an den Schaft
        rotateBoneWorld(B.head, bUp, blade * 0.9);
        rotateBoneWorld(B.head, bSide, 0.22 * up);
        rotateBoneWorld(B.head, bFwd, 0.16 * up);
        char.updateMatrixWorld(true);
        const sh = body.worldToLocal(B.rArm.getWorldPosition(new THREE.Vector3()));
        // Schultertasche: etwas innen, vor und (im Anschlag) ueber dem Schultergelenk
        rifleHolder.position.set(sh.x + 0.07 + run * 0.04, sh.y + 0.07 * up - 0.05 * low - 0.12 * run, sh.z + 0.08 + run * 0.06);
        rifleHolder.rotation.order = 'XYZ';
        rifleHolder.rotation.set(-THREE.MathUtils.clamp(aimPitch, -0.9, 0.9) * up + low * 0.62 + run * 0.55,
          0.03 + low * 0.3 + run * 0.45, low * 0.15 + run * 0.25);
        sy = rifleHolder.position.y;
      }
      // Tot: Waffe faellt aus den Haenden
      if (dead) {
        state.drop = Math.min(1, state.drop + dt * 2.5);
        const d = state.drop * state.drop;
        rifleHolder.position.lerp(new THREE.Vector3(-0.35, 0.06, 0.55), d);
        rifleHolder.rotation.set(rifleHolder.rotation.x * (1 - d), 1.2 * d, 1.45 * d);
      }
      if (climb) {
        // Leiter: Beine abwechselnd hochziehen
        char.updateMatrixWorld(true);
        const rt = new THREE.Vector3(1, 0, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
        for (const [up, leg, ph] of [[B.rUp, B.rLeg, 0], [B.lUp, B.lLeg, Math.PI]]) {
          const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(state.climbT + ph));
          rotateBoneWorld(up, rt, -0.9 * a);
          rotateBoneWorld(leg, rt, 1.5 * a);
        }
      }
      if (swim) {
        char.updateMatrixWorld(true);
        const rt = new THREE.Vector3(1, 0, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
        // Kopf hoch (nach vorne schauen), Beine: Kraul-Beinschlag bzw. Wassertreten
        rotateBoneWorld(B.head, rt, -0.85 * swimK);
        rotateBoneWorld(B.spine2, rt, -0.15 * swimK);
        const kick = Math.sin(state.swimT * 2.6);
        rotateBoneWorld(B.rUp, rt, kick * 0.32 * swimK + Math.sin(state.swimT) * 0.35 * (1 - swimK));
        rotateBoneWorld(B.lUp, rt, -kick * 0.32 * swimK - Math.sin(state.swimT) * 0.35 * (1 - swimK));
        rotateBoneWorld(B.rLeg, rt, (0.25 + 0.2 * kick) * swimK * 0.5 + (0.45 + 0.3 * Math.sin(state.swimT)) * (1 - swimK));
        rotateBoneWorld(B.lLeg, rt, (0.25 - 0.2 * kick) * swimK * 0.5 + (0.45 - 0.3 * Math.sin(state.swimT)) * (1 - swimK));
      }
      char.updateMatrixWorld(true);
      rifleHolder.updateMatrixWorld(true);
      if (aimYaw) {
        char.updateMatrixWorld(true);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
        rotateBoneWorld(B.spine0, up, aimYaw * 0.3);
        rotateBoneWorld(B.spine, up, aimYaw * 0.35);
        rotateBoneWorld(B.spine2, up, aimYaw * 0.35);
      }
      if (sit) {
        // sitzen: Fuesse in den Fussraum bzw. auf die Rasten, Knie nach vorne-oben
        for (const [up, leg, foot, k, sx] of [[B.rUp, B.rLeg, B.rFoot, 1, -1], [B.lUp, B.lLeg, B.lFoot, 0, 1]]) {
          const f = seat.feet[k];
          solveIK(up, leg, foot, body.localToWorld(tmpT.set(f[0], f[1], f[2])).clone(), body.localToWorld(tmpP.set(sx * (seat.kneeOut || 0.2), seat.sitH + 0.5, 1.4)).clone());
        }
      }
      if (crouch) {
        // Hocke: linker Fuss vorne, rechter hinten; beim Gehen schreiten die Fuesse abwechselnd
        const mv = Math.min(1, state.speed / 1.2);
        state.crouchT = (state.crouchT || 0) + dt * (2 + state.speed * 3) * mv;
        for (const [up, leg, foot, sx, ph] of [[B.rUp, B.rLeg, B.rFoot, -1, Math.PI], [B.lUp, B.lLeg, B.lFoot, 1, 0]]) {
          const st = Math.sin(state.crouchT + ph) * mv;
          const lift = Math.max(0, Math.cos(state.crouchT + ph)) * 0.12 * mv;
          const baseZ = sx > 0 ? 0.22 : -0.22;
          body.localToWorld(tmpT.set(sx * 0.14, 0.09 + lift, baseZ * (1 - mv * 0.7) + st * 0.28));
          body.localToWorld(tmpP.set(sx * 0.22, 0.6, 1.5));
          solveIK(up, leg, foot, tmpT.clone(), tmpP.clone());
        }
      }
      if (holding) {
        // Haende am Lenkrad / Lenker
        for (const [up, fore, hand, k, sx] of [[B.rArm, B.rFore, B.rHand, 1, -1], [B.lArm, B.lFore, B.lHand, 0, 1]]) {
          solveIK(up, fore, hand, seat.hands[k].clone(), body.localToWorld(tmpP.set(sx * 0.7, seat.sitH + 0.1, -0.1)).clone());
        }
        grip();
      } else if (climb) {
        // Haende greifen abwechselnd die Sprossen vor dem Gesicht
        for (const [up, fore, hand, sx, ph] of [[B.rArm, B.rFore, B.rHand, -1, Math.PI], [B.lArm, B.lFore, B.lHand, 1, 0]]) {
          const yy = 1.55 + 0.22 * Math.sin(state.climbT + ph);
          const target = body.localToWorld(tmpT.set(sx * 0.22, yy, 0.34)).clone();
          const pole = body.localToWorld(tmpP.set(sx * 0.65, 1.15, -0.1)).clone();
          solveIK(up, fore, hand, target, pole);
        }
      } else if (swim) {
        // Kraulen: Haende kreisen (vorne ueber Kopf -> unter dem Koerper durchziehen -> ueber Wasser zurueck)
        for (const [up, fore, hand, sx, ph] of [[B.rArm, B.rFore, B.rHand, -1, 0], [B.lArm, B.lFore, B.lHand, 1, Math.PI]]) {
          const f = state.swimT + ph;
          const crawl = tmpT.set(sx * 0.22, 1.5 + 0.68 * Math.cos(f), 0.4 * Math.sin(f));
          const tread = new THREE.Vector3(sx * (0.38 + 0.14 * Math.sin(state.swimT * 1.3 + ph)), 1.12, 0.32 + 0.08 * Math.cos(state.swimT * 1.3));
          const target = body.localToWorld(tread.lerp(crawl, swimK)).clone();
          const pole = body.localToWorld(tmpP.set(sx * 0.75, 1.4, THREE.MathUtils.lerp(-0.1, Math.sin(f) > 0 ? 0.15 : -0.6, swimK))).clone();
          solveIK(up, fore, hand, target, pole);
        }
      } else if (!dead) {
        // Ellbogen: rechts nach unten-aussen, links nach unten unter das Gewehr
        solveIK(B.rArm, B.rFore, B.rHand, gripR.getWorldPosition(tmpT).clone(), body.localToWorld(tmpP.set(-0.75, sy - 0.55, -0.15)).clone());
        solveIK(B.lArm, B.lFore, B.lHand, gripL.getWorldPosition(tmpT).clone(), body.localToWorld(tmpP.set(0.25, sy - 0.75, 0.35)).clone());
        // Haende ausrichten (rechts am Griffstueck entlang nach vorne, links quer unter dem Handschutz)
        // und Finger um die Waffe schliessen - vorher waren die Haende weit offen
        gun.group.updateMatrixWorld(true);
        const gR = gripR.getWorldPosition(new THREE.Vector3()), gL = gripL.getWorldPosition(new THREE.Vector3());
        const fwd = muzzle.getWorldPosition(new THREE.Vector3()).sub(gR).normalize();
        const right = new THREE.Vector3(1, 0, 0).transformDirection(gun.group.matrixWorld);
        const down = new THREE.Vector3(0, -1, 0).transformDirection(gun.group.matrixWorld);
        if (midR) aimBone(B.rHand, midR.getWorldPosition(tmpP), gR.clone().addScaledVector(fwd, 0.08).addScaledVector(down, 0.06));
        if (midL) aimBone(B.lHand, midL.getWorldPosition(tmpP), gL.clone().addScaledVector(right, 0.09).addScaledVector(fwd, 0.03).addScaledVector(down, 0.02));
        grip();
      }
      if (state.muzzle > 0) {
        state.muzzle = Math.max(0, state.muzzle - dt);
        flash.material.opacity = state.muzzle / 0.08;
        flash.scale.setScalar(0.6 + Math.random() * 0.9);
      }
      if (state.flash > 0) {
        state.flash = Math.max(0, state.flash - dt);
        const k = (state.flash / 0.15) * 0.7;
        for (const mm of mats) if (mm.name !== 'visor') mm.emissive.setRGB(k, k * 0.9, k * 0.9);
      }
    },
    shootFlash(color = 0xffdc64) { flash.material.color.setHex(color); state.muzzle = 0.08; state.raiseT = 3; },
    /** Waffe gesenkt halten (z. B. waehrend des Nachladens) */
    setLowered(v) { state.lowered = !!v; },
    /** Waffe in den Anschlag nehmen (z. B. beim Zielen), fuer t Sekunden */
    raise(t = 0.5) { state.raiseT = Math.max(state.raiseT, t); },
    hitFlash() { state.flash = 0.15; state.flinch = 1; },
    dispose() {
      mixer.stopAllAction();
      for (const mm of mats) mm.dispose();
      fabric.dispose(); fabric2.dispose(); strap.dispose();
    },
  };
}
