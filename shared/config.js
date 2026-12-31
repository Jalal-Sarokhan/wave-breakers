// Zentrale Einstellungen - von Client UND Server benutzt.
// Werte uebernommen aus dem Python-Original (settings.py).

export const TITLE = 'Wave Breakers';
export const CREDIT_TEXT = 'developed by Hüseyin';
export const MAX_PLAYERS = 4;

// ---------- Netzwerk ----------
export const TICK_RATE = 30;          // Server-Simulation pro Sekunde
export const SNAPSHOT_RATE = 15;      // Zustands-Updates an die Clients pro Sekunde
export const CLIENT_SEND_RATE = 20;   // Spieler-Position an den Server pro Sekunde

// ---------- Insel / Welt ----------
export const ISLAND_RADIUS = 130;
export const WATER_LEVEL = -0.35;
export const WORLD_SEED = 7;
export const NUM_TREES = 380;
export const TREE_MIN_SPACING = 6.5;
export const SPAWN_CLEAR_RADIUS = 9.0;

// ---------- Spieler ----------
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_SPEED = 6;
export const HEAL_PER_KILL_FRACTION = 0.05;
export const PLAYER_SPRINT_FACTOR = 1.65;
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN = 28;
export const STAMINA_REGEN = 18;
export const STAMINA_MIN_TO_SPRINT = 15;
export const FOV_NORMAL = 80;
export const FOV_AIM = 55;
export const FOV_SCOPE = 20;
export const PLAYER_EYE = { stand: 1.75, crouch: 1.0, prone: 0.45, swim: 1.75, dive: 1.75, climb: 1.75 };
export const STANCE_SPEED = { stand: 1.0, crouch: 0.5, prone: 0.3 };
export const PLAYER_RADIUS = 0.4;
export const JUMP_SPEED = 6.5;
export const GRAVITY = 18;

// Wiederbeleben
export const REVIVE_RADIUS = 2.6;
export const REVIVE_TIME = 3.0;          // Sekunden "E" halten
export const REVIVE_HEALTH = 35;
// Medi-Spritze: wird mitgenommen (Fundstueck/Drop), heilt sich selbst oder einen Mitspieler;
// an einem Mitspieler am Boden belebt sie ihn sofort wieder
export const MED = { max: 3, start: 1, heal: 50, time: 2.8, mateTime: 2.2, range: 2.6 };
export const AIR_TIME = 20;              // Sekunden Luft unter Wasser
export const DROWN_DPS = 12;             // Schaden pro Sekunde beim Ertrinken
export const BREAK_SPEED = 5;
// Treffer-Schaden bis zum Zerbrechen (Gewehrkugel = 1, Scharfschuetze = 5)
export const BREAK_HP = { crate: 4, barrel: 3, tree: 10 };
// Fahrzeuge: Schaden je Kugel = Waffenschaden * VEHICLE_HIT; Explosion beim Zerstoeren
// Handgranaten
export const GRENADE = { throwAnim: 0.5, start: 2, max: 2, perWave: 2, fuse: 3.0, speed: 15, radius: 5.5, damage: 5, playerDamage: 55, vehicle: 70 };
export const VEHICLE_HIT = 6;
export const VEHICLE_BLAST = { radius: 7, playerDamage: 60, enemyDamage: 8, chain: 70, killChance: 0.45 };
export const ROCKET_VEHICLE = 140;
export const BARREL_BLAST = { radius: 5, damage: 6, playerDamage: 40 };            // ab diesem Tempo faehrt der Jeep kleine Dinge um
export const BLEEDOUT_TIME = 40;         // so lange kann man liegend gerettet werden

