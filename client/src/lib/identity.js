// Each browser gets a random private id, kept in localStorage. The server uses it to recognise
// the same phone after a reconnect (and to know who the host is). It is never shown to others.
const ID_KEY = 'smr.clientId';
const NAME_KEY = 'smr.name';

export function getClientId() {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
    localStorage.setItem(ID_KEY, id);
  }
  return id;
}

export const getName = () => localStorage.getItem(NAME_KEY) || '';
export const saveName = (name) => localStorage.setItem(NAME_KEY, name.trim());
