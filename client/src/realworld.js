// "Echte" Welt: Foto-Texturen auf dem Boden, prozedurale realistische Baeume,
// Felsen und Faesser von Poly Haven. Alles per Instancing -> auch auf dem Handy spielbar.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as C from '../../shared/config.js';
import { heightAt, mulberry32 } from '../../shared/world.js';
import { envUniforms } from './weather.js';

/** Weiches Umgebungslicht, damit die PBR-Modelle (Metall, Holz) natuerlich aussehen. */
export function addEnvironment(renderer, scene) {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pm.dispose();
}

// ---------------------------------------------------------------- Boden
export function makeRealTerrain(assets) {
  const E = C.ISLAND_RADIUS + 40;
  const seg = 340;
  const geo = new THREE.PlaneGeometry(E * 2, E * 2, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const splat = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = pos.getY(i);
    const r = Math.hypot(x, z);
    const beach = THREE.MathUtils.smoothstep(r, C.ISLAND_RADIUS - 10, C.ISLAND_RADIUS - 4);
    const slope = 1 - nor.getY(i);
    const patch = Math.max(0, Math.sin(x * 0.13 + Math.cos(z * 0.11) * 2) * Math.cos(z * 0.09 - x * 0.04) - 0.62) * 2.2;
    let rock = THREE.MathUtils.clamp(slope * 4.5 + patch * 0.8 - 0.08, 0, 1) * (1 - beach);
    let sand = beach;
    if (h < 0.4) sand = Math.max(sand, THREE.MathUtils.clamp((0.4 - h) / 0.6, 0, 1));
    const grass = Math.max(0, 1 - sand - rock);
    splat.set([grass, sand, rock], i * 3);
    // leichte Helligkeits-Variation + nasser Sand am Wasser dunkler
    const v = 0.88 + 0.18 * Math.sin(x * 0.21 + z * 0.17) * Math.cos(z * 0.13 - x * 0.07);
    const wet = h < 0.1 ? THREE.MathUtils.clamp((0.1 - h) / 0.5, 0, 0.45) : 0;
    const k = v * (1 - wet);
    colors.set([k, k, k * (1 - wet * 0.2)], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 3));

  const g = assets.ground;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: g.grass };
    sh.uniforms.tSand = { value: g.sand };
    sh.uniforms.tRock = { value: g.rock };
    sh.uniforms.uWet = envUniforms.uWet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tGrass;\nuniform sampler2D tSand;\nuniform sampler2D tRock;\nuniform float uWet;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <map_fragment>', `
        vec2 uvw = vWPos.xz;
        // zwei Massstaebe mischen -> keine sichtbaren Kachel-Muster
        vec3 gr = mix(texture2D(tGrass, uvw * 0.16).rgb, texture2D(tGrass, uvw * 0.037 + 0.3).rgb, 0.45);
        vec3 sa = mix(texture2D(tSand, uvw * 0.12).rgb, texture2D(tSand, uvw * 0.031).rgb, 0.4);
        vec3 ro = mix(texture2D(tRock, uvw * 0.1).rgb, texture2D(tRock, uvw * 0.027).rgb, 0.4);
        vec3 w = vSplat / max(0.0001, vSplat.x + vSplat.y + vSplat.z);
        gr *= vec3(0.78, 1.0, 0.62);   // etwas saftigeres Gruen
        sa *= vec3(0.82, 0.76, 0.64);  // warmer, nicht weiss ueberstrahlter Sand
        diffuseColor.rgb *= gr * w.x + sa * w.y + ro * w.z;
        diffuseColor.rgb *= 1.0 - uWet * 0.38;          // nasser Boden ist dunkler
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix(roughnessFactor, 0.35, uWet * 0.8);');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x6d6a4e }));
  floor.position.y = -3.05;
  mesh.add(floor);
  return mesh;
}

