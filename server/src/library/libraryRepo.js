// "My Songs" data access. Uses MongoDB when connected, otherwise an in-memory store so the
// app can be tried locally without a database (data is lost on restart then).
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { dbEnabled } from '../db.js';
import { Song } from '../models/Song.js';

const mem = { songs: new Map() };

const toSong = (d) => ({
  id: String(d._id ?? d.id),
  title: d.title,
  artist: d.artist || '',
  url: d.url,
  duration: d.duration || 0,
  storageKey: d.storageKey || '',
  createdAt: d.createdAt,
});
const validId = (id) => (dbEnabled ? mongoose.isValidObjectId(id) : typeof id === 'string');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const libraryRepo = {
  async listSongs(q = '') {
    q = q.trim();
    if (dbEnabled) {
      const filter = q ? { $or: [{ title: new RegExp(escapeRe(q), 'i') }, { artist: new RegExp(escapeRe(q), 'i') }] } : {};
      return (await Song.find(filter).sort({ createdAt: -1 }).lean()).map(toSong);
    }
    const ql = q.toLowerCase();
    return [...mem.songs.values()]
      .filter((s) => !ql || s.title.toLowerCase().includes(ql) || s.artist.toLowerCase().includes(ql))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(toSong);
  },

  async getSong(id) {
    if (!validId(id)) return null;
    if (dbEnabled) {
      const d = await Song.findById(id).lean();
      return d ? toSong(d) : null;
    }
    const s = mem.songs.get(id);
    return s ? toSong(s) : null;
  },

  async addSong(data) {
    if (dbEnabled) return toSong((await Song.create(data)).toObject());
    const s = { ...data, id: randomUUID(), createdAt: new Date() };
    mem.songs.set(s.id, s);
    return toSong(s);
  },

  async updateSong(id, { title, artist }) {
    const patch = {};
    if (typeof title === 'string' && title.trim()) patch.title = title.trim().slice(0, 150);
    if (typeof artist === 'string') patch.artist = artist.trim().slice(0, 150);
    if (!validId(id)) return null;
    if (dbEnabled) {
      const d = await Song.findByIdAndUpdate(id, patch, { new: true }).lean();
      return d ? toSong(d) : null;
    }
    const s = mem.songs.get(id);
    if (!s) return null;
    Object.assign(s, patch);
    return toSong(s);
  },

  /** Removes the song record. Returns the deleted song. */
  async deleteSong(id) {
    const song = await this.getSong(id);
    if (!song) return null;
    if (dbEnabled) await Song.deleteOne({ _id: id });
    else mem.songs.delete(id);
    return song;
  },
};

/** What the browser gets: no storage keys. */
export const publicSong = ({ storageKey, ...rest }) => rest;
