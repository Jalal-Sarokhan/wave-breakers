// Figuren aus einfachen Formen: Soldat mit Gelenken (Huefte, Knie, Schultern),
// Laufanimation, Zielen, Umfallen. Benutzt fuer Gegner, Boss und Mitspieler.
import * as THREE from 'three';

const matCache = new Map();
function mat(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshLambertMaterial({ color }));
  return matCache.get(color);
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphGeo = new THREE.SphereGeometry(1, 12, 8);

function part(parent, geo, color, [x, y, z], [sx, sy, sz]) {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function mix(a, b, k) {
  return new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();
}

/**
 * Baut einen Soldaten. Blickrichtung = +Z.
 * opts: body (Uniformfarbe), gun, gunLen, boss, helmet, skin, scale
 */
export function makeSoldier(opts = {}) {
  const bodyCol = mix(opts.body ?? 0xb42d2d, 0x5f6446, opts.player ? 0.15 : 0.38);
  const uni = opts.boss ? 0x5c2973 : bodyCol;
  const vest = opts.boss ? 0x291f33 : new THREE.Color(bodyCol).multiplyScalar(0.62).getHex();
  const helmet = opts.boss ? 0x1f1f1f : (opts.helmet ?? new THREE.Color(bodyCol).multiplyScalar(0.8).getHex());
  const dark = 0x29261f, skin = opts.skin ?? 0xdbad8c, gun = opts.gun ?? 0x202024;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hips = [], knees = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.12, 0.98, 0);
    part(hip, boxGeo, uni, [0, -0.23, 0], [0.18, 0.47, 0.2]);
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    part(knee, boxGeo, uni, [0, -0.22, 0], [0.155, 0.45, 0.17]);
    part(knee, boxGeo, dark, [0, -0.47, 0.05], [0.18, 0.13, 0.31]);
    hip.add(knee);
    body.add(hip);
    hips.push(hip); knees.push(knee);
  }
  part(body, boxGeo, vest, [0, 0.98, 0], [0.39, 0.2, 0.25]);

  const spine = new THREE.Group();
  spine.position.y = 1.06;
  body.add(spine);
  part(spine, boxGeo, uni, [0, 0.27, 0], [0.45, 0.54, 0.27]);
  part(spine, boxGeo, vest, [0, 0.3, 0], [0.5, 0.4, 0.32]);
  for (const px of [-0.13, 0, 0.13]) part(spine, boxGeo, vest, [px, 0.22, 0.17], [0.1, 0.13, 0.06]);
  part(spine, boxGeo, dark, [0, 0, 0], [0.46, 0.07, 0.29]);
  part(spine, boxGeo, vest, [0, 0.3, -0.22], [0.34, 0.42, 0.17]);
  const head = new THREE.Group();
  head.position.y = 0.6;
  spine.add(head);
  part(head, sphGeo, skin, [0, 0.08, 0], [0.1175, 0.1425, 0.1275]);
  part(head, boxGeo, dark, [0, 0.11, 0.12], [0.2, 0.05, 0.03]);
  part(head, sphGeo, helmet, [0, 0.165, -0.01], [0.15, 0.105, 0.16]);
  if (opts.boss) {
    for (const sx of [-1, 1]) part(spine, boxGeo, 0x1f1f1f, [sx * 0.31, 0.53, 0], [0.24, 0.12, 0.34]);
    part(head, boxGeo, 0xff3355, [0, 0.11, 0.135], [0.21, 0.035, 0.02]);
  }
  if (opts.player) {
    // Armbinde in Spielerfarbe -> Mitspieler sofort erkennbar
    part(spine, boxGeo, opts.body, [0, 0.3, 0.165], [0.52, 0.08, 0.02]);
    part(head, sphGeo, opts.body, [0, 0.24, -0.01], [0.06, 0.03, 0.06]);
  }

  // Arme + Waffe haengen am Oberkoerper (aim = Neigung)
  const arms = new THREE.Group();
  arms.position.set(0, 0.36, 0);
  spine.add(arms);
  for (const [sx, rx, rz, el] of [[1, -48, 12, -55], [-1, -72, -28, -22]]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.29, 0.12, 0);
    sh.rotation.set(THREE.MathUtils.degToRad(rx), 0, THREE.MathUtils.degToRad(rz));
    part(sh, boxGeo, uni, [0, -0.15, 0], [0.135, 0.3, 0.145]);
    const fa = new THREE.Group();
    fa.position.y = -0.3;
    fa.rotation.x = THREE.MathUtils.degToRad(el);
    part(fa, boxGeo, uni, [0, -0.14, 0], [0.12, 0.28, 0.125]);
    part(fa, sphGeo, dark, [0, -0.3, 0], [0.055, 0.055, 0.055]);
    sh.add(fa);
    arms.add(sh);
  }
  const gl = opts.gunLen ?? 0.75;
  const gunG = new THREE.Group();
  gunG.position.set(0.1, 0, 0.28);
  arms.add(gunG);
  part(gunG, boxGeo, gun, [0, 0, gl / 2], [0.075, 0.11, gl]);
  part(gunG, boxGeo, gun, [0, -0.02, -0.1], [0.065, 0.1, 0.26]);
  part(gunG, boxGeo, dark, [0, -0.12, gl * 0.35], [0.05, 0.16, 0.07]);
  part(gunG, boxGeo, dark, [0, 0.01, gl + 0.08], [0.035, 0.035, 0.2]);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.01, gl + 0.2);
  gunG.add(muzzle);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffdc64, transparent: true, opacity: 0, depthWrite: false }));
  muzzle.add(flash);

  const s = opts.scale ?? 1;
  root.scale.setScalar(s);

  // Material-Kopien fuer Treffer-Aufblitzen (pro Figur, nicht global)
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o !== flash) meshes.push(o); });

  const state = { phase: Math.random() * 6.28, amount: 0, flash: 0, muzzle: 0, dying: 0 };

  return {
    root, body, spine, arms, muzzle, head,
    animate(dt, speed, aimPitch = 0, stance = 'stand') {
      const target = speed > 0.4 ? 1 : 0;
      state.amount += (target - state.amount) * Math.min(1, dt * 6);
      state.phase += (speed * dt * 2.6) / s;
      const a = state.amount, sw = Math.sin(state.phase);
      for (let k = 0; k < 2; k++) {
        const sx = k === 0 ? -1 : 1;
        hips[k].rotation.x = THREE.MathUtils.degToRad(sw * 34 * sx * a);
        const bend = Math.max(0, Math.sin(state.phase + (sx > 0 ? 0 : Math.PI) - 0.9));
        knees[k].rotation.x = THREE.MathUtils.degToRad(bend * 48 * a);
      }
      spine.position.y = 1.06 + Math.abs(Math.cos(state.phase)) * 0.035 * a;
      spine.rotation.x = THREE.MathUtils.degToRad(7 * a);
      arms.rotation.x = -aimPitch;
      // Haltung (nur Mitspieler)
      if (stance === 'crouch') {
        body.position.y = -0.42;
        for (const h of hips) h.rotation.x = -1.2;
        for (const k of knees) k.rotation.x = 1.9;
        body.rotation.x = 0;
      } else if (stance === 'prone') {
        body.rotation.x = Math.PI / 2 - 0.05;
        body.position.y = 0.25;
        body.position.z = -0.9;
        arms.rotation.x = -aimPitch - Math.PI / 2 + 0.1;
      } else {
        body.rotation.x = 0; body.position.y = 0; body.position.z = 0;
      }
      if (state.muzzle > 0) {
        state.muzzle = Math.max(0, state.muzzle - dt);
        flash.material.opacity = state.muzzle / 0.08;
        flash.scale.setScalar(0.6 + Math.random() * 0.8);
      }
      if (state.flash > 0) {
        state.flash = Math.max(0, state.flash - dt);
        const k = state.flash / 0.15;
        for (const m of meshes) {
          if (!m.userData.orig) { m.userData.orig = m.material; m.material = m.material.clone(); }
          m.material.emissive.setRGB(k * 0.9, k * 0.9, k * 0.9);
        }
      }
    },
    shootFlash(color = 0xffdc64) {
      flash.material.color.setHex(color);
      state.muzzle = 0.08;
    },
    hitFlash() { state.flash = 0.15; },
    dispose() {
      for (const m of meshes) if (m.userData.orig) m.material.dispose();
    },
  };
}

/** Lebensbalken ueber dem Kopf (zeigt zur Kamera). */
export function makeHpBar(width = 0.9) {
  const g = new THREE.Group();
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthWrite: false }));
  bg.scale.set(width, 0.11, 1);
  const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe63c32, depthWrite: false }));
  fill.center.set(0, 0.5);
  fill.position.x = -width / 2 + 0.02;
  fill.scale.set(width - 0.04, 0.075, 1);
  fill.renderOrder = 2;
  g.add(bg, fill);
  g.visible = false;
  return {
    group: g,
    set(frac) {
      g.visible = frac < 0.999;
      fill.scale.x = Math.max(0.001, (width - 0.04) * frac);
    },
  };
}

/** Namensschild als Sprite. throughWalls: auch hinter Waenden sichtbar (Mitspieler ja, Waffen am Boden nicht). */
export function makeNameTag(text, color, throughWalls = true) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px Rajdhani, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(text, 128, 32);
  g.fillStyle = '#' + new THREE.Color(color).getHexString();
  g.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: !throughWalls, depthWrite: false }));
  sp.scale.set(1.6, 0.4, 1);
  sp.renderOrder = 5;
  return sp;
}
