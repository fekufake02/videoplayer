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
  const url = new URL('https://drive.usercontent.google.com/download');
  url.searchParams.set('id', video.driveFileId);
  url.searchParams.set('export', 'download');
  let supplied: URL | undefined;
  try {
    const link = new URL(direct || '');
    if (link.protocol === 'https:' && !link.username && !link.password) {
      if (!['drive.google.com', 'drive.usercontent.google.com'].includes(link.hostname)) return link.href;
      if (link.searchParams.get('id') === video.driveFileId &&
          (link.pathname === '/uc' || link.pathname === '/download') &&
          link.searchParams.get('export') === 'download') supplied = link;
    }
  } catch { /* Fall back to the stored file ID. */ }
  for (const link of [direct, video.driveViewUrl]) {
    if (!link) continue;
    try {
      const key = new URL(link).searchParams.get('resourcekey');
      if (key) {
        if (supplied && !supplied.searchParams.has('resourcekey')) supplied.searchParams.set('resourcekey', key);
        url.searchParams.set('resourcekey', key);
        break;
      }
    } catch { /* Ignore malformed legacy metadata. */ }
  }
  return supplied?.href || url.href;
}

export function drivePreviewUrl(video: Parameters<typeof driveDownloadUrl>[0]) {
  const url = new URL('https://drive.google.com/file/d/' + encodeURIComponent(video.driveFileId) + '/preview');
  const key = new URL(driveDownloadUrl(video)).searchParams.get('resourcekey');
  if (key) url.searchParams.set('resourcekey', key);
  return url.href;
}

export function driveSources(video: Parameters<typeof driveDownloadUrl>[0]): string[] {
  const primary = new URL(driveDownloadUrl(video));
  if (!['drive.google.com', 'drive.usercontent.google.com'].includes(primary.hostname)) {
    return [primary.href];
  }
  const alternate = new URL(primary.hostname === 'drive.google.com'
    ? 'https://drive.usercontent.google.com/download'
    : 'https://drive.google.com/uc');
  alternate.searchParams.set('id', video.driveFileId);
  alternate.searchParams.set('export', 'download');
  const key = primary.searchParams.get('resourcekey');
  if (key) alternate.searchParams.set('resourcekey', key);
  return [primary.href, alternate.href];
}

// Only for the Drive player. Never persist the browser key in synced records,
// downloads, shared links or the Google preview iframe.
export function nativeDriveSources(video: Parameters<typeof driveSources>[0], browserKey?: string) {
  const downloads = driveSources(video);
  const key = browserKey?.trim();
  if (!key || downloads.length === 1 || !/^[\w-]+$/.test(video.driveFileId)) return downloads;

  // A video element sends Range requests directly to Google. The web download
  // endpoints below can return an HTML interstitial instead of video bytes.
  const media = new URL('https://www.googleapis.com/drive/v3/files/' + video.driveFileId);
  media.searchParams.set('alt', 'media');
  media.searchParams.set('supportsAllDrives', 'true');
  media.searchParams.set('key', key);
  return [media.href, ...downloads];
}

export function previewSources(item: { directMediaUrl?: string; sourceUrl?: string; embedUrl?: string } | null): string[] {
  if (!item) return [];
  const results: string[] = [];
  const add = (candidate: string) => {
    if (candidate && !results.includes(candidate)) results.push(candidate);
  };
  for (const raw of [item.directMediaUrl, item.sourceUrl, item.embedUrl]) {
    if (!raw) continue;
    try {
      const url = new URL(raw);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      if (['drive.google.com', 'drive.usercontent.google.com'].includes(url.hostname)) {
        const id = url.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]+)/)?.[1] || url.searchParams.get('id');
        if (id && /^[\w-]+$/.test(id)) {
          for (const candidate of driveSources({ driveFileId: id, driveStreamUrl: raw, driveViewUrl: raw === item.sourceUrl ? item.embedUrl : item.sourceUrl })) {
            add(candidate);
          }
        }
        continue;
      }
      if (/\.(mp4|m4v|webm|mov|m3u8|m2?ts|mts|flv|ogv|mkv)$/i.test(url.pathname)
        || (raw === item.directMediaUrl && !officialFrame(raw))) add(url.href);
    } catch { /* Try a file URL from older metadata. */ }
  }
  return results;
}
