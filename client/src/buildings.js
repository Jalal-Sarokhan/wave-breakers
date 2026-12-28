// Gebaeude mit echten Texturen (Poly Haven, CC0): Ziegel, Putz, Dachziegel, Beton,
// Wellblech, Holz. Maße und Positionen kommen aus shared/world.js (BUILDINGS).
import * as THREE from 'three';
import { heightAt } from '../../shared/world.js';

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
    matCache[key] = new THREE.MeshStandardMaterial({ map: name ? tex(name) : null, color, roughness: rough, metalness: metal });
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

const glassMat = new THREE.MeshStandardMaterial({ color: 0x23323c, roughness: 0.15, metalness: 0.4, envMapIntensity: 1.5 });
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

function house(b, wallName) {
  const g = new THREE.Group();
  const W = b.hw * 2, D = b.hd * 2, H = b.h;
  const wallMat = mat(wallName, wallName === 'plaster' ? 0xf1e8d8 : 0xffffff);
  mesh(tbox(W, H + 1, D, wallName === 'brick' ? 2.5 : 3), wallMat, 0, (H - 1) / 2, 0, g);
  mesh(tbox(W + 0.3, 0.45, D + 0.3, 2), mat('concrete', 0xb8b2a8), 0, -0.25, 0, g);   // Sockel
  const { rise, gable } = gableRoof(g, W, D, H, b.roof);
  for (const sx of [-1, 1]) {
    const gm = new THREE.Mesh(gable, wallMat);
    gm.position.set(sx * (W / 2 - 0.001), H, 0);
    gm.material.side = THREE.DoubleSide;
    g.add(gm);
  }
  // Tuer
  mesh(tbox(1.15, 2.15, 0.12, 1.2), mat('planks', 0x8a6a4a), 0, 1.07, D / 2 + 0.04, g);
  mesh(new THREE.BoxGeometry(1.4, 0.12, 0.5), mat('concrete'), 0, 0.02, D / 2 + 0.25, g);
  // Fenster je Stockwerk
  const floors = b.type === 'house2' ? 2 : 1;
  for (let f = 0; f < floors; f++) {
    const y = 1.75 + f * 2.9;
    const xs = W > 8 ? [-W / 2 + 1.5, W / 2 - 1.5] : [-W / 2 + 1.3, W / 2 - 1.3];
    for (const x of xs) {
      windowAt(g, x, y, D / 2 + 0.03, 0);
      windowAt(g, x, y, -D / 2 - 0.03, Math.PI);
    }
    if (f > 0) windowAt(g, 0, y, D / 2 + 0.03, 0);
    windowAt(g, W / 2 + 0.03, y, 0, Math.PI / 2, 1.0);
    windowAt(g, -W / 2 - 0.03, y, 0, -Math.PI / 2, 1.0);
  }
  // Schornstein
  mesh(tbox(0.6, 1.8, 0.6, 1.5), mat('brick'), W * 0.25, H + rise * 0.7, -D * 0.15, g);
  return g;
}

function bunker(b) {
  const g = new THREE.Group();
  const W = b.hw * 2, D = b.hd * 2, H = b.h;
  const c = mat('concrete', 0xc9c4b8);
  mesh(tbox(W, H + 1, D, 3), c, 0, (H - 1) / 2, 0, g);
  mesh(tbox(W + 0.5, 0.35, D + 0.5, 3), c, 0, H + 0.17, 0, g);
  mesh(new THREE.BoxGeometry(W * 0.7, 0.28, 0.1), darkMat, 0, H * 0.68, D / 2 + 0.01, g);    // Sehschlitz
  mesh(new THREE.BoxGeometry(1.0, 1.9, 0.1), darkMat, -W / 2 + 0.9, 0.95, -D / 2 - 0.01, g); // Eingang
  addSandbagRow(g, W * 0.9, H + 0.35, D / 2 - 0.3);
  return g;
}

function shed(b) {
  const g = new THREE.Group();
  const W = b.hw * 2, D = b.hd * 2, H = b.h;
  const iron = mat('iron', 0x9aa39a, 0.7, 0.4);
  mesh(tbox(W, H + 1, D, 1.6), iron, 0, (H - 1) / 2, 0, g);
  const r = mesh(tbox(W + 0.4, 0.08, D + 0.6, 1.6), mat('iron', 0x8a6a55, 0.65, 0.45), 0, H + 0.25, 0, g);
  r.rotation.x = 0.12;
  mesh(new THREE.BoxGeometry(1.2, 2.0, 0.06), mat('planks', 0x6a5a48), 0, 1.0, D / 2 + 0.03, g);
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
      case 'house': case 'house2': g = house(b, b.style); break;
      case 'bunker': g = bunker(b); break;
      case 'shed': g = shed(b); break;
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
