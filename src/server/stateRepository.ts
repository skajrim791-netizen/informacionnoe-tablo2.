import fs from 'node:fs';
import path from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import type { DocumentReference } from '@google-cloud/firestore';
import {
  MAX_BOARD_PHOTOS,
  MAX_PHOTO_UPLOAD_BYTES,
  normalizeBirthMonthDay,
} from '../data/birthdayConfig.ts';
import {
  MAX_DAILY_ITEMS_PER_DAY,
  isValidTimeHHMM,
  pruneExpiredDailySchedules,
} from '../data/dailyScheduleConfig.ts';
import {
  DUTY_GROUPS,
  getActiveDutyDateKey,
  getAlmatyDateKey,
  isGroupComplete,
  isValidDateKey,
  pruneExpiredDutySchedules,
} from '../data/dutyRosterConfig.ts';
import { DEFAULT_TICKER_TEXT, INITIAL_BOARD_STATE, detectVideoKind } from '../data/sampleData.ts';
import {
  MAX_DISMISSED_RSS_IDS,
  MAX_RSS_NEWS_ITEMS,
  isSafeHttpUrl,
  normalizeRssSourceUrl,
} from './modRssSync.ts';
import {
  MAX_BATTALION_EVENTS,
  MAX_BATTALION_EVENT_TITLE_LENGTH,
  isValidBattalionDateRange,
} from '../data/battalionEventsConfig.ts';
import type {
  Announcement,
  BattalionEvent,
  BoardPhoto,
  BoardState,
  DailyDaySchedule,
  DailyScheduleItem,
  DisplayMode,
  DutyDaySchedule,
  DutyGroupKey,
  DutySlotAssignment,
  PersonnelMember,
  PhotoCategory,
  Priority,
  RssNewsItem,
  VideoItem,
} from '../types/board.ts';

export type StorageBackend = 'file' | 'firestore';

export const CURRENT_BOARD_SCHEMA_VERSION = 1;

export interface LoadStateResult {
  state: BoardState;
  existed: boolean;
  docSizeBytes?: number;
  corruptedBackupPath?: string;
}

export interface CommitTransactionResult {
  state: BoardState;
  committed: boolean;
  existed: boolean;
  docSizeBytes: number;
}

export interface StateRepository {
  readonly backend: StorageBackend;
  readonly location: string;
  load(): Promise<BoardState>;
  loadWithMeta(): Promise<LoadStateResult>;
  save(state: BoardState): Promise<void>;
  commitTransaction(
    updater: (current: BoardState, meta: { existed: boolean }) => BoardState | null
  ): Promise<CommitTransactionResult>;
  subscribe?(onRemoteUpdate: (state: BoardState) => void): () => void;
  close?(): Promise<void>;
}

const VALID_PRIORITIES = new Set<Priority>(['normal', 'important', 'urgent']);
const VALID_MODES = new Set<DisplayMode>(['announcements', 'video']);

export const DEFAULT_DATA_FILE = path.resolve(process.cwd(), '.data', 'board-state.json');

export function createDefaultBoardState(): BoardState {
  return {
    schemaVersion: CURRENT_BOARD_SCHEMA_VERSION,
    ...structuredClone(INITIAL_BOARD_STATE),
    updatedAt: 0,
    isUserModified: false,
  };
}

function isValidAnnouncement(item: unknown): item is Announcement {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.message === 'string' &&
    candidate.message.trim().length > 0 &&
    VALID_PRIORITIES.has(candidate.priority as Priority)
  );
}

function isValidVideo(item: unknown): item is VideoItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.url === 'string' &&
    candidate.url.trim().length > 0
  );
}

function isValidPersonnelMember(item: unknown): item is PersonnelMember {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.rank === 'string' &&
    candidate.rank.trim().length > 0 &&
    typeof candidate.lastName === 'string' &&
    candidate.lastName.trim().length > 0 &&
    typeof candidate.firstName === 'string' &&
    candidate.firstName.trim().length > 0
  );
}

