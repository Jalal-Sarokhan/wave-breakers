// Effekte und Details fuer Fahrzeuge: Staub, Auspuffrauch, Gischt (Partikel-Pool),
// Jeep-Details (Kotfluegel-Boegen, Seilwinde, Spiegel, Wischer, Nummernschild, Armaturen,
// Schmutz-Shader, Brems-/Rueckfahrlichter) und Boots-Details (Wasserlinie, Positionslichter,
// Geraetetraeger mit Radar, zweiter Aussenborder, Fender, MG am Bug).
import * as THREE from 'three';

// ---------------------------------------------------------------- Partikel
const softTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

export class Particles {
  constructor(scene, max = 260) {
    this.scene = scene;
    this.pool = [];
    this.live = [];
    for (let i = 0; i < max; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      scene.add(s);
      this.pool.push(s);
    }
  }
  spawn(pos, vel, { size = 0.6, grow = 2, life = 1.2, color = 0xc8b898, opacity = 0.5, gravity = 0, drag = 1.5 } = {}) {
    const s = this.pool.pop();
    if (!s) return;
    s.position.copy(pos);
    s.material.color.setHex(color);
    s.material.opacity = opacity;
    s.scale.setScalar(size);
    s.visible = true;
    s.userData = { vel: vel.clone(), t: 0, life, size, grow, opacity, gravity, drag };
    this.live.push(s);
  }
  update(dt) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i], u = s.userData;
      u.t += dt;
      const k = u.t / u.life;
      if (k >= 1) { s.visible = false; this.live.splice(i, 1); this.pool.push(s); continue; }
      u.vel.y -= u.gravity * dt;
      u.vel.multiplyScalar(Math.max(0, 1 - u.drag * dt));
      s.position.addScaledVector(u.vel, dt);
      s.scale.setScalar(u.size * (1 + u.grow * k));
      s.material.opacity = u.opacity * (1 - k) * Math.min(1, u.t * 8);
    }
  }
}

// ---------------------------------------------------------------- Hilfen
const box = (g, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
const cyl = (g, r, h, mat, x, y, z, rx = 0, rz = 0, seg = 12) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); g.add(m); return m;
};
function plateTexture(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e6dc'; g.fillRect(0, 0, 128, 32);
  g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 30);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 22px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 17);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Schmutz/Schlamm unten an der Karosserie (dunkler, braeunlicher zum Boden hin). */
