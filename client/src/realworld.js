// "Echte" Welt: Foto-Texturen auf dem Boden, prozedurale realistische Baeume,
// Felsen und Faesser von Poly Haven. Alles per Instancing -> auch auf dem Handy spielbar.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as C from '../../shared/config.js';
import { heightAt, mulberry32 } from '../../shared/world.js';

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
  const seg = 220;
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
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tGrass;\nuniform sampler2D tSand;\nuniform sampler2D tRock;\nvarying vec3 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <map_fragment>', `
        vec2 uvw = vWPos.xz;
        // zwei Massstaebe mischen -> keine sichtbaren Kachel-Muster
        vec3 gr = mix(texture2D(tGrass, uvw * 0.16).rgb, texture2D(tGrass, uvw * 0.037 + 0.3).rgb, 0.45);
        vec3 sa = mix(texture2D(tSand, uvw * 0.12).rgb, texture2D(tSand, uvw * 0.031).rgb, 0.4);
        vec3 ro = mix(texture2D(tRock, uvw * 0.1).rgb, texture2D(tRock, uvw * 0.027).rgb, 0.4);
        vec3 w = vSplat / max(0.0001, vSplat.x + vSplat.y + vSplat.z);
        gr *= vec3(0.78, 1.0, 0.62);   // etwas saftigeres Gruen
        diffuseColor.rgb *= gr * w.x + sa * w.y + ro * w.z;
      `);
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
  layout.trees.forEach((t, i) => {
    const pool = byKind[t.kind] || byKind.oak;
    const v = pool[i % pool.length];
    const sc = v.scale * (0.75 + (t.s - 0.85) * 0.6);
    lists[variants.indexOf(v)].push(m.clone().compose(p.set(t.x, t.y - 0.25, t.z), q.setFromAxisAngle(up, t.rot), s.set(sc, sc, sc)));
  });
  variants.forEach((v, k) => {
    const list = lists[k];
    if (!list.length) return;
    for (const part of [v.branches, v.leaves]) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((mm, j) => im.setMatrixAt(j, mm));
      im.castShadow = true;
      im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  });
  group.userData.update = (time) => { for (const v of variants) v.tree.update(time); };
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
  const bw = big.geo.boundingBox.max.x - big.geo.boundingBox.min.x;
  const sw = small.geo.boundingBox.max.x - small.geo.boundingBox.min.x;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const bigList = layout.rocks.map((r) => {
    const sc = (r.s * 2.1) / bw;
    return m.clone().compose(p.set(r.x, r.y - 0.1 * r.s, r.z), q.setFromAxisAngle(up, r.rot), s.set(sc, sc * 1.1, sc));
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