function isValidRssNewsItem(item: unknown): item is RssNewsItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.externalId === 'string' &&
    candidate.externalId.trim().length > 0 &&
    typeof candidate.title === 'string' &&
    candidate.title.trim().length > 0 &&
    typeof candidate.sourceUrl === 'string' &&
    isSafeHttpUrl(candidate.sourceUrl)
  );
}

export function isSafePhotoUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  // Never persist Base64 data URIs into JSON/Firestore
  if (/^data:/i.test(trimmed)) return false;
  if (/^\/api\/photos\/file\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return true;
  }
  return isSafeHttpUrl(trimmed);
}

export function migrateBoardState(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const migrated: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const rawVersion =
    typeof migrated.schemaVersion === 'number' &&
    Number.isInteger(migrated.schemaVersion) &&
    migrated.schemaVersion >= 0
      ? migrated.schemaVersion
      : 0;

  if (rawVersion > CURRENT_BOARD_SCHEMA_VERSION) {
    console.warn(
      `[Storage] Document schemaVersion=${rawVersion} is newer than supported version ${CURRENT_BOARD_SCHEMA_VERSION}; preserving existing fields without downgrading.`
    );
    return migrated;
  }

  // Non-destructive v0 -> v1 migration: backfill only missing fields without overwriting existing arrays/data.
  if (rawVersion < 1) {
    if (migrated.announcements === undefined) {
      migrated.announcements = structuredClone(INITIAL_BOARD_STATE.announcements);
    }
    if (migrated.videos === undefined) {
      migrated.videos = structuredClone(INITIAL_BOARD_STATE.videos);
    }
    if (migrated.displayMode === undefined) {
      migrated.displayMode = INITIAL_BOARD_STATE.displayMode;
    }
    if (migrated.activeVideoIndex === undefined) {
      migrated.activeVideoIndex = INITIAL_BOARD_STATE.activeVideoIndex;
    }
    if (migrated.tickerText === undefined) {
      migrated.tickerText = DEFAULT_TICKER_TEXT;
    }
    if (migrated.rssNews === undefined) {
      migrated.rssNews = structuredClone(INITIAL_BOARD_STATE.rssNews);
    }
    if (migrated.dismissedRssIds === undefined) {
      migrated.dismissedRssIds = structuredClone(INITIAL_BOARD_STATE.dismissedRssIds);
    }
    if (migrated.personnel === undefined) {
      migrated.personnel = structuredClone(INITIAL_BOARD_STATE.personnel);
    }
    if (migrated.dutySchedules === undefined) {
      migrated.dutySchedules = structuredClone(INITIAL_BOARD_STATE.dutySchedules);
    }
    if (migrated.dailySchedules === undefined) {
      migrated.dailySchedules = structuredClone(INITIAL_BOARD_STATE.dailySchedules);
    }
    if (migrated.photos === undefined) {
      migrated.photos = structuredClone(INITIAL_BOARD_STATE.photos);
    }
    if (migrated.battalionEvents === undefined) {
      migrated.battalionEvents = structuredClone(INITIAL_BOARD_STATE.battalionEvents);
    }
    migrated.schemaVersion = CURRENT_BOARD_SCHEMA_VERSION;
  }

  return migrated;
}

