// 3D-Welt: Himmel, Licht, Gelaende, Wasser, Berge, Baeume, Felsen, Haeuser, Kisten.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { heightAt, mulberry32 } from '../../shared/world.js';
import { cullChunks } from './perfutil.js';
import { makeBuildings, setWindowGlow, makeGlass } from './buildings.js';
import { makePhysicalSky, makeOcean, makeClouds, makeWindGrass, makeGroundPlants, makeLogs } from './environment.js';
import { addEnvironment, makeRealTerrain, makeRealTrees, makeRealRocks, makeRealBarrels, makeRealBushes, makeRealMountains } from './realworld.js';

// low = Handy: weniger Pixel, kleinere Schatten, weniger Gras -> fluessiger
export function createRenderer(container, low = false, q = null) {
  const renderer = new THREE.WebGLRenderer({ antialias: low ? !!q?.aa : true, powerPreference: 'high-performance' });
  const android = /Android/i.test(navigator.userAgent);
  // Aufloesung je Grafikstufe (quality.js); Handys haben oft 3x dpr -> begrenzen
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? (q?.pr ?? 1.2) : 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // Handys (iPhone/iPad ueber Metal, Android mit Mali/Adreno/PowerVR): die weichen PCF-Schatten
  // (Tiefenvergleich mit linearem Filter) liefern dort Unsinn -> Boden und alles im Schatten wurde
  // komplett schwarz. Dort einfache Schatten (BasicShadowMap, ohne Hardware-Vergleich) - auch schneller.
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  renderer.shadowMap.enabled = !(low && q?.shadows === 'off');   // NIEDRIG: ohne Schatten (spart den ganzen Schatten-Durchgang)
  renderer.shadowMap.type = (ios || android || low) ? THREE.BasicShadowMap : THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;   // filmischer Kontrast
  renderer.toneMappingExposure = 0.95;
  container.appendChild(renderer.domElement);
  return renderer;
}

const SKY_TOP = new THREE.Color(0x3d7fd1);
const SKY_HORIZON = new THREE.Color(0xcfe3ee);

export function buildWorld(scene, layout, { low = false, assets = null, renderer = null, q = null } = {}) {
  const real = !!(assets && renderer);
  // Dunst in Horizontfarbe -> Luftperspektive (ferne Berge blasser und blaeulich)
  scene.fog = real ? new THREE.FogExp2(0xa9bfd4, 0.00085) : new THREE.Fog(SKY_HORIZON, 140, 900);
  scene.background = SKY_HORIZON.clone();
  const sky = real ? makePhysicalSky(renderer, scene) : makeSky();
  scene.add(sky);
  const clouds = null;   // Wolken kommen jetzt aus dem Himmels-Shader
  if (clouds) scene.add(clouds);

  const hemi = new THREE.HemisphereLight(0xbcd6f0, 0x4a5a32, real ? 0.75 : 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, real ? 2.7 : 2.4);
  sun.position.set(60, 90, 40);
  sun.castShadow = !(low && q?.shadows === 'off');
  const sms = low ? (q?.shadowSize ?? 1024) : 2048;
  sun.shadow.mapSize.set(sms, sms);
  const S = 55;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  if (assets && renderer && !real) addEnvironment(renderer, scene);
  const terrain = assets ? makeRealTerrain(assets) : makeTerrain();
  scene.add(terrain);
  const water = real ? makeOcean(low) : makeWater();
  scene.add(water);
  scene.add(assets ? makeRealMountains(assets, low) : makeMountains(assets));
  const trees = assets ? makeRealTrees(layout, assets) : makeTrees(layout);
  scene.add(trees);
  scene.add(assets ? makeRealRocks(layout, assets) : makeRocks(layout));
  scene.add(assets ? makeRealBushes(layout, assets) : makeBushes(layout));
  const crates = makeCrates(layout);
  scene.add(crates);
  const barrels = assets ? makeRealBarrels(layout, assets) : makeBarrels(layout);
  scene.add(barrels);
  // Grafik-Verweise fuer zerstoerbare Dinge
  const breakRefs = {
    tree: trees.userData.refs || [],
    crate: layout.crates.map((_, j) => [{ im: crates, j }]),
    barrel: layout.barrels.map((_, j) => [{ im: barrels, j }]),
  };
  scene.add(makeBuildings(layout));
  scene.add(makeGlass());
  const grass = real ? makeWindGrass(layout, low ? (q?.grass ?? 7000) : 22000) : makeGrass(layout, low ? 5000 : 14000);
  scene.add(grass);
  if (real) { scene.add(makeGroundPlants(layout, assets, low && !q?.plants)); scene.add(makeLogs(layout, assets)); }
  let lastT = 0;

  const sunDir = new THREE.Vector3(60, 90, 40).normalize();
  return {
    sun, hemi, sky, water, sunDir, setWindowGlow, breakRefs,
    update(t, focus) {
      // Schatten folgen dem Spieler, Richtung kommt vom Tag/Nacht-System
      sun.position.set(focus.x + sunDir.x * 120, focus.y + Math.max(8, sunDir.y * 120), focus.z + sunDir.z * 120);
      sun.target.position.set(focus.x, focus.y, focus.z);
      if (low) cullChunks(focus);
      water.material.uniforms.uTime.value = t;
      trees.userData.update?.(t);
      grass.userData.update?.(t);
      clouds?.userData.update?.(Math.max(0, t - lastT));
      lastT = t;
    },
  };
}

