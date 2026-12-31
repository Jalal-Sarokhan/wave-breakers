// Sprechfunk im Team (ohne eigenen Server): Jeder Spieler ruft jeden anderen direkt per WebRTC an
// (PeerJS-Mediaverbindung, bei 4 Spielern hoechstens 3 Leitungen pro Browser).
//
// Gesendet wird immer ein Audio-Strom aus einem "Sendepult" (WebAudio): Mikrofon -> Gatter -> Ausgang.
// Das Gatter ist nur offen, solange man Y / den Funk-Knopf haelt (oder bei "offenem Mikro", wenn man spricht).
// So steht die Leitung schon, bevor das Mikrofon erlaubt wurde, und es muss nichts neu ausgehandelt werden.
//
// Wer gerade spricht, meldet der Browser ueber den Host ('talk') -> Anzeige in der Team-Liste.

const STORE = 'wb_voice';

export class Voice {
  constructor({ onTalkChange } = {}) {
    this.peer = null;
    this.myId = null;
    this.calls = new Map();         // Spieler-ID -> { call, audio }
    this.ctx = null;
    this.gate = null;               // GainNode: 0 = stumm, 1 = senden
    this.out = null;                // MediaStreamDestination (das wird gesendet)
    this.mic = null;                // MediaStream vom Mikrofon
    this.micState = 'off';          // off | asking | on | denied
    this.ptt = false;               // Taste gehalten
    this.vadOn = false;             // offenes Mikro: gerade erkannt, dass man spricht
    this.sending = false;
    this.onTalkChange = onTalkChange;
    const s = this.load();
    this.mode = s.mode === 'open' ? 'open' : 'ptt';
    this.volume = Number.isFinite(s.volume) ? s.volume : 1;
    this.muted = new Set(s.muted || []);   // Namen (IDs wechseln mit jedem Raum)
  }

