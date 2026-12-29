'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Film,
  PlayCircle,
  Clock,
  Sparkles,
  Heart,
  FolderLock,
  Cloud,
  Settings,
  ChevronLeft,
  ChevronRight,
  X,
  FolderHeart,
  ListMusic,
  Tv,
} from 'lucide-react';
import {
  getStoredSidebarCollapsed,
  setStoredSidebarCollapsed,
  getStoredCollections,
  getStoredPlaylists,
} from '../lib/collectionsManager';

export type LibraryNavSection =
  | 'home'
  | 'continue'
  | 'recent'
  | 'watched'
  | 'unwatched'
  | 'favorites'
  | 'collections'
  | 'playlists'
  | 'vault'
  | 'drive'
  | 'embeds'
  | 'settings';

export interface LibrarySidebarCounts {
  all?: number;
  continue?: number;
  recent?: number;
  watched?: number;
  favorites?: number;
  collections?: number;
  playlists?: number;
  drive?: number;
  embeds?: number;
  vault?: number;
}

interface LibrarySidebarProps {
  activeSection?: LibraryNavSection;
  onSelectSection?: (section: LibraryNavSection) => void;
  isMobileDrawerOpen?: boolean;
  onCloseMobileDrawer?: () => void;
  counts?: LibrarySidebarCounts;
}

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  activeSection = 'home',
  onSelectSection,
  isMobileDrawerOpen = false,
  onCloseMobileDrawer,
  counts = {},
}) => {
  const pathname = usePathname();
  const isDrivePage = pathname.startsWith('/drive');
  const isEmbedsPage = pathname.startsWith('/embeds');
  const isSettingsPage = pathname.startsWith('/settings');

  const [collapsed, setCollapsed] = useState(getStoredSidebarCollapsed);
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(null);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);
  const [playlistsCount, setPlaylistsCount] = useState<number>(0);

  const toggleCollapse = () => {
    setTooltip(null);
    setStoredSidebarCollapsed(!collapsed);
    setCollapsed(!collapsed);
  };

  const showLabel = (sidebar: HTMLElement, target: EventTarget | null) => {
    if (!collapsed || !(target instanceof Element)) return;
    const item = target.closest('a[aria-label], button[aria-label]');
    const label = item?.getAttribute('aria-label');
    if (!item || !label) return setTooltip(null);
    const rail = sidebar.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    const top = Math.min(rail.height - 20, Math.max(20, rect.top - rail.top + rect.height / 2));
    setTooltip({ label, top });
  };

  useEffect(() => {
    if (!tooltip) return;
    const dismiss = () => setTooltip(null);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', escape);
    };
  }, [tooltip]);

  // Listen for collection/playlist updates to refresh counts live
  useEffect(() => {
    const syncCounts = () => {
      setCollectionsCount(getStoredCollections().length);
      setPlaylistsCount(getStoredPlaylists().length);
    };
    syncCounts();
    window.addEventListener('vault:collections-updated', syncCounts);
    window.addEventListener('vault:playlists-updated', syncCounts);
    return () => {
      window.removeEventListener('vault:collections-updated', syncCounts);
      window.removeEventListener('vault:playlists-updated', syncCounts);
    };
  }, []);

  // Prevent background scrolling when mobile drawer is open
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isMobileDrawerOpen) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
      }
    };
  }, [isMobileDrawerOpen]);

  // Close mobile drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMobileDrawerOpen) {
        onCloseMobileDrawer?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileDrawerOpen, onCloseMobileDrawer]);

  const navItemClass = (isActive: boolean) =>
    `relative flex items-center gap-3 px-3 h-10 rounded-xl text-sm font-medium transition-colors group cursor-pointer focus-visible:outline-accent ${
      isActive
        ? 'bg-[#272d48] text-[#dbe0ff] font-semibold'
        : 'text-[#A1A6B5] hover:text-[#F4F5FA] hover:bg-[#191D29]'
    }`;

  const renderNavContent = (isCollapsed: boolean) => (
    <div className="flex flex-col h-full min-h-0 justify-between select-none py-0.5">
      <div className="space-y-2.5 min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Main Section */}
        <div className="space-y-0.5">
          {!isCollapsed && (
            <div className="px-3 pb-0.5 text-[10px] font-semibold text-[#73798B] uppercase tracking-wider">
              Library
            </div>
          )}
          <button
            onClick={() => onSelectSection?.('home')}
            className={`w-full ${navItemClass(activeSection === 'home' && !isDrivePage && !isEmbedsPage && !isSettingsPage)}`}
            aria-label="All Videos"
          >
            <Film className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>All Videos</span>
                {counts.all !== undefined && (
                  <span className="text-xs font-mono text-[#73798B] tabular-nums">{counts.all}</span>
                )}
              </div>
            )}
          </button>

          <button
            onClick={() => onSelectSection?.('continue')}
            className={`w-full ${navItemClass(activeSection === 'continue')}`}
            aria-label="Continue Watching"
          >
            <PlayCircle className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Continue Watching</span>
                {counts.continue !== undefined && counts.continue > 0 && (
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 tabular-nums">
                    {counts.continue}
                  </span>
                )}
              </div>
            )}
          </button>

          <button
            onClick={() => onSelectSection?.('recent')}
            className={`w-full ${navItemClass(activeSection === 'recent')}`}
            aria-label="Recently Added"
          >
            <Sparkles className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && <span>Recently Added</span>}
          </button>

          <button
            onClick={() => onSelectSection?.('watched')}
            className={`w-full ${navItemClass(activeSection === 'watched')}`}
            aria-label="Recently Watched"
          >
            <Clock className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && <span>Recently Watched</span>}
          </button>

          <button
            onClick={() => onSelectSection?.('favorites')}
            className={`w-full ${navItemClass(activeSection === 'favorites')}`}
            aria-label="Liked Videos"
          >
            <Heart className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Liked Videos</span>
                {counts.favorites !== undefined && counts.favorites > 0 && (
                  <span className="text-xs font-mono text-[#73798B] tabular-nums">{counts.favorites}</span>
                )}
              </div>
            )}
          </button>
        </div>

        {/* Organization Section */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="px-3.5 pb-1 text-[11px] font-semibold text-[#73798B] uppercase tracking-wider">
              Organization
            </div>
          )}
          <button
            onClick={() => onSelectSection?.('collections')}
            className={`w-full ${navItemClass(activeSection === 'collections')}`}
            aria-label="Collections"
          >
            <FolderHeart className="w-[18px] h-[18px] shrink-0 text-amber-400/90" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Collections</span>
                <span className="text-xs font-mono text-[#73798B] tabular-nums">{collectionsCount}</span>
              </div>
            )}
          </button>

          <button
            onClick={() => onSelectSection?.('playlists')}
            className={`w-full ${navItemClass(activeSection === 'playlists')}`}
            aria-label="Playlists"
          >
            <ListMusic className="w-[18px] h-[18px] shrink-0 text-cyan-400/90" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Playlists</span>
                <span className="text-xs font-mono text-[#73798B] tabular-nums">{playlistsCount}</span>
              </div>
            )}
          </button>
        </div>

        {/* Sources Section */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="px-3.5 pb-1 text-[11px] font-semibold text-[#73798B] uppercase tracking-wider">
              Sources
            </div>
          )}
          <Link
            href="/"
            onClick={() => {
              onSelectSection?.('vault');
              onCloseMobileDrawer?.();
            }}
            className={`w-full ${navItemClass(!isDrivePage && !isEmbedsPage && !isSettingsPage && activeSection === 'vault')}`}
            aria-label="Vault Storage"
          >
            <FolderLock className="w-[18px] h-[18px] shrink-0 text-amber-400" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Vault Storage</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/10 text-amber-400 font-mono font-medium">B2</span>
              </div>
            )}
          </Link>

          <Link
            href="/drive"
            onClick={() => {
              onSelectSection?.('drive');
              onCloseMobileDrawer?.();
            }}
            className={`w-full ${navItemClass(isDrivePage)}`}
            aria-label="Google Drive"
          >
            <Cloud className="w-[18px] h-[18px] shrink-0 text-indigo-400" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Google Drive</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono font-medium">Synced</span>
              </div>
            )}
          </Link>

          <Link
            href="/embeds"
            onClick={() => {
              onSelectSection?.('embeds');
              onCloseMobileDrawer?.();
            }}
            className={`w-full ${navItemClass(isEmbedsPage)}`}
            aria-label="Embed Videos"
          >
            <Tv className="w-[18px] h-[18px] shrink-0 text-emerald-400" />
            {!isCollapsed && (
              <div className="flex items-center justify-between w-full">
                <span>Embed Videos</span>
                {counts.embeds !== undefined && counts.embeds > 0 ? (
                  <span className="text-xs font-mono text-[#73798B] tabular-nums">{counts.embeds}</span>
                ) : (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono font-medium">Links</span>
                )}
              </div>
            )}
          </Link>
        </div>

        {/* Settings & Privacy Section */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="px-3.5 pb-1 text-[11px] font-semibold text-[#73798B] uppercase tracking-wider">
              System
            </div>
          )}
          <Link
            href="/settings"
            onClick={() => {
              onSelectSection?.('settings');
              onCloseMobileDrawer?.();
            }}
            className={`w-full ${navItemClass(isSettingsPage)}`}
            aria-label="Settings & Privacy"
          >
            <Settings className="w-[18px] h-[18px] shrink-0" />
            {!isCollapsed && <span>Settings & Privacy</span>}
          </Link>
        </div>
      </div>

      {/* Collapse Toggle Footer on Desktop */}
      <div className="shrink-0 pt-3 border-t border-white/[0.06] hidden lg:block">
        <button
          onClick={toggleCollapse}
          className="w-full flex items-center justify-center p-2 rounded-[9px] text-[#A1A6B5] hover:text-[#F4F5FA] hover:bg-[#191D29] transition-colors focus-visible:outline-accent"
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!isCollapsed}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside
        aria-label="Library navigation"
        onMouseOver={event => showLabel(event.currentTarget, event.target)}
        onMouseLeave={() => setTooltip(null)}
        onFocus={event => showLabel(event.currentTarget, event.target)}
        onBlur={() => setTooltip(null)}
        onScrollCapture={event => {
          const focus = document.activeElement;
          if (focus && event.target instanceof Element && event.target.contains(focus)) {
            showLabel(event.currentTarget, focus);
          } else setTooltip(null);
        }}
        onClick={() => setTooltip(null)}
        className={`hidden lg:flex flex-col bg-[#0C0E15] border-r border-white/[0.06] p-2.5 motion-safe:transition-[width] duration-200 shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] max-h-[calc(100vh-3.5rem)] z-30 ${
          collapsed ? 'w-[72px] [&_.group]:justify-center' : 'w-[240px]'
        }`}
      >
        {renderNavContent(collapsed)}
        {collapsed && tooltip && (
          <span role="tooltip" style={{ top: tooltip.top }}
            className="pointer-events-none absolute left-[calc(100%+8px)] -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#22283b] px-3 py-2 text-xs font-medium text-white shadow-xl">
            {tooltip.label}
          </span>
        )}
      </aside>

      {/* Mobile Drawer (When Open) */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation Drawer">
          {/* Backdrop with 55% black opacity and slight blur */}
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px] transition-opacity"
            onClick={onCloseMobileDrawer}
          />
          <div className="fixed inset-y-0 left-0 w-[280px] max-w-[85vw] bg-[#0C0E15] border-r border-white/[0.08] p-5 shadow-2xl flex flex-col justify-between animate-fade-in">
            <div className="flex flex-col h-full">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/[0.07]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-accent text-white font-extrabold flex items-center justify-center text-sm shadow-md">
                    V
                  </div>
                  <span className="font-extrabold text-base text-[#F4F5FA] tracking-tight">My Vault</span>
                </div>
                <button
                  onClick={onCloseMobileDrawer}
                  className="p-1.5 text-[#A1A6B5] hover:text-[#F4F5FA] rounded-lg transition-colors focus-visible:outline-accent min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
                  aria-label="Close navigation drawer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                {renderNavContent(false)}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
