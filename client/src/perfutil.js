// Leistung fuer schwache Handys (z. B. Android mit Mali/Adreno):
//  - mergeStaticParts: viele kleine Einzelteile (Fahrzeuge) pro Material zu einem Mesh verschmelzen
//    -> statt ~130 nur noch ~10-15 Zeichenaufrufe je Fahrzeug
//  - chunkInstances: Instanzen (Baeume, Felsen, Buesche) in Gebiets-Kacheln aufteilen. Jede Kachel
//    hat eine eigene Huellkugel -> three.js zeichnet nur Kacheln im Blickfeld bzw. im Schattenbereich
//    (vorher: alle Baeume/Felsen der Insel in jedem Bild, auch hinter der Kamera, doppelt mit Schatten)
//  - cullChunks: am Handy weit entfernte Kacheln ganz ausblenden (je Art eigene Sichtweite)
//  - simplifyGeometry: feine Modelle (Felsen mit 15.000 Dreiecken) am Handy vereinfachen
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

// ---------------------------------------------------------------- Teile verschmelzen
/**
 * Verschmilzt alle unbewegten Meshes unter `root` pro Material. Knoten in `keep` (bewegliche Teile wie
 * Raeder, Lenkrad, MG) bleiben eigenstaendig; ihre eigenen unbewegten Kinder werden in ihnen verschmolzen.
 */
export function mergeStaticParts(root, keep = []) {
  const roots = new Set([root, ...keep.filter((o) => o && o.isObject3D)]);
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
  for (const r of roots) {
    inv.copy(r.matrixWorld).invert();
    const groups = new Map();
    const visit = (o) => {
      for (const c of [...o.children]) {
        if (roots.has(c) || !c.visible) continue;
        const ok = c.isMesh && !c.isSkinnedMesh && !c.isInstancedMesh && !Array.isArray(c.material) && !c.children.length &&
          !c.morphTargetInfluences && c.geometry?.attributes?.position;
        if (ok) {
          const m = c.material;
          const vc = !!m.vertexColors && !!c.geometry.attributes.color;
          const key = m.uuid + (vc ? ':c' : '');
          if (!groups.has(key)) groups.set(key, { m, vc, items: [] });
          groups.get(key).items.push(c);
        } else visit(c);
      }
    };
    visit(r);
    for (const { m, vc, items } of groups.values()) {
      if (items.length < 2) continue;
      const geos = [];
      for (const c of items) {
        let g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(vc ? ['color'] : [])].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (vc && g.attributes.color.itemSize !== 3) { geos.length = 0; break; }
        g.morphAttributes = {};
        rel.multiplyMatrices(inv, c.matrixWorld);
        g.applyMatrix4(rel);
        geos.push(g);
      }
      const merged = geos.length === items.length ? mergeGeometries(geos, false) : null;
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mm = new THREE.Mesh(merged, m);
      mm.castShadow = items.some((c) => c.castShadow);
      mm.receiveShadow = items.some((c) => c.receiveShadow);
      mm.layers.mask = items[0].layers.mask;
      r.add(mm);
      for (const c of items) c.removeFromParent();
    }
  }
  return root;
}

// ---------------------------------------------------------------- Gebiets-Kacheln
const chunkSets = [];   // { cells: [{ im, x, z, r }], maxDist }

/**
 * Teilt Instanzen in Kacheln (cell Meter). parts = [{ geometry, material }] (z. B. Aeste + Blaetter,
 * gleiche Aufteilung fuer alle Teile). Rueckgabe: { group, refs } mit refs[i] = [{ im, j } je Teil].
 */
export function chunkInstances(parts, matrices, { cell = 45, castShadow = true, receiveShadow = true, maxDist = Infinity, margin = 2 } = {}) {
  const group = new THREE.Group();
  const p = new THREE.Vector3();
  const buckets = new Map();
  matrices.forEach((m, i) => {
    p.setFromMatrixPosition(m);
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  });
  const refs = matrices.map(() => []);
  const set = { cells: [], maxDist };
  for (const idx of buckets.values()) {
    const ims = parts.map((part) => {
      const im = new THREE.InstancedMesh(part.geometry, part.material, idx.length);
      idx.forEach((i, j) => im.setMatrixAt(j, matrices[i]));
      im.castShadow = castShadow; im.receiveShadow = receiveShadow;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.boundingSphere.radius += margin;   // Spielraum fuer umfallende Baeume / Wind
      group.add(im);
      return im;
    });
    idx.forEach((i, j) => { refs[i] = ims.map((im) => ({ im, j })); });
    const bs = ims[0].boundingSphere;
    set.cells.push({ ims, x: bs.center.x, z: bs.center.z, r: bs.radius });
  }
  if (maxDist < Infinity) chunkSets.push(set);
  return { group, refs };
}

/** Am Handy: Kacheln jenseits ihrer Sichtweite ausblenden (Kamera- bzw. Spielerposition). */
export function cullChunks(pos) {
  for (const s of chunkSets) {
    for (const c of s.cells) {
      const vis = Math.hypot(c.x - pos.x, c.z - pos.z) - c.r < s.maxDist;
      if (c.ims[0].visible !== vis) for (const im of c.ims) im.visible = vis;
    }
  }
}

// ---------------------------------------------------------------- Vereinfachen
export const simplifierReady = MeshoptSimplifier.ready;

/** Reduziert die Dreiecke eines indizierten Meshes auf ca. ratio (gleiche Eckpunkte, neuer Index). */
export function simplifyGeometry(geo, ratio, maxError = 0.03) {
  if (!MeshoptSimplifier.supported || !geo.index || !geo.attributes.position) return geo;
  const pos = geo.attributes.position;
  if (pos.isInterleavedBufferAttribute) return geo;
  const positions = pos.array instanceof Float32Array && pos.itemSize === 3 ? pos.array : Float32Array.from({ length: pos.count * 3 }, (_, k) => pos.getComponent(Math.floor(k / 3), k % 3));
  const indices = new Uint32Array(geo.index.array);
  const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
  if (target >= indices.length) return geo;
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, maxError, []);
  if (out.length < 3) return geo;
  geo.setIndex(new THREE.BufferAttribute(pos.count > 65535 ? out : new Uint16Array(out), 1));
  return geo;
}

/** Alle Meshes eines Modells ueber `minTris` vereinfachen. */
export function simplifyModel(root, ratio, minTris = 2000, maxError = 0.03) {
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry.index) return;
    if (o.geometry.index.count / 3 < minTris) return;
    o.geometry = simplifyGeometry(o.geometry, ratio, maxError);
  });
  return root;
}
