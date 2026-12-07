
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 1e5
});

const rooms = new Map();

const MAX_PLAYERS = 8;
const COUNTDOWN_MS = 3000;

app.use(express.static(__dirname));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

function cleanCode(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 8);
}

function snapshot(room) {
  return [...room.players.values()].map(p => ({ ...p }));
}

function publishCount(code) {
  const room = rooms.get(code);
  if (room) io.to(code).emit('room:count', room.players.size);
}

function publishRoom(code) {
  const room = rooms.get(code);
  if (!room) return;

  const players = snapshot(room);

  io.to(code).emit('room:players', players);
  io.to(code).emit('room:state', {
    hostId: room.hostId,
    phase: room.phase,
    players
  });
}

function publishRaceResults(code, room) {
  const results = [...room.players.values()]
    .filter(p => p.finished)
    .sort((a, b) => a.finishTime - b.finishTime)
    .map((p, index) => ({
      position: index + 1,
      id: p.id,
      name: p.name,
      car: p.car,
      finishTime: p.finishTime
    }));

  io.to(code).emit('race:results', {
    results,
    totalPlayers: room.players.size,
    finishedPlayers: results.length
  });
}

function cancelPreparation(room) {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }

  room.phase = 'lobby';
  room.startAt = null;
  room.loadedPlayers.clear();

  for (const player of room.players.values()) {
    player.ready = false;
    player.finished = false;
    player.finishTime = null;
  }
}