// ---------- Gegner ----------
export const ENEMY_HITS = 3;
export const ENEMY_SPEED = 2.6;
export const ENEMY_DAMAGE = 12;
export const ENEMY_ATTACK_RANGE = 2.2;
export const ENEMY_ATTACK_COOLDOWN = 1.0;
// Gegner-Granaten: wer den Spieler laenger nicht sieht (er versteckt sich), wirft eine
export const ENEMY_NADE = { minBlind: 2.5, minDist: 7, maxDist: 24, chance: 0.3, roomCooldown: 9, playerDamage: 42 };
export const ENEMY_SCORE = 10;
export const HEADSHOT_MULTIPLIER = 2;
export const LEG_MULTIPLIER = 0.75;     // Treffer in die Beine machen weniger Schaden
export const ENEMY_LEG_HEIGHT = 0.9;     // bis zu dieser Hoehe (lokal) = Beintreffer
export const HEADSHOT_BONUS = 5;
export const COMBO_WINDOW = 3.5;
export const COMBO_MAX = 5;
export const ENEMY_AVOID_DISTANCE = 2.2;
export const ENEMY_HEAD_HEIGHT = 1.55;   // ab dieser Hoehe (lokal) = Kopfschuss
export const ENEMY_HEIGHT = 1.85;     // Trefferzylinder (Modell 1.82 m inkl. Helm; vorher 2.0 -> Kopfschuss knapp ueber dem Helm)

// ---------- Waffen (Spieler) ----------
// Index 0 = Pistole: damit startet jeder. Alle anderen Waffen muss man finden
// (in Haeusern, Bunkern, Schuppen) oder gefallenen Gegnern abnehmen.
export const START_WEAPON = 0;
// Inventar wie in Taktik-Shootern: Platz 1 Messer (immer, nicht wegwerfbar), 2 eine Pistole, 3 hoechstens 2 Hauptwaffen
export const MAX_PRIMARY = 2;
// Rauchgranate: Gegner sehen nicht durch den Rauch (auch nicht hinein / heraus)
// feste Fundorte (Haeuser, Gelaende): ein aufgehobenes Teil liegt zur neuen Welle mit dieser Chance wieder da
export const LOOT_RESPAWN_CHANCE = 0.4;
export const SMOKE = { start: 1, max: 1, perWave: 1, fuse: 1.6, radius: 5.5, height: 4.5, duration: 16, grow: 2.5 };
export const WEAPON_DROP_CHANCE = 0.3;   // Gegner laesst seine Waffe fallen
export const WEAPONS = [
  // speed = Lauftempo mit dieser Waffe in der Hand (schwere Waffen bremsen, mit dem Messer ist man am schnellsten)
  { name: 'PISTOLE', secondary: true, falloff: 0.86, speed: 1.0, image: 'weapon_pistole', sound: 'shot_smg', color: 0x2a2a2e,
    mag: 12, fireRate: 0.2, reload: 1.1, range: 70, damage: 1, pellets: 1, spread: 1.2,
    splash: 0, auto: false, reserve: null, crate: 0, recoil: 1.4 },
  { name: 'GEWEHR', falloff: 0.96, speed: 0.95, image: 'weapon_gewehr', sound: 'shot_rifle', color: 0x2d2d34,
    mag: 12, fireRate: 0.16, reload: 1.2, range: 120, damage: 1, pellets: 1, spread: 0,
    splash: 0, auto: true, reserve: 96, crate: 36, recoil: 0.7 },
  { name: 'SMG', falloff: 0.84, speed: 0.99, image: 'weapon_smg', sound: 'shot_smg', color: 0x28373c,
    mag: 30, fireRate: 0.08, reload: 1.4, range: 90, damage: 1, pellets: 1, spread: 2.5,
    splash: 0, auto: true, reserve: 150, crate: 60, recoil: 0.4 },
  { name: 'SCHROTFLINTE', falloff: 0.72, speed: 0.94, image: 'weapon_schrotflinte', sound: 'shot_shotgun', color: 0x463223,
    mag: 6, fireRate: 0.75, reload: 1.8, range: 45, damage: 1, pellets: 8, spread: 8,
    splash: 0, auto: false, reserve: 30, crate: 12, recoil: 3.5 },
  { name: 'SCHARFSCHÜTZE', falloff: 0.99, speed: 0.9, image: 'weapon_scharfschuetze', sound: 'shot_sniper', color: 0x1e281e,
    mag: 5, fireRate: 1.1, reload: 2.0, range: 300, damage: 5, pellets: 1, spread: 0,
    splash: 0, auto: false, reserve: 20, crate: 8, recoil: 3.0, scope: true },
  { name: 'RAKETE', speed: 0.86, image: 'weapon_rakete', sound: 'shot_rocket', color: 0x3c3c1e,
    mag: 2, fireRate: 1.4, reload: 2.4, range: 200, damage: 6, pellets: 1, spread: 0,
    splash: 6, auto: false, reserve: 6, crate: 2, recoil: 4.0 },
  // Kampfmesser: immer dabei, Nahkampf (2 Treffer pro Soldat), kein Nachladen
  { name: 'MESSER', speed: 1.08, image: 'weapon_messer', sound: 'switch', color: 0x2a2a2e, melee: true,
    mag: 1, fireRate: 0.42, reload: 0, range: 2.3, damage: 1.6, pellets: 1, spread: 0,
    splash: 0, auto: false, reserve: null, crate: 0, recoil: 0 },
  // weitere Pistolen (Platz 2, man traegt immer nur eine): stark + langsam bzw. schnell + schwach
  { name: 'REVOLVER', secondary: true, falloff: 0.9, speed: 1.0, image: 'weapon_pistole', sound: 'shot_rifle', color: 0x3a3a40,
    mag: 6, fireRate: 0.5, reload: 2.1, range: 80, damage: 2.3, pellets: 1, spread: 0.8,
    splash: 0, auto: false, reserve: 36, crate: 12, recoil: 3.2 },
  { name: 'AUTOMATIK', secondary: true, falloff: 0.84, speed: 1.0, image: 'weapon_pistole', sound: 'shot_smg', color: 0x1e1e22,
    mag: 18, fireRate: 0.085, reload: 1.3, range: 60, damage: 0.75, pellets: 1, spread: 2.2,
    splash: 0, auto: true, reserve: 90, crate: 36, recoil: 0.9 },
  // Pistole mit Schalldaempfer: leise (Gegner hoeren sie nur auf wenige Meter), etwas schwaecher
  { name: 'SD-PISTOLE', secondary: true, silenced: true, falloff: 0.84, speed: 1.0, image: 'weapon_pistole', sound: 'shot_smg', color: 0x2a2a2e,
    mag: 10, fireRate: 0.26, reload: 1.4, range: 60, damage: 0.9, pellets: 1, spread: 1.1,
    splash: 0, auto: false, reserve: 40, crate: 20, recoil: 1.1 },
];
export const KNIFE = WEAPONS.findIndex((w) => w.melee);
/** Schaden nimmt mit der Entfernung ab (je 10 m ueber 15 m mal falloff, nie unter 45 %) */
export const falloff = (spec, d) => (spec.melee || !spec.falloff ? 1 : Math.max(0.45, spec.falloff ** (Math.max(0, d - 15) / 10)));
export const isPrimary = (i) => !!WEAPONS[i] && !WEAPONS[i].melee && !WEAPONS[i].secondary;
export const isSecondary = (i) => !!WEAPONS[i]?.secondary;

