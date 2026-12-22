// The persistent part of a room: its code and who the host is.
// Live state (who is connected, the song queue, playback, timers) lives in memory
// in roomStore.js, because it changes every second and dies with the process anyway.
import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    hostClientId: { type: String, required: true },
    hostName: { type: String, default: 'Host' },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Rooms nobody has touched for 24 hours are removed automatically by MongoDB.
roomSchema.index({ lastActiveAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export const Room = mongoose.model('Room', roomSchema);
