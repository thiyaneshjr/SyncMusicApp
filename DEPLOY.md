# Putting Sync Music online

You need four free accounts: **GitHub** (to hold the code), **MongoDB Atlas** (database),
**Cloudinary** (song files) and **Render** (server), plus **Vercel** (the app people open).
It takes about 20 minutes the first time.

## 1. Put the code on GitHub
Push this folder to a GitHub repository (the `.gitignore` already leaves out `.env`,
`node_modules` and local songs).

## 2. MongoDB Atlas (database)
1. Create a free **M0** cluster at mongodb.com/atlas.
2. *Database Access*: add a user with a password.
3. *Network Access*: allow `0.0.0.0/0` (Render's address changes).
4. *Connect > Drivers*: copy the connection string, put your password in it, and add a
   database name before the `?`, e.g. `mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/syncmusic?retryWrites=true&w=majority`.

## 3. Cloudinary (song files)
Sign up (free), open the *Dashboard* and copy **Cloud name**, **API key** and **API secret**.
Without Cloudinary, songs would be saved on Render's disk, which is wiped on every restart.

## 4. Render (server)
1. render.com > **New > Blueprint** > pick your repository. It reads `render.yaml`.
2. Fill in:
   - `MONGODB_URI`: the string from step 2
   - `LIBRARY_KEY`: a long password of your choice (protects My Songs)
   - `CLOUDINARY_*`: the three values from step 3
   - `CLIENT_URL`: leave as `https://example.com` for now; you'll fix it in step 6
3. Deploy. Open `https://<your-service>.onrender.com/health`: it should show `{"ok":true,...}`.

## 5. Vercel (the app)
1. vercel.com > **Add New > Project** > pick your repository.
2. **Root Directory**: `client`. Framework: Vite (detected).
3. Environment variable `VITE_SERVER_URL` = your Render URL, e.g. `https://sync-music-server.onrender.com`.
4. Deploy. You get an address like `https://sync-music.vercel.app`.

## 6. Connect the two
Back in Render, set `CLIENT_URL` to your Vercel address (no trailing slash) and redeploy.
Several addresses can be separated by commas.

## 7. Use it
Open the Vercel address on your phone. In Chrome/Android use *Add to Home screen* / *Install app*,
on iPhone Safari use *Share > Add to Home Screen*. Add your songs in **My Songs** (password =
`LIBRARY_KEY`), create a room and share the code.

### Good to know
- Render's free server **sleeps after 15 minutes without use**; the first visit after that takes
  about a minute to wake up. A paid instance ($7/month) stays awake.
- Keep the app open on screen while listening. Phones may stop web audio when the screen locks
  or you switch apps; tapping back in rejoins at the right spot.
- Netlify works instead of Vercel too: base directory `client`, build `npm run build`,
  publish `client/dist`, same `VITE_SERVER_URL` variable (`client/public/_redirects` is included).
