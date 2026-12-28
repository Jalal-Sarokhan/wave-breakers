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

export function updateEffects(dt) {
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
