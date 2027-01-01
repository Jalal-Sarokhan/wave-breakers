// Wave Breakers - Client: Menues, Netzwerk, Spielschleife.
import * as THREE from 'three';
import * as C from '../../shared/config.js';
import { goalIcon } from './icons.js';
import { Voice } from './voice.js';
import BARKS_DEF from './barks.json';
import { buildLayout, heightAt, groundAt, resolveCircle, rayWorld, zoneOf } from '../../shared/world.js';
import { createRenderer, buildWorld } from './scene.js';
import { makeSoldier, makeHpBar, makeNameTag } from './models.js';
import { loadAssets, assets } from './assets.js';
import { makeRealSoldier } from './soldier.js';
import { FirstPersonArms, makeSyringe } from './fparms.js';
import { makeGun } from './guns.js';
import { VehicleView, driveStep, boatStep, Engine, updateVehicleFx } from './vehicles.js';
import { Breakables } from './breakables.js';
import { Grenades } from './grenades.js';
import { shatterGlass, resetGlass, glassIntact } from './buildings.js';
import { breakablesNear } from '../../shared/world.js';
import { WeatherSystem, clockText } from './weather.js';
import { initEffects, updateEffects, tracer, explosion, particles, rocket, clearBulletHoles } from './effects.js';
import { LocalPlayer } from './player.js';
import { Weapons } from './weapons.js';
import { HUD, esc, hex } from './hud.js';
import { audio } from './audio.js';
import { Net } from './net.js';
import { TouchControls, isTouchDevice } from './touch.js';
import { getQuality, setQualityChoice, TIERS } from './quality.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* egal */ } },
};

// ================================================================ Grundgeruest
const layout = buildLayout(C.WORLD_SEED);
const touchMode = isTouchDevice();
if (touchMode) document.body.classList.add('touch');
const Q = getQuality(touchMode);   // Grafikstufe (Handy: nach Grafikchip oder Pause-Menue)
const renderer = createRenderer($('game'), touchMode, Q);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(C.FOV_NORMAL, window.innerWidth / window.innerHeight, 0.06, 2000);
scene.add(camera);
// ---- echte Modelle laden (mit Fortschrittsanzeige), sonst einfache Ersatz-Grafik
const bootText = $('loading').querySelector('h2');
$('menu').classList.add('hidden');
$('loading').classList.remove('hidden');
let realAssets = null;
try {
  realAssets = await loadAssets((p) => { bootText.textContent = `Lade Insel … ${Math.round(p * 100)} %`; }, { low: touchMode, q: Q });
} catch (err) {
  console.warn('Modelle konnten nicht geladen werden, nutze einfache Grafik', err);
}
bootText.textContent = 'Verbinde …';
$('loading').classList.add('hidden');
$('menu').classList.remove('hidden');
const makeFigure = (o) => (realAssets ? makeRealSoldier(o) : makeSoldier(o));
const fpArms = new FirstPersonArms(scene);
const world = buildWorld(scene, layout, { low: touchMode, assets: realAssets, renderer, q: Q });
// ---- Fehlersuche auf dem Handy (ohne Entwicklerwerkzeuge): ?diag zeigt Grafikchip, Grenzen und
// alle Fehlermeldungen direkt im Bild
{
  const q = new URLSearchParams(location.search);
  if (q.has('diag')) {
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:50%;top:40px;transform:translateX(-50%);z-index:99999;max-width:90vw;max-height:60vh;overflow:auto;margin:0;padding:8px 10px;background:rgba(0,0,0,.82);color:#9f9;font:11px/1.35 monospace;white-space:pre-wrap;pointer-events:auto;border-radius:6px';
    document.body.appendChild(box);
    const lines = [];
    const add = (t) => { lines.push(String(t).slice(0, 600)); box.textContent = lines.join('\n'); };
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    add(`GPU: ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}`);
    add(`WebGL2: ${renderer.capabilities.isWebGL2 !== false} | precision: ${renderer.capabilities.precision} | maxTex: ${renderer.capabilities.maxTextures} | maxSize: ${renderer.capabilities.maxTextureSize}`);
    add(`Grafikstufe: ${Q.tier.toUpperCase()} (${Q.choice === 'auto' ? 'automatisch' : 'gewaehlt'}, erkannt: ${Q.detected})`);
    add(`Schatten: ${renderer.shadowMap.enabled ? (renderer.shadowMap.type === THREE.BasicShadowMap ? 'basic' : 'pcf') : 'aus'} | env: ${scene.environment ? 'an' : 'aus'} | Modelle: ${realAssets ? 'ja' : 'NEIN'}`);
    add(`Ext: float-linear=${!!gl.getExtension('OES_texture_float_linear')} half-float=${!!gl.getExtension('EXT_color_buffer_half_float')} float-cb=${!!gl.getExtension('EXT_color_buffer_float')}`);
    for (const k of ['error', 'warn']) {
      const orig = console[k].bind(console);
      console[k] = (...a) => { add(`[${k}] ${a.map((x) => (x && x.message) || x).join(' ')}`); orig(...a); };
    }
    window.addEventListener('error', (ev) => add(`[js] ${ev.message}`));
    renderer.debug.checkShaderErrors = true;
    const t = world.terrain || scene.getObjectByName('terrain');
    setTimeout(() => {
      add(`Programme: ${renderer.info.programs?.length ?? '?'} | Texturen: ${renderer.info.memory.textures} | Geometrien: ${renderer.info.memory.geometries}`);
      const g = realAssets?.ground;
      if (g) add(`Bodentex: ${['grass', 'sand', 'rock', 'cliff', 'snow'].map((n) => `${n}=${g[n]?.image ? g[n].image.width + 'px' : 'FEHLT'}`).join(' ')}`);
      if (t) add(`Gelaende: sichtbar=${t.visible} material=${t.material?.type}`);
    }, 4000);
  }
}
const weather = new WeatherSystem({ scene, camera, world, renderer, low: touchMode });
const breakables = new Breakables(scene, layout, world.breakRefs);
// Unterwasser: blaugruene Toenung
const uwOverlay = document.createElement('div');
uwOverlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 30%, rgba(30,110,120,0.35), rgba(5,35,50,0.75));display:none;z-index:2';
document.body.appendChild(uwOverlay);
initEffects(scene);
const hud = new HUD();
const net = new Net();

const game = {
  camera, scene, layout, hud, net,
  myId: null, room: null, state: 'MENU',     // MENU | LOBBY | PLAYING
  enemies: new Map(), dying: [], remotes: new Map(), pickups: new Map(),
  me: { hp: 100, downed: false, dead: false, revive: 0, score: 0, kills: 0, combo: 0, downedT: 0 },
  wave: 0, left: 0, teamScore: 0, boss: null, playersInfo: [],
  firing: false, aiming: false, showScores: false, chatting: false,
};
const player = new LocalPlayer(camera, layout);
// durchs Fenster steigen zerbricht die Scheibe
player.onVault = (w) => { if (glassIntact(w.id)) { shatterGlass(w.id); net.emit('glass', { w: w.id }); } };
game.player = player;
const weapons = new Weapons(game);
const grenades = new Grenades(game, scene);
game.weapons = weapons;
game.grenades = grenades;
game.fpArms = fpArms;
game.weather = weather;
game.vehicles = new Map();      // id -> VehicleView
game.myVeh = null;              // { id, seat } wenn ich im Jeep sitze
const drive = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, steer: 0 };
const engine = new Engine();
// Scheinwerfer fuer das eigene Fahrzeug (immer vorhanden -> keine Shader-Neuuebersetzung)
const headLight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.48, 0.5, 1.2);
scene.add(headLight, headLight.target);
game.drive = drive;
let exitGuard = 0;
let driveInput = { throttle: 0, steer: 0, handbrake: false };

// Handy-Steuerung (nur auf Touch-Geraeten sichtbar)
const touch = new TouchControls({
  look(dx, dy) {
    if (!inputActive() || game.state !== 'PLAYING') return;
    const k = weapons.scoped ? 0.3 : 1 - weapons.aim * 0.4;
    player.onMouse(dx * k, dy * k);
  },
  fire(down) {
    if (game.nadeMode) { game.firing = false; if (inputActive() || !down) nadeFire(down); return; }
    game.firing = down;
    if (down && inputActive() && canAct()) weapons.tryShoot();
  },
  aim(on) { game.aiming = on; },
  reload() { if (canAct()) weapons.reload(); },
  jump() { if (canAct()) player.jump(); },
  crouch() { if (canAct()) player.toggleStance('crouch'); },
  prone() { if (canAct()) player.toggleStance('prone'); },
  // GRAN / RAUCH antippen = Granate in die Hand nehmen (geworfen wird mit FEUER: halten = zielen, loslassen = werfen)
  grenadeDown(kind) { cancelMed(); selectNade(kind); },
  grenadeUp() {},
  drop() { dropWeapon(); },
  weapon() { cancelMed(); game.nadeMode = null; weapons.cycle(1); },
  vehicle() { toggleVehicle(); },
  seat() { switchSeat(); },
  torch() { toggleTorch(); },
  nvg() { toggleNvg(); },
  chat() { if (!game.chatting) openChat(); },
  med() { startMed(); },
  talk(on) { voice.setPtt(on); },
  talkUp() { if (voice.micState !== 'on') voice.askMic(true); },
  ping() { placePing(); },
  map() { toggleRadar(); },
  menu() {
    game.touchPaused = true;
    game.firing = false;
    touch.releaseAll();
    showScreen('click-to-play');
  },
});
player.stick = touch.stick;
if (new URLSearchParams(location.search).has('debug')) { window.wb = game; game.net = net; game.audio = audio; game.startMed = () => startMed(); game.touchCtl = () => touch; game.THREE = THREE; game.heightAt = heightAt; }

