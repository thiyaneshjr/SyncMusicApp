// The room screen. Connects the socket, joins the room, and shows:
// room code + share button, host status, member list, and the clock-sync debug line.
// plus the player (scheduled play/pause/seek from the host, see sync/playbackSync.js).
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { socket, emitAck } from '../lib/socket.js';
import { getClientId, getName, saveName } from '../lib/identity.js';
import { clock } from '../sync/clock.js';
import MemberList from '../components/MemberList.jsx';
import ClockDebug from '../components/ClockDebug.jsx';
import Player from '../components/Player.jsx';
import SongPicker from '../components/SongPicker.jsx';
import QueueList from '../components/QueueList.jsx';
import { getLibraryKey, resolveSongUrl } from '../lib/api.js';
import { createAudioPlayer } from '../sync/audioPlayer.js';
import { createPlaybackSync } from '../sync/playbackSync.js';

// One player + sync engine per page visit.
function usePlayback() {
  const ref = useRef(null);
  if (!ref.current) {
    const player = createAudioPlayer();
    const sync = createPlaybackSync({
      player,
      clock,
      onReady: (qid) => socket.emit('playback:ready', { qid }),
      resolveUrl: resolveSongUrl,
    });
    ref.current = { player, sync };
    window.__syncDebug = { player, sync, clock, socket }; // handy in the browser console when testing
  }
  return ref.current;
}

