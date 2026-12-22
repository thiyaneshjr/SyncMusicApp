// A song in your library. The file itself lives in storage (Cloudinary or disk); this is the record.
import mongoose from 'mongoose';

const songSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    artist: { type: String, default: '' },
    url: { type: String, required: true },
    storageKey: { type: String, default: '' },
    duration: { type: Number, default: 0 }, // seconds
  },
  { timestamps: true }
);
songSchema.index({ title: 'text', artist: 'text' });

export const Song = mongoose.model('Song', songSchema);
