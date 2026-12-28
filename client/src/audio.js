// Ton: Effekte ueber Web Audio (leiser je weiter weg), Musik als Endlosschleife.
const BASE = import.meta.env.BASE_URL;
const NAMES = ['boss', 'countdown', 'crawl', 'empty', 'enemy_shot', 'explosion', 'gameover', 'headshot', 'hit',
  'hurt', 'kill', 'land', 'pickup_ammo', 'pickup_health', 'reload', 'shot_rifle', 'shot_rocket', 'shot_shotgun',
  'shot_smg', 'shot_sniper', 'step1', 'step2', 'step3', 'step4', 'switch', 'ui_click', 'wave_clear', 'wave_start', 'win'];

let ctx = null, master = null;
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
    master.connect(ctx.destination);
    await Promise.all(NAMES.map(async (n) => {
      try {
        const res = await fetch(`${BASE}sounds/${n}.wav`);
        buffers[n] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch { /* Ton fehlt -> still */ }
    }));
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
