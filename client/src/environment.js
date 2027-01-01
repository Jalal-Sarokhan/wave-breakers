// Realistische Umgebung: physikalischer Himmel (Sonne + Streuung), Umgebungslicht aus dem
// Himmel, Meer mit Wellen/Spiegelung/Tiefenfarbe/Ufer-Schaum, ziehende Wolken, Gras im Wind,
// Farne, Bodendecker und umgestuerzte Baumstaemme.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as C from '../../shared/config.js';
import { heightAt, mulberry32 } from '../../shared/world.js';

export const SUN_DIR = new THREE.Vector3(60, 90, 40).normalize();

// ---------------------------------------------------------------- Himmel + Umgebungslicht
// Handy-Grafikchips (iPhone und Android): dort liefert der Himmels-Shader ungueltige Werte
export const isMobileGPU = () => /iP(hone|ad|od)|Android/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || !!window.matchMedia?.('(pointer: coarse)').matches;

export function makePhysicalSky(renderer, scene) {
  const sky = new Sky();
  sky.scale.setScalar(1800);
  const u = sky.material.uniforms;
  u.rayleigh.value = 2.4;
  u.mieCoefficient.value = 0.0035;
  u.mieDirectionalG.value = 0.86;
  u.sunPosition.value.copy(SUN_DIR).multiplyScalar(1000);
  // eingebaute volumetrische Wolken des Himmels-Shaders
  if (u.cloudCoverage) { u.cloudCoverage.value = 0.32; u.cloudDensity.value = 0.55; u.cloudScale.value = 0.00022; u.cloudSpeed.value = 0.00003; }
  // Himmel fuer unsere Belichtung abdunkeln (sonst fast weiss)
  sky.material.uniforms.uSkyGain = { value: 0.5 };
  sky.material.uniforms.uSkyFog = { value: 0 };
  sky.material.uniforms.uFogCol = { value: new THREE.Color(0.6, 0.65, 0.7) };
  sky.material.fragmentShader = sky.material.fragmentShader
    .replace('void main() {', 'uniform float uSkyGain;\nuniform float uSkyFog;\nuniform vec3 uFogCol;\nvoid main() {')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( mix( texColor * uSkyGain, uFogCol, uSkyFog ), 1.0 );');
  sky.frustumCulled = false;
  const origBefore = sky.onBeforeRender.bind(sky);      // Sky backt dort sein Wolken-Rauschen -> beibehalten
  sky.onBeforeRender = (r, s, cam, ...rest) => { sky.position.copy(cam.position); origBefore(r, s, cam, ...rest); };
  // Umgebungslicht/Spiegelungen aus genau diesem Himmel
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyEnv = new Sky();
  skyEnv.scale.setScalar(1000);
  skyEnv.material.uniforms.rayleigh.value = u.rayleigh.value;
  if (skyEnv.material.uniforms.cloudCoverage) skyEnv.material.uniforms.cloudCoverage.value = 0;
  skyEnv.material.uniforms.mieCoefficient.value = u.mieCoefficient.value;
  skyEnv.material.uniforms.mieDirectionalG.value = u.mieDirectionalG.value;
  skyEnv.material.uniforms.sunPosition.value.copy(u.sunPosition.value);
  // iPhone/iPad/Android: der Himmels-Shader liefert unter dem Horizont bzw. an der Sonne ungueltige / riesige
  // Werte (NaN/Inf). Das Umgebungslicht wird daraus weichgezeichnet -> NaN verteilt sich und alle
  // Flaechen mit diesem Licht (Boden, Berge, Waffen) wurden schwarz. Dort darum: unter dem Horizont
  // feste Bodenfarbe, Werte begrenzen, NaN ersetzen.
  if (isMobileGPU()) {
    skyEnv.material.fragmentShader = skyEnv.material.fragmentShader.replace(
      'gl_FragColor = vec4( texColor, 1.0 );',
      `float envY = normalize( vWorldPosition - cameraPosition ).y;
      texColor = clamp( texColor, vec3( 0.0 ), vec3( 40.0 ) );
      if ( isnan( texColor.r + texColor.g + texColor.b ) || isinf( texColor.r + texColor.g + texColor.b ) ) texColor = vec3( 0.35, 0.4, 0.45 );
      texColor = mix( vec3( 0.18, 0.17, 0.13 ), texColor, smoothstep( -0.04, 0.02, envY ) );
      gl_FragColor = vec4( texColor, 1.0 );`);
  }
  envScene.add(skyEnv);
  scene.environment = pm.fromScene(envScene, 0, 0.1, 2000).texture;
  scene.environmentIntensity = 0.12;   // Himmel-Strahlung ist sehr hell -> nur leicht beimischen
  pm.dispose();
  return sky;
}