// ---------- Gegner-Waffen (Uniformfarbe = Waffentyp) ----------
export const ENEMY_WEAPONS = [
  // mag/reload: Magazin + Nachladezeit (zum Nachladen suchen sie Deckung), crouch: geduckt schiessen auf Distanz
  { name: 'GEWEHR', damage: 8, range: 26, interval: 2.6, accuracy: 0.5, stop: 13, mag: 5, reload: 2.4, crouch: true,
    gun: 0x19191e, gunLen: 0.75, tracer: 0xffc850, body: 0xb42d2d },
  { name: 'SMG', damage: 4, range: 18, interval: 1.1, accuracy: 0.45, stop: 9, mag: 10, reload: 2.2,
    gun: 0x28373c, gunLen: 0.6, tracer: 0xffeb82, body: 0xc86e28 },
  { name: 'SCHROTFLINTE', damage: 15, range: 12, interval: 2.0, accuracy: 0.65, stop: 6, mag: 4, reload: 2.6,
    gun: 0x4b3423, gunLen: 0.55, tracer: 0xffa03c, body: 0x824628, pellets: 5 },
  { name: 'SCHARFSCHÜTZE', damage: 26, range: 60, interval: 3.6, accuracy: 0.7, stop: 40, mag: 3, reload: 2.8, crouch: true,
    gun: 0x1e2a1e, gunLen: 1.1, tracer: 0x82dcff, body: 0x3c5f37 },
  { name: 'RAKETE', damage: 22, range: 32, interval: 3.9, accuracy: 0.42, stop: 20, mag: 1, reload: 2.5,
    gun: 0x3c3c1e, gunLen: 0.9, tracer: 0xff7828, body: 0x464650, explosive: true },
];