export function normalizeBoardState(raw: unknown): BoardState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultBoardState();
  }

  const migrated = migrateBoardState(raw);
  const parsed = migrated as Partial<BoardState>;
  const schemaVersion =
    typeof parsed.schemaVersion === 'number' &&
    Number.isInteger(parsed.schemaVersion) &&
    parsed.schemaVersion >= CURRENT_BOARD_SCHEMA_VERSION
      ? parsed.schemaVersion
      : CURRENT_BOARD_SCHEMA_VERSION;

  const announcements: Announcement[] = Array.isArray(parsed.announcements)
    ? parsed.announcements.filter(isValidAnnouncement).map((a) => ({
        id: a.id,
        ...(typeof a.title === 'string' && a.title.trim().length > 0
          ? { title: a.title.trim() }
          : {}),
        message: a.message.trim(),
        priority: a.priority,
        department:
          typeof a.department === 'string' && a.department.trim().length > 0
            ? a.department.trim()
            : 'Оперативный дежурный',
        createdAt:
          typeof a.createdAt === 'string' && !Number.isNaN(Date.parse(a.createdAt))
            ? a.createdAt
            : new Date().toISOString(),
      }))
    : structuredClone(INITIAL_BOARD_STATE.announcements);

  const videos: VideoItem[] = Array.isArray(parsed.videos)
    ? parsed.videos.filter(isValidVideo).map((v) => {
        const cleanUrl = v.url.trim();
        const kind =
          v.kind === 'demo' || v.kind === 'youtube' || v.kind === 'mp4'
            ? v.kind
            : detectVideoKind(cleanUrl);
        return {
          id: v.id,
          title:
            typeof v.title === 'string' && v.title.trim().length > 0
              ? v.title.trim()
              : 'Видеоролик',
          url: cleanUrl,
          kind,
          ...(typeof v.durationSec === 'number' && Number.isFinite(v.durationSec)
            ? { durationSec: v.durationSec }
            : {}),
          ...(typeof v.storageKey === 'string' && v.storageKey.trim().length > 0
            ? { storageKey: v.storageKey.trim() }
            : {}),
          ...(typeof v.sizeBytes === 'number' && Number.isFinite(v.sizeBytes) && v.sizeBytes > 0
            ? { sizeBytes: v.sizeBytes }
            : {}),
          ...(typeof v.mimeType === 'string' && v.mimeType.trim().length > 0
            ? { mimeType: v.mimeType.trim() }
            : {}),
          addedAt:
            typeof v.addedAt === 'string' && !Number.isNaN(Date.parse(v.addedAt))
              ? v.addedAt
              : new Date().toISOString(),
        };
      })
    : structuredClone(INITIAL_BOARD_STATE.videos);

  const rawIndex =
    typeof parsed.activeVideoIndex === 'number' &&
    Number.isInteger(parsed.activeVideoIndex) &&
    parsed.activeVideoIndex >= 0
      ? parsed.activeVideoIndex
      : 0;
  const activeVideoIndex = videos.length === 0 ? 0 : Math.min(rawIndex, videos.length - 1);

  const personnel: PersonnelMember[] = Array.isArray(parsed.personnel)
    ? parsed.personnel.filter(isValidPersonnelMember).map((p) => {
        const birthMonthDay = normalizeBirthMonthDay(p.birthMonthDay);
        return {
          id: p.id.trim(),
          rank: p.rank.trim(),
          lastName: p.lastName.trim(),
          firstName: p.firstName.trim(),
          middleName: typeof p.middleName === 'string' ? p.middleName.trim() : '',
          ...(birthMonthDay ? { birthMonthDay } : {}),
          createdAt:
            typeof p.createdAt === 'string' && !Number.isNaN(Date.parse(p.createdAt))
              ? p.createdAt
              : new Date().toISOString(),
        };
      })
    : structuredClone(INITIAL_BOARD_STATE.personnel);

  const personnelIds = new Set(personnel.map((p) => p.id));
  const todayKey = getAlmatyDateKey(0);
  const activeDutyDateKey = getActiveDutyDateKey(0);

  const rawSchedules: DutyDaySchedule[] = Array.isArray(parsed.dutySchedules)
    ? parsed.dutySchedules
        .filter(
          (item): item is DutyDaySchedule =>
            Boolean(item) &&
            typeof item === 'object' &&
            isValidDateKey((item as DutyDaySchedule).date) &&
            Boolean((item as DutyDaySchedule).groups) &&
            typeof (item as DutyDaySchedule).groups === 'object'
        )
        .map((schedule) => {
          const cleanGroups: Partial<Record<DutyGroupKey, DutySlotAssignment[]>> = {};
          const rawGroups = schedule.groups as Record<string, unknown>;
          for (const groupDef of DUTY_GROUPS) {
            const rawList = rawGroups[groupDef.key];
            if (!Array.isArray(rawList)) continue;
            const cleanList: DutySlotAssignment[] = rawList
              .filter(
                (slot): slot is DutySlotAssignment =>
                  Boolean(slot) &&
                  typeof slot === 'object' &&
                  typeof (slot as DutySlotAssignment).slotId === 'string' &&
                  typeof (slot as DutySlotAssignment).personnelId === 'string'
              )
              .map((slot) => ({
                slotId: slot.slotId.trim(),
                personnelId: slot.personnelId.trim(),
              }));
            if (isGroupComplete(groupDef.key, cleanList, personnelIds)) {
              cleanGroups[groupDef.key] = cleanList;
            }
          }
          return {
            date: schedule.date,
            groups: cleanGroups,
            updatedAt:
              typeof schedule.updatedAt === 'string' && !Number.isNaN(Date.parse(schedule.updatedAt))
                ? schedule.updatedAt
                : new Date().toISOString(),
          };
        })
        .filter((s) => Object.keys(s.groups).length > 0)
    : structuredClone(INITIAL_BOARD_STATE.dutySchedules);

  const dutySchedules = pruneExpiredDutySchedules(rawSchedules, activeDutyDateKey);

  const rawDailySchedules: DailyDaySchedule[] = Array.isArray(parsed.dailySchedules)
    ? parsed.dailySchedules
        .filter(
          (item): item is DailyDaySchedule =>
            Boolean(item) &&
            typeof item === 'object' &&
            isValidDateKey((item as DailyDaySchedule).date) &&
            Array.isArray((item as DailyDaySchedule).items)
        )
        .map((schedule) => {
          const cleanItems: DailyScheduleItem[] = schedule.items
            .filter(
              (entry): entry is DailyScheduleItem =>
                Boolean(entry) &&
                typeof entry === 'object' &&
                typeof entry.id === 'string' &&
                entry.id.trim().length > 0 &&
                isValidTimeHHMM(entry.time) &&
                typeof entry.title === 'string' &&
                entry.title.trim().length > 0
            )
            .slice(0, MAX_DAILY_ITEMS_PER_DAY)
            .map((entry) => ({
              id: entry.id.trim().slice(0, 64),
              time: entry.time.trim(),
              title: entry.title.trim().slice(0, 200),
            }));
          return {
            date: schedule.date,
            items: cleanItems,
            updatedAt:
              typeof schedule.updatedAt === 'string' && !Number.isNaN(Date.parse(schedule.updatedAt))
                ? schedule.updatedAt
                : new Date().toISOString(),
          };
        })
        .filter((s) => s.items.length > 0)
    : structuredClone(INITIAL_BOARD_STATE.dailySchedules);

  const dailySchedules = pruneExpiredDailySchedules(rawDailySchedules, todayKey);

  const seenRssKeys = new Set<string>();
  const rssNews: RssNewsItem[] = Array.isArray(parsed.rssNews)
    ? parsed.rssNews
        .filter(isValidRssNewsItem)
        .map((n) => {
          const category =
            n.category === 'kazakhstan' || n.category === 'world' || n.category === 'mod'
              ? n.category
              : 'mod';
          const sourceName =
            typeof n.sourceName === 'string' && n.sourceName.trim().length > 0
              ? n.sourceName.trim().slice(0, 80)
              : undefined;
          const language =
            n.language === 'ru' || n.language === 'kk' ? n.language : undefined;
          return {
            id: n.id.trim().slice(0, 64),
            externalId: n.externalId.trim().slice(0, 512),
            title: n.title.trim().slice(0, 260),
            summary: typeof n.summary === 'string' ? n.summary.trim().slice(0, 320) : '',
            sourceUrl: normalizeRssSourceUrl(n.sourceUrl),
            publishedAt:
              typeof n.publishedAt === 'string' && !Number.isNaN(Date.parse(n.publishedAt))
                ? n.publishedAt
                : new Date().toISOString(),
            category,
            ...(sourceName ? { sourceName } : {}),
            ...(language ? { language } : {}),
          };
        })
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        .filter((item) => {
          if (seenRssKeys.has(item.externalId) || seenRssKeys.has(item.sourceUrl)) {
            return false;
          }
          seenRssKeys.add(item.externalId);
          seenRssKeys.add(item.sourceUrl);
          return true;
        })
        .slice(0, MAX_RSS_NEWS_ITEMS)
    : structuredClone(INITIAL_BOARD_STATE.rssNews);

  const dismissedRssIds: string[] = Array.isArray(parsed.dismissedRssIds)
    ? Array.from(
        new Set(
          parsed.dismissedRssIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim().slice(0, 512))
        )
      ).slice(-MAX_DISMISSED_RSS_IDS)
    : structuredClone(INITIAL_BOARD_STATE.dismissedRssIds);

  const photos: BoardPhoto[] = Array.isArray(parsed.photos)
    ? parsed.photos
        .filter((item): item is BoardPhoto => {
          if (!item || typeof item !== 'object') return false;
          const candidate = item as unknown as Record<string, unknown>;
          if (typeof candidate.id !== 'string' || !candidate.id.trim()) return false;
          if (!isSafePhotoUrl(candidate.url)) return false;
          const cat: PhotoCategory =
            candidate.category === 'personnel' ? 'personnel' : 'team';
          if (cat === 'personnel') {
            if (
              typeof candidate.personnelId !== 'string' ||
              !personnelIds.has(candidate.personnelId.trim())
            ) {
              return false;
            }
          }
          return true;
        })
        .slice(0, MAX_BOARD_PHOTOS)
        .map((photo) => {
          const category: PhotoCategory =
            photo.category === 'personnel' ? 'personnel' : 'team';
          const cleanCaption =
            typeof photo.caption === 'string' && photo.caption.trim().length > 0
              ? photo.caption.trim().slice(0, 160)
              : undefined;
          const cleanStorageKey =
            typeof photo.storageKey === 'string' && photo.storageKey.trim().length > 0
              ? photo.storageKey.trim().slice(0, 256)
              : undefined;
          const cleanMime =
            typeof photo.mimeType === 'string' &&
            photo.mimeType.trim().toLowerCase().startsWith('image/')
              ? photo.mimeType.trim().toLowerCase().slice(0, 64)
              : undefined;
          const cleanSize =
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
            ...(cleanCaption ? { caption: cleanCaption } : {}),
            url: photo.url.trim(),
            ...(cleanStorageKey ? { storageKey: cleanStorageKey } : {}),
            ...(cleanMime ? { mimeType: cleanMime } : {}),
            ...(cleanSize ? { sizeBytes: cleanSize } : {}),
            uploadedAt:
              typeof photo.uploadedAt === 'string' && !Number.isNaN(Date.parse(photo.uploadedAt))
                ? photo.uploadedAt
                : new Date().toISOString(),
          };
        })
    : structuredClone(INITIAL_BOARD_STATE.photos);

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
    : structuredClone(INITIAL_BOARD_STATE.battalionEvents);

  return {
    schemaVersion,
    announcements,
    videos,
    displayMode:
      parsed.displayMode && VALID_MODES.has(parsed.displayMode)
        ? parsed.displayMode
        : 'announcements',
    activeVideoIndex,
    tickerText:
      typeof parsed.tickerText === 'string'
        ? parsed.tickerText
        : DEFAULT_TICKER_TEXT,
    rssNews,
    dismissedRssIds,
    personnel,
    dutySchedules,
    dailySchedules,
    photos,
    battalionEvents,
    updatedAt:
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : Date.now(),
    isUserModified: Boolean(parsed.isUserModified),
  };
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== undefined) {
        result[key] = stripUndefinedDeep(entry);
      }
    }
    return result as T;
  }
  return value;
}

