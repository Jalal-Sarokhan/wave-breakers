// HUD: Leben, Ausdauer, Munition, Welle, Punkte, Team-Liste, Radar, Meldungen.
import * as C from '../../shared/config.js';

const $ = (id) => document.getElementById(id);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export class HUD {
  constructor() {
    this.el = $('hud');
    this.timers = {};
    const slots = $('slots');
    // 5 Plaetze: 1 Messer, 2 Pistole, 3 Hauptwaffen, 4 Granate, 5 Rauch
    slots.innerHTML = [1, 2, 3, 4, 5].map((n) => `<div class="slot" id="slotn${n}"><b>${n}</b><span class="sl"></span></div>`).join('');
    this.slotImg = {};
    this.radar = $('radar').getContext('2d');
  }

  show(v) { this.el.classList.toggle('hidden', !v); }

  setHealth(hp) {
    $('hp-fill').style.width = `${Math.max(0, hp)}%`;
    $('hp-num').textContent = Math.max(0, Math.ceil(hp));
    // unter 30 Leben: pulsierender roter Rand (am Boden zeigt das eigene Overlay den Zustand)
    const low = hp > 0 && hp < 30;
    const el = $('lowhp');
    el.classList.toggle('on', low);
    if (low) el.style.setProperty('--lowhp', (0.35 + 0.65 * (1 - hp / 30)).toFixed(2));
  }
  setAir(a, show) {
    const row = $('air-row'); if (!row) return;
    row.style.display = show || a < C.AIR_TIME - 0.1 ? '' : 'none';
    $('air-fill').style.width = `${(100 * a) / C.AIR_TIME}%`;
    row.classList.toggle('low', a < 6);
  }
  setArmor(a) {
    const row = $('ar-row');
    if (!row) return;
    row.style.display = a > 0 ? '' : 'none';
    $('ar-fill').style.width = `${Math.min(100, (100 * a) / C.ARMOR.max)}%`;
    $('ar-num').textContent = Math.ceil(a);
  }
  setStamina(s) { $('st-fill').style.width = `${(100 * s) / C.STAMINA_MAX}%`; }
  /** Haltung; mode (Fahrzeug, Schwimmen, Leiter) hat Vorrang vor stehen/geduckt/liegend. */
  setStance(st, sprint, mode = null) {
    $('stance').textContent = mode || (sprint ? 'SPRINTEN' : { stand: 'STEHEN', crouch: 'GEDUCKT', prone: 'LIEGEND' }[st]);
  }

  setWeapon(w) {
    const i = w.index;
    if (w.mounted) {
      $('weapon-name').textContent = 'BORD-MG';
      $('ammo-mag').textContent = '∞';
      $('ammo-res').textContent = w.overheat > 0 ? ' ÜBERHITZT' : ` HITZE ${Math.round(w.heat * 100)} %`;
      $('reload-hint').classList.add('hidden');
      $('crosshair').style.opacity = 1;
      $('scope').classList.add('hidden');
      return;
    }
    $('weapon-name').textContent = w.spec.name;
    $('ammo-mag').textContent = w.spec.melee ? '—' : w.reloading > 0 ? '…' : w.mags[i];
    $('ammo-res').textContent = w.spec.melee ? '' : w.reserves[i] === null ? '/ ∞' : `/ ${w.reserves[i]}`;
    $('reload-hint').classList.toggle('hidden', !(w.mags[i] === 0 && w.reserves[i] !== 0 && w.reloading <= 0));
    const g = w.game.grenades, mode = w.game.nadeMode;
    const sec = w.owned.findIndex((o, k) => o && C.isSecondary(k));
    const prim = w.owned.map((o, k) => (o && C.isPrimary(k) ? k : -1)).filter((k) => k >= 0);
    const pShow = prim.includes(i) ? i : prim[0] ?? -1;
    const img = (k) => (k >= 0 ? `url(${import.meta.env.BASE_URL}img/${C.WEAPONS[k].image}.${C.WEAPONS[k].melee ? 'svg' : 'png'})` : 'none');
    const set = (n, { k = -1, on, locked, empty, label = '' }) => {
      const s = $(`slotn${n}`);
      const bg = img(k);
      if (this.slotImg[n] !== bg) { s.style.backgroundImage = bg; this.slotImg[n] = bg; }
      s.classList.toggle('on', !!on); s.classList.toggle('locked', !!locked); s.classList.toggle('empty', !!empty);
      const sl = s.querySelector('.sl'); if (sl.textContent !== label) sl.textContent = label;
    };
    set(1, { k: C.KNIFE, on: !mode && i === C.KNIFE });
    set(2, { k: sec, on: !mode && i === sec, locked: sec < 0, empty: sec >= 0 && w.totalLeft(sec) <= 0 });
    set(3, { k: pShow, on: !mode && prim.includes(i), locked: !prim.length, empty: pShow >= 0 && w.totalLeft(pShow) <= 0, label: prim.length > 1 ? '×2' : '' });
    set(4, { on: mode === 'frag', locked: !g || g.count <= 0, label: g ? `GRAN ${g.count}` : '' });
    set(5, { on: mode === 'smoke', locked: !g || g.smoke <= 0, label: g ? `RAUCH ${g.smoke}` : '' });
    if (mode) { $('weapon-name').textContent = mode === 'smoke' ? 'RAUCHGRANATE' : 'GRANATE'; $('ammo-mag').textContent = ''; $('ammo-res').textContent = 'Feuer halten = zielen'; }
    $('crosshair').style.opacity = w.scoped ? 0 : 1 - w.aim * 0.7;
    // Luecke = Streuung in Pixeln (sanft nachgefuehrt): breit beim Laufen/Springen/Dauerfeuer, eng geduckt
    const cam = w.game.camera;
    const px = (Math.tan((w.currentSpread() * Math.PI) / 180) / Math.tan((cam.fov * Math.PI) / 360)) * (innerHeight / 2);
    this.gap = (this.gap ?? 6) + (Math.min(90, Math.max(3, px)) - (this.gap ?? 6)) * 0.3;
    $('crosshair').style.setProperty('--gap', `${this.gap.toFixed(1)}px`);
    $('scope').classList.toggle('hidden', !w.scoped);
  }

  setWave(wave, left) {
    $('wave-label').textContent = `WELLE ${Math.min(wave, C.WIN_WAVE)} / ${C.WIN_WAVE}`;
    $('enemies-label').textContent = `Gegner: ${left}`;
  }

  setScores(team, mine, combo) {
    $('team-score').textContent = `TEAM ${team}`;
    $('my-score').textContent = `Du: ${mine}`;
    const c = $('combo');
    c.classList.toggle('hidden', combo < 2);
    c.textContent = `x${combo} COMBO`;
  }

  setBoss(info) {
    $('boss-box').classList.toggle('hidden', !info);
    if (!info) return;
    $('boss-name').textContent = info.name;
    $('boss-fill').style.width = `${(100 * Math.max(0, info.hp)) / info.max}%`;
  }

  banner(text, color = '#fff', dur = 2.2) {
    const b = $('banner');
    b.textContent = text;
    b.style.color = color;
    b.style.opacity = 1;
    clearTimeout(this.timers.banner);
    this.timers.banner = setTimeout(() => (b.style.opacity = 0), dur * 1000);
  }

  notify(text, dur = 1.6) {
    const n = $('notify');
    n.textContent = text;
    n.style.opacity = 1;
    clearTimeout(this.timers.notify);
    this.timers.notify = setTimeout(() => (n.style.opacity = 0), dur * 1000);
  }

  countdown(text) { $('countdown').textContent = text; }

  feed(html) {
    const f = $('killfeed');
    const d = document.createElement('div');
    d.innerHTML = html;
    f.prepend(d);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => d.remove(), 4200);
  }

  hitmarker(head, kill) {
    const h = $('hitmarker');
    h.className = head ? 'head' : '';
    if (kill) h.classList.add('kill');
    h.style.opacity = 1;
    h.style.filter = head ? 'drop-shadow(0 0 3px #ff2020)' : '';
    h.style.transition = 'none';
    requestAnimationFrame(() => { h.style.transition = 'opacity .25s'; h.style.opacity = 0; });
  }

  damage(angleRad) {
    const v = $('vignette');
    v.classList.remove('heal');
    v.style.opacity = 1;
    clearTimeout(this.timers.vig);
    this.timers.vig = setTimeout(() => (v.style.opacity = 0), 220);
    if (angleRad !== null) {
      const d = $('dmg-dir');
      d.style.transform = `rotate(${angleRad}rad)`;
      d.style.transition = 'none';
      d.style.opacity = 1;
      requestAnimationFrame(() => { d.style.transition = 'opacity .8s'; d.style.opacity = 0; });
    }
  }

  heal() {
    const v = $('vignette');
    v.classList.add('heal');
    v.style.opacity = 0.8;
    clearTimeout(this.timers.vig);
    this.timers.vig = setTimeout(() => { v.style.opacity = 0; }, 300);
  }

  prompt(html) {
    const p = $('prompt');
    p.classList.toggle('hidden', !html);
    if (html && p.innerHTML !== html) p.innerHTML = html;
  }

  downed(show, text, frac) {
    $('downed').classList.toggle('hidden', !show);
    if (!show) return;
    $('downed-text').textContent = text;
    $('revive-fill').style.width = `${Math.round(frac * 100)}%`;
  }

  team(players, myId) {
    const html = players.map((p) => {
      const cls = p.dead ? 'tm dead' : p.downed ? 'tm down' : 'tm';
      const st = p.dead ? 'GEFALLEN' : p.downed ? 'AM BODEN' : Math.ceil(p.hp);
      return `<div class="${cls}" style="border-color:${hex(p.color)}"><div class="n"><span>${esc(p.name)}${p.id === myId ? ' (du)' : ''}</span><span>${st}</span></div>` +
        `<div class="bar"><div style="width:${p.dead || p.downed ? 0 : p.hp}%"></div></div></div>`;
    }).join('');
    const tp = $('team-panel');
    if (tp.innerHTML !== html) tp.innerHTML = html;
  }

  scoreboard(show, players) {
    const s = $('scoreboard');
    s.classList.toggle('hidden', !show);
    if (!show) return;
    const rows = [...players].sort((a, b) => b.score - a.score).map((p) =>
      `<tr><td style="color:${hex(p.color)}">${esc(p.name)}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.dead ? 'gefallen' : p.downed ? 'am Boden' : Math.ceil(p.hp)}</td></tr>`).join('');
    s.innerHTML = `<table><tr><th>Spieler</th><th>Punkte</th><th>Kills</th><th>Leben</th></tr>${rows}</table>`;
  }

  drawRadar(me, yaw, players, enemies, pickups, nades = [], goal = null) {
    const g = this.radar, W = 180, R = 90, range = 45;
    g.clearRect(0, 0, W, W);
    g.save();
    g.translate(R, R);
    g.beginPath(); g.arc(0, 0, R - 1, 0, Math.PI * 2); g.clip();
    const toR = (x, z) => {
      const dx = x - me.x, dz = z - me.z;
      // so drehen, dass Blickrichtung oben ist
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const rx = dx * c - dz * s, rz = dx * s + dz * c;
      return [(rx / range) * R, (rz / range) * R];
    };
    // Inselrand
    g.strokeStyle = 'rgba(227,207,152,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    for (let a = 0; a <= 64; a++) {
      const [x, y] = toR(Math.cos((a / 64) * Math.PI * 2) * C.ISLAND_RADIUS, Math.sin((a / 64) * Math.PI * 2) * C.ISLAND_RADIUS);
      a ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.arc(0, 0, R / 2, 0, Math.PI * 2); g.stroke();
    for (const k of pickups) {
      const [x, y] = toR(k.x, k.z);
      g.fillStyle = k.kind === 'weapon' ? '#5ab4ff' : k.kind === 'ammo' ? '#ffd24a' : '#5aff7a';
      g.fillRect(x - 2.5, y - 2.5, 5, 5);
    }
    for (const e of enemies) {
      if (e.dying) continue;
      const [x, y] = toR(e.x, e.z);
      g.fillStyle = e.w === -1 ? '#ff50c8' : '#ff3b30';
      g.beginPath(); g.arc(x, y, e.w === -1 ? 5 : 3, 0, Math.PI * 2); g.fill();
    }
    for (const p of players) {
      if (p.dead) continue;
      const [x, y] = toR(p.x, p.z);
      g.fillStyle = hex(p.color);
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
      if (p.downed) { g.strokeStyle = '#ff3b30'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke(); }
    }
    // Gegner-Granaten: blinkender oranger Kreis (Sprengradius) bis zur Explosion
    const blink = 0.55 + 0.45 * Math.sin(performance.now() / 90);
    for (const n of nades) {
      const [x, y] = toR(n.x, n.z);
      const rr = (C.GRENADE.radius / range) * R;
      g.fillStyle = `rgba(255,120,30,${(0.25 * blink).toFixed(2)})`;
      g.strokeStyle = `rgba(255,150,40,${blink.toFixed(2)})`; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#ffb22e'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
    }
    // Missionsziel: gelbe Raute (ausserhalb der Reichweite am Rand, damit man die Richtung sieht)
    if (goal) {
      let [x, y] = toR(goal.x, goal.z);
      const d = Math.hypot(x, y), edge = R - 9;
      if (d > edge) { x *= edge / d; y *= edge / d; }
      g.fillStyle = goal.extract ? '#5aff7a' : '#ffd23c'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 6, y); g.lineTo(x, y + 7); g.lineTo(x - 6, y); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
    g.restore();
  }

  chat(name, color, text) {
    const log = $('chat-log');
    const d = document.createElement('div');
    d.innerHTML = `<b style="color:${hex(color)}">${esc(name)}:</b> ${esc(text)}`;
    log.append(d);
    while (log.children.length > 7) log.firstChild.remove();
    setTimeout(() => d.remove(), 9000);
  }
}

export { esc, hex };