// ---------- Stellungen: Gegner laufen nicht stur hinter dem Spieler her, sondern suchen sich
// je nach Waffe einen eigenen Platz mit Sicht (min/max = Abstand zum Spieler, hold = Sekunden,
// die er dort bleibt, bevor er die Stellung wechselt; high = wie stark Anhoehen bevorzugt werden,
// spread = wie weit (Bogenmass) er um den Spieler herumgeht -> Angriffe aus verschiedenen Richtungen,
// win = Chance, sich stattdessen in einem Haus neben einem Fenster zu verstecken und hinauszuschiessen)
// Was Gegner ueber den Spieler wissen: Schuesse hoeren (m), Kameraden informieren (m, Fehler m),
// ungenaue Funkmeldung nach so vielen Sekunden ohne Info (Fehler m), Startwissen (Fehler m)
// Schritte sind zu hoeren: Radius (m), in dem Gegner einen laufenden Spieler bemerken. Ducken/Liegen = leise
export const NOISE = { walk: 9, sprint: 18, every: 0.5 };
// Fallschaden: ab dieser Aufprallgeschwindigkeit (m/s, ~3,5 m Fallhoehe), Schaden pro m/s darueber
export const FALL = { safe: 11, perMs: 9 };
// Schutzweste mit Helm (Fundstueck): faengt die Haelfte des Schadens ab, solange sie haelt
export const ARMOR = { max: 100, absorb: 0.5 };
// Gegner-Persoenlichkeiten: skill = Treffsicherheit, aggr = wie nah / wie oft er aus der Deckung kommt,
// react = Reaktionszeit-Faktor, team = wie weit er Kameraden informiert. Verteilung je Schwierigkeit.
export const ENEMY_PROFILES = [
  { name: 'Rekrut', skill: 0.8, aggr: 0.3, react: 1.35, team: 0.6 },
  { name: 'Soldat', skill: 1.0, aggr: 0.5, react: 1.0, team: 1.0 },
  { name: 'Veteran', skill: 1.12, aggr: 0.6, react: 0.8, team: 1.25 },
  { name: 'Elite', skill: 1.25, aggr: 0.8, react: 0.62, team: 1.5 },
];
export const PROFILE_WEIGHTS = { LEICHT: [5, 4, 1, 0], NORMAL: [2, 5, 2.5, 0.5], SCHWER: [0.5, 3, 4, 2.5] };
// Leichen: wie lange sie liegen (s), ab welcher Entfernung (m) Gegner sie entdecken -> Alarm
export const CORPSE = { stay: 45, see: 24 };
// Schalldaempfer: so weit hoeren Gegner den Schuss (m). Regen: Gehoer und Sicht schlechter (Faktor)
export const SILENCED_HEAR = 7;
export const RAIN = { hear: 0.65, spot: 1.3 };
// Gegner-Taschenlampen bei Nacht: Reichweite (m), so viel besser sehen sie darin
export const ENEMY_TORCH = { range: 16, night: 0.25 };
export const ENEMY_INTEL = { hear: 45, share: 30, shareErr: 4, radio: 45, radioErr: 30, spawnErr: 35 };
// Entdecken: Sichtfeld (Grad), ganz nah (m) merkt er es immer, Grundzeit (s) + 1 s je perM Meter;
// Faktoren: geduckt/liegend schneller verborgen (kleiner = schwerer zu sehen), still = laenger,
// Nacht = laenger, alarmiert (gerade gesehen/gehoert) = schneller
export const SPOT = { fov: 120, near: 4, base: 0.25, perM: 22, crouch: 0.55, prone: 0.3, still: 1.5, night: 2.0, alert: 2.2 };
export const ENEMY_POSTS = {
  'SCHARFSCHÜTZE': { min: 32, max: 56, hold: [16, 28], high: 1.0, spread: 1.3, cover: 3.5, win: 0.55 },
  GEWEHR: { min: 15, max: 25, hold: [7, 13], high: 0.45, spread: 1.4, cover: 2.5, win: 0.45 },
  RAKETE: { min: 16, max: 28, hold: [7, 12], high: 0.45, spread: 1.2, cover: 2.0, win: 0.3 },
  SMG: { min: 10, max: 17, hold: [5, 9], high: 0.2, spread: 1.6, cover: 2.0, win: 0.35 },
  SCHROTFLINTE: { min: 6, max: 11, hold: [4, 7], high: 0, spread: 1.7, cover: 1.6, win: 0 },
};

