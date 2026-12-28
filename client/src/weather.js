// Tag/Nacht + Wetter (sonnig, bewoelkt, Regen mit Gewitter, Nebel).
// Der Host gibt Uhrzeit und Wetter vor (Snapshot "env"), hier wird alles weich ueberblendet:
// Sonnenstand, Licht, Himmel, Wolken, Nebel, Meer, nasser Boden, Regen, Blitze, Sterne, Mond,
// leuchtende Fenster und die Taschenlampe.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { audio } from './audio.js';

export const envUniforms = { uWet: { value: 0 } };       // vom Gelaende-Shader benutzt

const PRESET = {
  clear: { cloud: 0.18, fog: 0.0007, light: 1.0, gain: 1.0, wet: 0, rain: 0, grey: 0, skyFog: 0 },
  cloudy: { cloud: 0.62, fog: 0.0012, light: 0.6, gain: 0.8, wet: 0, rain: 0, grey: 0.35, skyFog: 0.15 },
  rain: { cloud: 0.95, fog: 0.0042, light: 0.33, gain: 0.55, wet: 1, rain: 1, grey: 0.75, skyFog: 0.55 },
  fog: { cloud: 0.8, fog: 0.03, light: 0.5, gain: 0.7, wet: 0.35, rain: 0, grey: 0.55, skyFog: 0.93 },
};
const lerp = (a, b, k) => a + (b - a) * k;

function starField() {
  const n = 2200, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random(), v = Math.random() * 0.95;
    const th = u * Math.PI * 2, ph = Math.acos(1 - v);          // obere Halbkugel
    pos.set([Math.sin(ph) * Math.cos(th) * 1500, Math.cos(ph) * 1500, Math.sin(ph) * Math.sin(th) * 1500], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

function moonSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,253,240,1)'); grd.addColorStop(0.42, 'rgba(240,238,225,1)');
  grd.addColorStop(0.5, 'rgba(200,210,230,0.25)'); grd.addColorStop(1, 'rgba(160,180,220,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(180,180,170,0.35)';
  for (const [x, y, r] of [[52, 50, 8], [74, 70, 11], [60, 78, 5], [80, 48, 6]]) { g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, fog: false, depthWrite: false, opacity: 0 }));
  s.scale.setScalar(70);
  return s;
}

function rainSystem() {
  const n = 5000, BOX = new THREE.Vector3(46, 28, 46);
  const off = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = Math.random() * BOX.x, y = Math.random() * BOX.y, z = Math.random() * BOX.z;
    off.set([x, y, z, x, y, z], i * 6);
    end[i * 2] = 0; end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(off, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uAmount: { value: 0 }, uLight: { value: 1 } },
    vertexShader: `
      uniform float uTime; uniform vec3 uCam; uniform vec3 uBox;
      attribute float aEnd; varying float vEnd;
      void main() {
        vec3 vel = vec3(1.8, -17.0, 0.6);
        vec3 p = position + vel * uTime;
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;     // Kasten folgt der Kamera
        p -= vel * 0.032 * aEnd;                                      // Strichlaenge (Bewegungsunschaerfe)
        vEnd = aEnd;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uAmount; uniform float uLight; varying float vEnd;
      void main() { gl_FragColor = vec4(vec3(0.72, 0.76, 0.82) * (0.35 + 0.65 * uLight), uAmount * 0.42 * (1.0 - vEnd * 0.6)); }`,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  return lines;
}

export class WeatherSystem {
  constructor({ scene, camera, world, renderer, low }) {
    Object.assign(this, { scene, camera, world, renderer, low });
    this.state = { hour: C.START_HOUR, cur: 'clear', prev: 'clear', blend: 1 };
    this.shown = { hour: C.START_HOUR };
    this.stars = starField(); scene.add(this.stars);
    this.moon = moonSprite(); scene.add(this.moon);
    this.rain = rainSystem(); scene.add(this.rain);
    this.flash = 0; this.nextBolt = 8; this.thunderAt = -1;
    // Taschenlampe: immer vorhanden (Licht dazuschalten wuerde alle Shader neu bauen)
    this.torch = new THREE.SpotLight(0xfff2d6, 0, 48, 0.46, 0.45, 1.4);
    this.torch.position.set(0.15, -0.1, 0);
    camera.add(this.torch);
    camera.add(this.torch.target);
    this.torch.target.position.set(0, -0.6, -10);
    this.torchOn = false;
    this.sunDir = new THREE.Vector3();
    this.info = { night: 0, weather: 'clear', rain: 0 };
  }

  setState(env) {
    if (!env) return;
    const [hour, ci, pi, blend] = env;
    this.state = { hour, cur: C.WEATHERS[ci] || 'clear', prev: C.WEATHERS[pi] || 'clear', blend };
  }

  toggleTorch() { this.torchOn = !this.torchOn; return this.torchOn; }

