// Gebaeude mit echten Texturen (Poly Haven, CC0): Ziegel, Putz, Dachziegel, Beton,
// Wellblech, Holz. Maße und Positionen kommen aus shared/world.js (BUILDINGS).
import * as THREE from 'three';
import { heightAt, buildingParts, furnitureFor, windowList, ladderList } from '../../shared/world.js';
import { particles } from './effects.js';
import { audio } from './audio.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
  opacity: 0.28, depthWrite: false, envMapIntensity: 1.6, emissive: 0xffb860, emissiveIntensity: 0 });
/** Nachts leuchten die Fenster warm (0..1). */
export function setWindowGlow(k) {
  glassMat.emissiveIntensity = k * 1.6;
  glassMat.opacity = 0.28 + k * 0.45;
}
const frameMat = () => mat('planks', 0xd9d2c5);
const darkMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 1 });

function windowAt(parent, x, y, z, rotY, w = 1.1, h = 1.2) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  // Glas + Fensterkreuz: eigene Instanzen (zerschiessbar), siehe makeGlass
  const f = frameMat();
  mesh(new THREE.BoxGeometry(w + 0.16, 0.08, 0.12), f, 0, h / 2 + 0.04, 0, g);
  mesh(new THREE.BoxGeometry(w + 0.22, 0.08, 0.2), f, 0, -h / 2 - 0.04, 0.04, g);
  mesh(new THREE.BoxGeometry(0.08, h, 0.12), f, -w / 2 - 0.04, 0, 0, g);
  mesh(new THREE.BoxGeometry(0.08, h, 0.12), f, w / 2 + 0.04, 0, 0, g);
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
  const gapW = (b.hw * 2 + 0.5) / 2 - 0.35;              // vorne Luecke fuer die Leiter
  for (const [x, z, w, d] of [[-(0.35 + gapW / 2), b.hd + 0.2, gapW, 0.08], [0.35 + gapW / 2, b.hd + 0.2, gapW, 0.08], [0, -b.hd - 0.2, b.hw * 2 + 0.5, 0.08],
    [b.hw + 0.2, 0, 0.08, b.hd * 2 + 0.5], [-b.hw - 0.2, 0, 0.08, b.hd * 2 + 0.5]]) {
    mesh(tbox(w, 1.0, d, 1.5), wood, x, 5.1, z, g);                                     // Bruestung
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.12, 1.9, 0.12), wood, sx * (b.hw + 0.15), 6.5, sz * (b.hd + 0.15), g);
  }
  const roof = mesh(tbox(b.hw * 2 + 1.0, 0.08, b.hd * 2 + 1.0, 1.6), mat('iron', 0x7a6a5a, 0.7, 0.4), 0, 7.5, 0, g);
  roof.rotation.x = 0.1;
  // Leiter
  for (const sx of [-0.25, 0.25]) mesh(new THREE.BoxGeometry(0.07, 5.6, 0.07), wood, sx, 2.8, b.hd + 0.35, g);   // Holme ragen ueber die Plattform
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