// Groesse an das Fenster anpassen. Auf Handys (v. a. iOS Safari) kommt das
// resize-Event beim Drehen ins Querformat oft mit veralteten Massen an ->
// die Szene fuellte nur einen Teil des Bildschirms. Deshalb zusaetzlich
// jedes Bild pruefen, ob die Groesse noch stimmt.
let fitW = 0, fitH = 0;
function fitRenderer() {
  const vv = window.visualViewport;
  const w = Math.round(Math.max(document.documentElement.clientWidth, window.innerWidth, vv ? vv.width : 0));
  const h = Math.round(Math.max(document.documentElement.clientHeight, window.innerHeight, vv ? vv.height : 0));
  if (w === fitW && h === fitH) return;
  fitW = w; fitH = h;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', fitRenderer);
window.addEventListener('orientationchange', () => setTimeout(fitRenderer, 250));
window.visualViewport?.addEventListener('resize', fitRenderer);
fitRenderer();

// Menue-Kamera kreist ueber der Insel
let menuAngle = 0;

// ================================================================ Menue / Lobby
const nameInput = $('name-input');
nameInput.value = store.get('wb_name', '');
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('code-input').value = urlRoom.toUpperCase().slice(0, 4);
$('highscore-label').textContent = `Team-Highscore: ${store.get('wb_highscore', '0')}`;

function showScreen(id) {
  for (const s of ['menu', 'lobby', 'click-to-play', 'loading']) $(s).classList.toggle('hidden', s !== id);
  if (game.state === 'PLAYING') {
    // Allein im Raum haelt das Pause-Menue das Spiel wirklich an; mit Mitspielern laeuft es weiter
    const paused = id === 'click-to-play';
    if (paused !== game.pauseSent) { game.pauseSent = paused; net.emit('pause', paused); }
    $('pause-note').textContent = game.playersInfo.length <= 1
      ? 'Spiel angehalten – du bist allein im Raum.' : 'Das Spiel läuft weiter, deine Mitspieler kämpfen!';
    $('pause-map').classList.toggle('hidden', !missionUI.info);
    if (paused && missionUI.info) drawMissionMap($('pause-map'), missionUI.info, true);
    if (paused) updateVoiceMenu();
  }
}

function playerName() {
  const n = nameInput.value.trim() || 'Spieler';
  store.set('wb_name', n);
  return n;
}

async function firstGesture() {
  audio.init();       // Sounds laden im Hintergrund
  if (game.state !== 'PLAYING') audio.setMusic('music_menu');
}

$('btn-create').onclick = async () => {
  await firstGesture();
  audio.play('ui_click', 0.6);
  showScreen('loading');
  net.emit('create', { name: playerName() }, (res) => {
    if (!res.ok) { showScreen('menu'); return ($('menu-error').textContent = res.error); }
    enterLobby(res);
  });
};
const doJoin = async () => {
  await firstGesture();
  audio.play('ui_click', 0.6);
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length !== 4) return ($('menu-error').textContent = 'Bitte den 4-stelligen Raum-Code eingeben.');
  showScreen('loading');
  net.emit('join', { code, name: playerName() }, (res) => {
    if (!res.ok) { showScreen('menu'); return ($('menu-error').textContent = res.error); }
    enterLobby(res);
    if (res.state === 'PLAYING') startPlaying();
  });
};
$('btn-join').onclick = doJoin;
$('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });

function enterLobby(res) {
  game.myId = res.id;
  $('menu-error').textContent = '';
  if (game.room) renderLobby(game.room);
  history.replaceState(null, '', `?room=${res.code}`);
  if (game.state !== 'PLAYING') { game.state = 'LOBBY'; showScreen('lobby'); }
  else showScreen(null);
}

$('btn-copy').onclick = () => {
  const url = `${location.origin}${location.pathname}?room=${game.room?.code}`;
  navigator.clipboard?.writeText(url).then(() => ($('btn-copy').textContent = 'Link kopiert!'),
    () => ($('btn-copy').textContent = url));
  setTimeout(() => ($('btn-copy').textContent = 'Einladungslink kopieren'), 2000);
};
$('btn-start').onclick = () => { audio.play('ui_click', 0.6); net.emit('start'); };
const leaveRoom = () => {
  game.levelSent = false;
  net.emit('leave');
  exitPlaying();
  game.room = null;
  game.state = 'MENU';
  history.replaceState(null, '', location.pathname);
  $('results').classList.add('hidden');
  showScreen('menu');
  audio.setMusic('music_menu');
};
$('btn-lobby-leave').onclick = leaveRoom;
$('btn-leave').onclick = leaveRoom;
$('btn-resume').onclick = () => lockPointer();
// Handy: Tasten frei anordnen (Pause bleibt, danach zurueck ins Pause-Menue)
$('btn-layout').onclick = () => { $('click-to-play').classList.add('hidden'); touch.startEdit(() => $('click-to-play').classList.remove('hidden')); };
const updateSoundButtons = () => {
  $('btn-sound').textContent = `TON: ${audio.enabled ? 'AN' : 'AUS'}`;
  $('btn-music').textContent = `MUSIK: ${audio.musicEnabled ? 'AN' : 'AUS'}`;
};
$('btn-sound').onclick = () => { audio.toggle(); updateSoundButtons(); };
$('btn-music').onclick = () => { audio.toggleMusic(); updateSoundButtons(); };
updateSoundButtons();
// Maus-/Wisch-Empfindlichkeit (wird gespeichert)
const setSensitivity = (v) => {
  v = Math.min(2.5, Math.max(0.3, Number(v) || 1));
  player.sensitivity = v;
  $('sens-input').value = String(v);
  $('sens-val').textContent = v.toFixed(1);
  store.set('wb_sens', String(v));
};
$('sens-input').oninput = (e) => setSensitivity(e.target.value);
// Grafikstufe (nur Handy): AUTO -> HOCH -> MITTEL -> NIEDRIG; gilt nach Neuladen der Seite
{
  const btn = $('btn-grafik'), note = $('grafik-note');
  const NAMES = { auto: 'AUTO', hoch: 'HOCH', mittel: 'MITTEL', niedrig: 'NIEDRIG' };
  let choice = Q.choice;
  const show = () => {
    btn.textContent = `GRAFIK: ${NAMES[choice]}${choice === 'auto' ? ` (${NAMES[Q.detected]})` : ''}`;
    const next = choice === 'auto' ? Q.detected : choice;
    note.textContent = next !== Q.tier ? 'Wird nach Neuladen der Seite aktiv.' : 'HOCH = schöner, NIEDRIG = flüssiger.';
  };
  btn.onclick = () => { choice = TIERS[(TIERS.indexOf(choice) + 1) % TIERS.length]; setQualityChoice(choice); show(); };
  show();
}
setSensitivity(store.get('wb_sens', '1'));

function renderLobby(r) {
  $('lobby-code').textContent = r.code;
  $('pause-code').textContent = r.code;
  const isHost = r.host === game.myId;
  $('lobby-players').innerHTML = r.players.map((p) =>
    `<div class="lp"><i style="background:${hex(p.color)}"></i>${esc(p.name)}${p.id === game.myId ? ' (du)' : ''}` +
    `${p.id === r.host ? '<span class="host">HOST</span>' : ''}</div>`).join('') +
    `<p class="muted tiny">${r.players.length} / ${C.MAX_PLAYERS} Spieler</p>`;
  $('diff-buttons').innerHTML = Object.keys(C.DIFFICULTIES).map((d) =>
    `<button data-d="${d}" class="${d === r.difficulty ? 'sel' : ''}" ${isHost ? '' : 'disabled'}>${d}</button>`).join('');
  $('diff-buttons').querySelectorAll('button').forEach((b) => (b.onclick = () => net.emit('difficulty', b.dataset.d)));
  $('btn-start').classList.toggle('hidden', !isHost);
  $('btn-start').textContent = r.level ? `MISSION ${r.level} STARTEN – ${r.mission}` : 'SPIEL STARTEN';
  // Fortschritt (im Browser gespeichert): freigeschaltete Missionen waehlbar, beim ersten Mal die naechste
  const unlocked = Math.max(1, Math.min(C.MISSIONS.length, Number(store.get('wb_unlocked', '1')) || 1));
  if (isHost && !game.levelSent && !new URLSearchParams(location.search).has('mission') && r.level !== Math.min(unlocked, Number(store.get('wb_next', '1')) || 1)) {
    game.levelSent = true; net.emit('level', Math.min(unlocked, Number(store.get('wb_next', '1')) || 1));
  }
  $('mission-row').innerHTML = C.MISSIONS.map((m, i) => `<button data-l="${i + 1}" title="${esc(m.title)}" class="${i + 1 === r.level ? 'sel' : ''}" ${isHost && i < unlocked ? '' : 'disabled'}>${i + 1}</button>`).join('');
  $('mission-row').querySelectorAll('button').forEach((b) => (b.onclick = () => { audio.play('ui_click', 0.5); net.emit('level', Number(b.dataset.l)); store.set('wb_next', b.dataset.l); }));
  $('lobby-wait').classList.toggle('hidden', isHost);
}

function showResults(f) {
  if (f.result === 'WIN') {
    store.set('wb_unlocked', String(Math.max(Number(store.get('wb_unlocked', '1')) || 1, f.campaign ? C.MISSIONS.length : f.nextLevel)));
    store.set('wb_next', String(f.nextLevel));
  }
  const win = f.result === 'WIN';
  const best = Math.max(Number(store.get('wb_highscore', '0')), f.score);
  store.set('wb_highscore', String(best));
  $('highscore-label').textContent = `Team-Highscore: ${best}`;
  const rows = f.stats.sort((a, b) => b.score - a.score).map((s) =>
    `<tr><td style="color:${hex(s.color)}">${esc(s.name)}</td><td>${s.score}</td><td>${s.kills}</td><td>${s.headshots}</td>` +
    `<td>${s.acc}%</td><td>${s.revives}</td></tr>`).join('');
  const r = $('results');
  r.innerHTML = `<h2 class="${win ? 'win' : 'lose'}">${win ? (f.campaign ? 'INSEL BEFREIT!' : 'MISSION ERFÜLLT') : f.reason === 'time' ? 'ZEIT ABGELAUFEN' : 'MISSION GESCHEITERT'}</h2>` +
    `<p class="muted tiny">Mission ${f.level}: ${esc(f.title || '')} · ${f.difficulty} · ${Math.floor(f.time / 60)}:${String(f.time % 60).padStart(2, '0')} min · ` +
    `Team-Score <b style="color:var(--accent)">${f.score}</b>${f.score >= best && f.score > 0 ? ' · NEUER REKORD!' : ''}</p>` +
    (win ? `<p class="${f.stealth ? 'win' : 'muted'} tiny">${f.stealth ? '★ UNENTDECKT – doppelter Missionsbonus' : 'Alarm ausgelöst'} · Bonus +${f.bonus}</p>` : '') +
    `<table><tr><th>Spieler</th><th>Punkte</th><th>Kills</th><th>Kopf</th><th>Treffer</th><th>Rettungen</th></tr>${rows}</table>` +
    (!win && game.lastDown ? `<p class="muted tiny">Zuletzt erwischt von: <b>${esc(game.lastDown)}</b></p>` : '') +
    `<p class="muted tiny">${win ? (f.campaign ? 'Alle 10 Missionen geschafft! Die Kampagne beginnt von vorn.' : `Nächste Mission: <b>${esc(f.next || '')}</b>`) : (f.reason === 'time' ? 'Ihr wart zu langsam – nehmt einen Jeep oder ein Boot, dann geht es schneller.' : 'Versucht es noch einmal – vielleicht leiser?')}</p>` +
    (win && f.campaign ? `<p class="credit">developed by Hüseyin</p>` : '');
  r.classList.remove('hidden');
}

// ================================================================ Netzwerk-Ereignisse
net.on('disconnect', () => {
  if (game.state !== 'MENU') {
    game.room = null;
    history.replaceState(null, '', location.pathname);
    $('results').classList.add('hidden');
    exitPlaying();
    game.state = 'MENU';
    showScreen('menu');
    $('menu-error').textContent = 'Verbindung zum Host verloren (hat er das Spiel geschlossen?).';
  }
});

net.on('room', (r) => {
  const prev = game.room;
  game.room = r;
  renderLobby(r);
  if (prev && game.state === 'PLAYING') {
    for (const p of r.players) if (!prev.players.some((q) => q.id === p.id)) hud.feed(`<span style="color:${hex(p.color)}">${esc(p.name)}</span> ist beigetreten`);
  }
});
net.on('left', ({ id, name }) => {
  removeRemote(id);
  if (game.state === 'PLAYING') hud.feed(`${esc(name)} hat den Raum verlassen`);
});
net.on('started', () => {
  clearBulletHoles();
  game.lastDown = '';
  $('results').classList.add('hidden');
  grenades.clear(); grenades.reset();
  resetNvg();
  startPlaying();
});
net.on('respawn', ({ x, y, z }) => {
  player.reset(x, y, z);
  weapons.reset();
  grenades.reset();
  resetNvg();
  weapons.buildGun();
  if (game.state === 'PLAYING' && game.me.dead) hud.banner('ZURÜCK IM KAMPF!', '#7ed957', 1.8);
});
// ================================================================ Missionen
const missionUI = game.missionUI = { info: null, m: null, goal: null, marker: null, beam: null, zone: null, item: null, itemKind: null, obj: null, objKind: null };
const briefing = document.createElement('div');
briefing.id = 'briefing';
briefing.className = 'overlay hidden';
document.body.appendChild(briefing);
function showBriefing(info) {
  briefing.innerHTML = `<div class="panel brief"><div class="brief-top"><div class="brief-text"><p class="muted tiny">MISSION ${info.level} / ${info.total}</p><h2>${esc(info.title)}</h2>` +
    `<p>${esc(info.text)}</p>${info.limit ? `<p class="tiny"><b>⏱ Zeitlimit: ${Math.floor(info.limit / 60)}:${String(info.limit % 60).padStart(2, '0')} Minuten</b></p>` : ''}<ol>${info.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` +
    `<canvas class="map" id="brief-map" width="256" height="256"></canvas></div>` +
    `<p class="muted tiny">Tipp: Geduckt und liegend seid ihr leise und schwer zu sehen. Wer entdeckt wird, löst Alarm aus – dann kommt Verstärkung.</p>` +
    `<button class="primary" id="brief-go">LOS GEHT'S</button></div>`;
  briefing.classList.remove('hidden');
  drawMissionMap(briefing.querySelector('#brief-map'), info);
  const close = () => { briefing.classList.add('hidden'); clearTimeout(briefing.timer); if (!touchMode && game.state === 'PLAYING') lockPointer(); };
  briefing.querySelector('#brief-go').onclick = close;
  briefing.timer = setTimeout(() => briefing.classList.add('hidden'), 25000);
}
// ---- Inselkarte (Briefing + Pause-Menue): Gelaende, Gebaeude, Landepunkt, Ziel, Abholzone, Spieler
let mapBase = null;
const MAP_E = C.ISLAND_RADIUS + 18;
function mapBaseImage() {
  if (mapBase) return mapBase;
  // 384 px (~1,5 m pro Pixel) -> auch im Radar (70 m Ausschnitt) noch scharf genug; mit Hoehenschattierung wie eine echte Karte
  const N = 384, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  const H = new Float32Array(N * N), cell = (2 * MAP_E) / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = heightAt(-MAP_E + (i + 0.5) * cell, -MAP_E + (j + 0.5) * cell);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const h = H[j * N + i];
    let r, gg, b;
    if (h < C.WATER_LEVEL) { const k = Math.max(0, Math.min(1, -h / 8)); r = 40 - 26 * k; gg = 110 - 50 * k; b = 132 - 34 * k; }
    else if (h < 0.7) { r = 204; gg = 190; b = 140; }
    else if (h < 9) { const k = h / 9; r = 82 + 40 * k; gg = 116 - 8 * k; b = 58; }
    else { const k = Math.min(1, (h - 9) / 25); r = 128 + 70 * k; gg = 104 + 80 * k; b = 76 + 110 * k; }
    if (h >= C.WATER_LEVEL) {
      // Licht von Nordwesten: Hang zur Sonne heller, abgewandt dunkler
      const hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
      const hu = H[Math.max(0, j - 1) * N + i], hd = H[Math.min(N - 1, j + 1) * N + i];
      const sh = Math.max(0.6, Math.min(1.35, 1 + ((hl - hr) + (hu - hd)) * 0.22));
      r *= sh; gg *= sh; b *= sh;
      // Hoehenlinien alle 5 m
      if (h > 1 && Math.floor(h / 5) !== Math.floor(hr / 5)) { r *= 0.82; gg *= 0.82; b *= 0.82; }
    } else if (h > C.WATER_LEVEL - 0.6) { r += 30; gg += 40; b += 40; }        // Brandung / Flachwasser
    const o = (j * N + i) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const s = N / (2 * MAP_E);
  for (const bd of layout.buildings) {
    if (bd.type === 'wall' || bd.type === 'sandbags') continue;
    g.save(); g.translate((bd.x + MAP_E) * s, (bd.z + MAP_E) * s); g.rotate(bd.rot);
    g.fillStyle = bd.type === 'tower' ? '#2a2a2a' : bd.type === 'bunker' ? '#4a4a44' : bd.type === 'shed' ? '#6a5a48' : '#7a4a3a';
    g.fillRect(-bd.hw * s, -bd.hd * s, bd.hw * 2 * s, bd.hd * 2 * s);
    g.restore();
  }
  mapBase = c;
  return c;
}
function drawMissionMap(cv, info, live = false) {
  const g = cv.getContext('2d'), N = cv.width, s = N / (2 * MAP_E);
  const P = (x, z) => [(x + MAP_E) * s, (z + MAP_E) * s];
  g.drawImage(mapBaseImage(), 0, 0, N, N);
  const mark = (x, z, color, label, shape = 'c') => {
    const [px, py] = P(x, z);
    g.fillStyle = color; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath();
    if (shape === 'd') { g.moveTo(px, py - 9); g.lineTo(px + 8, py); g.lineTo(px, py + 9); g.lineTo(px - 8, py); g.closePath(); }
    else g.arc(px, py, 7, 0, Math.PI * 2);
    g.fill(); g.stroke();
    g.font = 'bold 11px sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 3;
    const w = g.measureText(label).width, lx = px + 10 + w > N - 2 ? px - 10 - w : px + 10;   // am rechten Rand links daneben
    g.strokeText(label, lx, py + 4); g.fillText(label, lx, py + 4);
  };
  mark(info.insert[0], info.insert[1], '#5ab4ff', 'LANDEPUNKT');
  mark(info.extract[0], info.extract[1], '#5aff7a', 'ABHOLZONE');
  const goal = live && missionUI.goal && !missionUI.goal.extract ? [missionUI.goal.x, missionUI.goal.z] : info.target;
  mark(goal[0], goal[1], '#ffd23c', 'ZIEL', 'd');
  if (live) {
    for (const p of game.playersInfo) {
      if (p.dead) continue;
      const [px, py] = P(p.x, p.z);
      g.fillStyle = p.id === game.myId ? '#fff' : hex(p.color); g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.fill();
    }
    const [mx, my] = P(player.pos.x, player.pos.z);
    g.save(); g.translate(mx, my); g.rotate(-player.yaw); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke(); g.restore();
  }
}
const goldMat = new THREE.MeshStandardMaterial({ color: 0xffc935, metalness: 0.9, roughness: 0.25, emissive: 0x3a2a00 });
function makeMissionThing(kind) {
  const g = new THREE.Group();
  const box = (c, sx, sy, sz, x = 0, y = 0, z = 0, mat = null) => {
    const m = new THREE.Mesh(pickupGeo.box, mat || new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  if (kind === 'gold') {
    // offene Holzkiste mit Metallecken, randvoll mit Goldbarren (Deckel lehnt hinten dran)
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.85 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, metalness: 0.7, roughness: 0.45 });
    const W2 = 0.72, D2 = 0.46, H2 = 0.36, t = 0.035;
    box(0, W2, t, D2, 0, t / 2, 0, wood);                                         // Boden
    box(0, W2, H2, t, 0, H2 / 2, D2 / 2 - t / 2, wood); box(0, W2, H2, t, 0, H2 / 2, -D2 / 2 + t / 2, wood);
    box(0, t, H2, D2, W2 / 2 - t / 2, H2 / 2, 0, wood); box(0, t, H2, D2, -W2 / 2 + t / 2, H2 / 2, 0, wood);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0, 0.05, H2 + 0.01, 0.05, sx * (W2 / 2 - 0.02), H2 / 2, sz * (D2 / 2 - 0.02), iron);
    box(0, W2 + 0.01, 0.04, D2 + 0.01, 0, H2 * 0.55, 0, iron);                    // Eisenband rundherum
    const lid = box(0, W2, t, D2, 0, H2 + D2 / 2 - 0.02, -D2 / 2 - 0.05, wood);
    lid.rotation.x = -1.35;
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const b = box(0, 0.15, 0.06, 0.08, -0.24 + i * 0.16, H2 - 0.1 + r * 0.065, -0.12 + j * 0.12, goldMat);
      b.rotation.y = (i + j + r) % 2 ? 0.04 : -0.04;
    }
  }
  else if (kind === 'atom') {
    box(0xd8b020, 0.55, 0.36, 0.26, 0, 0.18); box(0x111111, 0.56, 0.06, 0.27, 0, 0.2);
    const t = new THREE.Mesh(new THREE.CircleGeometry(0.09, 3), new THREE.MeshBasicMaterial({ color: 0x111111 })); t.position.set(0, 0.25, 0.135); g.add(t);
  } else if (kind === 'intel') { box(0x4a2e1a, 0.46, 0.32, 0.1, 0, 0.16); box(0x222222, 0.12, 0.04, 0.03, 0, 0.35); }
  else if (kind === 'radio') {
    box(0x5a6066, 0.8, 0.6, 0.45, 0, 0.3); box(0x1a1a1a, 0.5, 0.2, 0.02, 0, 0.42, 0.23);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.6), new THREE.MeshStandardMaterial({ color: 0x222222 })); ant.position.set(0.3, 1.4, 0); g.add(ant);
  } else if (kind === 'warhead') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.4, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a4a32, metalness: 0.5 })); b.position.y = 0.4; g.add(b);
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 16).rotateZ(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2a2a })); c.position.set(0.95, 0.4, 0); g.add(c);
    box(0x5a5a5a, 0.3, 0.12, 0.7, -0.3, 0.06); box(0x5a5a5a, 0.3, 0.12, 0.7, 0.3, 0.06);
  } else if (kind === 'depot') { box(0x4d5a3a, 0.9, 0.6, 0.6, 0, 0.3); box(0x4d5a3a, 0.9, 0.6, 0.6, 0.05, 0.9, 0.02); box(0x6a5a3a, 0.7, 0.45, 1.1, 0.9, 0.22); box(0xb02020, 0.3, 0.3, 0.02, 0, 0.9, 0.32); }
  return g;
}
function clearMissionScene() {
  for (const k of ['marker', 'beam', 'zone', 'item', 'obj']) if (missionUI[k]) { scene.remove(missionUI[k]); missionUI[k] = null; }
  missionUI.itemKind = missionUI.objKind = null; missionUI.m = null; missionUI.goal = null; missionUI.extract = null;
}
function updateMissionScene(m) {
  missionUI.m = m;
  if (!m) return;
  const [step, kind, x, y, z, , carrier, , item, obj, , ex, ez] = m;
  // Keine Lichtsaeulen mehr: Das Ziel wird als Symbol der Sache auf dem Bildschirm und im Radar markiert
  // (Goldkiste, Koffer, Sprengladung ...). Am Boden nur ein dezenter Ring an der Abholzone.
  if (!missionUI.zone) {
    const zone = new THREE.Group();
    zone.add(new THREE.Mesh(new THREE.RingGeometry(C.MISSION_TIMES.extractR - 0.25, C.MISSION_TIMES.extractR, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5aff7a, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })));
    missionUI.zone = zone;
    scene.add(zone);
  }
  const extracting = kind === 'extract' && !item;
  missionUI.zone.position.set(ex, heightAt(ex, ez) + 0.08, ez);
  missionUI.extract = { x: ex, z: ez };
  missionUI.goal = kind === 'done' ? null : { x, y, z, extract: extracting, icon: goalIcon(kind, item?.[0], obj?.[0]) };
  // Gegenstand / Ziel-Objekt am Boden
  const place = (key, kk, data) => {
    if (!data) { if (missionUI[key]) { scene.remove(missionUI[key]); missionUI[key] = null; missionUI[kk] = null; } return; }
    if (!missionUI[key] || missionUI[kk] !== data[0]) {
      if (missionUI[key]) scene.remove(missionUI[key]);
      missionUI[key] = makeMissionThing(data[0]); missionUI[kk] = data[0]; scene.add(missionUI[key]);
    }
    missionUI[key].position.set(data[1], data[2], data[3]);
  };
  place('item', 'itemKind', item);
  place('obj', 'objKind', obj);
}
const ITEM_LABEL = { gold: 'das Gold', atom: 'den Atomkoffer', intel: 'die Dokumente' };
/** Steht man am Gegenstand / an der Ladestelle? -> E halten */
function missionUse() {
  const m = missionUI.m;
  if (!m || !game.me || game.me.downed || game.me.dead) return null;
  const [, kind, , , , prog, carrier, , item, obj, charge] = m;
  const at = (d) => d && Math.hypot(d[1] - player.pos.x, d[3] - player.pos.z) < 1.8 && Math.abs(d[2] - player.pos.y) < 1.7;
  if ((kind === 'secure' || (kind === 'extract' && !carrier)) && at(item)) return { text: `${ITEM_LABEL[item[0]] || 'den Gegenstand'} ${kind === 'secure' ? 'sichern' : 'aufnehmen'}`, prog };
  if (kind === 'destroy' && !charge && at(obj)) return { text: 'Sprengladung anbringen', prog };
  return null;
}
function updateMissionHud() {
  const info = missionUI.info, m = missionUI.m;
  const tm = $('mtimer');
  if (!info || !m) { $('wave-label').textContent = 'MISSION'; $('enemies-label').textContent = ''; tm.classList.add('hidden'); return; }
  // Zeitlimit: Restzeit oben, unter 2 min gelb, unter 30 s rot blinkend
  const left = m[13], kindNow = m[1];
  tm.classList.toggle('hidden', left === undefined || kindNow === 'done');
  if (left !== undefined) {
    const t = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (tm.textContent !== t) tm.textContent = t;
    tm.classList.toggle('low', left <= 120 && left > 30); tm.classList.toggle('crit', left <= 30);
  }
  const [step, kind, x, , z, , carrier, alarm, item, , charge] = m;
  $('wave-label').textContent = `MISSION ${info.level}/${info.total} · ${info.title}`;
  const d = Math.round(Math.hypot(x - player.pos.x, z - player.pos.z));
  let label = info.steps[step] || 'Mission erfüllt';
  if (kind === 'extract' && info.item && !carrier && item) label = `${ITEM_LABEL[item[0]] ? ITEM_LABEL[item[0]][0].toUpperCase() + ITEM_LABEL[item[0]].slice(1) : 'Gegenstand'} liegt am Boden – aufnehmen!`;
  let txt = `▸ ${label}${kind === 'done' ? '' : ` · ${d} m`}`;
  if (charge > 0) txt = `💥 Sprengung in ${Math.ceil(charge)} s – weg da!`;
  if (carrier === game.myId) txt += ` · DU TRÄGST ${C.ITEM_NAMES[info.item] || ''}`;
  else if (carrier) txt += ` · ${esc(game.room?.players.find((p) => p.id === carrier)?.name || 'Mitspieler')} trägt es`;
  if (alarm) txt = `<span style="color:#ff4b3e">ALARM</span> · ${txt}`;
  const el = $('enemies-label');
  if (el.innerHTML !== txt) el.innerHTML = txt;
}
// Ziel-Symbol auf dem Bildschirm (wie in Battlefield/PUBG): ueber der Sache selbst, ausserhalb des Bildes am Rand
const _om = new THREE.Vector3();
function updateObjMarker() {
  const g = missionUI.goal;
  if (!g || !missionUI.info || game.state !== 'PLAYING' || game.me.dead) { hud.objMarker(null); return; }
  const lift = g.icon === 'heli' ? 1.6 : g.icon === 'target' ? 2.3 : g.icon === 'flag' ? 2.5 : 1.0;
  _om.set(g.x, (g.y ?? heightAt(g.x, g.z)) + lift, g.z).project(camera);
  const W = innerWidth, H = innerHeight, m = 36;
  const behind = _om.z > 1;
  let px = (_om.x * 0.5 + 0.5) * W, py = (-_om.y * 0.5 + 0.5) * H;
  if (behind) {                       // hinter mir: an den unteren/seitlichen Rand in Gegenrichtung
    px = W - px; py = H - py;
    const dx = px - W / 2, dy = Math.max(py - H / 2, 1);
    const k = Math.max(Math.abs(dx) / (W / 2 - m), Math.abs(dy) / (H / 2 - m)) || 1;
    px = W / 2 + dx / k; py = H / 2 + dy / k;
  }
  const edge = behind || px < m || px > W - m || py < m + 30 || py > H - m;
  px = Math.max(m, Math.min(W - m, px)); py = Math.max(m + 30, Math.min(H - m, py));
  const dist = Math.round(Math.hypot(g.x - player.pos.x, g.z - player.pos.z));
  hud.objMarker({ x: px, y: py, edge, icon: g.icon, dist, near: dist < 4 || weapons.scoped });
}
net.on('mission', (info) => {
  missionUI.info = info;
  clearMissionScene();
  game.nadeMode = null;
  showBriefing(info);
  hud.banner(`MISSION ${info.level}: ${info.title}`, '#ffd23c', 2.6);
  audio.play('wave_start', 0.7, 0);
  audio.setMusic('music_battle');
});
net.on('mtime', ({ left }) => {
  hud.banner(left >= 60 ? `NOCH ${left / 60} MINUTE${left >= 120 ? 'N' : ''}!` : `NOCH ${left} SEKUNDEN!`, left <= 30 ? '#ff4b3e' : '#ffb22e', 2);
  audio.play('countdown', 0.7, 0);
});
net.on('mstep', ({ done, next }) => {
  hud.banner(next ? `✓ ${done}` : 'MISSION ERFÜLLT!', '#7ed957', 2.2);
  if (next) setTimeout(() => hud.notify(`Nächstes Ziel: ${next}`, 3), 1200);
  audio.play('wave_clear', 0.7, 0);
});
net.on('mevent', (ev) => {
  if (ev.kind === 'dropped') hud.banner(`${ev.name} VERLOREN – wieder aufnehmen!`, '#ffb347', 2.2);
  else if (ev.kind === 'picked') hud.notify(`${esc(ev.by)} hat ${ev.name} wieder`, 2);
  else if (ev.kind === 'planted') { hud.banner(`LADUNG GELEGT – ${ev.t} s – WEG DA!`, '#ff4b3e', 2.4); audio.play('countdown', 0.8, 0); }
  else if (ev.kind === 'blast') { const p = new THREE.Vector3(ev.x, ev.y + 0.6, ev.z); explosion(p, false); explosion(p.clone().add(new THREE.Vector3(1, 1, 0)), false); audio.playAt('explosion', ev.x, ev.y, ev.z, { volume: 1, maxDist: 220 }); }
});
net.on('alarm', ({ on }) => {
  if (on) { hud.banner('ALARM! IHR WURDET ENTDECKT', '#ff4b3e', 2.4); audio.play('boss', 0.6, 0); audio.setMusic('music_boss', 1); }
  else { hud.banner('Alarm vorbei – sie haben euch verloren', '#8fd3ff', 2.2); audio.setMusic('music_battle', 2); }
});
net.on('takedown', () => { hud.notify('LAUTLOS AUSGESCHALTET', 1.2); });
net.on('corpse', () => { hud.feed('<b style="color:#ff4b3e">Eine Leiche wurde entdeckt!</b>'); });
net.on('reinforce', ({ n }) => hud.feed(`<b style="color:#ff4b3e">Feindliche Verstärkung</b> im Anmarsch (${n})`));

