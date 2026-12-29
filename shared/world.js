// Die Insel: Gelaende-Hoehe, Platzierung von Baeumen/Felsen/Haeusern/Kisten
// und Kollisions-/Sichtlinien-Tests. Laeuft identisch auf Server und Client
// (gleicher Seed -> gleiche Insel bei allen Spielern).
import * as C from './config.js';

// ---------------------------------------------------------------- Zufall
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- Gebaeude
// Feste, fuer alle gleiche Liste (Seed 42). Typen:
//   house (1 Stock), house2 (2 Stoecke), bunker, tower (Wachturm), shed (Wellblech-Huette),
//   wall (Mauerstueck), sandbags (Sandsack-Stellung)
// rot = Radiant; lokal -> Welt: wx = x + lx*cos - lz*sin, wz = z + lx*sin + lz*cos
const VILLAGES = [[52, 38], [-62, -34], [14, -86], [-44, 78], [92, -42], [-98, 30]];
const OUTPOSTS = [[78, 88], [-30, -105], [105, 12], [-85, -78]];

function makeBuildings() {
  const rng = mulberry32(42);
  const R = C.ISLAND_RADIUS;
  const list = [];
  const free = (x, z, rad) => Math.hypot(x, z) < R - 14 && Math.hypot(x, z) > 16 &&
    list.every((b) => Math.hypot(b.x - x, b.z - z) > rad + b.rad + 3.5);
  const add = (b) => { b.rad = Math.max(b.hw, b.hd) * 1.15; if (free(b.x, b.z, b.rad)) { list.push(b); return true; } return false; };
  const styles = ['brick', 'plaster', 'plaster', 'brick'];
  const roofs = [0xa8432f, 0x8a3a2a, 0x5a5048, 0x9a5a3a];

  VILLAGES.forEach(([vx, vz], vi) => {
    const n = 4 + Math.floor(rng() * 2);
    for (let i = 0; i < n * 3 && list.filter((b) => b.village === vi).length < n; i++) {
      const a = rng() * Math.PI * 2, d = 9 + rng() * 9;
      const x = vx + Math.cos(a) * d, z = vz + Math.sin(a) * d;
      const two = rng() < 0.3;
      add({ type: two ? 'house2' : 'house', village: vi, x, z, rot: -a + Math.PI / 2 + (rng() - 0.5) * 0.4,
        hw: two ? 4.4 : 3.6 + rng() * 1.2, hd: two ? 3.4 : 3 + rng() * 0.8, h: two ? 6.2 : 3.3,
        style: styles[(vi + i) % styles.length], roof: roofs[Math.floor(rng() * roofs.length)] });
    }
    for (let i = 0; i < 6; i++) {
      const a = rng() * Math.PI * 2, d = 5 + rng() * 22;
      if (add({ type: 'shed', village: vi, x: vx + Math.cos(a) * d, z: vz + Math.sin(a) * d, rot: rng() * 6, hw: 2.2, hd: 1.8, h: 2.6 })) break;
    }
    for (let i = 0; i < 3; i++) {
      const a = rng() * Math.PI * 2, d = 20 + rng() * 6;
      add({ type: 'wall', x: vx + Math.cos(a) * d, z: vz + Math.sin(a) * d, rot: -a, hw: 2.5 + rng() * 2, hd: 0.25, h: 1.35 });
    }
  });
  OUTPOSTS.forEach(([ox, oz]) => {
    const rot = Math.atan2(ox, oz) + Math.PI;
    add({ type: 'bunker', x: ox, z: oz, rot, hw: 3.2, hd: 2.5, h: 2.4 });
    add({ type: 'tower', x: ox + 9 * Math.cos(rot), z: oz - 9 * Math.sin(rot), rot, hw: 1.6, hd: 1.6, h: 6 });
    for (const off of [-1, 1]) {
      add({ type: 'sandbags', x: ox + off * 7 * Math.sin(rot) + 5 * Math.cos(rot), z: oz + off * 7 * Math.cos(rot) - 5 * Math.sin(rot),
        rot: rot + off * 0.5, hw: 2.4, hd: 0.45, h: 1.05 });
    }
  });
  // verstreute Deckung
  for (let i = 0; i < 40 && list.length < 70; i++) {
    const r = 22 + rng() * (R - 40), a = rng() * Math.PI * 2;
    const x = r * Math.cos(a), z = r * Math.sin(a);
    const roll = rng();
    if (roll < 0.35) add({ type: 'sandbags', x, z, rot: rng() * 6, hw: 2.2, hd: 0.45, h: 1.05 });
    else if (roll < 0.65) add({ type: 'wall', x, z, rot: rng() * 6, hw: 2 + rng() * 2.5, hd: 0.25, h: 1.2 + rng() * 0.6 });
    else if (roll < 0.8) add({ type: 'tower', x, z, rot: rng() * 6, hw: 1.6, hd: 1.6, h: 6 });
    else add({ type: 'shed', x, z, rot: rng() * 6, hw: 2.2, hd: 1.8, h: 2.6 });
  }
  return list;
}
export const BUILDINGS = makeBuildings();
const FLATTENED = new Set(['house', 'house2', 'bunker', 'shed', 'tower']);

// eingeebnete Bereiche: x, z, innen, aussen
const FLAT = [[0, 0, 7, 15], ...BUILDINGS.filter((b) => FLATTENED.has(b.type))
  .map((b) => [b.x, b.z, Math.max(b.hw, b.hd) + 2.5, Math.max(b.hw, b.hd) + 9])];

const smooth = (e0, e1, x) => {
  let t = (x - e0) / (e1 - e0);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};

function baseHeight(x, z) {
  const R = C.ISLAND_RADIUS;
  const r = Math.sqrt(x * x + z * z);
  const land = smooth(R + 8, R - 4, r);
  const hillW = smooth(R + 2, R - 14, r);
  const hills =
    (1.3 * Math.sin(x * 0.055 + 0.7) * Math.cos(z * 0.048 - 0.4) +
      0.7 * Math.sin(x * 0.11 - z * 0.09 + 2.1) +
      0.35 * Math.sin(x * 0.23 + z * 0.19 + 0.3) * Math.cos(z * 0.21 - x * 0.07) +
      0.12 * Math.sin(x * 0.5 + 1.3) * Math.sin(z * 0.47 + 0.8)) *
    0.62 * 2.2; // Huegel etwas kraeftiger als im Original -> mehr Deckung
  return land * (1.6 + hills * hillW) + (1 - land) * -3.0;
}
const FLAT_TARGET = FLAT.map(([fx, fz]) => baseHeight(fx, fz));

export function heightAt(x, z) {
  let h = baseHeight(x, z);
  for (let i = 0; i < FLAT.length; i++) {
    const [fx, fz, ri, ro] = FLAT[i];
    const d = Math.hypot(x - fx, z - fz);
    const w = 1 - smooth(ri, ro, d);
    h += (FLAT_TARGET[i] - h) * w;
  }
  return h;
}