// ---------------------------------------------------------------- Moebel
const fabricMats = {};
const fabric = (c) => (fabricMats[c] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
const metal = new THREE.MeshStandardMaterial({ color: 0x6f757a, roughness: 0.45, metalness: 0.7 });
const darkWood = () => mat('planks', 0x6a4a32);
const lightWood = () => mat('planks', 0xc9a27a);
const stoneTop = new THREE.MeshStandardMaterial({ color: 0x9a9a96, roughness: 0.5 });
const BOOK = [0x7a2a22, 0x2a4a6a, 0x3a5a2a, 0x8a7a3a, 0x5a3a5a, 0x2a2a2a];

function legs(g, w, d, h, m, t = 0.06) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(new THREE.BoxGeometry(t, h, t), m, sx * (w / 2 - t), h / 2, sz * (d / 2 - t), g);
}
function furniture(type, rnd) {
  const g = new THREE.Group();
  const W = (w, h, d, m, x, y, z, tile = 0.8) => mesh(tbox(w, h, d, tile), m, x, y, z, g);
  switch (type) {
    case 'table': { const m = darkWood(); W(1.4, 0.05, 0.8, m, 0, 0.735, 0); legs(g, 1.4, 0.8, 0.71, m); break; }
    case 'desk': { const m = lightWood(); W(1.2, 0.05, 0.62, m, 0, 0.735, 0); legs(g, 1.2, 0.62, 0.71, m); W(0.4, 0.5, 0.56, m, 0.38, 0.46, 0);
      W(0.32, 0.22, 0.03, fabric(0x1c1c1c), -0.2, 0.86, -0.15); break; }
    case 'chair': { const m = darkWood(); W(0.44, 0.05, 0.44, m, 0, 0.45, 0); legs(g, 0.44, 0.44, 0.43, m, 0.04);
      W(0.44, 0.48, 0.04, m, 0, 0.7, -0.2); break; }
    case 'bed': { const m = darkWood(); W(0.98, 0.28, 2.0, m, 0, 0.16, 0); W(0.92, 0.18, 1.9, fabric(0xe8e4da), 0, 0.39, 0.02);
      W(0.6, 0.12, 0.34, fabric(0xf4f2ec), 0, 0.53, -0.72); W(0.94, 0.06, 1.25, fabric([0x5a6a8a, 0x8a4a3a, 0x4a6a4a][Math.floor(rnd * 3)]), 0, 0.5, 0.35);
      W(0.98, 0.95, 0.07, m, 0, 0.48, -0.98); break; }
    case 'nightstand': { const m = darkWood(); W(0.45, 0.55, 0.4, m, 0, 0.275, 0); W(0.38, 0.02, 0.01, fabric(0x1a1a1a), 0, 0.42, 0.2);
      W(0.12, 0.25, 0.12, fabric(0xe8d8a8), 0.08, 0.68, 0); break; }
    case 'wardrobe': { const m = darkWood(); W(1.1, 1.95, 0.58, m, 0, 0.975, 0); W(0.02, 1.8, 0.01, fabric(0x2a1e14), 0, 0.98, 0.295);
      for (const sx of [-1, 1]) W(0.03, 0.18, 0.03, metal, sx * 0.07, 1.05, 0.31); break; }
    case 'shelf': { const m = lightWood(); W(0.95, 1.8, 0.03, m, 0, 0.9, -0.165);
      for (const sx of [-1, 1]) W(0.03, 1.8, 0.36, m, sx * 0.46, 0.9, 0);
      for (let k = 0; k < 5; k++) {
        const y = 0.05 + k * 0.42; W(0.9, 0.03, 0.34, m, 0, y, 0);
        if (k < 4) { let x = -0.4; while (x < 0.36) { const bw = 0.03 + ((x * 97 + k) % 0.05 + 0.05) * 0.6; const bh = 0.22 + ((x * 31 + k) % 0.1);
          mesh(new THREE.BoxGeometry(bw, bh, 0.22), fabric(BOOK[Math.floor(Math.abs(x * 50 + k * 7)) % BOOK.length]), x + bw / 2, y + 0.015 + bh / 2, 0.02, g); x += bw + 0.006; } }
      } break; }
    case 'sofa': { const c = fabric([0x6a4a3a, 0x3a4a5a, 0x5a5a4a][Math.floor(rnd * 3)]);
      W(1.9, 0.42, 0.86, c, 0, 0.21, 0); W(1.9, 0.48, 0.2, c, 0, 0.62, -0.33); for (const sx of [-1, 1]) W(0.18, 0.6, 0.86, c, sx * 0.86, 0.3, 0);
      for (const sx of [-1, 1]) W(0.74, 0.14, 0.6, c, sx * 0.38, 0.49, 0.08); break; }
    case 'counter': { const m = lightWood(); W(1.9, 0.88, 0.6, m, 0, 0.44, 0); mesh(new THREE.BoxGeometry(1.92, 0.04, 0.63), stoneTop, 0, 0.9, 0.01, g);
      mesh(new THREE.BoxGeometry(0.5, 0.02, 0.38), metal, 0.45, 0.925, 0.02, g); for (let k = 0; k < 3; k++) W(0.58, 0.02, 0.01, fabric(0x3a2a1a), -0.62 + k * 0.62, 0.62, 0.301);
      W(1.9, 0.6, 0.3, m, 0, 1.75, -0.15); break; }
    case 'crate': { W(0.9, 0.7, 0.6, mat('planks', 0x9a8a5a), 0, 0.35, 0, 0.6); W(0.92, 0.05, 0.62, mat('planks', 0x6a5a3a), 0, 0.71, 0, 0.6); break; }
    case 'metalshelf': { for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(new THREE.BoxGeometry(0.04, 1.9, 0.04), metal, sx * 0.58, 0.95, sz * 0.2, g);
      for (let k = 0; k < 4; k++) { mesh(new THREE.BoxGeometry(1.2, 0.03, 0.45), metal, 0, 0.1 + k * 0.58, 0, g);
        if (k < 3) W(0.5, 0.3, 0.34, mat('planks', 0x7a7a4a), -0.3 + (k % 2) * 0.5, 0.27 + k * 0.58, 0, 0.5); } break; }
    case 'radiotable': { const m = darkWood(); W(1.3, 0.05, 0.7, m, 0, 0.755, 0); legs(g, 1.3, 0.7, 0.73, m);
      W(0.5, 0.28, 0.3, fabric(0x3a4a32), -0.25, 0.92, -0.1); mesh(new THREE.BoxGeometry(0.015, 0.6, 0.015), metal, -0.05, 1.3, -0.15, g);
      W(0.3, 0.02, 0.22, fabric(0xd8d0b8), 0.3, 0.79, 0.1); break; }
    case 'workbench': { const m = darkWood(); W(1.8, 0.08, 0.7, m, 0, 0.88, 0); legs(g, 1.8, 0.7, 0.84, m, 0.08); W(1.7, 0.03, 0.6, m, 0, 0.25, 0);
      mesh(new THREE.BoxGeometry(0.18, 0.12, 0.12), metal, 0.7, 0.98, 0.2, g); mesh(new THREE.BoxGeometry(0.3, 0.04, 0.05), metal, -0.3, 0.94, 0.1, g);
      W(1.8, 0.9, 0.03, mat('planks', 0xa08060), 0, 1.4, -0.34); break; }
    default: break;
  }
  return g;
}

