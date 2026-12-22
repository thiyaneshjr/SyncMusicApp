// REST endpoints for things that are a single request/response:
//   POST /api/rooms        -> create a room, returns { code, joinUrl }
//   GET  /api/rooms/:code  -> check a room exists before joining (for "room not found")
// Everything live (joining, member list, playback) goes over Socket.io instead.
import { Router } from 'express';
import { roomStore } from '../rooms/roomStore.js';
import { isValidRoomCode, normalizeRoomCode } from '../rooms/roomCode.js';
import { config } from '../config.js';

export const roomsRouter = Router();

roomsRouter.post('/', async (req, res, next) => {
  try {
    const { clientId, name } = req.body || {};
    if (!isValidClientId(clientId)) {
      return res.status(400).json({ error: 'clientId is required' });
    }
    const room = await roomStore.createRoom({ clientId, name });
    const base = config.clientUrls[0] || '';
    res.status(201).json({
      code: room.code,
      joinUrl: `${base}/room/${room.code}`,
      room: roomStore.toPublic(room),
    });
  } catch (err) {
    next(err);
  }
});

roomsRouter.get('/:code', async (req, res, next) => {
  try {
    const code = normalizeRoomCode(req.params.code);
    if (!isValidRoomCode(code)) return res.status(400).json({ error: 'Room codes are 6 characters' });
    const room = await roomStore.getRoom(code);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    res.json({ room: roomStore.toPublic(room) });
  } catch (err) {
    next(err);
  }
});

export function isValidClientId(id) {
  return typeof id === 'string' && id.length >= 8 && id.length <= 64;
}