// ---------- Boss ----------
export const BOSS = {
  name: 'BOSS', hp: 30, scale: 1.7, speedFactor: 0.7, score: 150,
  weapon: { name: 'BOSS-KANONE', damage: 12, range: 40, interval: 1.5, accuracy: 0.5, stop: 12,
    gun: 0x141414, gunLen: 1.0, tracer: 0xff50c8, pellets: 3, explosive: true, body: 0x5a1e78 },
};
export const BOSS_FINAL = {
  name: 'FINAL BOSS', hp: 48, score: 300, scale: 2.0,
  weapon: { ...BOSS.weapon, damage: 14, interval: 1.15, pellets: 4, accuracy: 0.55 },
};

// ---------- Missionen (10 Stufen) ----------
// target: Gebaeudetyp des Ziels (weit weg vom Landepunkt). steps: nacheinander zu erledigen
//   reach = hinkommen (beim Turm: hinaufsteigen), secure = Gegenstand sichern (E halten) und tragen,
//   extract = mit dem Gegenstand (bzw. alle) zur Abholzone, eliminate = Zielperson ausschalten,
//   destroy = Sprengladung legen (E halten), dann Abstand halten
// item: gold | atom | intel   object: radio | warhead | depot   hour: Uhrzeit zu Beginn (sonst Morgen)
// garrison = Soldaten auf der Insel, towers = Scharfschuetzen auf Wachtuermen, jeeps/bikes = Fahrzeug-Besatzungen
export const MISSIONS = [
  { title: 'AUFKLÄRUNG', target: 'tower', garrison: 10, towers: 1, jeeps: 0, bikes: 1,
    text: 'Der Feind hat die Insel besetzt. Wir brauchen Augen auf das Gelände: Erreicht den Wachturm am anderen Ende der Insel, steigt hinauf und meldet die Lage. Danach ab zur Abholzone am Strand. Wer nicht gesehen wird, kommt heil zurück.',
    steps: [{ t: 'reach', label: 'Steigt auf den Wachturm' }, { t: 'extract', label: 'Ab zur Abholzone' }] },
  { title: 'GEHEIMDOKUMENTE', target: 'house', garrison: 12, towers: 2, jeeps: 1, bikes: 0, item: 'intel',
    text: 'In einem Haus im Dorf liegen Pläne des Feindes. Holt die Dokumente, bevor sie verbrannt werden, und bringt sie zur Abholzone. Fällt der Träger, liegen die Papiere am Boden – nehmt sie wieder auf.',
    steps: [{ t: 'secure', label: 'Sichert die Dokumente' }, { t: 'extract', label: 'Bringt die Dokumente zur Abholzone' }] },
  { title: 'GOLDRESERVE', target: 'house2', garrison: 14, towers: 2, jeeps: 1, bikes: 1, item: 'gold',
    text: 'Der Kommandant der Insel hortet Gold in einem großen Haus, um Waffen zu kaufen. Wir nehmen es ihm weg. Das Haus ist bewacht, auf den Türmen liegen Scharfschützen. Leise rein, mit dem Gold raus.',
    steps: [{ t: 'secure', label: 'Sichert das Gold' }, { t: 'extract', label: 'Bringt das Gold zur Abholzone' }] },
  { title: 'FUNKSTATION', target: 'bunker', garrison: 15, towers: 2, jeeps: 1, bikes: 1, object: 'radio',
    text: 'Ein Bunker auf der Insel ist die Funkzentrale des Feindes. Legt eine Sprengladung an die Funkanlage und bringt euch in Sicherheit. Ohne Funk kann er keine Verstärkung rufen – bis dahin aber schon.',
    steps: [{ t: 'destroy', label: 'Sprengt die Funkanlage' }, { t: 'extract', label: 'Ab zur Abholzone' }] },
  { title: 'DER KOMMANDANT', target: 'house2', garrison: 16, towers: 3, jeeps: 1, bikes: 1, boss: 'KOMMANDANT',
    text: 'Wir haben den Kommandanten der Insel gefunden: Er verschanzt sich in einem großen Haus, umgeben von seinen besten Leuten. Schaltet ihn aus und verschwindet, bevor seine Truppen euch einkreisen.',
    steps: [{ t: 'eliminate', label: 'Schaltet den Kommandanten aus' }, { t: 'extract', label: 'Ab zur Abholzone' }] },
  { title: 'ATOMMATERIAL', target: 'bunker', garrison: 18, towers: 3, jeeps: 2, bikes: 1, item: 'atom',
    text: 'Geheimdienst-Meldung: In einem Bunker lagert ein Koffer mit radioaktivem Material. Er darf auf keinen Fall in falsche Hände fallen. Sichert den Koffer und bringt ihn zur Abholzone.',
    steps: [{ t: 'secure', label: 'Sichert den Atomkoffer' }, { t: 'extract', label: 'Bringt den Koffer zur Abholzone' }] },
  { title: 'WAFFENLAGER', target: 'shed', garrison: 20, towers: 3, jeeps: 2, bikes: 2, object: 'depot',
    text: 'In einer Hütte stapeln sich Waffen und Munition für einen Angriff auf das Festland. Jagt das Lager in die Luft. Rechnet mit Fahrzeugen: Der Feind bewacht seine Vorräte mit Jeeps und Motorrädern.',
    steps: [{ t: 'destroy', label: 'Sprengt das Waffenlager' }, { t: 'extract', label: 'Ab zur Abholzone' }] },
  { title: 'GOLDTRANSPORT', hour: 22.5, target: 'house2', garrison: 24, towers: 4, jeeps: 2, bikes: 2, item: 'gold',
    text: 'Der Feind hat neues Gold auf die Insel gebracht und will es heute Nacht wegschaffen. Kommt ihm zuvor. Diesmal ist die Insel voller Patrouillen – überlegt euch euren Weg gut.',
    steps: [{ t: 'secure', label: 'Sichert das Gold' }, { t: 'extract', label: 'Bringt das Gold zur Abholzone' }] },
  { title: 'SPRENGKOPF', hour: 19.6, target: 'bunker', garrison: 26, towers: 4, jeeps: 2, bikes: 2, object: 'warhead',
    text: 'Im stärksten Bunker der Insel wird ein Atomsprengkopf zusammengebaut. Macht ihn unbrauchbar: Sprengladung anbringen, weg da, und dann nichts wie zur Abholzone.',
    steps: [{ t: 'destroy', label: 'Sprengt den Sprengkopf' }, { t: 'extract', label: 'Ab zur Abholzone' }] },
  { title: 'DER GENERAL', target: 'house2', garrison: 28, towers: 5, jeeps: 2, bikes: 2, boss: 'GENERAL', item: 'atom',
    text: 'Letzte Mission. Der General selbst ist auf der Insel – mit den Codes für das Atommaterial. Schaltet ihn aus, nehmt seinen Koffer und bringt ihn zur Abholzone. Danach ist die Insel frei.',
    steps: [{ t: 'eliminate', label: 'Schaltet den General aus' }, { t: 'secure', label: 'Nehmt den Atomkoffer' }, { t: 'extract', label: 'Bringt den Koffer zur Abholzone' }] },
];
export const ITEM_NAMES = { gold: 'GOLD', atom: 'ATOMKOFFER', intel: 'DOKUMENTE' };
// Alarm: wie lange er nach der letzten Sichtung anhaelt (s), alle wie viele s Verstaerkung kommt, wie viele
export const ALARM = { duration: 60, reinforceEvery: 35, reinforce: 2, maxExtra: 10 };
// Zeitlimit je Mission (Minuten): Mission 1 = 10,5 min ... Mission 10 = 15 min; leicht mehr, schwer weniger Zeit.
// Laeuft die Zeit ab, ist die Mission gescheitert. Warnungen bei 2 min, 1 min, 30 s und 10 s.
export const MISSION_LIMIT = { base: 10, perLevel: 0.5, diff: { LEICHT: 1.3, NORMAL: 1, SCHWER: 0.8 }, warn: [120, 60, 30, 10] };
export const missionLimit = (level, diff) => Math.round((MISSION_LIMIT.base + MISSION_LIMIT.perLevel * level) * (MISSION_LIMIT.diff[diff] ?? 1) * 60);
export const MISSION_TIMES = { secure: 3, repick: 1.2, plant: 4, fuse: 8, blast: 9, respawn: 30, extractR: 8, reachR: 6 };
// Bord-MG in Gegnerhand (Jeep-Schuetze)
export const ENEMY_MG = { name: 'BORD-MG', damage: 4, range: 70, interval: 0.24, accuracy: 0.3, stop: 0, mag: 30, reload: 3,
  gun: 0x19191e, gunLen: 0.9, tracer: 0xffd27a, body: 0x6a6a50 };