function addFurniture(g, b) {
  for (const f of furnitureFor(b)) {
    const m = furniture(f.type, (Math.abs(f.x * 13.7 + f.z * 7.3)) % 1);
    m.position.set(f.x, f.y, f.z);
    m.rotation.y = -f.rot;
    g.add(m);
  }
}

// ---------------------------------------------------------------- Zusammenfassen
// Alle statischen Teile werden pro Material zu einem Mesh verschmolzen -> wenige Draw-Calls
// (wichtig fuers Handy). Durchsichtiges Glas bleibt getrennt.
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (geo.index) geo = geo.toNonIndexed();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
  });
  const out = new THREE.Group();
  for (const [m, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mm = new THREE.Mesh(merged, m);
    mm.castShadow = !m.transparent;
    mm.receiveShadow = true;
    out.add(mm);
    for (const g2 of geos) g2.dispose();
  }
  return out;
}

// ---------------------------------------------------------------- Glasscheiben
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const glass = { ims: [], orig: [], index: new Map(), broken: new Set() };
/** Alle Scheiben + Fensterkreuze als Instanzen (einzeln zerbrechbar). */
export function makeGlass() {
  const wins = windowList();
  const pane = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.05), glassMat, wins.length);
  const barMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c5, roughness: 0.8 });
  const barV = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 1, 0.08), barMat, wins.length);
  const barH = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.08), barMat, wins.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  wins.forEach((w, i) => {
    const h = w.top - w.bottom, cy = (w.top + w.bottom) / 2;
    q.setFromAxisAngle(up, Math.atan2(w.nx, w.nz));
    const p = new THREE.Vector3(w.cx, cy, w.cz);
    pane.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(w.hw * 2, h, 1)));
    barV.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(1, h, 1)));
    barH.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(w.hw * 2, 1, 1)));
    glass.index.set(w.id, { i, w });
  });
  const g = new THREE.Group();
  for (const im of [pane, barV, barH]) {
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    im.receiveShadow = true; im.castShadow = im !== pane;
    glass.ims.push(im); glass.orig.push(im.instanceMatrix.array.slice());
    g.add(im);
  }
  return g;
}
export const glassIntact = (id) => glass.index.has(id) && !glass.broken.has(id);
export function shatterGlass(id, fx = true) {
  const e = glass.index.get(id);
  if (!e || glass.broken.has(id)) return;
  glass.broken.add(id);
  for (const im of glass.ims) { im.setMatrixAt(e.i, HIDE); im.instanceMatrix.needsUpdate = true; }
  if (!fx) return;
  const c = new THREE.Vector3(e.w.cx, (e.w.top + e.w.bottom) / 2, e.w.cz);
  particles(c, 0xcfe8f2, 16, 3.2, 0.05);
  particles(c.clone().setY(e.w.bottom + 0.1), 0xe8f6fb, 8, 1.5, 0.035);
  audio.playAt('hit', c.x, c.y, c.z, { volume: 0.7, maxDist: 60 });
}
export function resetGlass(list = []) {
  glass.ims.forEach((im, k) => { im.instanceMatrix.array.set(glass.orig[k]); im.instanceMatrix.needsUpdate = true; });
  glass.broken.clear();
  for (const id of list) shatterGlass(id, false);
}

