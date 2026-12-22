// Asks for the My Songs password once per device, then shows its children.
import { useEffect, useState } from 'react';
import { checkLibraryKey, saveLibraryKey } from '../lib/api.js';

export default function LibraryKeyGate({ children }) {
  const [status, setStatus] = useState('checking'); // checking | locked | open
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const check = async () => {
    try {
      await checkLibraryKey();
      setStatus('open');
    } catch (e) {
      setStatus('locked');
      if (!/library key/i.test(e.message)) setError(e.message);
    }
  };
  useEffect(() => {
    check();
  }, []);

  if (status === 'checking') return <p className="muted">Loading…</p>;
  if (status === 'open') return children;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        saveLibraryKey(draft.trim());
        setError('');
        await check();
        setError((err) => err || 'Wrong password');
      }}
    >
      <p className="muted">Enter your My Songs password</p>
      <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
      <button type="submit">Unlock</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
