// Handy-Steuerung: Joystick links (laufen), Wischen rechts (umschauen), Knoepfe.
// Der Feuer-Knopf kann man beim Halten auch zum Zielen verschieben (wie bei Handy-Shootern).

// Handy/Tablet = Hauptzeiger ist ein Finger. ?touch erzwingt die Steuerung (zum Testen).
export const isTouchDevice = () =>
  new URLSearchParams(location.search).has('touch') || !!window.matchMedia?.('(pointer: coarse)').matches;

const LOOK_SPEED = 2.1;     // Pixel Fingerbewegung -> wie Mausbewegung
const STICK_R = 56;

export class TouchControls {
  constructor(handlers) {
    this.h = handlers;      // { look(dx,dy), fire(down), aim(toggle), reload, jump, crouch, prone, weapon, menu }
    this.stick = { x: 0, z: 0, sprint: false };
    this.use = false;
    this.aimOn = false;
    this.touches = new Map();   // identifier -> { kind, x, y }
    this.build();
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
      <button class="tb hidden" id="t-nvg" aria-label="Nachtsicht">NV</button>`;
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
    this.root.classList.toggle('hidden', !v);
    if (!v) this.releaseAll();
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