// ---------------------------------------------------------------- Layout
// obstacles: Kollision + Sichtlinie
//   {t:'cyl', x, z, r, y0, h}            Baumstamm, Fass
//   {t:'sph', x, y, z, r}                Felsen
//   {t:'box', x, z, hw, hd, rot, y0, h}  Haus, Kiste (rot = Radiant)
export function buildLayout(seed = C.WORLD_SEED) {
  const rng = mulberry32(seed);
  const R = C.ISLAND_RADIUS;
  const obstacles = [];
  const trees = [];
  const rocks = [];
  const bushes = [];
  const crates = [];
  const barrels = [];

  for (const b of BUILDINGS) buildingObstacles(b, obstacles);

  const crateSpots = [];
  for (const b of BUILDINGS) {
    if (!['house', 'house2', 'bunker', 'shed'].includes(b.type)) continue;
    const local = (lx, lz) => [b.x + lx * Math.cos(b.rot) - lz * Math.sin(b.rot), b.z + lx * Math.sin(b.rot) + lz * Math.cos(b.rot)];
    const ox = b.hw + 1.3, oz = b.hd + 1.3;
    if (rng() < 0.75) crateSpots.push([...local(ox, -b.hd * 0.5), rng() < 0.4]);
    if (rng() < 0.5) crateSpots.push([...local(-ox, b.hd * 0.3), false]);
    if (rng() < 0.6) barrels.push(local(-ox + 0.2, -oz + 0.6));
    if (rng() < 0.35) barrels.push(local(-ox - 0.6, -oz + 1.3));
  }
  for (let i = 0; i < 34; i++) {
    const r = 16 + rng() * (R - 26);
    const a = rng() * Math.PI * 2;
    const x = r * Math.cos(a), z = r * Math.sin(a), stack = rng() < 0.3;
    if (BUILDINGS.some((b) => Math.hypot(b.x - x, b.z - z) < b.rad + 1.5)) continue;   // nicht in Haeuser stellen
    crateSpots.push([x, z, stack]);
  }
  for (const [x, z, stack] of crateSpots) {
    const rot = rng() < 0.5 ? 0 : Math.PI / 4;
    const y = heightAt(x, z);
    const refs = [crates.length];
    crates.push({ x, z, y, s: 1.1, rot });
    if (stack) { refs.push(crates.length); crates.push({ x: x + 0.1, z: z - 0.05, y: y + 1.1, s: 0.95, rot: rot + Math.PI / 4 }); }
    // break: mit dem Jeep zerstoerbar (refs = Grafik-Instanzen)
    obstacles.push({ t: 'box', x, z, hw: 0.6, hd: 0.6, rot, y0: y - 0.2, h: stack ? 2.25 : 1.3, brk: 'crate', refs });
  }
  barrels.forEach(([x, z], i) => {
    obstacles.push({ t: 'cyl', x, z, r: 0.4, y0: heightAt(x, z) - 0.2, h: 1.25, brk: 'barrel', refs: [i] });
  });

  const placed = crateSpots.map(([x, z]) => [x, z]);
  const spacing2 = C.TREE_MIN_SPACING ** 2;
  const findSpot = (minClear2, checkSpacing, maxR = R - 8) => {
    for (let k = 0; k < 40; k++) {
      const r = Math.sqrt(rng()) * maxR;
      const a = rng() * Math.PI * 2;
      const x = r * Math.cos(a), z = r * Math.sin(a);
      if (x * x + z * z < minClear2) continue;
      if (BUILDINGS.some((b) => (x - b.x) ** 2 + (z - b.z) ** 2 < (b.rad + 4.5) ** 2)) continue;
      if (checkSpacing && placed.some(([px, pz]) => (x - px) ** 2 + (z - pz) ** 2 < spacing2)) continue;
      return [x, z];
    }
    return null;
  };

  const clear2 = C.SPAWN_CLEAR_RADIUS ** 2;
  for (let i = 0; i < C.NUM_TREES; i++) {
    const spot = findSpot(clear2, true);
    if (!spot) continue;
    placed.push(spot);
    const [x, z] = spot;
    const y = heightAt(x, z);
    const roll = rng();
    if (roll < 0.78) {
      const kind = roll < 0.48 ? 'oak' : 'pine';
      const s = 0.85 + rng() * 0.5;
      trees.push({ kind, x, y, z, s, rot: rng() * Math.PI * 2 });
      // duenne (kleine) Baeume kann der Jeep umfahren
      obstacles.push({ t: 'cyl', x, z, r: 0.42 * s, y0: y - 0.5, h: 7 * s, ...(s < 1.05 ? { brk: 'tree', refs: [trees.length - 1] } : {}) });
    } else {
      const s = 0.9 + rng() * 1.3;
      rocks.push({ x, y: y - 0.2 * s, z, s, rot: rng() * Math.PI * 2 });
      obstacles.push({ t: 'sph', x, y: y + 0.2 * s - 0.2 * s, z, r: s * 0.95 });
      if (rng() < 0.5) {
        const a = rng() * Math.PI * 2;
        const s2 = s * (0.35 + rng() * 0.2);
        const px = x + Math.cos(a) * s * 1.1, pz = z + Math.sin(a) * s * 1.1;
        rocks.push({ x: px, y: heightAt(px, pz) - 0.15 * s2, z: pz, s: s2, rot: rng() * 6 });
      }
    }
  }
  // umgestuerzte Baumstaemme (Deckung zum Hinlegen/Ducken)
  const logs = [];
  for (let i = 0; i < 28; i++) {
    const spot = findSpot(clear2, true);
    if (!spot) continue;
    placed.push(spot);
    const [x, z] = spot;
    const len = 3.2 + rng() * 3.5, r = 0.22 + rng() * 0.16, rot = rng() * Math.PI;
    const y = heightAt(x, z);
    logs.push({ x, y, z, len, r, rot });
    obstacles.push({ t: 'box', x, z, hw: len / 2, hd: r * 0.95, rot, y0: y - 0.3, h: r * 2 + 0.25 });
  }
  for (let i = 0; i < 120; i++) {
    const spot = findSpot((C.SPAWN_CLEAR_RADIUS * 0.6) ** 2, false);
    if (spot) bushes.push({ x: spot[0], z: spot[1], y: heightAt(spot[0], spot[1]), s: 0.7 + rng() * 0.6 });
  }

  const grid = buildGrid(obstacles);
  const nav = buildNav(BUILDINGS);
  const weaponSpots = buildWeaponSpots(nav);
  const layout = { obstacles, trees, rocks, bushes, crates, barrels, logs, buildings: BUILDINGS, grid, nav, weaponSpots };
  layout.vehicleSpots = buildVehicleSpots(layout);
  layout.lootSpots = buildLootSpots(layout);
  return layout;
}

// ---------------------------------------------------------------- Begehbare Gebaeude
// Gemeinsame Bauteil-Beschreibung (lokale Koordinaten, Boden des Gebaeudes = y 0) fuer
// Kollision (Server + Client) und Grafik (Client). Vorne = +z (Tuer), hinten = -z.
export const STORY = 3.1;           // Geschosshoehe
const SLAB = 0.2;                    // Deckenstaerke
const STAIR_STEPS = 11;
const STAIR_RUN = 0.3;
const STAIR_W = 1.0;

/** Wand entlang u (Laenge L, Hoehe H) mit Oeffnungen [{u, w, bottom, top}] -> Rechteck-Stuecke.
 *  Mehrere Oeffnungen uebereinander (Tuer unten, Fenster oben) sind erlaubt. */
function wallPieces(L, H, ops) {
  const cuts = new Set([-L / 2, L / 2]);
  for (const o of ops) { cuts.add(Math.max(-L / 2, o.u - o.w / 2)); cuts.add(Math.min(L / 2, o.u + o.w / 2)); }
  const us = [...cuts].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < us.length - 1; i++) {
    const u0 = us[i], u1 = us[i + 1], um = (u0 + u1) / 2;
    if (u1 - u0 < 0.005) continue;
    const holes = ops.filter((o) => Math.abs(um - o.u) < o.w / 2).map((o) => [o.bottom, o.top]).sort((a, b) => a[0] - b[0]);
    let v = 0;
    for (const [b0, b1] of holes) {
      if (b0 > v + 0.01) out.push({ u0, u1, v0: v, v1: b0 });
      v = Math.max(v, b1);
    }
    if (v < H - 0.01) out.push({ u0, u1, v0: v, v1: H });
  }
  return out;
}

/**
 * Bauteile eines begehbaren Gebaeudes oder null.
 * parts: {kind, x, y, z, hx, hy, hz} (Mittelpunkt + halbe Masse, lokal)
 *   kind: wall | inner | floor | slab | step | ceiling | roof
 * openings: {side, u, w, bottom, top, kind: door|window|slit} fuer Fenster/Tuer-Grafik
 */
