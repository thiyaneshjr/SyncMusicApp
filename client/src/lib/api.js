// Small wrapper around the two REST endpoints. Errors come back as Error with the server's message.
// Empty VITE_SERVER_URL = same computer that serves the app, port 4000. That makes a phone on
// your Wi-Fi (opening http://192.168.x.x:5173) talk to http://192.168.x.x:4000 automatically.
// (localStorage 'smr.serverUrl' overrides both; used by the network test harness.)
export const SERVER_URL =
  localStorage.getItem('smr.serverUrl') ||
  import.meta.env.VITE_SERVER_URL ||
  `${window.location.protocol}//${window.location.hostname}:4000`;

/** Song links stored on the server's own disk are paths ("/uploads/x.mp3"): add the server. */
export const resolveSongUrl = (url) => (url && url.startsWith('/') ? SERVER_URL + url : url);

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${SERVER_URL}${path}`, {
      headers: { 'content-type': 'application/json' },
      ...options,
    });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export const createRoom = (clientId, name) =>
  request('/api/rooms', { method: 'POST', body: JSON.stringify({ clientId, name }) });

export const getRoom = (code) => request(`/api/rooms/${encodeURIComponent(code)}`);

// ---------- My Songs ----------
// Protected by the LIBRARY_KEY set on the server. The key is remembered on this device.
const KEY_STORE = 'smr.libraryKey';
export const getLibraryKey = () => localStorage.getItem(KEY_STORE) || '';
export const saveLibraryKey = (k) => localStorage.setItem(KEY_STORE, k);

const lib = (path, options = {}) =>
  request(`/api/library${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', 'x-library-key': getLibraryKey(), ...(options.headers || {}) },
  });

export const checkLibraryKey = () => lib('/check');
export const listSongs = (q = '') => lib(`/songs?q=${encodeURIComponent(q)}`);
export const updateSong = (id, patch) => lib(`/songs/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
export const deleteSong = (id) => lib(`/songs/${id}`, { method: 'DELETE' });

/** Uploads one file with progress (fetch can't report upload progress, XHR can). */
export function uploadSong(file, { duration, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    if (duration) form.append('duration', String(duration));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SERVER_URL}/api/library/songs`);
    xhr.setRequestHeader('x-library-key', getLibraryKey());
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let body = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* empty */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body.song);
      else reject(new Error(body.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(form);
  });
}

/** Reads a file's length in seconds in the browser, before uploading. */
export function readDuration(file) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (d) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(d) ? d : 0);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = url;
  });
}