/** Metall-Leitern an Bunkern und Schuppen (Leitern der Tuerme sind Teil des Turms). */
function makeRoofLadders() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x5a5e60, metalness: 0.8, roughness: 0.45 });
  for (const L of ladderList()) {
    if (L.type === 'tower') continue;
    const h = L.top - L.bottom + 0.9;
    const lg = new THREE.Group();
    lg.position.set(L.x, L.bottom, L.z);
    lg.rotation.y = Math.atan2(L.nx, L.nz);
    for (const sx of [-0.24, 0.24]) mesh(new THREE.BoxGeometry(0.05, h, 0.05), steel, sx, h / 2 - 0.1, 0, lg);
    for (let y = 0.3; y < h - 0.6; y += 0.32) mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 6).rotateZ(Math.PI / 2), steel, 0, y, 0, lg);
    for (const sx of [-0.24, 0.24]) mesh(new THREE.BoxGeometry(0.05, 0.05, 0.3), steel, sx, L.top - L.bottom - 0.2, -0.15, lg);   // Halter an der Wand
    g.add(lg);
  }
  return g;
}

export function makeBuildings(layout) {
  const root = new THREE.Group();
  root.add(makeRoofLadders());
  for (const b of layout.buildings) {
    let g;
    switch (b.type) {
      case 'house': case 'house2': case 'bunker': case 'shed': g = enterable(b); addFurniture(g, b); break;
      case 'tower': g = tower(b); break;
      case 'wall': g = wall(b); break;
      case 'sandbags': g = sandbags(b); break;
      default: continue;
    }
    g.position.set(b.x, heightAt(b.x, b.z), b.z);
    g.rotation.y = -b.rot;
    root.add(g);
  }
  return mergeStatic(root);
}
