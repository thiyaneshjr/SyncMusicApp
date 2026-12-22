// The app-wide clock, wired to our socket. Import { clock } anywhere you need server time.
import { socket, emitAck } from '../lib/socket.js';
import { createClockSync } from './clockSync.js';

export const clock = createClockSync(async () => {
  const { serverTime } = await emitAck('time:ping', {}, 3000);
  return serverTime;
});

// Re-sync straight away after a reconnect: we may be on a different network now.
socket.on('connect', () => {
  clock.stop();
  clock.start();
});
