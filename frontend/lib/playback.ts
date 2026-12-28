export function seekTarget(key: string, time: number, duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  switch (key) {
    case 'Home': return 0;
    case 'End': return duration;
    case 'ArrowLeft':
    case 'ArrowDown': return Math.max(0, time - 5);
    case 'ArrowRight':
    case 'ArrowUp': return Math.min(duration, time + 5);
    default: return null;
  }
}

// HLS.js already retries individual requests. Bound additional fatal recovery per instance.
export function recoveryBudget() {
  let attempts = 0;
  let lastFailure = -Infinity;
  return (now = Date.now()) => {
    if (now - lastFailure > 30000) attempts = 0;
    lastFailure = now;
    return ++attempts <= 2;
  };
}

export function officialFrame(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && [
      'youtube.com', 'youtube-nocookie.com', 'youtu.be', 'vimeo.com', 'dailymotion.com',
      'streamable.com', 'loom.com', 'drive.google.com', 'player.twitch.tv', 'tiktok.com',
    ].some(domain => hostname === domain || hostname.endsWith('.' + domain));
  } catch {
    return false;
  }
}

export function driveDownloadUrl(video: { driveFileId: string; driveStreamUrl?: string; driveViewUrl?: string }) {
  const direct = video.driveStreamUrl;
  if (direct && /^https:\/\//i.test(direct)) {
    try {
      if (new URL(direct).hostname !== 'drive.google.com') return direct;
    } catch { /* Use the stored file ID instead. */ }
  }
  const url = new URL('https://drive.usercontent.google.com/download');
  url.searchParams.set('id', video.driveFileId);
  url.searchParams.set('export', 'download');
  for (const link of [direct, video.driveViewUrl]) {
    if (!link) continue;
    try {
      const key = new URL(link).searchParams.get('resourcekey');
      if (key) url.searchParams.set('resourcekey', key);
    } catch { /* Ignore malformed legacy metadata. */ }
  }
  return url.href;
}

export function drivePreviewUrl(video: Parameters<typeof driveDownloadUrl>[0]) {
  const url = new URL('https://drive.google.com/file/d/' + encodeURIComponent(video.driveFileId) + '/preview');
  const key = new URL(driveDownloadUrl(video)).searchParams.get('resourcekey');
  if (key) url.searchParams.set('resourcekey', key);
  return url.href;
}
