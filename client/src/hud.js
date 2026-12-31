// HUD: Leben, Ausdauer, Munition, Welle, Punkte, Team-Liste, Radar, Meldungen.
import * as C from '../../shared/config.js';
import { iconUrl, iconImage, GOAL_TEXT } from './icons.js';

const $ = (id) => document.getElementById(id);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export class HUD {
  constructor() {
    this.el = $('hud');
    this.timers = {};
    const slots = $('slots');
    // 6 Plaetze: 1 Messer, 2 Pistole, 3 Hauptwaffen, 4 Granate, 5 Rauch, 6 Medi-Spritze
    slots.innerHTML = [1, 2, 3, 4, 5, 6].map((n) => `<div class="slot" id="slotn${n}"><b>${n}</b><span class="sl"></span></div>`).join('');
    this.slotImg = {};
    this.radarEl = $('radar');
    this.radar = this.radarEl.getContext('2d');
    this.radarBig = false;
    this.mapImage = null;      // () => Canvas der Inselkarte (Gelaende + Gebaeude), wird von main gesetzt
    this.mapE = C.ISLAND_RADIUS + 18;
    // Zielmarkierung auf dem Bildschirm (Symbol + Entfernung) statt Lichtsaeule
    const om = document.createElement('div');
    om.id = 'objmark'; om.className = 'hidden';
    om.innerHTML = '<img alt=""><span class="t"></span><span class="d"></span>';
    this.el.appendChild(om);
    this.om = om;
    this.setRadarBig(false);
  }

  /** Radar klein (dreht mit der Blickrichtung) oder gross (ganze Insel, Norden oben) */
  setRadarBig(big) {
    this.radarBig = big;
    this.radarEl.classList.toggle('big', big);
    const px = big ? 640 : 200;
    if (this.radarEl.width !== px) { this.radarEl.width = px; this.radarEl.height = px; }
  }

  /**
   * Team-Markierungen (Ping) auf dem Bildschirm. list = [{ key, x, y, edge, color, label, name, dist, enemy }]
   * Ein DOM-Element je Spieler, wird wiederverwendet.
   */
  pings(list) {
    this.pingEls ||= new Map();
    const seen = new Set();
    for (const p of list) {
      seen.add(p.key);
      let el = this.pingEls.get(p.key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'pingmark';
        el.innerHTML = '<b class="pd"></b><span class="pl"></span><span class="pn"></span>';
        this.el.appendChild(el);
        this.pingEls.set(p.key, el);
      }
      el.style.setProperty('--pc', p.color);
      el.classList.toggle('enemy', !!p.enemy);
      el.classList.toggle('edge', !!p.edge);
      const txt = `${p.label} · ${p.dist} m`;
      const pl = el.querySelector('.pl'); if (pl.textContent !== txt) pl.textContent = txt;
      const pn = el.querySelector('.pn'); if (pn.textContent !== p.name) pn.textContent = p.name;
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
      el.style.opacity = p.fade.toFixed(2);
    }
    for (const [k, el] of this.pingEls) if (!seen.has(k)) { el.remove(); this.pingEls.delete(k); }
  }

  /** Sprechblasen der Soldaten. list = [{ key, x, y, text, alert, fade }] */
  barks(list) {
    this.barkEls ||= new Map();
    const seen = new Set();
    for (const b of list) {
      seen.add(b.key);
      let el = this.barkEls.get(b.key);
      if (!el) { el = document.createElement('div'); el.className = 'bark'; this.el.appendChild(el); this.barkEls.set(b.key, el); }
      if (el.textContent !== b.text) el.textContent = b.text;
      el.classList.toggle('alert', !!b.alert);
      el.style.transform = `translate(${b.x.toFixed(1)}px, ${(b.y - 8).toFixed(1)}px) translate(-50%, -100%)`;
      el.style.opacity = b.fade.toFixed(2);
    }
    for (const [k, el] of this.barkEls) if (!seen.has(k)) { el.remove(); this.barkEls.delete(k); }
  }

  /** Bildschirm-Markierung des Missionsziels. o = null (aus) oder { x, y, edge, icon, dist, near } */
  objMarker(o) {
    const om = this.om;
    om.classList.toggle('hidden', !o);
    if (!o) return;
    if (om.dataset.icon !== o.icon) { om.dataset.icon = o.icon; om.querySelector('img').src = iconUrl(o.icon); om.querySelector('.t').textContent = GOAL_TEXT[o.icon] || 'ZIEL'; }
    const d = `${o.dist} m`;
    const de = om.querySelector('.d'); if (de.textContent !== d) de.textContent = d;
    om.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px) translate(-50%, -50%)`;
    om.classList.toggle('edge', !!o.edge);
    om.style.opacity = o.near ? 0.35 : 1;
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
    const set = (n, { k = -1, on, locked, empty, label = '', bgUrl = null }) => {
      const s = $(`slotn${n}`);
      const bg = bgUrl ? `url("${bgUrl}")` : img(k);
      if (this.slotImg[n] !== bg) { s.style.backgroundImage = bg; this.slotImg[n] = bg; }
      s.classList.toggle('on', !!on); s.classList.toggle('locked', !!locked); s.classList.toggle('empty', !!empty);
      const sl = s.querySelector('.sl'); if (sl.textContent !== label) sl.textContent = label;
    };
    set(1, { k: C.KNIFE, on: !mode && i === C.KNIFE });
    set(2, { k: sec, on: !mode && i === sec, locked: sec < 0, empty: sec >= 0 && w.totalLeft(sec) <= 0 });
    set(3, { k: pShow, on: !mode && prim.includes(i), locked: !prim.length, empty: pShow >= 0 && w.totalLeft(pShow) <= 0, label: prim.length > 1 ? '×2' : '' });
    set(4, { on: mode === 'frag', locked: !g || g.count <= 0, label: g ? `GRAN ${g.count}` : '' });
    set(5, { on: mode === 'smoke', locked: !g || g.smoke <= 0, label: g ? `RAUCH ${g.smoke}` : '' });
    const meds = w.game.me?.meds ?? 0;
    set(6, { on: !!w.game.healing, locked: meds <= 0, label: `SPRITZE ${meds}`, bgUrl: iconUrl('med') });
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

  team(players, myId, talking = new Set()) {
    const html = players.map((p) => {
      const cls = p.dead ? 'tm dead' : p.downed ? 'tm down' : 'tm';
      const st = p.dead ? 'GEFALLEN' : p.downed ? 'AM BODEN' : Math.ceil(p.hp);
      const tk = talking.has(p.id) ? '<i class="tk">🔊</i>' : '';
      return `<div class="${cls}${tk ? ' talk' : ''}" style="border-color:${hex(p.color)}"><div class="n"><span>${tk}${esc(p.name)}${p.id === myId ? ' (du)' : ''}</span><span>${st}</span></div>` +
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

  /**
   * Radar mit echter Inselkarte. Zeigt NUR das Missionsziel, die Abholzone und die Mitspieler
   * (keine Gegner, keine Fundstuecke). Klein: dreht mit der Blickrichtung. Gross: ganze Insel, Norden oben.
   * goal = { x, z, icon } | null, extract = { x, z } | null
   */
  drawRadar(me, yaw, players, goal = null, extract = null, pings = []) {
    const g = this.radar, W = this.radarEl.width, R = W / 2, big = this.radarBig, E = this.mapE;
    const map = this.mapImage?.();
    g.clearRect(0, 0, W, W);
    g.save();
    g.imageSmoothingEnabled = true;
    // ---- Welt -> Bild
    const range = 70;                                    // klein: 70 m bis zum Rand
    const k = big ? W / (2 * E) : R / range;             // Pixel pro Meter
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const toR = big
      ? (x, z) => [(x + E) * k, (z + E) * k]
      : (x, z) => { const dx = x - me.x, dz = z - me.z; return [R + (dx * c - dz * s) * k, R + (dx * s + dz * c) * k]; };
    // ---- Karte
    if (big) {
      g.beginPath(); g.rect(0, 0, W, W); g.clip();
      g.fillStyle = '#16323f'; g.fillRect(0, 0, W, W);
      if (map) g.drawImage(map, 0, 0, W, W);
      // Planquadrate wie auf einer Militaerkarte
      g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 1;
      g.font = `bold ${Math.round(W / 40)}px sans-serif`; g.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 1; i < 8; i++) {
        const p = (i * W) / 8;
        g.beginPath(); g.moveTo(p, 0); g.lineTo(p, W); g.moveTo(0, p); g.lineTo(W, p); g.stroke();
      }
      for (let i = 0; i < 8; i++) { g.fillText('ABCDEFGH'[i], (i + 0.4) * (W / 8), W / 36); g.fillText(String(i + 1), 4, (i + 0.6) * (W / 8)); }
    } else {
      g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#16323f'; g.fillRect(0, 0, W, W);
      if (map) {
        g.save();
        g.translate(R, R); g.rotate(yaw); g.scale(k, k); g.translate(-me.x, -me.z);
        g.drawImage(map, -E, -E, 2 * E, 2 * E);
        g.restore();
      }
      // Entfernungsring (35 m) + leichter Rand-Schatten wie ein Bildschirm
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
      g.beginPath(); g.arc(R, R, R / 2, 0, Math.PI * 2); g.stroke();
      const vg = g.createRadialGradient(R, R, R * 0.6, R, R, R);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = vg; g.fillRect(0, 0, W, W);
    }
    const edge = (x, y, m) => {                         // Ziel ausserhalb -> am Rand festhalten (Richtung bleibt sichtbar)
      if (big) return [Math.max(m, Math.min(W - m, x)), Math.max(m, Math.min(W - m, y)), false];
      const dx = x - R, dy = y - R, d = Math.hypot(dx, dy), lim = R - m;
      return d > lim ? [R + (dx * lim) / d, R + (dy * lim) / d, true] : [x, y, false];
    };
    const icon = (key, x, y, size, label) => {
      const im = iconImage(key);
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = size * 0.25;
      if (im) g.drawImage(im, x - size / 2, y - size / 2, size, size);
      else { g.fillStyle = '#ffd23c'; g.beginPath(); g.arc(x, y, size / 3, 0, Math.PI * 2); g.fill(); }
      g.restore();
      if (label) {
        g.font = `bold ${Math.round(size * 0.42)}px sans-serif`; g.textAlign = 'center';
        g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.fillStyle = '#fff';
        g.strokeText(label, x, y + size * 0.9); g.fillText(label, x, y + size * 0.9);
        g.textAlign = 'left';
      }
    };
    const sz = big ? W / 18 : W / 6.5;
    // ---- Abholzone (gruener Kreis in echter Groesse + Hubschrauber-Symbol)
    if (extract) {
      const [ex, ey] = toR(extract.x, extract.z);
      g.strokeStyle = 'rgba(90,255,122,0.9)'; g.fillStyle = 'rgba(90,255,122,0.18)'; g.lineWidth = big ? 3 : 2;
      g.beginPath(); g.arc(ex, ey, Math.max(4, C.MISSION_TIMES.extractR * k), 0, Math.PI * 2); g.fill(); g.stroke();
      const isGoal = goal && goal.icon === 'heli';
      if (big || isGoal) { const [x, y] = edge(ex, ey, sz * 0.55); icon('heli', x, y, isGoal ? sz : sz * 0.8, big ? 'ABHOLUNG' : ''); }
    }
    // ---- Mitspieler
    for (const p of players) {
      if (p.dead) continue;
      const [x, y] = toR(p.x, p.z);
      g.fillStyle = hex(p.color); g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(x, y, big ? 7 : 5, 0, Math.PI * 2); g.fill(); g.stroke();
      if (p.downed) { g.strokeStyle = '#ff3b30'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, big ? 12 : 9, 0, Math.PI * 2); g.stroke(); }
      if (big) { g.font = 'bold 14px sans-serif'; g.fillStyle = '#fff'; g.fillText(p.name || '', x + 10, y + 4); }
    }
    // ---- Team-Markierungen: Raute in der Farbe des Spielers (Gegner-Markierung mit rotem Rand)
    for (const pg of pings) {
      const [px, py] = toR(pg.at[0], pg.at[2]);
      const [x, y] = edge(px, py, 8);
      const s2 = big ? 9 : 7;
      g.fillStyle = pg.color; g.strokeStyle = pg.k === 'enemy' ? '#ff3b30' : '#000'; g.lineWidth = pg.k === 'enemy' ? 3 : 1.5;
      g.beginPath(); g.moveTo(x, y - s2); g.lineTo(x + s2, y); g.lineTo(x, y + s2); g.lineTo(x - s2, y); g.closePath(); g.fill(); g.stroke();
    }
    // ---- Missionsziel (Symbol der Sache, z. B. Goldkiste)
    if (goal && goal.icon !== 'heli') {
      const [gx, gy] = toR(goal.x, goal.z);
      const [x, y, out] = edge(gx, gy, sz * 0.55);
      const pulse = 1 + 0.08 * Math.sin(performance.now() / 220);
      icon(goal.icon, x, y, sz * (out ? 0.8 : pulse), big ? GOAL_TEXT[goal.icon] : '');
    }
    // ---- ich
    const [mx, my] = big ? toR(me.x, me.z) : [R, R];
    g.save(); g.translate(mx, my); if (big) g.rotate(-yaw);
    const a = big ? 11 : 9;
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -a); g.lineTo(a * 0.7, a * 0.7); g.lineTo(0, a * 0.35); g.lineTo(-a * 0.7, a * 0.7); g.closePath(); g.stroke(); g.fill();
    g.restore();
    // ---- Norden (klein: wandert mit, gross: oben)
    if (!big) {
      const nx = R + s * (R - W / 14), ny = R - c * (R - W / 14);       // Welt-Norden = -z
      g.font = `bold ${Math.round(W / 11)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3; g.strokeStyle = '#000'; g.fillStyle = '#ffd23c';
      g.strokeText('N', nx, ny); g.fillText('N', nx, ny);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    } else {
      g.font = 'bold 13px sans-serif'; g.fillStyle = 'rgba(255,255,255,0.85)'; g.textAlign = 'right';
      g.fillText('Antippen / O = schließen', W - 10, W - 10); g.textAlign = 'left';
    }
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
