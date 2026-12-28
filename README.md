# Wave Breakers

Koop-Shooter im Browser: Bis zu **4 Spieler** halten zusammen eine Insel gegen
**10 Wellen** von Soldaten, mit **Bossen in Welle 5 und 10**.

**Kein eigener Server nötig.** Die Spieler verbinden sich direkt Browser-zu-Browser (WebRTC).
Der Browser des Spielers, der den Raum erstellt (Host), berechnet Gegner, Wellen und Punkte.

Die Browser-Version basiert auf dem Python/Ursina-Spiel „Mein erstes Shooter-Spiel“
(*developed by Hüseyin*). Werte, Waffen, Gegner-KI, Wellen und Drops wurden von dort übernommen.

## Die Insel

- **Durchmesser rund 260 m**, ringsum ein echtes Gebirge mit Schneegipfeln hinter dem Meer
- **6 Dörfer** mit Ziegel- und Putzhäusern (auch zweistöckig), Schuppen und Mauern
- **4 Militärposten** mit Bunker, Wachturm und Sandsack-Stellungen, dazu verstreute Deckung
- **Häuser, Bunker und Schuppen sind begehbar:** echte Türöffnungen und Fenster (man kann hinein- und hinausschießen),
  zweistöckige Häuser mit Treppe und Obergeschoss, Zwischenwände mit Durchgang, Bunker mit Sehschlitz
- **Eingerichtet:** Tische mit Stühlen, Küchenzeilen, Sofas, Regale, Betten, Nachttische, Schränke;
  im Bunker Munitionskisten, Metallregal und Funktisch, im Schuppen eine Werkbank. Möbel sind Deckung.
- **Gegner stürmen Häuser:** Sie suchen den Weg durch Tür, Durchgang und Treppe bis zu dir
- über 300 Bäume, Felsen, Büsche, Farne, umgestürzte Baumstämme (Deckung), Kisten und Fässer
- physikalischer Himmel mit Sonnenstand und volumetrischen Wolken; das Licht kommt aus diesem Himmel
- Meer mit Wellen, Himmelsspiegelung, Sonnenglitzern, Farbe nach Wassertiefe und Brandung an der echten Küstenlinie
- Gras wiegt sich im Wind; Umgebungsgeräusche: Wind, Meeresrauschen (am Strand lauter), Vögel
- Gegner tauchen 50–80 m von euch entfernt auf und rücken dann vor

## So spielt man zusammen

1. Einer öffnet das Spiel, gibt einen Namen ein und klickt **NEUEN RAUM ERSTELLEN**. Er ist dann der **Host**.
2. Über **Einladungslink kopieren** schickt er den Link an die Freunde
   (oder sagt ihnen den 4-stelligen **Code**).
3. Wenn alle da sind, wählt der Host die Schwierigkeit und klickt **SPIEL STARTEN**.
   Man kann auch noch beitreten, während das Spiel schon läuft.

**Wichtig:** Der Host muss das Spiel offen lassen. Schließt er den Tab, endet die Runde für alle.
Kurz den Tab wechseln ist in Ordnung, dann läuft die Simulation weiter.

**Waffen sammeln**
- Jeder startet **nur mit einer Pistole**.
- Waffen liegen in Gebäuden: Gewehr, MP und Schrotflinte in Häusern, das **Scharfschützengewehr im Obergeschoss**
  der zweistöckigen Häuser, Schrotflinten in Schuppen, **Raketenwerfer in Bunkern** (blau auf dem Radar).
- Gefallene Gegner lassen manchmal ihre Waffe fallen, der Boss immer seinen Raketenwerfer.
- Einfach drüberlaufen: neue Waffe wird ausgerüstet, eine schon vorhandene gibt Munition.
- Aufgehobene Waffen liegen zur nächsten Welle wieder am Fundort. Wer fällt, kommt nur mit der Pistole zurück.