  load() { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; } }
  save() { try { localStorage.setItem(STORE, JSON.stringify({ mode: this.mode, volume: this.volume, muted: [...this.muted] })); } catch { /* privat */ } }

  /** Sendepult anlegen (AudioContext erst nach einer Bedienung, sonst bleibt er auf iOS stumm) */
  ensureCtx() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.gate = this.ctx.createGain();
    this.gate.gain.value = 0;
    this.out = this.ctx.createMediaStreamDestination();
    this.gate.connect(this.out);
    return this.ctx;
  }

  /** Beim ersten Bedienen (Klick/Tipp): Ton entsperren (iOS spielt sonst die Stimmen nicht ab) */
  unlock() {
    const ctx = this.ensureCtx();
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
    for (const c of this.calls.values()) c.audio?.play?.().catch(() => {});
  }

  /** Mikrofon einmalig erlauben lassen (nur nach Bedienung moeglich) */
  /**
   * Mikrofon anfragen. Nach einer Ablehnung wird es bei jedem neuen Druecken (fruehestens nach 2 s)
   * bzw. sofort bei force (Knopf "Mikro testen") erneut versucht -> Safari fragt dann noch einmal.
   * micError: genauer Grund (z. B. NotAllowedError = abgelehnt / in den Einstellungen gesperrt).
   */
  async askMic(force = false) {
    if (this.mic || this.micState === 'asking') return this.micState;
    if (this.micState === 'denied' && !force && performance.now() - (this.deniedAt || 0) < 2000) return this.micState;
    if (!navigator.mediaDevices?.getUserMedia) { this.micState = 'denied'; this.micError = 'NoMediaDevices'; this.deniedAt = performance.now(); return this.micState; }
    this.micState = 'asking';
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      this.micState = 'denied'; this.micError = e?.name || 'Fehler'; this.deniedAt = performance.now();
      return this.micState;
    }
    try {
      const ctx = this.ensureCtx();
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      this.mic = stream;
      const src = ctx.createMediaStreamSource(this.mic);
      // leichte Funk-Klangfarbe + Pegel-Messung fuer "offenes Mikro"
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
      this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 512;
      src.connect(hp); hp.connect(this.gate); hp.connect(this.analyser);
      this.level = new Uint8Array(this.analyser.fftSize);
      this.micState = 'on';
      this.micError = null;
    } catch (e) {
      // Mikrofon war erlaubt, aber das Anschliessen ging schief (kein "blockiert")
      this.micState = 'denied'; this.micError = `Audio: ${e?.name || 'Fehler'}`; this.deniedAt = performance.now();
      stream.getTracks().forEach((t) => t.stop());
      this.mic = null;
    }
    return this.micState;
  }

  /** Taste Y / Funk-Knopf */
  async setPtt(on) {
    this.ptt = on;
    this.unlock();
    if (on && !this.mic) await this.askMic();
    this.refresh();
  }

  setMode(mode) {
    this.mode = mode === 'open' ? 'open' : 'ptt';
    this.save();
    if (this.mode === 'open') this.askMic().then(() => this.refresh());
    this.refresh();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1.5, v));
    for (const [id, c] of this.calls) this.applyVolume(id, c);
    this.save();
  }

  toggleMute(name) {
    if (this.muted.has(name)) this.muted.delete(name); else this.muted.add(name);
    for (const [id, c] of this.calls) this.applyVolume(id, c);
    this.save();
  }

  applyVolume(id, c) {
    if (!c.audio) return;
    const name = this.names?.get(id);
    c.audio.muted = !!name && this.muted.has(name);
    c.audio.volume = Math.min(1, this.volume);
  }

  /** Gatter auf/zu und melden, ob ich gerade sende */
  refresh() {
    const want = this.micState === 'on' && (this.ptt || (this.mode === 'open' && this.vadOn)) && !this.blocked;
    if (this.gate) this.gate.gain.setTargetAtTime(want ? 1 : 0, this.ctx.currentTime, 0.015);
    if (want !== this.sending) { this.sending = want; this.onTalkChange?.(want); }
  }

  /** Jeden Frame: offenes Mikro auswerten (Sprache erkannt -> 0,4 s offen halten) */
  update() {
    if (this.mode !== 'open' || !this.analyser) return;
    this.analyser.getByteTimeDomainData(this.level);
    let sum = 0;
    for (const v of this.level) { const d = (v - 128) / 128; sum += d * d; }
    const rms = Math.sqrt(sum / this.level.length);
    const now = performance.now();
    if (rms > 0.035) this.vadUntil = now + 400;
    const on = now < (this.vadUntil || 0);
    if (on !== this.vadOn) { this.vadOn = on; this.refresh(); }
  }

  /**
   * Leitungen mit dem Raum abgleichen (jede Sekunde): neue Mitspieler anrufen, Gegangene auflegen.
   * Damit nicht beide Seiten gleichzeitig anrufen, ruft immer die kleinere ID an.
   */
  sync(peer, myId, players) {
    if (!peer || !myId) { this.closeAll(); return; }
    if (peer !== this.peer) {
      this.closeAll();
      this.peer = peer;
      this.myId = myId;
      peer.on('call', (call) => {
        if (this.peer !== peer) return;
        this.ensureCtx();
        call.answer(this.out.stream);
        this.attach(call.peer, call);
      });
    }
    this.names = new Map(players.map((p) => [p.id, p.name]));
    const ids = new Set(players.map((p) => p.id).filter((id) => id !== myId));
    const now = performance.now();
    for (const [id, c] of this.calls) {
      // gegangen -> auflegen; Anruf ohne Antwort (Gegenueber war noch nicht bereit) -> nach 6 s neu
      if (!ids.has(id) || (!c.audio && now - c.t > 6000)) { try { c.call.close(); } catch { /* zu */ } c.audio?.remove(); this.calls.delete(id); }
    }
    for (const id of ids) {
      if (this.calls.has(id) || myId > id) continue;
      if (!this.ensureCtx()) return;
      try { this.attach(id, peer.call(id, this.out.stream)); } catch { /* Mitspieler noch nicht bereit -> naechste Sekunde */ }
    }
    for (const [id, c] of this.calls) this.applyVolume(id, c);
  }

  attach(id, call) {
    const old = this.calls.get(id);
    if (old && old.call !== call) { old.call.close(); old.audio?.remove(); }
    const entry = { call, audio: null, t: performance.now() };
    this.calls.set(id, entry);
    call.on('stream', (stream) => {
      // Wiedergabe ueber ein <audio>-Element (Chrome spielt fremde WebRTC-Stroeme nur so zuverlaessig ab)
      const a = entry.audio || document.createElement('audio');
      a.autoplay = true; a.playsInline = true;
      a.srcObject = stream;
      if (!entry.audio) { a.style.display = 'none'; document.body.appendChild(a); entry.audio = a; }
      this.applyVolume(id, entry);
      a.play().catch(() => {});                     // iOS: klappt nach dem ersten Tipp (unlock)
    });
    const gone = () => { if (this.calls.get(id) === entry) { entry.audio?.remove(); this.calls.delete(id); } };
    call.on('close', gone);
    call.on('error', gone);
  }

  closeAll() {
    for (const c of this.calls.values()) { try { c.call.close(); } catch { /* schon zu */ } c.audio?.remove(); }
    this.calls.clear();
    this.peer = null;
    this.myId = null;
  }
}
