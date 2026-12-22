# Sync Music Room

One host phone plays music and every phone in the room plays the same song at the same moment, over the internet.

- `client/` React (Vite), mobile-first web app
- `server/` Node.js + Express + Socket.io + MongoDB

## Easiest: double-click `start-app.bat` (Windows)

It installs everything the first time, starts the server and the app, and opens
http://localhost:5173. Phones on the same Wi-Fi can open the "Network" address the app window
shows. My Songs password: `LIBRARY_KEY` in `server/.env` (starts as `change-me`).

## Run the server locally

```bash
cd server
npm install
copy .env.example .env      # Windows (use cp on macOS/Linux), then fill in values
npm run dev                 # http://localhost:4000/health
npm run test:smoke          # scripted host + listeners check
```

Without `MONGODB_URI` the server keeps rooms in memory only.

## Run the client locally

```bash
cd client
npm install
copy .env.example .env      # VITE_SERVER_URL=http://localhost:4000
npm run dev                 # http://localhost:5173
npm run test:sync           # clock-sync math check
```

## How songs work

"My Songs" is your song folder inside the app (protected by `LIBRARY_KEY`). Add songs from your
phone or laptop once; they are stored on Cloudinary (or the server's disk if Cloudinary isn't set).
When you host a room you pick from My Songs, and every phone downloads its own copy. The server
only tells every phone what to play and exactly when.

## Tests

```bash
cd server && npm run test:smoke      # 37 checks: rooms, My Songs, playback, queue, handover
cd client && npm run test:sync       # clock-sync math
cd client && npm run test:playback   # scheduling + drift correction
```

## Put it online

See [DEPLOY.md](DEPLOY.md) (Render + Vercel + MongoDB Atlas + Cloudinary, all free tiers).

## Build progress

1. [x] Express + Socket.io server, room create/join, member list, host handover
2. [x] React client + clock sync with on-screen offset
3. [x] Scheduled play/pause/seek, "Tap to join audio", late joiners
4. [x] My Songs folder (add, search, rename, delete, play) + host adds songs to the room
5. [x] Drift correction (ignore <50 ms, nudge speed 50-300 ms, jump >300 ms)
6. [x] Room queue: next/previous, tap to jump, remove, auto-play next song
7. [x] Installable app (PWA) + deploy files (render.yaml, vercel.json, DEPLOY.md)

Screenshots of every screen are in `screenshots/`.