  update(dt, t) {
    const st = this.state;
    // Uhrzeit weich nachfuehren (Mitternacht beachten)
    let dh = st.hour - this.shown.hour; if (dh < -12) dh += 24; if (dh > 12) dh -= 24;
    this.shown.hour = (this.shown.hour + dh * Math.min(1, dt * 2) + 24) % 24;
    const hour = this.shown.hour;
    const A = PRESET[st.prev] || PRESET.clear, B = PRESET[st.cur] || PRESET.clear, k = st.blend;
    const p = {}; for (const key of Object.keys(A)) p[key] = lerp(A[key], B[key], k);

    // ---- Sonne / Mond
    const e = C.sunElevation(hour);                                       // Sonnenhoehe -1..1
    const az = (((hour - 5 + 24) % 24) / 24) * Math.PI * 2 + 0.9;
    const el = e * THREE.MathUtils.degToRad(68);
    this.sunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
    const day = THREE.MathUtils.clamp((e + 0.06) / 0.32, 0, 1);
    const night = C.nightFactor(hour);
    const golden = THREE.MathUtils.clamp(1 - Math.abs(e) * 4, 0, 1) * day;   // Morgen-/Abendrot
    const W = this.world;
    const lightDir = e > -0.02 ? this.sunDir : this.sunDir.clone().negate();
    W.sunDir.copy(lightDir);
    const sunCol = new THREE.Color(1, 0.94, 0.86).lerp(new THREE.Color(1, 0.55, 0.28), golden);
    const moonCol = new THREE.Color(0.55, 0.65, 0.95);
    W.sun.color.copy(e > -0.02 ? sunCol : moonCol);
    W.sun.intensity = e > -0.02 ? 2.7 * day * (0.25 + 0.75 * p.light) : 0.7 * night * (0.4 + 0.6 * p.light);
    W.hemi.intensity = 0.75 * (0.12 + 0.88 * day) * (0.55 + 0.45 * p.light) + 0.32 * night;
    W.hemi.color.setRGB(lerp(0.15, 0.74, day), lerp(0.2, 0.84, day), lerp(0.35, 0.94, day));
    W.hemi.groundColor.setRGB(lerp(0.05, 0.29, day), lerp(0.06, 0.35, day), lerp(0.08, 0.2, day));
    this.scene.environmentIntensity = 0.12 * (0.06 + 0.94 * day) * (0.5 + 0.5 * p.light);

    // ---- Himmel + Wolken
    const sky = W.sky?.material?.uniforms;
    if (sky) {
      sky.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
      if (sky.cloudCoverage) sky.cloudCoverage.value = p.cloud;
      if (sky.uSkyGain) sky.uSkyGain.value = 0.5 * p.gain * (1 + this.flash * 3);
      if (sky.uSkyFog) { sky.uSkyFog.value = p.skyFog; sky.uFogCol.value.copy(this.scene.fog?.color || sky.uFogCol.value); }
    }
    this.stars.material.opacity = night * (1 - p.cloud * 0.95);
    this.stars.position.copy(this.camera.position);
    this.moon.material.opacity = night * (1 - p.cloud * 0.8);
    this.moon.position.copy(this.camera.position).addScaledVector(this.sunDir, -900);

    // ---- Nebel / Dunst
    const fog = this.scene.fog;
    if (fog && fog.isFogExp2) {
      fog.density = p.fog * (1 + night * 0.4);
      const dayFog = new THREE.Color(0.66, 0.75, 0.83).lerp(new THREE.Color(0.62, 0.64, 0.66), p.grey).lerp(new THREE.Color(0.95, 0.62, 0.42), golden * 0.45 * (1 - p.grey));
      fog.color.copy(dayFog.lerp(new THREE.Color(0.035, 0.05, 0.085), night));
    }

    // ---- Meer
    const wu = W.water?.material?.uniforms;
    if (wu?.uSun) {
      wu.uSun.value.copy(lightDir);
      wu.uZenith.value.setRGB(lerp(0.02, 0.23, day), lerp(0.04, 0.43, day), lerp(0.08, 0.72, day)).lerp(new THREE.Color(0.35, 0.38, 0.42), p.grey * day);
      wu.uHorizon.value.copy(this.scene.fog?.color || new THREE.Color(0.7, 0.8, 0.86));
      if (wu.uSpec) wu.uSpec.value = (day * p.light + night * 0.25) * (1 - p.rain * 0.6);
    }

    // ---- nasser Boden, Regen, Blitze
    envUniforms.uWet.value += (p.wet - envUniforms.uWet.value) * Math.min(1, dt * 0.3);
    const ru = this.rain.material.uniforms;
    ru.uTime.value = t; ru.uCam.value.copy(this.camera.position); ru.uAmount.value = p.rain; ru.uLight.value = 0.3 + 0.7 * day;
    this.rain.visible = p.rain > 0.02;
    this.flash = Math.max(0, this.flash - dt * 7);
    if (p.rain > 0.6) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 7 + Math.random() * 16;
        this.flash = 1;
        this.thunderAt = t + 0.8 + Math.random() * 2.5;
      }
    }
    if (this.flash > 0) W.hemi.intensity += this.flash * 2.5;
    if (this.thunderAt > 0 && t >= this.thunderAt) { this.thunderAt = -1; audio.thunder?.(); }

    // ---- Fenster leuchten nachts, Taschenlampe
    W.setWindowGlow?.(night);
    this.torch.intensity = this.torchOn ? 45 : 0;

    this.info = { night, day, weather: p.rain > 0.5 ? 'rain' : st.cur, rain: p.rain, hour };
    return this.info;
  }
}

/** "14:35" */
export function clockText(hour) {
  const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
