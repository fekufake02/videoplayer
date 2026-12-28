'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { checkpoint, clock, historyKey, Library, readHistory, resumable } from '../lib/watchHistory';
import { getDrivePlaybackProgress } from '../lib/collectionsManager';
import { api } from '../lib/api';
import styles from '../components/Viewing.module.css';

export function useViewing(ref: React.RefObject<HTMLVideoElement>, source: Library, id: string,
  enabled: boolean, previous = 0, generation = 0) {
  const { user, settings, isLocked, isPrivacyActive } = useAuth();
  const owner = user?.id || '';
  const save = !!settings && settings.saveWatchHistory !== false && !isLocked && !isPrivacyActive;
  const auto = settings?.autoResume !== false;
  const [notice, setNotice] = useState(0);
  const [feedback, setFeedback] = useState(0);
  const recorded = useRef('');
  const restored = useRef('');
  const tap = useRef<{ at: number; side: number; timer?: ReturnType<typeof setTimeout>; total: number }>();
  const flash = useRef<ReturnType<typeof setTimeout>>();
  const key = id ? historyKey(source, id) : '';

  useEffect(() => {
    setNotice(0);
    setFeedback(0);
    return () => {
      clearTimeout(tap.current?.timer);
      clearTimeout(flash.current);
      tap.current = undefined;
    };
  }, [key, enabled, generation]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(0), 6500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const el = ref.current;
    if (!save || !enabled || !key || !el) { setNotice(0); return; }
    const local = readHistory(owner)[key];
    const saved = local?.position ?? (source === 'drive' ? getDrivePlaybackProgress(id)?.position : previous) ?? 0;
    let playing = !el.paused;
    let dirty = false;
    let lastWrite = 0;
    let lastPosition = -1;
    function restore() {
      if (!el || !Number.isFinite(el.duration) || el.duration <= 0 || restored.current === key) return;
      restored.current = key;
      if (!auto || el.currentTime > 1 || !resumable(saved, el.duration)) return;
      try { el.currentTime = saved; setNotice(saved); } catch { /* Not seekable yet. */ }
    }
    function flush() {
      if (!el || !dirty || !Number.isFinite(el.duration) || el.duration <= 0) return;
      const position = el.ended ? el.duration : el.currentTime;
      dirty = false;
      if (position === lastPosition) return;
      lastPosition = position;
      lastWrite = Date.now();
      checkpoint(owner, key, position, el.duration);
    }
    function onPlaying() {
      playing = true;
      if (source === 'embed' && recorded.current !== key) {
        recorded.current = key;
        api.recordEmbedPlay(id).catch(() => {});
      }
    }
    function update() {
      if (!playing || !el || el.seeking) return;
      dirty = true;
      if (Date.now() - lastWrite >= 5000) flush();
    }
    function pause() {
      if (playing) dirty = true;
      playing = false;
      flush();
    }
    function end() { dirty = true; flush(); setNotice(0); }
    function visibility() { if (document.hidden) flush(); }
    const events = { loadedmetadata: restore, durationchange: restore, playing: onPlaying,
      timeupdate: update, pause, ended: end };
    Object.entries(events).forEach(([event, handler]) => el.addEventListener(event, handler));
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', flush);
    restore();
    return () => {
      flush();
      Object.entries(events).forEach(([event, handler]) => el.removeEventListener(event, handler));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', flush);
    };
  }, [ref, source, key, id, save, enabled, auto, owner, generation, previous]);

  function click(e: React.MouseEvent<HTMLElement>, toggle: () => void, seek: (seconds: number) => void,
    step = 10, fullscreen?: () => void) {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side = x < .4 ? -1 : x > .6 ? 1 : 0;
    const now = performance.now();
    const last = tap.current;
    if (last) clearTimeout(last.timer);
    if (last && last.side === side && now - last.at <= (last.total ? 480 : 285)) {
      if (!side) { tap.current = undefined; (fullscreen || toggle)(); return; }
      const total = last.total + step;
      tap.current = { at: now, side, total };
      seek(side * step);
      setFeedback(side * total);
      clearTimeout(flash.current);
      flash.current = setTimeout(() => setFeedback(0), 620);
      return;
    }
    if (!side && !fullscreen) { tap.current = undefined; toggle(); return; }
    tap.current = { at: now, side, total: 0, timer: setTimeout(() => {
      tap.current = undefined;
      toggle();
    }, 285) };
  }
  const overlay = <>
    {feedback !== 0 && <div role="status" className={styles.feedback} style={{left: feedback < 0 ? '22%' : '78%'}}>
      {feedback > 0 ? '+' : ''}{feedback}s
    </div>}
    {notice > 0 && save && <button className={styles.notice} type="button" onClick={e => {
      e.stopPropagation();
      if (ref.current) ref.current.currentTime = 0;
      setNotice(0);
    }}>Resumed at {clock(notice)} · Start over</button>}
  </>;
  return { click, overlay, save };
}
