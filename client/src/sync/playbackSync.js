// Turns the server's scheduled playback state into actual playback on this phone.
//
// The server never says "play now". It says:
//     { status: 'playing', position: 42.0, startAt: <server ms> }
// meaning "at server time startAt the song is at 42.0 s and playing".
//
// Each phone:
//   1. converts startAt to its own clock:   localStart = startAt - offset   (clock.toLocal)
//   2. seeks to `position` early, while waiting (so the seek is done before the start)
//   3. starts playing at localStart.
// Because every phone uses the same server instant, they all start together, even though
// the command reached them at different times.
//
// If the command arrives late (late joiner, or a slow network ate the 1.5 s lead), startAt is
// already in the past. Then the song should already be at:
//     expected = position + (serverNow - startAt) / 1000
// so we seek there and play straight away.
//
// Drift correction (below) keeps phones together for the whole song.

const TIMER_EARLY_MS = 25; // setTimeout can fire late; wake a bit early, then wait precisely

// ---- Drift correction ----
// Even after a perfect start, phones drift apart: each phone's audio clock runs at a slightly
// different speed, and a stall (slow network, busy CPU) leaves one behind. Every few seconds:
//
//   drift = actual position - expected position        (+ = ahead, - = behind)
//
//   |drift| <  50 ms  -> fine, nobody can hear that
//   |drift| 50-300 ms -> change speed slightly until caught up (inaudible, no skip):
//                        rate = 1 - drift / CATCH_UP_SEC, clamped to 0.98..1.02
//                        e.g. 200 ms behind -> rate 1.02 -> caught up in 10 s
//   |drift| > 300 ms  -> too far to nudge quickly: jump (seek) straight to the right spot
//
// While nudging we check every second, and go back to normal speed once within 20 ms.
const DRIFT_CHECK_MS = 5000;
const NUDGE_CHECK_MS = 1000;
const IGNORE_MS = 50;
const SEEK_MS = 300;
const DONE_MS = 20;
const MAX_RATE_CHANGE = 0.02;
const CATCH_UP_SEC = 5; // aim to close the gap in about this long
const SETTLE_MS = 1000; // right after a start/seek, players report jumpy positions: wait

// Start latency: after play() a phone's audio needs a moment (often 30-150 ms) before it actually
// moves. We measure how far behind we are at the first check after each start and remember it
// (smoothed), then seek that much further ahead next time, so the start itself lands on time.
const MAX_START_LATENCY_MS = 300;

/** Pure decision, exported for tests. Returns { kind: 'ok'|'nudge'|'seek', rate? }. */
export function driftAction(driftMs, nudging) {
  const abs = Math.abs(driftMs);
  if (abs > SEEK_MS) return { kind: 'seek' };
  if (abs < (nudging ? DONE_MS : IGNORE_MS)) return { kind: 'ok' };
  const change = Math.max(-MAX_RATE_CHANGE, Math.min(MAX_RATE_CHANGE, -driftMs / 1000 / CATCH_UP_SEC));
  return { kind: 'nudge', rate: 1 + change };
}