// ---------- Wellen ----------
export const WIN_WAVE = 10;
export const BASE_ENEMIES = 3;
export const ENEMIES_PER_WAVE = 2;
export const WAVE_BREAK = 8.0;
export const BOSS_WAVES = [5, 10];
// Mehr Spieler = mehr Gegner: Faktor pro zusaetzlichem Spieler
export const EXTRA_ENEMIES_PER_PLAYER = 0.6;
export const EXTRA_BOSS_HP_PER_PLAYER = 0.6;
export const MAX_ALIVE_ENEMIES = 40;     // Rest kommt nach, wenn Platz frei wird

// ---------- Drops ----------
export const DROP_AMMO_CHANCE = 0.4;
export const DROP_HEALTH_CHANCE = 0.2;
export const HEALTH_PACK_AMOUNT = 25;
export const PICKUP_RADIUS = 1.8;
export const PICKUP_LIFETIME = 30;

// ---------- Schwierigkeit ----------
export const DIFFICULTIES = {
  // react = Sekunden, bis ein Gegner nach dem Entdecken zum ersten Mal schiesst (Reaktion + Zoegern)
  // nade = wie oft Gegner Granaten werfen (Faktor auf Wahrscheinlichkeit, Pause dazwischen entsprechend laenger)
  LEICHT: { dmg: 0.6, acc: 0.8, hp: 1.0, score: 0.75, speed: 0.9, react: 1.4, nade: 0.4 },
  NORMAL: { dmg: 1.0, acc: 1.0, hp: 1.0, score: 1.0, speed: 1.0, react: 0.85, nade: 1 },
  SCHWER: { dmg: 1.35, acc: 1.15, hp: 1.34, score: 1.5, speed: 1.12, react: 0.45, nade: 1.3 },
};
export const DEFAULT_DIFFICULTY = 'NORMAL';

