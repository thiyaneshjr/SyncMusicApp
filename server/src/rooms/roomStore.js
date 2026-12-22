// Live room state + the rules for who is in a room and who is host.
//
// Two kinds of ids:
//   clientId - a random secret each browser keeps in localStorage. It proves "I am the same
//              phone as before" after a reconnect, and proves host rights. Never broadcast.
//   memberId - a public id the server gives each member; safe to show to everyone.
//
// The store emits events ('room:updated', 'room:closed', 'host:changed') and the socket layer
// turns them into broadcasts, so this file has no Socket.io code and is easy to test.
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { dbEnabled } from '../db.js';
import { Room } from '../models/Room.js';
import { generateRoomCode } from './roomCode.js';

class RoomStore extends EventEmitter {
  constructor() {
    super();
    /** @type {Map<string, any>} code -> live room */
    this.rooms = new Map();
  }

  // ---------- create / load ----------

  async createRoom({ clientId, name }) {
    let code;
    // Retry on the (very unlikely) chance the code is already taken.
    for (let i = 0; i < 10; i++) {
      code = generateRoomCode();
      const taken = this.rooms.has(code) || (dbEnabled && (await Room.exists({ code })));
      if (!taken) break;
      code = null;
    }
    if (!code) throw new Error('Could not generate a free room code');

    const hostName = cleanName(name, 'Host');
    if (dbEnabled) await Room.create({ code, hostClientId: clientId, hostName });

    const room = this.#makeLiveRoom({ code, hostClientId: clientId, hostName });
    this.rooms.set(code, room);
    return room;
  }

  /** Returns the live room, loading it from MongoDB if the server restarted since. */
  async getRoom(code) {
    if (this.rooms.has(code)) return this.rooms.get(code);
    if (!dbEnabled) return null;
    const doc = await Room.findOne({ code }).lean();
    if (!doc) return null;
    const room = this.#makeLiveRoom(doc);
    this.rooms.set(code, room);
    return room;
  }