export class FileStateRepository implements StateRepository {
  public readonly backend: StorageBackend = 'file';
  public readonly location: string;
  private readonly dataFile: string;
  private readonly dataDir: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataFile = DEFAULT_DATA_FILE) {
    this.dataFile = path.resolve(dataFile);
    this.dataDir = path.dirname(this.dataFile);
    this.location = this.dataFile;
  }

  getDataDir(): string {
    return this.dataDir;
  }

  async load(): Promise<BoardState> {
    const res = await this.loadWithMeta();
    return res.state;
  }

  async loadWithMeta(): Promise<LoadStateResult> {
    if (!fs.existsSync(this.dataFile)) {
      return {
        state: createDefaultBoardState(),
        existed: false,
        docSizeBytes: 0,
      };
    }

    try {
      const raw = await fs.promises.readFile(this.dataFile, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Board state file does not contain a JSON object');
      }
      const normalized = normalizeBoardState(parsed);
      return {
        state: normalized,
        existed: true,
        docSizeBytes: Buffer.byteLength(raw, 'utf8'),
      };
    } catch (error) {
      let corruptedBackupPath: string | undefined;
      try {
        corruptedBackupPath = `${this.dataFile}.corrupted-${Date.now()}.json`;
        await fs.promises.copyFile(this.dataFile, corruptedBackupPath);
        console.error(
          `[Storage:file] Corrupted state file ${this.dataFile}; preserved backup copy at ${corruptedBackupPath}:`,
          error
        );
      } catch (copyError) {
        console.error(
          `[Storage:file] Failed to read ${this.dataFile} AND failed to copy corrupted backup:`,
          error,
          copyError
        );
        corruptedBackupPath = undefined;
      }

      return {
        state: createDefaultBoardState(),
        existed: false,
        docSizeBytes: 0,
        ...(corruptedBackupPath ? { corruptedBackupPath } : {}),
      };
    }
  }

  async save(state: BoardState): Promise<void> {
    const candidate = normalizeBoardState(state);
    if (typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt)) {
      candidate.updatedAt = state.updatedAt;
    }
    candidate.schemaVersion = Math.max(
      CURRENT_BOARD_SCHEMA_VERSION,
      candidate.schemaVersion ?? 0
    );
    const payload = JSON.stringify(stripUndefinedDeep(candidate), null, 2);
    const task = this.writeQueue.then(async () => {
      await fs.promises.mkdir(this.dataDir, { recursive: true });
      const tmpFile = `${this.dataFile}.tmp`;
      await fs.promises.writeFile(tmpFile, payload, 'utf-8');
      await fs.promises.rename(tmpFile, this.dataFile);
    });

    this.writeQueue = task.catch(() => undefined);

    try {
      await task;
    } catch (error) {
      console.error(`[Storage:file] Failed to persist state to ${this.dataFile}:`, error);
      throw error;
    }
  }

  async commitTransaction(
    updater: (current: BoardState, meta: { existed: boolean }) => BoardState | null
  ): Promise<CommitTransactionResult> {
    const task = this.writeQueue.then(async (): Promise<CommitTransactionResult> => {
      const loaded = await this.loadWithMeta();
      const next = updater(loaded.state, { existed: loaded.existed });
      if (next === null) {
        return {
          state: loaded.state,
          committed: false,
          existed: loaded.existed,
          docSizeBytes: loaded.docSizeBytes ?? 0,
        };
      }

      const candidate = normalizeBoardState(next);
      const requestedUpdatedAt =
        typeof next.updatedAt === 'number' && Number.isFinite(next.updatedAt)
          ? next.updatedAt
          : Date.now();
      candidate.updatedAt = Math.max(requestedUpdatedAt, (loaded.state.updatedAt ?? 0) + 1);
      candidate.schemaVersion = Math.max(
        CURRENT_BOARD_SCHEMA_VERSION,
        loaded.state.schemaVersion ?? 0,
        candidate.schemaVersion ?? 0
      );
      candidate.isUserModified = Boolean(next.isUserModified);

      const payload = JSON.stringify(stripUndefinedDeep(candidate), null, 2);
      const docSizeBytes = Buffer.byteLength(payload, 'utf8');
      await fs.promises.mkdir(this.dataDir, { recursive: true });
      const tmpFile = `${this.dataFile}.tmp`;
      await fs.promises.writeFile(tmpFile, payload, 'utf-8');
      await fs.promises.rename(tmpFile, this.dataFile);

      return {
        state: candidate,
        committed: true,
        existed: true,
        docSizeBytes,
      };
    });

    this.writeQueue = task.then(
      () => undefined,
      () => undefined
    );

    return task;
  }

  async close(): Promise<void> {
    await this.writeQueue.catch(() => undefined);
  }
}

