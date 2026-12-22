// "My Songs": the host's song folder inside the app. Add songs ahead of time, play them
// on your own, and pick from them when hosting a room. Everything here needs the library key
// (LIBRARY_KEY in .env), sent by the browser as the "x-library-key" header.
//
//   GET    /api/library/check               is my key right?
//   GET    /api/library/songs?q=            list / search songs
//   POST   /api/library/songs               upload one song (multipart: file, title?, artist?, duration?)
//   PATCH  /api/library/songs/:id           { title?, artist? }
//   DELETE /api/library/songs/:id
import { Router } from 'express';
import multer from 'multer';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { libraryRepo, publicSong } from '../library/libraryRepo.js';
import { saveSong, deleteSong } from '../storage/songStorage.js';

const MAX_MB = 50;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = file.mimetype.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(file.originalname);
    cb(ok ? null : Object.assign(new Error('Only audio files can be added'), { status: 400 }), ok);
  },
});

export function hasLibraryKey(key) {
  // No key set: open on your own computer, but locked in production (never open to the internet).
  if (!config.libraryKey) return !config.isProduction;
  const a = Buffer.from(String(key || ''));
  const b = Buffer.from(config.libraryKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const libraryRouter = Router();

libraryRouter.use((req, res, next) => {
  if (!hasLibraryKey(req.get('x-library-key'))) return res.status(401).json({ error: 'Wrong library key' });
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

libraryRouter.get('/check', (_req, res) => res.json({ ok: true }));

libraryRouter.get('/songs', wrap(async (req, res) => {
  const songs = await libraryRepo.listSongs(String(req.query.q || ''));
  res.json({ songs: songs.map(publicSong) });
}));

libraryRouter.post('/songs', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `Song is too big (max ${MAX_MB} MB)` : err.message;
      return res.status(err.status || 400).json({ error: msg });
    }
    addUploadedSong(req, res).catch(next);
  });
});

async function addUploadedSong(req, res) {
  if (!req.file) return res.status(400).json({ error: 'No file received' });
  const guess = guessFromFileName(req.file.originalname);
  const baseUrl = config.publicUrl; // empty = store a path; phones add the server address
  const stored = await saveSong({ buffer: req.file.buffer, originalName: req.file.originalname }, baseUrl);
  const song = await libraryRepo.addSong({
    title: clean(req.body.title) || guess.title,
    artist: clean(req.body.artist) ?? guess.artist,
    url: stored.url,
    storageKey: stored.storageKey,
    duration: Number(req.body.duration) || stored.duration || 0,
  });
  res.status(201).json({ song: publicSong(song) });
}

libraryRouter.patch('/songs/:id', wrap(async (req, res) => {
  const song = await libraryRepo.updateSong(req.params.id, req.body || {});
  if (!song) return res.status(404).json({ error: 'Song not found' });
  res.json({ song: publicSong(song) });
}));

libraryRouter.delete('/songs/:id', wrap(async (req, res) => {
  const song = await libraryRepo.deleteSong(req.params.id);
  if (!song) return res.status(404).json({ error: 'Song not found' });
  await deleteSong(song.storageKey);
  res.json({ ok: true });
}));

function clean(v) {
  if (typeof v !== 'string') return undefined;
  return v.trim().slice(0, 150);
}

/** "Anirudh - Hukum.mp3" -> { artist: 'Anirudh', title: 'Hukum' } */
export function guessFromFileName(name = '') {
  let n = name;
  try {
    n = Buffer.from(name, 'latin1').toString('utf8'); // browsers send names as latin1
  } catch {
    /* keep */
  }
  n = n.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
  const parts = n.split(/\s+-\s+/);
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() || 'Untitled' };
  return { artist: '', title: n || 'Untitled' };
}