io.on('connection', socket => {
  console.log('Player connected:', socket.id);

  // CREATE ROOM
  socket.on('room:create', (data = {}, ack = () => {}) => {
    let code = cleanCode(data.roomCode);

    if (!code || code === 'CHAMONIX') {
      do {
        code = crypto.randomBytes(3)
          .toString('hex')
          .toUpperCase();
      } while (rooms.has(code));
    }

    if (rooms.has(code)) {
      ack({ ok: false, error: 'That room already exists.' });
      return;
    }

    enterRoom(socket, code, data, ack);
  });

  // JOIN ROOM
  socket.on('room:join', (data = {}, ack = () => {}) => {
    const code = cleanCode(data.roomCode);
    const room = rooms.get(code);

    if (!room) {
      ack({ ok: false, error: 'Room not found.' });
      return;
    }

    if (room.phase !== 'lobby') {
      ack({ ok: false, error: 'Race has already started. Room is locked.' });
      return;
    }

    if (room.players.size >= MAX_PLAYERS) {
      ack({ ok: false, error: 'Room is full. Maximum 8 players.' });
      return;
    }

    enterRoom(socket, code, data, ack);
  });

  // ENTER ROOM
  function enterRoom(sock, code, data, ack) {
    let room = rooms.get(code);

    if (!room) {
      room = {
        players: new Map(),
        loadedPlayers: new Set(),
        hostId: sock.id,
        phase: 'lobby',
        startAt: null,
        countdownTimer: null,
        raceStartedAt: null
      };

      rooms.set(code, room);
    }

    if (room.players.size >= MAX_PLAYERS) {
      ack({ ok: false, error: 'Room is full.' });
      return;
    }

    const player = {
      id: sock.id,
      name: String(data.playerName || 'Racer').slice(0, 18),

      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,

      lap: 1,
      checkpoint: 0,
      car: '',

      ready: false,
      loaded: false,
      finished: false,
      finishTime: null
    };

    room.players.set(sock.id, player);

    sock.join(code);
    sock.data.roomCode = code;

    ack({
      ok: true,
      roomCode: code,
      playerId: sock.id,
      players: room.players.size,
      hostId: room.hostId
    });

    publishRoom(code);
    publishCount(code);

    console.log(
      `${player.name} joined ${code}. ${room.players.size}/${MAX_PLAYERS}`
    );
  }

  // SYNC ROOM
  socket.on('room:sync', () => {
    const code = socket.data.roomCode;
    if (code && rooms.has(code)) publishRoom(code);
  });

  // READY / NOT READY
  socket.on('room:ready', (ready, ack = () => {}) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || room.phase !== 'lobby') {
      ack({ ok: false, error: 'Lobby is not available.' });
      return;
    }

    const player = room.players.get(socket.id);

    if (!player) {
      ack({ ok: false, error: 'Player not found.' });
      return;
    }

    player.ready = ready === true;
    publishRoom(code);

    ack({ ok: true, ready: player.ready });
  });

  // HOST REQUESTS RACE PREPARATION
  socket.on('race:start', (_data, ack = () => {}) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) {
      ack({ ok: false, error: 'Room not found.' });
      return;
    }

    if (socket.id !== room.hostId) {
      ack({ ok: false, error: 'Only the host can start the race.' });
      return;
    }

    if (room.phase !== 'lobby') {
      ack({ ok: false, error: 'Race is not in the lobby state.' });
      return;
    }

    if (room.players.size < 1 || room.players.size > MAX_PLAYERS) {
      ack({ ok: false, error: 'Room must contain 1–8 players.' });
      return;
    }

    const allReady = [...room.players.values()]
      .every(p => p.ready);

    if (!allReady) {
      ack({ ok: false, error: 'Everyone must press READY.' });
      return;
    }

    room.phase = 'loading';
    room.startAt = null;
    room.loadedPlayers.clear();
    room.raceStartedAt = null;

    for (const p of room.players.values()) {
      p.loaded = false;
      p.finished = false;
      p.finishTime = null;
      p.lap = 1;
      p.checkpoint = 0;
    }

    io.to(code).emit('race:prepare', {
      players: room.players.size
    });

    publishRoom(code);

    ack({ ok: true, message: 'Preparing all players.' });

    console.log(`Preparing race in room ${code}`);
  });

  // CLIENT REPORTS THAT ITS RACING SCENE IS LOADED
  socket.on('race:loaded', (_data, ack = () => {}) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || room.phase !== 'loading') {
      ack({ ok: false, error: 'Race is not waiting for loading.' });
      return;
    }

    const player = room.players.get(socket.id);

    if (!player) {
      ack({ ok: false, error: 'Player not found.' });
      return;
    }

    if (room.loadedPlayers.has(socket.id)) {
      ack({ ok: true, alreadyLoaded: true });
      return;
    }

    room.loadedPlayers.add(socket.id);
    player.loaded = true;

    const loaded = room.loadedPlayers.size;
    const total = room.players.size;

    io.to(code).emit('race:loading', { loaded, total });

    publishRoom(code);

    ack({ ok: true, loaded, total });

    console.log(`Room ${code}: ${loaded}/${total} players loaded`);

    // Wait until every connected player is ready.
    if (loaded !== total) return;

    room.phase = 'countdown';
    room.startAt = Date.now() + COUNTDOWN_MS;

    const startAt = room.startAt;

    io.to(code).emit('race:countdown', {
      startAt,
      duration: COUNTDOWN_MS
    });

    publishRoom(code);

    room.countdownTimer = setTimeout(() => {
      const currentRoom = rooms.get(code);

      if (!currentRoom ||
          currentRoom.phase !== 'countdown' ||
          currentRoom.startAt !== startAt) {
        return;
      }

      currentRoom.countdownTimer = null;
      currentRoom.phase = 'racing';
      currentRoom.raceStartedAt = startAt;

      io.to(code).emit('race:started', {
        startedAt: startAt
      });

      publishRoom(code);

      console.log(`Race started in room ${code}`);
    }, Math.max(0, startAt - Date.now()));
  });

  // PLAYER MOVEMENT AND LIVE RACE PROGRESS
  socket.on('player:update', data => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || !room.players.has(socket.id)) return;

    const player = room.players.get(socket.id);

    for (const key of ['x', 'y', 'z', 'yaw', 'speed']) {
      if (Number.isFinite(data?.[key])) {
        player[key] = Math.max(-1e7, Math.min(1e7, data[key]));
      }
    }

    if (Number.isInteger(data?.lap)) {
      player.lap = Math.max(1, Math.min(99, data.lap));
    }

    if (Number.isInteger(data?.checkpoint)) {
      player.checkpoint = Math.max(0, Math.min(999, data.checkpoint));
    }

    if (typeof data?.car === 'string') {
      player.car = data.car.slice(0, 200);
    }

    // Ignore movement from players who have already finished.
    if (player.finished) return;

    socket.to(code).emit('player:state', { ...player });

    // Broadcast a complete scoreboard snapshot.
    if (room.phase === 'racing') {
      io.to(code).emit('race:progress', {
        players: snapshot(room)
      });
    }
  });

  // PLAYER FINISHES THE RACE
  socket.on('race:finish', (_data, ack = () => {}) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || room.phase !== 'racing') {
      ack({ ok: false, error: 'Race is not active.' });
      return;
    }

    const player = room.players.get(socket.id);

    if (!player) {
      ack({ ok: false, error: 'Player not found.' });
      return;
    }

    if (player.finished) {
      ack({ ok: true, alreadyFinished: true });
      return;
    }

    player.finished = true;
    player.speed = 0;
    player.finishTime = Math.max(
      0,
      Date.now() - room.raceStartedAt
    );

    const finishedCount = [...room.players.values()]
      .filter(p => p.finished).length;

    publishRaceResults(code, room);

    io.to(code).emit('race:player-finished', {
      id: player.id,
      name: player.name,
      finishTime: player.finishTime,
      finishedPlayers: finishedCount,
      totalPlayers: room.players.size
    });

    ack({
      ok: true,
      finishTime: player.finishTime,
      position: finishedCount
    });

    const allFinished = [...room.players.values()]
      .every(p => p.finished);

    if (allFinished) {
      room.phase = 'finished';

      io.to(code).emit('race:complete', {
        results: [...room.players.values()]
          .sort((a, b) => a.finishTime - b.finishTime)
          .map((p, index) => ({
            position: index + 1,
            id: p.id,
            name: p.name,
            car: p.car,
            finishTime: p.finishTime
          }))
      });

      publishRoom(code);

      console.log(`All players finished in room ${code}`);
    }
  });

  // DISCONNECT
  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) return;

    const leavingPlayer = room.players.get(socket.id);

    room.players.delete(socket.id);
    room.loadedPlayers.delete(socket.id);

    socket.to(code).emit('player:left', socket.id);

    // Cancel preparation/countdown if someone leaves before the race.
    if (room.phase === 'loading' || room.phase === 'countdown') {
      cancelPreparation(room);

      io.to(code).emit('race:cancelled', {
        reason: 'A player disconnected. Everyone must get ready again.'
      });
    }

    // Assign a new host.
    if (room.hostId === socket.id && room.players.size > 0) {
      room.hostId = room.players.keys().next().value;

      io.to(code).emit('room:host-changed', {
        hostId: room.hostId
      });
    }

    console.log('Player disconnected:', leavingPlayer?.name || socket.id);

    if (room.players.size === 0) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);

      rooms.delete(code);
      console.log('Room deleted:', code);
    } else {
      publishRoom(code);
      publishCount(code);

      if (room.phase === 'racing') {
        io.to(code).emit('race:progress', {
          players: snapshot(room)
        });
      }
    }
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Chamonix multiplayer server: http://localhost:${PORT}`);
});
