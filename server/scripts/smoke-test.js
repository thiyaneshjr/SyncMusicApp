// End-to-end check of step 1 without a browser: starts the server with short timers,
// then plays host + 2 listeners with socket.io-client.
// Run: npm run test:smoke   (in-memory store; set TEST_MONGODB_URI to test against MongoDB)
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { io } from 'socket.io-client';

const PORT = 4555;
const URL = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ['src/index.js'], {
  env: {
    ...process.env,
    PORT,
    MONGODB_URI: process.env.TEST_MONGODB_URI || '', // set TEST_MONGODB_URI to test with a real database
    CLOUDINARY_CLOUD_NAME: '',
    LIBRARY_KEY: 'test-key',
    HOST_GRACE_MS: '1500',
    MEMBER_GRACE_MS: '500',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) => server.stdout.on('data', (d) => d.toString().includes('listening') && r()));

let failures = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};
const connect = () => io(URL, { transports: ['websocket'], forceNew: true });
const join = (s, code, clientId, name) =>
  new Promise((r) => s.emit('room:join', { code, clientId, name }, r));
const lastState = (s) => {
  const box = { state: null };
  s.on('room:state', (st) => (box.state = st));
  return box;
};

try {
  // Create
  const res = await fetch(`${URL}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'host-secret-123', name: 'Yogi' }),
  });
  const created = await res.json();
  check(res.status === 201 && /^[A-Z2-9]{6}$/.test(created.code), `room created: ${created.code}`);
  const code = created.code;

  const missing = await fetch(`${URL}/api/rooms/ZZZZZZ`);
  check(missing.status === 404, 'unknown room returns 404');

  // Join host + two listeners
  const host = connect();
  const hostAck = await join(host, code, 'host-secret-123', 'Yogi');
  check(hostAck.ok && hostAck.you.isHost, 'host joins and is host');

  const a = connect();
  const aState = lastState(a);
  const aAck = await join(a, code.toLowerCase(), 'listener-a-123', 'Arun');
  check(aAck.ok && !aAck.you.isHost, 'listener A joins (lowercase code works), not host');

  const b = connect();
  await join(b, code, 'listener-b-123', 'Bala');
  await sleep(100);
  check(aState.state?.members.length === 3, 'member list has 3 people');
  check(!JSON.stringify(aState.state).includes('secret'), 'clientIds are not broadcast');

  const bad = await join(connect(), 'ABCDEF', 'x-123456789', 'X');
  check(!bad.ok && bad.error === 'Room not found', 'joining a missing room fails cleanly');

  // My Songs: needs the key, upload, search, edit
  const noKey = await fetch(`${URL}/api/library/songs`);
  check(noKey.status === 401, 'My Songs needs the library key');
  const KEY = { 'x-library-key': 'test-key' };
  const form = new FormData();
  form.append('file', new Blob([Buffer.alloc(2048, 1)], { type: 'audio/mpeg' }), 'Anirudh - Hukum.mp3');
  form.append('duration', '215.4');
  const up = await fetch(`${URL}/api/library/songs`, { method: 'POST', headers: KEY, body: form });
  const { song } = await up.json();
  check(up.status === 201 && song.title === 'Hukum' && song.artist === 'Anirudh', 'song added, title/artist read from file name');
  check(!('storageKey' in song), 'storage details are not sent to the browser');
  const file = await fetch(URL + song.url, { headers: { range: 'bytes=0-99' } });
  check(song.url.startsWith('/uploads/'), 'local song links are paths, so phones on Wi-Fi can load them');
  check(file.status === 206, 'song file is served with range requests (seeking works)');
  const txt = new FormData();
  txt.append('file', new Blob(['hi'], { type: 'text/plain' }), 'notes.txt');
  const badUp = await fetch(`${URL}/api/library/songs`, { method: 'POST', headers: KEY, body: txt });
  check(badUp.status === 400, 'non-audio files are refused');
  const found = await (await fetch(`${URL}/api/library/songs?q=anir`, { headers: KEY })).json();
  check(found.songs.length === 1, 'search by artist works');
  const edited = await (
    await fetch(`${URL}/api/library/songs/${song.id}`, {
      method: 'PATCH',
      headers: { ...KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Hukum (Jailer)' }),
    })
  ).json();
  check(edited.song.title === 'Hukum (Jailer)', 'song title can be edited');

  // Playback: host-only, scheduled in the future
  check(hostAck.playback?.status === 'paused' && hostAck.playback.song === null, 'new room starts with no song');
  const wrongKey = await new Promise((r) => host.emit('playback:command', { action: 'add', songId: song.id, libraryKey: 'nope' }, r));
  check(!wrongKey.ok, 'loading a song needs the library key');
  const aLoad = new Promise((r) => a.once('playback:state', r));
  const loaded = await new Promise((r) => host.emit('playback:command', { action: 'add', songId: song.id, libraryKey: 'test-key' }, r));
  const loadedState = await aLoad;
  check(loaded.ok && loadedState.song.sourceId === song.url, 'first song added becomes current for everyone');
  const denied = await new Promise((r) => a.emit('playback:command', { action: 'play' }, r));
  check(!denied.ok, 'listener cannot control playback');
  const aPlay = new Promise((r) => a.once('playback:state', r));
  const t = Date.now();
  const played = await new Promise((r) => host.emit('playback:command', { action: 'play', position: 42 }, r));
  const st = await aPlay;
  check(played.ok && st.status === 'playing' && st.position === 42, 'host play is broadcast with position');
  check(st.startAt - t >= 1400 && st.startAt - t <= 1700, `play scheduled ~1500 ms ahead (${st.startAt - t} ms)`);
  await sleep(1700);
  const lateAck = await join(connect(), code, 'late-joiner-123', 'Late');
  const lateNow = lateAck.playback.position + (lateAck.playback.serverTime - lateAck.playback.startAt) / 1000;
  check(Math.abs(lateNow - 42.2) < 0.15, `late joiner can compute current position (${lateNow.toFixed(2)} s)`);
  const paused = await new Promise((r) => host.emit('playback:command', { action: 'pause' }, r));
  check(paused.ok && paused.playback.status === 'paused' && paused.playback.position > 42, 'pause keeps position');
  a.emit('playback:ready', { qid: paused.playback.song.qid });
  await sleep(100);
  check(aState.state.members.find((m) => m.name === 'Arun')?.ready, 'ready flag reaches the member list');

  // Queue: add, next, prev, auto-advance
  const up2 = async (name, duration) => {
    const f = new FormData();
    f.append('file', new Blob([Buffer.alloc(1024, 2)], { type: 'audio/mpeg' }), name);
    f.append('duration', String(duration));
    return (await (await fetch(`${URL}/api/library/songs`, { method: 'POST', headers: KEY, body: f })).json()).song;
  };
  const cmd = (c) => new Promise((r) => host.emit('playback:command', c, r));
  const s2 = await up2('B - Two.mp3', 2);
  const s3 = await up2('C - Three.mp3', 60);
  await cmd({ action: 'add', songId: s2.id, libraryKey: 'test-key' });
  await cmd({ action: 'add', songId: s3.id, libraryKey: 'test-key' });
  await sleep(50);
  check(aState.state.queue.length === 3 && aState.state.queueIndex === 0, 'queue has 3 songs, first is current');
  const nx = await cmd({ action: 'next' });
  check(nx.ok && nx.playback.song.title === 'Two' && nx.playback.status === 'paused', 'next goes to song 2 (still paused)');
  const pv = await cmd({ action: 'prev' });
  check(pv.ok && pv.playback.song.title === 'Hukum (Jailer)', 'prev goes back to song 1');
  await cmd({ action: 'jump', index: 1 });
  const pl = await cmd({ action: 'play', position: 1 });
  check(pl.ok && pl.playback.song.title === 'Two', 'jump to song 2 and play near its end');
  await sleep(3000);
  check(aState.state.queueIndex === 2, 'when a song ends the next one starts automatically');
  const rm = await cmd({ action: 'remove', index: 2 });
  check(!rm.ok, 'cannot remove the song that is playing');
  const rm0 = await cmd({ action: 'remove', index: 0 });
  await sleep(50);
  check(rm0.ok && aState.state.queue.length === 2 && aState.state.queueIndex === 1, 'removing an earlier song keeps the current one');
  await cmd({ action: 'pause' });

  // Listener reconnects within grace: no duplicate
  a.disconnect();
  await sleep(100);
  const a2 = connect();
  const a2State = lastState(a2);
  await join(a2, code, 'listener-a-123', 'Arun');
  await sleep(100);
  check(a2State.state.members.length === 4, 'reconnecting listener is not duplicated');

  // Listener gone past grace is removed
  b.disconnect();
  await sleep(800);
  check(a2State.state.members.length === 3, 'listener removed after grace period');

  // Host drops and returns within grace: still host
  host.disconnect();
  await sleep(200);
  check(a2State.state.hostConnected === false && a2State.state.hostReturnDeadline, 'room shows host away');
  const host2 = connect();
  const back = await join(host2, code, 'host-secret-123', 'Yogi');
  check(back.you.isHost, 'host reclaims room within grace period');

  // Host drops for good: A becomes host
  let promoted = false;
  a2.on('you:host', () => (promoted = true));
  host2.disconnect();
  await sleep(1900);
  check(promoted && a2State.state.members.find((m) => m.name === 'Arun')?.isHost, 'host handed to next member after grace');
  check(a2State.state.members.length === 2, 'old host removed from list');

  a2.disconnect();
} catch (err) {
  console.error(err);
  failures++;
} finally {
  server.kill();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}