export function buildingParts(b) {
  if (!['house', 'house2', 'bunker', 'shed'].includes(b.type)) return null;
  const parts = [], openings = [];
  const hw = b.hw, hd = b.hd;
  const floors = b.type === 'house2' ? 2 : 1;
  const H = b.type === 'bunker' ? 2.4 : b.type === 'shed' ? 2.6 : floors * STORY;
  const t = b.type === 'bunker' ? 0.35 : 0.2;
  const ops = { front: [], back: [], left: [], right: [] };
  const op = (side, u, w, bottom, top, kind) => { ops[side].push({ u, w, bottom, top }); openings.push({ side, u, w, bottom, top, kind }); };

  if (b.type === 'house' || b.type === 'house2') {
    for (let f = 0; f < floors; f++) {
      const y0 = f * STORY;
      if (f === 0) op('front', 0, 1.15, 0, 2.2, 'door');
      else op('front', 0, 1.1, y0 + 0.95, y0 + 2.15, 'window');
      for (const s of [-1, 1]) {
        op('front', s * (hw - 1.35), 1.1, y0 + 0.95, y0 + 2.15, 'window');
        op('back', s * (hw - 1.35), 1.1, y0 + 0.95, y0 + 2.15, 'window');
      }
      op('left', 0.4, 1.0, y0 + 0.95, y0 + 2.15, 'window');
      op('right', 0.4, 1.0, y0 + 0.95, y0 + 2.15, 'window');
    }
  } else if (b.type === 'bunker') {
    op('front', 0, hw * 1.4, 1.35, 1.7, 'slit');
    op('back', -hw + 1.0, 1.05, 0, 2.0, 'door');
    op('left', 0, 0.9, 1.35, 1.7, 'slit');
  } else {
    op('front', 0, 1.2, 0, 2.05, 'door');
    op('right', 0.2, 0.8, 1.05, 1.65, 'window');
  }

  const push = (kind, x, y, z, hx, hy, hz) => parts.push({ kind, x, y, z, hx, hy, hz });
  // Aussenwaende: vorne/hinten volle Breite, Seiten dazwischen
  for (const [side, zc] of [['front', hd - t / 2], ['back', -(hd - t / 2)]]) {
    const sgn = side === 'front' ? 1 : -1;
    for (const p of wallPieces(2 * hw, H, ops[side])) {
      // hinten laeuft u von rechts nach links (von aussen gesehen) -> fuer einfache Logik nicht spiegeln
      push('wall', (p.u0 + p.u1) / 2, (p.v0 + p.v1) / 2, zc, (p.u1 - p.u0) / 2, (p.v1 - p.v0) / 2, t / 2);
    }
    void sgn;
  }
  for (const [side, xc] of [['right', hw - t / 2], ['left', -(hw - t / 2)]]) {
    const L = 2 * (hd - t);
    for (const p of wallPieces(L, H, ops[side])) {
      push('wall', xc, (p.v0 + p.v1) / 2, (p.u0 + p.u1) / 2, t / 2, (p.v1 - p.v0) / 2, (p.u1 - p.u0) / 2);
    }
  }
  const ix = hw - t, iz = hd - t;               // Innenmasse (halb)
  push('floor', 0, 0.06 - 0.2, 0, ix, 0.2, iz);    // Fussboden (Oberkante 0.06)

  if (floors === 2) {
    // Treppe an der Rueckwand, steigt nach +x
    const x0 = -ix + 1.0, z0 = -iz, rise = (STORY + SLAB / 2 - 0.06) / STAIR_STEPS;
    for (let i = 0; i < STAIR_STEPS; i++) {
      const top = 0.06 + (i + 1) * rise;
      push('step', x0 + (i + 0.5) * STAIR_RUN, top / 2, z0 + STAIR_W / 2, STAIR_RUN / 2, top / 2, STAIR_W / 2);
    }
    // Zwischendecke mit Treppenloch
    const hx0 = x0 - 0.05, hx1 = x0 + STAIR_STEPS * STAIR_RUN + 0.1, hz1 = z0 + STAIR_W + 0.08;
    const yS = STORY, hy = SLAB / 2;
    push('slab', 0, yS, (hz1 + iz) / 2, ix, hy, (iz - hz1) / 2);                       // vorderer Teil
    push('slab', (hx1 + ix) / 2, yS, (z0 + hz1) / 2, (ix - hx1) / 2, hy, (hz1 - z0) / 2); // neben dem Loch rechts
    if (hx0 > -ix + 0.05) push('slab', (-ix + hx0) / 2, yS, (z0 + hz1) / 2, (hx0 + ix) / 2, hy, (hz1 - z0) / 2);
    // Gelaender am Treppenloch (oben, vorne)
    push('rail', (hx0 + hx1) / 2, yS + 0.55, hz1 + 0.03, (hx1 - hx0) / 2, 0.45, 0.03);
  }
  // Zwischenwand mit Durchgang in breiten Haeusern (je Stockwerk)
  if ((b.type === 'house' || b.type === 'house2') && hw >= 3.9) {
    const xw = floors === 2 ? hw * 0.45 : hw * 0.15;
    for (let f = 0; f < floors; f++) {
      const y0 = f * STORY + (f ? SLAB / 2 : 0.06), h = STORY - (f ? SLAB : SLAB / 2) - 0.06;
      for (const p of wallPieces(2 * iz, h, [{ u: 0.5, w: 1.05, bottom: 0, top: 2.1 }])) {
        push('inner', xw, y0 + (p.v0 + p.v1) / 2, (p.u0 + p.u1) / 2, 0.06, (p.v1 - p.v0) / 2, (p.u1 - p.u0) / 2);
      }
    }
  }
  // Decke / Dach-Platte
  if (b.type === 'bunker') push('roof', 0, H + 0.2, 0, hw + 0.25, 0.2, hd + 0.25);
  else if (b.type === 'shed') push('roof', 0, H + 0.08, 0, hw + 0.2, 0.08, hd + 0.3);
  else push('ceiling', 0, H + 0.05, 0, hw, 0.08, hd);
  return { parts, openings, H, t, floors };
}


// ---------------------------------------------------------------- Moebel
// Deterministisch pro Gebaeude. Moebel sind echte Deckung (Kollision + Schuesse).
// Wege zwischen Tuer, Durchgang und Treppe bleiben frei, damit Gegner weiter stuermen koennen.
const FURN = {
  table: { w: 1.4, d: 0.8, h: 0.76 }, chair: { w: 0.46, d: 0.46, h: 0.92 }, bed: { w: 0.98, d: 2.0, h: 0.6 },
  wardrobe: { w: 1.1, d: 0.58, h: 1.95 }, shelf: { w: 0.95, d: 0.36, h: 1.8 }, sofa: { w: 1.9, d: 0.86, h: 0.85 },
  counter: { w: 1.9, d: 0.62, h: 0.92 }, desk: { w: 1.2, d: 0.62, h: 0.76 }, nightstand: { w: 0.45, d: 0.4, h: 0.55 },
  crate: { w: 0.9, d: 0.6, h: 0.7 }, metalshelf: { w: 1.2, d: 0.45, h: 1.9 }, radiotable: { w: 1.3, d: 0.7, h: 0.78 },
  workbench: { w: 1.8, d: 0.7, h: 0.92 },
};

