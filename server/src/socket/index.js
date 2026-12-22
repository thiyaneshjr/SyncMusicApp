// Socket.io event handlers. Each phone opens one socket and joins one room.
//
// Client -> server
//   'room:join'  { code, clientId, name }  ack -> { ok, room, you } | { ok:false, error }
//   'room:leave'
//   'time:ping'  {}  ack -> { serverTime }   used by client/src/sync/clockSync.js
//   'playback:command' { action: play|pause|seek|next|prev|jump|remove, position?, index? }  host only
//                      { action: 'add', songId, libraryKey }   host adds a My Songs song to the queue
//   'playback:ended'   { qid }   host's player reached the end of the song
//   'playback:ready'   { qid }   my player has this song loaded
// Server -> client
//   'room:state'   full public room (member list, host status, songs) on every change
//   'host:changed' { memberId, name }  someone new is host
//   'room:closed'  { reason }
//   'playback:state' { song, status, position, startAt, version, serverTime }
//                    "at server time startAt, be at `position` seconds, playing/paused"
import { roomStore } from '../rooms/roomStore.js';
import { isValidRoomCode, normalizeRoomCode } from '../rooms/roomCode.js';
import { isValidClientId } from '../routes/rooms.js';
import { hasLibraryKey } from '../routes/library.js';
import { libraryRepo } from '../library/libraryRepo.js';

export function registerSocketHandlers(io) {
  // Turn store events into broadcasts to everyone in the room's Socket.io channel.
  roomStore.on('room:updated', (room) => {
    io.to(room.code).emit('room:state', roomStore.toPublic(room));
  });
  roomStore.on('host:changed', (room, member) => {
    io.to(room.code).emit('host:changed', { memberId: member.id, name: member.name });
    // Tell the new host privately so their UI unlocks the controls.
    io.to(member.socketId).emit('you:host', true);
  });
  roomStore.on('playback:updated', (room) => {
    io.to(room.code).emit('playback:state', { ...room.playback, serverTime: Date.now() });
  });
  roomStore.on('room:closed', (room, reason) => {
    io.to(room.code).emit('room:closed', { reason });
    io.in(room.code).socketsLeave(room.code);
  });

  io.on('connection', (socket) => {
    // Remembered per socket so 'disconnect' knows which room/member it was.
    socket.data.code = null;
    socket.data.clientId = null;

    // Clock sync: reply with the server's clock as fast as possible. The client measures
    // the round trip and works out how far its own clock is from ours (see clockSync.js).
    socket.on('time:ping', (_payload, ack) => {
      if (typeof ack === 'function') ack({ serverTime: Date.now() });
    });

    socket.on('room:join', async (payload = {}, ack = () => {}) => {
      try {
        const code = normalizeRoomCode(payload.code);
        const { clientId, name } = payload;
        if (!isValidRoomCode(code)) return ack({ ok: false, error: 'Invalid room code' });
        if (!isValidClientId(clientId)) return ack({ ok: false, error: 'Missing clientId' });

        const room = await roomStore.getRoom(code);
        if (!room) return ack({ ok: false, error: 'Room not found' });

        // A socket can only be in one room; leaving the previous one if it switches.
        if (socket.data.code && socket.data.code !== code) await leaveCurrent(socket);

        socket.data.code = code;
        socket.data.clientId = clientId;
        socket.join(code);
        const { member } = roomStore.join(room, { clientId, name, socketId: socket.id });

        ack({
          ok: true,
          room: roomStore.toPublic(room),
          you: { memberId: member.id, name: member.name, isHost: roomStore.isHost(room, clientId) },
          // Late joiners get the current anchor and work out where the song is right now.
          playback: { ...room.playback, serverTime: Date.now() },
        });
      } catch (err) {
        console.error('[socket] room:join failed', err);
        ack({ ok: false, error: 'Server error while joining' });
      }
    });

    socket.on('playback:command', async (cmd = {}, ack = () => {}) => {
      const room = socket.data.code && (await roomStore.getRoom(socket.data.code));
      if (!room) return ack({ ok: false, error: 'Not in a room' });
      if (!roomStore.isHost(room, socket.data.clientId)) {
        return ack({ ok: false, error: 'Only the host can control playback' });
      }
      try {
        if (cmd.action === 'add') {
          // The host picks from the library: check the key, then look the song up ourselves
          // (never trust a URL sent by a browser).
          if (!hasLibraryKey(cmd.libraryKey)) return ack({ ok: false, error: 'Wrong library key' });
          const s = await libraryRepo.getSong(cmd.songId);
          if (!s) return ack({ ok: false, error: 'Song not found' });
          cmd = {
            action: 'add',
            song: { id: s.id, source: 'url', sourceId: s.url, title: s.title, artist: s.artist, duration: s.duration },
          };
        }
        ack({ ok: true, playback: roomStore.command(room, cmd) });
      } catch (err) {
        ack({ ok: false, error: err.message });
      }
    });

    socket.on('playback:ready', async ({ qid } = {}) => {
      const room = socket.data.code && (await roomStore.getRoom(socket.data.code));
      const member = room?.members.get(socket.data.clientId);
      if (member) roomStore.markReady(room, member.id, qid);
    });

    // Backup for songs whose length we don't know: the host's player says when it finished.
    socket.on('playback:ended', async ({ qid } = {}) => {
      const room = socket.data.code && (await roomStore.getRoom(socket.data.code));
      if (room && roomStore.isHost(room, socket.data.clientId)) roomStore.songEnded(room, qid);
    });

    socket.on('room:leave', async (_payload, ack = () => {}) => {
      await leaveCurrent(socket);
      ack({ ok: true });
    });

    socket.on('disconnect', async () => {
      const { code, clientId } = socket.data;
      if (!code) return;
      const room = await roomStore.getRoom(code).catch(() => null);
      if (room) roomStore.disconnect(room, { clientId, socketId: socket.id });
    });
  });
}

async function leaveCurrent(socket) {
  const { code, clientId } = socket.data;
  if (!code) return;
  socket.leave(code);
  socket.data.code = null;
  const room = await roomStore.getRoom(code).catch(() => null);
  if (room) roomStore.leave(room, { clientId });
}
