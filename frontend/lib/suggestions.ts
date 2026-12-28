import type { IDriveVideo, IEmbedVideo, IVideo } from '../types';

export type Media = IVideo | IDriveVideo | IEmbedVideo;
export type Suggestion = { video: Media; source: 'vault' | 'drive' | 'embed' };
export type Filter = 'Related' | 'Unplayed' | 'Under 10 min' | 'Favorites';

function words(title: string) {
  return new Set((title || '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(
    word => word.length > 1 && !/^(the|and|for|video|mp4|1080p|720p|mkv|webm)$/.test(word)
  ));
}

export function rankedSuggestions(current: Media, items: Suggestion[], filter: Filter) {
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
    if (filter === 'Unplayed' && ((video.playCount || 0) > 0 || ('lastPlayedAt' in video && video.lastPlayedAt))) return [];
    if (filter === 'Under 10 min' && !(video.duration && video.duration > 0 && video.duration < 600)) return [];
    if (filter === 'Favorites' && !video.favorite) return [];

    const shared = [...new Set((video.tags || []).map(tag => tag.trim().toLowerCase()))].filter(tag => tags.has(tag));
    const matches = [...words(video.title)].filter(word => tokens.has(word));
    const sameFolder = 'folderId' in current && current.folderId && 'folderId' in video && current.folderId === video.folderId;
    const sameSite = 'sourceDomain' in current && 'sourceDomain' in video && current.sourceDomain === video.sourceDomain;
    const score = shared.length * 8 + Math.min(matches.length, 4) * 3 +
      (sameFolder ? 2 : 0) + (sameSite ? 1 : 0) + (video.favorite ? 0.5 : 0);
    const reason = shared.length ? '#' + shared[0] : matches.length ? 'Similar title' :
      sameFolder ? 'Same folder' : sameSite ? 'Same site' : video.favorite ? 'Favorite' : '';
    return [{ ...item, key, score, reason }];
  }).sort((a, b) => b.score - a.score || (b.video.createdAt || '').localeCompare(a.video.createdAt || '') || a.key.localeCompare(b.key));
}