function segRectHit(ax, az, bx, bz, x0, x1, z0, z1) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [az, bz - az, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

/** Moebel eines Gebaeudes: [{type, x, z, rot, floor, y, hx, hz, h}] (lokal; hx/hz = halbe Ausdehnung in x/z). */
export function furnitureFor(b) {
  const bp = buildingParts(b);
  if (!bp) return [];
  const rng = mulberry32(Math.floor(Math.abs(b.x * 73.1 + b.z * 19.7)) + 7);
  const ix = b.hw - bp.t, iz = b.hd - bp.t;
  const partition = (b.type === 'house' || b.type === 'house2') && b.hw >= 3.9;
  const xw = bp.floors === 2 ? b.hw * 0.45 : b.hw * 0.15;
  const door = bp.openings.find((o) => o.kind === 'door');
  const dz = door.side === 'front' ? 1 : -1;
  const x0 = -ix + 1.0, zs = -iz + 0.5, stairEnd = x0 + STAIR_STEPS * STAIR_RUN;
  const dIn = [door.u, dz * (iz - 0.8)], pA = [xw - 0.75, 0.5], pB = [xw + 0.75, 0.5];
  const sb = [x0 - 0.55, zs], st = [stairEnd + 0.6, zs];
  // freizuhaltende Wege und Flaechen je Stockwerk
  const paths = [[[door.u, dz * iz], dIn]];
  const keep = [[], []];
  if (partition) paths.push([dIn, pA], [pA, pB]);
  if (bp.floors === 2) {
    paths.push([dIn, sb]);
    if (partition) paths.push([pA, sb]);
    keep[0].push([x0 - 1.3, stairEnd + 1.1, -iz, -iz + 1.6]);
    keep[1].push([x0 - 0.3, stairEnd + 1.2, -iz, -iz + 1.6]);
  }
  const paths1 = bp.floors === 2 ? [[st, partition ? pA : [0, 0]], ...(partition ? [[pA, pB]] : [])] : [];
  const rooms = [];
  for (let f = 0; f < bp.floors; f++) {
    rooms.push({ f, x0: -ix, x1: partition ? xw - 0.08 : ix });
    if (partition) rooms.push({ f, x0: xw + 0.08, x1: ix });
  }
  const items = [];
  const fits = (f, cx, cz, hx, hz, room, ignore = null) => {
    if (cx - hx < room.x0 + 0.02 || cx + hx > room.x1 - 0.02 || cz - hz < -iz + 0.02 || cz + hz > iz - 0.02) return false;
    for (const it of items) if (it !== ignore && it.floor === f && Math.abs(it.x - cx) < it.hx + hx + 0.3 && Math.abs(it.z - cz) < it.hz + hz + 0.3) return false;
    for (const [a0, a1, c0, c1] of keep[f]) if (cx + hx > a0 && cx - hx < a1 && cz + hz > c0 && cz - hz < c1) return false;
    const m = 0.62;
    for (const [a, c] of f === 0 ? paths : paths1) if (segRectHit(a[0], a[1], c[0], c[1], cx - hx - m, cx + hx + m, cz - hz - m, cz + hz + m)) return false;
    return true;
  };
  const place = (type, room, opts = {}) => {
    const F = FURN[type];
    for (let k = 0; k < 30; k++) {
      let cx, cz, rot;
      if (opts.center) {
        rot = rng() < 0.5 ? 0 : Math.PI / 2;
        cx = room.x0 + 1.2 + rng() * Math.max(0.01, room.x1 - room.x0 - 2.4);
        cz = -iz + 1.3 + rng() * Math.max(0.01, 2 * iz - 2.6);
      } else {
        const wall = Math.floor(rng() * 4);   // 0 hinten, 1 vorne, 2 links, 3 rechts
        if (wall < 2) {
          rot = wall === 0 ? 0 : Math.PI;
          cx = room.x0 + F.w / 2 + rng() * Math.max(0.01, room.x1 - room.x0 - F.w);
          cz = wall === 0 ? -iz + F.d / 2 + 0.02 : iz - F.d / 2 - 0.02;
        } else {
          rot = wall === 2 ? Math.PI / 2 : -Math.PI / 2;
          cx = wall === 2 ? room.x0 + F.d / 2 + 0.02 : room.x1 - F.d / 2 - 0.02;
          cz = -iz + F.w / 2 + rng() * Math.max(0.01, 2 * iz - F.w);
        }
      }
      const side = Math.abs(Math.sin(rot)) > 0.5;
      const hx = (side ? F.d : F.w) / 2, hz = (side ? F.w : F.d) / 2;
      if (!fits(room.f, cx, cz, hx, hz, room)) continue;
      const it = { type, x: cx, z: cz, rot, floor: room.f, y: room.f ? STORY + SLAB / 2 : 0.06, hx, hz, h: F.h };
      items.push(it);
      return it;
    }
    return null;
  };
  const chairsAround = (t, room) => {
    const side = t.hx > t.hz;   // lange Seite entlang x?
    const spots = side ? [[0, -t.hz - 0.35, 0], [0, t.hz + 0.35, Math.PI], [-t.hx - 0.35, 0, Math.PI / 2], [t.hx + 0.35, 0, -Math.PI / 2]]
      : [[-t.hx - 0.35, 0, Math.PI / 2], [t.hx + 0.35, 0, -Math.PI / 2], [0, -t.hz - 0.35, 0], [0, t.hz + 0.35, Math.PI]];
    for (const [ox, oz, r] of spots) {
      const cx = t.x + ox, cz = t.z + oz;
      if (fits(room.f, cx, cz, 0.23, 0.23, room, t)) items.push({ type: 'chair', x: cx, z: cz, rot: r, floor: room.f, y: t.y, hx: 0.23, hz: 0.23, h: FURN.chair.h });
    }
  };

  if (b.type === 'bunker') {
    const r = rooms[0];
    place('metalshelf', r); place('radiotable', r); place('crate', r); place('crate', r); place('crate', r);
  } else if (b.type === 'shed') {
    const r = rooms[0];
    place('workbench', r); place('shelf', r); place('crate', r);
  } else {
    for (const r of rooms) {
      const living = r.f === 0 && (r.x0 < 0 || !partition);
      if (living) {
        const t = place('table', r, { center: true });
        if (t) chairsAround(t, r);
        place('counter', r); place('shelf', r);
        if (rng() < 0.6) place('sofa', r);
      } else {
        const bed = place('bed', r);
        if (bed) place('nightstand', r);
        place('wardrobe', r);
        if (rng() < 0.7) place(rng() < 0.5 ? 'desk' : 'sofa', r);
        if (rng() < 0.5) place('shelf', r);
      }
    }
  }
  return items;
}

/** Kollisions-Koerper eines Gebaeudes. */
function buildingObstacles(b, out) {
  const y = heightAt(b.x, b.z);
  const box = (lx, lz, hw, hd, y0, h) => out.push({ t: 'box', x: b.x + lx * Math.cos(b.rot) - lz * Math.sin(b.rot),
    z: b.z + lx * Math.sin(b.rot) + lz * Math.cos(b.rot), hw, hd, rot: b.rot, y0, h });
  switch (b.type) {
    case 'house': case 'house2': case 'bunker': case 'shed': {
      const bp = buildingParts(b);
      for (const p of bp.parts) {
        if (p.kind === 'rail') continue;
        // Fundament/Waende reichen etwas in den Boden (kein Spalt am Hang)
        const extra = p.kind === 'wall' && p.y - p.hy < 0.01 ? 0.6 : 0;
        box(p.x, p.z, p.hx, p.hz, y + p.y - p.hy - extra, p.hy * 2 + extra);
      }
      // Moebel = Deckung
      for (const f of furnitureFor(b)) {
        const cx = b.x + f.x * Math.cos(b.rot) - f.z * Math.sin(b.rot), cz = b.z + f.x * Math.sin(b.rot) + f.z * Math.cos(b.rot);
        out.push({ t: 'box', x: cx, z: cz, hw: f.hx, hd: f.hz, rot: b.rot, y0: y + f.y, h: f.h });
      }
      // Dachgiebel ueber der Decke (blockiert Schuesse, nicht begehbar)
      if (b.type === 'house' || b.type === 'house2') box(0, 0, b.hw * 0.7, b.hd * 0.6, y + bp.H + 0.15, Math.min(b.hw, b.hd) * 0.6);
      break;
    }
    case 'tower':
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const lx = sx * (b.hw - 0.2), lz = sz * (b.hd - 0.2);
        out.push({ t: 'cyl', x: b.x + lx * Math.cos(b.rot) - lz * Math.sin(b.rot), z: b.z + lx * Math.sin(b.rot) + lz * Math.cos(b.rot),
          r: 0.18, y0: y - 0.5, h: b.h + 0.5 });
      }
      // Plattform (begehbar) + Bruestung mit Luecke an der Leiter (vorne, +z)
      box(0, 0, b.hw + 0.25, b.hd + 0.25, y + 4.39, 0.22);
      box(0, -(b.hd + 0.2), b.hw + 0.25, 0.05, y + 4.61, 1.0);
      box(b.hw + 0.2, 0, 0.05, b.hd + 0.25, y + 4.61, 1.0);
      box(-(b.hw + 0.2), 0, 0.05, b.hd + 0.25, y + 4.61, 1.0);
      box((b.hw + 0.25 + 0.35) / 2, b.hd + 0.2, (b.hw + 0.25 - 0.35) / 2, 0.05, y + 4.61, 1.0);
      box(-(b.hw + 0.25 + 0.35) / 2, b.hd + 0.2, (b.hw + 0.25 - 0.35) / 2, 0.05, y + 4.61, 1.0);
      break;
    case 'wall': box(0, 0, b.hw, b.hd, heightAt(b.x, b.z) - 0.6, b.h + 0.6); break;
    case 'sandbags': box(0, 0, b.hw, b.hd, heightAt(b.x, b.z) - 0.5, b.h + 0.5); break;
    default: break;
  }
}


