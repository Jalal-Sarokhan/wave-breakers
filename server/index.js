// Wave Breakers - Spielserver.
// Liefert den gebauten Client (dist/) aus und verwaltet die Spielraeume ueber Socket.IO.
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../shared/config.js';
import { buildLayout } from '../shared/world.js';
import { Room } from './room.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const app = express();
const http = createServer(app);
const io = new Server(http, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, '..', 'dist')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const layout = buildLayout(C.WORLD_SEED);     // einmal berechnen, alle Raeume teilen die Insel
const rooms = new Map();

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Spieler';

io.on('connection', (socket) => {
  let room = null;

  const leave = () => {
    if (!room) return;
    socket.leave(room.code);
    room.removePlayer(socket.id);
    if (room.isEmpty()) {
      room.destroy();
      rooms.delete(room.code);
    }
    room = null;
  };

  socket.on('create', (data, ack) => {
    leave();
    room = new Room(io, makeCode(), layout);
    rooms.set(room.code, room);
    room.addPlayer(socket, cleanName(data?.name));
    ack?.({ ok: true, code: room.code, id: socket.id });
  });

  socket.on('join', (data, ack) => {
    const code = String(data?.code || '').toUpperCase().trim();
    const target = rooms.get(code);
    if (!target) return ack?.({ ok: false, error: 'Raum nicht gefunden.' });
    if (target.players.size >= C.MAX_PLAYERS) return ack?.({ ok: false, error: 'Raum ist voll.' });
    leave();
    room = target;
    room.addPlayer(socket, cleanName(data?.name));
    ack?.({ ok: true, code: room.code, id: socket.id, state: room.state });
  });

  socket.on('leave', leave);
  socket.on('difficulty', (name) => room?.setDifficulty(socket.id, name));
  socket.on('start', () => room?.start(socket.id));
  socket.on('state', (s) => room?.onState(socket.id, s));
  socket.on('shot', (s) => room?.onShot(socket.id, s || {}));
  socket.on('hit', (h) => room?.onHit(socket.id, h || {}));
  socket.on('boom', (b) => room?.onBoom(socket.id, b));
  socket.on('chat', (t) => room?.onChat(socket.id, t));
  socket.on('disconnect', leave);
});

http.listen(PORT, () => {
  console.log(`Wave Breakers Server laeuft auf http://localhost:${PORT}`);
});
