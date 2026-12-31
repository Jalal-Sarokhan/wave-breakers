// Ton: Effekte ueber Web Audio (leiser je weiter weg), Musik als Endlosschleife.
import BARKS from './barks.json';
const BASE = import.meta.env.BASE_URL;
// Soldaten-Rufe (tools/gen_voices.py, Stimme "Thorsten" CC0): sounds/voice/<art>_<n>.mp3
const VOICE_FILES = Object.entries(BARKS).flatMap(([k, d]) => d.lines.map((_, i) => `${k}_${i}`));
const NAMES = ['boss', 'countdown', 'crawl', 'empty', 'enemy_shot', 'explosion', 'gameover', 'headshot', 'hit',
  'hurt', 'kill', 'land', 'pickup_ammo', 'pickup_health', 'reload', 'shot_rifle', 'shot_rocket', 'shot_shotgun',
  'shot_smg', 'shot_sniper', 'step1', 'step2', 'step3', 'step4', 'switch', 'ui_click', 'wave_clear', 'wave_start', 'win'];

let ctx = null, master = null, muffle = null;
const buffers = {};
const load = (k, v) => { try { return localStorage.getItem(k) ?? v; } catch { return v; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };

export const audio = {
  enabled: load('wb_sound', '1') === '1',
  musicEnabled: load('wb_music', '1') === '1',
  music: { name: null, el: null },
  listener: { x: 0, y: 0, z: 0 },

  async init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.8;
    // Tiefpass fuer "unter Wasser" (normal offen)
    muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000;
    master.connect(muffle).connect(ctx.destination);
    await Promise.all(NAMES.map(async (n) => {
      try {
        const res = await fetch(`${BASE}sounds/${n}.wav`);
        buffers[n] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch { /* Ton fehlt -> still */ }
    }));
    this.startAmbient();
    // Rufe im Hintergrund nachladen (nicht noetig fuer den Spielstart)
    for (const n of VOICE_FILES) {
      fetch(`${BASE}sounds/voice/${n}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))
        .then((buf) => { buffers[`v:${n}`] = buf; }).catch(() => {});
    }
  },

  hasVoice(name) { return !!buffers[`v:${name}`]; },
  /**
   * Ruf eines Soldaten: kommt aus seiner Richtung (pan -1 links .. 1 rechts), leiser mit der Entfernung,
   * rate = Stimmlage je Soldat. Weit weg etwas dumpfer (Hoehen gehen in der Luft verloren).
   */
  playVoice(name, { volume = 1, pan = 0, rate = 1, far = 0 } = {}) {
    const buf = buffers[`v:${name}`];
    if (!this.enabled || !ctx || !buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000 - 6500 * Math.min(1, far);
    const g = ctx.createGain(); g.gain.value = volume;
    let node = src.connect(lp).connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node = node.connect(p); }
    node.connect(master);
    src.start();
    return true;
  },

  setMuffle(on) {
    if (!muffle || this._muffled === on) return;
    this._muffled = on;
    muffle.frequency.setTargetAtTime(on ? 450 : 20000, ctx.currentTime, 0.08);
  },

  play(name, volume = 1, pitchVar = 0.06) {
    if (!this.enabled || !ctx || !buffers[name]) return;
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchVar;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(master);
    src.start();
  },

  playAt(name, x, y, z, { maxDist = 70, volume = 1 } = {}) {
    const L = this.listener;
    const d = Math.hypot(x - L.x, y - L.y, z - L.z);
    if (d > maxDist) return;
    const k = 1 - d / maxDist;
    this.play(name, volume * k * k, 0.08);
  },

  // ---------------- Umgebungsgeraeusche: Wind, Brandung, Voegel (synthetisch, keine Dateien)
  startAmbient() {
    if (!ctx || this.amb) return;
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.985 * b + (Math.random() * 2 - 1) * 0.15; d[i] = b; }   // "braunes" Rauschen
    const src = (lp, bp) => {
      const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = bp ? 'bandpass' : 'lowpass'; f.frequency.value = lp; f.Q.value = bp ? 0.6 : 0.7;
      const g = ctx.createGain(); g.gain.value = 0;
      s.connect(f).connect(g).connect(master); s.start(Math.random());
      return { s, f, g };
    };
    this.amb = { wind: src(420, false), sea: src(650, true), rain: src(2600, true), birdT: 2, cricketT: 1 };
  },

  /** shore: 0..1 Naehe zur Kueste, land: auf der Insel, inside: in Gebaeuden (gedaempft). */
  updateAmbient(dt, { shore = 0, land = 1, inside = false, height = 0, rain = 0, night = 0 } = {}) {
    if (!ctx || !this.amb) return;
    const t = ctx.currentTime, on = this.enabled ? 1 : 0, damp = inside ? 0.35 : 1;
    const gust = 0.6 + 0.4 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1.3);
    this.amb.wind.g.gain.setTargetAtTime(on * damp * (0.05 + gust * 0.06 + Math.min(0.08, height * 0.002)), t, 0.4);
    this.amb.wind.f.frequency.setTargetAtTime(300 + gust * 380, t, 0.5);
    const surf = 0.55 + 0.45 * Math.sin(t * 0.55) ** 2;                    // Wellen rollen an und ziehen zurueck
    this.amb.sea.g.gain.setTargetAtTime(on * damp * (0.012 + shore * 0.13 * surf), t, 0.3);
    // Regen prasselt (drinnen auf dem Dach leiser)
    this.amb.rain.g.gain.setTargetAtTime(on * rain * (inside ? 0.05 : 0.11), t, 0.6);
    // Voegel zwitschern tagsueber, nachts zirpen Grillen (nicht bei Regen)
    this.amb.birdT -= dt;
    if (this.amb.birdT <= 0) {
      this.amb.birdT = 2.5 + Math.random() * 6;
      if (on && land > 0.5 && !inside && night < 0.5 && rain < 0.3) this.chirp();
    }
    this.amb.cricketT -= dt;
    if (this.amb.cricketT <= 0) {
      this.amb.cricketT = 0.6 + Math.random() * 1.4;
      if (on && land > 0.5 && night > 0.5 && rain < 0.3) this.cricket(inside ? 0.3 : 1);
    }
  },

  cricket(vol = 1) {
    const t0 = ctx.currentTime, f = 4300 + Math.random() * 600;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t0 + i * 0.07;
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.006 * vol, s + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.05);
      o.connect(g).connect(master); o.start(s); o.stop(s + 0.06);
    }
  },

  /** Donner: tiefes, langes Grollen. */
  thunder() {
    if (!ctx || !this.enabled) return;
    const len = 3.5, buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = 0.995 * b + (Math.random() * 2 - 1) * 0.08; d[i] = b; }
    const s = ctx.createBufferSource(); s.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    const g = ctx.createGain(), t = ctx.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(master); s.start();
  },

  chirp() {
    const t0 = ctx.currentTime, n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1800;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(master); }
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      const s = t0 + i * (0.09 + Math.random() * 0.06);
      o.type = 'sine';
      o.frequency.setValueAtTime(base, s);
      o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), s + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, s + 0.08);
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.025, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.09);
      o.connect(g).connect(pan || master);
      o.start(s); o.stop(s + 0.1);
    }
  },

  setMusic(name, fade = 1.2) {
    if (this.music.name === name) return;
    const old = this.music.el;
    if (old) fadeTo(old, 0, fade, () => old.pause());
    this.music = { name, el: null };
    if (!name) return;
    const el = new Audio(`${BASE}sounds/${name}.mp3`);
    el.loop = true;
    el.volume = 0;
    this.music.el = el;
    if (this.musicEnabled) {
      el.play().catch(() => {});
      fadeTo(el, 0.35, fade);
    }
  },

  toggle() {
    this.enabled = !this.enabled;
    save('wb_sound', this.enabled ? '1' : '0');
    return this.enabled;
  },

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    save('wb_music', this.musicEnabled ? '1' : '0');
    const el = this.music.el;
    if (el) {
      if (this.musicEnabled) { el.play().catch(() => {}); fadeTo(el, 0.35, 0.5); }
      else fadeTo(el, 0, 0.4, () => el.pause());
    }
    return this.musicEnabled;
  },
};

function fadeTo(el, target, dur, done) {
  const start = el.volume, t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / (dur * 1000));
    el.volume = start + (target - start) * k;
    if (k < 1) requestAnimationFrame(step); else done?.();
  };
  step();
}
