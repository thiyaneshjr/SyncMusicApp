// Debug line: how far this phone's clock is from the server, and how good that estimate is.
// "offset +812 ms" means this phone's clock is 812 ms behind the server.
// "Drift" is how far this phone's song is from where it should be (+ ahead, - behind).
import { useEffect, useState } from 'react';
import { clock } from '../sync/clock.js';

export default function ClockDebug({ sync }) {
  const [s, setS] = useState(clock.getState());
  useEffect(() => clock.subscribe(setS), []);
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!sync) return;
    const t = setInterval(() => setD(sync.getStats()), 1000);
    return () => clearInterval(t);
  }, [sync]);

  if (!s.synced) return <p className="debug">Clock: syncing…</p>;
  const sign = s.offset >= 0 ? '+' : '';
  return (
    <p className="debug">
      Clock offset {sign}{Math.round(s.offset)} ms · rtt {Math.round(s.rtt)} ms · ±{Math.round(s.accuracy)} ms ·{' '}
      synced {new Date(s.syncedAt).toLocaleTimeString()}
      {d && (
        <>
          <br />
          Drift {Math.round(d.drift)} ms · speed {d.rate.toFixed(3)}× · jumps {d.seeks}
        </>
      )}
    </p>
  );
}
