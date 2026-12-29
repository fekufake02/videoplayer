'use client';

import styles from '@/components/Playback.module.css';
import { recoveryBudget, seekTarget, previewSources, officialFrame } from '@/lib/playback';

import { useFullscreenSwipes, useCompactPlayer } from '@/hooks/useMobilePlayer';
import { useViewing } from '@/hooks/useViewing';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import Hls from 'hls.js';
import { useAuth } from '../../../../context/AuthContext';
import { api } from '../../../../lib/api';
import { IEmbedVideo } from '../../../../types';
import { Navbar } from '../../../../components/Navbar';
import { VideoSuggestions } from '@/components/VideoSuggestions';
import {
  getEmbedVideosCache,
  updateSingleEmbedInCache,
  removeEmbedFromCache,
} from '../../../../lib/embedState';
import { canvasToWebP, generateBlurhashFromCanvas } from '../../../../lib/thumbnailOptimizer';
import { extractRealVideoFrameCanvas } from '../../../../lib/thumbnailGenerator';
import {
  downloadVideoOnClient,
  ClientDownloadProgress,
  ClientDownloadCorsError,
  sanitizeDownloadFilename,
} from '../../../../lib/clientDownloader';
import {
  ArrowLeft,
  Tv,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RotateCcw,
  RotateCw,
  RefreshCw,
  ExternalLink,
  Camera,
  Upload,
  Heart,
  Edit3,
  Trash2,
  Check,
  AlertCircle,
  Globe,
  Layers,

  Download,
  X,
  PictureInPicture2,
  SlidersHorizontal,
} from 'lucide-react';

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function isSamePageUrl(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const hostA = ua.hostname.toLowerCase().replace(/^www\./, '');
    const hostB = ub.hostname.toLowerCase().replace(/^www\./, '');
    const pathA = ua.pathname.replace(/\/+$/, '') || '/';
    const pathB = ub.pathname.replace(/\/+$/, '') || '/';
    return hostA === hostB && pathA === pathB && ua.search === ub.search;
  } catch {
    return a.trim().replace(/\/+$/, '') === b.trim().replace(/\/+$/, '');
  }
}

