'use client';

import React, { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { readHistory } from '../lib/watchHistory';
import Link from 'next/link';
import { Film, Play, Shuffle, ChevronDown, ChevronUp } from 'lucide-react';
import { rankedSuggestions, type Filter, type Media, type Suggestion } from '../lib/suggestions';
import styles from './Suggestions.module.css';

const filters: Filter[] = ['Related', 'Continue', 'Unplayed', 'Under 10 min', 'Favorites'];
const paths = { vault: '/watch/', drive: '/drive/watch/', embed: '/embeds/watch/' };
const labels = { vault: 'Vault', drive: 'Drive', embed: 'Embed' };

function durationLabel(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const pad = (v: number) => String(v).padStart(2, '0');
  return (mins >= 60 ? Math.floor(mins / 60) + ':' + pad(mins % 60) : mins) + ':' + pad(Math.floor(seconds % 60));
}

function Artwork({ video, remote, progress, hidden }: { video: Media; remote: boolean; progress: number; hidden: boolean }) {
  const [broken, setBroken] = useState('');
  const url = video.thumbnailUrl;
  const local = url && (/^\/(?![\/\\])/.test(url) || /^(blob:|data:image\/)/.test(url));
  return (
    <div className={styles.art}>
      <Film aria-hidden size={24} />
      {!hidden && url && broken !== url && (local || (remote && /^https:\/\//i.test(url))) && (
        <img src={url} loading="lazy" decoding="async" alt="" referrerPolicy="no-referrer" onError={() => setBroken(url)} />
      )}
      {progress > 0 && <span className={styles.progress} style={{ width: progress + '%' }} />}
      <span className={styles.play}><Play size={18} fill="currentColor" /></span>
      {!!video.duration && video.duration > 0 && <time>{durationLabel(video.duration)}</time>}
    </div>
  );
}

export function VideoSuggestions({ current, items }: { current: Media; items: Suggestion[] }) {
  const [filter, setFilter] = useState<Filter>('Related');
  const [order, setOrder] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [remote, setRemote] = useState(false);
  const [limit, setLimit] = useState(8);
  const { user, settings, isLocked, isPrivacyActive } = useAuth();
  const useProgress = !!settings?.saveWatchHistory && !isLocked && !isPrivacyActive;
  const hidden = !!settings?.blockPlaceholders || isLocked || isPrivacyActive;
  const active = !useProgress && (filter === 'Unplayed' || filter === 'Continue') ? 'Related' : filter;
  const history = useMemo(() => useProgress ? readHistory(user?.id || '') : {}, [useProgress, user?.id, current._id]);
  const ranked = useMemo(() => rankedSuggestions(current, items, active, history, useProgress), [current, items, active, history, useProgress]);
  const byKey = new Map(ranked.map(item => [item.key, item]));
  const results = order.length && active === filter ? order.flatMap(key => byKey.get(key) || []) : ranked;

  function shuffle() {
    const keys = results.map(item => item.key);
    for (let i = keys.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    if (keys.length > 1 && keys[0] === results[0].key) keys.push(keys.shift()!);
    setOrder(keys);
    setLimit(8);
  }

  if (!items.length || (!ranked.length && filter === 'Related')) return null;
  return (
    <section className={styles.shelf} aria-label="Video suggestions">
      <header>
        <h2><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          More to watch {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button></h2>
        {expanded && <button type="button" aria-pressed={order.length > 0} disabled={results.length < 2} onClick={order.length ? () => setOrder([]) : shuffle}><Shuffle size={15} /> {order.length ? 'Restore order' : 'Shuffle'}</button>}
      </header>
      {expanded && <>
        <div className={styles.filters}>
          {filters.filter(option => useProgress || !['Continue', 'Unplayed'].includes(option)).map(option => (
            <button key={option} type="button" aria-pressed={active === option}
              onClick={() => { setFilter(option); setOrder([]); setLimit(8); }}>{option}</button>
          ))}
        </div>
        <div className={styles.grid}>
          {results.slice(0, limit).map(({ video, source, reason, key, progress }) => (
            <Link key={key} prefetch={false} href={paths[source] + encodeURIComponent(video._id)}>
              <Artwork video={video} remote={remote} hidden={hidden} progress={progress} />
              <div className={styles.caption}>
                <strong>{video.title || 'Untitled video'}</strong>
                <small>{labels[source]}{reason && ' · ' + reason}</small>
              </div>
            </Link>
          ))}
        </div>
        <footer>
          <span role="status">{results.length ? Math.min(limit, results.length) + ' of ' + results.length : 'No matches. Try another filter.'}</span>
          {results.length > limit && <button type="button" onClick={() => setLimit(limit + 8)}>Show more</button>}
          {!hidden && <label title="External image hosts can see your IP address">
            <input type="checkbox" checked={remote} onChange={event => setRemote(event.target.checked)} />
            Load external thumbnails
          </label>}
        </footer>
      </>}
    </section>
  );
}