// Farben der Spieler (fuer Figur, Namensschild, Teamliste)
export const PLAYER_COLORS = [0x3fa9f5, 0x7ed957, 0xffc93c, 0xff6fb5];

// ---------- Fahrzeuge (Jeep) ----------
export const VEHICLE = {
  maxSpeed: 21,          // m/s (~75 km/h)
  maxReverse: 7,
  accel: 8.5,
  brake: 18,
  drag: 2.2,
  wheelbase: 2.5,
  maxSteer: 0.55,        // Radiant
  hp: 160,
  runOverSpeed: 4.5,     // ab hier werden Gegner ueberfahren
  halfW: 0.95, halfL: 2.0,
  // Sitze (lokal: +Z vorne, +X links): Fahrer links vorne, Beifahrer, zwei hinten
  // Sitz 2 = Schuetze am Bord-MG (steht hinten in der Mitte)
  seats: [[0.42, 0.95, 0.15], [-0.42, 0.95, 0.15], [0, 0.8, -1.3], [-0.42, 1.0, -0.95]],
  enterRadius: 3.6,
  occupantDamage: 0.55,  // Mitfahrer sind teilweise gedeckt
};

// ---------- Boote (Schlauchboot / RIB) ----------
export const BOAT = {
  maxSpeed: 17, maxReverse: 4, accel: 6.5, drag: 0.35, turn: 1.15, hp: 120,
  halfW: 1.25, halfL: 2.9,
  // Sitze (lokal: +Z vorne, +X links): Fahrer an der Konsole, Beifahrer, zwei vorne
  // Sitz 2 = Schuetze am Bug-MG (kniet)
  seats: [[0.32, 0.62, -1.15], [-0.36, 0.62, -1.15], [0, 0.45, 0.9], [-0.38, 0.6, 0.55]],
  enterRadius: 4.5,
  occupantDamage: 0.7,
};
// ---------- Motorrad (Enduro, Fahrer + Sozius) ----------
export const BIKE = {
  maxSpeed: 26, maxReverse: 2.5, accel: 11, brake: 20, drag: 2.4,
  wheelbase: 1.44, maxSteer: 0.5, hp: 70, runOverSpeed: 5,
  halfW: 0.45, halfL: 1.15,
  seats: [[0, 0.92, -0.04], [0, 1.0, -0.62]],
  enterRadius: 2.6,
  occupantDamage: 1.0,   // keine Deckung
};
// Reifen (Jeep 4, Motorrad 2) bzw. Aussenborder (Boot 2) lassen sich zerschiessen
export const TYRE_HP = { jeep: 1, bike: 1, boat: 3 };
// Bordgeschuetz: Jeep (auf dem Ueberrollbuegel) und Boot (am Bug), bedient von Sitz 2
export const MOUNTED_MG = { name: 'BORD-MG', sound: 'shot_rifle', mag: 0, fireRate: 0.075, range: 160, damage: 1.4, pellets: 1,
  spread: 1.4, splash: 0, auto: true, recoil: 0.35, reserve: null, heatPerShot: 0.035, cool: 0.38, lock: 2.2 };