// ---------------------------------------------------------------- Baeume
export function makeRealTrees(layout, assets) {
  const group = new THREE.Group();
  const variants = assets.trees;
  const byKind = { oak: variants.filter((v) => v.kind === 'oak'), pine: variants.filter((v) => v.kind === 'pine') };
  const lists = variants.map(() => []);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const slot = [];                       // Baum i -> [Variante, Index]
  layout.trees.forEach((t, i) => {
    const pool = byKind[t.kind] || byKind.oak;
    const v = pool[i % pool.length];
    slot.push([variants.indexOf(v), lists[variants.indexOf(v)].length]);
    const sc = v.scale * (0.75 + (t.s - 0.85) * 0.6);
    lists[variants.indexOf(v)].push(m.clone().compose(p.set(t.x, t.y - 0.25, t.z), q.setFromAxisAngle(up, t.rot), s.set(sc, sc, sc)));
  });
  const ims = variants.map(() => []);
  variants.forEach((v, k) => {
    const list = lists[k];
    if (!list.length) return;
    for (const part of [v.branches, v.leaves]) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      ims[k].push(im);
      list.forEach((mm, j) => im.setMatrixAt(j, mm));
      im.castShadow = true;
      im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  });
  group.userData.update = (time) => { for (const v of variants) v.tree.update(time); };
  group.userData.refs = slot.map(([k, j]) => ims[k].map((im) => ({ im, j })));
  return group;
}

// ---------------------------------------------------------------- Felsen + Faesser
function firstMesh(root) {
  let found = null;
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (!found && o.isMesh) found = o; });
  const geo = found.geometry.clone().applyMatrix4(found.matrixWorld);
  geo.computeBoundingBox();
  return { geo, mat: found.material };
}

