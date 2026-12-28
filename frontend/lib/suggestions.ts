import { historyKey, HistoryMap, resumable } from './watchHistory';
import type { IDriveVideo, IEmbedVideo, IVideo } from '../types';

export type Media = IVideo | IDriveVideo | IEmbedVideo;
export type Suggestion = { video: Media; source: 'vault' | 'drive' | 'embed' };
export type Filter = 'Related' | 'Continue' | 'Unplayed' | 'Under 10 min' | 'Favorites';

function words(title: string) {
  return new Set((title || '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(
    word => word.length > 1 && !/^(the|and|for|video|mp4|1080p|720p|mkv|webm)$/.test(word)
  ));
}

function episode(title: string) {
  const match = /^(.*?)(?:s(\d+)\s*e|episode|ep|part|lecture|chapter)[ ._-]*(\d+)\b/i.exec(title || '');
  return match && { series: [...words(match[1])].join(' '), season: Number(match[2] || 1), number: Number(match[3]) };
}

export function rankedSuggestions(current: Media, items: Suggestion[], filter: Filter, history: HistoryMap = {}, useHistory = true) {
  const now = episode(current.title);
  const tags = new Set(current.tags?.map(tag => tag.trim().toLowerCase()).filter(Boolean));
  const tokens = words(current.title);
  const seen = new Set<string>();
  return items.flatMap(item => {
    const { video } = item;
    const key = item.source + ':' + ('driveFileId' in video ? video.driveFileId : video._id);
    if (!video._id || video._id === current._id || seen.has(key)) return [];
    if ('driveFileId' in current && 'driveFileId' in video && current.driveFileId === video.driveFileId) return [];
    if ('sourceUrl' in current && 'sourceUrl' in video && current.sourceUrl === video.sourceUrl) return [];
    seen.add(key);
    const saved = useHistory ? history[historyKey(item.source, video._id)] : undefined;
    const position = useHistory ? saved?.position ?? ('lastPosition' in video ? video.lastPosition : 0) : 0;
    const duration = saved?.duration || video.duration || 0;
    const partial = resumable(position, duration);
    const complete = duration > 0 && position > 0 && !partial && position >= duration * .95;
    const played = useHistory && (position > 0 || (video.playCount || 0) > 0 || ('lastPlayedAt' in video && video.lastPlayedAt));
    if (filter === 'Continue' && !partial) return [];
    if (filter === 'Unplayed' && played) return [];
    if (filter === 'Under 10 min' && !(video.duration && video.duration > 0 && video.duration < 600)) return [];
    if (filter === 'Favorites' && !video.favorite) return [];

    const shared = [...new Set((video.tags || []).map(tag => tag.trim().toLowerCase()))].filter(tag => tags.has(tag));
    const matches = [...words(video.title)].filter(word => tokens.has(word));
    const sameFolder = 'folderId' in current && current.folderId && 'folderId' in video && current.folderId === video.folderId;
    const sameSite = 'sourceDomain' in current && 'sourceDomain' in video && current.sourceDomain === video.sourceDomain;
    const next = episode(video.title);
    const sequential = now && next && now.series && now.series === next.series &&
      now.season === next.season && now.number + 1 === next.number;
    const score = (sequential && !complete ? 60 : 0) + (partial ? 3 : 0) - (complete ? 15 : 0) + shared.length * 8 + Math.min(matches.length, 4) * 3 +
      (sameFolder ? 2 : 0) + (sameSite ? 1 : 0) + (video.favorite ? 0.5 : 0);
    const reason = sequential && !complete ? 'Next episode' : partial ? 'Continue watching' : shared.length ? '#' + shared[0] : matches.length ? 'Similar title' :
      sameFolder ? 'Same folder' : sameSite ? 'Same site' : video.favorite ? 'Favorite' : '';
    return [{ ...item, key, score, reason, progress: partial ? 100 * position / duration : 0, updated: saved?.updated || 0 }];
  }).sort((a, b) => (filter === 'Continue' ? b.updated - a.updated : 0) || b.score - a.score || (b.video.createdAt || '').localeCompare(a.video.createdAt || '') || a.key.localeCompare(b.key));
}