export interface FirestoreConfig {
  collection: string;
  docId: string;
  databaseId?: string;
  projectId?: string;
}

function validateFirestoreSegment(value: string, name: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('/')) {
    throw new Error(`Invalid ${name}: "${value}". Must be a non-empty single path segment.`);
  }
  return trimmed;
}

export function resolveFirestoreConfig(env: NodeJS.ProcessEnv = process.env): FirestoreConfig {
  const collection = validateFirestoreSegment(
    env.FIRESTORE_COLLECTION || 'board',
    'FIRESTORE_COLLECTION'
  );
  const docId = validateFirestoreSegment(
    env.FIRESTORE_DOC_ID || 'default',
    'FIRESTORE_DOC_ID'
  );
  const databaseId = env.FIRESTORE_DATABASE_ID?.trim() || undefined;
  const projectId = env.GOOGLE_CLOUD_PROJECT?.trim() || env.GCLOUD_PROJECT?.trim() || undefined;

  return {
    collection,
    docId,
    databaseId,
    projectId,
  };
}

export function createFirestoreClient(config: FirestoreConfig): Firestore {
  // Uses Application Default Credentials (Cloud Run Service Account or gcloud ADC)
  // without storing any service keys or secrets in the project.
  return new Firestore({
    ...(config.projectId ? { projectId: config.projectId } : {}),
    ...(config.databaseId ? { databaseId: config.databaseId } : {}),
    ignoreUndefinedProperties: true,
  });
}

