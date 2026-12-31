// Handy-Steuerung: Joystick links (laufen), Wischen rechts (umschauen), Knoepfe.
// Der Feuer-Knopf kann man beim Halten auch zum Zielen verschieben (wie bei Handy-Shootern).

// Handy/Tablet = Hauptzeiger ist ein Finger. ?touch erzwingt die Steuerung (zum Testen).
export const isTouchDevice = () =>
  new URLSearchParams(location.search).has('touch') || !!window.matchMedia?.('(pointer: coarse)').matches;

const LAYOUT_KEY = 'wb_touch_layout';
const LOOK_SPEED = 2.1;     // Pixel Fingerbewegung -> wie Mausbewegung
const STICK_R = 56;
const RADAR_PX = 96;        // Standardgroesse des Radars am Handy

export class TouchControls {
  constructor(handlers) {
    this.h = handlers;      // { look(dx,dy), fire(down), aim(toggle), reload, jump, crouch, prone, weapon, menu }
    this.stick = { x: 0, z: 0, sprint: false };
    this.use = false;
    this.aimOn = false;
    this.touches = new Map();   // identifier -> { kind, x, y }
    this.build();
    this.applyLayout();
  }

  build() {
    const root = document.createElement('div');
    root.id = 'touch';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="t-look"></div>
      <div id="t-stick-zone"></div>
      <div id="t-stick" class="hidden"><div id="t-knob"></div></div>
      <button class="tb" id="t-menu" aria-label="Menü">II</button>
      <button class="tb big" id="t-fire" aria-label="Schießen">FEUER</button>
      <button class="tb" id="t-aim">ZIEL</button>
      <button class="tb" id="t-reload">R</button>
      <button class="tb" id="t-jump">⤒</button>
      <button class="tb" id="t-crouch">DUCK</button>
      <button class="tb" id="t-prone">LIEG</button>
      <button class="tb wide" id="t-weapon">WAFFE</button>
      <button class="tb" id="t-nade">GRAN</button>
      <button class="tb" id="t-smoke">RAUCH</button>
      <button class="tb" id="t-drop">WEG</button>
      <button class="tb wide hidden" id="t-use">E HELFEN</button>
      <button class="tb wide hidden" id="t-veh">JEEP</button>
      <button class="tb wide hidden" id="t-seat">ZUM MG</button>
      <button class="tb hidden" id="t-torch" aria-label="Taschenlampe">LICHT</button>
      <button class="tb hidden" id="t-nvg" aria-label="Nachtsicht">NV</button>
      <button class="tb" id="t-chat" aria-label="Chat">💬</button>
      <button class="tb" id="t-med" aria-label="Medi-Spritze">💉<span class="n">0</span></button>
      <button class="tb" id="t-talk" aria-label="Sprechfunk (halten)">🎙</button>
      <button class="tb" id="t-ping" aria-label="Markieren">📍</button>
      <div id="t-radar" aria-label="Karte"></div>`;
    document.body.appendChild(root);
    this.root = root;
    this.stickEl = root.querySelector('#t-stick');
    this.knob = root.querySelector('#t-knob');
    this.useBtn = root.querySelector('#t-use');
    this.aimBtn = root.querySelector('#t-aim');
    this.weaponBtn = root.querySelector('#t-weapon');

    const opts = { passive: false };
    root.querySelector('#t-stick-zone').addEventListener('touchstart', (e) => this.stickStart(e), opts);
    root.querySelector('#t-look').addEventListener('touchstart', (e) => this.lookStart(e, 'look'), opts);
    const fire = root.querySelector('#t-fire');
    fire.addEventListener('touchstart', (e) => { this.lookStart(e, 'fire'); this.h.fire(true); fire.classList.add('on'); }, opts);

    const tap = (id, fn) => root.querySelector(id).addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation(); fn();
    }, opts);
    tap('#t-menu', () => this.h.menu());
    tap('#t-aim', () => { this.aimOn = !this.aimOn; this.aimBtn.classList.toggle('on', this.aimOn); this.h.aim(this.aimOn); });
    tap('#t-reload', () => this.h.reload());
    tap('#t-jump', () => this.h.jump());
    tap('#t-crouch', () => this.h.crouch());
    tap('#t-prone', () => this.h.prone());
    tap('#t-weapon', () => this.h.weapon());
    // Granaten: gedrueckt halten = zielen (Bahn wird angezeigt), loslassen = werfen
    const hold = (id, kind) => {
      const b = root.querySelector(id);
      b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('on'); this.h.grenadeDown?.(kind); }, opts);
      const up = (e) => { e.preventDefault(); b.classList.remove('on'); this.h.grenadeUp?.(); };
      b.addEventListener('touchend', up, opts);
      b.addEventListener('touchcancel', up, opts);
    };
    hold('#t-nade', 'frag');
    hold('#t-smoke', 'smoke');
    tap('#t-drop', () => this.h.drop?.());
    tap('#t-veh', () => this.h.vehicle?.());
    tap('#t-seat', () => this.h.seat?.());
    tap('#t-torch', () => this.h.torch?.());
    tap('#t-nvg', () => this.h.nvg?.());
    tap('#t-chat', () => this.h.chat?.());
    tap('#t-med', () => this.h.med?.());
    tap('#t-ping', () => this.h.ping?.());
    // Sprechfunk: halten = senden
    const talk = root.querySelector('#t-talk');
    talk.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); talk.classList.add('on'); this.h.talk?.(true); }, opts);
    // Loslassen zaehlt auf iOS sicher als Bedienung -> dort (falls noetig) das Mikrofon anfragen
    const talkUp = (e) => { e.preventDefault(); talk.classList.remove('on'); this.h.talk?.(false); this.h.talkUp?.(); };
    talk.addEventListener('touchend', talkUp, opts);
    talk.addEventListener('touchcancel', talkUp, opts);
    tap('#t-radar', () => this.h.map?.());
    this.medBtn = root.querySelector('#t-med');
    this.radarZone = root.querySelector('#t-radar');
    this.nvgBtn = root.querySelector('#t-nvg');
    this.torchBtn = root.querySelector('#t-torch');
    this.vehBtn = root.querySelector('#t-veh');
    this.seatBtn = root.querySelector('#t-seat');
    this.useBtn.addEventListener('touchstart', (e) => { e.preventDefault(); this.use = true; this.useBtn.classList.add('on'); }, opts);
    const useEnd = () => { this.use = false; this.useBtn.classList.remove('on'); };
    this.useBtn.addEventListener('touchend', useEnd);
    this.useBtn.addEventListener('touchcancel', useEnd);

    window.addEventListener('touchmove', (e) => this.move(e), opts);
    window.addEventListener('touchend', (e) => this.end(e));
    window.addEventListener('touchcancel', (e) => this.end(e));
    this.fireBtn = fire;
  }

  show(v) {
    this.root.classList.toggle('hidden', !v && !this.editing);
    if (!v) this.releaseAll();
  }

  // ------------------------------------------------------------ Tasten frei anordnen
  /** Gespeicherte Positionen (Mittelpunkt als Anteil der Bildschirmbreite/-hoehe) */
  loadLayout() { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch { return {}; } }
  saveLayout(l) { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(l)); } catch { /* privat / blockiert */ } }
  /** sc = Groesse (1 = Standard). Radar: echte Breite/Hoehe (scharfes Bild), Tasten: skaliert */
  placeAt(el, cx, cy, sc = 1) {
    const radar = el.id === 't-radar';
    Object.assign(el.style, { left: `${(cx * 100).toFixed(2)}vw`, top: `${(cy * 100).toFixed(2)}vh`, right: 'auto', bottom: 'auto',
      transform: radar || sc === 1 ? 'translate(-50%, -50%)' : `translate(-50%, -50%) scale(${sc})`, margin: '0' });
    if (radar) { el.style.width = el.style.height = `${Math.round(RADAR_PX * sc)}px`; }
    if (radar) this.syncRadar();
  }
  movable() { return this.root.querySelectorAll('.tb, #t-radar'); }
  applyLayout() {
    const l = this.loadLayout();
    for (const el of this.movable()) {
      const p = l[el.id];
      if (p) this.placeAt(el, p[0], p[1], p[2] ?? 1);
      else for (const k of ['left', 'top', 'right', 'bottom', 'transform', 'margin', 'width', 'height']) el.style[k] = '';
    }
    this.syncRadar();
  }
  /** Das Radar-Bild (im HUD) liegt genau unter der Tipp-Flaeche; gross = Inselkarte in der Bildmitte */
  syncRadar() {
    const r = document.getElementById('radar'), z = this.radarZone;
    if (!r || !z || !document.body.classList.contains('touch')) return;      // nur in der Handy-Steuerung
    const keys = ['left', 'top', 'right', 'bottom', 'transform', 'width', 'height'];
    if (this.radarBig) { for (const k of keys) { z.style[k] = ''; r.style[k] = ''; } return; }
    const p = this.loadLayout()['t-radar'];
    if (z.style.left && (p || this.editing)) for (const k of keys) r.style[k] = z.style[k];
    else for (const k of keys) r.style[k] = '';
  }

  /** Anordnen-Modus: Tasten mit dem Finger verschieben, FERTIG speichert, ZURUECKSETZEN = Standard */
  startEdit(done) {
    if (this.editing) return;
    this.editing = true;
    this.releaseAll();
    const root = this.root;
    root.classList.remove('hidden');
    root.classList.add('editing');
    const bar = document.createElement('div');
    bar.id = 't-edit';
    bar.innerHTML = '<span>Tasten und Radar ziehen · antippen + Größe ändern</span>' +
      '<button id="t-edit-minus" aria-label="kleiner">−</button><button id="t-edit-plus" aria-label="größer">+</button>' +
      '<button id="t-edit-reset">ZURÜCKSETZEN</button><button id="t-edit-done" class="primary">FERTIG</button>';
    if (this.radarBig) { this.h.map?.(); }                          // grosse Karte zu, sonst kann man das Radar nicht anfassen
    root.appendChild(bar);
    const layout = this.loadLayout();
    let drag = null;
    // waehrend des Anordnens loesen die Tasten nichts aus (Ereignis wird vorher abgefangen)
    const SEL = '.tb, #t-radar';
    let sel = null;
    const select = (el) => { sel?.classList.remove('sel'); sel = el; sel?.classList.add('sel'); };
    const cur = (el) => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight]; };
    const block = (e) => { if (e.target.closest?.(SEL)) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };
    const down = (e) => {
      const el = e.target.closest?.(SEL);
      if (!el) return;
      e.stopPropagation(); e.preventDefault();
      select(el);
      const r = el.getBoundingClientRect();
      drag = { el, id: e.pointerId, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) };
      el.classList.add('drag');
      try { el.setPointerCapture?.(e.pointerId); } catch { /* ohne Capture geht es auch (window-Ereignisse) */ }
    };
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      const cx = Math.min(0.98, Math.max(0.02, (e.clientX - drag.dx) / innerWidth));
      const cy = Math.min(0.97, Math.max(0.03, (e.clientY - drag.dy) / innerHeight));
      const sc = layout[drag.el.id]?.[2] ?? 1;
      this.placeAt(drag.el, cx, cy, sc);
      layout[drag.el.id] = [+cx.toFixed(4), +cy.toFixed(4), sc];
    };
    // Groesse des ausgewaehlten Elements (Radar 0,7x - 3x, Tasten 0,6x - 2x)
    const resize = (d) => {
      if (!sel) { bar.querySelector('span').textContent = 'Erst eine Taste oder das Radar antippen'; return; }
      const radar = sel.id === 't-radar';
      const [cx, cy] = layout[sel.id] || cur(sel);
      const sc = Math.min(radar ? 3 : 2, Math.max(radar ? 0.7 : 0.6, +((layout[sel.id]?.[2] ?? 1) + d * (radar ? 0.2 : 0.15)).toFixed(2)));
      layout[sel.id] = [+cx.toFixed(4), +cy.toFixed(4), sc];
      this.placeAt(sel, cx, cy, sc);
    };
    bar.querySelector('#t-edit-minus').onclick = () => resize(-1);
    bar.querySelector('#t-edit-plus').onclick = () => resize(1);
    const up = (e) => { if (drag && e.pointerId === drag.id) { drag.el.classList.remove('drag'); drag = null; } };
    root.addEventListener('touchstart', block, { capture: true, passive: false });
    root.addEventListener('pointerdown', down, { capture: true });
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    const finish = () => {
      root.removeEventListener('touchstart', block, { capture: true });
      root.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      bar.remove();
      select(null);
      root.classList.remove('editing');
      this.editing = false;
      done?.();
    };
    bar.querySelector('#t-edit-done').onclick = () => { this.saveLayout(layout); this.applyLayout(); finish(); };
    bar.querySelector('#t-edit-reset').onclick = () => { for (const k of Object.keys(layout)) delete layout[k]; this.saveLayout({}); this.applyLayout(); };
  }

  releaseAll() {
    this.touches.clear();
    this.stick.x = 0; this.stick.z = 0; this.stick.sprint = false;
    this.stickEl.classList.add('hidden');
    this.h.fire(false);
    this.fireBtn.classList.remove('on');
    this.use = false;
  }

  setAim(on) { this.aimOn = on; this.aimBtn.classList.toggle('on', on); }
  setWeaponName(name) { if (this.weaponBtn.textContent !== name) this.weaponBtn.textContent = name; }
  showSeat(label) { this.seatBtn.classList.toggle('hidden', !label); if (label && this.seatBtn.textContent !== label) this.seatBtn.textContent = label; }
  showVehicle(label) { this.vehBtn.classList.toggle('hidden', !label); if (label && this.vehBtn.textContent !== label) this.vehBtn.textContent = label; }
  /** Taschenlampe: Knopf nur nachts (oder solange sie an ist) */
  showNvg(v, on) { this.nvgBtn.classList.toggle('hidden', !v); this.nvgBtn.classList.toggle('on', !!on); }
  showTorch(v, on) { this.torchBtn.classList.toggle('hidden', !v); this.torchBtn.classList.toggle('on', !!on); }
  setMeds(n, on) {
    const t = String(n), el = this.medBtn.querySelector('.n');
    if (el.textContent !== t) el.textContent = t;
    this.medBtn.classList.toggle('locked', n <= 0); this.medBtn.classList.toggle('on', !!on);
  }
  setRadarBig(big) {
    this.radarBig = big;
    this.radarZone.classList.toggle('big', big);
    if (big) this.syncRadar(); else this.applyLayout();
  }
  showUse(v) { this.useBtn.classList.toggle('hidden', !v); if (!v) this.use = false; }

  stickStart(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    this.touches.set(t.identifier, { kind: 'stick', ox: t.clientX, oy: t.clientY });
    this.stickEl.style.left = `${t.clientX}px`;
    this.stickEl.style.top = `${t.clientY}px`;
    this.stickEl.classList.remove('hidden');
    this.knob.style.transform = 'translate(-50%, -50%)';
  }

  lookStart(e, kind) {
    e.preventDefault();
    for (const t of e.changedTouches) this.touches.set(t.identifier, { kind, x: t.clientX, y: t.clientY });
  }

  move(e) {
    let handled = false;
    for (const t of e.changedTouches) {
      const s = this.touches.get(t.identifier);
      if (!s) continue;
      handled = true;
      if (s.kind === 'stick') {
        let dx = t.clientX - s.ox, dy = t.clientY - s.oy;
        const d = Math.hypot(dx, dy);
        if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
        this.stick.x = dx / STICK_R;
        this.stick.z = dy / STICK_R;
        this.stick.sprint = d > STICK_R * 1.15 && dy < -Math.abs(dx);
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.stickEl.classList.toggle('sprint', this.stick.sprint);
      } else {
        this.h.look((t.clientX - s.x) * LOOK_SPEED, (t.clientY - s.y) * LOOK_SPEED);
        s.x = t.clientX; s.y = t.clientY;
      }
    }
    if (handled) e.preventDefault();
  }

  end(e) {
    for (const t of e.changedTouches) {
      const s = this.touches.get(t.identifier);
      if (!s) continue;
      this.touches.delete(t.identifier);
      if (s.kind === 'stick') {
        this.stick.x = 0; this.stick.z = 0; this.stick.sprint = false;
        this.stickEl.classList.add('hidden');
      } else if (s.kind === 'fire') {
        this.h.fire(false);
        this.fireBtn.classList.remove('on');
      }
    }
  }
}
