// Gebaeude mit echten Texturen (Poly Haven, CC0): Ziegel, Putz, Dachziegel, Beton,
// Wellblech, Holz. Maße und Positionen kommen aus shared/world.js (BUILDINGS).
import * as THREE from 'three';
import { heightAt, buildingParts } from '../../shared/world.js';

const BASE = import.meta.env.BASE_URL;
const loader = new THREE.TextureLoader();
const texCache = {};
function tex(name) {
  if (!texCache[name]) {
    const t = loader.load(`${BASE}tex/${name}_diff.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache[name] = t;
  }
  return texCache[name];
}
const matCache = {};
function mat(name, color = 0xffffff, rough = 0.95, metal = 0) {
  const key = `${name}|${color}`;
  if (!matCache[key]) {
    const m = new THREE.MeshStandardMaterial({ map: name ? tex(name) : null, color, roughness: rough, metalness: metal });
    // die Putz-Textur ist ein dunkler Lehmputz -> deutlich aufhellen (Farbwerte > 1 erlaubt)
    if (name === 'plaster') m.color.multiplyScalar(1.9);
    matCache[key] = m;
  }
  return matCache[key];
}

/** Box, deren UVs in Metern laufen (tile = Meter pro Texturkachel) -> Textur wird nicht verzerrt. */
function tbox(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // Flaechen-Reihenfolge: +x, -x, +y, -y, +z, -z (je 4 Ecken)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return g;
}

function mesh(geo, m, x, y, z, parent) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  parent.add(o);
  return o;
}

// Glas leicht durchsichtig: man sieht hinein und hinaus (Schuesse gehen durch)
const glassMat = new THREE.MeshStandardMaterial({ color: 0x2a3a44, roughness: 0.08, metalness: 0.2, transparent: true,
  opacity: 0.28, depthWrite: false, envMapIntensity: 1.6 });
const frameMat = () => mat('planks', 0xd9d2c5);
const darkMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 1 });

function windowAt(parent, x, y, z, rotY, w = 1.1, h = 1.2) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  mesh(new THREE.BoxGeometry(w, h, 0.06), glassMat, 0, 0, 0, g);
  const f = frameMat();
  mesh(new THREE.BoxGeometry(w + 0.16, 0.08, 0.12), f, 0, h / 2 + 0.04, 0, g);
  mesh(new THREE.BoxGeometry(w + 0.22, 0.08, 0.2), f, 0, -h / 2 - 0.04, 0.04, g);
  mesh(new THREE.BoxGeometry(0.08, h, 0.12), f, -w / 2 - 0.04, 0, 0, g);
  mesh(new THREE.BoxGeometry(0.08, h, 0.12), f, w / 2 + 0.04, 0, 0, g);
  mesh(new THREE.BoxGeometry(0.05, h, 0.08), f, 0, 0, 0.01, g);
  mesh(new THREE.BoxGeometry(w, 0.05, 0.08), f, 0, 0, 0.01, g);
  parent.add(g);
}

function gableRoof(parent, W, D, y, color) {
  // Satteldach mit Dachziegel-Textur; First entlang der Breite (x)
  const over = 0.5, rise = Math.min(W, D) * 0.42;
  const half = D / 2 + over;
  const slope = Math.hypot(half, rise);
  const roofMat = mat('roof', color);
  const ang = Math.atan2(rise, half);
  for (const s of [-1, 1]) {
    const p = mesh(tbox(W + over * 2, 0.14, slope, 2.2), roofMat, 0, y + rise / 2, (s * half) / 2, parent);
    p.rotation.x = s * ang;
  }
  // Giebel-Dreiecke
  const shape = new THREE.Shape();
  shape.moveTo(-D / 2, 0); shape.lineTo(D / 2, 0); shape.lineTo(0, rise - 0.08); shape.closePath();
  const gg = new THREE.ShapeGeometry(shape);
  gg.rotateY(Math.PI / 2);
  const uv = gg.attributes.uv, pos = gg.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getZ(i) / 2, pos.getY(i) / 2);
  return { rise, gable: gg };
}

/** Begehbares Gebaeude aus den gemeinsamen Bauteilen (shared/world.js -> buildingParts). */
function enterable(b) {
  const g = new THREE.Group();
  const bp = buildingParts(b);
  const { H, t } = bp;
  const outer = b.type === 'bunker' ? mat('concrete', 0xc9c4b8)
    : b.type === 'shed' ? mat('iron', 0x9aa39a, 0.7, 0.4)
      : mat(b.style, b.style === 'plaster' ? 0xf1e8d8 : 0xffffff);
  const tileOuter = b.type === 'shed' ? 1.6 : b.style === 'brick' ? 2.5 : 3;
  const inner = b.type === 'bunker' ? mat('concrete', 0xaaa59a) : mat('plaster', 0xe9e2d4);
  const wood = mat('planks', 0xc9a27a);
  const floorMat = b.type === 'bunker' ? mat('concrete', 0x8f8a80) : mat('planks', 0xb08660);
  for (const p of bp.parts) {
    let m, tile = 2;
    switch (p.kind) {
      case 'wall': m = outer; tile = tileOuter; break;
      case 'inner': m = inner; tile = 3; break;
      case 'floor': m = floorMat; tile = 1.6; break;
      case 'slab': m = wood; tile = 1.6; break;
      case 'step': m = wood; tile = 1.2; break;
      case 'rail': m = wood; tile = 1.2; break;
      case 'ceiling': m = inner; tile = 3; break;
      case 'roof': m = b.type === 'shed' ? mat('iron', 0x8a6a55, 0.65, 0.45) : outer; tile = 2.5; break;
      default: m = outer;
    }
    const o = mesh(tbox(p.hx * 2, p.hy * 2, p.hz * 2, tile), m, p.x, p.y, p.z, g);
    if (p.kind === 'wall' && p.y - p.hy < 0.01) {        // Waende etwas in den Boden verlaengern (Hang)
      o.geometry = tbox(p.hx * 2, p.hy * 2 + 0.6, p.hz * 2, tile);
      o.position.y -= 0.3;
    }
    if (p.kind === 'rail') o.scale.y = 0.15, o.position.y += 0.3;
  }
  // Fenster (Rahmen + Glas) und offene Tuer in den echten Wandoeffnungen
  const place = (side, u) => {
    switch (side) {
      case 'front': return [u, b.hd - t / 2, 0];
      case 'back': return [u, -(b.hd - t / 2), Math.PI];
      case 'right': return [b.hw - t / 2, u, Math.PI / 2];
      default: return [-(b.hw - t / 2), u, -Math.PI / 2];
    }
  };
  for (const o of bp.openings) {
    const [a, c, rot] = place(o.side, o.u);
    const x = o.side === 'front' || o.side === 'back' ? a : a;
    const z = o.side === 'front' || o.side === 'back' ? c : c;
    if (o.kind === 'window') windowAt(g, x, (o.bottom + o.top) / 2, z, rot, o.w, o.top - o.bottom);
    else if (o.kind === 'door' && b.type !== 'bunker') {
      // Tuerblatt steht offen (nach innen gedreht), Zarge aussen
      const leaf = new THREE.Group();
      const hingeU = o.u - o.w / 2 + 0.03;
      const [hx, hz] = o.side === 'front' ? [hingeU, b.hd - t] : [hingeU, -(b.hd - t)];
      leaf.position.set(hx, 0, hz);
      leaf.rotation.y = rot + 1.75;              // nach innen aufgeschwungen
      mesh(tbox(o.w - 0.06, o.top - 0.06, 0.05, 1.2), mat('planks', 0x7a5a3e), (o.w - 0.06) / 2, (o.top - 0.06) / 2 + 0.03, 0, leaf);
      g.add(leaf);
      const f = frameMat();
      const fg = new THREE.Group();
      fg.position.set(x, 0, z);
      fg.rotation.y = rot;
      mesh(new THREE.BoxGeometry(0.08, o.top, t + 0.06), f, -o.w / 2 - 0.04, o.top / 2, 0, fg);
      mesh(new THREE.BoxGeometry(0.08, o.top, t + 0.06), f, o.w / 2 + 0.04, o.top / 2, 0, fg);
      mesh(new THREE.BoxGeometry(o.w + 0.16, 0.1, t + 0.06), f, 0, o.top + 0.05, 0, fg);
      g.add(fg);
    }
  }
  if (b.type === 'house' || b.type === 'house2') {
    const W = b.hw * 2, D = b.hd * 2;
    const { rise, gable } = gableRoof(g, W, D, H + 0.13, b.roof);
    for (const sx of [-1, 1]) {
      const gm = new THREE.Mesh(gable, outer);
      gm.position.set(sx * (W / 2 - 0.001), H + 0.13, 0);
      gm.material.side = THREE.DoubleSide;
      g.add(gm);
    }
    mesh(tbox(0.6, 1.8, 0.6, 1.5), mat('brick'), W * 0.25, H + rise * 0.7, -D * 0.15, g);
    mesh(tbox(W + 0.3, 0.45, D + 0.3, 2), mat('concrete', 0xb8b2a8), 0, -0.25, 0, g);       // Sockel
    mesh(new THREE.BoxGeometry(1.4, 0.12, 0.5), mat('concrete'), 0, 0.0, b.hd + 0.25, g);    // Stufe vor der Tuer
  }
  if (b.type === 'bunker') addSandbagRow(g, b.hw * 1.8, H + 0.4, b.hd - 0.3);
  return g;
}

function tower(b) {
  const g = new THREE.Group();
  const wood = mat('planks', 0xb59a7a);
  const legGeo = tbox(0.24, b.h, 0.24, 1.5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const l = mesh(legGeo, wood, sx * (b.hw - 0.2), b.h / 2 - 0.3, sz * (b.hd - 0.2), g);
    l.rotation.z = -sx * 0.03;
  }
  // Streben
  for (const sz of [-1, 1]) {
    const s = mesh(tbox(0.12, Math.hypot(b.hw * 2, 3.6), 0.12, 1.5), wood, 0, 2.3, sz * (b.hd - 0.2), g);
    s.rotation.z = Math.atan2(b.hw * 2, 3.6);
  }
  mesh(tbox(b.hw * 2 + 0.5, 0.22, b.hd * 2 + 0.5, 1.5), wood, 0, 4.5, 0, g);          // Boden
  for (const [x, z, w, d] of [[0, b.hd + 0.2, b.hw * 2 + 0.5, 0.08], [0, -b.hd - 0.2, b.hw * 2 + 0.5, 0.08],
    [b.hw + 0.2, 0, 0.08, b.hd * 2 + 0.5], [-b.hw - 0.2, 0, 0.08, b.hd * 2 + 0.5]]) {
    mesh(tbox(w, 1.0, d, 1.5), wood, x, 5.1, z, g);                                     // Bruestung
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.12, 1.9, 0.12), wood, sx * (b.hw + 0.15), 6.5, sz * (b.hd + 0.15), g);
  }
  const roof = mesh(tbox(b.hw * 2 + 1.0, 0.08, b.hd * 2 + 1.0, 1.6), mat('iron', 0x7a6a5a, 0.7, 0.4), 0, 7.5, 0, g);
  roof.rotation.x = 0.1;
  // Leiter
  for (const sx of [-0.25, 0.25]) mesh(new THREE.BoxGeometry(0.07, 4.6, 0.07), wood, sx, 2.3, b.hd + 0.35, g);
  for (let i = 0; i < 11; i++) mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), wood, 0, 0.3 + i * 0.4, b.hd + 0.35, g);
  return g;
}

function wall(b) {
  const g = new THREE.Group();
  mesh(tbox(b.hw * 2, b.h + 0.6, b.hd * 2, 2.2), mat('brick', 0xe8e0d8), 0, (b.h - 0.6) / 2, 0, g);
  mesh(tbox(b.hw * 2 + 0.1, 0.1, b.hd * 2 + 0.12, 2), mat('concrete'), 0, b.h, 0, g);
  return g;
}

const bagGeo = new THREE.CapsuleGeometry(0.17, 0.42, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.75, 1.15);
function addSandbagRow(parent, length, y, z) {
  const m = mat('sand', 0xc8b48a);
  const n = Math.max(2, Math.round(length / 0.62));
  for (let i = 0; i < n; i++) {
    const s = mesh(bagGeo, m, -length / 2 + (i + 0.5) * (length / n), y + 0.13, z, parent);
    s.rotation.y = (Math.random() - 0.5) * 0.15;
  }
}
function sandbags(b) {
  const g = new THREE.Group();
  const m = mat('sand', 0xc8b48a);
  const L = b.hw * 2;
  const n = Math.round(L / 0.62);
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < n - (row % 2); i++) {
      const x = -L / 2 + (i + 0.5 + (row % 2) * 0.5) * (L / n);
      const s = mesh(bagGeo, m, x, 0.13 + row * 0.25, (row % 2 ? 0.08 : -0.08), g);
      s.rotation.y = (Math.random() - 0.5) * 0.2;
    }
  }
  return g;
}

export function makeBuildings(layout) {
  const root = new THREE.Group();
  for (const b of layout.buildings) {
    let g;
    switch (b.type) {
      case 'house': case 'house2': case 'bunker': case 'shed': g = enterable(b); break;
      case 'tower': g = tower(b); break;
      case 'wall': g = wall(b); break;
      case 'sandbags': g = sandbags(b); break;
      default: continue;
    }
    g.position.set(b.x, heightAt(b.x, b.z), b.z);
    g.rotation.y = -b.rot;
    root.add(g);
  }
  return root;
}
