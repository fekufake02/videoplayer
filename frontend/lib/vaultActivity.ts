import type { ISettings } from '../types';

interface Options {
  settings: ISettings | null;
  lock: () => void;
  cover: () => void;
  suspend: (value: boolean) => void;
}

// A wall-clock deadline survives throttled background timers and device sleep.
// Visible native playback counts as use. Background playback never renews it.
export function watchVault({ settings, lock, cover, suspend }: Options) {
  const idle = (settings?.autoLockDuration ?? 0) * 60000;
  let last = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let locked = false;
  const muted = new Set<HTMLMediaElement>();
  const controller = new AbortController();
  const events = { capture: true, passive: true, signal: controller.signal };

  function secure() {
    if (locked) return;
    locked = true;
    clearTimeout(timer);
    lock();
  }

  function expired() {
    if (idle > 0 && Date.now() - last >= idle) secure();
    return locked;
  }

  function check() {
    if (!expired() && idle > 0) {
      timer = setTimeout(check, Math.min(2147483647, Math.max(1, idle - (Date.now() - last))));
    }
  }

  function activity() {
    if (!document.hidden && !expired()) last = Date.now();
  }

  function restoreAudio() {
    for (const media of muted) media.muted = false;
    muted.clear();
  }

  function protect(media: HTMLMediaElement) {
    if (settings?.muteOnTabSwitch && !media.muted) {
      muted.add(media);
      media.muted = true;
    }
    if ((settings?.pauseOnTabSwitch ?? true) && !media.paused) media.pause();
  }

  function visibility() {
    if (expired()) return;
    if (!document.hidden) {
      restoreAudio();
      suspend(false);
      return;
    }
    if (settings?.privacyTabHidden) return secure();
    if (settings?.shieldOnTabSwitch) cover();
    document.querySelectorAll<HTMLMediaElement>('video,audio').forEach(protect);
    // Cross-origin frames don't expose reliable pause/mute controls.
    suspend(Boolean((settings?.pauseOnTabSwitch ?? true) || settings?.muteOnTabSwitch));
  }

  function mediaEvent(event: Event) {
    const media = event.target;
    if (!(media instanceof HTMLMediaElement)) return;
    if (document.hidden) protect(media);
    else if (event.type === 'timeupdate' && !media.paused && !media.ended &&
      !media.closest('[inert]') && !media.seeking && media.readyState >= 2 && media.getClientRects().length) activity();
  }

  for (const name of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'touchmove', 'wheel', 'scroll']) {
    window.addEventListener(name, activity, events);
  }
  for (const name of ['play', 'playing', 'volumechange', 'timeupdate']) {
    document.addEventListener(name, mediaEvent, events);
  }
  document.addEventListener('visibilitychange', visibility, events);
  window.addEventListener('focus', expired, events);
  window.addEventListener('blur', () => {
    if (settings?.lockOnWindowBlur && !(document.activeElement instanceof HTMLIFrameElement)) secure();
  }, events);
  window.addEventListener('pagehide', secure, events);
  window.addEventListener('pageshow', e => { if (e.persisted) secure(); }, events);
  check();
  visibility();
  return () => {
    controller.abort();
    clearTimeout(timer);
    restoreAudio();
    suspend(false);
  };
}
