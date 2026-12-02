import {
  MAX_BATTALION_EVENTS,
  MAX_BATTALION_EVENT_TITLE_LENGTH,
  isValidBattalionDateRange,
} from '../data/battalionEventsConfig';
import {
  MAX_BOARD_PHOTOS,
  MAX_PHOTO_UPLOAD_BYTES,
  normalizeBirthMonthDay,
} from '../data/birthdayConfig';
import {
  MAX_DAILY_ITEMS_PER_DAY,
  isValidTimeHHMM,
  pruneExpiredDailySchedules,
} from '../data/dailyScheduleConfig';
import { isValidDateKey, pruneExpiredDutySchedules } from '../data/dutyRosterConfig';
import {
  MAX_DISMISSED_RSS_IDS,
  MAX_RSS_NEWS_ITEMS,
  normalizeRssCategory,
  normalizeRssLanguage,
} from '../data/rssConfig';
import { DEFAULT_TICKER_TEXT, INITIAL_BOARD_STATE } from '../data/sampleData';
import {
  BattalionEvent,
  BoardPhoto,
  BoardState,
  DailyDaySchedule,
  DailyScheduleItem,
  DutyDaySchedule,
  PersonnelMember,
  PhotoCategory,
  RssNewsItem,
} from '../types/board';

const LOCAL_STORAGE_KEY = 'info_board_state_v1';
const IDB_NAME = 'info_board_db';
const IDB_VERSION = 1;
const IDB_STORE = 'board_state';
const IDB_KEY = 'current';

function isValidPersonnelClient(item: unknown): item is PersonnelMember {
  if (!item || typeof item !== 'object') return false;
  const c = item as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    c.id.length > 0 &&
    typeof c.rank === 'string' &&
    c.rank.trim().length > 0 &&
    typeof c.lastName === 'string' &&
    c.lastName.trim().length > 0 &&
    typeof c.firstName === 'string' &&
    c.firstName.trim().length > 0
  );
}

function isValidRssItemClient(item: unknown): item is RssNewsItem {
  if (!item || typeof item !== 'object') return false;
  const c = item as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    c.id.length > 0 &&
    typeof c.externalId === 'string' &&
    c.externalId.length > 0 &&
    typeof c.title === 'string' &&
    c.title.trim().length > 0 &&
    typeof c.sourceUrl === 'string' &&
    c.sourceUrl.trim().length > 0
  );
}

function sanitizeDailyScheduleItemsClient(rawItems: unknown): DailyScheduleItem[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .filter(
      (entry) =>
        typeof entry.id === 'string' &&
        entry.id.trim().length > 0 &&
        isValidTimeHHMM(entry.time) &&
        typeof entry.title === 'string' &&
        entry.title.trim().length > 0
    )
    .slice(0, MAX_DAILY_ITEMS_PER_DAY)
    .map((entry) => ({
      id: (entry.id as string).trim().slice(0, 64),
      time: (entry.time as string).trim(),
      title: (entry.title as string).trim().slice(0, 200),
    }));
}