export function createPlaybackSync({ player, clock, onReady = () => {}, resolveUrl = (u) => u }) {
  let state = null; // latest playback state from the server
  let timer = null;
  let readySongId = null;
  let driftTimer = null;
  let nudging = false;
  let settleUntil = 0; // local ms
  let startLatencyMs = 0; // learned, see above
  let measureLatencyNext = false; // the next drift check is the first after a start
  const stats = { drift: 0, rate: 1, seeks: 0, lastAction: 'ok', startLatency: 0 };

  player.on('ready', () => {
    if (state?.song && readySongId !== state.song.qid) {
      readySongId = state.song.qid;
      onReady(state.song.qid); // tell the server "I have this song loaded"
    }
  });

  /** Where the song should be right now, in seconds, according to the server's schedule. */
  function expectedPosition(at = clock.serverNow()) {
    if (!state) return 0;
    if (state.status !== 'playing' || at < state.startAt) return state.position;
    return state.position + (at - state.startAt) / 1000;
  }

  function apply(next) {
    // Ignore an older state arriving after a newer one.
    if (state && next.version < state.version) return;
    // Same state again (e.g. re-sent after a reconnect) while we're already playing it:
    // don't restart; drift correction will fix any small gap without an audible jump.
    if (
      state &&
      next.version === state.version &&
      next.song?.qid === state.song?.qid &&
      next.status === 'playing' &&
      player.isUnlocked() &&
      !player.isPaused()
    ) {
      state = next;
      return;
    }
    const songChanged = next.song?.qid !== state?.song?.qid; // qid: this entry in the queue
    state = next;
    clearTimeout(timer);
    if (!driftTimer) scheduleDriftCheck();

    if (songChanged && next.song) {
      readySongId = null;
      player.load(resolveUrl(songUrl(next.song))); // preload now, long before anyone presses play
    }
    if (!player.isUnlocked()) return; // nothing audible until "Tap to join audio"
    resetRate();

    const msUntilStart = clock.toLocal(next.startAt) - clock.localNow();

    if (next.status === 'paused') {
      waitUntil(msUntilStart, () => {
        player.pause();
        player.seek(next.position);
      });
      return;
    }

    if (msUntilStart > 0) {
      // On time: get into position now, start exactly at startAt.
      const lead = startLatencyMs / 1000;
      player.pause();
      player.seek(next.position + lead);
      waitUntil(msUntilStart, () => {
        // If the timer still fired late, skip ahead by however late we are.
        const lateSec = Math.max(0, clock.serverNow() - next.startAt) / 1000;
        if (lateSec > 0.02) player.seek(next.position + lead + lateSec);
        player.play();
        afterStart();
      });
    } else {
      // Late: jump to where everyone else already is.
      player.seek(expectedPosition() + startLatencyMs / 1000);
      player.play();
      afterStart();
    }
  }

  // Check soon after every start instead of waiting the usual 5 s.
  function afterStart() {
    settleUntil = clock.localNow() + SETTLE_MS;
    measureLatencyNext = true;
    scheduleDriftCheck(SETTLE_MS + 100);
  }

  function resetRate() {
    if (nudging || stats.rate !== 1) player.setRate(1);
    nudging = false;
    stats.rate = 1;
  }

  /** One drift check. Exported via the returned object so tests can call it directly. */
  function checkDrift() {
    if (!state || state.status !== 'playing' || !player.isUnlocked()) return;
    if (clock.serverNow() < state.startAt || clock.localNow() < settleUntil) return;
    if (player.isPaused()) {
      // Should be playing but isn't (a missed start, or the browser paused us): rejoin.
      player.seek(expectedPosition() + startLatencyMs / 1000);
      player.play();
      afterStart();
      return;
    }

    const drift = (player.getTime() - expectedPosition()) * 1000;
    if (measureLatencyNext) {
      measureLatencyNext = false;
      // Behind by d ms right after starting -> we need about d ms more lead next time.
      const learned = Math.max(0, Math.min(MAX_START_LATENCY_MS, startLatencyMs - drift));
      startLatencyMs = startLatencyMs ? startLatencyMs * 0.5 + learned * 0.5 : learned;
      stats.startLatency = startLatencyMs;
    }
    const action = driftAction(drift, nudging);
    stats.drift = drift;
    stats.lastAction = action.kind;

    if (action.kind === 'seek') {
      resetRate();
      player.seek(expectedPosition() + startLatencyMs / 1000);
      stats.seeks++;
      afterStart();
    } else if (action.kind === 'nudge') {
      player.setRate(action.rate);
      nudging = true;
      stats.rate = action.rate;
    } else {
      resetRate();
    }
  }

  function scheduleDriftCheck(inMs) {
    clearTimeout(driftTimer);
    const myTimer = (driftTimer = setTimeout(() => {
      try {
        checkDrift();
      } finally {
        // checkDrift may have scheduled its own quick re-check (afterStart); keep that one.
        if (driftTimer === myTimer) scheduleDriftCheck();
      }
    }, inMs ?? (nudging ? NUDGE_CHECK_MS : DRIFT_CHECK_MS)));
  }

  // setTimeout often fires late on phones. Sleep until a little before the target, then
  // re-check and take short hops until we are within ~2 ms.
  function waitUntil(ms, fn) {
    if (ms <= 0) return fn();
    const target = clock.localNow() + ms;
    timer = setTimeout(function tick() {
      const left = target - clock.localNow();
      if (left > 2) timer = setTimeout(tick, Math.max(0, left - 2));
      else fn();
    }, Math.max(0, ms - TIMER_EARLY_MS));
  }

  return {
    apply,
    expectedPosition,
    getState: () => state,
    /** Call after unlock: re-apply the current state so a late joiner starts at the right spot. */
    resync: () => state && apply({ ...state }),
    checkDrift,
    getStats: () => ({ ...stats }),
    stop: () => {
      clearTimeout(timer);
      clearTimeout(driftTimer);
      driftTimer = null;
    },
  };
}

export function songUrl(song) {
  if (song.source === 'url') return song.sourceId;
  throw new Error(`Source ${song.source} is not supported yet`);
}
