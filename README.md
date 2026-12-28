# Wave Breakers

Koop-Shooter im Browser: Bis zu **4 Spieler** halten zusammen eine Insel gegen
**10 Wellen** von Soldaten, mit **Bossen in Welle 5 und 10**.

Die Browser-Version basiert auf dem Python/Ursina-Spiel „Mein erstes Shooter-Spiel“
(*developed by Hüseyin*). Werte, Waffen, Gegner-KI, Wellen und Drops wurden von dort übernommen.

## So spielt man zusammen

1. Einer öffnet das Spiel, gibt einen Namen ein und klickt **NEUEN RAUM ERSTELLEN**.
2. Über **Einladungslink kopieren** schickt er den Link an die Freunde
   (oder sagt ihnen den 4-stelligen **Code**).
3. Wenn alle da sind, wählt der Host die Schwierigkeit und klickt **SPIEL STARTEN**.
   Man kann auch noch beitreten, während das Spiel schon läuft.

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
| 1–5, Q, Mausrad | Waffe wechseln |
| C | ducken |
| X | hinlegen |
| E (halten) | Mitspieler wiederbeleben |
| V | Ego- / 3rd-Person-Ansicht |
| Tab | Punktetabelle |
| T / Enter | Chat |
| M / N | Ton / Musik an/aus |
| Esc | Menü (das Spiel läuft weiter) |

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
npm install
npm run dev
```

Dann <http://localhost:5173> öffnen. Mitspieler im selben WLAN können über
`http://<deine-IP>:5173` beitreten.

Produktions-Build (genau so läuft es auch online):

```bash
npm run build
npm start          # http://localhost:3000
```

## Online stellen (Render, kostenlos)

1. Auf <https://render.com> mit GitHub anmelden.
2. **New → Blueprint** wählen und dieses Repo auswählen. Render liest die Datei `render.yaml`.
3. Nach dem Build ist das Spiel unter `https://wave-breakers-xxxx.onrender.com` erreichbar.

Hinweis: Der kostenlose Render-Plan legt den Server nach ca. 15 min ohne Besucher schlafen.
Der erste Aufruf danach dauert dann etwa 30–60 s.

Jeder andere Node-Host mit WebSocket-Unterstützung geht auch (Railway, Fly.io, eigener VPS).
Eine reine Static-Seite wie GitHub Pages reicht nicht, weil der Spielserver mitlaufen muss.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `shared/` | Einstellungen (`config.js`) und Insel/Kollision (`world.js`). Läuft auf Server **und** Client, gleicher Seed bedeutet gleiche Insel für alle |
| `server/` | Node + Socket.IO: Räume, Wellen, Gegner-KI, Leben, Punkte, Drops, Wiederbeleben (der Server hat das letzte Wort) |
| `client/` | Three.js: 3D-Welt, Figuren, Waffen, HUD, Menüs, Ton |

Balancing (Leben, Schaden, Wellen, Waffen …) lässt sich in `shared/config.js` anpassen.