// ---------------------------------------------------------------- Navigation in Gebaeuden
// Jedes begehbare Gebaeude ist in "Zonen" geteilt (Raum A/B je Stockwerk). Zonen sind ueber
// "Portale" verbunden (Tuer, Durchgang in der Zwischenwand, Treppe). Gegner suchen damit
// den Weg zu einem Spieler im Haus: aussen zur Tuer, durch den Raum, die Treppe hoch.
function buildNav(buildings) {
  const list = [];
  buildings.forEach((b, i) => {
    const bp = buildingParts(b);
    if (!bp) return;
    const base = heightAt(b.x, b.z);
    const ix = b.hw - bp.t, iz = b.hd - bp.t;
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    const toW = (lx, lz) => [b.x + lx * cs - lz * sn, b.z + lx * sn + lz * cs];
    const partition = (b.type === 'house' || b.type === 'house2') && b.hw >= 3.9;
    const xw = bp.floors === 2 ? b.hw * 0.45 : b.hw * 0.15;
    const z = (n) => `${i}:${n}`;
    const node = (lx, lz, floor) => { const [x, zz] = toW(lx, lz); return { x, z: zz, y: base + (floor ? STORY + SLAB / 2 : 0.06) }; };
    const door = bp.openings.find((o) => o.kind === 'door');
    const dsgn = door.side === 'front' ? 1 : -1;
    const portals = [];
    portals.push({ a: 'out', b: z('A0'), na: node(door.u, dsgn * (b.hd + 1.1), 0), nb: node(door.u, dsgn * (iz - 0.8), 0), door: true });
    if (partition) {
      portals.push({ a: z('A0'), b: z('B0'), na: node(xw - 0.75, 0.5, 0), nb: node(xw + 0.75, 0.5, 0) });
      if (bp.floors === 2) portals.push({ a: z('A1'), b: z('B1'), na: node(xw - 0.75, 0.5, 1), nb: node(xw + 0.75, 0.5, 1) });
    }
    // Fenster im Erdgeschoss: Gegner koennen hindurchklettern
    bp.openings.forEach((o, k) => {
      if (o.kind !== 'window' || o.bottom > 1.5 || o.top - o.bottom < 0.9) return;
      let lo, li;
      if (o.side === 'front') { lo = [o.u, b.hd + 0.9]; li = [o.u, iz - 0.7]; }
      else if (o.side === 'back') { lo = [o.u, -(b.hd + 0.9)]; li = [o.u, -(iz - 0.7)]; }
      else if (o.side === 'right') { lo = [b.hw + 0.9, o.u]; li = [ix - 0.7, o.u]; }
      else { lo = [-(b.hw + 0.9), o.u]; li = [-(ix - 0.7), o.u]; }
      const room = partition && li[0] > xw ? 'B0' : 'A0';
      portals.push({ a: 'out', b: z(room), na: node(lo[0], lo[1], 0), nb: node(li[0], li[1], 0), win: i * 16 + k, sill: base + o.bottom });
    });
    if (bp.floors === 2) {
      const x0 = -ix + 1.0, zs = -iz + 0.5;
      portals.push({ a: z('A0'), b: z('A1'), na: node(x0 - 0.55, zs, 0), nb: node(x0 + STAIR_STEPS * STAIR_RUN + 0.6, zs, 1), stairs: true });
    }
    list.push({ i, b, base, ix, iz, cs, sn, partition, xw, portals, rect: { hw: b.hw + 0.45, hd: b.hd + 0.45 } });
  });
  return list;
}

/**
 * Feste Waffen-Fundorte (alle Spieler gleich): an freien Navigationspunkten in Gebaeuden.
 * Haeuser: Gewehr/MP/Schrotflinte im Erdgeschoss, Obergeschoss: Scharfschuetzengewehr,
 * Schuppen: Schrotflinte, Bunker: Raketenwerfer.
 */
function buildWeaponSpots(nav) {
  const idx = (name) => C.WEAPONS.findIndex((w) => w.name === name);
  const ground = ['GEWEHR', 'SMG', 'SCHROTFLINTE'];
  const spots = [];
  let k = 0;
  for (const n of nav) {
    const door = n.portals.find((p) => p.door);
    const t = n.b.type;
    const inside = { x: door.nb.x, y: door.nb.y, z: door.nb.z };
    if (t === 'bunker') spots.push({ ...inside, w: idx('RAKETE') });
    else if (t === 'shed') { if (k++ % 2 === 0) spots.push({ ...inside, w: idx('SCHROTFLINTE') }); else spots.push({ ...inside, w: idx('SD-PISTOLE') }); }
    else if (t === 'house2') {
      const st = n.portals.find((p) => p.stairs);
      spots.push({ x: st.nb.x, y: st.nb.y, z: st.nb.z, w: idx('SCHARFSCHÜTZE') });
      spots.push({ ...inside, w: idx(ground[k++ % 3]) });
    } else if (k++ % 2 === 0) spots.push({ ...inside, w: idx(ground[k % 3]) });
    else if (k % 3 === 0) spots.push({ ...inside, w: idx(k % 2 ? 'REVOLVER' : 'AUTOMATIK') });
  }
  return spots;
}

/**
 * Fundorte fuer Ausruestung (nicht zu viele): in etwa 30 % der Gebaeude ein Teil (Erste Hilfe,
 * Munition, Granate, Rauchgranate), Nachtsichtgeraete in den Bunkern + einem grossen Haus,
 * dazu ein paar Stellen draussen neben Kisten. Gibt [{x, y, z, kind}].
 */
function buildLootSpots(layout) {
  const rng = mulberry32(C.WORLD_SEED * 7 + 13);
  const spots = [];
  const pickKind = (table) => { let r = rng() * table.reduce((s, t) => s + t[1], 0); for (const [k, w] of table) if ((r -= w) <= 0) return k; return table[0][0]; };
  const inside = [['health', 30], ['ammo', 27], ['nade', 17], ['smoke', 13], ['armor', 13]];
  let nvgHouse = false;
  for (const n of layout.nav) {
    const door = n.portals.find((p) => p.door);
    if (!door) continue;
    const t = n.b.type;
    const nvg = t === 'bunker' || (t === 'house2' && !nvgHouse && rng() < 0.5 && (nvgHouse = true));
    if (!nvg && rng() > 0.3) continue;
    // ein Stueck hinter der Tuer Richtung Raummitte (neben der Waffe, die direkt an der Tuer liegt)
    const dx = n.b.x - door.nb.x, dz = n.b.z - door.nb.z, L = Math.hypot(dx, dz) || 1;
    const step = Math.min(1.8, L * 0.6);
    let x = door.nb.x + (dx / L) * step + (dz / L) * 0.9, z = door.nb.z + (dz / L) * step - (dx / L) * 0.9;
    [x, z] = resolveCircle(layout, x, z, 0.35, door.nb.y + 0.1);
    spots.push({ x, y: door.nb.y, z, kind: nvg ? 'nvg' : pickKind(inside) });
  }
  // draussen: neben einzelnen Kisten (Deckung + Fundort)
  const outside = [['health', 35], ['ammo', 35], ['nade', 20], ['smoke', 10]];
  const crates = [...layout.crates].sort(() => rng() - 0.5);
  let n = 0;
  for (const c of crates) {
    if (n >= 8) break;
    if (spots.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 25)) continue;      // schoen verteilt
    const a = rng() * Math.PI * 2;
    let x = c.x + Math.cos(a) * 1.3, z = c.z + Math.sin(a) * 1.3;
    const h = heightAt(x, z);
    if (h < 0.4) continue;
    [x, z] = resolveCircle(layout, x, z, 0.35, h + 0.1);
    if (zoneOf(layout, x, h, z) !== 'out') continue;
    spots.push({ x, y: groundAt(layout, x, z, h + 0.5), z, kind: pickKind(outside) });
    n++;
  }
  return spots;
}

/** Parkplaetze fuer Jeeps: am Rand der Doerfer und bei den Militaerposten, auf freiem Gelaende. */
/** Wie weit kann ein Fahrzeug vom Parkplatz aus geradeaus fahren? (bis 20 m) */
function freeRun(layout, x, z, yaw, r) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (let d = 0; d < 20; d += 0.5) {
    const px = x + fx * (d + 1.2), pz = z + fz * (d + 1.2), h = heightAt(px, pz);
    if (h < C.WATER_LEVEL) return d;
    const [rx, rz] = resolveCircle(layout, px, pz, r, h + 0.45);
    if (Math.hypot(rx - px, rz - pz) > 0.04) return d;
  }
  return 20;
}
/** Parkrichtung: die zufaellige, ausser dort steht gleich eine Wand -> in die freieste Richtung drehen. */
function openYaw(layout, x, z, yaw0, r) {
  let best = yaw0, bd = freeRun(layout, x, z, yaw0, r);
  for (let k = 1; k < 16 && bd < 15; k++) {
    const yaw = yaw0 + (k * Math.PI) / 8, d = freeRun(layout, x, z, yaw, r);
    if (d > bd) { bd = d; best = yaw; }
  }
  return best;
}

/** Wie weit kommt ein Boot geradeaus, bevor der Bug auf Grund laeuft? (bis 20 m) */
function seaRun(x, z, yaw) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  for (let d = 0; d < 20; d += 0.5) if (heightAt(x + fx * (d + 2.6), z + fz * (d + 2.6)) > C.WATER_LEVEL - 0.7) return d;
  return 20;
}
function seaYaw(x, z, yaw0) {
  let best = yaw0, bd = seaRun(x, z, yaw0);
  for (let k = 1; k < 16 && bd < 15; k++) {
    const yaw = yaw0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8), d = seaRun(x, z, yaw);   // abwechselnd links/rechts
    if (d > bd) { bd = d; best = yaw; }
  }
  return best;
}

