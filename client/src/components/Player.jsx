// The player card. Everyone sees the song, a progress bar and the time.
// The host also gets previous / play-pause / next and can drag the bar to seek. Listeners just watch.
import { useEffect, useState } from 'react';
import { fmtTime as fmt } from '../lib/format.js';

export default function Player({ sync, player, isHost, unlocked, onUnlock, onCommand, onPickSong, error }) {
  const state = sync.getState();
  const [pos, setPos] = useState(0);
  const [dragging, setDragging] = useState(null); // seconds while the host drags the bar

  useEffect(() => {
    const t = setInterval(() => {
      // Before unlocking there is no sound, but show where the room is anyway.
      setPos(unlocked && !player.isPaused() ? player.getTime() : sync.expectedPosition());
    }, 250);
    return () => clearInterval(t);
  }, [sync, player, unlocked]);

  if (!state?.song) {
    return (
      <section className="player">
        {!unlocked && (
          <button className="big secondary" onClick={onUnlock}>
            Tap to join audio
          </button>
        )}
        {isHost ? (
          <button onClick={onPickSong}>Add songs</button>
        ) : (
          <p className="muted center">Waiting for the host to pick a song</p>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  const duration = player.getDuration() || state.song.duration || 0;
  const shown = dragging ?? pos;
  const playing = state.status === 'playing';

  return (
    <section className="player">
      {!unlocked && (
        <button className="big" onClick={onUnlock}>
          Tap to join audio
        </button>
      )}

      <div className="row space">
        <div className="ellipsis">
          <div className="song-title ellipsis">{state.song.title || 'Untitled'}</div>
          {state.song.artist && <div className="muted ellipsis">{state.song.artist}</div>}
        </div>
        {isHost && (
          <button className="small secondary" onClick={onPickSong}>+ Add</button>
        )}
      </div>

      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.min(shown, duration || 1)}
        disabled={!isHost}
        onChange={(e) => setDragging(Number(e.target.value))}
        onPointerUp={() => {
          if (dragging != null) onCommand({ action: 'seek', position: dragging });
          setDragging(null);
        }}
        onKeyUp={() => {
          if (dragging != null) onCommand({ action: 'seek', position: dragging });
          setDragging(null);
        }}
      />
      <div className="row space muted">
        <span>{fmt(shown)}</span>
        <span>{duration ? fmt(duration) : '--:--'}</span>
      </div>

      {isHost ? (
        <div className="row controls">
          <button className="icon" onClick={() => onCommand({ action: 'prev' })} aria-label="Previous">⏮</button>
          <button className="icon play big-play" onClick={() => onCommand({ action: playing ? 'pause' : 'play' })} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button className="icon" onClick={() => onCommand({ action: 'next' })} aria-label="Next">⏭</button>
        </div>
      ) : (
        <p className="muted center">{playing ? 'Playing' : 'Paused'} · the host controls playback</p>
      )}

      {error && <p className="error">{error}</p>}
    </section>
  );
}
