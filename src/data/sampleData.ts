import type { BoardState } from '../types/board.ts';

export const DEFAULT_TICKER_TEXT = '';

export const INITIAL_BOARD_STATE: BoardState = {
  announcements: [],
  videos: [],
  displayMode: 'announcements',
  activeVideoIndex: 0,
  tickerText: DEFAULT_TICKER_TEXT,
  rssNews: [],
  dismissedRssIds: [],
  personnel: [],
  dutySchedules: [],
  dailySchedules: [],
  photos: [],
  battalionEvents: [],
};

export function detectVideoKind(url: string): 'mp4' | 'youtube' | 'demo' {
  const trimmed = url.trim().toLowerCase();
  if (trimmed.startsWith('demo://')) return 'demo';
  if (
    trimmed.includes('youtube.com/') ||
    trimmed.includes('youtu.be/') ||
    trimmed.includes('youtube-nocookie.com/')
  ) {
    return 'youtube';
  }
  return 'mp4';
}

export function extractYoutubeId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname.includes('youtu.be')) {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      return id || null;
    }
    if (parsed.pathname.startsWith('/shorts/')) {
      return parsed.pathname.split('/')[2] || null;
    }
    if (parsed.pathname.startsWith('/embed/')) {
      return parsed.pathname.split('/')[2] || null;
    }
    const v = parsed.searchParams.get('v');
    return v || null;
  } catch {
    return null;
  }
}