function buildVehicleSpots(layout) {
  const rng = mulberry32(77);
  const centers = [...VILLAGES, ...OUTPOSTS, [0, 16]];
  const spots = [];
  for (const [cx, cz] of centers) {
    for (let k = 0; k < 40; k++) {
      const a = rng() * Math.PI * 2, d = 18 + rng() * 14;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (Math.hypot(x, z) > C.ISLAND_RADIUS - 12 || heightAt(x, z) < 0.5) continue;
      // frei? (keine Hindernisse in 3,5 m, ebener Boden)
      const [rx, rz] = resolveCircle(layout, x, z, 3.5, heightAt(x, z));
      if (Math.hypot(rx - x, rz - z) > 0.01) continue;
      const slope = Math.abs(heightAt(x + 2, z) - heightAt(x - 2, z)) + Math.abs(heightAt(x, z + 2) - heightAt(x, z - 2));
      if (slope > 1.0 || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 12)) continue;
      spots.push({ x, z, yaw: openYaw(layout, x, z, rng() * Math.PI * 2, 1.0), type: 'jeep' });
      break;
    }
  }
  // Motorraeder: je eines bei Doerfern/Posten (kleinerer Platzbedarf)
  const rngB = mulberry32(91);
  let bikes = 0;
  for (const [cx, cz] of [...centers].reverse()) {
    if (bikes >= 6) break;
    for (let k = 0; k < 40; k++) {
      const a = rngB() * Math.PI * 2, d = 10 + rngB() * 14;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (Math.hypot(x, z) > C.ISLAND_RADIUS - 12 || heightAt(x, z) < 0.5) continue;
      const [rx, rz] = resolveCircle(layout, x, z, 2.0, heightAt(x, z));
      if (Math.hypot(rx - x, rz - z) > 0.01) continue;
      const slope = Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)) + Math.abs(heightAt(x, z + 1) - heightAt(x, z - 1));
      if (slope > 0.6 || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 7)) continue;
      spots.push({ x, z, yaw: openYaw(layout, x, z, rngB() * Math.PI * 2, 0.45), type: 'bike' });
      bikes++;
      break;
    }
  }
  // Boote: im Meer vor vier Straenden, mit etwas Wasser unter dem Rumpf.
  // Bug moeglichst parallel zum Ufer, aber nie Richtung Strand (die Kueste ist kein Kreis)
  for (const a0 of [0.35, 1.95, 3.55, 5.15]) {
    for (let r = C.ISLAND_RADIUS + 1; r < C.ISLAND_RADIUS + 25; r += 0.5) {
      const x = Math.cos(a0) * r, z = Math.sin(a0) * r;
      if (heightAt(x, z) < C.WATER_LEVEL - 1.6) { spots.push({ x, z, yaw: seaYaw(x, z, a0 + Math.PI / 2), type: 'boat' }); break; }
    }
  }
  return spots;
}

/** In welcher Zone steht ein Punkt? 'out' oder z. B. '12:A1' (Gebaeude 12, Raum A, Obergeschoss). */
export function zoneOf(layout, x, y, z) {
  for (const n of layout.nav) {
    const rx = x - n.b.x, rz = z - n.b.z;
    const lx = rx * n.cs + rz * n.sn, lz = -rx * n.sn + rz * n.cs;
    if (Math.abs(lx) > n.ix || Math.abs(lz) > n.iz) continue;
    if (y - n.base > (n.b.type === 'house2' ? 2 : 1) * STORY - 0.4) continue;    // auf dem Dach = draussen
    const floor = y - n.base > 1.6 ? 1 : 0;
    const room = n.partition && lx > n.xw ? 'B' : 'A';
    return `${n.i}:${room}${floor}`;
  }
  return 'out';
}

/** Schneidet die Strecke a->b das Gebaeude-Rechteck (fuer Umwege um Haeuser herum)? */
function segHitsRect(n, ax, az, bx, bz) {
  const tl = (x, z) => { const rx = x - n.b.x, rz = z - n.b.z; return [rx * n.cs + rz * n.sn, -rx * n.sn + rz * n.cs]; };
  const [x0, z0] = tl(ax, az), [x1, z1] = tl(bx, bz);
  let t0 = 0, t1 = 1;
  for (const [p, d, h] of [[x0, x1 - x0, n.rect.hw], [z0, z1 - z0, n.rect.hd]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return false; continue; }
    let u0 = (-h - p) / d, u1 = (h - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

/** Punkt innerhalb der Aussenwaende (ohne den Sicherheitsrand von rect)? */
function insideWalls(n, x, z) {
  const rx = x - n.b.x, rz = z - n.b.z;
  return Math.abs(rx * n.cs + rz * n.sn) < n.b.hw - 0.05 && Math.abs(-rx * n.sn + rz * n.cs) < n.b.hd - 0.05;
}

/** Umweg um das erste Gebaeude, das die Strecke blockiert (oder null). */
export function detour(layout, ex, ez, tx, tz) {
  let block = null, bd = Infinity;
  for (const n of layout.nav) {
    const dn = Math.hypot(n.b.x - ex, n.b.z - ez);
    if (dn > Math.hypot(tx - ex, tz - ez) + 15) continue;
    // Ziel auf dem Dach / Gegner noch in der Tuer: kein Umweg um dieses Haus. Steht das Ziel nur
    // dicht AN der Wand (im Rand von rect), braucht es den Umweg sehr wohl - sonst drueckten die
    // Gegner auf der anderen Seite endlos gegen die Wand
    if (insideWalls(n, tx, tz) || segHitsRect(n, ex, ez, ex, ez)) continue;
    if (segHitsRect(n, ex, ez, tx, tz) && dn < bd) { bd = dn; block = n; }
  }
  if (!block) return null;
  const n = block;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const lx = sx * (n.rect.hw + 0.9), lz = sz * (n.rect.hd + 0.9);
    return { x: n.b.x + lx * n.cs - lz * n.sn, z: n.b.z + lx * n.sn + lz * n.cs, portal: null };
  });
  let best = null, bestD = Infinity, fallback = null, fbD = Infinity;
  for (const c of corners) {
    const de = Math.hypot(c.x - ex, c.z - ez);
    if (de < 0.7 || segHitsRect(n, ex, ez, c.x, c.z)) continue;       // schon dort / nicht direkt erreichbar
    const dt = Math.hypot(tx - c.x, tz - c.z);
    if (!segHitsRect(n, c.x, c.z, tx, tz) && de + dt < bestD) { bestD = de + dt; best = c; }
    if (dt < fbD) { fbD = dt; fallback = c; }                           // naechste Ecke Richtung Ziel
  }
  return best || fallback;
}

/**
 * Naechster Wegpunkt fuer einen Gegner auf dem Weg von Zone 'from' nach 'to'.
 * Gibt {x, z, portal} zurueck oder null (gleiche Zone -> direkt zum Ziel).
 * tx/tz (Zielposition): sind beide draussen und steht ein Haus dazwischen, geht es aussen herum.
 */
export function navStep(layout, ex, ez, from, to, committed, tx, tz) {
  if (from === to) return from === 'out' && tx !== undefined ? detour(layout, ex, ez, tx, tz) : null;
  // Breitensuche ueber die Zonen
  const edges = new Map();
  const add = (a, b, p, rev) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push({ to: b, p, rev }); };
  const bid = (zz) => (zz === 'out' ? -1 : Number(zz.split(':')[0]));
  const relevant = new Set([bid(from), bid(to)]);
  for (const n of layout.nav) {
    if (!relevant.has(n.i)) continue;
    for (const p of n.portals) { add(p.a, p.b, p, false); add(p.b, p.a, p, true); }
  }
  const prev = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === to) break;
    for (const e of edges.get(cur) || []) if (!prev.has(e.to)) { prev.set(e.to, { from: cur, e }); queue.push(e.to); }
  }
  if (!prev.has(to)) return null;
  let step = prev.get(to);
  while (step.from !== from) step = prev.get(step.from);
  let p = step.e.p, rev = step.e.rev;
  if (step.from === from && !committed) {
    // mehrere Eingaenge in denselben Raum (Tuer, Fenster): den naechsten nehmen
    let bd = Infinity;
    for (const e of edges.get(from) || []) {
      if (e.to !== step.e.to) continue;
      const nn = e.rev ? e.p.nb : e.p.na;
      const d = Math.hypot(nn.x - ex, nn.z - ez) + (e.p.win !== undefined ? 1.5 : 0);   // Tuer leicht bevorzugt
      if (d < bd) { bd = d; p = e.p; rev = e.rev; }
    }
  } else if (committed) {
    for (const e of edges.get(from) || []) if (`${e.p.a}>${e.p.b}#${e.p.win ?? 'd'}` === committed) { p = e.p; rev = e.rev; }
  }
  const near = rev ? p.nb : p.na, far = rev ? p.na : p.nb;
  const key = `${p.a}>${p.b}#${p.win ?? 'd'}`;
  // schon am Portal angekommen -> hindurch zum gegenueberliegenden Punkt
  if (committed === key || Math.hypot(near.x - ex, near.z - ez) < (p.win !== undefined ? 0.9 : 0.6)) {
    return { x: far.x, z: far.z, portal: key, through: true, win: p.win, near, far, sill: p.sill };
  }
  // draussen: steht ein Haus im Weg (auch ein anderes), ueber dessen Ecken herumlaufen
  if (from === 'out') {
    const d = detour(layout, ex, ez, near.x, near.z);
    if (d) return d;
  }
  return { x: near.x, z: near.z, portal: null };
}