net.on('wave', ({ wave, boss, final }) => {
  game.wave = wave;
  if (wave > 1) grenades.refill();
  hud.countdown('');
  if (boss) {
    hud.banner(final ? 'FINALE – DER BOSS IST ZURÜCK!' : `WELLE ${wave} – BOSS!`, '#ff5a5a', 2.6);
    audio.play('boss', 0.9, 0);
    audio.setMusic('music_boss', 1);
  } else {
    hud.banner(wave === 1 ? 'WELLE 1 – LOS!' : `WELLE ${wave}`, '#8fd3ff');
    audio.play('wave_start', 0.7, 0);
    audio.setMusic('music_battle');
  }
});
net.on('waveclear', ({ last }) => {
  hud.banner(last ? 'LETZTE WELLE GESCHAFFT!' : 'WELLE GESCHAFFT!', last ? '#ffd24a' : '#7ed957');
  audio.play('wave_clear', 0.7, 0);
  audio.setMusic('music_battle', 2);
});
net.on('countdown', ({ left }) => {
  if (game.wave >= C.WIN_WAVE) return hud.countdown('');
  hud.countdown(left > 0 ? `Nächste Welle in ${left} – Drops einsammeln!` : '');
  if (left > 0 && left <= 3) audio.play('countdown', 0.6, 0);
});
net.on('finish', (f) => {
  audio.setMusic(null, 0.8);
  audio.play(f.result === 'WIN' ? 'win' : 'gameover', 0.8, 0);
  clearMissionScene(); missionUI.info = null; briefing.classList.add('hidden');
  exitPlaying();
  game.state = 'LOBBY';
  showResults(f);
  showScreen('lobby');
  setTimeout(() => { if (game.state === 'LOBBY') audio.setMusic('music_menu'); }, 4000);
});

net.on('snap', (s) => {
  if (game.state !== 'PLAYING') return;
  weather.setState(s.env);
  game.wave = s.wave;
  if (s.m !== undefined) updateMissionScene(s.m);
  let mySus = (s.sus || []).find((a) => a[0] === game.myId)?.[1] || 0;
  // 'Entdeckt' kurz stehen lassen (sonst flackert es, wenn die Sicht der Gegner kurz abreisst)
  if (mySus >= 1) game.susFound = performance.now() + 1500; else if (performance.now() < (game.susFound || 0)) mySus = 1;
  const su = $('susp');
  su.classList.toggle('hidden', mySus < 0.15 || game.me.downed);
  su.classList.toggle('found', mySus >= 1);
  su.querySelector('span').textContent = mySus >= 1 ? 'ENTDECKT' : 'BEMERKT …';
  su.querySelector('.sb > div').style.width = `${Math.round(Math.min(1, mySus) * 100)}%`;
  game.left = s.left;
  game.teamScore = s.score;
  game.boss = s.boss;
  const seenP = new Set();
  game.playersInfo = [];
  const info = new Map((game.room?.players || []).map((p) => [p.id, p]));
  for (const a of s.players) {
    const [id, x, y, z, yaw, pitch, stance, w, hp, downed, dead, revive, sprint, score, kills, combo, downedT, armor, meds] = a;
    const meta = info.get(id) || { name: '?', color: 0xffffff };
    game.playersInfo.push({ id, x, y, z, hp, downed: !!downed, dead: !!dead, score, kills, name: meta.name, color: meta.color, revive });
    if (id === game.myId) {
      const m = game.me;
      if (hp > m.hp + 0.5 && !m.downed && !downed) hud.heal();
      m.hp = hp; m.armor = armor || 0; m.meds = meds || 0; m.revive = revive; m.score = score; m.kills = kills; m.combo = combo; m.downedT = downedT;
      if (!m.downed && downed) { game.firing = false; }
      m.downed = !!downed; m.dead = !!dead;
      continue;
    }
    seenP.add(id);
    let r = game.remotes.get(id);
    if (!r) r = addRemote(id, meta);
    Object.assign(r.target, { x, y, z, yaw, pitch });
    Object.assign(r, { stance, w, hp, downed: !!downed, dead: !!dead, revive, sprint: !!sprint });
    r.model.setWeapon?.(C.WEAPONS[w]?.name || 'GEWEHR');
  }
  for (const id of [...game.remotes.keys()]) if (!seenP.has(id)) removeRemote(id);

  const seenE = new Set();
  for (const a of s.enemies) {
    const [id, x, y, z, yaw, hp, moving, w, maxHp, scale, aim, flags] = a;
    seenE.add(id);
    let e = game.enemies.get(id);
    if (!e) e = addEnemy(id, x, y, z, w, maxHp, scale);
    Object.assign(e.target, { x, y, z, yaw });
    e.hp = hp; e.moving = moving === 1; e.vaulting = moving === 2; e.aim = aim;
    e.crouch = !!(flags & 1); e.reloading = !!(flags & 2);          // geduckt / laedt nach (in Deckung)
    e.sights = !!(flags & 4);                                         // Scharfschuetze legt auf einen an
    e.engaged = !!(flags & 8);                                        // hat einen von uns im Visier (Radar)
    e.hpBar.set(hp / maxHp);
  }
  for (const [id, e] of game.enemies) if (!seenE.has(id)) { scene.remove(e.model.root); if (e.glint) scene.remove(e.glint); game.enemies.delete(id); }

  // Fahrzeuge
  const seenV = new Set();
  let mineV = null;
  for (const a of s.vehicles || []) {
    const [id, x, y, z, yaw, pitch, roll, speed, hp, dead, flat, ...seats] = a;
    seenV.add(id);
    let v = game.vehicles.get(id);
    if (v && v.wrecked && !dead) { v.dispose(); game.vehicles.delete(id); v = null; }   // neues Fahrzeug zur Welle
    if (!v) { if (!realAssets) continue; v = new VehicleView(scene, id, layout.vehicleSpots[id - 1]?.type); game.vehicles.set(id, v); }
    v.hp = hp; v.dead = !!dead; v.seats = seats; v.flat = flat | 0;
    const amDriver = game.myVeh?.id === id && game.myVeh.seat === 0;
    if (!amDriver || v.dead) v.setTarget({ x, y, z, yaw, pitch, roll, speed });
    const si = seats.indexOf(game.myId);
    if (si >= 0) mineV = { id, seat: si };
  }
  for (const [id, v] of game.vehicles) if (!seenV.has(id)) { v.dispose(); game.vehicles.delete(id); }
  setMyVehicle(mineV);

  const seenK = new Set();
  for (const [id, kind, x, y, z, age, w, map] of s.pickups) {
    seenK.add(id);
    if (!game.pickups.has(id)) addPickup({ id, kind, x, y, z, age, w, spot: map ? 1 : undefined });
    else game.pickups.get(id).age = age;
  }
  for (const id of [...game.pickups.keys()]) if (!seenK.has(id)) removePickup(id);
});

// ---- Killfeed-Symbole (Waffenbild bzw. kleines SVG fuer Granate/Explosion/Fahrzeug, Kopfschuss)
const svgIcon = (body, w = 26) => `<svg class="kf-ic" viewBox="0 0 ${w} 16" width="${w * 1.2}" height="19" aria-hidden="true">${body}</svg>`;
const HEADSHOT_ICON = svgIcon('<circle cx="8" cy="7" r="5.2" fill="none" stroke="#ff5a4a" stroke-width="1.8"/><path d="M8 0v4M8 10v4M1 7h4M11 7h4" stroke="#ff5a4a" stroke-width="1.6"/>', 16);
const KILL_ICONS = {
  nade: svgIcon('<circle cx="11" cy="9.5" r="5.5" fill="#e8e8e8"/><rect x="9" y="1.5" width="5" height="3" fill="#e8e8e8"/><path d="M14 3h5v2h-5z" fill="#e8e8e8"/>'),
  boom: svgIcon('<path d="M13 1l2 5 5-2-2 5 5 2-5 2 2 5-5-2-2 5-2-5-5 2 2-5-5-2 5-2-2-5 5 2z" fill="#ffb22e"/>'),
  veh: svgIcon('<path d="M3 10l3-5h12l4 5v3H3z" fill="#e8e8e8"/><circle cx="8" cy="13" r="2.4" fill="#e8e8e8"/><circle cx="18" cy="13" r="2.4" fill="#e8e8e8"/>'),
  mg: '<b class="kf-ic kf-txt">MG</b>',
};
function killIcon(how) {
  if (KILL_ICONS[how]) return KILL_ICONS[how];
  const w = C.WEAPONS[how];
  if (!w) return KILL_ICONS.boom;
  // Bild als Hintergrund mit Zoom: die Symbole haben viel leeren Rand, sonst wirkt die Waffe wie ein Strich
  return `<i class="kf-ic kf-wep" title="${esc(w.name)}" style="background-image:url(${import.meta.env.BASE_URL}img/${w.image}.${w.melee ? 'svg' : 'png'})"></i>`;
}

net.on('ekill', (k) => {
  const e = game.enemies.get(k.e);
  if (e) {
    if (e.glint) { scene.remove(e.glint); e.glint = null; }
    game.enemies.delete(k.e);
    e.dying = true;
    e.dieT = 0;
    e.dieDir = Math.random() < 0.6 ? -1 : 1;           // meist nach hinten, manchmal nach vorne
    e.dieRoll = (Math.random() - 0.5) * 0.7;
    e.hpBar.set(1);
    game.dying.push(e);
    particles(new THREE.Vector3(e.x, e.y + 1, e.z), 0xff7828, 10, 4, 0.08);
    audio.playAt('kill', e.x, e.y, e.z, { volume: 0.6 });
  }
  if (k.by === game.myId) {
    hud.hitmarker(k.head, true);
    let msg = `+${k.pts}${k.head ? '  KOPFSCHUSS!' : ''}${k.combo > 1 ? `  x${k.combo}` : ''}`;
    if (k.boss) msg = `${k.name} BESIEGT!  +${k.pts}`;
    hud.notify(msg, 1.2);
  }
  const who = game.room?.players.find((p) => p.id === k.by);
  // Killfeed wie in Taktik-Shootern: Schuetze  [Waffe] [Kopfschuss]  Opfer
  hud.feed(`<span style="color:${who ? hex(who.color) : '#fff'}">${esc(k.byName)}</span>` +
    `${killIcon(k.how)}${k.head ? HEADSHOT_ICON : ''}` +
    `${k.boss ? `<b style="color:#ff50c8">${esc(k.name)}</b>` : '<span class="kf-victim">Soldat</span>'}`);
  if (k.boss) audio.setMusic('music_battle', 2);
});

net.on('eshot', (s) => {
  const e = game.enemies.get(s.e);
  if (!e) return;
  const spec = e.w === -1 ? C.BOSS.weapon : C.ENEMY_WEAPONS[e.w];
  e.model.shootFlash(spec.tracer);
  e.model.root.updateMatrixWorld(true);
  const from = e.model.muzzle.getWorldPosition(new THREE.Vector3());
  let target;
  if (s.t === game.myId) target = player.aimPoint().add(new THREE.Vector3(0, -0.2, 0));
  else {
    const r = game.remotes.get(s.t);
    target = r ? new THREE.Vector3(r.pos.x, r.pos.y + 1.4, r.pos.z) : from.clone().add(new THREE.Vector3(0, 0, 5));
  }
  for (let i = 0; i < s.n; i++) {
    const miss = new THREE.Vector3(Math.random() * 2 - 1, Math.random() - 0.5, Math.random() * 2 - 1);
    let end = target.clone().add(s.n > 1 || !s.hit ? miss.multiplyScalar(0.8) : new THREE.Vector3(0, -0.25, 0));
    if (!s.hit && s.n === 1) end = target.clone().add(miss.normalize().multiplyScalar(1.4));
    const seg = end.clone().sub(from), L = seg.length();
    if (s.t === game.myId && L > 2.5) end = from.clone().addScaledVector(seg, (L - 1.8) / L);
    tracer(from, end, spec.tracer, 0.03, 0.08);
  }
  audio.playAt('enemy_shot', from.x, from.y, from.z, { volume: 0.7 });
  if (s.boom) {
    const b = new THREE.Vector3(...s.boom);
    explosion(b, true);
    audio.playAt('explosion', b.x, b.y, b.z, { volume: 0.5 });
  }
});