export default function Room() {
  const { code: rawCode } = useParams();
  const code = rawCode.toUpperCase();
  const navigate = useNavigate();
  const [name, setName] = useState(getName());
  const [nameDraft, setNameDraft] = useState('');
  const [room, setRoom] = useState(null);
  const [you, setYou] = useState(null);
  const [status, setStatus] = useState('connecting'); // connecting | joined | reconnecting | error | closed
  const [error, setError] = useState('');
  const { player, sync } = usePlayback();
  const [unlocked, setUnlocked] = useState(false);
  const [playError, setPlayError] = useState('');
  const [, rerender] = useState(0);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    const offErr = player.on('error', (e) => {
      setPlayError(e.name === 'NotAllowedError' ? 'Tap to join audio again' : e.message);
      if (e.name === 'NotAllowedError') setUnlocked(false);
    });
    const offReady = player.on('ready', () => setPlayError(''));
    // Backup for songs with unknown length: the host's player tells the server it finished.
    const offEnded = player.on('ended', () => {
      const qid = sync.getState()?.song?.qid;
      if (qid) socket.emit('playback:ended', { qid });
    });
    return () => {
      offErr();
      offReady();
      offEnded();
      sync.stop();
      player.pause();
    };
  }, [player, sync]);

  useEffect(() => {
    if (!name) return; // ask for a name first (people who opened a shared link)

    async function join() {
      try {
        const res = await emitAck('room:join', { code, clientId: getClientId(), name });
        if (!res.ok) {
          setStatus('error');
          setError(res.error);
          return;
        }
        setRoom(res.room);
        setYou(res.you);
        if (res.playback) {
          sync.apply(res.playback); // late joiner: starts at the right position
          rerender((n) => n + 1);
        }
        setStatus('joined');
      } catch {
        setStatus('reconnecting'); // ack timed out; Socket.io will reconnect and we try again
      }
    }

    const onConnect = () => join();
    const onDisconnect = () => setStatus((s) => (s === 'joined' ? 'reconnecting' : s));
    const onState = (r) => {
      setRoom(r);
      setYou((y) => (y ? { ...y, isHost: r.members.some((m) => m.id === y.memberId && m.isHost) } : y));
    };
    const onPlayback = (p) => {
      sync.apply(p);
      rerender((n) => n + 1);
    };
    const onClosed = ({ reason }) => {
      setStatus('closed');
      setError(reason);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onState);
    socket.on('room:closed', onClosed);
    socket.on('playback:state', onPlayback);
    if (socket.connected) join();
    else socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onState);
      socket.off('room:closed', onClosed);
      socket.off('playback:state', onPlayback);
    };
  }, [code, name, sync]);

  async function unlockAudio() {
    // Must run directly in the tap handler, before any await, for iOS to accept it.
    const ok = await player.unlock();
    setUnlocked(ok);
    if (ok) {
      setPlayError('');
      sync.resync(); // jump in at the room's current position
    } else {
      setPlayError('Your browser blocked audio. Tap again.');
    }
  }

  async function sendCommand(cmd) {
    try {
      const res = await emitAck('playback:command', cmd);
      if (!res.ok) setPlayError(res.error);
      else setPlayError('');
      return res.ok;
    } catch {
      setPlayError('No connection. Try again.');
      return false;
    }
  }

  // Picking a song adds it to the room's queue (the first one becomes the current song).
  async function pickSong(song) {
    return sendCommand({ action: 'add', songId: song.id, libraryKey: getLibraryKey() });
  }

  // Make sure the clock keeps syncing while we are on this screen.
  useEffect(() => {
    if (socket.connected) clock.start();
  }, []);

  async function leave() {
    await emitAck('room:leave', {}).catch(() => {});
    navigate('/');
  }

  async function share() {
    const url = `${window.location.origin}/room/${code}`;
    if (navigator.share) {
      navigator.share({ title: 'Join my music room', text: `Room code ${code}`, url }).catch(() => {});
    } else {
      await navigator.clipboard?.writeText(url);
      alert('Link copied');
    }
  }

  if (!name) {
    return (
      <main className="page">
        <h1>Join room {code}</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameDraft.trim()) return;
            saveName(nameDraft);
            setName(nameDraft.trim());
          }}
        >
          <input placeholder="Your name" value={nameDraft} maxLength={30} onChange={(e) => setNameDraft(e.target.value)} />
          <button type="submit">Join</button>
        </form>
      </main>
    );
  }

  if (status === 'error' || status === 'closed') {
    return (
      <main className="page">
        <h1>{status === 'closed' ? 'Room closed' : 'Can’t join'}</h1>
        <p className="error">{error}</p>
        <button onClick={() => navigate('/')}>Back</button>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="row space">
        <div>
          <div className="muted">Room</div>
          <div className="code">{code}</div>
        </div>
        <button className="small" onClick={share}>Share</button>
      </div>

      {status !== 'joined' && <p className="banner">{status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</p>}
      {room && <HostStatus room={room} you={you} />}
      {room && (
        <Player
          sync={sync}
          player={player}
          isHost={Boolean(you?.isHost)}
          unlocked={unlocked}
          onUnlock={unlockAudio}
          onCommand={sendCommand}
          onPickSong={() => setPicking(true)}
          error={playError}
        />
      )}
      {room && room.queue.length > 0 && (
        <QueueList
          queue={room.queue}
          current={room.queueIndex}
          isHost={Boolean(you?.isHost)}
          onJump={(index) => sendCommand({ action: 'jump', index })}
          onRemove={(index) => sendCommand({ action: 'remove', index })}
        />
      )}
      {picking && <SongPicker onPick={pickSong} onClose={() => setPicking(false)} />}
      {room && <MemberList members={room.members} youId={you?.memberId} />}

      <button className="secondary" onClick={leave}>Leave room</button>
      <ClockDebug sync={sync} />
    </main>
  );
}

function HostStatus({ room, you }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!room.hostReturnDeadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [room.hostReturnDeadline]);

  if (you?.isHost) return <p className="banner ok">You are the host</p>;
  if (room.hostConnected) return <p className="banner ok">Host: {room.hostName}</p>;
  if (room.hostReturnDeadline) {
    const secs = Math.max(0, Math.round((room.hostReturnDeadline - clock.serverNow()) / 1000));
    void now;
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    return <p className="banner warn">Host {room.hostName} disconnected. Waiting {mm}:{ss}</p>;
  }
  return <p className="banner warn">No host</p>;
}
