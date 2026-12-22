// Clock sync: works out how far this phone's clock is from the server's clock.
//
// Why: phones' clocks are often off by hundreds of ms (sometimes seconds). To make every phone
// start a song "at server time T", each phone must know what server time it is right now.
//
// How (the same idea NTP uses):
//
//   client                     server
//   t0 ── ping ──────────────►
//                              serverTime = server clock when it answered
//   t1 ◄────────────── pong ──
//
//   rtt    = t1 - t0                       round trip time
//   offset = serverTime - (t0 + rtt / 2)
//
// We assume the ping and the pong each took half the round trip, so the server read its clock
// at roughly t0 + rtt/2 on *our* clock. The difference between the two readings is the offset:
//   serverNow() = localNow() + offset
//
// The rtt/2 guess is wrong when the network is lopsided (slow up, fast down), and the error is
// at most rtt/2. So we take ~10 samples, keep the ones with the lowest rtt (least room for
// error, least queueing delay) and use the median of their offsets to ignore any odd one out.
// It is repeated every 30 s because clocks drift and mobile networks change.

const SAMPLES = 10;
const SAMPLE_GAP_MS = 60; // space pings out so they don't queue behind each other
const KEEP_BEST = 5; // how many lowest-rtt samples to keep
const RESYNC_MS = 30_000;

/**
 * A local clock that never jumps. Date.now() can jump if the OS adjusts the time,
 * performance.now() only moves forward at a steady pace.
 */
export const localNow = () => performance.timeOrigin + performance.now();

/** Pure math, exported for tests: turns raw samples into one offset estimate. */
export function computeOffset(samples, keepBest = KEEP_BEST) {
  const measured = samples
    .map(({ t0, t1, serverTime }) => {
      const rtt = t1 - t0;
      return { rtt, offset: serverTime - (t0 + rtt / 2) };
    })
    .filter((s) => s.rtt >= 0);
  if (!measured.length) return null;

  const best = measured.sort((a, b) => a.rtt - b.rtt).slice(0, keepBest);
  const offsets = best.map((s) => s.offset).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  const offset = offsets.length % 2 ? offsets[mid] : (offsets[mid - 1] + offsets[mid]) / 2;
  const rtt = best.map((s) => s.rtt).sort((a, b) => a - b)[Math.floor(best.length / 2)];

  // Worst case error of the estimate is half of the lowest rtt we saw.
  return { offset, rtt, accuracy: best[0].rtt / 2, samples: measured.length };
}

/**
 * Creates a clock-sync instance.
 * @param ping async () => serverTime (ms). Injected so tests can fake the network.
 */
export function createClockSync(ping, { now = localNow, wait = sleep } = {}) {
  let state = { offset: 0, rtt: null, accuracy: null, samples: 0, syncedAt: null, synced: false };
  let timer = null;
  let running = false;
  const listeners = new Set();

  async function syncOnce() {
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) {
      const t0 = now();
      try {
        const serverTime = await ping();
        samples.push({ t0, t1: now(), serverTime });
        // First sync on a slow network can take several seconds: publish a rough estimate after
        // 3 samples so the phone never schedules playback with no idea of the offset.
        if (!state.synced && samples.length === 3) publish(computeOffset(samples));
      } catch {
        // a lost ping is fine, we just have one sample fewer
      }
      if (i < SAMPLES - 1) await wait(SAMPLE_GAP_MS);
    }
    const result = computeOffset(samples);
    publish(result);
    return result;
  }

  function publish(result) {
    if (!result) return;
    state = { ...result, syncedAt: Date.now(), synced: true };
    listeners.forEach((fn) => fn(state));
  }

  return {
    localNow: now,
    /** Current server time in ms, according to our best estimate. */
    serverNow: () => now() + state.offset,
    /** Convert a server timestamp (e.g. a scheduled startAt) to our local clock. */
    toLocal: (serverTime) => serverTime - state.offset,
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    syncOnce,
    start() {
      if (running) return;
      running = true;
      const loop = async () => {
        await syncOnce();
        if (running) timer = setTimeout(loop, RESYNC_MS);
      };
      loop();
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