// ---------------------------------------------------------------- Raster (schnellere Suche)
const CELL = 8;
const OFF = 200;
function cellKey(ix, iz) { return ix * 1000 + iz; }
function buildGrid(obstacles) {
  const map = new Map();
  obstacles.forEach((o, i) => {
    const ext = o.t === 'box' ? Math.hypot(o.hw, o.hd) : o.r;
    const x0 = Math.floor((o.x - ext + OFF) / CELL), x1 = Math.floor((o.x + ext + OFF) / CELL);
    const z0 = Math.floor((o.z - ext + OFF) / CELL), z1 = Math.floor((o.z + ext + OFF) / CELL);
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const k = cellKey(ix, iz);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(i);
      }
  });
  return map;
}
export function nearby(layout, x, z, rad) {
  const out = new Set();
  const x0 = Math.floor((x - rad + OFF) / CELL), x1 = Math.floor((x + rad + OFF) / CELL);
  const z0 = Math.floor((z - rad + OFF) / CELL), z1 = Math.floor((z + rad + OFF) / CELL);
  for (let ix = x0; ix <= x1; ix++)
    for (let iz = z0; iz <= z1; iz++) {
      const l = layout.grid.get(cellKey(ix, iz));
      if (l) for (const i of l) out.add(i);
    }
  return out;
}

// ---------------------------------------------------------------- Strahl-Tests
// Richtung (dx,dy,dz) muss normiert sein. Rueckgabe: Abstand oder Infinity.
function rayCyl(o, ox, oy, oz, dx, dy, dz, maxT) {
  const px = ox - o.x, pz = oz - o.z;
  const a = dx * dx + dz * dz;
  const top = o.y0 + o.h;
  let best = Infinity;
  if (a > 1e-9) {
    const b = 2 * (px * dx + pz * dz);
    const c = px * px + pz * pz - o.r * o.r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return Infinity;
    const sq = Math.sqrt(disc);
    const t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
    if (t1 < 0 || t0 > maxT) return Infinity;
    if (t0 >= 0) {
      const y = oy + dy * t0;
      if (y >= o.y0 && y <= top) return t0;
    }
    // Deckel/Boden
    for (const yy of [top, o.y0]) {
      if (Math.abs(dy) < 1e-9) continue;
      const t = (yy - oy) / dy;
      if (t >= Math.max(0, t0) && t <= t1 && t < best) best = t;
    }
    if (t0 < 0 && oy >= o.y0 && oy <= top) return 0;
    return best <= maxT ? best : Infinity;
  }
  if (px * px + pz * pz > o.r * o.r) return Infinity;
  const t = dy > 0 ? (o.y0 - oy) / dy : (top - oy) / dy;
  return t >= 0 && t <= maxT ? t : Infinity;
}

