'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, ListVideo, Cloud, Film, Globe, History, Play, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { clock, historyKey, HistoryMap, Library, readHistory, resumable } from '../lib/watchHistory';
import type { Media } from '../lib/suggestions';
import styles from './LibraryOverview.module.css';

const pages = {
  vault: { name: 'Vault', href: '/', watch: '/watch/', icon: Film },
  drive: { name: 'Drive', href: '/drive', watch: '/drive/watch/', icon: Cloud },
  embed: { name: 'Embeds', href: '/embeds', watch: '/embeds/watch/', icon: Globe },
};

export function LibraryOverview({ source, videos, section = 'home' }: {
  source: Library; videos: Media[]; section?: string;
}) {
  const { user, settings, isLocked, isPrivacyActive } = useAuth();
  const [recent, setRecent] = useState<HistoryMap>({});
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const queueId = React.useId();
  const [index, setIndex] = useState(0);
  const owner = user?.id || '';
  const enabled = !!settings?.saveWatchHistory && !isLocked && !isPrivacyActive;
  useEffect(() => {
    const update = () => setRecent(enabled ? readHistory(owner) : {});
    update();
    window.addEventListener('storage', update);
    window.addEventListener('pageshow', update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener('pageshow', update); };
  }, [owner, enabled]);
  useEffect(() => { setIndex(0); setShowAll(false); setExpanded(false); }, [source, section]);
  const watched = section === 'watched' || (section !== 'continue' && showAll);
  const seen = new Set<string>();
  const rows = enabled ? videos.flatMap(video => {
    if (seen.has(video._id)) return [];
    seen.add(video._id);
    const saved = recent[historyKey(source, video._id)];
    const serverTime = 'lastPlayedAt' in video ? Date.parse(video.lastPlayedAt || '') || 0 : 0;
    const serverNewer = serverTime > (saved?.updated || 0) && 'lastPosition' in video;
    const position = serverNewer ? video.lastPosition : saved?.position ?? ('lastPosition' in video ? video.lastPosition : 0);
    const duration = saved?.duration || video.duration || 0;
    const time = Math.max(serverTime, saved?.updated || 0);
    const resume = resumable(position, duration);
    if (watched ? !time && !position : !resume) return [];
    return [{ video, time, position, duration, resume }];
  }).sort((a,b) => b.time - a.time) : [];
  const active = rows[index] || rows[0];
  const page = pages[source];
  const showTabs = section === 'home' || section === 'vault';
  const compact = showTabs && !watched;
  const open = !compact || expanded;
  return (
    <section className={styles.overview} aria-label="Library overview">
      <div className={styles.bar}>
        <nav aria-label="Video sources">
          {Object.entries(pages).map(([key, { href, icon: Icon, name }]) => (
            <Link key={key} href={href} aria-current={key === source ? 'page' : undefined} prefetch={false}>
              <Icon size={16} /> {name}
            </Link>
          ))}
        </nav>
        {enabled && showTabs && <button type="button" aria-pressed={watched} onClick={() => { setShowAll(!showAll); setIndex(0); }}>
          <History size={16} />{watched ? 'Continue watching' : 'Watch history'}
        </button>}
      </div>
      {active ? <div className={compact ? styles.strip : styles.hero}>
        <div className={styles.feature}>
          <div className={styles.kicker}>{watched ? 'Recently watched' : 'Continue watching'}</div>
          <h2 title={active.video.title}>{active.video.title || 'Untitled video'}</h2>
          {active.duration > 0 && <>
            <progress max={active.duration} value={active.position} aria-label="Playback position" />
            <small>{!compact && `${clock(active.position)} of ${clock(active.duration)} · `}{active.resume ? clock(Math.ceil(active.duration - active.position)) + ' left' : 'Watched'}</small>
          </>}
          <div className={styles.actions}>
            <Link href={page.watch + encodeURIComponent(active.video._id)} prefetch={false}>
              {active.resume && settings?.autoResume !== false ? <Play fill="currentColor" size={16} /> : <RotateCcw size={16} />}
              {active.resume && settings?.autoResume !== false ? 'Resume' : 'Play'}
            </Link>
            {compact && rows.length > 1 && (
              <button type="button" aria-expanded={expanded} aria-controls={queueId}
                aria-label={expanded ? 'Hide continue watching list' : 'Show continue watching list'}
                onClick={() => setExpanded(value => !value)}>
                <ListVideo size={17} />{Math.min(rows.length, 12)}<ChevronDown size={14} />
              </button>
            )}
          </div>
        </div>
        {rows.length > 1 && <div id={queueId} hidden={!open} className={styles.queue}>
          {rows.slice(0, 12).map((row, i) => (
            <button key={row.video._id} type="button" aria-pressed={active === row} onClick={() => setIndex(i)}>
              <span>{String(i+1).padStart(2,'0')}</span><strong>{row.video.title}</strong>
              {row.duration > 0 ? clock(row.position) : <ArrowUpRight size={14}/>}
            </button>
          ))}
        </div>}
      </div> : (watched || section === 'continue') && <p className={styles.empty}>
        {enabled ? 'No matching playback history in this list.' : 'Watch history is off.'}
      </p>}
    </section>
  );
}
