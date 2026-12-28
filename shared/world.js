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
    list.every((b) => Math.hypot(b.x - x, b.z - z) > rad + b.rad + 1.5);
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
    crateSpots.push([r * Math.cos(a), r * Math.sin(a), rng() < 0.3]);
  }
  for (const [x, z, stack] of crateSpots) {
    const rot = rng() < 0.5 ? 0 : Math.PI / 4;
    const y = heightAt(x, z);
    crates.push({ x, z, y, s: 1.1, rot });
    if (stack) crates.push({ x: x + 0.1, z: z - 0.05, y: y + 1.1, s: 0.95, rot: rot + Math.PI / 4 });
    obstacles.push({ t: 'box', x, z, hw: 0.6, hd: 0.6, rot, y0: y - 0.2, h: stack ? 2.25 : 1.3 });
  }
  for (const [x, z] of barrels) {
    obstacles.push({ t: 'cyl', x, z, r: 0.4, y0: heightAt(x, z) - 0.2, h: 1.25 });
  }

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
      obstacles.push({ t: 'cyl', x, z, r: 0.42 * s, y0: y - 0.5, h: 7 * s });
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
  for (let i = 0; i < 120; i++) {
    const spot = findSpot((C.SPAWN_CLEAR_RADIUS * 0.6) ** 2, false);
    if (spot) bushes.push({ x: spot[0], z: spot[1], y: heightAt(spot[0], spot[1]), s: 0.7 + rng() * 0.6 });
  }

  const grid = buildGrid(obstacles);
  return { obstacles, trees, rocks, bushes, crates, barrels, buildings: BUILDINGS, grid };
}

/** Kollisions-Koerper eines Gebaeudes. */
function buildingObstacles(b, out) {
  const y = heightAt(b.x, b.z);
  const box = (lx, lz, hw, hd, y0, h) => out.push({ t: 'box', x: b.x + lx * Math.cos(b.rot) - lz * Math.sin(b.rot),
    z: b.z + lx * Math.sin(b.rot) + lz * Math.cos(b.rot), hw, hd, rot: b.rot, y0, h });
  switch (b.type) {
    case 'house': case 'house2':
      box(0, 0, b.hw, b.hd, y - 1, b.h + 1 + Math.min(b.hw, b.hd) * 0.75); break;
    case 'bunker': box(0, 0, b.hw, b.hd, y - 1, b.h + 1); break;
    case 'shed': box(0, 0, b.hw, b.hd, y - 1, b.h + 1.4); break;
    case 'tower':
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const lx = sx * (b.hw - 0.2), lz = sz * (b.hd - 0.2);
        out.push({ t: 'cyl', x: b.x + lx * Math.cos(b.rot) - lz * Math.sin(b.rot), z: b.z + lx * Math.sin(b.rot) + lz * Math.cos(b.rot),
          r: 0.18, y0: y - 0.5, h: b.h + 0.5 });
      }
      box(0, 0, b.hw + 0.2, b.hd + 0.2, y + 4.4, 1.3);     // Plattform mit Bruestung
      break;
    case 'wall': box(0, 0, b.hw, b.hd, heightAt(b.x, b.z) - 0.6, b.h + 0.6); break;
    case 'sandbags': box(0, 0, b.hw, b.hd, heightAt(b.x, b.z) - 0.5, b.h + 0.5); break;
    default: break;
  }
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
function nearby(layout, x, z, rad) {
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

export function rayObstacles(layout, ox, oy, oz, dx, dy, dz, maxT) {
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
      const hit = o.t === 'cyl' ? rayCyl(o, ox, oy, oz, dx, dy, dz, maxT)
        : o.t === 'sph' ? raySph(o, ox, oy, oz, dx, dy, dz, maxT)
          : rayBox(o, ox, oy, oz, dx, dy, dz, maxT);
      if (hit < best) best = hit;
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
export function rayWorld(layout, ox, oy, oz, dx, dy, dz, maxT) {
  const a = rayObstacles(layout, ox, oy, oz, dx, dy, dz, maxT);
  const b = rayTerrain(ox, oy, oz, dx, dy, dz, Math.min(maxT, a));
  return Math.min(a, b);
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
export function resolveCircle(layout, x, z, r, feetY) {
  for (const i of nearby(layout, x, z, r + 1)) {
    const o = layout.obstacles[i];
    if (o.t === 'cyl' || o.t === 'sph') {
      let rr = o.r;
      if (o.t === 'cyl' && feetY > o.y0 + o.h - 0.3) continue;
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
      if (feetY > o.y0 + o.h - 0.3) continue;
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
  const rr = Math.hypot(x, z), lim = C.ISLAND_RADIUS - 1;
  if (rr > lim) { x *= lim / rr; z *= lim / rr; }
  return [x, z];
}

/** Hoehe, auf der man an (x,z) stehen kann (Gelaende oder Oberseite einer Kiste/Felsen). */
export function groundAt(layout, x, z, feetY, r = 0.3) {
  let g = heightAt(x, z);
  for (const i of nearby(layout, x, z, r + 1)) {
    const o = layout.obstacles[i];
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
    if (top > g && top <= feetY + 0.35) g = top;
  }
  return g;
}