function raySph(o, ox, oy, oz, dx, dy, dz, maxT) {
  const px = ox - o.x, py = oy - o.y, pz = oz - o.z;
  const b = px * dx + py * dy + pz * dz;
  const c = px * px + py * py + pz * pz - o.r * o.r;
  if (c > 0 && b > 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = Math.max(0, -b - Math.sqrt(disc));
  return t <= maxT ? t : Infinity;
}

function rayBox(o, ox, oy, oz, dx, dy, dz, maxT) {
  const cs = Math.cos(o.rot), sn = Math.sin(o.rot);
  const rx = ox - o.x, rz = oz - o.z;
  // Welt -> lokal (Umkehrung von wx = lx*cos - lz*sin, wz = lx*sin + lz*cos)
  const lx = rx * cs + rz * sn, lz = -rx * sn + rz * cs;
  const ldx = dx * cs + dz * sn, ldz = -dx * sn + dz * cs;
  let tmin = 0, tmax = maxT;
  const slab = (p, d, lo, hi) => {
    if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
    let t1 = (lo - p) / d, t2 = (hi - p) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    return tmin <= tmax;
  };
  if (!slab(lx, ldx, -o.hw, o.hw)) return Infinity;
  if (!slab(lz, ldz, -o.hd, o.hd)) return Infinity;
  if (!slab(oy, dy, o.y0, o.y0 + o.h)) return Infinity;
  return tmin;
}

export function rayObstacles(layout, ox, oy, oz, dx, dy, dz, maxT, out = null) {
  // grobe Kandidaten entlang des Strahls sammeln
  let best = Infinity;
  const steps = Math.max(1, Math.ceil(maxT / CELL));
  const seen = new Set();
  for (let s = 0; s <= steps; s++) {
    const t = Math.min(maxT, s * CELL);
    for (const i of nearby(layout, ox + dx * t, oz + dz * t, CELL * 0.75)) {
      if (seen.has(i)) continue;
      seen.add(i);
      const o = layout.obstacles[i];
      if (o.dead) continue;
      const hit = o.t === 'cyl' ? rayCyl(o, ox, oy, oz, dx, dy, dz, maxT)
        : o.t === 'sph' ? raySph(o, ox, oy, oz, dx, dy, dz, maxT)
          : rayBox(o, ox, oy, oz, dx, dy, dz, maxT);
      if (hit < best) { best = hit; if (out) out.i = i; }
    }
    if (best < t) break;
  }
  return best;
}

export function rayTerrain(ox, oy, oz, dx, dy, dz, maxT, step = 1.0) {
  let prevT = 0;
  for (let t = step; t <= maxT + step; t += step) {
    const tt = Math.min(t, maxT);
    const y = oy + dy * tt;
    if (y < heightAt(ox + dx * tt, oz + dz * tt)) {
      let lo = prevT, hi = tt;
      for (let k = 0; k < 6; k++) {
        const m = (lo + hi) / 2;
        if (oy + dy * m < heightAt(ox + dx * m, oz + dz * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prevT = tt;
    if (tt >= maxT) break;
  }
  return Infinity;
}

/** Erster Treffer mit Gelaende oder Hindernis (Abstand) oder Infinity. */
export function rayWorld(layout, ox, oy, oz, dx, dy, dz, maxT, out = null) {
  if (out) out.i = -1;
  const a = rayObstacles(layout, ox, oy, oz, dx, dy, dz, maxT, out);
  const b = rayTerrain(ox, oy, oz, dx, dy, dz, Math.min(maxT, a));
  if (out && b < a) out.i = -1;
  return Math.min(a, b);
}

// ---------------------------------------------------------------- Fenster (Glas, Durchsteigen)
let WINDOWS = null;
/** Alle Fenster der begehbaren Gebaeude in Weltkoordinaten (id = Gebaeude*16 + Oeffnung). */
export function windowList() {
  if (WINDOWS) return WINDOWS;
  WINDOWS = [];
  BUILDINGS.forEach((b, bi) => {
    const bp = buildingParts(b);
    if (!bp) return;
    const y = heightAt(b.x, b.z), t = bp.t, c = Math.cos(b.rot), s = Math.sin(b.rot);
    const W = (lx, lz) => [b.x + lx * c - lz * s, b.z + lx * s + lz * c];
    bp.openings.forEach((o, k) => {
      if (o.kind !== 'window') return;
      let lx, lz, nx, nz, ax, az;
      if (o.side === 'front') { lx = o.u; lz = b.hd - t / 2; nx = 0; nz = 1; ax = 1; az = 0; }
      else if (o.side === 'back') { lx = o.u; lz = -(b.hd - t / 2); nx = 0; nz = -1; ax = 1; az = 0; }
      else if (o.side === 'right') { lx = b.hw - t / 2; lz = o.u; nx = 1; nz = 0; ax = 0; az = 1; }
      else { lx = -(b.hw - t / 2); lz = o.u; nx = -1; nz = 0; ax = 0; az = 1; }
      const [cx, cz] = W(lx, lz);
      WINDOWS.push({ id: bi * 16 + k, b: bi, cx, cz, nx: nx * c - nz * s, nz: nx * s + nz * c, ax: ax * c - az * s, az: ax * s + az * c,
        hw: o.w / 2, bottom: y + o.bottom, top: y + o.top, t });
    });
  });
  return WINDOWS;
}
export const windowById = (id) => windowList().find((w) => w.id === id);

/** Fenster, durch die ein Strahl (bis maxT) hindurchgeht -> [{w, t}] sortiert. */
export function rayWindows(ox, oy, oz, dx, dy, dz, maxT) {
  const out = [];
  for (const w of windowList()) {
    const den = dx * w.nx + dz * w.nz;
    if (Math.abs(den) < 1e-4) continue;
    const t = ((w.cx - ox) * w.nx + (w.cz - oz) * w.nz) / den;
    if (t <= 0 || t > maxT) continue;
    const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
    if (Math.abs((px - w.cx) * w.ax + (pz - w.cz) * w.az) > w.hw || py < w.bottom || py > w.top) continue;
    out.push({ w, t });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Fenster vor dem Spieler, durch das er klettern kann (Bruestung 0,4-1,4 m ueber den Fuessen). */
export function vaultWindow(x, feetY, z, fx, fz) {
  let best = null, bd = Infinity;
  for (const w of windowList()) {
    if (w.top - w.bottom < 0.9) continue;
    const dn = (x - w.cx) * w.nx + (z - w.cz) * w.nz;           // Abstand vor/hinter der Wand
    const da = (x - w.cx) * w.ax + (z - w.cz) * w.az;           // seitlich
    if (Math.abs(dn) > 1.1 || Math.abs(da) > w.hw - 0.05) continue;
    const sill = w.bottom - feetY;
    if (sill < 0.35 || sill > 1.45) continue;
    const side = Math.sign(dn) || 1;
    if (-(fx * w.nx + fz * w.nz) * side < 0.45) continue;      // muss zum Fenster schauen
    if (Math.abs(dn) < bd) { bd = Math.abs(dn); best = { w, side }; }
  }
  return best;
}

// ---------------------------------------------------------------- Leitern
let LADDERS = null;
/** Leitern an Wachtuermen (zur Plattform), Bunkern und Schuppen (aufs Flachdach). */
export function ladderList() {
  if (LADDERS) return LADDERS;
  LADDERS = [];
  for (const b of BUILDINGS) {
    let l = null;                     // lokal: Leiter-Position, Aussen-Richtung, Hoehe, Absteigepunkt oben
    if (b.type === 'tower') l = { lx: 0, lz: b.hd + 0.35, nx: 0, nz: 1, top: 4.61, ix: 0, iz: b.hd - 0.35 };
    else if (b.type === 'bunker') l = { lx: b.hw + 0.37, lz: 0, nx: 1, nz: 0, top: 2.8, ix: b.hw - 0.4, iz: 0 };
    else if (b.type === 'shed') l = { lx: -(b.hw + 0.32), lz: 0, nx: -1, nz: 0, top: 2.76, ix: -(b.hw - 0.4), iz: 0 };
    if (!l) continue;
    const y = heightAt(b.x, b.z), c = Math.cos(b.rot), s = Math.sin(b.rot);
    const W = (lx, lz) => [b.x + lx * c - lz * s, b.z + lx * s + lz * c];
    const [x, z] = W(l.lx, l.lz), [tx, tz] = W(l.ix, l.iz);
    LADDERS.push({ type: b.type, x, z, nx: l.nx * c - l.nz * s, nz: l.nx * s + l.nz * c, bottom: y, top: y + l.top, tx, tz, local: l, b });
  }
  return LADDERS;
}

/** Freie Sicht zwischen zwei Punkten? */
export function lineOfSight(layout, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const L = Math.hypot(dx, dy, dz);
  if (L < 0.1) return true;
  return rayWorld(layout, ax, ay, az, dx / L, dy / L, dz / L, L - 0.3) === Infinity;
}

// ---------------------------------------------------------------- Bewegung
/** Schiebt einen Kreis (Spieler/Gegner) aus Hindernissen heraus. Gibt [x, z] zurueck. */
const HEAD_CLEAR = 1.8;
const STEP_UP = 0.42;
export function resolveCircle(layout, x, z, r, feetY) {
  for (const i of nearby(layout, x, z, r + 1)) {
    const o = layout.obstacles[i];
    if (o.dead) continue;                                            // vom Jeep zerstoert
    if (o.t !== 'sph' && o.y0 > feetY + HEAD_CLEAR) continue;   // liegt ueber dem Kopf (Decke, Tuersturz)
    if (o.t === 'cyl' || o.t === 'sph') {
      let rr = o.r;
      if (o.t === 'cyl' && o.y0 + o.h - feetY < STEP_UP) continue;
      if (o.t === 'sph') {
        const dy = feetY + 0.5 - o.y;
        if (Math.abs(dy) >= o.r) continue;
        rr = Math.sqrt(o.r * o.r - dy * dy);
      }
      const dx = x - o.x, dz = z - o.z;
      const d = Math.hypot(dx, dz);
      const min = rr + r;
      if (d < min) {
        if (d < 1e-6) { x += min; continue; }
        x = o.x + (dx / d) * min;
        z = o.z + (dz / d) * min;
      }
    } else {
      if (o.y0 + o.h - feetY < STEP_UP) continue;          // niedrig genug -> draufsteigen (Stufen)
      const cs = Math.cos(o.rot), sn = Math.sin(o.rot);
      const rx = x - o.x, rz = z - o.z;
      let lx = rx * cs + rz * sn, lz = -rx * sn + rz * cs;
      const cx = Math.max(-o.hw, Math.min(o.hw, lx)), cz = Math.max(-o.hd, Math.min(o.hd, lz));
      let ddx = lx - cx, ddz = lz - cz;
      const d = Math.hypot(ddx, ddz);
      if (d >= r) continue;
      if (d < 1e-6) {
        // Mittelpunkt im Kasten: zur naechsten Seite schieben
        const pen = [o.hw - lx, lx + o.hw, o.hd - lz, lz + o.hd];
        const m = pen.indexOf(Math.min(...pen));
        if (m === 0) lx = o.hw + r; else if (m === 1) lx = -o.hw - r;
        else if (m === 2) lz = o.hd + r; else lz = -o.hd - r;
      } else {
        lx = cx + (ddx / d) * r;
        lz = cz + (ddz / d) * r;
      }
      x = o.x + lx * cs - lz * sn;
      z = o.z + lx * sn + lz * cs;
    }
  }
  const rr = Math.hypot(x, z), lim = C.ISLAND_RADIUS + 78;    // man kann ins Meer hinausschwimmen
  if (rr > lim) { x *= lim / rr; z *= lim / rr; }
  return [x, z];
}

/** Zerstoerbare Hindernisse, die ein Kreis (Jeep) beruehrt -> Indizes. */
export function breakablesNear(layout, x, z, r, feetY) {
  const out = [];
  for (const i of nearby(layout, x, z, r + 1)) {
    const o = layout.obstacles[i];
    if (!o.brk || o.dead || feetY > o.y0 + o.h) continue;
    let d;
    if (o.t === 'cyl') d = Math.hypot(x - o.x, z - o.z) - o.r;
    else {
      const cs = Math.cos(o.rot), sn = Math.sin(o.rot), rx = x - o.x, rz = z - o.z;
      const lx = rx * cs + rz * sn, lz = -rx * sn + rz * cs;
      d = Math.hypot(Math.max(0, Math.abs(lx) - o.hw), Math.max(0, Math.abs(lz) - o.hd));
    }
    if (d < r) out.push(i);
  }
  return out;
}

/** Hoehe, auf der man an (x,z) stehen kann (Gelaende oder Oberseite einer Kiste/Felsen). */
export function groundAt(layout, x, z, feetY, r = 0.3) {
  let g = heightAt(x, z);
  for (const i of nearby(layout, x, z, r + 1)) {
    const o = layout.obstacles[i];
    if (o.dead) continue;
    let top = -Infinity;
    if (o.t === 'box') {
      const cs = Math.cos(o.rot), sn = Math.sin(o.rot);
      const rx = x - o.x, rz = z - o.z;
      const lx = rx * cs + rz * sn, lz = -rx * sn + rz * cs;
      if (Math.abs(lx) <= o.hw + r * 0.5 && Math.abs(lz) <= o.hd + r * 0.5) top = o.y0 + o.h;
    } else if (o.t === 'cyl') {
      if (Math.hypot(x - o.x, z - o.z) <= o.r + r * 0.5) top = o.y0 + o.h;
    } else {
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < o.r) top = o.y + Math.sqrt(o.r * o.r - d * d);
    }
    if (top > g && top <= feetY + STEP_UP + 0.03) g = top;
  }
  return g;
}