export function mudMaterial(base) {
  const m = base.clone();
  const uRootY = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRootY = uRootY;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWY;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRootY;\nvarying float vWY;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float hh = vWY - uRootY;
        float mud = 1.0 - smoothstep(0.45, 0.95, hh);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.52, 0.38), mud * 0.85);`);
  };
  m.customProgramCacheKey = () => 'jeep-mud';
  m.userData.uRootY = uRootY;
  return m;
}

// ---------------------------------------------------------------- Jeep-Details
export function addJeepDetails(body, m, id) {
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 1, roughness: 0.18 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0x552800, roughness: 0.3 });
  const lights = {
    head: new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff0c8, emissiveIntensity: 0.3, roughness: 0.15 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff1010, emissiveIntensity: 0.15, roughness: 0.3 }),
    reverse: new THREE.MeshStandardMaterial({ color: 0xdedede, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 }),
  };
  // gewoelbte Kotfluegel ueber allen vier Raedern
  const arch = new THREE.Shape();
  arch.absarc(0, 0, 0.58, 0, Math.PI, false);
  arch.absarc(0, 0, 0.5, Math.PI, 0, true);
  const archGeo = new THREE.ExtrudeGeometry(arch, { depth: 0.3, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 14 });
  archGeo.translate(0, 0, -0.15); archGeo.rotateY(Math.PI / 2);
  for (const [x, z] of [[0.86, 1.32], [-0.86, 1.32], [0.86, -1.2], [-0.86, -1.2]]) {
    const a = new THREE.Mesh(archGeo, m.paint); a.position.set(x, 0.44, z); body.add(a);
  }
  // Scheinwerfer mit Chromring + Blinker, Bremslichter, Rueckfahrlichter
  for (const sx of [-1, 1]) {
    const lamp = cyl(body, 0.1, 0.06, lights.head, sx * 0.55, 0.95, 2.1, Math.PI / 2, 0, 18);
    lamp.userData.light = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 20), chrome); ring.position.set(sx * 0.55, 0.95, 2.13); body.add(ring);
    box(body, 0.07, 0.05, 0.03, amber, sx * 0.72, 0.78, 2.08);
    box(body, 0.12, 0.07, 0.035, lights.brake, sx * 0.68, 0.86, -1.89);
    box(body, 0.07, 0.05, 0.035, lights.reverse, sx * 0.52, 0.86, -1.89);
  }
  // Seilwinde + Abschlepphaken + Nummernschilder
  cyl(body, 0.09, 0.62, m.dark, 0, 0.62, 2.2, 0, Math.PI / 2, 14);
  box(body, 0.7, 0.16, 0.14, m.dark, 0, 0.62, 2.16);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), m.steel); hook.position.set(0, 0.52, 2.3); body.add(hook);
  for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.015, 6, 12), m.dark); h.position.set(sx * 0.7, 0.5, 2.2); h.rotation.y = Math.PI / 2; body.add(h); }
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(`WB-${String(id).padStart(2, '0')}`), roughness: 0.6 });
  box(body, 0.46, 0.12, 0.01, plateMat, 0, 0.44, 2.21);
  const back = box(body, 0.46, 0.12, 0.01, plateMat, -0.35, 0.72, -1.95); back.rotation.y = Math.PI;
  // Aussenspiegel + Scheibenwischer
  for (const sx of [-1, 1]) {
    cyl(body, 0.012, 0.28, m.dark, sx * 0.92, 1.38, 0.66, 0, sx * 1.2, 6);
    box(body, 0.04, 0.12, 0.16, m.dark, sx * 1.04, 1.45, 0.66).rotation.y = sx * 0.3;
    box(body, 0.03, 0.1, 0.13, chrome, sx * 1.025, 1.45, 0.62).rotation.y = sx * 0.3;
    const wiper = box(body, 0.5, 0.012, 0.012, m.dark, sx * 0.36, 1.22, 0.7); wiper.rotation.z = sx * 0.12;
  }
  // Armaturen: Tacho/Drehzahl/Tank, Schalthebel, Pedale, Haltegriff
  const gaugeMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, emissive: 0x9fd0a0, emissiveIntensity: 0.12, roughness: 0.4 });
  for (const [x, r] of [[0.3, 0.06], [0.48, 0.06], [0.12, 0.04]]) {
    const gg = new THREE.Mesh(new THREE.CircleGeometry(r, 18), gaugeMat); gg.position.set(x, 1.17, 0.455); gg.rotation.y = Math.PI; gg.rotation.x = 0.35; body.add(gg);
    const rr = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 18), chrome); rr.position.copy(gg.position); rr.rotation.copy(gg.rotation); body.add(rr);
  }
  cyl(body, 0.012, 0.32, m.dark, 0.05, 0.95, 0.15, -0.35);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), m.dark); knob.position.set(0.05, 1.1, 0.1); body.add(knob);
  for (const x of [0.32, 0.46, 0.56]) box(body, 0.07, 0.02, 0.1, m.steel, x, 0.82, 0.48).rotation.x = -0.6;
  const grab = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 12, Math.PI), m.dark); grab.position.set(-0.5, 1.24, 0.47); body.add(grab);
  // Auspuff (hinten links unten)
  cyl(body, 0.04, 0.4, m.steel, 0.55, 0.42, -1.85, Math.PI / 2, 0, 10);
  const exhaust = new THREE.Object3D(); exhaust.position.set(0.55, 0.42, -2.08); body.add(exhaust);
  const headlightPos = new THREE.Object3D(); headlightPos.position.set(0, 0.95, 2.2); body.add(headlightPos);
  return { lights, exhaust, headlightPos };
}

// ---------------------------------------------------------------- Boots-Details
export function addBoatDetails(body, m, hullHalfWidth) {
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5 });
  const nav = {
    red: new THREE.MeshStandardMaterial({ color: 0xaa1010, emissive: 0xff2020, emissiveIntensity: 0.2 }),
    green: new THREE.MeshStandardMaterial({ color: 0x10aa20, emissive: 0x20ff40, emissiveIntensity: 0.2 }),
    top: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.1 }),
  };
  // Scheuerleiste / Wasserlinie (helle Linie auf dem Schlauch), Gleitleisten am Rumpfboden
  const stripePts = [], railL = [], railR = [];
  for (let i = 0; i <= 30; i++) {
    const z = -2.75 + (i / 30) * 5.7, w = hullHalfWidth(z) * 1.02 + 0.02;
    stripePts.push(new THREE.Vector3(w + 0.2, 0.42, z));
    if (z < 2.3) { railL.push(new THREE.Vector3(hullHalfWidth(z) * 0.5, -0.32, z)); railR.push(new THREE.Vector3(-hullHalfWidth(z) * 0.5, -0.32, z)); }
  }
  for (let i = 30; i >= 0; i--) { const z = -2.75 + (i / 30) * 5.7, w = hullHalfWidth(z) * 1.02 + 0.02; stripePts.push(new THREE.Vector3(-(w + 0.2), 0.42, z)); }
  body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stripePts), 90, 0.025, 6, false), white));
  for (const pts of [railL, railR]) body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.025, 5, false), m.dark));
  // Positionslichter: Backbord (links, +X) rot, Steuerbord gruen, Toplicht weiss
  const lp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), nav.red); lp.position.set(hullHalfWidth(1.8) + 0.18, 0.7, 1.8); body.add(lp);
  const rp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), nav.green); rp.position.set(-(hullHalfWidth(1.8) + 0.18), 0.7, 1.8); body.add(rp);
  // Geraetetraeger (Buegel hinter der Konsole) mit Radar, Antenne und Toplicht
  for (const sx of [-1, 1]) cyl(body, 0.03, 1.5, m.steel, sx * 0.55, 1.1, -1.55, 0, sx * 0.08, 8);
  cyl(body, 0.03, 1.16, m.steel, 0, 1.85, -1.55, 0, Math.PI / 2, 8);
  const radar = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), white);
  radar.position.set(0, 1.88, -1.55); radar.scale.y = 0.55; body.add(radar);
  cyl(body, 0.006, 1.2, m.dark, 0.45, 2.45, -1.55, 0, 0, 5);
  const topL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), nav.top); topL.position.set(-0.4, 1.95, -1.55); body.add(topL);
  // zweiter Aussenborder
  const motor2 = new THREE.Group(); motor2.position.set(0.42, 0.35, -2.9); body.add(motor2);
  box(motor2, 0.38, 0.5, 0.45, m.dark, 0, 0.33, -0.05);
  box(motor2, 0.4, 0.06, 0.47, m.paint, 0, 0.57, -0.05);
  cyl(motor2, 0.055, 0.85, m.dark, 0, -0.24, -0.1);
  // Fender (weisse Puffer) und Taue am Schlauch
  for (const sx of [-1, 1]) for (const z of [-1.4, 0.0, 1.2]) {
    const f = cyl(body, 0.07, 0.36, white, sx * (hullHalfWidth(z) + 0.28), 0.18, z, 0, 0, 10);
    f.userData.fender = true;
    cyl(body, 0.006, 0.25, m.dark, sx * (hullHalfWidth(z) + 0.25), 0.45, z, 0, 0, 4);
  }
  // Klampe + MG auf Lafette am Bug (nur Deko)
  const cleat = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), m.steel); cleat.position.set(0, 0.6, 2.55); cleat.rotation.x = Math.PI / 2; body.add(cleat);
  cyl(body, 0.04, 0.55, m.dark, 0, 0.45, 1.55);
  const mg = new THREE.Group(); mg.position.set(0, 0.78, 1.55); body.add(mg);
  box(mg, 0.12, 0.14, 0.55, m.dark, 0, 0, 0.05);
  cyl(mg, 0.022, 0.75, m.steel, 0, 0.02, 0.6, Math.PI / 2, 0, 8);
  box(mg, 0.08, 0.16, 0.16, m.paint, -0.1, -0.02, -0.05);
  box(mg, 0.03, 0.12, 0.03, m.dark, 0, -0.1, -0.16);
  return { nav, motor2, spray: [new THREE.Vector3(0.9, 0.05, 1.6), new THREE.Vector3(-0.9, 0.05, 1.6)] };
}
