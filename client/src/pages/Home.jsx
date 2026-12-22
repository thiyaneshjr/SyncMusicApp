// Start screen: your name, then either "Create room" or type a code and "Join".
// "My Songs" opens your song folder.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createRoom } from '../lib/api.js';
import { getClientId, getName, saveName } from '../lib/identity.js';

export default function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState(getName());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const needName = () => {
    if (!name.trim()) {
      setError('Enter your name first');
      return true;
    }
    saveName(name);
    return false;
  };

  async function onCreate() {
    if (needName()) return;
    setBusy(true);
    setError('');
    try {
      const { code } = await createRoom(getClientId(), name.trim());
      navigate(`/room/${code}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function onJoin(e) {
    e.preventDefault();
    if (needName()) return;
    const c = code.trim().toUpperCase();
    if (c.length !== 6) return setError('Room codes have 6 characters');
    navigate(`/room/${c}`);
  }

  return (
    <main className="page">
      <h1>Sync Music</h1>
      <input
        placeholder="Your name"
        value={name}
        maxLength={30}
        onChange={(e) => {
          setName(e.target.value);
          saveName(e.target.value); // remembered even if you go to My Songs first
        }}
      />
      <button onClick={onCreate} disabled={busy}>
        {busy ? 'Creating…' : 'Create room'}
      </button>

      <p className="muted center">or</p>

      <form onSubmit={onJoin} className="row">
        <input
          placeholder="Room code"
          value={code}
          maxLength={6}
          autoCapitalize="characters"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="code-input"
        />
        <button type="submit">Join</button>
      </form>

      {error && <p className="error">{error}</p>}

      <button className="secondary" onClick={() => navigate('/songs')}>My Songs</button>
    </main>
  );
}
