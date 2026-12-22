// Thin wrapper around one <audio> element, so playbackSync.js doesn't care what plays the
// sound.
//
// Methods: load(url) · play() · pause() · seek(sec) · getTime() · getDuration() · setRate(r)
//          unlock() (call from a tap) · on(event, fn) with events 'ready' | 'error' | 'time' | 'ended'

// 0.1 s of silence, used to unlock audio when no song is loaded yet.
const SILENCE =
  'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

export function createAudioPlayer() {
  const audio = new Audio();
  audio.preload = 'auto'; // start downloading as soon as a song is loaded, before startAt
  audio.setAttribute('playsinline', '');
  let unlocked = false;
  const handlers = { ready: new Set(), error: new Set(), time: new Set(), ended: new Set() };
  const fire = (ev, arg) => handlers[ev].forEach((fn) => fn(arg));

  // canplaythrough = the browser thinks it has enough data to play to the end without stalling.
  audio.addEventListener('canplaythrough', () => fire('ready'));
  audio.addEventListener('error', () => fire('error', new Error('Song failed to load')));
  audio.addEventListener('timeupdate', () => fire('time', audio.currentTime));
  audio.addEventListener('ended', () => fire('ended'));

  return {
    load(url) {
      if (audio.src === url) return;
      audio.pause();
      audio.src = url;
      audio.load();
    },
    async play() {
      try {
        await audio.play();
        return true;
      } catch (err) {
        // NotAllowedError = browser blocked autoplay; the UI shows "Tap to join audio" again.
        if (err.name === 'NotAllowedError') unlocked = false;
        fire('error', err);
        return false;
      }
    },
    pause: () => audio.pause(),
    seek(sec) {
      try {
        audio.currentTime = Math.max(0, sec);
      } catch {
        /* not seekable yet; the next command will retry */
      }
    },
    getTime: () => audio.currentTime,
    getDuration: () => (Number.isFinite(audio.duration) ? audio.duration : 0),
    isPaused: () => audio.paused,
    setRate(r) {
      audio.playbackRate = r;
    },
    /**
     * iOS/Android only allow sound after the user taps. Playing (muted) and pausing straight
     * away *inside the tap handler* marks this element as allowed for the rest of the visit.
     */
    async unlock() {
      if (!audio.src) audio.src = SILENCE; // play() needs something to play
      audio.muted = true;
      try {
        await audio.play();
        audio.pause();
        unlocked = true;
      } catch {
        unlocked = false;
      }
      audio.muted = false;
      return unlocked;
    },
    isUnlocked: () => unlocked,
    on(ev, fn) {
      handlers[ev].add(fn);
      return () => handlers[ev].delete(fn);
    },
  };
}