net.on('hurt', ({ amt, x, z }) => {
  if (game.state !== 'PLAYING') return;
  const ang = Math.atan2(x - player.pos.x, z - player.pos.z);
  // Winkel relativ zur Blickrichtung (0 = vorne -> Markierung oben)
  const rel = -(ang - Math.atan2(-Math.sin(player.yaw), -Math.cos(player.yaw)));
  // Ertrinken o. Ae.: Quelle ist man selbst -> nur roter Rand, kein Richtungspfeil (zeigte sonst irgendwohin)
  hud.damage(Math.hypot(x - player.pos.x, z - player.pos.z) > 0.8 ? rel : null);
  if (Math.hypot(x - player.pos.x, z - player.pos.z) > 0.8) player.tagT = 0.4;      // Treffer bremst kurz aus
  audio.play('hurt', Math.min(0.9, 0.4 + amt / 30));
});

net.on('pshot', ({ id, w, o, e }) => {
  const r = game.remotes.get(id);
  const spec = w === 'mg' ? C.MOUNTED_MG : C.WEAPONS[w] || C.WEAPONS[0];
  if (!Array.isArray(o) || !Array.isArray(e)) return;
  const from = new THREE.Vector3(...o);
  if (r) { if (spec.melee) r.model.raise?.(1); else r.model.shootFlash(); }     // Messer: kein Muendungsfeuer
  for (const end of e.slice(0, 10)) {
    if (spec.splash > 0) continue;
    tracer(from, new THREE.Vector3(...end), 0xffd27a, 0.03, 0.07);
  }
  audio.playAt(spec.sound, from.x, from.y, from.z, spec.silenced ? { volume: 0.15, maxDist: 15 } : { volume: 0.5, maxDist: 90 });
  if (spec.splash > 0 && e[0]) {
    rocket(from, new THREE.Vector3(...e[0]), () => {});
  }
});
net.on('nade', ({ o, v, enemy, at, k }) => {
  grenades.spawn(new THREE.Vector3(...o), new THREE.Vector3(...v), false, k === 's' ? 'smoke' : 'frag');
  // Gegner-Granate landet in der Naehe: deutlich warnen (sonst merkt man sie erst beim Knall)
  if (enemy && Array.isArray(at)) (game.enemyNades ||= []).push({ x: at[0], z: at[1], t: C.GRENADE.fuse });   // Radar-Markierung
  if (enemy && Array.isArray(at) && game.state === 'PLAYING' && Math.hypot(at[0] - player.pos.x, at[1] - player.pos.z) < 11) {
    hud.notify('⚠ GRANATE! WEG HIER!', 1.8);
    audio.play('empty', 0.7, 0);
  }
});
net.on('boom', ({ x, y, z, kind }) => {
  const p = new THREE.Vector3(x, y, z);
  if (kind === 'nade') { grenades.boom(p, y < C.WATER_LEVEL + 0.1 && heightAt(x, z) < C.WATER_LEVEL); return; }
  explosion(p, false);
  audio.playAt('explosion', x, y, z, { volume: 0.9, maxDist: 120 });
});

net.on('pickup', (pk) => { if (game.state === 'PLAYING') addPickup(pk); });
net.on('invfull', ({ w }) => {
  hud.notify(`Kein Platz für ${C.WEAPONS[w]?.name || 'die Waffe'} – erst eine Waffe wegwerfen (${touchMode ? 'WEG' : 'K'})`, 2);
});
net.on('smoke', ({ x, y, z }) => grenades.addSmoke(new THREE.Vector3(x, y, z)));
net.on('pickupgone', ({ id, by, kind, w, mag, res: ammoRes }) => {
  const pk = game.pickups.get(id);
  removePickup(id);
  if (by === game.myId) {
    if (kind === 'weapon') {
      const res = weapons.give(w, mag, ammoRes ?? undefined);
      const name = C.WEAPONS[w]?.name || '';
      if (res === 'full') { net.emit('drop', { w, mag, res: ammoRes }); return; }   // Inventar war schon voll -> liegt wieder da
      hud.notify(res === 'new' ? `${name} AUFGENOMMEN` : `+ MUNITION (${name})`, 1.6);
      audio.play(res === 'new' ? 'switch' : 'pickup_ammo', 0.8);
    } else if (kind === 'ammo') { weapons.addCrate(); hud.notify('+ MUNITION'); audio.play('pickup_ammo', 0.7); }
    else if (kind === 'nade') { grenades.count = Math.min(C.GRENADE.max, grenades.count + 1); hud.notify('+ GRANATE'); audio.play('pickup_ammo', 0.7); }
    else if (kind === 'smoke') { grenades.smoke = Math.min(C.SMOKE.max, grenades.smoke + 1); hud.notify('+ RAUCHGRANATE'); audio.play('pickup_ammo', 0.7); }
    else if (kind === 'armor') { hud.notify('SCHUTZWESTE + HELM', 1.6); audio.play('pickup_ammo', 0.8); }
    else if (kind === 'nvg') { nvg.owned = true; hud.notify(`NACHTSICHTGERÄT – ${touchMode ? 'Knopf NV' : 'Taste J'} ein/aus`, 2.5); audio.play('switch', 0.8); }
    else { hud.notify(`MEDI-SPRITZE EINGESTECKT – ${touchMode ? 'Knopf 💉' : 'Taste 6'} zum Heilen`, 2); audio.play('pickup_health', 0.7); }
  } else if (pk) audio.playAt(kind === 'ammo' ? 'pickup_ammo' : 'pickup_health', pk.x, pk.y, pk.z, { volume: 0.4, maxDist: 25 });
});

net.on('downed', ({ id, name, by, d }) => {
  // wodurch? (wie in Taktik-Shootern: man soll wissen, was einen erwischt hat)
  const how = by ? `${by}${d ? ` · ${d} m` : ''}` : '';
  if (id === game.myId) {
    hud.banner('DU BIST AM BODEN!', '#ff4b3e');
    game.firing = false;
    game.lastDown = how;
  } else hud.feed(`<b style="color:#ff4b3e">${esc(name)}</b> ist am Boden${how ? ` (${esc(how)})` : ''} – hilf mit E!`);
});
net.on('revived', ({ id, name, by }) => {
  if (id === game.myId) hud.banner(`${by} hat dich gerettet!`, '#7ed957', 1.8);
  else hud.feed(`${esc(by)} hat ${esc(name)} wiederbelebt`);
});
net.on('died', ({ id, name }) => {
  if (id === game.myId) hud.banner('GEFALLEN – du kommst zur nächsten Welle zurück', '#ff4b3e', 3);
  else hud.feed(`${esc(name)} ist gefallen`);
});
net.on('chat', ({ name, color, text }) => hud.chat(name, color, text));
net.on('broken', ({ i, dx, dz, sp, ex }) => breakables.breakIt(i, dx, dz, sp, false, !!ex));
net.on('brokenAll', ({ list, glass }) => { breakables.reset(list || []); resetGlass(glass || []); });
net.on('glass', ({ w }) => shatterGlass(w));
net.on('tyre', ({ v, k }) => {
  const view = game.vehicles.get(v);
  if (!view) return;
  view.flat |= 1 << k;
  const tg = view.hitTargets().find((x) => x.k === k);
  if (tg) {
    particles(tg.pos, view.type === 'boat' ? 0x333333 : 0x1a1a1a, 12, 3.5, 0.07);
    audio.playAt(view.type === 'boat' ? 'explosion' : 'hit', tg.pos.x, tg.pos.y, tg.pos.z, { volume: view.type === 'boat' ? 0.3 : 0.8, maxDist: 60 });
  }
  if (game.myVeh?.id === v) hud.banner(view.type === 'boat' ? 'MOTOR GETROFFEN!' : 'REIFEN PLATT!', '#ffb347', 1.4);
});
net.on('vseat', ({ v, seats }) => {
  const view = game.vehicles.get(v);
  if (view) view.seats = seats;
  const si = seats.indexOf(game.myId);
  if (si >= 0) setMyVehicle({ id: v, seat: si });
  else if (game.myVeh?.id === v) setMyVehicle(null);
});
net.on('vboom', ({ v, x, y, z }) => {
  const view = game.vehicles.get(v);
  if (view) view.dead = true;
  const p = new THREE.Vector3(x, y, z);
  explosion(p, false); explosion(p.clone().add(new THREE.Vector3(0.8, 0.5, 0)), true);
  audio.playAt('explosion', x, y, z, { volume: 1, maxDist: 150 });
});
net.on('ejected', () => { hud.banner('RAUS AUS DEM FAHRZEUG!', '#ff4b3e', 1.6); });

// ---------------------------------------------------------------- Fahrzeuge
function setMyVehicle(m) {
  if (performance.now() < exitGuard && m) return;           // gerade ausgestiegen: alte Meldung ignorieren
  const prev = game.myVeh;
  if ((prev?.id ?? null) === (m?.id ?? null) && (prev?.seat ?? -1) === (m?.seat ?? -1)) return;
  game.myVeh = m;
  const view = m && game.vehicles.get(m.id);
  if (m && view) {
    if (m.seat === 0) {
      Object.assign(drive, view.s, { steer: 0, vx: 0, vz: 0, vy: 0, air: false, landed: 0, slam: false });
      player.yaw = drive.yaw + Math.PI; player.pitch = -0.12;
      hud.notify(view.type === 'boat' ? 'W/S Gas/Rückwärts · A/D steuern · Leertaste bremsen · F aussteigen'
        : 'W/S Gas/Bremse · A/D lenken · Leertaste Handbremse · F aussteigen', 3);
      if (view.mg) setTimeout(() => game.myVeh?.seat === 0 && hud.notify(touchMode ? 'Im Stand: „ZUM MG“ = ans Bord-MG wechseln' : 'Im Stand: B = ans Bord-MG wechseln', 2.5), 3200);
    } else if (view.mg && m.seat === C.MG_SEAT[view.type]) {
      hud.notify(touchMode ? 'BORD-MG: FEUER schiessen · nicht überhitzen · „ANS STEUER“ zurück' : 'BORD-MG: Linksklick feuern · nicht überhitzen · B ans Steuer · F aussteigen', 3);
    } else hud.notify('Mitfahrer: du kannst schiessen · F aussteigen', 2.5);
    const gunner = view.mg && m.seat === C.MG_SEAT[view.type];
    weapons.mounted = gunner ? { spec: C.MOUNTED_MG, muzzle: view.mg.muzzle } : null;
    player.gunnerEye = gunner ? C.MG_EYE[view.type] : 0;
    player.inVehicle = true;
    game.firing = false;
    engine.start();
  } else {
    if (prev && player.inVehicle) placeBesideVehicle(game.vehicles.get(prev.id), prev.seat);
    player.inVehicle = false;
    player.stance = 'stand';
    weapons.mounted = null; player.gunnerEye = 0;
    engine.stop();
  }
}

/** Granate: Taste/Knopf gedrueckt = zielen (Bahn wird angezeigt), loslassen = werfen */
function canThrow() {
  const inVeh = game.myVeh && game.vehicles.get(game.myVeh.id);
  if (inVeh && game.myVeh.seat === 0) return false;           // Fahrer hat die Haende am Steuer
  return canAct() && !player.swimming && !player.ladder && !player.vault;
}
function startNade(kind) {
  if (!canThrow() || grenades.aiming) return;
  if (!grenades.startAim(kind)) {
    hud.notify(kind === 'smoke' ? 'Keine Rauchgranate – neue gibt es zur nächsten Welle' : 'Keine Granaten – neue gibt es zur nächsten Welle', 1.5);
  }
}
function releaseNade(kind) {
  if (!grenades.aiming || (kind && grenades.aiming !== kind)) return;
  if (!canThrow()) { grenades.cancelAim(); return; }
  const k = grenades.aiming;
  if (grenades.release()) hud.notify(k === 'smoke' ? `RAUCH! (${grenades.smoke} übrig)` : `GRANATE! (${grenades.count} übrig)`, 1);
}

/** Platz 4/5: Granate in die Hand nehmen (Feuer halten = zielen, loslassen = werfen) */
function selectNade(kind) {
  if (!canThrow()) return;
  if (grenades.left(kind) <= 0) { hud.notify(kind === 'smoke' ? 'Keine Rauchgranate' : 'Keine Granaten', 1.2); return; }
  game.nadeMode = game.nadeMode === kind ? null : kind;
  audio.play('switch', 0.4);
}
function nadeFire(down) {
  if (down) startNade(game.nadeMode);
  else { releaseNade(game.nadeMode); if (grenades.left(game.nadeMode) <= 0) game.nadeMode = null; }
}

/** Aktuelle Waffe wegwerfen (wie in Taktik-Shootern). Das Messer bleibt immer. */
function dropWeapon() {
  if (!canAct() || game.myVeh) return;
  const d = weapons.drop();
  if (!d) { hud.notify(weapons.mounted ? '' : 'Das Messer bleibt immer dabei', 1.2); return; }
  net.emit('drop', d);
  hud.notify(`${C.WEAPONS[d.w].name} WEGGEWORFEN`, 1.2);
}

function placeBesideVehicle(view, seat) {
  if (!view) return;
  const [sx, , sz] = view.T.seats[Math.max(0, seat)];
  view.model.root.updateMatrixWorld(true);
  const p = view.model.root.localToWorld(new THREE.Vector3(Math.sign(sx) * 1.9, 0, sz));
  const [x, z] = resolveCircle(layout, p.x, p.z, C.PLAYER_RADIUS, heightAt(p.x, p.z));
  player.pos.set(x, Math.max(groundAt(layout, x, z, heightAt(x, z) + 0.5), C.WATER_LEVEL - 1.38), z);   // auf See: ins Wasser springen
  player.vel.set(0, 0); player.velY = 0;
}

function nearestVehicle() {
  let best = null, bd = Infinity;
  for (const v of game.vehicles.values()) {
    if (v.dead || !v.seats.includes('')) continue;
    const d = Math.hypot(v.s.x - player.pos.x, v.s.z - player.pos.z);
    if (d < v.T.enterRadius && d < bd && Math.abs(v.s.y - player.pos.y) < 2.5) { bd = d; best = v; }
  }
  return best;
}

function toggleVehicle() {
  if (!canAct()) return;
  if (game.myVeh) {
    const prev = game.myVeh;
    net.emit('exit');
    exitGuard = performance.now() + 900;
    placeBesideVehicle(game.vehicles.get(prev.id), prev.seat);
    game.myVeh = null;
    player.inVehicle = false; player.stance = 'stand';
    weapons.mounted = null; player.gunnerEye = 0;      // Bord-MG loslassen -> wieder eigene Waffe
    game.firing = false;
    engine.stop();
    audio.play('switch', 0.5);
  } else {
    const v = nearestVehicle();
    if (v) { net.emit('enter', { v: v.id }); audio.play('switch', 0.5); }
  }
}

/** Zielsitz fuer den Sitzwechsel: Fahrer <-> Bord-MG, Mitfahrer -> MG oder Steuer (nur freie Sitze). */
function seatTarget() {
  const m = game.myVeh, view = m && game.vehicles.get(m.id);
  if (!view || view.dead) return null;
  const seats = view.seats || [], free = (i) => i >= 0 && i < view.T.seats.length && !seats[i];
  const mg = view.mg ? C.MG_SEAT[view.type] : -1;
  const order = m.seat === 0 ? [mg, 1] : m.seat === mg ? [0] : [mg, 0];
  const to = order.find(free);
  return to === undefined ? null : to;
}
const seatLabel = (to, view) => (to === 0 ? 'ANS STEUER' : view?.mg && to === C.MG_SEAT[view.type] ? 'ZUM MG' : 'SITZ');

function switchSeat() {
  if (!canAct() || !game.myVeh) return;
  const view = game.vehicles.get(game.myVeh.id);
  const to = seatTarget();
  if (to === null) { hud.notify('Kein freier Sitz', 1.2); return; }
  if (game.myVeh.seat === 0 && Math.abs(drive.speed) > C.SEAT_SWITCH_SPEED) { hud.notify('Erst anhalten, dann Sitz wechseln', 1.4); return; }
  net.emit('seat', { seat: to });
  audio.play('switch', 0.5);
  if (view) hud.notify(to === 0 ? 'Ans Steuer …' : 'Zum Bord-MG …', 0.8);
}

/** Zu Fuss nicht durch Jeeps laufen. */
function collideWithVehicles() {
  for (const v of game.vehicles.values()) {
    const V = v.T;
    if ((v.dead && v.type === 'boat') || player.pos.y > v.s.y + 1.4) continue;      // Wracks bleiben im Weg
    const c = Math.cos(v.s.yaw), sn = Math.sin(v.s.yaw);
    const dx = player.pos.x - v.s.x, dz = player.pos.z - v.s.z;
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    const ex = V.halfW + 0.4 - Math.abs(lx), ez = V.halfL + 0.4 - Math.abs(lz);
    if (ex <= 0 || ez <= 0) continue;
    if (ex < ez) { const d = Math.sign(lx || 1) * ex; player.pos.x += d * c; player.pos.z -= d * sn; }
    else { const d = Math.sign(lz || 1) * ez; player.pos.x += d * sn; player.pos.z += d * c; }
  }
}

// ================================================================ Objekte
function addRemote(id, meta) {
  const model = makeFigure({ body: meta.color, gun: 0x222226, player: true, gunLen: 0.7 });
  const tag = makeNameTag(meta.name, meta.color);
  tag.position.y = 2.25;
  model.root.add(tag);
  scene.add(model.root);
  const r = { id, model, tag, pos: new THREE.Vector3(), yaw: 0, pitch: 0, target: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    first: true, stance: 'stand', downed: false, dead: false, speed: 0 };
  game.remotes.set(id, r);
  return r;
}
function removeRemote(id) {
  const r = game.remotes.get(id);
  if (!r) return;
  scene.remove(r.model.root);
  game.remotes.delete(id);
}