export class FirestoreStateRepository implements StateRepository {
  public readonly backend: StorageBackend = 'firestore';
  public readonly location: string;
  private readonly firestore: Firestore;
  private readonly docRef: DocumentReference;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    config: FirestoreConfig = resolveFirestoreConfig(),
    firestoreOverride?: Firestore
  ) {
    this.firestore = firestoreOverride ?? createFirestoreClient(config);
    this.docRef = this.firestore.collection(config.collection).doc(config.docId);
    const dbLabel = config.databaseId || '(default)';
    this.location = `firestore://${dbLabel}/${config.collection}/${config.docId}`;
  }

  getFirestore(): Firestore {
    return this.firestore;
  }

  async load(): Promise<BoardState> {
    const res = await this.loadWithMeta();
    return res.state;
  }

  async loadWithMeta(): Promise<LoadStateResult> {
    try {
      const snapshot = await this.docRef.get();
      if (!snapshot.exists) {
        console.warn(
          `[Storage:firestore] Document ${this.location} does not exist yet; starting with initial default state.`
        );
        return {
          state: createDefaultBoardState(),
          existed: false,
          docSizeBytes: 0,
        };
      }
      const data = snapshot.data();
      const docSizeBytes = data ? Buffer.byteLength(JSON.stringify(data), 'utf8') : 0;
      if (docSizeBytes > 750_000) {
        console.warn(
          `[Storage:firestore] Document ${this.location} size is ${docSizeBytes} bytes (nearing Firestore 1 MiB limit).`
        );
      }
      return {
        state: normalizeBoardState(data),
        existed: true,
        docSizeBytes,
      };
    } catch (error) {
      console.error(
        `[Storage:firestore] Failed to load board state from ${this.location}:`,
        error
      );
      throw error;
    }
  }

  async save(state: BoardState): Promise<void> {
    const candidate = normalizeBoardState(state);
    if (typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt)) {
      candidate.updatedAt = state.updatedAt;
    }
    candidate.schemaVersion = Math.max(
      CURRENT_BOARD_SCHEMA_VERSION,
      candidate.schemaVersion ?? 0
    );
    const payload = stripUndefinedDeep(candidate);
    const docSizeBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    if (docSizeBytes > 750_000) {
      console.warn(
        `[Storage:firestore] Saving large board state (${docSizeBytes} bytes) to ${this.location}.`
      );
    }
    const task = this.writeQueue.then(async () => {
      await this.docRef.set(payload);
    });

    // Keep queue usable for future requests even if the current write fails.
    this.writeQueue = task.catch(() => undefined);

    try {
      await task;
    } catch (error) {
      console.error(
        `[Storage:firestore] Failed to save board state to ${this.location} (updatedAt=${payload.updatedAt}):`,
        error
      );
      throw error;
    }
  }

  async commitTransaction(
    updater: (current: BoardState, meta: { existed: boolean }) => BoardState | null
  ): Promise<CommitTransactionResult> {
    const task = this.writeQueue.then(async (): Promise<CommitTransactionResult> => {
      return this.firestore.runTransaction(async (tx) => {
        const snapshot = await tx.get(this.docRef);
        const existed = snapshot.exists;
        const rawData = existed ? snapshot.data() : undefined;
        const current =
          existed && rawData ? normalizeBoardState(rawData) : createDefaultBoardState();
        const next = updater(current, { existed });

        if (next === null) {
          const existingBytes = rawData
            ? Buffer.byteLength(JSON.stringify(rawData), 'utf8')
            : 0;
          return {
            state: current,
            committed: false,
            existed,
            docSizeBytes: existingBytes,
          };
        }

        const candidate = normalizeBoardState(next);
        const requestedUpdatedAt =
          typeof next.updatedAt === 'number' && Number.isFinite(next.updatedAt)
            ? next.updatedAt
            : Date.now();
        candidate.updatedAt = Math.max(requestedUpdatedAt, (current.updatedAt ?? 0) + 1);
        candidate.schemaVersion = Math.max(
          CURRENT_BOARD_SCHEMA_VERSION,
          current.schemaVersion ?? 0,
          candidate.schemaVersion ?? 0
        );
        candidate.isUserModified = Boolean(next.isUserModified);

        const payload = stripUndefinedDeep(candidate);
        const docSizeBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
        if (docSizeBytes > 750_000) {
          console.warn(
            `[Storage:firestore] Saving large board state (${docSizeBytes} bytes) to ${this.location}.`
          );
        }

        tx.set(this.docRef, payload);

        return {
          state: candidate,
          committed: true,
          existed: true,
          docSizeBytes,
        };
      });
    });

    this.writeQueue = task.then(
      () => undefined,
      () => undefined
    );

    return task;
  }

  subscribe(onRemoteUpdate: (state: BoardState) => void): () => void {
    const unsubscribe = this.docRef.onSnapshot(
      (snapshot) => {
        if (!snapshot.exists) return;
        const data = snapshot.data();
        if (!data) return;
        onRemoteUpdate(normalizeBoardState(data));
      },
      (error) => {
        console.error(
          `[Storage:firestore] Snapshot listener error on ${this.location}:`,
          error
        );
      }
    );
    return unsubscribe;
  }

  async close(): Promise<void> {
    await this.writeQueue.catch(() => undefined);
    await this.firestore.terminate();
  }
}