**Jeeps**
- 11 Militär-Jeeps stehen an den Dörfern, Militärposten und nahe beim Start.
- 4 Plätze: der Erste ist Fahrer, die anderen sind Mitfahrer und **können aus dem Jeep schießen**.
- Gegner kann man **überfahren**. Mitfahrer sind halb gedeckt, aber Explosionen beschädigen den Jeep –
  wird er zerstört, fliegen alle heraus. Zerstörte Jeeps stehen zur nächsten Welle wieder am Parkplatz.

**Boote**
- 4 Schlauchboote (RIB) liegen vor den Stränden – ins flache Wasser waten und mit **F** einsteigen.
- Das Boot gleitet und driftet in Kurven, schaukelt auf den Wellen, hebt bei Tempo den Bug und zieht Kielwasser.
- Am Strand läuft es auf Grund. 4 Plätze, Mitfahrer können schießen.

**Tag, Nacht und Wetter**
- Ein ganzer Tag dauert 14 Minuten: Sonne von 5 bis 21 Uhr, Morgen- und Abendrot, nachts Sterne, Mond
  und beleuchtete Fenster. Taschenlampe mit **L**.
- Das Wetter wechselt alle 2–4 Minuten fließend: **sonnig, bewölkt, Regen (mit Gewitter) oder Nebel**.
  Bei Regen wird der Boden nass, im Nebel sieht man nur ~60 m weit.
- Gegner sehen bei Nebel, Regen und nachts schlechter (geringere Reichweite, treffen seltener).
- Uhrzeit und Wetter gibt der Host vor – alle Spieler erleben dasselbe.

**Koop-Regeln**
- Gegner greifen immer den nächsten Spieler an. Je mehr Spieler, desto mehr Gegner und desto zäher der Boss.
- Wer kein Leben mehr hat, liegt **am Boden**. Ein Mitspieler stellt sich daneben und hält **E** gedrückt (3 s), um ihn wiederzubeleben.
- Wer 40 s lang nicht gerettet wird, fällt und kommt zur **nächsten Welle** zurück.
- Liegen alle am Boden, ist das Spiel vorbei.
- Drops (Munition und Medipacks) bekommt, wer zuerst darüberläuft.

## Steuerung

| Taste | Aktion |
|---|---|
| WASD | laufen |
| Shift | sprinten (Ausdauer) |
| Leertaste | springen / aufstehen |
| Maus / Linksklick | zielen / schießen |
| Rechtsklick | anvisieren (Scharfschütze: Zielfernrohr) |
| R | nachladen |
| 1–6, Q, Mausrad | Waffe wechseln (nur gefundene Waffen) |
| C | ducken |
| X | hinlegen |
| E (halten) | Mitspieler wiederbeleben |
| F | in Jeep oder Boot ein-/aussteigen |
| L | Taschenlampe an/aus |
| im Jeep: W/S, A/D, Leertaste | Gas/Bremse/rückwärts, lenken, Handbremse (Maus schaut sich um) |
| V | Ego- / 3rd-Person-Ansicht |
| Tab | Punktetabelle |
| T / Enter | Chat |
| M / N | Ton / Musik an/aus |
| Esc | Menü (das Spiel läuft weiter) |

## Handy / Tablet

Das Spiel erkennt Touch-Geräte automatisch und blendet eine Touch-Steuerung ein. Das Handy **quer halten**.

| Bedienung | Aktion |
|---|---|
| linke Hälfte: Finger ziehen | Joystick zum Laufen (ganz nach vorne ziehen = sprinten) |
| rechte Hälfte: wischen | umschauen |
| FEUER (halten, dabei ziehen) | schießen und gleichzeitig zielen |
| ZIEL | anvisieren an/aus |
| R / ⤒ / DUCK / LIEG | nachladen / springen / ducken / hinlegen |
| Waffen-Knopf | nächste Waffe |
| E HELFEN (erscheint neben Mitspielern am Boden) | halten zum Wiederbeleben |
| II | Menü |