function isSafePhotoUrlClient(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  if (/^data:/i.test(trimmed)) return false;
  if (/^\/api\/photos\/file\/[a-zA-Z0-9._-]+$/.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeBoardState(parsed: Partial<BoardState>): BoardState {
  const personnel: PersonnelMember[] = Array.isArray(parsed.personnel)
    ? parsed.personnel.filter(isValidPersonnelClient).map((p) => {
        const birthMonthDay = normalizeBirthMonthDay(p.birthMonthDay);
        return {
          id: p.id,
          rank: p.rank.trim(),
          lastName: p.lastName.trim(),
          firstName: p.firstName.trim(),
          middleName: typeof p.middleName === 'string' ? p.middleName.trim() : '',
          ...(birthMonthDay ? { birthMonthDay } : {}),
          createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
        };
      })
    : INITIAL_BOARD_STATE.personnel;

  const personnelIds = new Set(personnel.map((p) => p.id));

  const rawSchedules: DutyDaySchedule[] = Array.isArray(parsed.dutySchedules)
    ? parsed.dutySchedules.filter(
        (s): s is DutyDaySchedule =>
          Boolean(s) &&
          typeof s === 'object' &&
          typeof s.date === 'string' &&
          Boolean(s.groups) &&
          typeof s.groups === 'object'
      )
    : INITIAL_BOARD_STATE.dutySchedules;

  const rawDailySchedules: DailyDaySchedule[] = Array.isArray(parsed.dailySchedules)
    ? parsed.dailySchedules
        .filter(
          (s): s is DailyDaySchedule =>
            Boolean(s) &&
            typeof s === 'object' &&
            isValidDateKey((s as DailyDaySchedule).date)
        )
        .map((s) => ({
          date: s.date,
          items: sanitizeDailyScheduleItemsClient(s.items),
          updatedAt:
            typeof s.updatedAt === 'string' && !Number.isNaN(Date.parse(s.updatedAt))
              ? s.updatedAt
              : new Date().toISOString(),
        }))
        .filter((s) => s.items.length > 0)
    : INITIAL_BOARD_STATE.dailySchedules;

  const rssNews: RssNewsItem[] = Array.isArray(parsed.rssNews)
    ? parsed.rssNews
        .filter(isValidRssItemClient)
        .map((n) => {
          const sourceName =
            typeof n.sourceName === 'string' && n.sourceName.trim().length > 0
              ? n.sourceName.trim().slice(0, 80)
              : undefined;
          const language = normalizeRssLanguage(n.language);
          return {
            id: n.id,
            externalId: n.externalId,
            title: n.title.trim(),
            summary: typeof n.summary === 'string' ? n.summary.trim() : '',
            sourceUrl: n.sourceUrl.trim(),
            publishedAt: typeof n.publishedAt === 'string' ? n.publishedAt : new Date().toISOString(),
            category: normalizeRssCategory(n.category),
            ...(sourceName ? { sourceName } : {}),
            ...(language ? { language } : {}),
          };
        })
        .slice(0, MAX_RSS_NEWS_ITEMS)
    : INITIAL_BOARD_STATE.rssNews;

  const dismissedRssIds: string[] = Array.isArray(parsed.dismissedRssIds)
    ? parsed.dismissedRssIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .slice(-MAX_DISMISSED_RSS_IDS)
    : INITIAL_BOARD_STATE.dismissedRssIds;

  const photos: BoardPhoto[] = Array.isArray(parsed.photos)
    ? parsed.photos
        .filter((item): item is BoardPhoto => {
          if (!item || typeof item !== 'object') return false;
          const c = item as unknown as Record<string, unknown>;
          if (typeof c.id !== 'string' || !c.id.trim()) return false;
          if (!isSafePhotoUrlClient(c.url)) return false;
          const cat: PhotoCategory = c.category === 'personnel' ? 'personnel' : 'team';
          if (cat === 'personnel') {
            if (typeof c.personnelId !== 'string' || !personnelIds.has(c.personnelId.trim())) {
              return false;
            }
          }
          return true;
        })
        .slice(0, MAX_BOARD_PHOTOS)
        .map((photo) => {
          const category: PhotoCategory =
            photo.category === 'personnel' ? 'personnel' : 'team';
          const caption =
            typeof photo.caption === 'string' && photo.caption.trim().length > 0
              ? photo.caption.trim().slice(0, 160)
              : undefined;
          const storageKey =
            typeof photo.storageKey === 'string' && photo.storageKey.trim().length > 0
              ? photo.storageKey.trim().slice(0, 256)
              : undefined;
          const mimeType =
            typeof photo.mimeType === 'string' &&
            photo.mimeType.trim().toLowerCase().startsWith('image/')
              ? photo.mimeType.trim().toLowerCase().slice(0, 64)
              : undefined;
          const sizeBytes =
            typeof photo.sizeBytes === 'number' &&
            Number.isFinite(photo.sizeBytes) &&
            photo.sizeBytes > 0 &&
            photo.sizeBytes <= MAX_PHOTO_UPLOAD_BYTES
              ? Math.round(photo.sizeBytes)
              : undefined;
          return {
            id: photo.id.trim().slice(0, 64),
            category,
            ...(category === 'personnel' && photo.personnelId
              ? { personnelId: photo.personnelId.trim() }
              : {}),
            ...(caption ? { caption } : {}),
            url: photo.url.trim(),
            ...(storageKey ? { storageKey } : {}),
            ...(mimeType ? { mimeType } : {}),
            ...(sizeBytes ? { sizeBytes } : {}),
            uploadedAt:
              typeof photo.uploadedAt === 'string' ? photo.uploadedAt : new Date().toISOString(),
          };
        })
    : INITIAL_BOARD_STATE.photos;

  const battalionEvents: BattalionEvent[] = Array.isArray(parsed.battalionEvents)
    ? parsed.battalionEvents
        .filter((item): item is BattalionEvent => {
          if (!item || typeof item !== 'object') return false;
          const candidate = item as unknown as Record<string, unknown>;
          return (
            typeof candidate.id === 'string' &&
            candidate.id.trim().length > 0 &&
            typeof candidate.title === 'string' &&
            candidate.title.trim().length > 0 &&
            isValidBattalionDateRange(candidate.startDate, candidate.endDate)
          );
        })
        .slice(0, MAX_BATTALION_EVENTS)
        .map((item) => {
          const fallbackIso = new Date().toISOString();
          const createdAt =
            typeof item.createdAt === 'string' && !Number.isNaN(Date.parse(item.createdAt))
              ? item.createdAt
              : fallbackIso;
          const updatedAt =
            typeof item.updatedAt === 'string' && !Number.isNaN(Date.parse(item.updatedAt))
              ? item.updatedAt
              : createdAt;
          return {
            id: item.id.trim().slice(0, 64),
            title: item.title.trim().slice(0, MAX_BATTALION_EVENT_TITLE_LENGTH),
            startDate: item.startDate.trim(),
            endDate: item.endDate.trim(),
            createdAt,
            updatedAt,
          };
        })
    : INITIAL_BOARD_STATE.battalionEvents;

  return {
    ...(typeof parsed.schemaVersion === 'number' &&
    Number.isInteger(parsed.schemaVersion) &&
    parsed.schemaVersion >= 0
      ? { schemaVersion: parsed.schemaVersion }
      : {}),
    announcements: Array.isArray(parsed.announcements)
      ? parsed.announcements
      : INITIAL_BOARD_STATE.announcements,
    videos: Array.isArray(parsed.videos)
      ? parsed.videos
      : INITIAL_BOARD_STATE.videos,
    displayMode:
      parsed.displayMode === 'video' || parsed.displayMode === 'announcements'
        ? parsed.displayMode
        : 'announcements',
    activeVideoIndex:
      typeof parsed.activeVideoIndex === 'number' && parsed.activeVideoIndex >= 0
        ? parsed.activeVideoIndex
        : 0,
    tickerText:
      typeof parsed.tickerText === 'string'
        ? parsed.tickerText
        : DEFAULT_TICKER_TEXT,
    rssNews,
    dismissedRssIds,
    personnel,
    dutySchedules: pruneExpiredDutySchedules(rawSchedules),
    dailySchedules: pruneExpiredDailySchedules(rawDailySchedules),
    photos,
    battalionEvents,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    isUserModified: Boolean(parsed.isUserModified),
  };
}

export function loadLocalStorageSync(): BoardState | null {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeBoardState(JSON.parse(raw) as Partial<BoardState>);
  } catch {
    return null;
  }
}

export function saveLocalStorageSync(state: BoardState): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function openBoardDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

export async function loadFromIndexedDb(): Promise<BoardState | null> {
  try {
    const db = await openBoardDb();
    return await new Promise<BoardState | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        db.close();
        if (req.result && typeof req.result === 'object') {
          resolve(sanitizeBoardState(req.result as Partial<BoardState>));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function saveToIndexedDb(state: BoardState): Promise<void> {
  try {
    const db = await openBoardDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(state, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Fallback gracefully to localStorage if IndexedDB is blocked
  }
}

const PENDING_SYNC_KEY = 'info_board_pending_sync_v1';

export function hasPendingSync(): boolean {
  try {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPendingSync(pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(PENDING_SYNC_KEY, '1');
    } else {
      localStorage.removeItem(PENDING_SYNC_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

export function persistBrowserState(state: BoardState): void {
  saveLocalStorageSync(state);
  void saveToIndexedDb(state);
}

export { LOCAL_STORAGE_KEY };
