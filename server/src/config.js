// Reads environment variables in one place so the rest of the code never touches process.env.
import 'dotenv/config';

const toList = (value) =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || '',
  clientUrls: toList(process.env.CLIENT_URL || 'http://localhost:5173'),
  // Host gets 2 minutes to come back before the room hands host to someone else.
  hostGraceMs: Number(process.env.HOST_GRACE_MS) || 2 * 60 * 1000,
  // A listener whose socket drops gets a short window to reconnect (e.g. phone switching
  // from Wi-Fi to mobile data) before disappearing from the member list.
  // How far ahead play/pause/seek are scheduled, so every phone gets the command in time.
  // 1500 ms covers slow mobile networks (Madurai <-> Chennai is ~30-150 ms round trip).
  leadMs: Number(process.env.LEAD_MS) || 1500,
  // Extra wait when switching to a new song while playing, so phones can start downloading it.
  newSongExtraMs: Number(process.env.NEW_SONG_EXTRA_MS) || 1500,
  // Public URL of this server, used in links to songs stored on local disk.
  // Optional: if empty, links are paths (/uploads/...) that each phone completes itself.
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  memberGraceMs: Number(process.env.MEMBER_GRACE_MS) || 15 * 1000,
  // Password for your library (add/edit/delete songs, picking songs in rooms).
  // Empty = no password, only for local development.
  libraryKey: process.env.LIBRARY_KEY || '',
  // Optional. Without these, uploaded songs are kept on the server's disk.
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
};