function addEnemy(id, x, y, z, w, maxHp, scale) {
  const boss = w === -1;
  const spec = boss ? C.BOSS.weapon : C.ENEMY_WEAPONS[w];
  const model = makeFigure({ body: spec.body, gun: spec.gun, gunLen: spec.gunLen, boss, scale, scope: spec.name === 'SCHARFSCHÜTZE', weapon: spec.name });
  const bar = makeHpBar(boss ? 1.1 : 0.9);
  bar.group.position.y = 2.35;
  model.root.add(bar.group);
  model.root.position.set(x, y, z);
  scene.add(model.root);
  const e = { id, x, y, z, yaw: 0, w, maxHp, hp: maxHp, scale, model, hpBar: bar, target: { x, y, z, yaw: 0 },
    moving: false, aim: 0, dying: false, stepT: Math.random() };
  game.enemies.set(id, e);
  return e;
}

const pickupGeo = { box: new THREE.BoxGeometry(1, 1, 1), ring: new THREE.RingGeometry(0.6, 0.8, 32).rotateX(-Math.PI / 2) };
function addPickup(pk) {
  if (game.pickups.has(pk.id)) return;
  const g = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.y = 0.6;
  g.add(inner);
  const box = (c, sx, sy, sz, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(pickupGeo.box, new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.15 }));
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true;
    inner.add(m);
  };
  if (pk.kind === 'weapon') {
    // echte Waffe liegt schwebend ueber dem Boden, mit Namensschild
    const name = C.WEAPONS[pk.w]?.name || 'GEWEHR';
    if (realAssets) {
      const gun = makeGun(name);
      const L = gun.length;
      gun.group.position.set(0, 0, L / 2);           // Mitte der Waffe auf die Drehachse
      const holder = new THREE.Group();
      holder.add(gun.group);
      holder.rotation.z = 0.0;
      inner.add(holder);
      inner.position.y = 0.55;
    } else {
      box(0x333338, 0.9, 0.08, 0.12);
    }
    const tag = makeNameTag(name, 0xffd27a, false);      // nicht durch Waende/Decken (sieht sonst nach Wallhack aus)
    tag.scale.set(1.3, 0.32, 1);
    tag.position.y = 1.15;
    g.add(tag);
  } else if (pk.kind === 'ammo' && realAssets) {
    const m = assets.ammo.clone(true);     // echte Munitionskiste (Poly Haven)
    m.scale.setScalar(2.6);
    m.position.y = -0.2;
    inner.add(m);
  } else if (pk.kind === 'ammo') {
    box(0x5f6937, 0.8, 0.45, 0.5); box(0xebc83c, 0.82, 0.12, 0.52, 0, 0.08);
    for (const dx of [-0.2, 0, 0.2]) box(0xdcaa3c, 0.08, 0.25, 0.08, dx, 0.3);
  } else if (pk.kind === 'nade' || pk.kind === 'smoke') {
    // zwei Granaten nebeneinander (Splitter: olivgruen rund, Rauch: graue Dose)
    const mat = new THREE.MeshLambertMaterial({ color: pk.kind === 'nade' ? 0x3d4a2c : 0x8a8f94 });
    const top = new THREE.MeshLambertMaterial({ color: 0x9a9da0 });
    for (const dx of [-0.13, 0.13]) {
      const b = new THREE.Mesh(pk.kind === 'nade' ? new THREE.SphereGeometry(0.13, 12, 10) : new THREE.CylinderGeometry(0.1, 0.1, 0.34, 12), mat);
      if (pk.kind === 'nade') b.scale.y = 1.25;
      b.position.x = dx; b.castShadow = true; inner.add(b);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.08, 8), top);
      t.position.set(dx, pk.kind === 'nade' ? 0.18 : 0.21, 0); inner.add(t);
    }
    const tag = makeNameTag(pk.kind === 'nade' ? 'GRANATE' : 'RAUCH', pk.kind === 'nade' ? 0xb4d27a : 0xd8dde2, false);
    tag.scale.set(1.0, 0.25, 1); tag.position.y = 1.05; g.add(tag);
  } else if (pk.kind === 'armor') {
    // Schutzweste (olivgruen, mit Taschen) + Helm obendrauf
    const vest = new THREE.MeshLambertMaterial({ color: 0x4d5a3a });
    const v = new THREE.Mesh(pickupGeo.box, vest); v.scale.set(0.5, 0.55, 0.16); v.castShadow = true; inner.add(v);
    for (const dx of [-0.13, 0.13]) { const pk2 = new THREE.Mesh(pickupGeo.box, new THREE.MeshLambertMaterial({ color: 0x3e4a2e })); pk2.scale.set(0.16, 0.14, 0.06); pk2.position.set(dx, -0.12, 0.1); inner.add(pk2); }
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), vest);
    helm.position.y = 0.33; helm.castShadow = true; inner.add(helm);
    const tag = makeNameTag('WESTE', 0xb8c8dc, false);
    tag.scale.set(0.9, 0.24, 1); tag.position.y = 1.1; g.add(tag);
  } else if (pk.kind === 'nvg') {
    // Nachtsichtgeraet: Halteplatte + zwei Roehren mit gruenem Glas
    const dark = new THREE.MeshLambertMaterial({ color: 0x23262a });
    const glass = new THREE.MeshBasicMaterial({ color: 0x3cff6e });
    const plate = new THREE.Mesh(pickupGeo.box, dark); plate.scale.set(0.42, 0.14, 0.12); inner.add(plate);
    for (const dx of [-0.11, 0.11]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.26, 14).rotateX(Math.PI / 2), dark);
      tube.position.set(dx, -0.02, 0.15); tube.castShadow = true; inner.add(tube);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 14), glass);
      lens.position.set(dx, -0.02, 0.285); inner.add(lens);
    }
    const tag = makeNameTag('NACHTSICHT', 0x7dff9a, false);
    tag.scale.set(1.2, 0.3, 1); tag.position.y = 1.05; g.add(tag);
  } else {
    // Sanitaetstasche mit Medi-Spritze obendrauf (wird eingesteckt, nicht sofort verbraucht)
    box(0xe8e8e8, 0.5, 0.3, 0.32); box(0xc8102e, 0.3, 0.09, 0.33); box(0xc8102e, 0.09, 0.3, 0.33);
    const syr = makeSyringe(); syr.scale.setScalar(1.6); syr.rotation.z = Math.PI / 2; syr.position.set(0, 0.18, 0); inner.add(syr);
    const tag = makeNameTag('MEDI-SPRITZE', 0xff8a8a, false);
    tag.scale.set(1.2, 0.3, 1); tag.position.y = 1.05; g.add(tag);
  }
  const RING = { weapon: 0x5ab4ff, ammo: 0xffdc50, nade: 0xb4d27a, smoke: 0xd8dde2, nvg: 0x3cff6e, armor: 0x8fa8c8 };
  const ring = new THREE.Mesh(pickupGeo.ring, new THREE.MeshBasicMaterial({
    color: RING[pk.kind] ?? 0x5aff78, transparent: true, opacity: 0.5, depthWrite: false }));
  ring.position.y = 0.06;
  g.add(ring);
  g.position.set(pk.x, pk.y ?? heightAt(pk.x, pk.z), pk.z);
  scene.add(g);
  game.pickups.set(pk.id, { ...pk, obj: g, inner });
}
function removePickup(id) {
  const pk = game.pickups.get(id);
  if (!pk) return;
  scene.remove(pk.obj);
  game.pickups.delete(id);
}

function clearWorldObjects() {
  for (const e of game.enemies.values()) scene.remove(e.model.root);
  for (const e of game.dying) scene.remove(e.model.root);
  for (const id of [...game.remotes.keys()]) removeRemote(id);
  for (const id of [...game.pickups.keys()]) removePickup(id);
  game.enemies.clear();
  game.dying = [];
  for (const v of game.vehicles.values()) v.dispose();
  game.vehicles.clear();
  game.myVeh = null;
  player.inVehicle = false;
  weapons.mounted = null; player.gunnerEye = 0;
  engine.stop();
}

// ================================================================ Spielstart / -ende
let localModel = null;
if (window.wb) Object.defineProperty(game, 'localModel', { get: () => localModel });
function startPlaying() {
  clearWorldObjects();
  game.state = 'PLAYING';
  Object.assign(game.me, { hp: 100, downed: false, dead: false, revive: 0, score: 0, kills: 0, combo: 0 });
  weapons.reset();
  weapons.index = 0;
  weapons.buildGun();
  if (localModel) scene.remove(localModel.root);
  const mine = game.room?.players.find((p) => p.id === game.myId);
  localModel = makeFigure({ body: mine?.color ?? 0x3fa9f5, player: true, gunLen: 0.7 });
  if (realAssets) fpArms.build(mine?.color ?? 0x3fa9f5);
  scene.add(localModel.root);
  hud.show(true);
  hud.countdown('');
  showScreen(null);
  document.body.classList.add('playing');
  setTimeout(() => hud.notify('Nur mit Pistole! Waffen findest du in Häusern, Schuppen und Bunkern', 4.5), 2600);
  if (touchMode) { touch.show(true); touch.setAim(false); game.aiming = false; }
  lockPointer();
}

function exitPlaying() {
  game.state = game.state === 'PLAYING' ? 'LOBBY' : game.state;
  game.firing = false;
  game.aiming = false;
  hud.show(false);
  touch.show(false);
  document.body.classList.remove('playing');
  clearWorldObjects();
  if (document.pointerLockElement) document.exitPointerLock();
  camera.fov = C.FOV_NORMAL;
  camera.updateProjectionMatrix();
}

// ================================================================ Eingabe
// Test-Schalter (?debug&nolock): ohne Mauszeiger-Sperre spielbar (automatisierte Tests im Browser)
const NOLOCK = new URLSearchParams(location.search).has('debug') && new URLSearchParams(location.search).has('nolock');
function lockPointer() {
  if (NOLOCK) { showScreen(null); return; }
  if (touchMode) {
    // Handy: kein Mauszeiger zum Sperren -> Vollbild + Querformat versuchen
    game.touchPaused = false;
    showScreen(null);
    const d = document.documentElement;
    if (!document.fullscreenElement && d.requestFullscreen) {
      d.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {}), () => {});
    }
    return;
  }
  const el = renderer.domElement;
  try {
    const p = el.requestPointerLock({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => el.requestPointerLock());
  } catch { el.requestPointerLock(); }
}
const locked = () => NOLOCK || document.pointerLockElement === renderer.domElement;
// Eingaben aktiv? (PC: Maus gesperrt, Handy: nicht im Pause-Menue)
const inputActive = () => (touchMode ? !game.touchPaused : locked()) && !game.chatting;

document.addEventListener('pointerlockchange', () => {
  if (game.state !== 'PLAYING') return;
  if (locked()) showScreen(null);
  else if (!game.chatting) { showScreen('click-to-play'); game.firing = false; game.aiming = false; player.keys.clear(); }
});
renderer.domElement.addEventListener('click', () => { if (!touchMode && game.state === 'PLAYING' && !locked()) lockPointer(); });

document.addEventListener('mousemove', (e) => {
  if (!locked() || game.state !== 'PLAYING') return;
  // Grosse Spruenge (Browser-Fehler beim Sperren) ignorieren
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  const k = weapons.scoped ? 0.3 : 1 - weapons.aim * 0.4;
  player.onMouse(e.movementX * k, e.movementY * k);
});
document.addEventListener('mousedown', (e) => {
  if (!locked() || game.state !== 'PLAYING') return;
  if (e.button === 0) { if (game.nadeMode) { nadeFire(true); return; } game.firing = true; if (canAct()) weapons.tryShoot(); }
  if (e.button === 2) game.aiming = true;
  if (e.button === 1) { e.preventDefault(); placePing(); }
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) { game.firing = false; if (game.nadeMode) nadeFire(false); }
  if (e.button === 2) game.aiming = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => {
  if (!locked() || game.state !== 'PLAYING') return;
  weapons.cycle(e.deltaY > 0 ? 1 : -1);
}, { passive: true });

