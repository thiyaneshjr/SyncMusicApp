// Checks the clock-sync math against a fake network where we know the true offset.
// Run: npm run test:sync
import { computeOffset, createClockSync } from '../src/sync/clockSync.js';

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) fails++;
};

// 1. Symmetric network, no jitter: exact answer.
check(computeOffset([{ t0: 1000, t1: 1100, serverTime: 6050 }]).offset === 5000, 'symmetric ping gives exact offset');

// 2. Simulated network: phone clock is 1234 ms behind the server, delays are random and lopsided.
const TRUE_OFFSET = 1234;
let fakeLocal = 0;
const now = () => fakeLocal;
const wait = async (ms) => (fakeLocal += ms);
const ping = async () => {
  const up = 20 + Math.random() * 80 + (Math.random() < 0.2 ? 400 : 0); // 20% spikes
  const down = 20 + Math.random() * 80;
  fakeLocal += up;
  const serverTime = fakeLocal + TRUE_OFFSET;
  fakeLocal += down;
  return serverTime;
};
let worst = 0;
for (let run = 0; run < 200; run++) {
  const clock = createClockSync(ping, { now, wait });
  const r = await clock.syncOnce();
  worst = Math.max(worst, Math.abs(r.offset - TRUE_OFFSET));
}
check(worst < 60, `offset within 60 ms of truth over 200 runs with spiky network (worst ${worst.toFixed(1)} ms)`);

// 3. toLocal / serverNow agree.
const c = createClockSync(async () => 0, { now, wait });
await c.syncOnce();
const s = c.serverNow();
check(Math.abs(c.toLocal(s) - now()) < 1e-6, 'toLocal(serverNow()) == localNow()');

console.log(fails ? `\n${fails} failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