export function isCloudRunRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    Boolean(env.K_SERVICE) &&
    !env.K_SERVICE!.startsWith('ais-dev-') &&
    !env.K_SERVICE!.startsWith('ais-pre-')
  );
}

export function isCloudRunProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' && isCloudRunRuntime(env);
}

export function resolveStorageBackend(env: NodeJS.ProcessEnv = process.env): StorageBackend {
  const explicit = env.STORAGE_BACKEND?.trim().toLowerCase();
  if (explicit === 'file' || explicit === 'firestore') {
    return explicit;
  }
  if (explicit && explicit !== 'auto') {
    throw new Error(
      `Unsupported STORAGE_BACKEND="${env.STORAGE_BACKEND}". Expected "auto", "file", or "firestore".`
    );
  }

  // In Google Cloud Run production (K_SERVICE set outside AI Studio preview),
  // default to Firestore via Application Default Credentials.
  if (
    isCloudRunProduction(env) ||
    env.FIRESTORE_EMULATOR_HOST ||
    env.FIRESTORE_ENABLED === 'true'
  ) {
    return 'firestore';
  }
  return 'file';
}

export function createStateRepository(env: NodeJS.ProcessEnv = process.env): StateRepository {
  const backend = resolveStorageBackend(env);
  if (backend === 'firestore') {
    return new FirestoreStateRepository(resolveFirestoreConfig(env));
  }
  const filePath = env.BOARD_DATA_FILE?.trim() || DEFAULT_DATA_FILE;
  return new FileStateRepository(filePath);
}