// ---------------------------------------------------------------- Himmel
function makeSky() {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY_TOP }, horizon: { value: SKY_HORIZON }, sunDir: { value: new THREE.Vector3(60, 90, 40).normalize() } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
        float s = max(dot(normalize(vDir), sunDir), 0.0); c += vec3(1.0,0.9,0.7) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  sky.onBeforeRender = (_r, _s, cam) => sky.position.copy(cam.position);
  return sky;
}

// ---------------------------------------------------------------- Gelaende
function makeTerrain() {
  const E = C.ISLAND_RADIUS + 40;
  const seg = 200;
  const geo = new THREE.PlaneGeometry(E * 2, E * 2, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const grassA = new THREE.Color(0x5d8f3a), grassB = new THREE.Color(0x7aa44a), dirt = new THREE.Color(0x8a7650);
  const sand = new THREE.Color(0xe3cf98), wetSand = new THREE.Color(0xb39f6e), deep = new THREE.Color(0x6d6a4e);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const r = Math.hypot(x, z);
    const n = 0.5 + 0.5 * Math.sin(x * 0.31 + Math.cos(z * 0.27) * 2) * Math.cos(z * 0.23 - x * 0.05);
    col.copy(grassA).lerp(grassB, n);
    const n2 = Math.sin(x * 0.9) * Math.cos(z * 0.8);
    if (n2 > 0.75) col.lerp(dirt, 0.35);
    const beach = THREE.MathUtils.smoothstep(r, C.ISLAND_RADIUS - 9, C.ISLAND_RADIUS - 3);
    col.lerp(sand, beach);
    if (h < 0.3) col.lerp(wetSand, THREE.MathUtils.clamp((0.3 - h) / 0.8, 0, 1));
    if (h < -1) col.lerp(deep, THREE.MathUtils.clamp((-1 - h) / 2, 0, 1));
    colors.set([col.r, col.g, col.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  // Meeresboden weit draussen
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x6d6a4e }));
  floor.position.y = -3.05;
  mesh.add(floor);
  return mesh;
}

