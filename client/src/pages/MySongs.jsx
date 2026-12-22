// "My Songs": your song folder. Add songs from this phone/laptop, search, rename, delete,
// and play them yourself. When hosting a room you pick from this same list.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listSongs, uploadSong, readDuration, updateSong, deleteSong, resolveSongUrl } from '../lib/api.js';
import LibraryKeyGate from '../components/LibraryKeyGate.jsx';
import { fmtTime } from '../lib/format.js';

export default function MySongs() {
  const navigate = useNavigate();
  return (
    <main className="page with-bar">
      <div className="row space">
        <h1>My Songs</h1>
        <button className="small secondary" onClick={() => navigate('/')}>Back</button>
      </div>
      <LibraryKeyGate>
        <SongFolder />
      </LibraryKeyGate>
    </main>
  );
}

function SongFolder() {
  const [songs, setSongs] = useState([]);
  const [q, setQ] = useState('');
  const [uploads, setUploads] = useState([]); // { name, progress, error }
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(null); // index into `songs`
  const fileInput = useRef(null);

  const load = async (query = q) => {
    try {
      setSongs((await listSongs(query)).songs);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    const t = setTimeout(() => load(q), 250); // search as you type
    return () => clearTimeout(t);
  }, [q]);

  async function addFiles(files) {
    const list = [...files];
    setUploads(list.map((f) => ({ name: f.name, progress: 0, error: '' })));
    // One at a time: kinder to a phone's upload speed than all at once.
    for (let i = 0; i < list.length; i++) {
      const set = (patch) => setUploads((u) => u.map((x, j) => (j === i ? { ...x, ...patch } : x)));
      try {
        const duration = await readDuration(list[i]);
        await uploadSong(list[i], { duration, onProgress: (p) => set({ progress: p }) });
        set({ progress: 1 });
      } catch (e) {
        set({ error: e.message });
      }
    }
    await load();
    setUploads((u) => u.filter((x) => x.error)); // keep only failures on screen
  }

  async function rename(song) {
    const title = prompt('Song name', song.title);
    if (title == null) return;
    const artist = prompt('Artist', song.artist);
    if (artist == null) return;
    await updateSong(song.id, { title, artist }).catch((e) => setError(e.message));
    load();
  }

  async function remove(song) {
    if (!confirm(`Delete "${song.title}"?`)) return;
    await deleteSong(song.id).catch((e) => setError(e.message));
    if (songs[current]?.id === song.id) setCurrent(null);
    load();
  }

  return (
    <>
      <input placeholder="Search songs or artists" value={q} onChange={(e) => setQ(e.target.value)} />
      <button onClick={() => fileInput.current.click()}>Add songs</button>
      <input
        ref={fileInput}
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files.length) addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {uploads.map((u, i) => (
        <div key={i} className="upload">
          <span className="ellipsis">{u.name}</span>
          {u.error ? <span className="error">{u.error}</span> : <span className="muted">{Math.round(u.progress * 100)}%</span>}
        </div>
      ))}
      {error && <p className="error">{error}</p>}

      {songs.length === 0 && !uploads.length && (
        <p className="muted center">{q ? 'No songs match' : 'No songs yet. Tap "Add songs".'}</p>
      )}
      <ul className="songs">
        {songs.map((s, i) => (
          <li key={s.id} className={songs[current]?.id === s.id ? 'active' : ''}>
            <button className="song-main" onClick={() => setCurrent(i)}>
              <span className="ellipsis">{s.title}</span>
              <span className="muted ellipsis">
                {s.artist || 'Unknown artist'}
                {s.duration ? ` · ${fmtTime(s.duration)}` : ''}
              </span>
            </button>
            <button className="icon" onClick={() => rename(s)} aria-label="Edit">✎</button>
            <button className="icon" onClick={() => remove(s)} aria-label="Delete">✕</button>
          </li>
        ))}
      </ul>

      {current != null && songs[current] && (
        <PlayerBar
          song={songs[current]}
          onPrev={() => setCurrent((c) => (c - 1 + songs.length) % songs.length)}
          onNext={() => setCurrent((c) => (c + 1) % songs.length)}
        />
      )}
    </>
  );
}

// Personal player at the bottom of My Songs (no syncing here, just you listening).
function PlayerBar({ song, onPrev, onNext }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(song.duration || 0);

  useEffect(() => {
    const a = audio.current;
    a.src = resolveSongUrl(song.url);
    a.play().catch(() => setPlaying(false));
  }, [song.url]);

  return (
    <div className="player-bar">
      <audio
        ref={audio}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.target.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.target.duration)}
        onEnded={onNext}
      />
      <div className="ellipsis"><b>{song.title}</b> <span className="muted">{song.artist}</span></div>
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.5}
        value={time}
        onChange={(e) => (audio.current.currentTime = Number(e.target.value))}
      />
      <div className="row space">
        <span className="muted">{fmtTime(time)}</span>
        <div className="row">
          <button className="icon" onClick={onPrev} aria-label="Previous">⏮</button>
          <button className="icon play" onClick={() => (playing ? audio.current.pause() : audio.current.play())}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button className="icon" onClick={onNext} aria-label="Next">⏭</button>
        </div>
        <span className="muted">{fmtTime(duration)}</span>
      </div>
    </div>
  );
}
