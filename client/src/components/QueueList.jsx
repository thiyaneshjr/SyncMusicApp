// "Up next": the room's queue. Everyone sees it; the host can tap a song to play it
// or remove songs that haven't played yet.
import { fmtTime } from '../lib/format.js';

export default function QueueList({ queue, current, isHost, onJump, onRemove }) {
  return (
    <section>
      <div className="muted">Queue</div>
      <ul className="songs">
        {queue.map((s, i) => (
          <li key={s.qid} className={i === current ? 'active' : i < current ? 'played' : ''}>
            <button className="song-main" disabled={!isHost} onClick={() => onJump(i)}>
              <span className="ellipsis">
                {i === current ? '♪ ' : ''}
                {s.title}
              </span>
              <span className="muted ellipsis">
                {s.artist || 'Unknown artist'}
                {s.duration ? ` · ${fmtTime(s.duration)}` : ''}
              </span>
            </button>
            {isHost && i !== current && (
              <button className="icon" onClick={() => onRemove(i)} aria-label="Remove">✕</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