function makeWater() {
  const geo = new THREE.PlaneGeometry(1800, 1800, 1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `varying vec3 vW;
#include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime; varying vec3 vW;
#include <fog_pars_fragment>
      void main(){ float r = length(vW.xz);
        float w = sin(vW.x*0.35 + uTime*1.3) * cos(vW.z*0.3 - uTime*1.1) + sin((vW.x+vW.z)*0.9 + uTime*2.0)*0.35;
        vec3 shallow = vec3(0.25,0.75,0.78); vec3 deepc = vec3(0.05,0.28,0.48);
        float k = smoothstep(${C.ISLAND_RADIUS - 6}.0, ${C.ISLAND_RADIUS + 30}.0, r);
        vec3 c = mix(shallow, deepc, k) + w * 0.035;
        float foam = smoothstep(0.6, 1.0, 1.0 - abs(r - ${C.ISLAND_RADIUS + 1.5} - sin(uTime*0.8 + vW.x*0.1)*0.8) / 2.5);
        c = mix(c, vec3(0.95), foam * 0.55);
        gl_FragColor = vec4(c, mix(0.55, 0.88, k));
#include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = C.WATER_LEVEL;
  mesh.name = 'water';
  return mesh;
}

function makeMountains(assets) {
  const rng = mulberry32(99);
  const g = new THREE.Group();
  const rockTex = assets?.ground.rock.clone();
  if (rockTex) { rockTex.repeat.set(6, 3); rockTex.needsUpdate = true; }
  const mats = [0x8a9480, 0x9aa38a, 0x7f8a80].map((c) => (rockTex
    ? new THREE.MeshStandardMaterial({ color: c, map: rockTex, roughness: 1 })
    : new THREE.MeshLambertMaterial({ color: c, flatShading: true })));
  const snow = new THREE.MeshLambertMaterial({ color: 0xf2f5f7, flatShading: true });
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rng() * 0.2;
    const r = 210 + rng() * 120;
    const h = 30 + rng() * 70;
    const geo = new THREE.ConeGeometry(h * (0.9 + rng() * 0.6), h, assets ? 18 : 7 + Math.floor(rng() * 4), assets ? 8 : 3);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) {
      if (p.getY(k) < h / 2 - 0.1) {
        p.setX(k, p.getX(k) * (0.85 + rng() * 0.3));
        p.setZ(k, p.getZ(k) * (0.85 + rng() * 0.3));
      }
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mats[i % 3]);
    m.position.set(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r);
    m.rotation.y = rng() * 6;
    g.add(m);
    if (h > 65) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(h * 0.28, h * 0.25, 7), snow);
      cap.position.set(m.position.x, h - 4 - h * 0.12, m.position.z);
      g.add(cap);
    }
  }
  return g;
}

// ---------------------------------------------------------------- Vegetation
function instanced(geo, mat, matrices, { cast = true, receive = true } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = cast;
  im.receiveShadow = receive;
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

function blob(radius, detail, rng, rough = 0.18) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!cache.has(key)) cache.set(key, 1 + (rng() * 2 - 1) * rough);
    v.multiplyScalar(cache.get(key));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeTrees(layout) {
  const rng = mulberry32(3);
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });
  const leafMats = [0x4f8a32, 0x5f9a3a, 0x467a2c].map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  const pineMat = new THREE.MeshLambertMaterial({ color: 0x2f5e34, flatShading: true });
  const trunkGeo = new THREE.CylinderGeometry(0.26, 0.4, 1, 7).translate(0, 0.5, 0);
  const crownGeo = blob(1, 1, rng, 0.2);
  const coneGeo = new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0);
  const trunks = [], crowns = [[], [], []], cones = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const t of layout.trees) {
    q.setFromAxisAngle(up, t.rot);
    if (t.kind === 'oak') {
      const th = 3.2 * t.s;
      trunks.push(m.clone().compose(p.set(t.x, t.y - 0.3, t.z), q, s.set(t.s, th + 0.3, t.s)));
      const blobs = [[0, th + 1.2, 0, 2.0], [0.9, th + 0.6, 0.4, 1.5], [-0.8, th + 0.8, -0.5, 1.6], [0.1, th + 2.2, 0.2, 1.4]];
      blobs.forEach(([bx, by, bz, br], k) => {
        crowns[k % 3].push(m.clone().compose(p.set(t.x + bx * t.s, t.y + by * t.s, t.z + bz * t.s), q,
          s.set(br * t.s, br * t.s * 0.85, br * t.s)));
      });
    } else {
      const th = 1.6 * t.s;
      trunks.push(m.clone().compose(p.set(t.x, t.y - 0.3, t.z), q, s.set(t.s * 0.8, th + 0.6, t.s * 0.8)));
      for (let k = 0; k < 4; k++) {
        const w = (2.3 - k * 0.5) * t.s, hh = (2.6 - k * 0.3) * t.s;
        cones.push(m.clone().compose(p.set(t.x, t.y + th + k * 1.25 * t.s, t.z), q, s.set(w, hh, w)));
      }
    }
  }
  g.add(instanced(trunkGeo, trunkMat, trunks));
  crowns.forEach((list, k) => g.add(instanced(crownGeo, leafMats[k], list)));
  g.add(instanced(coneGeo, pineMat, cones));
  return g;
}

function makeRocks(layout) {
  const rng = mulberry32(5);
  const geo = blob(1, 1, rng, 0.28);
  geo.scale(1, 0.7, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0x8b8a86, flatShading: true });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const list = layout.rocks.map((r) => m.clone().compose(p.set(r.x, r.y + r.s * 0.2, r.z),
    q.setFromEuler(new THREE.Euler(0, r.rot, 0)), s.set(r.s, r.s, r.s)));
  // kleine Kiesel (nur Optik)
  for (let i = 0; i < 160; i++) {
    const rr = Math.sqrt(rng()) * (C.ISLAND_RADIUS + 1), a = rng() * Math.PI * 2;
    const x = rr * Math.cos(a), z = rr * Math.sin(a), sc = 0.12 + rng() * 0.25;
    list.push(m.clone().compose(p.set(x, heightAt(x, z) - 0.03, z), q.setFromEuler(new THREE.Euler(0, rng() * 6, 0)), s.set(sc, sc * 0.7, sc)));
  }
  return instanced(geo, mat, list);
}

function makeBushes(layout) {
  const rng = mulberry32(11);
  const geo = blob(1, 1, rng, 0.25);
  const mat = new THREE.MeshLambertMaterial({ color: 0x4c7f30, flatShading: true });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const list = [];
  for (const b of layout.bushes) {
    list.push(m.clone().compose(p.set(b.x, b.y + 0.3 * b.s, b.z), q, s.set(b.s, b.s * 0.7, b.s)));
    list.push(m.clone().compose(p.set(b.x + 0.6 * b.s, b.y + 0.2 * b.s, b.z + 0.3 * b.s), q, s.set(b.s * 0.7, b.s * 0.5, b.s * 0.7)));
  }
  return instanced(geo, mat, list);
}

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  // viele duenne Halme in gedeckten, natuerlichen Gruen-/Gelbtoenen
  for (let i = 0; i < 34; i++) {
    const x = 6 + Math.random() * 116;
    g.strokeStyle = `hsl(${62 + Math.random() * 30}, ${22 + Math.random() * 18}%, ${20 + Math.random() * 16}%)`;
    g.lineWidth = 1.2 + Math.random() * 1.6;
    g.beginPath();
    g.moveTo(x, 128);
    g.quadraticCurveTo(x + (Math.random() - 0.5) * 14, 70, x + (Math.random() - 0.5) * 30, 10 + Math.random() * 40);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGrass(layout, count) {
  const rng = mulberry32(21);
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const geo = mergeSimple([a, b]);
  const mat = new THREE.MeshLambertMaterial({ map: grassTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const list = [];
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(rng()) * (C.ISLAND_RADIUS - 10), ang = rng() * Math.PI * 2;
    const x = r * Math.cos(ang), z = r * Math.sin(ang);
    // kein Gras in/unter Gebaeuden (genauer Rechteck-Test im Gebaeude-System)
    if (layout.buildings.some((b) => {
      const rx = x - b.x, rz = z - b.z, c = Math.cos(b.rot), sn = Math.sin(b.rot);
      return Math.abs(rx * c + rz * sn) < b.hw + 0.6 && Math.abs(-rx * sn + rz * c) < b.hd + 0.6;
    })) continue;
    const sc = 0.22 + rng() * 0.3;
    list.push(m.clone().compose(p.set(x, heightAt(x, z) - 0.03, z), q.setFromAxisAngle(up, rng() * 3), s.set(sc * 1.6, sc, sc * 1.6)));
  }
  return instanced(geo, mat, list, { cast: false });
}

function mergeSimple(geos) {
  const pos = [], nor = [], uv = [], idx = [];
  let off = 0;
  for (const g of geos) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      uv.push(U.getX(i), U.getY(i));
    }
    const I = g.index;
    for (let i = 0; i < I.count; i++) idx.push(I.getX(i) + off);
    off += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// ---------------------------------------------------------------- Bauten
function planksTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#9a7240';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `hsl(32, 45%, ${32 + Math.random() * 10}%)`;
    g.fillRect(4, i * 32 + 3, 120, 26);
  }
  g.strokeStyle = '#4e3519';
  g.lineWidth = 8;
  g.strokeRect(4, 4, 120, 120);
  g.beginPath(); g.moveTo(8, 8); g.lineTo(120, 120); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCrates(layout) {
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mat = new THREE.MeshLambertMaterial({ map: planksTexture() });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const list = layout.crates.map((c) => m.clone().compose(p.set(c.x, c.y - 0.05, c.z), q.setFromAxisAngle(up, -c.rot), s.set(c.s, c.s, c.s)));
  return instanced(geo, mat, list);
}

function makeBarrels(layout) {
  const geo = new THREE.CylinderGeometry(0.38, 0.38, 1.1, 12).translate(0, 0.55, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xa8322a });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const list = layout.barrels.map(([x, z]) => m.clone().compose(p.set(x, heightAt(x, z) - 0.05, z), q, s));
  return instanced(geo, mat, list);
}
