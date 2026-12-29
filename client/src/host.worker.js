// Laeuft nur beim Host: die komplette Spiel-Simulation (Gegner, Wellen, Punkte).
// Als Web Worker, damit das Spiel nicht stockt, wenn der Host kurz den Tab wechselt.
import { Room } from '../../shared/room.js';
import { buildLayout } from '../../shared/world.js';
import { WORLD_SEED } from '../../shared/config.js';

let room = null;

self.onmessage = ({ data: m }) => {
  switch (m.t) {
    case 'init':
      room = new Room(m.code, buildLayout(WORLD_SEED), (to, except, ev, data) => self.postMessage({ to, except, ev, data }));
      if (m.level >= 1 && m.level <= 10) room.level = m.level | 0;
      room.god = !!m.god;              // nur Tests: Spieler nehmen keinen Schaden
      break;
    case 'join':
      room.addPlayer(m.id, m.name);
      self.postMessage({ to: m.id, except: null, ev: 'joined', data: { ok: true, code: room.code, id: m.id, state: room.state } });
      break;
    case 'leave':
      room.removePlayer(m.id);
      break;
    case 'msg':
      room.handle(m.id, m.ev, m.data);
      break;
    default:
      break;
  }
};
