// Checks playbackSync's scheduling with a fake player and a fake clock (no browser needed).
// Run: npm run test:playback
import { createPlaybackSync, driftAction } from '../src/sync/playbackSync.js';

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) fails++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// This phone's clock is 5000 ms behind the server.
const OFFSET = 5000;
const clock = {
  localNow: () => performance.now(),
  serverNow: () => performance.now() + OFFSET,
  toLocal: (t) => t - OFFSET,
};

function fakePlayer() {
  const log = [];
  let t = 0;
  let paused = true;
  return {
    log,
    on: () => () => {},
    load: (url) => log.push(['load', url]),
    play: () => { paused = false; log.push(['play', clock.serverNow()]); },
    pause: () => { paused = true; log.push(['pause', clock.serverNow()]); },
    seek: (s) => { t = s; log.push(['seek', s]); },
    isUnlocked: () => true,
    setRate: (r) => log.push(['rate', r]),
    isPaused: () => paused,
    getTime: () => t,
  };
}
const song = { id: 's1', qid: 'q1', source: 'url', sourceId: 'https://example.com/a.mp3' };

// 1. On-time play: seeks first, plays at startAt (server time).
{
  const p = fakePlayer();
  const sync = createPlaybackSync({ player: p, clock });
  const startAt = clock.serverNow() + 300;
  sync.apply({ song, status: 'playing', position: 42, startAt, version: 1 });
  check(p.log[0][0] === 'load', 'song is preloaded as soon as it is known');
  check(p.log.some(([a, v]) => a === 'seek' && v === 42), 'seeks to position before start');
  check(!p.log.some(([a]) => a === 'play'), 'does not play early');
  await sleep(350);
  const play = p.log.find(([a]) => a === 'play');
  check(play && Math.abs(play[1] - startAt) < 15, `plays at startAt (error ${(play[1] - startAt).toFixed(1)} ms)`);
}

// 2. Late joiner: startAt was 10 s ago -> seek to position + 10 and play now.
{
  const p = fakePlayer();
  const sync = createPlaybackSync({ player: p, clock });
  sync.apply({ song, status: 'playing', position: 42, startAt: clock.serverNow() - 10000, version: 3 });
  const seek = p.log.find(([a]) => a === 'seek');
  check(seek && Math.abs(seek[1] - 52) < 0.05, `late joiner seeks to ~52 s (${seek?.[1].toFixed(2)})`);
  check(p.log.some(([a]) => a === 'play'), 'late joiner plays immediately');
}

// 3. Scheduled pause.
{
  const p = fakePlayer();
  const sync = createPlaybackSync({ player: p, clock });
  sync.apply({ song, status: 'playing', position: 0, startAt: clock.serverNow() - 1000, version: 1 });
  const pauseAt = clock.serverNow() + 200;
  sync.apply({ song, status: 'paused', position: 1.2, startAt: pauseAt, version: 2 });
  check(!p.log.some(([a]) => a === 'pause'), 'pause waits for its scheduled time');
  await sleep(250);
  const pause = p.log.find(([a]) => a === 'pause');
  check(pause && Math.abs(pause[1] - pauseAt) < 15, 'pauses at the scheduled time');
  check(p.log.at(-1)[0] === 'seek' && p.log.at(-1)[1] === 1.2, 'lands on the paused position');
  check(sync.expectedPosition() === 1.2, 'expected position while paused');
}

// 4. Drift rules from the spec.
{
  check(driftAction(30, false).kind === 'ok', 'drift 30 ms: ignored');
  const n = driftAction(-200, false);
  check(n.kind === 'nudge' && n.rate > 1 && n.rate <= 1.02, `200 ms behind: speed up (rate ${n.rate})`);
  const n2 = driftAction(120, false);
  check(n2.kind === 'nudge' && n2.rate < 1 && n2.rate >= 0.98, `120 ms ahead: slow down (rate ${n2.rate.toFixed(3)})`);
  check(driftAction(-450, false).kind === 'seek', 'drift 450 ms: jump');
  check(driftAction(35, true).kind === 'nudge' && driftAction(15, true).kind === 'ok', 'keeps nudging until within 20 ms');
}

// 5. Simulation: a phone whose audio runs 0.3% slow, plus a 150 ms stall. Drift must stay small.
{
  let simNow = 0; // ms, shared fake clock (offset 0)
  const simClock = { localNow: () => simNow, serverNow: () => simNow, toLocal: (t) => t };
  let pos = 0, rate = 1, paused = true;
  const p = {
    on: () => () => {}, load() {}, isUnlocked: () => true, isPaused: () => paused,
    play() { paused = false; }, pause() { paused = true; },
    seek(s) { pos = s; }, getTime: () => pos, setRate(r) { rate = r; },
  };
  const sync = createPlaybackSync({ player: p, clock: simClock });
  sync.stop();
  sync.apply({ song, status: 'playing', position: 0, startAt: -1, version: 1 }); // already started
  sync.stop(); // we drive checks by hand below
  let worst = 0;
  for (let t = 0; t < 120_000; t += 100) {
    simNow += 100;
    pos += 0.1 * rate * 0.997; // hardware clock 0.3% slow
    if (t === 60_000) pos -= 0.15; // a stall
    if (t % 1000 === 0) sync.checkDrift();
    if (t > 20_000 && t < 60_000) worst = Math.max(worst, Math.abs(pos - sync.expectedPosition()) * 1000);
  }
  const end = Math.abs(pos - sync.expectedPosition()) * 1000;
  check(worst < 60, `slow phone kept within 60 ms of schedule (worst ${worst.toFixed(0)} ms)`);
  check(end < 60, `recovers from a 150 ms stall (now ${end.toFixed(0)} ms off)`);
  check(sync.getStats().seeks === 0, 'no audible jumps needed');
}

console.log(fails ? `\n${fails} failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