  #makeLiveRoom({ code, hostClientId, hostName }) {
    return {
      code,
      hostClientId,
      hostName,
      queue: [], // songs picked by the host, in order
      queueIndex: -1, // which one is current (-1 = none yet)
      endTimer: null, // fires when the current song ends, to play the next one
      members: new Map(), // clientId -> member
      hostAwaySince: null, // ms timestamp while host is disconnected
      hostTimer: null,
      createdAt: Date.now(),
      playback: initialPlayback(),
      readyMemberIds: new Set(), // members whose player has the current song loaded
    };
  }

  // ---------- membership ----------

  /**
   * Adds a member, or re-attaches a returning one (same clientId) to a new socket.
   * Returns { room, member }.
   */
  join(room, { clientId, name, socketId }) {
    let member = room.members.get(clientId);
    if (member) {
      clearTimeout(member.leaveTimer);
      member.leaveTimer = null;
      member.socketId = socketId;
      member.connected = true;
      if (name) member.name = cleanName(name, member.name);
    } else {
      member = {
        id: randomUUID().slice(0, 8),
        clientId,
        name: cleanName(name, 'Guest'),
        socketId,
        connected: true,
        joinedAt: Date.now(),
        leaveTimer: null,
      };
      room.members.set(clientId, member);
    }

    if (clientId === room.hostClientId) {
      // Host came back within the grace period: cancel the handover.
      clearTimeout(room.hostTimer);
      room.hostTimer = null;
      room.hostAwaySince = null;
      room.hostName = member.name;
    }

    this.#touch(room);
    this.emit('room:updated', room);
    return { room, member };
  }

  /**
   * Called when a socket drops. Ignored if the member has already reconnected on
   * a newer socket (the old socket's disconnect can arrive after the new join).
   */
  disconnect(room, { clientId, socketId }) {
    const member = room.members.get(clientId);
    if (!member || member.socketId !== socketId) return;
    member.connected = false;

    if (clientId === room.hostClientId) {
      room.hostAwaySince = Date.now();
      clearTimeout(room.hostTimer);
      room.hostTimer = setTimeout(() => this.#handOverHost(room), config.hostGraceMs);
    } else {
      member.leaveTimer = setTimeout(() => this.#remove(room, clientId), config.memberGraceMs);
    }
    this.emit('room:updated', room);
  }

  /** Member pressed "Leave". No grace period. */
  leave(room, { clientId }) {
    if (!room.members.has(clientId)) return;
    if (clientId === room.hostClientId) {
      this.#remove(room, clientId, { silent: true });
      this.#handOverHost(room);
    } else {
      this.#remove(room, clientId);
    }
  }

  #remove(room, clientId, { silent = false } = {}) {
    const member = room.members.get(clientId);
    if (!member) return;
    clearTimeout(member.leaveTimer);
    room.members.delete(clientId);
    if (!silent) {
      this.#closeIfEmpty(room);
      if (this.rooms.has(room.code)) this.emit('room:updated', room);
    }
  }

  // ---------- host handover ----------

  #handOverHost(room) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
    room.hostAwaySince = null;

    // The old host is gone for good.
    const oldHost = room.members.get(room.hostClientId);
    if (oldHost) {
      clearTimeout(oldHost.leaveTimer);
      room.members.delete(room.hostClientId);
    }

    // Next host = the connected member who joined earliest.
    const next = [...room.members.values()]
      .filter((m) => m.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0];

    if (!next) {
      this.#close(room, 'Host left and nobody else is in the room');
      return;
    }

    room.hostClientId = next.clientId;
    room.hostName = next.name;
    if (dbEnabled) {
      Room.updateOne({ code: room.code }, { hostClientId: next.clientId, hostName: next.name }).catch(
        (err) => console.error('[db] host update failed', err)
      );
    }
    this.emit('host:changed', room, next);
    this.emit('room:updated', room);
  }

  #closeIfEmpty(room) {
    // A host in their grace period is still in the map (disconnected), so the room survives.
    if (room.members.size === 0) this.#close(room, 'Room is empty');
  }

  #close(room, reason) {
    clearTimeout(room.hostTimer);
    clearTimeout(room.endTimer);
    for (const m of room.members.values()) clearTimeout(m.leaveTimer);
    this.rooms.delete(room.code);
    // The MongoDB document stays until its 24h TTL expires. Songs live in the library.
    this.emit('room:closed', room, reason);
  }

  #touch(room) {
    if (dbEnabled) {
      Room.updateOne({ code: room.code }, { lastActiveAt: new Date() }).catch(() => {});
    }
  }

  // ---------- playback ----------
  //
  // Playback state is an "anchor": at server time `startAt` the song is at `position` seconds.
  //   playing: position now = position + (serverNow - startAt) / 1000
  //   paused:  position now = position
  // Commands are scheduled LEAD_MS in the future so every phone receives them before they
  // take effect, then all phones act at the same server instant.

  expectedPosition(room, at = Date.now()) {
    const p = room.playback;
    if (p.status !== 'playing') return p.position;
    return Math.max(0, p.position + (at - p.startAt) / 1000);
  }

  /**
   * Host command -> new scheduled playback state. Returns the state.
   *   play / pause / seek {position}
   *   add {song}      add to the end of the queue (becomes current if nothing is loaded)
   *   jump {index}    switch to a song in the queue
   *   remove {index}  take a song out of the queue (not the current one)
   *   next / prev     prev restarts the song if more than 3 s in, like most players
   */
  command(room, { action, position, song, index }) {
    const now = Date.now();
    const startAt = now + config.leadMs;
    const p = room.playback;
    const wasPlaying = p.status === 'playing';

    switch (action) {
      case 'play':
        if (!p.song) throw new Error('Pick a song first');
        room.playback = {
          ...p,
          status: 'playing',
          position: isNum(position) ? position : this.expectedPosition(room, startAt),
          startAt,
        };
        // Pressing play at the very end of a song starts it again.
        if (p.song.duration && room.playback.position >= p.song.duration - 0.5) room.playback.position = 0;
        break;
      case 'pause':
        // Everyone pauses at startAt, at the position the song will have reached by then.
        room.playback = { ...p, status: 'paused', position: this.expectedPosition(room, startAt), startAt };
        break;
      case 'seek':
        if (!isNum(position)) throw new Error('seek needs a position');
        room.playback = { ...p, position: Math.max(0, position), startAt };
        break;
      case 'add':
        if (!song?.sourceId) throw new Error('add needs a song');
        room.queue.push({ ...song, qid: randomUUID().slice(0, 8) }); // qid: same song can be queued twice
        if (room.queueIndex === -1) return this.#goTo(room, room.queue.length - 1, false);
        this.emit('room:updated', room);
        return room.playback;
      case 'jump':
        if (!room.queue[index]) throw new Error('No such song in the queue');
        return this.#goTo(room, index, wasPlaying);
      case 'remove':
        if (!room.queue[index]) throw new Error('No such song in the queue');
        if (index === room.queueIndex) throw new Error('Can’t remove the song that is playing');
        room.queue.splice(index, 1);
        if (index < room.queueIndex) room.queueIndex--;
        this.emit('room:updated', room);
        return room.playback;
      case 'next':
        if (room.queueIndex + 1 >= room.queue.length) throw new Error('No next song');
        return this.#goTo(room, room.queueIndex + 1, wasPlaying);
      case 'prev':
        if (this.expectedPosition(room) > 3 || room.queueIndex <= 0) {
          room.playback = { ...p, position: 0, startAt };
          break;
        }
        return this.#goTo(room, room.queueIndex - 1, wasPlaying);
      default:
        throw new Error(`Unknown action ${action}`);
    }
    return this.#publish(room, p);
  }

  /** The current song finished (timer, or the host's player said so). */
  songEnded(room, songQid) {
    const p = room.playback;
    if (p.status !== 'playing' || p.song?.qid !== songQid) return; // stale: already moved on
    if (room.queueIndex + 1 < room.queue.length) {
      this.#goTo(room, room.queueIndex + 1, true);
    } else {
      // End of the queue: stop at the end of the last song.
      room.playback = { ...p, status: 'paused', position: p.song.duration || this.expectedPosition(room), startAt: Date.now() };
      this.#publish(room, p);
    }
  }

  #goTo(room, index, play) {
    const prev = room.playback;
    room.queueIndex = index;
    room.playback = {
      song: room.queue[index],
      status: play ? 'playing' : 'paused',
      position: 0,
      // A new song needs time to download on every phone before it starts.
      startAt: Date.now() + config.leadMs + (play ? config.newSongExtraMs : 0),
      version: prev.version,
    };
    room.readyMemberIds.clear();
    this.#publish(room, prev);
    this.emit('room:updated', room);
    return room.playback;
  }

  #publish(room, prev) {
    room.playback.version = prev.version + 1;
    this.#scheduleEnd(room);
    this.emit('playback:updated', room);
    return room.playback;
  }

  // Server-side "song finished" timer, so the next song starts even if the host's phone is asleep.
  #scheduleEnd(room) {
    clearTimeout(room.endTimer);
    room.endTimer = null;
    const p = room.playback;
    const duration = p.song?.duration;
    if (p.status !== 'playing' || !duration) return;
    const msLeft = (duration - p.position) * 1000 + (p.startAt - Date.now());
    const qid = p.song.qid;
    room.endTimer = setTimeout(() => this.songEnded(room, qid), Math.max(0, msLeft) + 300);
  }

  markReady(room, memberId, songQid) {
    if (room.playback.song?.qid !== songQid) return;
    room.readyMemberIds.add(memberId);
    this.emit('room:updated', room);
  }

  // ---------- views ----------

  isHost(room, clientId) {
    return room.hostClientId === clientId;
  }

  /** What every member is allowed to see. No clientIds. */
  toPublic(room) {
    const host = room.members.get(room.hostClientId);
    return {
      code: room.code,
      hostName: room.hostName,
      hostMemberId: host?.id ?? null,
      hostConnected: Boolean(host?.connected),
      // While the host is away, clients can show "Host reconnecting… 1:42".
      hostReturnDeadline: room.hostAwaySince ? room.hostAwaySince + config.hostGraceMs : null,
      members: [...room.members.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((m) => ({
          id: m.id,
          name: m.name,
          connected: m.connected,
          isHost: m.clientId === room.hostClientId,
          ready: room.readyMemberIds.has(m.id),
        })),
      queue: room.queue,
      queueIndex: room.queueIndex,
    };
  }
}

// A new room has no song until the host picks one from the library.
function initialPlayback() {
  return { song: null, status: 'paused', position: 0, startAt: Date.now(), version: 0 };
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

function cleanName(name, fallback) {
  const s = String(name || '').trim().slice(0, 30);
  return s || fallback;
}


export const roomStore = new RoomStore();