export default function EmbedWatchPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { isAuthenticated, isLoading, suspendFrames, isPrivacyActive } = useAuth();

  const [embed, setEmbed] = useState<IEmbedVideo | null>(() => {
    const cached = getEmbedVideosCache();
    return cached?.find((v) => v._id === id) || null;
  });
  const [recommendations, setRecommendations] = useState<IEmbedVideo[]>([]);
  const [loading, setLoading] = useState<boolean>(() => !embed);
  const [error, setError] = useState('');

  // Player modes
  const [selectedMode, setActiveMode] = useState<'preview' | 'embed'>();
  const [attempt, setAttempt] = useState(0);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [referrerMode, setReferrerMode] = useState<'no-referrer' | 'strict-origin-when-cross-origin'>('no-referrer');
  const [forceHls, setForceHls] = useState(false);
  const [strictSandbox, setStrictSandbox] = useState(false);
  const [embedReferrerMode, setEmbedReferrerMode] = useState<'no-referrer' | 'strict-origin'>('strict-origin');
  const [embedTimedOut, setEmbedTimedOut] = useState(false);
  const [isAutoRefreshing, setIsAutoRefreshing] = useState(false);
  const autoFallbackIdRef = useRef<string | null>(null);
  const autoRefreshIdRef = useRef<string | null>(null);
  const currentIdRef = useRef<string | undefined>(id);
  currentIdRef.current = id;
  const resumeTimeRef = useRef<number>(0);
  const sources = useMemo(
    () => previewSources(embed),
    [embed?.directMediaUrl, embed?.sourceUrl, embed?.embedUrl]
  );
  const effectiveDirectStream = sources[sourceIndex] || sources[0] || '';
  const hasSeparateEmbedUrl = Boolean(embed?.embedUrl && !isSamePageUrl(embed?.embedUrl, embed?.sourceUrl));
  // Prefer Direct Preview whenever a direct/hybrid stream exists (except official iframe-only providers like Drive/YouTube).
  const isOfficialSource = officialFrame(embed?.sourceUrl || '');
  const defaultMode = effectiveDirectStream && !isOfficialSource ? 'preview' : 'embed';
  const activeMode = effectiveDirectStream ? selectedMode || defaultMode : 'embed';
  const previewReady = !loading && !isLoading && isAuthenticated && !error && activeMode === 'preview';

  const [embedLoaded, setEmbedLoaded] = useState(false);
  const [embedKey, setEmbedKey] = useState(0);

  // Direct preview player state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const embedContainerRef = useRef<HTMLDivElement | null>(null);

  const hlsRef = useRef<Hls | null>(null);
  const thumbnailFileInputRef = useRef<HTMLInputElement | null>(null);
  const viewing = useViewing(videoRef, 'embed', embed?._id || '', previewReady, 0, attempt);
  const [allowedFrame, setAllowedFrame] = useState('');
  const downloadAbortRef = useRef<AbortController | null>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const swipe = useFullscreenSwipes(videoRef, isFullscreen, setVolume, setIsMuted);
  const [previewError, setPreviewError] = useState('');
  const [showControls, setShowControls] = useState(true);
  const [hoverSeekInfo, setHoverSeekInfo] = useState<{ time: number; pct: number } | null>(null);
  const [skipFlash, setSkipFlash] = useState<string | null>(null);
  const [hlsLevels, setHlsLevels] = useState<{ index: number; label: string }[]>([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);
  const compact = useCompactPlayer();
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);

  // Client download state (zero server streaming)
  const [downloadProgress, setDownloadProgress] = useState<ClientDownloadProgress | null>(null);
  const [isDownloadingClient, setIsDownloadingClient] = useState(false);
  const [downloadCorsFallbackUrl, setDownloadCorsFallbackUrl] = useState<string | null>(null);

  // Metadata / Thumbnail UI state
  const [toastMsg, setToastMsg] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSnapping, setIsSnapping] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editEmbedUrl, setEditEmbedUrl] = useState('');
  const [editDirectUrl, setEditDirectUrl] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3800);
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  const loadEmbed = useCallback(async () => {
    if (!id) return;
    setError('');
    try {
      const [detailsRes, listRes] = await Promise.all([
        api.getEmbedDetails(id).catch(() => null),
        api.listEmbeds({ limit: 50 }).catch(() => null),
      ]);

      const found = detailsRes?.embed || listRes?.embeds?.find((v) => v._id === id) || null;
      if (!found) {
        setError('Embedded video not found.');
        return;
      }
      setEmbed(found);
      updateSingleEmbedInCache(found);

      setDownloadCorsFallbackUrl(null);

      if (listRes?.embeds) {
        const others = listRes.embeds.filter((v) => v._id !== found._id);
        setRecommendations(others);
      }

    } catch (err: any) {
      setError(err?.message || 'Could not load embedded video.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    autoFallbackIdRef.current = null;
    autoRefreshIdRef.current = null;
    resumeTimeRef.current = 0;
    setIsAutoRefreshing(false);
    setActiveMode(undefined);
    setSourceIndex(0);
    setReferrerMode('no-referrer');
    setEmbedReferrerMode('strict-origin');
    setForceHls(false);
    setEmbedTimedOut(false);
    setPreviewError('');
    setAttempt(0);
  }, [id]);

  useEffect(() => {
    if (isAuthenticated) {
      loadEmbed();
    }
  }, [isAuthenticated, loadEmbed]);

  const embedTargetUrl = embed?.embedUrl && (hasSeparateEmbedUrl || officialFrame(embed.embedUrl))
    ? embed.embedUrl : embed?.sourceUrl || '';

  const frameKey = JSON.stringify([id, embedTargetUrl]);
  const frameAllowed = !suspendFrames && !isPrivacyActive && allowedFrame === frameKey;
  const frameHost = (() => {
    try { return new URL(embedTargetUrl).hostname; }
    catch { return 'the external provider'; }
  })();

  const isCrossOriginEmbed = useMemo(() => {
    if (!embedTargetUrl || typeof window === 'undefined') return true;
    try {
      return new URL(embedTargetUrl).origin !== window.location.origin;
    } catch {
      return true;
    }
  }, [embedTargetUrl]);

  const isMixedContentEmbed = useMemo(() => {
    if (!embedTargetUrl || typeof window === 'undefined') return false;
    return window.location.protocol === 'https:' && embedTargetUrl.toLowerCase().startsWith('http://');
  }, [embedTargetUrl]);

  const isMixedContentDirect = useMemo(() => {
    if (!effectiveDirectStream || typeof window === 'undefined') return false;
    return window.location.protocol === 'https:' && effectiveDirectStream.toLowerCase().startsWith('http://');
  }, [effectiveDirectStream]);

  const retryPreview = useCallback(() => {
    setPreviewError('');
    setSourceIndex(0);
    setReferrerMode('no-referrer');
    setForceHls(false);
    setAttempt((n) => n + 1);
  }, []);

  const handleDirectSourceFailure = useCallback((timeoutMsg?: string) => {
    const curTime = videoRef.current?.currentTime || 0;
    if (curTime > 1 && Number.isFinite(curTime)) {
      resumeTimeRef.current = curTime;
    }

    const isDriveCandidate = (() => {
      try {
        const host = new URL(effectiveDirectStream).hostname.toLowerCase();
        return host === 'drive.google.com' || host === 'drive.usercontent.google.com';
      } catch {
        return false;
      }
    })();

    // 1. If a non-Drive direct URL failed under no-referrer, retry once with standard referrer policy
    if (!isDriveCandidate && !forceHls && referrerMode === 'no-referrer') {
      setReferrerMode('strict-origin-when-cross-origin');
      setAttempt((n) => n + 1);
      return;
    }

    // 2. If an extension-less non-Drive URL failed natively, try HLS.js once in case it's a playlist manifest
    const looksLikeExplicitHlsOrTs = /\.(?:m3u8|m2?ts|mts|flv)(?:[?#]|$)/i.test(effectiveDirectStream);
    if (!isDriveCandidate && !forceHls && !looksLikeExplicitHlsOrTs && Hls.isSupported()) {
      setForceHls(true);
      setReferrerMode('no-referrer');
      setAttempt((n) => n + 1);
      return;
    }

    // 3. Advance to the next candidate URL if available
    if (sources[sourceIndex + 1]) {
      setSourceIndex((idx) => idx + 1);
      setReferrerMode('no-referrer');
      setForceHls(false);
      setAttempt((n) => n + 1);
      return;
    }

    setIsPlaying(false);

    // 4. Before giving up on Direct Preview, auto-refresh metadata ONCE per video in case a signed stream URL expired
    if (
      embed?._id &&
      !isOfficialSource &&
      autoRefreshIdRef.current !== id
    ) {
      const reqId = id;
      const reqEmbedId = embed._id;
      const prevDirect = embed.directMediaUrl || '';
      const fallbackTarget = embedTargetUrl;
      autoRefreshIdRef.current = reqId;
      setIsAutoRefreshing(true);
      setIsBuffering(true);
      setPreviewError('');

      api.refreshEmbedMetadata(reqEmbedId)
        .then((res) => {
          if (currentIdRef.current !== reqId) return;
          const refreshed = res?.success ? res.embed : null;
          if (refreshed) {
            setEmbed(refreshed);
            updateSingleEmbedInCache(refreshed);
          }
          const newDirect = refreshed?.directMediaUrl || '';
          if (newDirect && newDirect !== prevDirect && !officialFrame(refreshed?.sourceUrl || '')) {
            setIsAutoRefreshing(false);
            setSourceIndex(0);
            setReferrerMode('no-referrer');
            setForceHls(false);
            setAttempt((n) => n + 1);
            showToast('Expired stream link refreshed automatically');
            return;
          }
          // No new direct stream available: fall back to Embed Mode cleanly
          setIsAutoRefreshing(false);
          setIsBuffering(false);
          const nextHasSeparate = Boolean(
            refreshed?.embedUrl && !isSamePageUrl(refreshed.embedUrl, refreshed.sourceUrl)
          );
          const nextTarget =
            refreshed?.embedUrl && (nextHasSeparate || officialFrame(refreshed.embedUrl))
              ? refreshed.embedUrl
              : refreshed?.sourceUrl || fallbackTarget;
          if (nextTarget) {
            autoFallbackIdRef.current = reqId;
            setPreviewError('');
            setAllowedFrame(JSON.stringify([reqEmbedId, nextTarget]));
            setEmbedLoaded(false);
            setEmbedTimedOut(false);
            setActiveMode('embed');
            showToast('Direct preview unavailable — switched to Embed Mode');
          } else {
            setPreviewError(
              timeoutMsg || 'This browser cannot play the direct stream. Refresh the link or try the provider player.'
            );
          }
        })
        .catch(() => {
          if (currentIdRef.current !== reqId) return;
          setIsAutoRefreshing(false);
          setIsBuffering(false);
          if (fallbackTarget && autoFallbackIdRef.current !== reqId) {
            autoFallbackIdRef.current = reqId;
            setPreviewError('');
            setAllowedFrame(JSON.stringify([reqEmbedId, fallbackTarget]));
            setEmbedLoaded(false);
            setEmbedTimedOut(false);
            setActiveMode('embed');
            showToast('Direct preview unavailable — switched to Embed Mode');
          } else {
            setPreviewError(
              timeoutMsg || 'This browser cannot play the direct stream. Refresh the link or try the provider player.'
            );
          }
        });
      return;
    }

    setIsBuffering(false);

    // 5. Exhausted all direct candidates & auto-refresh: automatically fall back to Embed Mode once per video
    if (embedTargetUrl && autoFallbackIdRef.current !== id) {
      autoFallbackIdRef.current = id;
      setPreviewError('');
      setAllowedFrame(frameKey);
      setEmbedLoaded(false);
      setEmbedTimedOut(false);
      setActiveMode('embed');
      showToast('Direct preview unavailable — switched to Embed Mode');
      return;
    }
    setPreviewError(
      timeoutMsg || 'This browser cannot play the direct stream. Refresh the link or try the provider player.'
    );
  }, [embed, isOfficialSource, effectiveDirectStream, forceHls, referrerMode, sources, sourceIndex, embedTargetUrl, id, frameKey, showToast]);

  // Keep failure handler in a ref so stream-attach and timeout effects NEVER restart playback on unrelated renders!
  const failDirectRef = useRef(handleDirectSourceFailure);
  failDirectRef.current = handleDirectSourceFailure;

  useEffect(() => {
    setEmbedLoaded(false);
    setEmbedTimedOut(false);
  }, [embedTargetUrl, activeMode, embedKey]);

  // Dismiss stuck iframe loading spinner after 7s so recovery actions are always visible
  useEffect(() => {
    if (activeMode !== 'embed' || !frameAllowed || embedLoaded) return;
    const timer = window.setTimeout(() => {
      setEmbedTimedOut(true);
    }, 7000);
    return () => window.clearTimeout(timer);
  }, [activeMode, frameAllowed, embedLoaded, embedKey, embedTargetUrl]);

  // Auto-retry when returning online after a network drop
  useEffect(() => {
    const onOnline = () => {
      if (activeMode === 'preview' && previewError) {
        retryPreview();
      } else if (activeMode === 'embed' && embedTimedOut) {
        setEmbedLoaded(false);
        setEmbedTimedOut(false);
        setEmbedKey((k) => k + 1);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [activeMode, previewError, embedTimedOut, retryPreview]);

  useEffect(() => {
    const el = videoRef.current;
    if (!previewReady || !el || !isBuffering || previewError) return;
    const timer = window.setTimeout(() => {
      if (el === videoRef.current && el.readyState === 0 && el.networkState === el.NETWORK_LOADING) {
        failDirectRef.current('The stream is taking too long to respond. Retry or refresh the link.');
      }
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [previewReady, effectiveDirectStream, attempt, isBuffering, previewError]);

  // Wire direct preview <video> / HLS engine (only re-runs when the actual source/attempt changes!)
  useEffect(() => {
    let cancelled = false;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const videoEl = videoRef.current;
    if (!videoEl || !previewReady || !effectiveDirectStream) return;

    videoEl.setAttribute('referrerpolicy', referrerMode);
    const targetSrc = effectiveDirectStream;
    setIsPlaying(false);
    setDuration(0);
    setCurrentTime(0);
    let transport: { destroy: () => void } | undefined;
    setPreviewError('');
    setIsBuffering(true);
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    setShowQualityMenu(false);
    setBufferedPercent(0);

    const attachHls = (srcToLoad: string) => {
      if (Hls.isSupported()) {
        const canRecover = recoveryBudget();
        const hls = new Hls({
          enableWorker: true,
          backBufferLength: 45,
          lowLatencyMode: false,
          manifestLoadingTimeOut: 10000,
          levelLoadingTimeOut: 10000,
          fragLoadingTimeOut: 15000,
        });
        hlsRef.current = hls;
        hls.loadSource(srcToLoad);
        hls.attachMedia(videoEl);
        hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
          if (cancelled) return;
          setIsBuffering(false);
          if (Array.isArray(data?.levels) && data.levels.length > 1) {
            const seen = new Set<string>();
            const levels = data.levels
              .map((lvl, idx) => {
                const label = lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`;
                return { index: idx, height: lvl.height || 0, label };
              })
              .sort((a, b) => b.height - a.height)
              .filter((item) => {
                if (seen.has(item.label)) return false;
                seen.add(item.label);
                return true;
              })
              .map(({ index, label }) => ({ index, label }));
            setHlsLevels(levels);
          }
          if (resumeTimeRef.current > 1) {
            const seekTargetSec = resumeTimeRef.current;
            resumeTimeRef.current = 0;
            try { videoEl.currentTime = seekTargetSec; } catch {}
          }
          videoEl.play().catch(() => {
            if (!cancelled) setIsBuffering(false);
          });
        });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (cancelled || !data.fatal || hlsRef.current !== hls) return;
          if (canRecover()) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) return hls.startLoad();
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
          }
          hls.destroy();
          hlsRef.current = null;
          failDirectRef.current();
        });
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = srcToLoad;
        videoEl.load();
      } else {
        failDirectRef.current();
      }
    };

    const isHlsUrl = forceHls
      || /\.m3u8([?#]|$)/i.test(targetSrc)
      || /[?&](?:format|type|ext)=m3u8(?:&|$)/i.test(targetSrc)
      || /\/m3u8\//i.test(targetSrc);

    if (isHlsUrl) {
      attachHls(targetSrc);
    } else if (/\.(?:m2?ts|mts|flv)(?:[?#]|$)/i.test(targetSrc)) {
      // Only load the transport-stream decoder for files that need it.
      import('mpegts.js').then((module) => {
        const mpegts = module.default;
        if (cancelled) return;
        if (!mpegts.isSupported()) return failDirectRef.current();
        const player = mpegts.createPlayer({
          type: /\.flv(?:[?#]|$)/i.test(targetSrc) ? 'flv' : 'mpegts',
          url: targetSrc, isLive: false,
        }, { autoCleanupSourceBuffer: true });
        transport = player;
        player.on(mpegts.Events.ERROR, () => { if (!cancelled) failDirectRef.current(); });
        player.attachMediaElement(videoEl);
        player.load();
      }).catch(() => { if (!cancelled) failDirectRef.current(); });
    } else {
      videoEl.src = targetSrc;
      videoEl.load();
    }

    return () => {
      cancelled = true;
      transport?.destroy();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [
    previewReady,
    attempt,
    effectiveDirectStream,
    forceHls,
    referrerMode,
  ]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    setPipSupported(typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled));
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const revealControls = useCallback(
    (playingOverride?: boolean) => {
      setShowControls(true);
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
      const playingNow = typeof playingOverride === 'boolean' ? playingOverride : isPlaying;
      if (playingNow && !showQualityMenu) {
        controlsTimerRef.current = setTimeout(() => {
          setShowControls(false);
        }, 2500);
      }
    },
    [isPlaying, showQualityMenu]
  );

  useEffect(() => {
    if (!isPlaying || showQualityMenu || previewError) {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
      setShowControls(true);
    } else {
      revealControls(true);
    }
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [isPlaying, showQualityMenu, previewError, revealControls]);

  const triggerSkipFlash = useCallback((label: string) => {
    setSkipFlash(label);
    if (skipFlashTimerRef.current) clearTimeout(skipFlashTimerRef.current);
    skipFlashTimerRef.current = setTimeout(() => setSkipFlash(null), 650);
  }, []);

  useEffect(() => {
    if (activeMode !== 'preview') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('button, a, select, [role=slider]'))) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const v = videoRef.current;
      if (!v) return;
      revealControls();
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (v.paused) v.play().catch(() => {});
        else v.pause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 5);
        triggerSkipFlash('-5s');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || 0, v.currentTime + 5);
        triggerSkipFlash('+5s');
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 10);
        triggerSkipFlash('-10s');
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || 0, v.currentTime + 10);
        triggerSkipFlash('+10s');
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        v.muted = !v.muted;
        setIsMuted(v.muted);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          containerRef.current?.requestFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMode, revealControls, triggerSkipFlash]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    revealControls();
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const skipSeconds = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    revealControls();
    const target = Math.max(0, Math.min(v.duration || duration || 0, v.currentTime + delta));
    v.currentTime = target;
    setCurrentTime(target);

  };

  const updateSeekFromClientX = (clientX: number, commitSeek: boolean) => {
    const bar = seekBarRef.current;
    if (!bar || !Number.isFinite(duration) || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const target = pct * duration;
    setHoverSeekInfo({ time: target, pct: pct * 100 });
    if (commitSeek) {
      if (videoRef.current) videoRef.current.currentTime = target;
      setCurrentTime(target);
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const cycleSpeed = () => {
    const speeds = [0.75, 1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.length];
    setPlaybackSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const handleSelectHlsLevel = (levelIndex: number) => {
    setSelectedHlsLevel(levelIndex);
    setShowQualityMenu(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
  };

  const togglePictureInPicture = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {}
  };

  const toggleFullscreen = () => {
    const targetEl = activeMode === 'preview' ? containerRef.current : embedContainerRef.current;
    if (!targetEl) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      if (targetEl.requestFullscreen) targetEl.requestFullscreen().catch(() => {});
      else (videoRef.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
    }
  };

  // Pure Client-Side Download Handler (zero server involvement for file streaming)
  const handleClientDownload = async () => {
    if (!embed) return;
    const targetUrl = effectiveDirectStream;
    if (!targetUrl) {
      showToast('No direct file is available. Open the original provider for download options.');
      return;
    }

    if (isDownloadingClient) {
      downloadAbortRef.current?.abort();
      setIsDownloadingClient(false);
      setDownloadProgress(null);
      return;
    }

    setDownloadCorsFallbackUrl(null);
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setIsDownloadingClient(true);

    try {
      const res = await downloadVideoOnClient({
        url: targetUrl,
        title: embed.title,
        signal: controller.signal,
        onProgress: (p) => setDownloadProgress(p),
      });
      showToast(`Downloaded "${res.filename}" directly in browser!`);
      setTimeout(() => setDownloadProgress(null), 3500);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        showToast('Download canceled');
        setDownloadProgress(null);
      } else if (err instanceof ClientDownloadCorsError) {
        setDownloadProgress(null);
        setDownloadCorsFallbackUrl(targetUrl);
        showToast('CDN blocked browser JS fetch — use the Direct CDN Save link below to download on client.');
      } else {
        setDownloadProgress(null);
        showToast(err?.message || 'Client download failed');
      }
    } finally {
      setIsDownloadingClient(false);
      downloadAbortRef.current = null;
    }
  };

  const saveThumbnailBlob = async (blob: Blob, blurhash?: string) => {
    if (!embed) return;
    const initRes = await api.initiateEmbedThumbnailUpload({
      filename: `${embed._id.slice(0, 12)}_thumb.webp`,
      mimeType: blob.type || 'image/webp',
      embedId: embed._id,
    });
    if (!initRes?.uploadUrl || !initRes?.storageKey) {
      throw new Error('Failed to initialize thumbnail upload');
    }
    const up = await fetch(initRes.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'image/webp' },
      body: blob,
    });
    if (!up.ok) throw new Error('Thumbnail upload failed');
    const attach = await api.attachEmbedThumbnail(embed._id, {
      thumbnailKey: initRes.storageKey,
      blurhash,
      storageAccount: initRes.storageAccount || 'account2',
    });
    if (attach?.embed) {
      setEmbed(attach.embed);
      updateSingleEmbedInCache(attach.embed);
      showToast('Thumbnail saved!');
    }
  };

  const handleSnapFrame = async () => {
    if (!embed) return;
    setIsSnapping(true);
    try {
      let canvas: HTMLCanvasElement | null = null;
      if (activeMode === 'preview' && videoRef.current && videoRef.current.readyState >= 2) {
        const v = videoRef.current;
        const c = document.createElement('canvas');
        c.width = v.videoWidth || 640;
        c.height = v.videoHeight || 360;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          canvas = c;
        }
      }
      if (!canvas && effectiveDirectStream) {

        canvas = await extractRealVideoFrameCanvas(effectiveDirectStream, currentTime > 0 ? currentTime : 3);
      }
      if (!canvas) {
        showToast('Frame capture requires a direct stream preview; try Upload Thumb or Refresh Details.');
        return;
      }
      const [blob, blurhash] = await Promise.all([
        canvasToWebP(canvas, 0.85),
        generateBlurhashFromCanvas(canvas).catch(() => undefined),
      ]);
      await saveThumbnailBlob(blob, blurhash);
    } catch {
      showToast('Cross-origin frame capture blocked; upload a custom thumbnail image instead.');
    } finally {
      setIsSnapping(false);
    }
  };

  const handleUploadCustomThumb = async (file: File) => {
    setIsSnapping(true);
    try {
      await saveThumbnailBlob(file);
    } catch (err: any) {
      showToast(err?.message || 'Failed to upload thumbnail');
    } finally {
      setIsSnapping(false);
    }
  };

  const handleRefreshMetadata = async () => {
    if (!embed) return;
    const prevDirectUrl = embed.directMediaUrl || '';
    const prevEmbedUrl = embed.embedUrl || '';
    setIsRefreshing(true);
    try {
      const res = await api.refreshEmbedMetadata(embed._id);
      if (res?.success && res.embed) {
        const refreshed = res.embed;
        const nextHasSeparateEmbed = Boolean(
          refreshed.embedUrl && !isSamePageUrl(refreshed.embedUrl, refreshed.sourceUrl)
        );
        const nextEmbedTarget =
          refreshed.embedUrl && (nextHasSeparateEmbed || officialFrame(refreshed.embedUrl))
            ? refreshed.embedUrl
            : refreshed.sourceUrl || '';
        const nextFrameKey = JSON.stringify([refreshed._id, nextEmbedTarget]);

        setEmbed(refreshed);
        updateSingleEmbedInCache(refreshed);
        autoFallbackIdRef.current = null;
        autoRefreshIdRef.current = id;
        setIsAutoRefreshing(false);
        setAllowedFrame(nextFrameKey);
        setEmbedLoaded(false);
        setEmbedTimedOut(false);
        setEmbedKey((k) => k + 1);

        const gotNewDirect = Boolean(
          refreshed.directMediaUrl &&
            refreshed.directMediaUrl !== prevDirectUrl &&
            !officialFrame(refreshed.sourceUrl || '')
        );
        const gotNewEmbed = Boolean(refreshed.embedUrl && refreshed.embedUrl !== prevEmbedUrl);

        if (gotNewDirect) {
          retryPreview();
          setActiveMode('preview');
          showToast('Fresh stream link found — trying Direct Preview');
        } else if (activeMode === 'preview') {
          retryPreview();
          showToast(
            refreshed.directMediaUrl
              ? 'Stream link refreshed — retrying Direct Preview'
              : 'No direct stream found — refreshed Embed Mode'
          );
        } else {
          showToast(
            gotNewEmbed
              ? 'Embed player link refreshed and reloaded'
              : 'Embed player reloaded (same link returned by provider)'
          );
        }
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to refresh metadata');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!embed) return;
    const next = !embed.favorite;
    setEmbed({ ...embed, favorite: next });
    try {
      const res = await api.updateEmbedMetadata(embed._id, { favorite: next });
      if (res?.embed) {
        setEmbed(res.embed);
        updateSingleEmbedInCache(res.embed);
      }
    } catch {
      setEmbed({ ...embed, favorite: !next });
    }
  };

  const handleOpenEdit = () => {
    if (!embed) return;
    setEditTitle(embed.title || '');
    setEditTags((embed.tags || []).join(', '));
    setEditNotes(embed.notes || '');
    setEditEmbedUrl(embed.embedUrl || '');
    setEditDirectUrl(embed.directMediaUrl || '');
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!embed) return;
    setIsSavingEdit(true);
    try {
      const res = await api.updateEmbedMetadata(embed._id, {
        title: editTitle.trim(),
        tags: editTags.split(',').map((t) => t.trim()).filter(Boolean),
        notes: editNotes,
        embedUrl: editEmbedUrl.trim(),
        directMediaUrl: editDirectUrl.trim(),
      });
      if (res?.success && res.embed) {
        setEmbed(res.embed);
        updateSingleEmbedInCache(res.embed);

        if (previewError) retryPreview();
        setShowEditModal(false);
        showToast('Embed details saved');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to save changes');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!embed) return;
    try {
      await api.deleteEmbed(embed._id);
      removeEmbedFromCache(embed._id);
      router.push('/embeds');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete');
    }
  };

  if (isLoading || !isAuthenticated || loading) {
    return (
      <div className="min-h-screen bg-[#090A0F] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (error || !embed) {
    return (
      <div className="min-h-screen bg-[#090A0F] text-[#F4F5F8] flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#131620] border border-white/[0.08] rounded-2xl p-8 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
            <h2 className="text-base font-bold text-white">{error || 'Embed not found'}</h2>
            <Link
              href="/embeds"
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Embed Videos</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const hasDirectPreview = Boolean(effectiveDirectStream);
  const officialIframe = officialFrame(embedTargetUrl);
  const activeEmbedIframeSrc = embedTargetUrl;

  return (
    <div className="min-h-screen flex flex-col bg-[#090A0F] text-[#F4F5F8]">
      <Navbar />

      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 p-3.5 bg-[#191D29] border border-indigo-500/40 text-indigo-200 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold animate-fade-in max-w-sm">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Edit Embed Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131620] border border-white/[0.1] max-w-lg w-full rounded-2xl p-6 shadow-2xl text-slate-100">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/[0.07]">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-indigo-400" />
                <span>Edit Embed Details</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090A0F] border border-white/[0.1] rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Tags (comma-separated)</label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090A0F] border border-white/[0.1] rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Embed Iframe URL</label>
                <input
                  type="url"
                  value={editEmbedUrl}
                  onChange={(e) => setEditEmbedUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090A0F] border border-white/[0.1] rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Direct Stream Preview URL</label>
                <input
                  type="url"
                  value={editDirectUrl}
                  onChange={(e) => setEditDirectUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090A0F] border border-white/[0.1] rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090A0F] border border-white/[0.1] rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400 resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-3.5 py-2 bg-[#191D29] text-slate-300 text-xs font-medium rounded-lg border border-white/[0.08] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {isSavingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
        {/* Top Breadcrumb + Mode Switcher + Dedicated Original Link */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/embeds"
            prefetch
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300 hover:text-white bg-[#131620] hover:bg-[#191D29] border border-white/[0.08] px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Embed Videos</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch between Direct Preview & Embed Mode (Embed Mode is always available as fallback) */}
            <div className="flex items-center p-0.5 bg-[#131620] border border-white/[0.08] rounded-lg text-xs">
              {hasDirectPreview && (
                <button
                  type="button"
                  onClick={() => {

                    if (previewError) retryPreview();
                    setActiveMode('preview');
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeMode === 'preview' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Direct Preview</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAllowedFrame(frameKey);
                  setActiveMode('embed');
                  setEmbedLoaded(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMode === 'embed' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Tv className="w-3.5 h-3.5" />
                <span>Embed Mode</span>
              </button>
            </div>

            {/* Dedicated Original Source link — only opens when user explicitly clicks this button */}
            <a
              href={embed.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#131620] hover:bg-[#191D29] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
              title="Open original page in a new tab"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Original Source</span>
            </a>
          </div>
        </div>

        {/* Player Stage */}
        {activeMode === 'embed' ? (
          <div
            ref={embedContainerRef}
            className={
              isFullscreen
                ? 'w-screen h-screen bg-black flex flex-col overflow-hidden select-none'
                : 'w-full bg-black rounded-xl overflow-hidden border border-white/[0.08] shadow-2xl flex flex-col select-none'
            }
          >
            {/* Bounded Iframe Viewport */}
            <div
              className={
                isFullscreen
                  ? 'relative flex-1 w-full min-h-0 overflow-hidden bg-black'
                  : 'relative w-full aspect-video max-h-[75vh] overflow-hidden bg-black'
              }
            >
              {!frameAllowed ? (
                <div className={styles.gate}>
                  <p>Loading this player may share your IP address with {frameHost}.</p>
                  <button type="button" onClick={() => setAllowedFrame(frameKey)}>Load external player</button>
                </div>
              ) : <>
              {!embedLoaded && !embedTimedOut && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#090A0F]/95 gap-3 pointer-events-none">
                  <div className="w-9 h-9 border-2 border-white/20 border-t-indigo-400 rounded-full animate-spin" />
                  <span className="text-xs font-medium text-slate-300">
                    Loading {embed.platform} player…
                  </span>
                </div>
              )}

              {!embedLoaded && embedTimedOut && (
                <div className="absolute top-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#131620]/95 border border-amber-500/35 text-[11px] text-amber-200 backdrop-blur-md">
                  <span>
                    {isMixedContentEmbed
                      ? 'Browser blocked this HTTP player inside HTTPS. Try Direct Preview or open the original source.'
                      : 'This player is slow to load or blocks embedding. Try Compat/Strict mode, reload, or open on provider.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEmbedTimedOut(false)}
                    className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Dismiss notice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <iframe
                key={`${embed._id}-${embedKey}-${strictSandbox ? 'strict' : 'compat'}-${embedReferrerMode}`}
                src={activeEmbedIframeSrc}
                onLoad={() => {
                  setEmbedLoaded(true);
                  setEmbedTimedOut(false);
                }}
                className="absolute inset-0 w-full h-full border-0 block"
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write"
                allowFullScreen
                referrerPolicy={officialIframe ? 'strict-origin' : embedReferrerMode}
                {...(!officialIframe
                  ? {
                      sandbox:
                        !strictSandbox && isCrossOriginEmbed
                          ? 'allow-scripts allow-same-origin allow-forms allow-presentation'
                          : 'allow-scripts allow-forms allow-presentation',
                    }
                  : {})}
                title={embed.title}
              />
              </>}
            </div>

            {/* Integrated Player Control Bar for Embed Mode */}
            <div className="bg-[#0C0E15] border-t border-white/[0.08] px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEmbedLoaded(false);
                    setEmbedTimedOut(false);
                    setEmbedKey((k) => k + 1);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#131620] hover:bg-[#191D29] text-slate-200 border border-white/[0.08] text-[11px] font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3 text-indigo-400" />
                  <span>Reload Embed</span>
                </button>

                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={handleRefreshMetadata}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#131620] hover:bg-[#191D29] text-slate-200 border border-white/[0.08] text-[11px] font-medium cursor-pointer"
                  title="Re-scrape fresh stream & embed links from source"
                >
                  <RefreshCw className={`w-3 h-3 text-emerald-400 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Refreshing…' : 'Re-fetch Stream'}</span>
                </button>

                {!officialIframe && isCrossOriginEmbed && (
                  <button
                    type="button"
                    onClick={() => {
                      setStrictSandbox((s) => !s);
                      setEmbedLoaded(false);
                      setEmbedTimedOut(false);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      strictSandbox
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                        : 'bg-[#131620] hover:bg-[#191D29] border-white/[0.08] text-slate-300'
                    }`}
                    title="Toggle between compatible player mode (allows player storage) and strict isolation"
                  >
                    <span>{strictSandbox ? 'Strict Sandbox' : 'Compat Sandbox'}</span>
                  </button>
                )}

                {!officialIframe && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmbedReferrerMode((m) => (m === 'no-referrer' ? 'strict-origin' : 'no-referrer'));
                      setEmbedLoaded(false);
                      setEmbedTimedOut(false);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      embedReferrerMode === 'no-referrer'
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                        : 'bg-[#131620] hover:bg-[#191D29] border-white/[0.08] text-slate-300'
                    }`}
                    title="Toggle referrer policy (Origin Referer helps players start on Play; switch to No Referrer if a site blocks your origin)"
                  >
                    <span>{embedReferrerMode === 'strict-origin' ? 'Origin Referer' : 'No Referrer'}</span>
                  </button>
                )}

                <a href={embedTargetUrl} rel="noopener noreferrer" target="_blank" className="text-xs text-indigo-300 hover:underline">
                  Open on provider
                </a>
              </div>

              <div className="flex items-center gap-2">
                {hasDirectPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      retryPreview();
                      setActiveMode('preview');
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-300 text-[11px] font-semibold cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Direct Preview Ready</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="p-1.5 rounded-lg bg-[#131620] hover:bg-[#191D29] border border-white/[0.08] text-slate-300 hover:text-white cursor-pointer"
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen embed'}
                >
                  {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Direct Preview Player — Strictly Contained & Centered Within Player Window */
          <div
            ref={containerRef}
            onMouseMove={() => revealControls()}
            onMouseLeave={() => {
              if (isPlaying && !showQualityMenu) setShowControls(false);
            }}
            onTouchStart={() => revealControls()}
            className={`${styles.stage} ${
              isFullscreen
                ? 'relative w-screen h-screen bg-black overflow-hidden select-none'
                : 'relative w-full aspect-video max-h-[75vh] bg-black rounded-xl overflow-hidden border border-white/[0.08] shadow-2xl select-none'
            } ${!showControls && isPlaying ? 'cursor-none' : ''}`}
          >
            <video
              key={`${attempt}-${referrerMode}-${forceHls ? 'hls' : 'std'}`}
              muted={isMuted}
              ref={videoRef}
              poster={
                embed.thumbnailUrl && (/^\/(?![\/\\])/.test(embed.thumbnailUrl) || /^https:\/\//i.test(embed.thumbnailUrl))
                  ? embed.thumbnailUrl
                  : undefined
              }
              playsInline
              preload="metadata"
              {...swipe.events}
              style={swipe.style}
              onClick={e => viewing.click(e, togglePlay, skipSeconds, 10, toggleFullscreen)}
              onLoadedMetadata={() => {
                if (videoRef.current) {
                  videoRef.current.muted = isMuted;
                  videoRef.current.volume = volume;
                  videoRef.current.playbackRate = playbackSpeed;
                  if (resumeTimeRef.current > 1 && Number.isFinite(videoRef.current.duration)) {
                    const target = Math.min(resumeTimeRef.current, Math.max(0, videoRef.current.duration - 0.25));
                    resumeTimeRef.current = 0;
                    try { videoRef.current.currentTime = target; } catch {}
                  }
                  setPreviewError('');
                  setDuration(videoRef.current.duration || 0);
                  setIsBuffering(false);
                }
              }}
              onProgress={() => {
                const v = videoRef.current;
                if (v && v.duration > 0 && v.buffered.length > 0) {
                  const end = v.buffered.end(v.buffered.length - 1);
                  setBufferedPercent(Math.min(100, (end / v.duration) * 100));
                }
              }}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (v) {
                  setCurrentTime(v.currentTime || 0);
                  if (v.duration > 0 && v.buffered.length > 0) {
                    const end = v.buffered.end(v.buffered.length - 1);
                    setBufferedPercent(Math.min(100, (end / v.duration) * 100));
                  }
                }
              }}
              onPlaying={() => {
                setIsPlaying(true);
                setIsBuffering(false);
                setPreviewError('');
                revealControls(true);
              }}
              onPause={() => {
                setIsPlaying(false);
                setShowControls(true);
              }}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onError={event => {
                if (event.currentTarget !== videoRef.current || event.currentTarget.error?.code === 1) return;
                failDirectRef.current();
              }}
              className={`${styles.surface} absolute inset-0 w-full h-full object-contain object-center cursor-pointer block`}
            />

            {/* Skip Flash Feedback Pill */}
            {skipFlash && (
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none px-4 py-2 rounded-xl bg-black/75 border border-white/15 text-white text-sm font-mono font-bold shadow-xl backdrop-blur-md">
                {skipFlash}
              </div>
            )}

            {viewing.overlay}
            {swipe.feedback}
            {/* Centered Play Button Overlay when paused */}
            {!isPlaying && !isBuffering && !previewError && (
              <button
                type="button"
                onClick={togglePlay}
                aria-label="Play video"
                className={`${styles.centerControl} absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 z-10 rounded-full cursor-pointer`}
              >
                <div className="w-16 h-16 rounded-full bg-indigo-500/95 hover:bg-indigo-400 text-white flex items-center justify-center shadow-2xl ring-4 ring-white/15 transition-transform hover:scale-105">
                  <Play className="w-7 h-7 fill-current translate-x-0.5" />
                </div>
              </button>
            )}

            {isBuffering && !previewError && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-black/45 pointer-events-none">
                <div className="w-10 h-10 border-[3px] border-white/20 border-t-indigo-400 rounded-full animate-spin" />
                {isAutoRefreshing && (
                  <span className="text-xs font-medium text-slate-200">
                    Refreshing stream link…
                  </span>
                )}
              </div>
            )}

            {previewError && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/90 p-4 sm:p-6 text-center">
                <div className="max-w-md bg-[#131620] border border-amber-500/30 rounded-2xl p-5 sm:p-6 space-y-3.5 shadow-2xl">
                  <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isMixedContentDirect
                      ? 'This video URL uses HTTP while your app runs on HTTPS, so the browser blocked direct playback.'
                      : previewError}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAllowedFrame(frameKey);
                        setActiveMode('embed');
                        setEmbedLoaded(false);
                      }}
                      className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Switch to Embed Mode
                    </button>
                    <button
                      type="button"
                      onClick={retryPreview}
                      className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold rounded-lg"
                    >
                      Retry Preview
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshMetadata}
                      disabled={isRefreshing}
                      className="px-3.5 py-2 bg-[#191D29] hover:bg-white/[0.08] border border-white/10 text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      {isRefreshing ? 'Refreshing...' : 'Re-fetch Stream'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Production-Grade Controls Bar — auto-hides on idle during playback */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`${styles.panel} absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3.5 sm:px-4 pt-12 pb-3 space-y-2 transition-opacity duration-300 ${
                showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Custom Scrubber with Buffered Range & Hover Time Tooltip */}
              <div
                ref={seekBarRef}
                role="slider"
                aria-label="Seek timeline"
                aria-valuemin={0}
                aria-valuemax={duration || 100}
                aria-valuenow={currentTime}
                tabIndex={0}
                aria-valuetext={formatTime(currentTime) + ' of ' + formatTime(duration)}
                onKeyDown={(e) => {
                  const time = seekTarget(e.key, currentTime, duration);
                  if (time === null || !videoRef.current) return;
                  e.preventDefault();
                  e.stopPropagation();
                  videoRef.current.currentTime = time;
                  setCurrentTime(time);
                  revealControls();
                }}
                onPointerCancel={() => {
                  isScrubbingRef.current = false;
                  setHoverSeekInfo(null);
                }}
                onLostPointerCapture={() => {
                  isScrubbingRef.current = false;
                  setHoverSeekInfo(null);
                }}
                onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0) return;
                  isScrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateSeekFromClientX(e.clientX, false);
                  revealControls();
                }}
                onPointerMove={(e) => {
                  if (e.isPrimary) updateSeekFromClientX(e.clientX, false);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId) && isScrubbingRef.current) {
                    isScrubbingRef.current = false;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                    updateSeekFromClientX(e.clientX, true);
                  }
                }}
                onPointerLeave={(e) => {
                  if (!e.isPrimary || isScrubbingRef.current) return;
                  setHoverSeekInfo(null);
                }}
                className={`${styles.timeline} relative w-full flex items-center cursor-pointer group/seek`}
              >
                {hoverSeekInfo && duration > 0 && (
                  <div
                    className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-[#090A0F]/95 border border-white/15 text-[11px] font-mono text-white tabular-nums pointer-events-none shadow-lg"
                    style={{ left: `${Math.min(96, Math.max(4, hoverSeekInfo.pct))}%` }}
                  >
                    {formatTime(hoverSeekInfo.time)}
                  </div>
                )}
                <div className="relative w-full h-1.5 group-hover/seek:h-2 transition-all bg-white/20 rounded-full overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-white/30 rounded-full transition-all duration-150"
                    style={{ width: `${bufferedPercent}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-indigo-500 rounded-full"
                    style={{ width: `${duration > 0 ? Math.min(100, ((isScrubbingRef.current && hoverSeekInfo ? hoverSeekInfo.time : currentTime) / duration) * 100) : 0}%` }}
                  />
                </div>
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-indigo-400 shadow-md ring-2 ring-white/80 opacity-0 group-hover/seek:opacity-100 transition-opacity pointer-events-none"
                  style={{ left: `${duration > 0 ? Math.min(100, ((isScrubbingRef.current && hoverSeekInfo ? hoverSeekInfo.time : currentTime) / duration) * 100) : 0}%` }}
                />
              </div>

              <div className={styles.row}>
                <div className="flex items-center gap-1 sm:gap-2">
                  <button
                    type="button"
                    data-play="" onClick={togglePlay}
                    className="p-1.5 text-white hover:text-indigo-300 cursor-pointer"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                  </button>
                  <button type="button" data-compact-jump="" onClick={() => skipSeconds(-10)} className="p-1.5 text-slate-300 hover:text-white cursor-pointer" title="Back 10s (J)">
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button type="button" data-compact-jump="" onClick={() => skipSeconds(10)} className="p-1.5 text-slate-300 hover:text-white cursor-pointer" title="Forward 10s (L)">
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-1.5 ml-0.5 sm:ml-1">
                    <button type="button" onClick={toggleMute} className="p-1 text-slate-300 hover:text-white cursor-pointer" aria-label={isMuted ? 'Unmute' : 'Mute'}>
                      {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={handleVolumeChange}
                      className="w-16 hidden sm:block accent-indigo-400 cursor-pointer"
                      aria-label="Volume"
                    />
                  </div>
                  <span data-time="" className="font-mono text-[11px] text-slate-300 tabular-nums ml-1 sm:ml-2">
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 relative">
                  {compact ? (
                    <>
                      {hlsLevels.length > 1 && (
                        <select aria-label="Video quality" className={styles.picker} value={selectedHlsLevel}
                          onChange={event => handleSelectHlsLevel(Number(event.target.value))}>
                          <option value={-1}>Auto</option>
                          {hlsLevels.map(level => <option key={level.index} value={level.index}>{level.label}</option>)}
                        </select>
                      )}
                      <select aria-label="Playback speed" className={styles.picker} value={playbackSpeed}
                        onChange={event => {
                          const speed = Number(event.target.value);
                          setPlaybackSpeed(speed);
                          if (videoRef.current) videoRef.current.playbackRate = speed;
                        }}>
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(speed =>
                          <option key={speed} value={speed}>{speed}x</option>)}
                      </select>
                    </>
                  ) : <>
                  {hlsLevels.length > 1 && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowQualityMenu((q) => !q)}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-mono text-slate-200 cursor-pointer"
                        title="Video quality"
                      >
                        <SlidersHorizontal className="w-3 h-3 text-indigo-300" />
                        <span>
                          {selectedHlsLevel === -1
                            ? 'Auto'
                            : hlsLevels.find((l) => l.index === selectedHlsLevel)?.label || 'HD'}
                        </span>
                      </button>
                      {showQualityMenu && (
                        <div className="absolute right-0 bottom-full mb-2 w-28 bg-[#131620] border border-white/[0.12] rounded-xl py-1 shadow-2xl z-30 text-xs">
                          <button
                            type="button"
                            onClick={() => handleSelectHlsLevel(-1)}
                            className={`w-full px-3 py-1.5 text-left hover:bg-white/[0.08] cursor-pointer ${
                              selectedHlsLevel === -1 ? 'text-indigo-300 font-semibold' : 'text-slate-300'
                            }`}
                          >
                            Auto
                          </button>
                          {hlsLevels.map((lvl) => (
                            <button
                              key={lvl.index}
                              type="button"
                              onClick={() => handleSelectHlsLevel(lvl.index)}
                              className={`w-full px-3 py-1.5 text-left hover:bg-white/[0.08] cursor-pointer ${
                                selectedHlsLevel === lvl.index ? 'text-indigo-300 font-semibold' : 'text-slate-300'
                              }`}
                            >
                              {lvl.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={cycleSpeed}
                    className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-mono text-slate-200 tabular-nums cursor-pointer"
                    title="Playback speed"
                  >
                    {playbackSpeed}x
                  </button>
                  </>}

                  {pipSupported && (
                    <button
                      type="button"
                      data-extra="" onClick={togglePictureInPicture}
                      className="p-1.5 text-slate-300 hover:text-white cursor-pointer hidden sm:inline-flex"
                      title="Picture in Picture"
                      aria-label="Picture in Picture"
                    >
                      <PictureInPicture2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  >
                    {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Helpful Info Strip */}
        {activeMode === 'embed' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#131620] border border-white/[0.06] rounded-xl text-xs text-slate-400">
            <span className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>
                Playing <strong className="text-slate-200 font-medium">{embed.sourceDomain || embed.platform}</strong> inside Vault

              </span>
            </span>
            {hasDirectPreview && (
              <button
                type="button"
                onClick={() => {
                  retryPreview();
                  setActiveMode('preview');
                }}
                className="text-indigo-300 hover:text-indigo-200 font-semibold whitespace-nowrap cursor-pointer"
              >
                Switch to Direct Preview →
              </button>
            )}
          </div>
        )}

        {/* Client Download Progress Banner */}
        {(downloadProgress || downloadCorsFallbackUrl) && (
          <div className="p-3.5 bg-[#131620] border border-emerald-500/30 rounded-xl space-y-2 text-xs">
            {downloadProgress ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-emerald-300 flex items-center gap-2">
                    <Download className="w-4 h-4 animate-bounce" />
                    <span>{downloadProgress.label}</span>
                  </span>
                  {isDownloadingClient && (
                    <button
                      type="button"
                      onClick={handleClientDownload}
                      className="px-2.5 py-1 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 text-[11px] font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
                <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${Math.max(5, downloadProgress.percent)}%` }}
                  />
                </div>
              </>
            ) : downloadCorsFallbackUrl ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-slate-300">
                  Remote CDN restricted JS fetch CORS. Save the raw stream file directly from your browser:
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={downloadCorsFallbackUrl}
                    download={sanitizeDownloadFilename(embed.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Direct CDN Save</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setDownloadCorsFallbackUrl(null)}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Details & Actions Card */}
        <section className="bg-[#131620] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                {embed.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                <span className="text-emerald-300 font-medium">{embed.platform}</span>
                <span aria-hidden="true">·</span>
                <span>{embed.sourceDomain}</span>
                {embed.duration > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatTime(embed.duration)}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono">{embed.playCount || 0} plays</span>
                <span aria-hidden="true">·</span>
                <span>Added {new Date(embed.createdAt).toLocaleDateString()}</span>
              </div>
              {embed.description && (
                <p className="text-xs text-slate-400 leading-relaxed pt-1 max-w-3xl">
                  {embed.description}
                </p>
              )}
              {embed.tags && embed.tags.length > 0 && (
                <div className="text-xs text-slate-400 pt-1">
                  Tags: <span className="text-slate-300">{embed.tags.join(' · ')}</span>
                </div>
              )}
              {embed.notes && (
                <div className="text-xs text-slate-300 pt-1">
                  Notes: <span className="text-slate-400">{embed.notes}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Pure Client-Side Download Button */}
              <button
                type="button"
                onClick={handleClientDownload}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  isDownloadingClient
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : hasDirectPreview
                      ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#191D29] hover:bg-white/[0.08] border-white/[0.08] text-slate-300'
                }`}
                title="Download video directly in your browser (client-side)"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isDownloadingClient ? 'Downloading...' : 'Download'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleFavorite}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  embed.favorite
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-[#191D29] border-white/[0.08] text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${embed.favorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                <span>{embed.favorite ? 'Liked' : 'Like'}</span>
              </button>

              {hasDirectPreview && (
                <button
                  type="button"
                  disabled={isSnapping}
                  onClick={handleSnapFrame}
                  className="flex items-center gap-1.5 px-3 py-2 bg-[#191D29] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <Camera className={`w-3.5 h-3.5 text-indigo-400 ${isSnapping ? 'animate-pulse' : ''}`} />
                  <span>{isSnapping ? 'Capturing...' : 'Snap Frame'}</span>
                </button>
              )}

              <input
                ref={thumbnailFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadCustomThumb(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isSnapping}
                onClick={() => thumbnailFileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#191D29] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-slate-400" />
                <span>Upload Thumb</span>
              </button>

              <button
                type="button"
                disabled={isRefreshing}
                onClick={handleRefreshMetadata}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#191D29] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-indigo-400 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={handleOpenEdit}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#191D29] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-slate-400" />
                <span>Edit</span>
              </button>

              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-[#191D29] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-500/40 text-rose-400 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="px-3 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-2 bg-[#191D29] text-slate-300 text-xs rounded-lg border border-white/[0.08] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Recommended Embeds Shelf */}
        <VideoSuggestions key={embed._id} current={embed} items={recommendations.map(video => ({ video, source: 'embed' as const }))} />
      </main>
    </div>
  );
}
