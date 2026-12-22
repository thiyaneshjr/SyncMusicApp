// Where the files of your library songs live. Every phone downloads its own copy from the returned URL;
// a song is uploaded once and never streamed from anyone's phone.
//
//   Cloudinary (if CLOUDINARY_* env vars are set) - survives server restarts. Use this on Render.
//   Local disk  (otherwise)                       - server/uploads/, fine for local testing.
//                                                   Render's free disk is wiped on each restart.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config.js';

export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
const useCloudinary = Boolean(config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret);

if (useCloudinary) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
    secure: true,
  });
}
console.log(`[storage] songs are stored on ${useCloudinary ? 'Cloudinary' : `local disk (${UPLOAD_DIR})`}`);

/**
 * Saves an uploaded file buffer. Returns { url, storageKey }.
 * @param baseUrl optional public URL of this server (PUBLIC_URL) for local-disk URLs
 */
export async function saveSong({ buffer, originalName }, baseUrl) {
  const ext = (path.extname(originalName || '').toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.mp3'])[0];

  if (useCloudinary) {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        // Cloudinary files audio under resource_type "video".
        { resource_type: 'video', folder: 'sync-music/library' },
        (err, res) => (err ? reject(err) : resolve(res))
      );
      stream.end(buffer);
    });
    return { url: result.secure_url, storageKey: `cloudinary:${result.public_id}`, duration: result.duration || 0 };
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const fileName = `${randomUUID()}${ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, fileName), buffer);
  // A path, not a full URL: each phone adds the server address it already uses. (A full URL
  // would say "localhost" when you add songs on the laptop, and phones can't reach that.)
  const url = baseUrl ? `${baseUrl}/uploads/${fileName}` : `/uploads/${fileName}`;
  return { url, storageKey: `local:${fileName}`, duration: 0 };
}

/** Deletes a stored song. Errors are logged, never thrown (cleanup is best effort). */
export async function deleteSong(storageKey) {
  if (!storageKey) return;
  try {
    const [kind, key] = [storageKey.slice(0, storageKey.indexOf(':')), storageKey.slice(storageKey.indexOf(':') + 1)];
    if (kind === 'cloudinary') await cloudinary.uploader.destroy(key, { resource_type: 'video' });
    if (kind === 'local') await fs.unlink(path.join(UPLOAD_DIR, path.basename(key)));
  } catch (err) {
    console.warn('[storage] delete failed', storageKey, err.message);
  }
}
