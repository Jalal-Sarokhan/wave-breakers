// Effekte: Leuchtspuren, Treffer-Partikel, Explosionen, Raketen.
import * as THREE from 'three';

const live = [];
let scene = null;

export function initEffects(s) { scene = s; }

const tracerGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
const partGeo = new THREE.BoxGeometry(1, 1, 1);
const sphereGeo = new THREE.SphereGeometry(1, 16, 10);

export function tracer(from, to, color = 0xffc850, thickness = 0.035, life = 0.09) {
  const len = from.distanceTo(to);
  if (len < 0.05) return;
  const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(from);
  m.lookAt(to);
  m.scale.set(thickness, thickness, len);
  scene.add(m);
  live.push({ obj: m, t: 0, life, update(e) { m.material.opacity = 0.9 * (1 - e.t / e.life); } });
}

export function particles(pos, color = 0xc81e1e, count = 8, speed = 4, size = 0.08) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(partGeo, mat);
    m.position.copy(pos);
    m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
    scene.add(m);
    live.push({ obj: m, t: 0, life: 0.4 + Math.random() * 0.3, update(e, dt) {
      v.y -= 14 * dt;
      m.position.addScaledVector(v, dt);
      mat.opacity = 1 - e.t / e.life;
    } });
  }
}

export function explosion(pos, small = false) {
  const r = small ? 1.6 : 4.5;
  const ball = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({
    color: 0xffa040, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  ball.position.copy(pos);
  scene.add(ball);
  // (keine PointLight: neue Lichter zwingen three.js alle Shader neu zu bauen -> Ruckler)
  live.push({ obj: ball, t: 0, life: 0.45, update(e) {
    const k = e.t / e.life;
    ball.scale.setScalar(0.3 + r * Math.sqrt(k));
    ball.material.opacity = 0.95 * (1 - k);
    ball.material.color.setHSL(0.08 - k * 0.07, 1, 0.6 - k * 0.3);
  } });
  const smoke = new THREE.Mesh(sphereGeo, new THREE.MeshLambertMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.6, depthWrite: false }));
  smoke.position.copy(pos);
  scene.add(smoke);
  live.push({ obj: smoke, t: 0, life: 1.6, update(e, dt) {
    const k = e.t / e.life;
    smoke.scale.setScalar(r * 0.6 + r * 0.7 * k);
    smoke.position.y += dt * 1.2;
    smoke.material.opacity = 0.55 * (1 - k);
  } });
  particles(pos, 0xffb040, small ? 10 : 24, small ? 6 : 11, 0.14);
  particles(pos, 0x4a3f30, small ? 6 : 14, small ? 4 : 7, 0.18);
}

/** Rakete fliegt von a nach b, ruft dann onArrive auf. */
export function rocket(from, to, onArrive, speed = 70) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 8).rotateX(Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x4a4a2a }));
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true }));
  fire.position.z = -0.35;
  g.add(body, fire);
  g.position.copy(from);
  g.lookAt(to);
  scene.add(g);
  const dist = from.distanceTo(to);
  const dir = to.clone().sub(from).normalize();
  let smokeT = 0;
  live.push({ obj: g, t: 0, life: Math.max(0.05, dist / speed), update(e, dt) {
    g.position.addScaledVector(dir, speed * dt);
    smokeT -= dt;
    if (smokeT <= 0) { smokeT = 0.02; particles(g.position.clone(), 0x9a9a9a, 1, 0.6, 0.12); }
  }, done: onArrive });
}

// ---- Einschusslöcher: kleine dunkle Flecken an Waenden/Boden, bleiben eine Weile und verblassen
const HOLES = 90, HOLE_LIFE = 30;
let holeTex = null;
const holes = [];
let holeNext = 0;
function makeHoleTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8,8,8,1)'); grad.addColorStop(0.32, 'rgba(20,18,16,0.95)');
  grad.addColorStop(0.55, 'rgba(60,52,44,0.45)'); grad.addColorStop(1, 'rgba(60,52,44,0)');
  g.fillStyle = grad; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const holeGeo = new THREE.PlaneGeometry(1, 1);
const _hn = new THREE.Vector3(), _hz = new THREE.Vector3(0, 0, 1);
/** Einschussloch an point, Flaeche zeigt in Richtung normal (Weltkoordinaten). */
export function bulletHole(point, normal, size = 0.07) {
  if (!scene) return;
  holeTex ??= makeHoleTex();
  let h = holes[holeNext];
  if (!h) {
    const m = new THREE.Mesh(holeGeo, new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    h = holes[holeNext] = { m, t: 0 };
    scene.add(m);
  }
  holeNext = (holeNext + 1) % HOLES;
  _hn.copy(normal).normalize();
  h.m.position.copy(point).addScaledVector(_hn, 0.006);
  h.m.quaternion.setFromUnitVectors(_hz, _hn);
  h.m.rotateZ(Math.random() * Math.PI * 2);
  h.m.scale.setScalar(size * (0.8 + Math.random() * 0.4));
  h.m.material.opacity = 1;
  h.m.visible = true;
  h.t = 0;
}
/** Alle Einschussloecher weg (neues Spiel) */
export function clearBulletHoles() { for (const h of holes) if (h) { h.m.visible = false; h.t = HOLE_LIFE; } }

export function updateEffects(dt) {
  for (const h of holes) {
    if (!h || !h.m.visible) continue;
    h.t += dt;
    if (h.t >= HOLE_LIFE) h.m.visible = false;
    else if (h.t > HOLE_LIFE - 5) h.m.material.opacity = (HOLE_LIFE - h.t) / 5;
  }
  for (let i = live.length - 1; i >= 0; i--) {
    const e = live[i];
    e.t += dt;
    if (e.t >= e.life) {
      scene.remove(e.obj);
      if (e.extra) scene.remove(e.extra);
      if (e.obj.material && e.obj.geometry !== partGeo) e.obj.material.dispose?.();
      live.splice(i, 1);
      e.done?.();
      continue;
    }
    e.update(e, dt);
  }
}