// ---------------------------------------------------------------- Meer
function depthTexture() {
  // Gelaendehoehe als Textur -> das Wasser kennt seine Tiefe (Farbe + Schaum am Ufer)
  const N = 256, E = C.ISLAND_RADIUS + 40;
  const data = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -E + (i / (N - 1)) * 2 * E, z = -E + (j / (N - 1)) * 2 * E;
    data[j * N + i] = heightAt(x, z);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.FloatType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { tex: t, extent: E };
}

export function makeOcean(low) {
  const seg = low ? 160 : 260;
  const geo = new THREE.PlaneGeometry(1800, 1800, seg, seg).rotateX(-Math.PI / 2);
  // Gitter in der Inselnaehe feiner: Punkte zur Mitte hin zusammenziehen
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z) / 900;
    const k = r > 0 ? Math.pow(Math.min(1, r), 1.7) / Math.min(1, r) : 1;
    pos.setX(i, x * k); pos.setZ(i, z * k);
  }
  const { tex, extent } = depthTexture();
  const mat = new THREE.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uSun: { value: SUN_DIR.clone() }, uExtent: { value: extent }, uWL: { value: C.WATER_LEVEL },
      uZenith: { value: new THREE.Color(0x3a6fb8) }, uHorizon: { value: new THREE.Color(0xb8cddc) }, uSpec: { value: 1 },
    }]),
    vertexShader: `
      uniform float uTime;
      varying vec3 vW;
#include <fog_pars_vertex>
      float wave(vec2 p, float t) {
        return sin(p.x * 0.35 + t * 1.3) * cos(p.y * 0.3 - t * 1.1) * 0.09 + sin((p.x + p.y) * 0.9 + t * 2.0) * 0.03;
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += wave(w.xz, uTime);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSun; uniform float uExtent; uniform float uWL;
      uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uSpec;
      uniform sampler2D uDepth;
      varying vec3 vW;
#include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      // Wellen-Normale: mehrere wandernde Wellenzuege + feines Kraeuseln
      vec3 waveNormal(vec2 p, float t) {
        vec2 g = vec2(0.0);
        vec2 dirs[4]; dirs[0] = vec2(1.0, 0.3); dirs[1] = vec2(-0.6, 1.0); dirs[2] = vec2(0.8, -0.9); dirs[3] = vec2(-1.0, -0.2);
        float fr[4]; fr[0] = 0.32; fr[1] = 0.55; fr[2] = 1.1; fr[3] = 2.3;
        float am[4]; am[0] = 0.06; am[1] = 0.035; am[2] = 0.018; am[3] = 0.008;
        for (int i = 0; i < 4; i++) {
          vec2 d = normalize(dirs[i]);
          float ph = dot(p, d) * fr[i] + t * (1.0 + float(i) * 0.6);
          g += d * cos(ph) * fr[i] * am[i] * 6.0;
        }
        float e = 0.15;
        float c0 = n2(p * 1.7 + t * 0.6), cx = n2((p + vec2(e, 0.0)) * 1.7 + t * 0.6), cz = n2((p + vec2(0.0, e)) * 1.7 + t * 0.6);
        g += vec2(cx - c0, cz - c0) / e * 0.05;
        return normalize(vec3(-g.x, 1.0, -g.y));
      }
      void main() {
        vec2 uv = vW.xz / (2.0 * uExtent) + 0.5;
        float ground = (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture2D(uDepth, uv).r : -3.0;
        float depth = max(0.0, uWL - ground);
        vec3 N = waveNormal(vW.xz, uTime);
        vec3 V = normalize(cameraPosition - vW);
        vec3 R = reflect(-V, N);
        // Himmel-Spiegelung (gleiche Farben wie der Himmel) + Sonnenglitzern
        vec3 skyc = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.5));
        float spec = pow(max(dot(R, uSun), 0.0), 380.0) * 6.0 + pow(max(dot(R, uSun), 0.0), 40.0) * 0.25;
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        // Wasserfarbe nach Tiefe: tuerkis ueber Sand, dunkelblau im Tiefen
        vec3 shallow = vec3(0.16, 0.62, 0.6), mid = vec3(0.04, 0.33, 0.42), deep = vec3(0.015, 0.09, 0.17);
        vec3 body = mix(shallow, mid, smoothstep(0.0, 1.5, depth));
        body = mix(body, deep, smoothstep(1.5, 2.9, depth));
        body *= 0.25 + 0.75 * clamp(uSpec + 0.15, 0.0, 1.0);        // nachts / bei Regen dunkler
        vec3 col = mix(body, skyc, fres) + vec3(1.0, 0.95, 0.85) * spec * uSpec;
        // Schaum: Brandung an der Kueste, wandert mit den Wellen
        float surf = smoothstep(0.38, 0.0, depth) * (0.5 + 0.5 * sin(depth * 18.0 - uTime * 2.2 + n2(vW.xz * 0.4) * 4.0));
        float foam = clamp(surf * (0.6 + n2(vW.xz * 3.0 + uTime * 0.3) * 0.8), 0.0, 1.0);
        col = mix(col, vec3(0.93, 0.96, 0.97), foam * 0.6);
        float alpha = mix(0.35, 0.96, smoothstep(0.0, 1.6, depth));
        alpha = max(alpha, foam * 0.7);
        gl_FragColor = vec4(col, alpha);
#include <fog_fragment>
      }`,
  });
  mat.uniforms.uDepth = { value: tex };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = C.WATER_LEVEL;
  mesh.name = 'water';
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- Wolken
function cloudTexture(seed) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const rng = mulberry32(seed);
  for (let i = 0; i < 38; i++) {
    const x = 40 + rng() * 176, y = 50 + rng() * 40 - Math.abs(x - 128) * 0.12, r = 18 + rng() * 34;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const shade = 235 + Math.floor(rng() * 20);
    grd.addColorStop(0, `rgba(${shade},${shade},${shade + 3},0.55)`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Unterseite etwas grauer (Wolkenschatten)
  const lg = g.createLinearGradient(0, 40, 0, 128);
  lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(90,100,120,0.35)');
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = lg; g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeClouds(low) {
  const group = new THREE.Group();
  const texs = [1, 2, 3, 4].map(cloudTexture);
  const rng = mulberry32(31);
  const n = low ? 12 : 22;
  for (let i = 0; i < n; i++) {
    const mat = new THREE.SpriteMaterial({ map: texs[i % 4], transparent: true, depthWrite: false, fog: false, opacity: 0.85 + rng() * 0.15 });
    mat.color.setScalar(1.35);    // weiss leuchtende Wolkenoberseiten
    const sp = new THREE.Sprite(mat);
    const a = rng() * Math.PI * 2, r = 150 + rng() * 650;
    sp.position.set(Math.cos(a) * r, 230 + rng() * 110, Math.sin(a) * r);
    const w = 120 + rng() * 150;
    sp.scale.set(w, w * (0.38 + rng() * 0.15), 1);
    group.add(sp);
  }
  group.userData.update = (dt) => {
    for (const sp of group.children) {
      sp.position.x += dt * 2.2;                        // Wind treibt die Wolken
      if (sp.position.x > 850) sp.position.x = -850;
    }
  };
  return group;
}

// ---------------------------------------------------------------- Gras im Wind
function grassBladesTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 46; i++) {
    const x = 4 + Math.random() * 120;
    const light = 18 + Math.random() * 22;
    g.strokeStyle = `hsl(${64 + Math.random() * 34}, ${28 + Math.random() * 22}%, ${light}%)`;
    g.lineWidth = 1 + Math.random() * 1.8;
    g.beginPath();
    g.moveTo(x, 128);
    g.quadraticCurveTo(x + (Math.random() - 0.5) * 16, 60, x + (Math.random() - 0.5) * 34, 6 + Math.random() * 46);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeWindGrass(layout, count) {
  const rng = mulberry32(21);
  const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((r) => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(r));
  const geo = mergeGeometries(planes);
  const mat = new THREE.MeshLambertMaterial({ map: grassBladesTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const uTime = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float gust = sin(ip.x * 0.05 + uTime * 0.7) * 0.5 + 0.5;
          float sway = sin(uTime * 2.1 + ip.x * 0.35 + ip.z * 0.27) * (0.35 + gust * 0.6);
          transformed.x += sway * uv.y * uv.y * 0.22;
          transformed.z += cos(uTime * 1.7 + ip.z * 0.31) * uv.y * uv.y * 0.08;
        }`);
  };
  mat.customProgramCacheKey = () => 'wind-grass';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const list = [], colors = [];
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(rng()) * (C.ISLAND_RADIUS - 9), ang = rng() * Math.PI * 2;
    const x = r * Math.cos(ang), z = r * Math.sin(ang);
    if (layout.buildings.some((b) => {
      const rx = x - b.x, rz = z - b.z, c = Math.cos(b.rot), sn = Math.sin(b.rot);
      return Math.abs(rx * c + rz * sn) < b.hw + 0.6 && Math.abs(-rx * sn + rz * c) < b.hd + 0.6;
    })) continue;
    const h = heightAt(x, z);
    if (h < 0.5) continue;                                         // nicht im Sand am Strand
    const sc = 0.28 + rng() * 0.42;
    list.push(m.clone().compose(p.set(x, h - 0.04, z), q.setFromAxisAngle(up, rng() * 3), s.set(sc * 1.5, sc, sc * 1.5)));
    tint.setHSL(0.2 + rng() * 0.08, 0.35 + rng() * 0.2, 0.75 + rng() * 0.35);   // Farbvariation (gruen bis strohgelb)
    colors.push(tint.r, tint.g, tint.b);
  }
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((mm, i) => im.setMatrixAt(i, mm));
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors), 3);
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  im.receiveShadow = true;
  im.userData.update = (t) => { uTime.value = t; };
  return im;
}

// ---------------------------------------------------------------- Farne, Bodendecker, Baumstaemme
function mergedModel(root) {
  root.updateMatrixWorld(true);
  const geos = [];
  let material = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    material ||= o.material;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (g.index) g = g.toNonIndexed();
    geos.push(g);
  });
  const geo = mergeGeometries(geos);
  geo.computeBoundingBox();
  return { geo, material };
}

export function makeGroundPlants(layout, assets, low) {
  const g = new THREE.Group();
  if (low) return g;
  const rng = mulberry32(55);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const add = (model, count, sizeM, nearTrees) => {
    if (!model) return;
    const { geo, material } = mergedModel(model);
    const bw = Math.max(geo.boundingBox.max.x - geo.boundingBox.min.x, geo.boundingBox.max.z - geo.boundingBox.min.z);
    const list = [];
    for (let i = 0; i < count; i++) {
      let x, z;
      if (nearTrees && layout.trees.length) {
        const t = layout.trees[Math.floor(rng() * layout.trees.length)];
        const a = rng() * Math.PI * 2, d = 1.2 + rng() * 2.5;
        x = t.x + Math.cos(a) * d; z = t.z + Math.sin(a) * d;
      } else {
        const r = Math.sqrt(rng()) * (C.ISLAND_RADIUS - 12), a = rng() * Math.PI * 2;
        x = r * Math.cos(a); z = r * Math.sin(a);
      }
      const h = heightAt(x, z);
      if (h < 0.6 || layout.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < b.rad + 1)) continue;
      const sc = (sizeM * (0.7 + rng() * 0.6)) / bw;
      list.push(m.clone().compose(p.set(x, h - 0.03, z), q.setFromAxisAngle(up, rng() * 6.28), s.set(sc, sc, sc)));
    }
    const im = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  };
  add(assets.fern, 70, 1.4, true);
  add(assets.sorrel, 90, 0.5, false);
  return g;
}

export function makeLogs(layout, assets) {
  const g = new THREE.Group();
  const bark = assets?.trees?.[0]?.branches.material.map || null;
  const barkMat = new THREE.MeshStandardMaterial({ map: bark, color: bark ? 0xb0a090 : 0x5a4632, roughness: 0.95 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.9 });
  for (const l of layout.logs || []) {
    const lg = new THREE.Group();
    const geo = new THREE.CylinderGeometry(l.r * 0.92, l.r, l.len, 14, 1, true).rotateZ(Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * l.len * 0.6);
    lg.add(new THREE.Mesh(geo, barkMat));
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CircleGeometry(l.r * (sx > 0 ? 0.92 : 1), 14).rotateY(sx * Math.PI / 2), woodMat);
      cap.position.x = sx * l.len / 2; lg.add(cap);
    }
    // ein abgebrochener Ast
    const br = new THREE.Mesh(new THREE.CylinderGeometry(l.r * 0.2, l.r * 0.3, l.r * 3, 8), barkMat);
    br.position.set(l.len * 0.15, l.r * 1.1, 0); br.rotation.z = -0.6; lg.add(br);
    lg.position.set(l.x, l.y + l.r * 0.75, l.z);
    lg.rotation.y = -l.rot;
    lg.rotation.x = (Math.sin(l.x) * 0.06);
    lg.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(lg);
  }
  return g;
}