Auf Handys wird die Grafik automatisch etwas reduziert (weniger Gras, kleinere Schatten), damit es flüssig läuft.
Handy- und PC-Spieler können zusammen im selben Raum spielen.
Zum Testen am PC lässt sich die Touch-Steuerung mit `?touch` an der Adresse erzwingen.

## Online stellen mit GitHub Pages (kostenlos, einmalig)

1. Im Repo auf GitHub: **Settings → Pages → Source: „GitHub Actions“** wählen.
2. Fertig. Bei jedem Push auf `main` baut GitHub das Spiel automatisch (siehe *Actions*-Tab)
   und stellt es unter **https://jalal-sarokhan.github.io/wave-breakers/** bereit.

GitHub Pages liefert nur die Dateien aus, dort läuft kein Spielserver.

## Lokal starten (zum Entwickeln)

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
npm install
npm run dev
```

Dann <http://localhost:5173> öffnen. Mitspieler im selben WLAN kommen über
`http://<deine-IP>:5173` rein.

## Wie die Verbindung funktioniert

- Für das **Kennenlernen** der Browser (Signaling) nutzt [PeerJS](https://peerjs.com) seinen kostenlosen
  öffentlichen Vermittlungsdienst `0.peerjs.com`. Danach laufen die Spieldaten **direkt** zwischen den Browsern.
- Lässt eine strenge Firewall (z. B. in manchen Firmen- oder Schulnetzen) keine direkte Verbindung zu,
  springen automatisch die TURN-Relays von PeerJS ein.

## Aufbau

| Ordner / Datei | Inhalt |
|---|---|
| `shared/config.js` | alle Einstellungen (Leben, Schaden, Wellen, Waffen …), hier wird balanciert |
| `shared/world.js` | Insel, Hindernisse, Kollision, Sichtlinien. Gleicher Seed bedeutet gleiche Insel für alle |
| `shared/room.js` | Spiellogik: Wellen, Gegner-KI, Leben, Punkte, Drops, Wiederbeleben |
| `client/src/host.worker.js` | lässt `room.js` beim Host in einem Web Worker laufen |
| `client/src/net.js` | Peer-to-Peer-Verbindung (PeerJS / WebRTC) |
| `client/src/*` | Three.js: 3D-Welt, Figuren, Waffen, HUD, Menüs, Ton |

## Grafik-Quellen und Lizenzen

| Was | Quelle | Lizenz |
|---|---|---|
| Soldat (Modell + Animationen Idle/Walk/Run) | three.js-Beispielmodell `Soldier.glb`, Charakter und Animationen von [Mixamo](https://www.mixamo.com) | Mixamo-Nutzungsbedingungen (frei in eigenen Spielen nutzbar) |
| Repetiergewehr, Dienstpistole, Munitionskiste, Fass, Felsen; Texturen für Boden, Gebirge, Schnee, Ziegel, Putz, Dachziegel, Beton, Wellblech, Holz | [Poly Haven](https://polyhaven.com) | CC0 (gemeinfrei) |
| Jeep | Karosserie selbst modelliert (`client/src/vehicles.js`), Reifen und Benzinkanister von Poly Haven | CC0 |
| MP, Schrotflinte, Raketenwerfer | selbst modelliert (`client/src/guns.js`) nach echten Vorbildern (MP5, Vorderschaft-Repetierflinte, RPG-7); Walnuss-, Metall- und Oliv-Texturen von Poly Haven | CC0 |
| Farn, Bodendecker (Sauerampfer) | [Poly Haven](https://polyhaven.com) | CC0 |
| Himmel + Wolken | three.js `Sky` (Preetham-Modell, volumetrische Wolken) | MIT |
| Bäume und Büsche (inkl. Rinden- und Blatt-Texturen) | [ez-tree](https://github.com/dgreenheck/ez-tree) von Daniel Greenheck | MIT |
| Sounds und Musik | aus dem Original-Spiel (selbst erzeugt) | — |
