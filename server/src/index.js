// Entry point: Express for REST, Socket.io for real-time, both on one HTTP server
// (Render gives us a single port, and Socket.io rides on the same one).
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { connectDb } from './db.js';
import { roomsRouter } from './routes/rooms.js';
import { libraryRouter } from './routes/library.js';
import { UPLOAD_DIR } from './storage/songStorage.js';
import { registerSocketHandlers } from './socket/index.js';

// Allowed: the CLIENT_URL list, plus (outside production) any address on your own computer
// or home Wi-Fi, so phones can open the dev app at http://192.168.x.x:5173.
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
const { isProduction } = config;
const corsOptions = {
  origin: (origin, cb) =>
    cb(null, !origin || config.clientUrls.includes(origin) || (!isProduction && LOCAL_ORIGIN.test(origin))),
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['content-type', 'x-library-key'],
};

const app = express();
app.set('trust proxy', 1); // behind Render's proxy, so song links use https
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));

// Render's health check, and a quick "is the server up?" from a browser.
app.get('/health', (_req, res) => res.json({ ok: true, time: Date.now() }));
app.use('/api/library', libraryRouter);
app.use('/api/rooms', roomsRouter);
// Songs stored on local disk (when Cloudinary is not configured). Phones stream them with
// HTTP range requests, which express.static supports, so seeking works.
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d', fallthrough: false }));

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[http]', err);
  res.status(500).json({ error: 'Server error' });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: corsOptions,
  // Phones lock their screen and lose signal; give them time before declaring them gone.
  pingInterval: 10000,
  pingTimeout: 20000,
});
registerSocketHandlers(io);

if (isProduction && !config.libraryKey) {
  console.error('[server] LIBRARY_KEY is not set: My Songs stays locked until you set it.');
}
await connectDb();
server.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port}`);
  console.log(`[server] CORS allowed for: ${config.clientUrls.join(', ')}`);
});
