// Host only: add songs from My Songs to the room's queue. Tap as many as you like.
import { useEffect, useState } from 'react';
import { listSongs } from '../lib/api.js';
import LibraryKeyGate from './LibraryKeyGate.jsx';
import { fmtTime } from '../lib/format.js';

export default function SongPicker({ onPick, onClose }) {
  return (
    <div className="sheet">
      <div className="row space">
        <h2>Add songs</h2>
        <button className="small" onClick={onClose}>Done</button>
      </div>
      <LibraryKeyGate>
        <List onPick={onPick} />
      </LibraryKeyGate>
    </div>
  );
}

function List({ onPick }) {
  const [songs, setSongs] = useState(null);
  const [added, setAdded] = useState({}); // songId -> times added, for a quick "Added" tick
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => listSongs(q).then((r) => setSongs(r.songs), (e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <>
      <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p className="error">{error}</p>}
      {songs?.length === 0 && (
        <p className="muted">
          {q ? 'No songs match.' : <>No songs yet. Add them in <a href="/songs">My Songs</a>.</>}
        </p>
      )}
      <ul className="songs">
        {songs?.map((s) => (
          <li key={s.id}>
            <button
              className="song-main"
              onClick={async () => {
                if (await onPick(s)) setAdded((a) => ({ ...a, [s.id]: (a[s.id] || 0) + 1 }));
              }}
            >
              <span className="ellipsis">{s.title}</span>
              <span className="muted ellipsis">
                {s.artist || 'Unknown artist'}
                {s.duration ? ` · ${fmtTime(s.duration)}` : ''}
              </span>
            </button>
            <span className="added">{added[s.id] ? '✓ Added' : '+'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
