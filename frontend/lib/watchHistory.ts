export type Library = 'vault' | 'drive' | 'embed';
export type Checkpoint = { position: number; duration: number; updated: number };
export type HistoryMap = Record<string, Checkpoint>;
const prefix = 'vault.playback.v1:';
export const historyKey = (source: Library, id: string) => source + ':' + id;

export function resumable(position: number, duration: number) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return false;
  return position >= Math.min(5, duration * .15) && duration - position > Math.min(12, duration * .05);
}

export function readHistory(user: string): HistoryMap {
  try {
    const raw = JSON.parse(localStorage.getItem(prefix + user) || '{}');
    return Object.fromEntries(Object.entries(raw).filter(([, value]) => {
      const item = value as Checkpoint;
      return item && Number.isFinite(item.position) && Number.isFinite(item.updated) &&
        Number.isFinite(item.duration) && item.duration > 0 && item.position >= 0;
    })) as HistoryMap;
  } catch { return {}; }
}

export function checkpoint(user: string, key: string, position: number, duration: number) {
  if (!key || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
  try {
    const history = readHistory(user);
    history[key] = { position: Math.max(0, Math.min(position, duration)), duration, updated: Date.now() };
    const recent = Object.entries(history).sort((a,b) => b[1].updated - a[1].updated).slice(0, 100);
    localStorage.setItem(prefix + user, JSON.stringify(Object.fromEntries(recent)));
  } catch { /* Storage can be disabled in private browsing. */ }
}

export function clearDeviceHistory(user: string) {
  try {
    localStorage.removeItem(prefix + user);
    localStorage.removeItem('vault_drive_progress');
  } catch { /* Storage unavailable. */ }
}

export function clock(value: number) {
  const n = Math.max(0, Math.floor(value));
  const pad = (v: number) => String(v).padStart(2, '0');
  return (n >= 3600 ? Math.floor(n / 3600) + ':' + pad(Math.floor(n / 60) % 60) : Math.floor(n / 60)) + ':' + pad(n % 60);
}