export function makeRealRocks(layout, assets) {
  const g = new THREE.Group();
  const big = firstMesh(assets.rocks[0]);
  const small = firstMesh(assets.rocks[1]);
  // Das Felsmodell ist fast doppelt so lang wie breit und steht nicht mittig: mittig auf den Boden
  // setzen und auf die Kollisionskugel (Radius 0.95 * s) zuschneiden, sonst steckt man mit der
  // Kamera im Felsen und Schuesse gehen durch den sichtbaren Stein
  const bb = big.geo.boundingBox;
  big.geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const bw = bb.max.x - bb.min.x, bd = bb.max.z - bb.min.z, bh = bb.max.y - bb.min.y;
  const sw = small.geo.boundingBox.max.x - small.geo.boundingBox.min.x;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const bigList = layout.rocks.map((r) => {
    // Grundflaeche ~1.8 * s breit, oben etwas ueber der Kugel (Mitte = Boden, Kugel-Radius 0.95 * s)
    const g0 = r.y + 0.2 * r.s;
    return m.clone().compose(p.set(r.x, g0 - 0.3 * r.s, r.z), q.setFromAxisAngle(up, r.rot),
      s.set((1.8 * r.s) / bw, (1.45 * r.s) / bh, (1.8 * r.s) / bd));
  });
  const rng = mulberry32(5);
  const smallList = [];
  for (let i = 0; i < 140; i++) {
    const rr = Math.sqrt(rng()) * (C.ISLAND_RADIUS + 1), a = rng() * Math.PI * 2;
    const x = rr * Math.cos(a), z = rr * Math.sin(a);
    const sc = (0.25 + rng() * 0.5) / sw;
    smallList.push(m.clone().compose(p.set(x, heightAt(x, z) - 0.03, z), q.setFromAxisAngle(up, rng() * 6), s.set(sc, sc, sc)));
  }
  for (const [mesh, list] of [[big, bigList], [small, smallList]]) {
    const im = new THREE.InstancedMesh(mesh.geo, mesh.mat, list.length);
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = true; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

export function makeRealBarrels(layout, assets) {
  const b = firstMesh(assets.barrel);
  const h = b.geo.boundingBox.max.y - b.geo.boundingBox.min.y;
  const sc = 1.15 / h;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(sc, sc, sc), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const list = layout.barrels.map(([x, z], i) => m.clone().compose(p.set(x, heightAt(x, z) - 0.05, z), q.setFromAxisAngle(up, i * 1.7), s));
  const im = new THREE.InstancedMesh(b.geo, b.mat, list.length);
  list.forEach((mm, i) => im.setMatrixAt(i, mm));
  im.castShadow = true; im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

// ---------------------------------------------------------------- Buesche (ez-tree "Bush")
export function makeRealBushes(layout, assets) {
  const g = new THREE.Group();
  const v = assets.bush;
  if (!v) return g;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const list = layout.bushes.map((b, i) => {
    const sc = v.scale * b.s;
    return m.clone().compose(p.set(b.x, b.y - 0.1, b.z), q.setFromAxisAngle(up, i * 2.3), s.set(sc, sc, sc));
  });
  for (const part of [v.branches, v.leaves]) {
    const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
    list.forEach((mm, j) => im.setMatrixAt(j, mm));
    im.castShadow = true; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

// ---------------------------------------------------------------- Gebirge rundherum
// Ring aus Hoehenrelief hinter dem Meer: Grat-Rauschen (ridged fBm) ergibt echte Bergketten,
// unten Gras, an steilen Haengen Fels, oben Schnee.
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function ridged(x, y) {
  let sum = 0, amp = 0.55, freq = 1, prev = 1;
  for (let o = 0; o < 6; o++) {
    let n = 1 - Math.abs(vnoise(x * freq, y * freq) * 2 - 1);
    n *= n;
    sum += n * amp * prev;
    prev = n;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

export function makeRealMountains(assets, low = false) {
  const R0 = C.ISLAND_RADIUS + 85, R1 = C.ISLAND_RADIUS + 600;
  const nr = low ? 60 : 96, na = low ? 220 : 360;
  const pos = new Float32Array((nr + 1) * (na + 1) * 3);
  const uvs = new Float32Array((nr + 1) * (na + 1) * 2);
  const idx = [];
  const H = (x, z) => {
    const r = Math.hypot(x, z);
    const env = THREE.MathUtils.smoothstep(r, R0, R0 + 160);
    const far = 1 - 0.35 * THREE.MathUtils.smoothstep(r, R1 - 200, R1);
    const n = ridged(x * 0.0042 + 11.3, z * 0.0042 - 4.7);
    const big = 0.55 + 0.45 * vnoise(x * 0.0011 + 3, z * 0.0011 + 9);   // mal hohe, mal niedrige Ketten
    return -8 + env * far * (n * 330 * big + 12);
  };
  let k = 0;
  for (let i = 0; i <= nr; i++) {
    const t = i / nr;
    const r = R0 + (R1 - R0) * Math.pow(t, 1.35);                       // innen feiner
    for (let j = 0; j <= na; j++) {
      const a = (j / na) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.set([x, H(x, z), z], k * 3);
      uvs.set([j / na, t], k * 2);
      k++;
    }
  }
  for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) {
    const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const count = geo.attributes.position.count;
  const splat = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const steep = 1 - nor.getY(i);
    const jitter = (vnoise(x * 0.02, z * 0.02) - 0.5) * 40;
    let snow = THREE.MathUtils.smoothstep(y + jitter, 150, 185) * (1 - THREE.MathUtils.smoothstep(steep, 0.35, 0.55));
    let rock = THREE.MathUtils.clamp(THREE.MathUtils.smoothstep(steep, 0.12, 0.3) + THREE.MathUtils.smoothstep(y + jitter, 40, 90), 0, 1);
    rock *= 1 - snow;
    const grass = Math.max(0, 1 - rock - snow);
    splat.set([grass, rock, snow], i * 3);
    const v = 0.85 + vnoise(x * 0.01, z * 0.01) * 0.25;
    colors.set([v, v, v], i * 3);
  }
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const g = assets.ground;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: g.grass };
    sh.uniforms.tRock = { value: g.cliff || g.rock };
    sh.uniforms.tSnow = { value: g.snow || g.sand };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tGrass;\nuniform sampler2D tRock;\nuniform sampler2D tSnow;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <map_fragment>', `
        vec2 p = vWPos.xz;
        // Fels seitlich projizieren -> keine verzerrten Streifen an steilen Waenden
        vec3 rx = texture2D(tRock, vWPos.zy * 0.012).rgb, rz = texture2D(tRock, vWPos.xy * 0.012).rgb, ry = texture2D(tRock, p * 0.012).rgb;
        vec3 n = abs(normalize(vNormal));
        vec3 ro = (rx * n.x + ry * n.y + rz * n.z) / (n.x + n.y + n.z);
        vec3 gr = mix(texture2D(tGrass, p * 0.03).rgb, texture2D(tGrass, p * 0.007).rgb, 0.5) * vec3(0.72, 0.92, 0.58);
        vec3 sn = texture2D(tSnow, p * 0.02).rgb * 1.08;
        vec3 w = vSplat / max(0.0001, vSplat.x + vSplat.y + vSplat.z);
        diffuseColor.rgb *= gr * w.x + ro * w.y + sn * w.z;
      `);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  mesh.name = 'mountains';
  return mesh;
}
