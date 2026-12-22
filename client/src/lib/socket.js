// One Socket.io connection for the whole app. It reconnects by itself after a drop;
// Room.jsx re-sends 'room:join' on every (re)connect so the server re-attaches us.
import { io } from 'socket.io-client';
import { SERVER_URL } from './api.js';

export const socket = io(SERVER_URL, {
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});

/** emit with an acknowledgement, as a Promise, with a timeout. */
export function emitAck(event, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    socket.timeout(timeoutMs).emit(event, payload, (err, res) => (err ? reject(err) : resolve(res)));
  });
}