export const MG_SEAT = { jeep: 2, boat: 2 };
// Sitzwechsel (Taste B / Knopf): als Fahrer nur bis zu diesem Tempo (m/s), sonst erst bremsen
export const SEAT_SWITCH_SPEED = 2.5;
export const MG_MOUNT = { jeep: [0, 2.02, -0.62], boat: [0, 0.74, 1.55] };
export const MG_EYE = { jeep: 1.8, boat: 1.0 };
// Standplatz des Schuetzen relativ zum MG-Drehkranz (dreht mit): [hoch, zurueck]
export const MG_STAND = { jeep: [-1.4, 0.62], boat: [-0.5, 0.72] };
export const VEHICLE_NAMES = { jeep: 'Jeep', boat: 'Boot', bike: 'Motorrad' };
/** Daten je Fahrzeugtyp. */
export const vehicleType = (type) => (type === 'boat' ? BOAT : type === 'bike' ? BIKE : VEHICLE);

// ---------- Tageszeit + Wetter ----------
export const DAY_MINUTES = 14;          // ein ganzer Tag dauert so viele echte Minuten
export const START_HOUR = 8.5;
export const WEATHERS = ['clear', 'cloudy', 'rain', 'fog'];
export const WEATHER_NAMES = { clear: 'Sonnig', cloudy: 'Bewölkt', rain: 'Regen', fog: 'Nebel' };
export const WEATHER_WEIGHTS = { clear: 0.38, cloudy: 0.27, rain: 0.2, fog: 0.15 };
export const WEATHER_MIN_S = 120, WEATHER_MAX_S = 240, WEATHER_BLEND_S = 25;
/** Wie weit Gegner sehen koennen (m) - Nebel, Regen und Nacht schraenken ein. */
export function visibility(weather, night) {
  const w = { clear: 999, cloudy: 999, rain: 90, fog: 55 }[weather] ?? 999;
  return Math.min(w, night > 0.5 ? 60 : 999);
}
/** 0 = Tag, 1 = tiefe Nacht (aus der Uhrzeit in Stunden). */
export function nightFactor(hour) {
  return Math.min(1, Math.max(0, (-sunElevation(hour) + 0.08) / 0.3));
}
/** Sonnenhoehe -1..1: Tag von 5 bis 21 Uhr (16 h), Nacht 8 h -> Naechte sind kuerzer. */
export function sunElevation(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h <= 21) return Math.sin(((h - 5) / 16) * Math.PI);
  const n = h > 21 ? h - 21 : h + 3;          // 0..8 Stunden Nacht
  return -Math.sin((n / 8) * Math.PI);
}
