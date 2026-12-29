'use client';

import React, { useEffect, useRef, useState } from 'react';
import styles from '../components/Playback.module.css';

export function useCompactPlayer() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const query = matchMedia('(pointer: coarse), (max-width: 767px), (max-height: 640px)');
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return compact;
}

// Only capture vertical movement over the fullscreen picture. Inline videos
// must still allow ordinary page scrolling, and two fingers belong to zoom.
export function useFullscreenSwipes(
  ref: React.RefObject<HTMLVideoElement>, enabled: boolean,
  setVolume: (value: number) => void, setMuted: (value: boolean) => void
) {
  const start = useRef<{ x: number; y: number; base: number; left: boolean; height: number }>();
  const [message, setMessage] = useState('');
  const [brightness, setBrightness] = useState(1);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!enabled) {
      setBrightness(1);
      setMessage('');
      start.current = undefined;
    }
    return () => clearTimeout(timer.current);
  }, [enabled]);

  function onTouchStart(event: React.TouchEvent) {
    const video = ref.current;
    start.current = undefined;
    if (!video || !enabled || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const bounds = event.currentTarget.getBoundingClientRect();
    const left = touch.clientX < bounds.left + bounds.width / 2;
    start.current = { x: touch.clientX, y: touch.clientY, left, height: bounds.height,
      base: left ? brightness : video.muted ? 0 : video.volume };
  }

  function onTouchMove(event: React.TouchEvent) {
    const origin = start.current;
    const video = ref.current;
    if (!origin || !video || !enabled || event.touches.length !== 1) return;
    const dy = origin.y - event.touches[0].clientY;
    if (Math.abs(dy) < 12 || Math.abs(dy) < Math.abs(origin.x - event.touches[0].clientX)) return;
    const value = origin.base + dy / (origin.height * 0.65);
    if (origin.left) {
      const next = Math.max(0.25, Math.min(1.75, value));
      setBrightness(next);
      setMessage('Brightness ' + Math.round(next * 100) + '%');
    } else {
      const next = Math.max(0, Math.min(1, value));
      // Some mobile platforms reserve volume changes for the hardware keys.
      try { video.volume = next; } catch {}
      if (Math.abs(video.volume - next) > 0.01) {
        setMessage('Use device volume buttons');
      } else {
        video.muted = next === 0;
        setVolume(next);
        setMuted(video.muted);
        setMessage('Volume ' + Math.round(next * 100) + '%');
      }
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 800);
  }

  return {
    events: { onTouchStart, onTouchMove },
    style: { filter: brightness === 1 ? undefined : 'brightness(' + brightness + ')' },
    feedback: message && <div role="status" className={styles.swipe}>{message}</div>,
  };
}
