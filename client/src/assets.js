// Laedt die echten 3D-Modelle und Texturen (einmal beim Start).
//
// Quellen / Lizenzen:
//  - Soldier.glb      : three.js-Beispielmodell (Charakter + Animationen von Mixamo)
//  - Gewehr, Munitionskiste, Fass, Felsen, Bodentexturen: Poly Haven (CC0) - polyhaven.com
//  - Baeume           : prozedural mit ez-tree (MIT) inkl. Rinden-/Blatt-Texturen
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Tree } from 'ez-tree-src';
import { simplifierReady, simplifyModel, simplifyGeometry } from './perfutil.js';

const BASE = import.meta.env.BASE_URL;
export const assets = {};

export async function loadAssets(onProgress = () => {}, { low = false, q = null } = {}) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, done, total) => onProgress(done / Math.max(1, total));
  const gltf = new GLTFLoader(manager);
  const tex = new THREE.TextureLoader(manager);
  const loadModel = (p) => gltf.loadAsync(`${BASE}models/${p}`);
  const loadTex = (p, srgb = true) => tex.loadAsync(`${BASE}tex/${p}`).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });

  const [soldier, rifle, pistol, tyre, fern, sorrel, jerrycan, ammo, barrel, rock7, rock9, grass, grassN, sand, sandN, rock, rockN, cliff, snow] = await Promise.all([
    loadModel('Soldier.glb'),
    loadModel('bolt_action_rifle_7_62/bolt_action_rifle_7_62.gltf'),
    loadModel('service_pistol/service_pistol.gltf'),
    loadModel('old_tyre/old_tyre.gltf'),
    loadModel('fern_02/fern_02.gltf'),
    loadModel('shrub_sorrel_01/shrub_sorrel_01.gltf'),
    loadModel('metal_jerrycan_green/metal_jerrycan_green.gltf'),
    loadModel('ammo_box/ammo_box.gltf'),
    loadModel('barrel_03/barrel_03.gltf'),
    loadModel('rock_07/rock_07.gltf'),
    loadModel('rock_09/rock_09.gltf'),
    loadTex('grass_diff.jpg'), loadTex('grass_nor.jpg', false),
    loadTex('sand_diff.jpg'), loadTex('sand_nor.jpg', false),
    loadTex('rock_diff.jpg'), loadTex('rock_nor.jpg', false),
    loadTex('cliff_diff.jpg'), loadTex('snow_diff.jpg'),
  ]);

  assets.soldier = soldier;           // .scene + .animations (Idle, Run, TPose, Walk)
  assets.rifle = prepProp(rifle.scene);
  // Pistole: Datei enthaelt zwei Varianten + lose Einzelteile (Magazine, Patrone) -> nur Variante "a"
  pistol.scene.traverse((o) => { if (o !== pistol.scene && o.parent === pistol.scene) o.visible = /_a$/.test(o.name); });
  assets.pistol = prepProp(pistol.scene);
  assets.tyre = prepProp(tyre.scene);
  assets.fern = fern.scene;
  assets.sorrel = sorrel.scene;
  assets.jerrycan = prepProp(jerrycan.scene);
  assets.ammo = prepProp(ammo.scene);
  assets.barrel = prepProp(barrel.scene);
  assets.rocks = [prepProp(rock7.scene), prepProp(rock9.scene)];
  assets.ground = { grass, grassN, sand, sandN, rock, rockN, cliff, snow };
  const leaves = low ? (q?.leaves ?? 0.45) : 1;
  assets.trees = makeTreeVariants(low, leaves);
  assets.bush = makeVariant({ preset: 'Bush 1', kind: 'bush', seed: 4, height: 1.6 }, low, leaves);
  assets.low = low;
  assets.cull = low ? (q?.cull ?? 1) : Infinity;   // Faktor fuer die Sichtweite ferner Kacheln
  // Handy: feine Modelle vereinfachen (Felsen ~15.000 -> ~1.500 Dreiecke, Aeste, Reifen, Kanister).
  // Auf dem kleinen Bildschirm kaum sichtbar, spart aber Millionen Dreiecke pro Bild.
  if (low && (q?.simplify ?? true)) {
    try {
      await simplifierReady;
      for (const r of assets.rocks) simplifyModel(r, 0.1, 2000, 0.05);
      for (const o of [assets.tyre, assets.jerrycan, assets.barrel, assets.ammo]) simplifyModel(o, 0.35, 1500, 0.02);
      for (const v of [...assets.trees, assets.bush]) simplifyGeometry(v.branches.geometry, 0.4, 0.03);
    } catch (e) { console.warn('Vereinfachen fehlgeschlagen', e); }
  }
  onProgress(1);
  return assets;
}

function prepProp(root) {
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  return root;
}

// ez-tree rechnet die Blatt-Position im Wind-Shader selbst aus und vergisst dabei
// instanceMatrix -> alle Instanzen landen am Ursprung. Hier nachruesten.
function fixLeafInstancing(mat) {
  const orig = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    orig(shader, r);
    shader.vertexShader = shader.vertexShader.replace(
      'mvPosition = modelViewMatrix * mvPosition;',
      `#ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
#endif
        mvPosition = modelViewMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => 'ez-leaf-instanced';
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------- Baeume
// Ein paar Varianten erzeugen; spaeter werden sie per Instancing hundertfach verteilt.
function makeTreeVariants(low, leaves) {
  const defs = [
    { preset: 'Oak Medium', kind: 'oak', seed: 11, height: 9 },
    { preset: 'Ash Medium', kind: 'oak', seed: 27, height: 10 },
    { preset: 'Oak Small', kind: 'oak', seed: 5, height: 7 },
    { preset: 'Pine Medium', kind: 'pine', seed: 3, height: 12 },
    { preset: 'Pine Small', kind: 'pine', seed: 8, height: 9 },
  ];
  return defs.map((d) => makeVariant(d, low, leaves));
}

function makeVariant(d, low, leaves = 1) {
  {
    const t = new Tree();
    t.loadPreset(d.preset);
    t.options.seed = d.seed;
    if (low) {
      t.options.leaves.count = Math.round(t.options.leaves.count * leaves);
      for (const k of Object.keys(t.options.branch.segments)) t.options.branch.segments[k] = Math.max(3, t.options.branch.segments[k] - 2);
    }
    t.generate();
    fixLeafInstancing(t.leavesMesh.material);
    t.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(t);
    const scale = d.height / Math.max(0.01, box.max.y - box.min.y);
    return {
      kind: d.kind,
      scale,
      branches: { geometry: t.branchesMesh.geometry, material: t.branchesMesh.material },
      leaves: { geometry: t.leavesMesh.geometry, material: t.leavesMesh.material },
      tree: t,
    };
  }
}