const chatInput = $('chat-input');
// Handy: eigenes Chat-Fenster ueber der Touch-Steuerung (Schnellnachrichten mit einem Tipp + Eingabefeld)
const QUICK_MSGS = ['Folgt mir!', 'Feind gesichtet!', 'Brauche Hilfe!', 'Wartet!', 'Los!', 'Deckung!', 'Ich hab das Ziel!', 'Verstanden'];
const chatBox = document.createElement('div');
chatBox.id = 'chat-box';
chatBox.className = 'hidden';
chatBox.innerHTML = `<div class="quick">${QUICK_MSGS.map((q) => `<button data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>` +
  '<div class="row"><input id="chat-input-m" maxlength="120" placeholder="Nachricht schreiben …" enterkeyhint="send" /><button id="chat-send" class="primary">SENDEN</button><button id="chat-x">✕</button></div>';
document.body.appendChild(chatBox);
const chatInputM = chatBox.querySelector('#chat-input-m');
chatBox.querySelectorAll('.quick button').forEach((b) => (b.onclick = () => { net.emit('chat', b.dataset.q); closeChat(false); }));
chatBox.querySelector('#chat-send').onclick = () => closeChat(true);
chatBox.querySelector('#chat-x').onclick = () => closeChat(false);
chatInputM.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') closeChat(true); });
function openChat() {
  game.chatting = true;
  player.keys.clear();
  game.firing = false;
  if (touchMode) { touch.releaseAll(); chatBox.classList.remove('hidden'); return; }   // Tastatur erst beim Tippen ins Feld
  chatInput.classList.remove('hidden');
  document.exitPointerLock();
  setTimeout(() => chatInput.focus(), 0);
}
function closeChat(send) {
  const inp = touchMode ? chatInputM : chatInput;
  if (send && inp.value.trim()) net.emit('chat', inp.value);
  inp.value = '';
  inp.blur();
  chatInput.classList.add('hidden');
  chatBox.classList.add('hidden');
  game.chatting = false;
  if (!touchMode) lockPointer();
}
chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') closeChat(true);
  if (e.key === 'Escape') closeChat(false);
});

document.addEventListener('keydown', (e) => {
  if (game.state !== 'PLAYING' || game.chatting) return;
  if (e.code === 'Tab') { e.preventDefault(); game.showScores = true; return; }
  if (!locked()) return;
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  // Sprechfunk: Taste Y halten (nach Beschriftung -> deutsche und englische Tastatur)
  if ((e.key || '').toLowerCase() === 'y') { if (!e.repeat) voice.setPtt(true); return; }
  player.keys.add(e.code);
  if (e.repeat) return;
  const act = canAct();
  switch (e.code) {
    case 'Digit1': case 'Digit2': case 'Digit3': cancelMed(); game.nadeMode = null; grenades.cancelAim(); weapons.selectSlot(Number(e.code.slice(5))); break;
    case 'Digit4': cancelMed(); selectNade('frag'); break;
    case 'Digit5': cancelMed(); selectNade('smoke'); break;
    case 'Digit6': startMed(); break;
    case 'KeyO': toggleRadar(); break;
    case 'KeyP': placePing(); break;
    case 'KeyQ': cancelMed(); game.nadeMode = null; weapons.cycle(1); break;
    case 'KeyR': if (act) weapons.reload(); break;
    case 'KeyC': case 'ControlLeft': if (act) player.toggleStance('crouch'); break;
    case 'KeyX': case 'KeyZ': if (act) player.toggleStance('prone'); break;
    case 'Space': e.preventDefault(); if (act) player.jump(); break;
    case 'KeyF': toggleVehicle(); break;
    case 'KeyB': switchSeat(); break;
    case 'KeyK': dropWeapon(); break;
    case 'KeyJ': toggleNvg(); break;
    case 'KeyL': toggleTorch(); break;
    case 'KeyV':
      player.view = player.view === 'first' ? 'third' : 'first';
      hud.notify(player.view === 'first' ? 'EGO-ANSICHT' : '3RD-PERSON', 1); break;
    case 'KeyM': hud.notify(`TON ${audio.toggle() ? 'AN' : 'AUS'}`); updateSoundButtons(); break;
    case 'KeyN': hud.notify(`MUSIK ${audio.toggleMusic() ? 'AN' : 'AUS'}`); updateSoundButtons(); break;
    default: break;
  }
});
document.addEventListener('keyup', (e) => {
  player.keys.delete(e.code);
  if ((e.key || '').toLowerCase() === 'y' || e.code === 'KeyY') voice.setPtt(false);
  if (e.code === 'Tab') game.showScores = false;
});
window.addEventListener('blur', () => { player.keys.clear(); game.firing = false; grenades.cancelAim(); voice.setPtt(false); });

// ---------------------------------------------------------------- Nachtsichtgeraet
// Fundstueck (Bunker / grosses Haus). An: Bild viel heller (Belichtung) und gruen, mit Rand-Abdunklung.
const nvg = { owned: false, on: false };
game.nvg = nvg; game.setNvg = (on) => setNvg(on);
const nvOverlay = document.createElement('div');
nvOverlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3;display:none;' +
  'background:radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 52%, rgba(0,12,0,0.55) 78%, rgba(0,0,0,0.92) 100%),' +
  'repeating-linear-gradient(0deg, rgba(0,0,0,0.07) 0px, rgba(0,0,0,0.07) 1px, rgba(0,0,0,0) 2px, rgba(0,0,0,0) 3px)';
document.body.appendChild(nvOverlay);
function toggleNvg() {
  if (!nvg.owned) { hud.notify('Kein Nachtsichtgerät – such in Bunkern', 1.5); return; }
  setNvg(!nvg.on);
  hud.notify(nvg.on ? 'NACHTSICHT AN' : 'NACHTSICHT AUS', 1);
  audio.play('switch', 0.5);
}
function setNvg(on) {
  nvg.on = on;
  nvOverlay.style.display = on ? 'block' : 'none';
  renderer.domElement.style.filter = on ? 'grayscale(1) sepia(1) hue-rotate(62deg) saturate(2.6) contrast(1.15)' : '';
}
function resetNvg() { nvg.owned = false; setNvg(false); }
const baseExposure = renderer.toneMappingExposure;

function toggleTorch() {
  hud.notify(weather.toggleTorch() ? 'TASCHENLAMPE AN' : 'TASCHENLAMPE AUS', 1);
  audio.play('switch', 0.4);
}

const canAct = () => game.state === 'PLAYING' && !game.me.downed && !game.me.dead && !game.healing;

// ---------------------------------------------------------------- Sprechfunk (Taste Y / Knopf 🎙)
game.talking = new Set();
const voice = game.voice = new Voice({ onTalkChange: (on) => { net.emit('talk', on); } });
net.on('talk', ({ id, on }) => { if (on) game.talking.add(id); else game.talking.delete(id); });
// Leitungen jede Sekunde mit dem Raum abgleichen (neue Mitspieler anrufen, Gegangene auflegen)
setInterval(() => {
  const players = game.room?.players || [];
  voice.sync(net.peer && net.id && players.length > 1 ? net.peer : null, net.id, players);
  for (const id of [...game.talking]) if (!players.some((p) => p.id === id)) game.talking.delete(id);
}, 1000);
// Ton entsperren beim ersten Tipp/Klick (iOS spielt Stimmen sonst nicht ab)
for (const ev of ['pointerdown', 'touchstart', 'keydown']) document.addEventListener(ev, () => voice.unlock(), { passive: true });
/** Hilfe, wenn das Mikrofon gesperrt ist (je nach Geraet/Browser), mit genauem Fehlergrund */
function micHelp() {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const err = voice.micError ? ` (${voice.micError})` : '';
  if (voice.micError === 'NoMediaDevices') return `Dieser Browser kann kein Mikrofon benutzen${err}.`;
  if (ios && /CriOS|FxiOS|EdgiOS/.test(ua)) return `Mikrofon gesperrt${err}. Kam keine Frage, darf ${/CriOS/.test(ua) ? 'Chrome' : 'der Browser'} das Mikrofon auf dem iPhone nicht benutzen: iPhone-Einstellungen › Apps › ${/CriOS/.test(ua) ? 'Chrome' : 'dieser Browser'} › Mikrofon einschalten. Dann diese Seite neu laden und „MIKROFON ERLAUBEN“ tippen.`;
  if (ios) return `Mikrofon gesperrt${err}. In Safari: links in der Adressleiste auf das Seiten-Symbol (aA) › Website-Einstellungen › Mikrofon › Erlauben. Oder iPhone-Einstellungen › Apps › Safari › Mikrofon › Fragen. Dann Seite neu laden und „MIKROFON ERLAUBEN“ tippen.`;
  return `Mikrofon gesperrt${err}. Im Browser links neben der Adresse auf das Schloss/Symbol › Mikrofon erlauben, dann „MIKROFON ERLAUBEN“ tippen.`;
}
function updateVoiceMenu() {
  $('btn-voice-test').textContent = voice.micState === 'on' ? 'MIKRO OK ✓' : 'MIKROFON ERLAUBEN';
  micPermission().then((st) => { const el = $('voice-perm'); if (el) el.textContent = `Berechtigung laut Browser: ${{ granted: 'erlaubt', denied: 'gesperrt', prompt: 'wird gefragt' }[st] || st}${voice.micError ? ` · Fehler: ${voice.micError}` : ''}`; });
  $('btn-voice-mode').textContent = voice.mode === 'open' ? 'FUNK: OFFENES MIKRO' : `FUNK: ${touchMode ? 'KNOPF 🎙' : 'TASTE Y'} HALTEN`;
  $('vvol-input').value = voice.volume; $('vvol-val').textContent = `${Math.round(voice.volume * 100)} %`;
  const others = (game.room?.players || []).filter((p) => p.id !== game.myId);
  $('voice-players').innerHTML = others.map((p) =>
    `<button data-n="${esc(p.name)}" class="${voice.muted.has(p.name) ? 'muted' : ''}">${voice.muted.has(p.name) ? '🔇' : '🔊'} ${esc(p.name)}</button>`).join('');
  for (const b of $('voice-players').querySelectorAll('button')) b.onclick = () => { voice.toggleMute(b.dataset.n); updateVoiceMenu(); };
  $('voice-note').textContent = voice.micState === 'denied' ? micHelp()
    : voice.micState === 'on' ? (voice.calls.size ? `Funk verbunden mit ${voice.calls.size} Mitspieler${voice.calls.size > 1 ? 'n' : ''}.` : 'Mikrofon an. Noch keine Mitspieler im Raum.')
      : 'Beim ersten Sprechen fragt der Browser nach dem Mikrofon.';
}
$('btn-voice-mode').onclick = () => { voice.setMode(voice.mode === 'open' ? 'ptt' : 'open'); setTimeout(updateVoiceMenu, 300); };
$('btn-voice-test').onclick = async () => { voice.unlock(); await voice.askMic(true); updateVoiceMenu(); };
// Was meldet der Browser selbst zur Mikrofon-Berechtigung? (granted / prompt / denied) -> Anzeige im Pause-Menue
async function micPermission() {
  try { const st = await navigator.permissions?.query({ name: 'microphone' }); return st?.state || 'unbekannt'; } catch { return 'unbekannt'; }
}
$('vvol-input').oninput = (e) => { voice.setVolume(+e.target.value); $('vvol-val').textContent = `${Math.round(voice.volume * 100)} %`; };

// ---------------------------------------------------------------- Soldaten sprechen (statt "Bemerkt/Entdeckt")
// Der Host meldet Zustandswechsel ('bark'); hier: Sprechblase ueber dem Kopf + Stimme (Sprachausgabe des
// Browsers, deutsch). Jeder Soldat hat eine eigene Stimmlage. Leiser mit der Entfernung, ab 45 m gar nicht.
// Saetze + Gefuehlslage: client/src/barks.json (dieselbe Datei erzeugt mit tools/gen_voices.py die Sounddateien)
const BARKS = Object.fromEntries(Object.entries(BARKS_DEF).map(([k, d]) => [k, d.lines]));
const BARK_ALERT = new Set(['spotted', 'seen', 'corpse', 'nade', 'shots']);
const BARK_RANGE = 45;
game.barks = new Map();                 // Gegner-ID -> { text, until, alert }
// Stimmlage je Soldat (Abspielgeschwindigkeit: tiefer/hoeher), damit nicht alle gleich klingen
const VOICE_RATE = [0.9, 0.97, 1.05, 0.93];
function sayBark(kind, idx, v, e, dist) {
  // aus seiner Richtung: Anteil nach rechts relativ zur Blickrichtung
  const dx = e.x - camera.position.x, dz = e.z - camera.position.z, L = Math.hypot(dx, dz) || 1;
  const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);          // rechts = (cos yaw, 0, -sin yaw)
  const pan = ((dx * rx + dz * rz) / L) * 0.85;
  const k = Math.max(0, 1 - dist / BARK_RANGE);
  audio.playVoice(`${kind}_${idx}`, { volume: 0.25 + 1.1 * k * k, pan, rate: VOICE_RATE[v % VOICE_RATE.length], far: dist / BARK_RANGE });
}
net.on('bark', ({ e: id, k, v }) => {
  const e = game.enemies.get(id), lines = BARKS[k];
  if (!e || !lines || game.state !== 'PLAYING') return;
  const dist = Math.hypot(e.x - camera.position.x, e.z - camera.position.z);
  if (dist > BARK_RANGE) return;
  const idx = Math.floor(Math.random() * lines.length), text = lines[idx];
  const urgent = BARK_ALERT.has(k);
  game.barks.set(id, { text, until: performance.now() + 1800 + text.length * 45, alert: urgent });
  sayBark(k, idx, v | 0, e, dist);
});
function updateBarks() {
  const now = performance.now(), list = [];
  for (const [id, b] of game.barks) {
    const e = game.enemies.get(id);
    if (!e || now > b.until) { game.barks.delete(id); continue; }
    _pj.set(e.x, e.y + 2.05 * (e.scale || 1), e.z).project(camera);
    if (_pj.z > 1 || Math.abs(_pj.x) > 1.05 || Math.abs(_pj.y) > 1.05) continue;   // nur wenn er im Bild ist
    list.push({ key: id, x: (_pj.x * 0.5 + 0.5) * innerWidth, y: (-_pj.y * 0.5 + 0.5) * innerHeight, text: b.text, alert: b.alert,
      fade: Math.min(1, (b.until - now) / 300) });
  }
  hud.barks(game.state === 'PLAYING' ? list : []);
}

// ---------------------------------------------------------------- Markieren (mittlere Maustaste / P / Knopf 📍)
// Wie in PUBG/Apex: Blickpunkt markieren. Gegner oder Fahrzeug unter dem Fadenkreuz -> eigene Art.
game.pings = new Map();               // Spieler-ID -> { at, k, color, name, until }
const PING_LABEL = { enemy: 'GEGNER', go: 'HIERHIN', veh: 'FAHRZEUG', item: 'AUSRÜSTUNG' };
const PING_LIFE = { enemy: 8000, go: 15000, veh: 15000, item: 15000 };
function placePing() {
  if (game.state !== 'PLAYING' || game.me.dead) return;
  const o = camera.getWorldPosition(new THREE.Vector3()), d = camera.getWorldDirection(new THREE.Vector3());
  const wall = rayWorld(layout, o.x, o.y, o.z, d.x, d.y, d.z, 400);
  // naechstes Ding nahe am Blickstrahl (vor der Wand): erst Gegner, dann Fahrzeuge, dann Fundstuecke
  const near = (x, y, z, rad) => {
    const v = new THREE.Vector3(x - o.x, y - o.y, z - o.z), t = v.dot(d);
    if (t < 1 || t > wall + 1.5) return Infinity;
    return v.addScaledVector(d, -t).length() < rad + t * 0.025 ? t : Infinity;
  };
  let best = null, bt = Infinity;
  for (const e of game.enemies.values()) { if (e.dying) continue; const t = near(e.x, e.y + 1, e.z, 0.9); if (t < bt) { bt = t; best = { k: 'enemy', at: [e.x, e.y + 1.9, e.z] }; } }
  if (!best) for (const v of game.vehicles.values()) { if (v.dead) continue; const t = near(v.s.x, v.s.y + 0.8, v.s.z, 1.8); if (t < bt) { bt = t; best = { k: 'veh', at: [v.s.x, v.s.y + 2, v.s.z] }; } }
  if (!best) for (const k of game.pickups.values()) { const t = near(k.x, (k.y ?? 0) + 0.6, k.z, 0.6); if (t < bt) { bt = t; best = { k: 'item', at: [k.x, (k.y ?? 0) + 1.2, k.z] }; } }
  if (!best) {
    if (wall >= 400) { hud.notify('Zu weit weg zum Markieren', 1); return; }
    const p = o.addScaledVector(d, wall);
    best = { k: 'go', at: [p.x, p.y + 0.3, p.z] };
  }
  net.emit('ping', { at: best.at.map((n) => +n.toFixed(2)), k: best.k });
}
net.on('ping', ({ id, name, color, at, k }) => {
  game.pings.set(id, { at, k, color: hex(color), name, until: performance.now() + (PING_LIFE[k] || 12000) });
  audio.play(k === 'enemy' ? 'hit' : 'ui_click', k === 'enemy' ? 0.5 : 0.8, 0);
  if (id !== game.myId) hud.feed(`<b style="color:${hex(color)}">${esc(name)}</b>: ${k === 'enemy' ? '<b style="color:#ff4b3e">Gegner markiert!</b>' : `${PING_LABEL[k] === 'HIERHIN' ? 'Hierhin!' : `${PING_LABEL[k].toLowerCase()} markiert`}`}`);
});
/** Punkt auf den Bildschirm (ausserhalb des Bildes / hinter mir: an den Rand) */
const _pj = new THREE.Vector3();
function toScreen(x, y, z, m = 36) {
  _pj.set(x, y, z).project(camera);
  const W = innerWidth, H = innerHeight, behind = _pj.z > 1;
  let px = (_pj.x * 0.5 + 0.5) * W, py = (-_pj.y * 0.5 + 0.5) * H;
  if (behind) {
    px = W - px; py = H - py;
    const dx = px - W / 2, dy = Math.max(py - H / 2, 1);
    const k = Math.max(Math.abs(dx) / (W / 2 - m), Math.abs(dy) / (H / 2 - m)) || 1;
    px = W / 2 + dx / k; py = H / 2 + dy / k;
  }
  const edge = behind || px < m || px > W - m || py < m + 30 || py > H - m;
  return { x: Math.max(m, Math.min(W - m, px)), y: Math.max(m + 30, Math.min(H - m, py)), edge };
}
function updatePings() {
  const now = performance.now(), list = [];
  for (const [id, p] of game.pings) {
    if (now > p.until) { game.pings.delete(id); continue; }
    const s = toScreen(p.at[0], p.at[1], p.at[2]);
    list.push({ key: id, ...s, color: p.color, enemy: p.k === 'enemy', label: PING_LABEL[p.k] || 'HIER', name: p.name,
      dist: Math.round(Math.hypot(p.at[0] - player.pos.x, p.at[2] - player.pos.z)), fade: Math.min(1, (p.until - now) / 1500) });
  }
  hud.pings(game.state === 'PLAYING' ? list : []);
}

// ---------------------------------------------------------------- Radar gross/klein (antippen, Klick oder O)
function toggleRadar() {
  hud.setRadarBig(!hud.radarBig);
  touch.setRadarBig(hud.radarBig);
}
hud.mapImage = () => mapBaseImage();
$('radar').addEventListener('click', (e) => { e.stopPropagation(); toggleRadar(); });
$('radar').addEventListener('mousedown', (e) => e.stopPropagation());

// ---------------------------------------------------------------- Medi-Spritze
// Wird mitgenommen (Taste 6 / Knopf 💉). Ein Mitspieler direkt vor mir (verletzt oder am Boden) bekommt
// sie, sonst ich selbst: Waffe weg, Aermel hoch, Spritze in den Unterarm. Erst am Ende wird geheilt.
function medTarget() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  let best = null, bd = Infinity;
  for (const r of game.remotes.values()) {
    if (r.dead) continue;
    if (!r.downed && r.hp >= C.PLAYER_MAX_HEALTH) continue;
    const dx = r.pos.x - player.pos.x, dz = r.pos.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > C.MED.range || d < 0.01) continue;
    if ((dx * fx + dz * fz) / d < 0.2 && d > 1.2) continue;          // muss ungefaehr vor mir sein
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}
function startMed() {
  if (game.healing) { cancelMed('ABGEBROCHEN'); return; }
  if (!canAct()) return;
  const inVeh = game.myVeh && game.vehicles.get(game.myVeh.id);
  if ((inVeh && game.myVeh.seat === 0) || player.swimming || player.ladder) { hud.notify('Jetzt nicht – erst anhalten / aus dem Wasser', 1.4); return; }
  if ((game.me.meds || 0) <= 0) { hud.notify('Keine Medi-Spritze – in Häusern suchen (rotes Kreuz)', 1.8); return; }
  const mate = medTarget();
  if (!mate && game.me.hp >= C.PLAYER_MAX_HEALTH) { hud.notify('Du bist nicht verletzt', 1.2); return; }
  grenades.cancelAim(); game.nadeMode = null; game.firing = false; game.aiming = false; touch.setAim?.(false);
  const name = mate ? game.room?.players.find((p) => p.id === mate.id)?.name || 'Mitspieler' : null;
  game.healing = { t: 0, dur: mate ? C.MED.mateTime : C.MED.time, target: mate?.id || null, name, downed: !!mate?.downed };
  audio.play('reload', 0.5);
}
function cancelMed(why) {
  if (!game.healing) return;
  game.healing = null;
  if (why) hud.notify(`Spritze: ${why}`, 1.2);
}
function updateMed(dt, inVeh) {
  const h = game.healing;
  if (!h) return;
  if (game.me.downed || game.me.dead || (inVeh && game.myVeh.seat === 0) || player.swimming) { cancelMed('ABGEBROCHEN'); return; }
  if (h.target) {
    const r = game.remotes.get(h.target);
    if (!r || r.dead || Math.hypot(r.pos.x - player.pos.x, r.pos.z - player.pos.z) > C.MED.range + 0.8) { cancelMed('zu weit weg'); return; }
  }
  const before = h.t;
  h.t += dt;
  if (before < h.dur * 0.3 && h.t >= h.dur * 0.3) audio.play('empty', 0.5);           // Kappe abgeschnippt
  if (before < h.dur * 0.44 && h.t >= h.dur * 0.44) {                                    // Stich
    audio.play('hit', 0.35);
    if (!h.target) hud.heal();
  }
  if (h.t >= h.dur) {
    net.emit('med', { t: h.target });
    game.healing = null;
  }
}
net.on('medused', ({ by, to, byName, toName }) => {
  if (to === game.myId && by === game.myId) { hud.notify('+ GEHEILT', 1.2); hud.heal(); audio.play('pickup_health', 0.7); }
  else if (to === game.myId) { hud.banner(`${byName} hat dich verarztet`, '#7ed957', 1.6); hud.heal(); audio.play('pickup_health', 0.7); }
  else if (by === game.myId) { hud.notify(`${toName} verarztet`, 1.4); audio.play('pickup_health', 0.5); }
});

// ================================================================ Spielschleife
let lastNow = performance.now(), elapsed = 0;

// Automatische Bildqualitaet am Handy: laeuft es ueber ~2 s unter ~30 FPS, wird die Render-
// Aufloesung schrittweise gesenkt (schwache Android-Chips). Sichtbar mit ?diag.
const autoQ = { on: touchMode && !new URLSearchParams(location.search).has('voll'), acc: 0, n: 0, warm: 0, min: Q.prMin };
function autoQuality(rawMs) {
  if (!autoQ.on || document.hidden || rawMs > 250) return;   // Tab im Hintergrund / Ladehaenger ignorieren
  if ((autoQ.warm += rawMs) < 3000) return;                   // erst nach dem Einschwingen messen
  autoQ.acc += rawMs; autoQ.n++;
  if (autoQ.acc < 2000) return;
  const avg = autoQ.acc / autoQ.n;
  autoQ.acc = 0; autoQ.n = 0;
  const pr = renderer.getPixelRatio();
  if (avg > 34 && pr > autoQ.min + 0.01) {
    const next = Math.max(autoQ.min, +(pr - (avg > 60 ? 0.2 : 0.1)).toFixed(2));
    renderer.setPixelRatio(next);
    renderer.setSize(fitW, fitH);
    console.warn(`Grafik: ${Math.round(1000 / avg)} FPS -> Aufloesung ${next}`);
  }
}
let sendAcc = 0, hudAcc = 0, spectate = null;

// ---------------------------------------------------------------- Sitzhaltung im Fahrzeug
const SEAT_FEET = {
  jeep: [[0.16, -0.2, 0.5], [-0.16, -0.2, 0.5]],
  bike: [[0.21, -0.38, 0.02], [-0.21, -0.38, 0.02]],
  bike1: [[0.2, -0.3, 0.08], [-0.2, -0.3, 0.08]],
  boat: [[0.16, -0.3, 0.45], [-0.16, -0.3, 0.45]],
};
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
/** Pose fuer einen Sitzenden: Position, Ausrichtung (oder null = eigene Blickrichtung), Optionen fuer animate */
function seatPose(view, seat) {
  const type = view.type, drive = seat === 0, M = view.model;
  const pos = view.seatWorld(seat).add(_v.set(0, -0.18, 0));
  if (view.mg && seat === C.MG_SEAT[type]) {
    // Schuetze am MG: steht (Jeep) bzw. kniet (Boot), Haende an den Griffen, dreht sich mit
    M.root.updateMatrixWorld(true);
    return { pos: view.gunnerFeet(), quat: null, gunner: true, stance: type === 'boat' ? 'crouch' : 'stand',
      opts: { hands: view.mg.grips.map((g) => g.getWorldPosition(new THREE.Vector3())) } };
  }
  const opts = { drive, sitH: 0.26, lean: 0.05, feet: SEAT_FEET[type === 'bike' && seat === 1 ? 'bike1' : type] || SEAT_FEET.jeep, kneeOut: type === 'bike' ? 0.35 : 0.2 };
  if (type === 'bike') opts.lean = drive ? 0.5 : 0.2;
  if (drive && M.steeringWheel) {
    M.root.updateMatrixWorld(true);
    if (type === 'bike') opts.hands = [M.steeringWheel.localToWorld(new THREE.Vector3(0.36, 0.2, -0.12)), M.steeringWheel.localToWorld(new THREE.Vector3(-0.36, 0.2, -0.12))];
    else {
      const c = M.steeringWheel.getWorldPosition(new THREE.Vector3());
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(M.body.getWorldQuaternion(_q));
      opts.hands = [c.clone().addScaledVector(right, 0.17), c.clone().addScaledVector(right, -0.17)];
    }
  }
  // Becken + Beine immer in Fahrtrichtung (sonst haengen die Beine durch die Tuer)
  const quat = M.body.getWorldQuaternion(new THREE.Quaternion());
  return { pos, quat, opts };
}
/** Blickrichtung relativ zur Fahrtrichtung (fuer den Oberkoerper sitzender Mitfahrer) */
function relAim(yaw, view) {
  const a = yaw + Math.PI - view.s.yaw;
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function vehicleOf(id) {
  for (const v of game.vehicles.values()) { const s = v.seats.indexOf(id); if (s >= 0 && !v.dead) return [v, s]; }
  return null;
}

function updateRemotes(dt) {
  const t = Math.min(1, dt * 12);
  for (const r of game.remotes.values()) {
    const tg = r.target;
    if (r.first) { r.pos.set(tg.x, tg.y, tg.z); r.yaw = tg.yaw; r.first = false; }
    const before = r.pos.clone();
    r.pos.x += (tg.x - r.pos.x) * t; r.pos.y += (tg.y - r.pos.y) * t; r.pos.z += (tg.z - r.pos.z) * t;
    let dy = tg.yaw - r.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    r.yaw += dy * t;
    r.pitch += (tg.pitch - r.pitch) * t;
    const sp = Math.hypot(r.pos.x - before.x, r.pos.z - before.z) / Math.max(dt, 1e-3);
    r.speed += (sp - r.speed) * Math.min(1, dt * 8);
    const root = r.model.root;
    root.visible = !r.dead;
    root.position.copy(r.pos);
    root.rotation.set(0, r.yaw + Math.PI, 0);
    const rv = !r.downed && !r.dead && vehicleOf(r.id);
    if (rv) {
      const sp = seatPose(rv[0], rv[1]);
      root.position.copy(sp.pos);
      if (sp.quat) root.quaternion.copy(sp.quat);
      if (sp.gunner) { rv[0].aimMG(r.yaw, r.pitch, dt); r.model.animate(dt, 0, 0, sp.stance, false, 0, sp.opts); }
      else { sp.opts.aimYaw = relAim(r.yaw, rv[0]); r.model.animate(dt, 0, sp.opts.drive ? 0 : r.pitch, 'sit', false, 0, sp.opts); }
    } else if (r.downed) {
      r.model.animate(dt, 0, 0, 'prone');
      r.model.body.rotation.x = -Math.PI / 2 + 0.1;
      r.model.body.position.set(0, 0.3, 0.8);
    } else {
      const mv = Math.atan2(r.pos.x - before.x, r.pos.z - before.z) - (r.yaw + Math.PI);
      r.model.animate(dt, r.speed, r.pitch, r.stance, false, mv);
    }
    r.tag.position.y = r.downed ? 0.9 : r.stance === 'prone' ? 0.9 : r.stance === 'swim' || r.stance === 'dive' ? 2.0 : r.stance === 'crouch' ? 1.6 : 2.25;
    r.tag.material.color.setHex(r.downed ? 0xff6655 : 0xffffff);
  }
}

// ---- Zielfernrohr-Blitzen: Scharfschuetze, der gleich schiesst, ist als heller Lichtpunkt am Kopf zu sehen
let glintTex = null;
function makeGlint() {
  if (!glintTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.18, 'rgba(255,250,220,0.9)'); rg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(255,255,255,0.85)';                       // Strahlen (Stern)
    g.fillRect(0, 31, 64, 2); g.fillRect(31, 0, 2, 64);
    glintTex = new THREE.CanvasTexture(c);
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: 0xfff2cc, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: false }));
  sp.renderOrder = 5;
  scene.add(sp);
  return sp;
}

// Taschenlampen der Gegner bei Nacht: durchscheinender Lichtkegel + heller Punkt (keine echten Lichter -> Handy bleibt fluessig)
const torchGeo = new THREE.ConeGeometry(1.3, 9, 16, 1, true).translate(0, -4.5, 0).rotateX(-Math.PI / 2 - 0.2);
const torchMat = new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0.055, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const torchDot = new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false });
function enemyTorch(e) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(torchGeo, torchMat));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), torchDot));
  g.position.set(0.18, 1.32, 0.35);
  e.model.root.add(g);
  return g;
}
function updateEnemies(dt) {
  const t = Math.min(1, dt * 10);
  for (const e of game.enemies.values()) {
    const tg = e.target;
    const px = e.x, pz = e.z;
    e.x += (tg.x - e.x) * t; e.y += (tg.y - e.y) * t; e.z += (tg.z - e.z) * t;
    let dy = tg.yaw - e.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    e.yaw += dy * Math.min(1, dt * 8);
    const sp = Math.hypot(e.x - px, e.z - pz) / Math.max(dt, 1e-3);
    e.model.root.position.set(e.x, e.y, e.z);
    e.model.root.rotation.y = e.yaw;
    // viele Soldaten auf der Insel: weit weg nicht zeichnen, seltener animieren, kein Schatten
    const camD = Math.hypot(e.x - camera.position.x, e.z - camera.position.z);
    e.model.root.visible = camD < (touchMode ? 140 : 190);
    const wantShadow = camD < 45;
    if (e.shadowOn !== wantShadow) { e.shadowOn = wantShadow; e.model.root.traverse((o) => { if (o.isMesh) o.castShadow = wantShadow; }); }
    e.animAcc = (e.animAcc || 0) + dt;
    e.skipAnim = !e.model.root.visible || (camD > 60 && (e.animN = ((e.animN || 0) + 1) % 3) !== 0);
    const mvA = sp > 0.3 ? Math.atan2(e.x - px, e.z - pz) - e.yaw : 0;
    e.model.setLowered?.(e.reloading);                                    // beim Nachladen Waffe gesenkt
    const lampOn = VehicleView.night > 0.45 && e.w !== -1;
    if (lampOn && !e.torch) e.torch = enemyTorch(e);
    if (e.torch) { e.torch.visible = lampOn; e.torch.position.y = e.crouch ? 0.95 : 1.32; }
    if (e.sights || e.glint) {
      e.glint ??= makeGlint();
      e.glintK = Math.max(0, Math.min(1, (e.glintK || 0) + (e.sights ? dt * 3 : -dt * 5)));
      e.glint.visible = e.glintK > 0.01;
      const fy = e.yaw, k = e.glintK * (0.75 + 0.25 * Math.sin(performance.now() / 70));
      e.glint.position.set(e.x + Math.sin(fy) * 0.25, e.y + (e.crouch ? 1.05 : 1.6) * (e.model.root.scale.y || 1), e.z + Math.cos(fy) * 0.25);
      e.glint.scale.setScalar(0.07 * k);
    }
    if (!e.skipAnim) { e.model.animate(Math.min(0.25, e.animAcc), e.moving ? Math.max(sp, 1.5) : sp, e.aim, e.vaulting || e.crouch ? 'crouch' : 'stand', false, mvA); e.animAcc = 0; }
    // Schritte naher Gegner hoeren
    if (e.moving) {
      e.stepT -= dt;
      if (e.stepT <= 0) {
        e.stepT = e.w === -1 ? 0.62 : 0.45;
        audio.playAt(`step${1 + Math.floor(Math.random() * 4)}`, e.x, e.y, e.z, { maxDist: 22, volume: e.w === -1 ? 0.75 : 0.4 });
      }
    }
  }
  for (let i = game.dying.length - 1; i >= 0; i--) {
    const e = game.dying[i];
    e.dieT += dt;
    e.model.animate(dt, 0, 0, 'stand', true);
    // 1) Knie knicken ein (0-0,3 s), 2) Sturz mit Beschleunigung und kleinem Nachfedern, 3) liegen bleiben
    const knees = Math.min(1, e.dieT / 0.3);
    const f = THREE.MathUtils.clamp((e.dieT - 0.18) / 0.55, 0, 1);
    const fall = f * f * (f < 0.85 ? 1 : 1 + Math.sin((f - 0.85) / 0.15 * Math.PI) * 0.04);
    const b = e.model.body;
    b.position.y = -0.35 * knees * (1 - f * 0.6);
    b.position.z = e.dieDir * -0.25 * f;
    b.rotation.x = e.dieDir * fall * (Math.PI / 2 - 0.08);
    b.rotation.z = e.dieRoll * fall;
    // Leichen bleiben liegen (Gegner koennen sie finden), erst spaeter versinken sie
    if (e.dieT > C.CORPSE.stay - 1.2) e.model.root.position.y = e.y - (e.dieT - (C.CORPSE.stay - 1.2)) * 1.6 * e.scale;
    if (e.dieT > C.CORPSE.stay) { scene.remove(e.model.root); e.model.dispose(); game.dying.splice(i, 1); }
  }
}

function updatePickups(dt, t) {
  for (const pk of game.pickups.values()) {
    pk.age = (pk.age || 0) + dt;
    pk.inner.rotation.y += dt * (pk.kind === 'weapon' ? 0.9 : 1.6);
    pk.inner.position.y = (pk.kind === 'weapon' ? 0.55 : 0.6) + Math.sin(t * 3 + pk.id) * 0.08;
    const left = C.PICKUP_LIFETIME - pk.age;
    pk.inner.visible = pk.spot !== undefined || left > 5 || Math.floor(pk.age * 8) % 2 === 0;
  }
}

// Leistungsmessung (?diag oder window.__wbPerf): Bilder/s, Rechenzeit, Zeichenaufrufe, Dreiecke
const perf = { on: new URLSearchParams(location.search).has('diag'), n: 0, js: 0, t0: performance.now(), calls: 0, tris: 0, el: null, last: '' };
if (perf.on) { renderer.info.autoReset = false; window.__wbScene = scene; window.__wbCam = camera; window.__wbRenderer = renderer; }
function frame() {
  requestAnimationFrame(frame);
  if (!perf.on) { frameInner(); return; }
  renderer.info.reset();
  const a = performance.now();
  frameInner();
  const b = performance.now();
  perf.js += b - a; perf.n++; perf.calls += renderer.info.render.calls; perf.tris += renderer.info.render.triangles;
  if (b - perf.t0 > 1000) {
    const n = perf.n;
    perf.last = `${Math.round(n * 1000 / (b - perf.t0))} FPS | Bild ${((b - perf.t0) / n).toFixed(0)} ms | CPU ${(perf.js / n).toFixed(1)} ms | Aufrufe ${Math.round(perf.calls / n)} | Dreiecke ${Math.round(perf.tris / n / 1000)}k | Aufl. ${renderer.getPixelRatio()} (${renderer.domElement.width}x${renderer.domElement.height})`;
    window.__wbPerf = perf.last;
    if (!perf.el) {
      perf.el = document.createElement('div');
      perf.el.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99999;padding:2px 8px;background:rgba(0,0,0,.75);color:#ff6;font:11px monospace;pointer-events:none;border-radius:4px;white-space:nowrap';
      document.body.appendChild(perf.el);
    }
    perf.el.textContent = perf.last;
    perf.n = 0; perf.js = 0; perf.calls = 0; perf.tris = 0; perf.t0 = b;
  }
}
let shadowFrame = 0;
function frameInner() {
  fitRenderer();
  // Handy: Schattenkarte nur jedes zweite Bild neu zeichnen (halbiert den Schatten-Durchgang)
  if (touchMode && Q.shadows === 'half') { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = (shadowFrame++ & 1) === 0; }
  const now = performance.now();
  autoQuality(now - lastNow);
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;
  elapsed += dt;
  const t = elapsed;
  updateEffects(dt);

  if (game.state !== 'PLAYING') {
    menuAngle += dt * 0.05;
    camera.position.set(Math.cos(menuAngle) * 175, 70, Math.sin(menuAngle) * 175);
    if (fpArms.rig) fpArms.rig.visible = false;
    camera.lookAt(0, 2, 0);
    weather.update(dt, t);
    world.update(t, { x: 0, y: 0, z: 0 });
    if (localModel) localModel.root.visible = false;
    weapons.holder.visible = false;
    renderer.render(scene, camera);
    return;
  }

  const me = game.me;
  const alive = !me.downed && !me.dead;
  const controls = inputActive();
  player.aiming = game.aiming && alive;
  const inVeh = game.myVeh && game.vehicles.get(game.myVeh.id);
  const driver = !!inVeh && game.myVeh.seat === 0;
  if (inVeh && (!alive || inVeh.dead)) { setMyVehicle(null); }
  player.update(dt, controls && alive);
  if (!player.inVehicle) collideWithVehicles();
  // Jeep fahren (nur der Fahrer rechnet die Physik)
  if (inVeh && driver) {
    const k = player.keys, st = touch.stick;
    driveInput = controls ? {
      throttle: (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) || -(st.z || 0),
      steer: (k.has('KeyA') ? 1 : 0) - (k.has('KeyD') ? 1 : 0) || -(st.x || 0),
      handbrake: k.has('Space'),
    } : { throttle: 0, steer: 0, handbrake: true };
    drive.flat = inVeh.flat;
    if (inVeh.type === 'boat') boatStep(drive, driveInput, dt, performance.now() / 1000);
    else {
      // kleine Baeume, Kisten, Faesser umfahren (vor der Kollision pruefen)
      if (Math.abs(drive.speed) > C.BREAK_SPEED) {
        const fx = Math.sin(drive.yaw), fz = Math.cos(drive.yaw), dir = Math.sign(drive.speed);
        const ax = drive.x + (drive.vx || 0) * dt * 2, az = drive.z + (drive.vz || 0) * dt * 2;
        for (const i of breakablesNear(layout, ax + fx * 1.25 * dir, az + fz * 1.25 * dir, 1.15, drive.y + 0.3)) {
          const o = layout.obstacles[i];
          if (o.brk === 'tree' && inVeh.type === 'bike') continue;
          const mvx = fx * dir, mvz = fz * dir;
          breakables.breakIt(i, mvx, mvz, Math.abs(drive.speed));
          net.emit('break', { i });
          const k = o.brk === 'tree' ? 0.78 : 0.9;           // bremst etwas ab
          drive.vx *= k; drive.vz *= k; drive.speed *= k;
          drive.landed = (drive.landed || 0) + (o.brk === 'tree' ? 1 : 0.5);
        }
      }
      driveStep(drive, driveInput, dt, layout, inVeh.T);
    }
    inVeh.update(dt, drive);
    // Kamera dreht langsam hinter den Jeep zurueck
    if (Math.abs(drive.speed) > 2) {
      const want = drive.yaw + Math.PI, d = Math.atan2(Math.sin(want - player.yaw), Math.cos(want - player.yaw));
      player.yaw += d * Math.min(1, dt * 1.6);
    }
  }
  for (const v of game.vehicles.values()) if (!(driver && v === inVeh)) v.update(dt);
  if (inVeh) {
    const seat = inVeh.seatWorld(game.myVeh.seat);
    player.pos.set(seat.x, seat.y - 0.18, seat.z);
    if (weapons.mounted && inVeh.mg) player.pos.copy(inVeh.gunnerFeet());          // hinter dem MG
    engine.update(driver ? drive.speed : inVeh.s.speed, driver ? driveInput.throttle : 0, inVeh.type, driver ? drive.skid || 0 : 0);
  }
  const swim = (player.swimming || !!player.ladder) && !inVeh;      // schwimmt oder klettert: keine Waffe
  const climbing = !!player.ladder && !inVeh;
  updateMed(dt, inVeh);
  const healing = game.healing;
  // Granate in der Hand (Platz 4/5), waehrend der Wurfbewegung noch sichtbar
  weapons.setNade(alive && !healing && !weapons.mounted ? game.nadeMode || ((weapons.throwT || 0) > 0 ? weapons.nadeView : null) : null);
  weapons.update(dt, game.firing && controls && !driver && !swim && !healing, game.aiming && controls && !driver && !swim && !healing && !weapons.nadeView, alive && !driver && !swim);
  const fpVisible = alive && player.view === 'first' && !weapons.scoped && !driver && !swim && (!weapons.mounted || !!healing);
  // eigenes MG folgt der Blickrichtung
  if (inVeh?.mg && game.myVeh.seat === C.MG_SEAT[inVeh.type]) inVeh.aimMG(player.yaw, player.pitch + player.recoil, dt);
  breakables.update(dt);
  grenades.update(dt);
  player.scoped = weapons.scoped;

  let focus;
  if (me.dead) {
    // Zuschauer: einem lebenden Mitspieler folgen
    const mates = [...game.remotes.values()].filter((r) => !r.dead && !r.downed);
    if (!spectate || !mates.includes(spectate)) spectate = mates[0] || null;
    if (spectate) {
      const a = t * 0.3;
      camera.position.set(spectate.pos.x + Math.cos(a) * 6, spectate.pos.y + 4, spectate.pos.z + Math.sin(a) * 6);
      camera.lookAt(spectate.pos.x, spectate.pos.y + 1.2, spectate.pos.z);
      focus = spectate.pos;
    } else {
      focus = player.placeCamera('downed');
    }
  } else {
    focus = player.placeCamera(me.downed ? 'downed' : 'normal');
    if (driver) {
      // Verfolger-Kamera hinter dem Jeep (Maus schaut sich um)
      const target = new THREE.Vector3(drive.x, drive.y + 1.7, drive.z);
      const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
      // nicht durch Felsen/Haeuser hindurch: Abstand per Strahl begrenzen
      const back = dir.clone().negate();
      const hit = rayWorld(layout, target.x, target.y, target.z, back.x, back.y, back.z, 7);
      camera.position.copy(target).addScaledVector(back, Math.min(7, hit - 0.4));
      const gy = heightAt(camera.position.x, camera.position.z) + 0.6;
      if (camera.position.y < gy) camera.position.y = gy;
      focus = target;
    }
  }
  if (driver || swim || weapons.mounted || healing) weapons.holder.visible = false;
  // Sichtfeld beim Zielen
  const spec = weapons.spec;
  const fov = THREE.MathUtils.lerp(C.FOV_NORMAL, spec.scope ? C.FOV_SCOPE : C.FOV_AIM, weapons.aim) + (player.sprinting ? 6 : 0);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 14); camera.updateProjectionMatrix(); }

  fpArms.update(dt, camera, player.yaw, weapons, fpVisible, healing);

  // eigene Figur (nur in 3rd-Person sichtbar)
  if (localModel) {
    localModel.root.visible = (player.view === 'third' || driver) && !me.dead;
    localModel.setWeapon?.(weapons.spec.name);
    localModel.root.position.copy(player.pos);
    localModel.root.rotation.set(0, player.yaw + Math.PI, 0);
    if (climbing) localModel.root.rotation.set(0, player.ladderYaw + Math.PI, 0);
    const mySeat = inVeh && !me.downed ? seatPose(inVeh, game.myVeh.seat) : null;
    if (mySeat) {
      localModel.root.position.copy(mySeat.pos);
      if (mySeat.quat) localModel.root.quaternion.copy(mySeat.quat);
      if (mySeat.gunner) localModel.animate(dt, 0, 0, mySeat.stance, false, 0, mySeat.opts);
      else { mySeat.opts.aimYaw = relAim(player.yaw, inVeh); localModel.animate(dt, 0, mySeat.opts.drive ? 0 : player.pitch, 'sit', false, 0, mySeat.opts); }
    } else {
      if (game.firing || game.aiming) localModel.raise?.(0.6);
      localModel.animate(dt, player.speedNow, player.pitch, me.downed ? 'prone' : climbing ? 'climb' : swim ? (player.underwater ? 'dive' : 'swim') : player.stance, false,
        Math.atan2(player.vel.x, player.vel.y) - (player.yaw + Math.PI));
    }
  }

  audio.listener = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  {
    // Umgebungsgeraeusche: Brandung lauter an der Kueste, gedaempft in Haeusern
    const r = Math.hypot(camera.position.x, camera.position.z);
    const shore = Math.max(0, 1 - Math.abs(r - (C.ISLAND_RADIUS + 1)) / 28);
    const inside = zoneOf(layout, player.pos.x, player.pos.y, player.pos.z) !== 'out';
    audio.updateAmbient(dt, { shore, land: r < C.ISLAND_RADIUS - 4 ? 1 : 0, inside, height: camera.position.y, rain: weather.info.rain, night: weather.info.night });
  }
  updateRemotes(dt);
  updateEnemies(dt);
  updatePickups(dt, t);
  const env = weather.update(dt, t);
  // Nachtsicht hellt nachts stark auf (tagsueber nur leicht -> blendet nicht voellig)
  renderer.toneMappingExposure = baseExposure * (nvg.on ? 1.3 + 5.5 * env.night : 1);
  // Kamera unter Wasser: dichter blauer Nebel, dumpfer Ton
  const camUnder = camera.position.y < C.WATER_LEVEL - 0.05 && heightAt(camera.position.x, camera.position.z) < C.WATER_LEVEL;
  if (camUnder) { scene.fog.color.setRGB(0.04, 0.17, 0.2).multiplyScalar(1 - env.night * 0.7); scene.fog.density = 0.11; }
  uwOverlay.style.display = camUnder ? 'block' : 'none';
  audio.setMuffle?.(camUnder);
  VehicleView.night = env.night;
  updateVehicleFx(dt);
  // Scheinwerfer/Suchscheinwerfer nachts, wenn ich im Fahrzeug sitze
  if (inVeh && env.night > 0.2 && !inVeh.dead && inVeh.model.headlightPos) {
    inVeh.model.headlightPos.getWorldPosition(headLight.position);
    const f = new THREE.Vector3(Math.sin(inVeh.s.yaw), -0.12, Math.cos(inVeh.s.yaw));
    headLight.target.position.copy(headLight.position).addScaledVector(f, 20);
    headLight.intensity = 110 * env.night;
  } else headLight.intensity = 0;
  world.update(t, focus);

  // Wiederbeleben-Hinweis
  let near = null;
  if (alive) {
    for (const r of game.remotes.values()) {
      if (r.downed && Math.hypot(r.pos.x - player.pos.x, r.pos.z - player.pos.z) <= C.REVIVE_RADIUS) { near = r; break; }
    }
  }
  const mUse = alive && !near ? missionUse() : null;
  const using = (!!near || !!mUse) && (player.keys.has('KeyE') || touch.use);
  if (touchMode) { touch.showUse(!!near || !!mUse); touch.setWeaponName(weapons.spec.name); if (touch.useBtn) touch.useBtn.textContent = mUse ? 'E HALTEN' : 'E HELFEN'; }
  if (game.healing) {
    const h = game.healing;
    hud.prompt(`${h.target ? (h.downed ? `Spritze: ${esc(h.name)} wiederbeleben` : `Verarzte ${esc(h.name)}`) : 'Spritze setzen'} …<div class="bar"><div style="width:${Math.round((h.t / h.dur) * 100)}%"></div></div>`);
  } else if (mUse) {
    hud.prompt(using ? `${mUse.text[0].toUpperCase() + mUse.text.slice(1)} …<div class="bar"><div style="width:${Math.round(mUse.prog * 100)}%"></div></div>`
      : `<b>E</b> halten: ${mUse.text}`);
  } else if (near) {
    const name = game.room?.players.find((p) => p.id === near.id)?.name || 'Mitspieler';
    hud.prompt(using ? `Belebe ${esc(name)} wieder …<div class="bar"><div style="width:${Math.round(near.revive * 100)}%"></div></div>`
      : `<b>E</b> halten: ${esc(name)} wiederbeleben`);
  } else if (inVeh) {
    const kmh = Math.round(Math.abs((driver ? drive.speed : inVeh.s.speed) * 3.6));
    hud.prompt(`${driver ? (inVeh.type === 'boat' ? 'STEUERMANN' : 'FAHRER') : 'MITFAHRER'} · <b>${kmh} km/h</b> · <b>F</b> aussteigen · ${C.VEHICLE_NAMES[inVeh.type] || 'Jeep'} ${Math.max(0, Math.round((inVeh.hp / inVeh.T.hp) * 100))} %`);
  } else {
    const nv = alive && nearestVehicle();
    hud.prompt(nv ? `<b>F</b>: ${nv.type === 'boat' ? 'ins Boot' : nv.type === 'bike' ? 'aufs Motorrad' : 'in den Jeep'} ${nv.type === 'bike' ? 'aufsteigen' : 'einsteigen'}${nv.seats.filter((q) => q).length ? ` (${nv.seats.filter((q) => !q).length} frei)` : ''}`
      : climbing ? `LEITER · <b>W</b>/<b>S</b> hoch/runter · <b>Leertaste</b> abspringen`
      : alive && player.ladderNear() ? (player.ladderNear().up ? `<b>W</b>: Leiter hochklettern` : `<b>S</b>: Leiter runterklettern`)
      : alive && player.windowAhead() ? `<b>${touchMode ? 'Springen' : 'Leertaste'}</b>: durchs Fenster klettern`
      : swim && alive ? (player.underwater ? `TAUCHEN · <b>${touchMode ? '⤒' : 'Leertaste'}</b> auftauchen` : `SCHWIMMEN · <b>${touchMode ? 'Ducken' : 'C'}</b> abtauchen`) : '');
  }
  if (touchMode) {
    const nv2 = !inVeh && alive && nearestVehicle();
    touch.showVehicle(inVeh ? 'AUSSTEIGEN' : nv2 ? (nv2.type === 'boat' ? 'BOOT' : nv2.type === 'bike' ? 'MOTORRAD' : 'JEEP') : '');
    const st = inVeh && alive ? seatTarget() : null;
    touch.showSeat(st === null ? '' : seatLabel(st, inVeh));
  }

  // Sturz -> Fallschaden beim Host
  if (player.fallImpact) { if (!inVeh) net.emit('fall', { v: +player.fallImpact.toFixed(2) }); player.fallImpact = 0; }
  // Position an den Server
  sendAcc += dt;
  if (sendAcc >= 1 / C.CLIENT_SEND_RATE) {
    sendAcc = 0;
    net.emit('state', {
      p: [+player.pos.x.toFixed(2), +player.pos.y.toFixed(2), +player.pos.z.toFixed(2)],
      yaw: +(climbing ? player.ladderYaw : player.yaw).toFixed(3), pitch: +player.pitch.toFixed(3), st: climbing ? 'climb' : swim ? (player.underwater ? 'dive' : 'swim') : player.stance,
      sp: player.sprinting, w: weapons.index, inv: weapons.inventory(), gr: [grenades.count, grenades.smoke], nv: nvg.owned,
      n: !player.onGround || !player.moving || inVeh || swim || player.stance !== 'stand' ? 0 : player.sprinting ? 2 : 1, u: using, uw: player.underwater && !inVeh,
      v: driver ? [drive.x, drive.y, drive.z, drive.yaw, drive.pitch, drive.roll, drive.speed].map((n) => +n.toFixed(3)) : undefined,
    });
  }

  player.weaponSpeed = (weapons.mounted ? 1 : weapons.spec.speed || 1) * (game.healing ? 0.45 : 1);
  // HUD
  hud.setWeapon(weapons);
  hudAcc += dt;
  if (hudAcc > 0.1) {
    hudAcc = 0;
    hud.setHealth(me.hp);
    hud.setStamina(player.stamina);
    hud.setArmor?.(me.armor || 0);
    $('nades').textContent = `GRANATEN ${grenades.count} · RAUCH ${grenades.smoke}`;
    if (grenades.aiming && !canThrow()) grenades.cancelAim();
    hud.setAir?.(player.air, player.swimming && !inVeh);
    hud.setStance(player.stance, player.sprinting,
      inVeh ? (game.myVeh.seat === 0 ? 'FAHRER' : game.myVeh.seat === C.MG_SEAT[inVeh.type] ? 'BORD-MG' : 'MITFAHRER')
        : player.diving ? 'TAUCHEN' : player.swimming ? 'SCHWIMMEN' : player.ladder ? 'KLETTERN' : null);
    updateMissionHud();
    { const ic = { clear: '☀', cloudy: '☁', rain: '🌧', fog: '🌫' }[env.weather] || ''; const nm = C.WEATHER_NAMES[env.weather] || '';
      document.getElementById('clock').textContent = `${clockText(env.hour)} · ${env.night > 0.5 ? '☾ Nacht' : ic + ' ' + nm}${env.night > 0.5 && env.rain > 0.5 ? ' · 🌧 Regen' : ''}${env.night > 0.6 && !weather.torchOn && !touchMode ? ' · L = Taschenlampe' : ''}`; }
    if (touchMode) { touch.showTorch(env.night > 0.4 || weather.torchOn, weather.torchOn); touch.showNvg(nvg.owned, nvg.on); }
    hud.setScores(game.teamScore, me.score, me.combo);
    hud.setBoss(game.boss);
    hud.team(game.playersInfo, game.myId, voice.sending ? new Set([...game.talking, game.myId]) : game.talking);
    hud.scoreboard(game.showScores, game.playersInfo);
    hud.downed(me.downed, me.revive > 0 ? 'Du wirst wiederbelebt …'
      : `${game.lastDown ? `Erwischt von: ${game.lastDown} · ` : ''}Ein Mitspieler kann dich mit E wiederbeleben (${Math.ceil(me.downedT)} s)`, me.revive);
    game.enemyNades = (game.enemyNades || []).filter((n) => (n.t -= dt) > 0);
      hud.drawRadar(player.pos, player.yaw, game.playersInfo.filter((p) => p.id !== game.myId), missionUI.goal, missionUI.extract, [...game.pings.values()]);
    if (touchMode) touch.setMeds(me.meds || 0, !!game.healing);
    if (touchMode) { touch.root.querySelector('#t-nade').classList.toggle('on', game.nadeMode === 'frag'); touch.root.querySelector('#t-smoke').classList.toggle('on', game.nadeMode === 'smoke'); }
  }
  updateObjMarker();
  updatePings();
  updateBarks();
  voice.update();
  // Sperr-Meldung nur kurz nach dem Druecken (nicht dauerhaft mitten im Bild); Details im Pause-Menue
  { const mi = $('mic-ind'), show = voice.sending || (voice.ptt && voice.micState === 'asking') ||
      (voice.micState === 'denied' && (voice.ptt || performance.now() - (voice.deniedAt || 0) < 3500));
    mi.classList.toggle('hidden', !show);
    mi.classList.toggle('denied', voice.micState === 'denied');
    const t = voice.micState === 'denied' ? '🎙 Mikrofon gesperrt · Hilfe im Pause-Menü' : voice.micState === 'asking' ? '🎙 MIKROFON ERLAUBEN …' : '🎙 FUNK';
    if (mi.textContent !== t) mi.textContent = t; }

  // Test-Kamera (nur ?debug): frei gesetzte Beobachtung fuer automatisierte Tests
  if (game.debugCam) { camera.position.copy(game.debugCam.pos); camera.lookAt(game.debugCam.look); weapons.holder.visible = false; if (fpArms.rig) fpArms.rig.visible = false; }
  renderer.render(scene, camera);
  renderViewModel();
}

// ---------------------------------------------------------------- Viewmodel (Waffe + Arme)
// Wie in CS/PUBG/Battlefield: Waffe und Arme in einem zweiten Durchgang mit eigenem, engerem Bildwinkel.
// Weniger Weitwinkel-Verzerrung (keine riesigen Aermel am Bildrand) und die Waffe steckt nie in Waenden.
const VM_LAYER = 1, VM_FOV = 60;
const vmCam = new THREE.PerspectiveCamera(VM_FOV, 1, 0.02, 20);
vmCam.layers.set(VM_LAYER);
let vmLightT = 0;
const markVM = (o) => o?.traverse((c) => { if (c.layers.mask !== 1 << VM_LAYER) c.layers.set(VM_LAYER); });
function renderViewModel() {
  if (game.state !== 'PLAYING' || game.debugCam) return;
  markVM(weapons.holder); markVM(fpArms.rig); markVM(fpArms.syr);
  // Lichter muessen auch auf dem Viewmodel-Layer leuchten (neue Lichter: einmal pro Sekunde nachziehen)
  if ((vmLightT -= 1) <= 0) { vmLightT = 60; scene.traverse((o) => { if (o.isLight) o.layers.enable(VM_LAYER); }); }
  camera.updateMatrixWorld();
  camera.matrixWorld.decompose(vmCam.position, vmCam.quaternion, vmCam.scale);
  vmCam.aspect = camera.aspect;
  vmCam.fov = VM_FOV + (Math.max(camera.fov, C.FOV_AIM) - VM_FOV) * weapons.aim;   // beim Zielen wie die Hauptkamera
  vmCam.updateProjectionMatrix();
  const bg = scene.background, ac = renderer.autoClear, su = renderer.shadowMap.autoUpdate;
  scene.background = null; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
  scene.matrixWorldAutoUpdate = false;   // Matrizen sind vom Hauptdurchgang schon aktuell (spart einen ganzen Szenen-Durchlauf)
  renderer.clearDepth();
  renderer.render(scene, vmCam);
  scene.matrixWorldAutoUpdate = true;
  scene.background = bg; renderer.autoClear = ac; renderer.shadowMap.autoUpdate = su;
}
frame();
