import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import {
  MAX_BATTALION_EVENTS,
  MAX_BATTALION_EVENT_TITLE_LENGTH,
  isValidBattalionDateRange,
} from './src/data/battalionEventsConfig.ts';
import {
  MAX_BOARD_PHOTOS,
  isValidBirthMonthDay,
  normalizeBirthMonthDay,
} from './src/data/birthdayConfig.ts';
import {
  MAX_DAILY_ITEMS_PER_DAY,
  isValidTimeHHMM,
  pruneExpiredDailySchedules,
} from './src/data/dailyScheduleConfig.ts';
import {
  DUTY_GROUP_MAP,
  formatDutyDateShort,
  getActiveDutyDateKey,
  getAlmatyDateKey,
  isValidDateKey,
  isValidDutyGroupKey,
  pruneExpiredDutySchedules,
  validateDutyGroupAssignments,
} from './src/data/dutyRosterConfig.ts';
import { INITIAL_BOARD_STATE, detectVideoKind } from './src/data/sampleData.ts';
import {
  MAX_DISMISSED_RSS_IDS,
  MAX_RSS_NEWS_ITEMS,
  MOD_RSS_POLL_INTERVAL_MS,
  fetchAllRssNews,
  getConfiguredRssSources,
  mergeRssNewsItems,
  normalizeRssSourceUrl,
} from './src/server/modRssSync.ts';
import {
  MAX_PHOTO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_BYTES,
  createPresignedPhotoUpload,
  createPresignedVideoUpload,
  deleteR2PhotoObject,
  deleteR2VideoObject,
  extractR2PhotoStorageKeyFromUrl,
  extractR2StorageKeyFromUrl,
  isR2Configured,
  isSafeR2PhotoStorageKey,
  isSafeR2StorageKey,
  resolvePhotoTypeAndExt,
} from './src/server/r2Storage.ts';
import {
  computeBackupSummary,
} from './src/data/backupConfig.ts';
import {
  BackupValidationError,
  buildBackupPreview,
  createBackupEnvelope,
  createBackupRepository,
  isSafeBackupId,
  validateUploadedBackupEnvelope,
  type BackupRepository,
} from './src/server/backupRepository.ts';
import {
  CURRENT_BOARD_SCHEMA_VERSION,
  createDefaultBoardState,
  createStateRepository,
  isCloudRunProduction,
  isCloudRunRuntime,
  isSafePhotoUrl,
  normalizeBoardState,
  type CommitTransactionResult,
  type StateRepository,
} from './src/server/stateRepository.ts';
import type {
  Announcement,
  BackupKind,
  BattalionEvent,
  BoardBackupEnvelope,
  BoardPhoto,
  BoardState,
  DailyDaySchedule,
  DailyScheduleItem,
  DisplayMode,
  DutyDaySchedule,
  DutySlotAssignment,
  PersonnelMember,
  PhotoCategory,
  Priority,
  VideoItem,
} from './src/types/board.ts';

class ApiValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ApiValidationError';
    this.statusCode = statusCode;
  }
}

class StorageUnavailableError extends Error {
  constructor(message = 'Хранилище данных временно недоступно. Изменения заблокированы для защиты данных.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

class HydrateConflictError extends Error {
  public readonly currentState: BoardState;
  constructor(currentState: BoardState) {
    super(
      'На сервере уже сохранено актуальное состояние. Перезапись из локального кэша браузера заблокирована.'
    );
    this.name = 'HydrateConflictError';
    this.currentState = currentState;
  }
}

function sendRouteError(
  res: Response,
  error: unknown,
  fallbackMessage: string,
  validationStatus = 400
): void {
  if (error instanceof StorageUnavailableError) {
    res.status(503).json({ error: error.message, storageUnavailable: true });
    return;
  }
  if (error instanceof HydrateConflictError) {
    res.status(409).json({ error: error.message, state: error.currentState });
    return;
  }
  if (error instanceof ApiValidationError) {
    res.status(error.statusCode || validationStatus).json({ error: error.message });
    return;
  }
  if (error instanceof BackupValidationError) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: fallbackMessage });
}

const parsedPort = Number.parseInt(process.env.PORT ?? '', 10);
const PORT =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;

const VALID_PRIORITIES = new Set<Priority>(['normal', 'important', 'urgent']);
const VALID_MODES = new Set<DisplayMode>(['announcements', 'video']);

function isSafeVideoUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  if (trimmed.startsWith('demo://')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const LOCAL_PHOTO_PREFIX = 'local:photos/';

function resolveLocalPhotosDir(): string {
  const customDataFile = process.env.BOARD_DATA_FILE?.trim();
  if (customDataFile) {
    return path.resolve(path.dirname(path.resolve(customDataFile)), 'photos');
  }
  return path.resolve(process.cwd(), '.data', 'photos');
}

function isSafeLocalPhotoFilename(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    /^[a-zA-Z0-9._-]{4,160}$/.test(name) &&
    !name.includes('..')
  );
}

async function deleteStoredPhotoAsset(
  photo: BoardPhoto | undefined,
  deps: { backupRepository: BackupRepository; liveState: BoardState }
): Promise<void> {
  if (!photo) return;
  const r2Key =
    typeof photo.storageKey === 'string' && isSafeR2PhotoStorageKey(photo.storageKey)
      ? photo.storageKey.trim()
      : extractR2PhotoStorageKeyFromUrl(photo.url);

  const keyOrStorage = r2Key || (typeof photo.storageKey === 'string' ? photo.storageKey.trim() : '');
  const photoUrl = typeof photo.url === 'string' ? photo.url.trim() : '';

  const stillReferencedInLive = deps.liveState.photos.some(
    (item) =>
      (keyOrStorage && item.storageKey === keyOrStorage) ||
      (photoUrl && item.url === photoUrl)
  );
  if (stillReferencedInLive) {
    return;
  }

  const referencedInBackup = await deps.backupRepository.isMediaAssetReferencedInBackups({
    storageKey: keyOrStorage || undefined,
    url: photoUrl || undefined,
  });
  if (referencedInBackup) {
    console.log(
      `[Backup] Preserving photo asset (${keyOrStorage || photoUrl}) referenced by saved backup.`
    );
    return;
  }

  if (r2Key) {
    try {
      await deleteR2PhotoObject(r2Key);
    } catch (r2Error) {
      console.error(`[R2] Failed to delete photo object "${r2Key}":`, r2Error);
    }
    return;
  }

  let localName: string | undefined;
  if (typeof photo.storageKey === 'string' && photo.storageKey.startsWith(LOCAL_PHOTO_PREFIX)) {
    const candidate = photo.storageKey.slice(LOCAL_PHOTO_PREFIX.length);
    if (isSafeLocalPhotoFilename(candidate)) {
      localName = candidate;
    }
  } else if (photo.url.startsWith('/api/photos/file/')) {
    const candidate = photo.url.slice('/api/photos/file/'.length).split('?')[0];
    if (isSafeLocalPhotoFilename(candidate)) {
      localName = candidate;
    }
  }

  if (localName) {
    const filePath = path.join(resolveLocalPhotosDir(), localName);
    await fs.promises.unlink(filePath).catch(() => undefined);
  }
}

async function deleteStoredVideoAsset(
  video: VideoItem | undefined,
  deps: { backupRepository: BackupRepository; liveState: BoardState }
): Promise<void> {
  if (!video) return;
  const keyToDelete =
    video.storageKey || (video.url ? extractR2StorageKeyFromUrl(video.url) : undefined);
  if (!keyToDelete) return;

  const videoUrl = typeof video.url === 'string' ? video.url.trim() : '';
  const stillReferencedInLive = deps.liveState.videos.some(
    (item) =>
      item.storageKey === keyToDelete || (videoUrl && item.url === videoUrl)
  );
  if (stillReferencedInLive) {
    return;
  }

  const referencedInBackup = await deps.backupRepository.isMediaAssetReferencedInBackups({
    storageKey: keyToDelete,
    url: videoUrl || undefined,
  });
  if (referencedInBackup) {
    console.log(
      `[Backup] Preserving video asset (${keyToDelete}) referenced by saved backup.`
    );
    return;
  }

  try {
    await deleteR2VideoObject(keyToDelete);
  } catch (r2Error) {
    console.error(`[R2] Failed to delete video object "${keyToDelete}":`, r2Error);
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const repository: StateRepository = createStateRepository();
  const backupRepository = createBackupRepository(repository);
  let boardState: BoardState = createDefaultBoardState();
  let hasCommittedMutation = false;
  let unsubscribeRemote: (() => void) | undefined;

  let storageReady = false;
  let storageInitError: string | null = null;
  let storageHasPersistedDoc = false;
  let storageInitSettled = false;
  let latestDocSizeBytes = 0;

  const parsePositiveIntEnv = (raw: string | undefined, fallback: number): number => {
    const parsed = Number.parseInt(raw ?? '', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  const sseClients = new Set<Response>();

  const broadcastState = (eventType: 'init' | 'update', target?: Response) => {
    const payload = `event: ${eventType}\ndata: ${JSON.stringify(boardState)}\n\n`;
    if (target) {
      target.write(payload);
      return;
    }
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const attachRemoteSubscription = () => {
    unsubscribeRemote?.();
    unsubscribeRemote = repository.subscribe?.((remoteState) => {
      const remoteUpdatedAt = remoteState.updatedAt ?? 0;
      const localUpdatedAt = boardState.updatedAt ?? 0;
      if (remoteUpdatedAt > localUpdatedAt) {
        boardState = remoteState;
        storageHasPersistedDoc = true;
        latestDocSizeBytes = Buffer.byteLength(JSON.stringify(remoteState), 'utf8');
        broadcastState('update');
      }
    });
  };

  let backupWriteQueue: Promise<unknown> = Promise.resolve();

  const saveBackupSerialized = (
    snapshotState: BoardState,
    kind: BackupKind
  ): Promise<BoardBackupEnvelope> => {
    const task = backupWriteQueue.then(async () => {
      const envelope = createBackupEnvelope(snapshotState, kind);
      await backupRepository.saveBackup(envelope);
      return envelope;
    });
    backupWriteQueue = task.catch(() => undefined);
    return task;
  };

  const ensureDailyBackupIfNeeded = (forceUpdateToday = false): Promise<void> => {
    const task = backupWriteQueue.then(async () => {
      if (!storageReady) return;
      if (!boardState.isUserModified && !storageHasPersistedDoc) return;
      const todayKey = getAlmatyDateKey(0);
      try {
        const alreadyExists = forceUpdateToday
          ? false
          : await backupRepository.hasBackupForDate(todayKey, 'daily');
        if (!alreadyExists) {
          const envelope = createBackupEnvelope(boardState, 'daily');
          await backupRepository.saveBackup(envelope);
        }
      } catch (error) {
        console.error('[Backup] Failed to create/update daily backup:', error);
      }
    });
    backupWriteQueue = task.catch(() => undefined);
    return task;
  };

  const attemptInitialStorageLoad = async (maxAttempts: number, retryDelayMs: number): Promise<boolean> => {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const loaded = await repository.loadWithMeta();
        storageHasPersistedDoc = loaded.existed;
        latestDocSizeBytes = loaded.docSizeBytes ?? 0;
        if (!hasCommittedMutation) {
          boardState = loaded.state;
        }
        storageReady = true;
        storageInitError = null;
        attachRemoteSubscription();
        broadcastState('update');
        console.log(
          `Board storage initialized: ${repository.backend} (${repository.location}, existed=${loaded.existed})`
        );
        if (loaded.corruptedBackupPath) {
          console.warn(
            `[Storage] Preserved corrupted state copy at: ${loaded.corruptedBackupPath}`
          );
        }
        void ensureDailyBackupIfNeeded(false);
        return true;
      } catch (error) {
        lastError = error;
        console.error(
          `[Storage:${repository.backend}] Load attempt ${attempt}/${maxAttempts} failed for ${repository.location}:`,
          error
        );
        if (attempt < maxAttempts) {
          await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs * attempt));
        }
      }
    }

    storageReady = false;
    storageInitError =
      lastError instanceof Error ? lastError.message : 'Хранилище данных недоступно';
    console.error(
      `[Storage:${repository.backend}] Storage unavailable after ${maxAttempts} attempt(s); keeping writes blocked (503) with NO ephemeral fallback.`
    );
    return false;
  };

  const maxInitAttempts = parsePositiveIntEnv(
    process.env.STORAGE_INIT_MAX_ATTEMPTS,
    repository.backend === 'firestore' ? 4 : 1
  );
  const retryDelayMs = parsePositiveIntEnv(process.env.STORAGE_INIT_RETRY_DELAY_MS, 600);

  const storageInitPromise = attemptInitialStorageLoad(maxInitAttempts, retryDelayMs).finally(
    () => {
      storageInitSettled = true;
    }
  );

  let recoveryInFlight = false;
  const storageRecoveryInterval = setInterval(() => {
    if (!storageInitSettled || storageReady || recoveryInFlight) return;
    recoveryInFlight = true;
    void attemptInitialStorageLoad(1, retryDelayMs).finally(() => {
      recoveryInFlight = false;
    });
  }, 15_000);
  storageRecoveryInterval.unref?.();

  const waitForInitialStorage = async (): Promise<void> => {
    if (storageInitSettled) return;
    await storageInitPromise;
  };

  const ensureStorageReady = async (): Promise<void> => {
    await waitForInitialStorage();
    if (!storageReady) {
      throw new StorageUnavailableError(
        'Хранилище данных временно недоступно. Изменения заблокированы для защиты данных.'
      );
    }
  };

  let commitQueue: Promise<unknown> = Promise.resolve();

  const commitState = (
    updater: (prev: BoardState, meta: { existed: boolean }) => BoardState | null,
    markModified = true
  ): Promise<BoardState> => {
    const run = commitQueue.then(async () => {
      await ensureStorageReady();
      let result: CommitTransactionResult;
      try {
        result = await repository.commitTransaction((prev, meta) => {
          const next = updater(prev, meta);
          if (next === null) {
            return null;
          }
          const todayKey = getAlmatyDateKey(0);
          const activeDutyDateKey = getActiveDutyDateKey(0);
          return {
            ...next,
            rssNews: Array.isArray(next.rssNews) ? next.rssNews.slice(0, MAX_RSS_NEWS_ITEMS) : [],
            dismissedRssIds: Array.isArray(next.dismissedRssIds)
              ? next.dismissedRssIds.slice(-MAX_DISMISSED_RSS_IDS)
              : [],
            personnel: Array.isArray(next.personnel) ? next.personnel : [],
            dutySchedules: pruneExpiredDutySchedules(
              Array.isArray(next.dutySchedules) ? next.dutySchedules : [],
              activeDutyDateKey
            ),
            dailySchedules: pruneExpiredDailySchedules(
              Array.isArray(next.dailySchedules) ? next.dailySchedules : [],
              todayKey
            ),
            photos: Array.isArray(next.photos) ? next.photos.slice(0, MAX_BOARD_PHOTOS) : [],
            battalionEvents: Array.isArray(next.battalionEvents)
              ? next.battalionEvents.slice(0, MAX_BATTALION_EVENTS)
              : [],
            updatedAt: Math.max(Date.now(), (prev.updatedAt ?? 0) + 1),
            isUserModified: markModified ? true : Boolean(next.isUserModified),
          };
        });
      } catch (saveError) {
        if (
          saveError instanceof ApiValidationError ||
          saveError instanceof HydrateConflictError ||
          saveError instanceof BackupValidationError ||
          saveError instanceof StorageUnavailableError
        ) {
          throw saveError;
        }
        console.error(
          `[Storage:${repository.backend}] Save transaction failed; keeping previous in-memory state intact:`,
          saveError
        );
        throw new StorageUnavailableError(
          'Не удалось записать изменения в хранилище. Предыдущее состояние сохранено.'
        );
      }

      if (!result.committed) {
        if (result.existed) {
          storageHasPersistedDoc = true;
        }
        latestDocSizeBytes = result.docSizeBytes;
        boardState = result.state;
        return boardState;
      }

      hasCommittedMutation = true;
      storageHasPersistedDoc = true;
      latestDocSizeBytes = result.docSizeBytes;
      boardState = result.state;
      broadcastState('update');
      void ensureDailyBackupIfNeeded(true);
      return boardState;
    });
    commitQueue = run.catch(() => undefined);
    return run;
  };

  let rssSyncInFlight = false;

  const syncRssNewsOnce = async (): Promise<{
    ok: boolean;
    addedCount: number;
    warning?: string;
    failedSources?: string[];
    error?: string;
  }> => {
    if (rssSyncInFlight) {
      return { ok: true, addedCount: 0 };
    }
    rssSyncInFlight = true;
    try {
      await ensureStorageReady();
      const sources = getConfiguredRssSources();
      if (sources.length === 0) {
        return { ok: true, addedCount: 0 };
      }

      const fetchResult = await fetchAllRssNews(sources);
      const failedSources = fetchResult.failures.map((f) => f.sourceName);

      if (fetchResult.failures.length > 0) {
        console.warn(
          `[RSS] ${fetchResult.failures.length}/${fetchResult.totalSources} feed(s) unavailable (${fetchResult.failures
            .map((f) => `${f.sourceId}: ${f.error}`)
            .join('; ')}); keeping existing items for failed categories.`
        );
      }

      if (fetchResult.succeededSources === 0) {
        return {
          ok: false,
          addedCount: 0,
          failedSources,
          error: 'Источники новостей временно недоступны. Сохранённые новости оставлены.',
        };
      }

      let addedCount = 0;
      const preview = mergeRssNewsItems({
        existing: boardState.rssNews,
        incoming: fetchResult.items,
        dismissedIds: boardState.dismissedRssIds,
        limit: MAX_RSS_NEWS_ITEMS,
        succeededCategories: fetchResult.succeededCategories,
      });

      if (preview.changed) {
        const nextState = await commitState((prev) => {
          const merged = mergeRssNewsItems({
            existing: prev.rssNews,
            incoming: fetchResult.items,
            dismissedIds: prev.dismissedRssIds,
            limit: MAX_RSS_NEWS_ITEMS,
            succeededCategories: fetchResult.succeededCategories,
          });
          if (!merged.changed) {
            addedCount = 0;
            return null;
          }
          addedCount = merged.addedCount;
          return {
            ...prev,
            rssNews: merged.items,
          };
        }, false);
        if (addedCount > 0) {
          console.log(
            `[RSS] Added ${addedCount} new item(s); stored total=${nextState.rssNews.length}`
          );
        }
      }

      const warning =
        failedSources.length > 0
          ? `Часть источников временно недоступна (${failedSources.slice(0, 3).join(', ')}${
              failedSources.length > 3 ? ` и ещё ${failedSources.length - 3}` : ''
            }). Остальные ленты обновлены.`
          : undefined;

      return {
        ok: true,
        addedCount,
        ...(failedSources.length > 0 ? { failedSources } : {}),
        ...(warning ? { warning } : {}),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown RSS sync error';
      console.warn(
        `[RSS] Sync error (${message}); keeping existing ${boardState.rssNews.length} item(s).`
      );
      return { ok: false, addedCount: 0, error: message };
    } finally {
      rssSyncInFlight = false;
    }
  };

  const rssAutoSyncEnabled = process.env.MOD_RSS_AUTO_SYNC !== 'false';
  if (rssAutoSyncEnabled) {
    void storageInitPromise.then(() => {
      if (storageReady) {
        return syncRssNewsOnce();
      }
      return undefined;
    });
  }

  const rssPollInterval = rssAutoSyncEnabled
    ? setInterval(() => {
        void syncRssNewsOnce();
      }, MOD_RSS_POLL_INTERVAL_MS)
    : undefined;
  rssPollInterval?.unref?.();

  const dailyBackupInterval = setInterval(() => {
    void ensureDailyBackupIfNeeded(false);
  }, 6 * 60 * 60 * 1000);
  dailyBackupInterval.unref?.();

  const pruneExpiredIfNeeded = async () => {
    await waitForInitialStorage();
    if (!storageReady) return;
    const todayKey = getAlmatyDateKey(0);
    const activeDutyDateKey = getActiveDutyDateKey(0);
    const hasExpiredDuty = boardState.dutySchedules.some((item) => item.date < activeDutyDateKey);
    const hasExpiredDaily = boardState.dailySchedules.some((item) => item.date < todayKey);
    if (!hasExpiredDuty && !hasExpiredDaily) {
      return;
    }
    try {
      await commitState((prev) => {
        const latestToday = getAlmatyDateKey(0);
        const latestActiveDutyDateKey = getActiveDutyDateKey(0);
        const prunedDuty = pruneExpiredDutySchedules(prev.dutySchedules, latestActiveDutyDateKey);
        const prunedDaily = pruneExpiredDailySchedules(prev.dailySchedules, latestToday);
        if (
          prunedDuty.length === prev.dutySchedules.length &&
          prunedDaily.length === prev.dailySchedules.length
        ) {
          return null;
        }
        return {
          ...prev,
          dutySchedules: prunedDuty,
          dailySchedules: prunedDaily,
        };
      }, false);
    } catch (error) {
      console.error('[SchedulePrune] Failed to prune expired schedules:', error);
    }
  };

  const dutyPruneInterval = setInterval(() => {
    void pruneExpiredIfNeeded();
  }, 60_000);
  dutyPruneInterval.unref?.();

  // REST + SSE API routes
  app.get('/api/board/storage-status', async (_req: Request, res: Response) => {
    await waitForInitialStorage();
    const cloudRun = isCloudRunRuntime();
    const cloudRunProd = isCloudRunProduction();
    const kService = process.env.K_SERVICE?.trim() || '';
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ready: storageReady,
      backend: repository.backend,
      backupBackend: backupRepository.backend,
      isCloudRun: cloudRun,
      isCloudRunProd: cloudRunProd,
      isEphemeralStorage: repository.backend === 'file',
      isSharedPreview: kService.startsWith('ais-pre-'),
      r2Configured: isR2Configured(),
      schemaVersion: boardState.schemaVersion ?? CURRENT_BOARD_SCHEMA_VERSION,
      docSizeBytes: latestDocSizeBytes,
      maxDocBytes: repository.backend === 'firestore' ? 1_048_576 : null,
      error: storageInitError,
      summary: computeBackupSummary(boardState),
    });
  });

  app.get('/api/board', async (_req: Request, res: Response) => {
    try {
      await ensureStorageReady();
      await pruneExpiredIfNeeded();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json(boardState);
    } catch (error) {
      sendRouteError(res, error, 'Хранилище данных временно недоступно');
    }
  });

  app.get('/api/board/stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
      sseClients.delete(res);
    });

    await waitForInitialStorage();
    if (closed) return;

    if (!storageReady) {
      res.write(
        `event: storage_error\ndata: ${JSON.stringify({
          error: storageInitError || 'Хранилище данных временно недоступно',
        })}\n\n`
      );
      clearInterval(heartbeat);
      res.end();
      return;
    }

    await pruneExpiredIfNeeded();
    if (closed) return;

    sseClients.add(res);
    broadcastState('init', res);
  });

  app.post('/api/board/announcements', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    const rawPriority = body?.priority as Priority;

    if (!rawMessage || rawMessage.length > 2000) {
      res.status(400).json({ error: 'Некорректный текст объявления' });
      return;
    }
    if (!VALID_PRIORITIES.has(rawPriority)) {
      res.status(400).json({ error: 'Некорректный приоритет' });
      return;
    }

    const rawTitle = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
    const rawDept =
      typeof body?.department === 'string' ? body.department.trim().slice(0, 120) : '';
    const clientId =
      typeof body?.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(body.id)
        ? body.id
        : `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      const nextState = await commitState((prev) => {
        // Idempotent guard against duplicate client submissions
        if (prev.announcements.some((item) => item.id === clientId)) {
          return null;
        }
        const newItem: Announcement = {
          id: clientId,
          title: rawTitle || undefined,
          message: rawMessage,
          priority: rawPriority,
          department: rawDept || 'Оперативный дежурный',
          createdAt:
            typeof body?.createdAt === 'string' && !Number.isNaN(Date.parse(body.createdAt))
              ? body.createdAt
              : new Date().toISOString(),
        };
        return {
          ...prev,
          announcements: [newItem, ...prev.announcements],
        };
      });

      res.status(201).json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist announcement creation:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.patch('/api/board/announcements/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    const rawPriority = body?.priority as Priority;

    if (!rawMessage || rawMessage.length > 2000) {
      res.status(400).json({ error: 'Некорректный текст объявления' });
      return;
    }
    if (!VALID_PRIORITIES.has(rawPriority)) {
      res.status(400).json({ error: 'Некорректный приоритет' });
      return;
    }

    const rawTitle = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
    const rawDept =
      typeof body?.department === 'string' ? body.department.trim().slice(0, 120) : '';

    try {
      const nextState = await commitState((prev) => ({
        ...prev,
        announcements: prev.announcements.map((item) =>
          item.id === id
            ? {
                ...item,
                title: rawTitle || undefined,
                message: rawMessage,
                priority: rawPriority,
                department: rawDept || 'Оперативный дежурный',
              }
            : item
        ),
      }));

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to persist announcement update (${id}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.delete('/api/board/announcements/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }
    try {
      const nextState = await commitState((prev) => ({
        ...prev,
        announcements: prev.announcements.filter((item) => item.id !== id),
      }));
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to persist announcement deletion (${id}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.post('/api/board/mode', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const mode = body?.displayMode as DisplayMode;
    if (!VALID_MODES.has(mode)) {
      res.status(400).json({ error: 'Некорректный режим отображения' });
      return;
    }
    try {
      const nextState = await commitState((prev) => ({
        ...prev,
        displayMode: mode,
      }));
      res.json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist display mode change:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.get('/api/videos/upload-status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      enabled: isR2Configured(),
      maxSizeBytes: MAX_VIDEO_UPLOAD_BYTES,
    });
  });

  app.post('/api/videos/presign', async (req: Request, res: Response) => {
    if (!isR2Configured()) {
      res.status(503).json({
        error: 'Загрузка в Cloudflare R2 не настроена на сервере (отсутствуют переменные R2_*).',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const filename = typeof body?.filename === 'string' ? body.filename.trim().slice(0, 255) : '';
    const contentType =
      typeof body?.contentType === 'string' ? body.contentType.trim().slice(0, 100) : '';
    const sizeBytes = typeof body?.sizeBytes === 'number' ? body.sizeBytes : Number.NaN;

    try {
      const presigned = await createPresignedVideoUpload({
        filename,
        contentType,
        sizeBytes,
      });
      res.json(presigned);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Не удалось подготовить загрузку видео';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/board/videos', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!isSafeVideoUrl(rawUrl)) {
      res.status(400).json({ error: 'Недопустимый URL видеоролика' });
      return;
    }
    const rawTitle = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
    const kind = detectVideoKind(rawUrl);
    const fallbackTitle =
      kind === 'youtube'
        ? 'Видеоролик YouTube'
        : `Видеофайл (${rawUrl.split('/').pop()?.split('?')[0] || 'поток'})`;

    const clientId =
      typeof body?.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(body.id)
        ? body.id
        : `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const storageKey = isSafeR2StorageKey(body?.storageKey)
      ? body.storageKey.trim()
      : extractR2StorageKeyFromUrl(rawUrl);

    const sizeBytes =
      typeof body?.sizeBytes === 'number' &&
      Number.isFinite(body.sizeBytes) &&
      body.sizeBytes > 0 &&
      body.sizeBytes <= MAX_VIDEO_UPLOAD_BYTES
        ? Math.round(body.sizeBytes)
        : undefined;

    const mimeType =
      typeof body?.mimeType === 'string' &&
      body.mimeType.trim().toLowerCase().startsWith('video/') &&
      body.mimeType.trim().length <= 64
        ? body.mimeType.trim().toLowerCase()
        : undefined;

    try {
      const nextState = await commitState((prev) => {
        if (prev.videos.some((v) => v.id === clientId)) {
          return null;
        }
        const newVideo: VideoItem = {
          id: clientId,
          title: rawTitle || fallbackTitle,
          url: rawUrl,
          kind,
          durationSec: kind === 'youtube' ? 120 : undefined,
          addedAt: new Date().toISOString(),
          ...(storageKey ? { storageKey } : {}),
          ...(sizeBytes ? { sizeBytes } : {}),
          ...(mimeType ? { mimeType } : {}),
        };
        return {
          ...prev,
          videos: [...prev.videos, newVideo],
        };
      });

      res.status(201).json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist video addition:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.delete('/api/board/videos/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }
    try {
      let removedVideo: VideoItem | undefined;
      const nextState = await commitState((prev) => {
        removedVideo = prev.videos.find((v) => v.id === id);
        if (!removedVideo) {
          return null;
        }
        const filtered = prev.videos.filter((v) => v.id !== id);
        const safeIndex =
          filtered.length === 0 ? 0 : Math.min(prev.activeVideoIndex, filtered.length - 1);
        return {
          ...prev,
          videos: filtered,
          activeVideoIndex: safeIndex,
        };
      });

      await deleteStoredVideoAsset(removedVideo, {
        backupRepository,
        liveState: nextState,
      });

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to persist video deletion (${id}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.post('/api/board/videos/select', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const direction = body?.direction;
    const index = body?.index;

    try {
      const nextState = await commitState((prev) => {
        if (prev.videos.length === 0) {
          return prev.activeVideoIndex === 0 ? null : { ...prev, activeVideoIndex: 0 };
        }
        if (direction === 'next') {
          return {
            ...prev,
            activeVideoIndex: (prev.activeVideoIndex + 1) % prev.videos.length,
          };
        }
        if (direction === 'prev') {
          return {
            ...prev,
            activeVideoIndex:
              (prev.activeVideoIndex - 1 + prev.videos.length) % prev.videos.length,
          };
        }
        if (typeof index === 'number' && Number.isInteger(index)) {
          const wrapped =
            ((index % prev.videos.length) + prev.videos.length) % prev.videos.length;
          return {
            ...prev,
            activeVideoIndex: wrapped,
          };
        }
        return null;
      });

      res.json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist active video selection:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.post('/api/board/ticker', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (typeof body?.tickerText !== 'string') {
      res.status(400).json({ error: 'Некорректный текст бегущей строки' });
      return;
    }
    const rawText = body.tickerText.trim();
    if (rawText.length > 1000) {
      res.status(400).json({ error: 'Некорректный текст бегущей строки' });
      return;
    }
    try {
      const nextState = await commitState((prev) => ({
        ...prev,
        tickerText: rawText,
      }));
      res.json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist ticker update:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  // Personnel Directory CRUD routes
  app.post('/api/board/personnel', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rank = typeof body?.rank === 'string' ? body.rank.trim().slice(0, 60) : '';
    const lastName = typeof body?.lastName === 'string' ? body.lastName.trim().slice(0, 80) : '';
    const firstName =
      typeof body?.firstName === 'string' ? body.firstName.trim().slice(0, 80) : '';
    const middleName =
      typeof body?.middleName === 'string' ? body.middleName.trim().slice(0, 80) : '';

    if (!rank || !lastName || !firstName) {
      res.status(400).json({ error: 'Укажите воинское звание, фамилию и имя' });
      return;
    }

    const rawBirth = typeof body?.birthMonthDay === 'string' ? body.birthMonthDay.trim() : '';
    if (rawBirth && !isValidBirthMonthDay(rawBirth)) {
      res.status(400).json({ error: 'Некорректная дата рождения (укажите день и месяц)' });
      return;
    }
    const birthMonthDay = normalizeBirthMonthDay(rawBirth);

    const clientId =
      typeof body?.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(body.id)
        ? body.id
        : `pers-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      const nextState = await commitState((prev) => {
        if (prev.personnel.some((p) => p.id === clientId)) {
          return null;
        }
        const member: PersonnelMember = {
          id: clientId,
          rank,
          lastName,
          firstName,
          middleName,
          ...(birthMonthDay ? { birthMonthDay } : {}),
          createdAt:
            typeof body?.createdAt === 'string' && !Number.isNaN(Date.parse(body.createdAt))
              ? body.createdAt
              : new Date().toISOString(),
        };
        return {
          ...prev,
          personnel: [...prev.personnel, member],
        };
      });

      res.status(201).json(nextState);
    } catch (error) {
      console.error('[API] Failed to add personnel member:', error);
      sendRouteError(res, error, 'Не удалось сохранить справочник военнослужащих');
    }
  });

  app.patch('/api/board/personnel/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rank = typeof body?.rank === 'string' ? body.rank.trim().slice(0, 60) : '';
    const lastName = typeof body?.lastName === 'string' ? body.lastName.trim().slice(0, 80) : '';
    const firstName =
      typeof body?.firstName === 'string' ? body.firstName.trim().slice(0, 80) : '';
    const middleName =
      typeof body?.middleName === 'string' ? body.middleName.trim().slice(0, 80) : '';

    if (!rank || !lastName || !firstName) {
      res.status(400).json({ error: 'Укажите воинское звание, фамилию и имя' });
      return;
    }

    const hasBirthField = Object.prototype.hasOwnProperty.call(body ?? {}, 'birthMonthDay');
    const rawBirth = typeof body?.birthMonthDay === 'string' ? body.birthMonthDay.trim() : '';
    if (hasBirthField && rawBirth && !isValidBirthMonthDay(rawBirth)) {
      res.status(400).json({ error: 'Некорректная дата рождения (укажите день и месяц)' });
      return;
    }
    const nextBirthMonthDay = normalizeBirthMonthDay(rawBirth);

    try {
      const nextState = await commitState((prev) => {
        const exists = prev.personnel.some((p) => p.id === id);
        if (!exists) {
          throw new ApiValidationError('Военнослужащий не найден в справочнике');
        }
        return {
          ...prev,
          personnel: prev.personnel.map((item) => {
            if (item.id !== id) return item;
            const effectiveBirth = hasBirthField ? nextBirthMonthDay : item.birthMonthDay;
            return {
              id: item.id,
              rank,
              lastName,
              firstName,
              middleName,
              ...(effectiveBirth ? { birthMonthDay: effectiveBirth } : {}),
              createdAt: item.createdAt,
            };
          }),
        };
      });
      res.json(nextState);
    } catch (error) {
      if (error instanceof ApiValidationError) {
        res.status(404).json({ error: error.message });
        return;
      }
      console.error(`[API] Failed to update personnel member (${id}):`, error);
      sendRouteError(res, error, 'Не удалось обновить данные военнослужащего');
    }
  });

  app.patch('/api/board/personnel/:id/birthday', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawBirth = typeof body?.birthMonthDay === 'string' ? body.birthMonthDay.trim() : '';
    if (rawBirth && !isValidBirthMonthDay(rawBirth)) {
      res.status(400).json({ error: 'Некорректная дата рождения (укажите день и месяц)' });
      return;
    }
    const nextBirth = normalizeBirthMonthDay(rawBirth);

    try {
      const nextState = await commitState((prev) => {
        const exists = prev.personnel.some((p) => p.id === id);
        if (!exists) {
          throw new ApiValidationError('Военнослужащий не найден в справочнике');
        }
        return {
          ...prev,
          personnel: prev.personnel.map((item) => {
            if (item.id !== id) return item;
            const { birthMonthDay: _removed, ...rest } = item;
            return nextBirth ? { ...rest, birthMonthDay: nextBirth } : rest;
          }),
        };
      });
      res.json(nextState);
    } catch (error) {
      if (error instanceof ApiValidationError) {
        res.status(404).json({ error: error.message });
        return;
      }
      console.error(`[API] Failed to update personnel birthday (${id}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить дату рождения');
    }
  });

  app.delete('/api/board/personnel/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор' });
      return;
    }

    try {
      let removedPhotos: BoardPhoto[] = [];
      const nextState = await commitState((prev) => {
        const activeDutyDateKey = getActiveDutyDateKey(0);
        const activeSchedules = pruneExpiredDutySchedules(prev.dutySchedules, activeDutyDateKey);
        for (const schedule of activeSchedules) {
          for (const [groupKey, list] of Object.entries(schedule.groups)) {
            if (!Array.isArray(list)) continue;
            if (list.some((slot) => slot.personnelId === id)) {
              const groupTitle = isValidDutyGroupKey(groupKey)
                ? DUTY_GROUP_MAP[groupKey].title
                : groupKey;
              throw new ApiValidationError(
                `Нельзя удалить военнослужащего: он назначен на ${formatDutyDateShort(schedule.date)} (${groupTitle}). Сначала замените его в наряде.`
              );
            }
          }
        }
        removedPhotos = prev.photos.filter(
          (photo) => photo.category === 'personnel' && photo.personnelId === id
        );
        return {
          ...prev,
          personnel: prev.personnel.filter((item) => item.id !== id),
          photos: prev.photos.filter(
            (photo) => !(photo.category === 'personnel' && photo.personnelId === id)
          ),
        };
      });

      for (const removed of removedPhotos) {
        await deleteStoredPhotoAsset(removed, {
          backupRepository,
          liveState: nextState,
        });
      }

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to delete personnel member (${id}):`, error);
      sendRouteError(res, error, 'Не удалось удалить военнослужащего');
    }
  });

  // Duty Schedule routes
  app.put('/api/board/duty-schedules/:date/:groupKey', async (req: Request, res: Response) => {
    const date = req.params.date;
    const groupKey = req.params.groupKey;

    if (!isValidDateKey(date)) {
      res.status(400).json({ error: 'Некорректная дата наряда (ожидается YYYY-MM-DD)' });
      return;
    }

    const activeDutyDateKey = getActiveDutyDateKey(0);
    if (date < activeDutyDateKey) {
      res.status(400).json({ error: 'Нельзя создавать или изменять наряды за прошедшие даты' });
      return;
    }

    if (!isValidDutyGroupKey(groupKey)) {
      res.status(400).json({ error: 'Некорректный тип наряда' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawAssignments = Array.isArray(body?.assignments) ? body.assignments : [];
    const parsedAssignments: DutySlotAssignment[] = rawAssignments
      .filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'
      )
      .map((item) => ({
        slotId: typeof item.slotId === 'string' ? item.slotId.trim() : '',
        personnelId: typeof item.personnelId === 'string' ? item.personnelId.trim() : '',
      }));

    try {
      const nextState = await commitState((prev) => {
        const activeSchedules = pruneExpiredDutySchedules(prev.dutySchedules, getActiveDutyDateKey(0));
        const validation = validateDutyGroupAssignments({
          date,
          groupKey,
          assignments: parsedAssignments,
          personnel: prev.personnel,
          existingSchedules: activeSchedules,
        });

        if (!validation.ok) {
          throw new ApiValidationError(validation.error || 'Ошибка проверки наряда');
        }

        const existingIndex = activeSchedules.findIndex((s) => s.date === date);
        const nowIso = new Date().toISOString();

        let nextSchedules: DutyDaySchedule[];
        if (existingIndex === -1) {
          nextSchedules = [
            ...activeSchedules,
            {
              date,
              groups: {
                [groupKey]: validation.normalizedAssignments,
              },
              updatedAt: nowIso,
            },
          ];
        } else {
          nextSchedules = activeSchedules.map((s, idx) =>
            idx === existingIndex
              ? {
                  ...s,
                  groups: {
                    ...s.groups,
                    [groupKey]: validation.normalizedAssignments,
                  },
                  updatedAt: nowIso,
                }
              : s
          );
        }

        return {
          ...prev,
          dutySchedules: nextSchedules,
        };
      });

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to save duty schedule (${date}/${groupKey}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить наряд');
    }
  });

  app.delete('/api/board/duty-schedules/:date/:groupKey', async (req: Request, res: Response) => {
    const date = req.params.date;
    const groupKey = req.params.groupKey;

    if (!isValidDateKey(date) || !isValidDutyGroupKey(groupKey)) {
      res.status(400).json({ error: 'Некорректные параметры наряда' });
      return;
    }

    try {
      const nextState = await commitState((prev) => {
        const activeSchedules = pruneExpiredDutySchedules(prev.dutySchedules, getActiveDutyDateKey(0));
        const nextSchedules = activeSchedules
          .map((schedule) => {
            if (schedule.date !== date) return schedule;
            const nextGroups = { ...schedule.groups };
            delete nextGroups[groupKey];
            return {
              ...schedule,
              groups: nextGroups,
              updatedAt: new Date().toISOString(),
            };
          })
          .filter((schedule) => Object.keys(schedule.groups).length > 0);

        return {
          ...prev,
          dutySchedules: nextSchedules,
        };
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to delete duty group (${date}/${groupKey}):`, error);
      sendRouteError(res, error, 'Не удалось удалить наряд');
    }
  });

  // Daily Schedule routes
  app.put('/api/board/daily-schedules/:date', async (req: Request, res: Response) => {
    const date = req.params.date;
    if (!isValidDateKey(date)) {
      res.status(400).json({ error: 'Некорректная дата расписания (ожидается YYYY-MM-DD)' });
      return;
    }

    const todayKey = getAlmatyDateKey(0);
    if (date < todayKey) {
      res.status(400).json({ error: 'Нельзя изменять распорядок дня за прошедшие даты' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (!Array.isArray(body?.items)) {
      res.status(400).json({ error: 'Ожидается список мероприятий распорядка дня' });
      return;
    }
    if (body.items.length > MAX_DAILY_ITEMS_PER_DAY) {
      res.status(400).json({
        error: `Максимум ${MAX_DAILY_ITEMS_PER_DAY} мероприятий на один день`,
      });
      return;
    }

    const validatedItems: DailyScheduleItem[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < body.items.length; i += 1) {
      const raw = body.items[i] as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        res.status(400).json({ error: `Некорректная запись мероприятия №${i + 1}` });
        return;
      }
      const rawTime = typeof raw.time === 'string' ? raw.time.trim() : '';
      const rawTitle = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
      if (!isValidTimeHHMM(rawTime)) {
        res.status(400).json({
          error: `Укажите корректное время в формате ЧЧ:ММ для мероприятия №${i + 1}`,
        });
        return;
      }
      if (!rawTitle) {
        res.status(400).json({
          error: `Укажите название мероприятия №${i + 1}`,
        });
        return;
      }
      let itemId =
        typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(raw.id.trim())
          ? raw.id.trim()
          : `ds-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      if (seenIds.has(itemId)) {
        itemId = `ds-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      }
      seenIds.add(itemId);
      validatedItems.push({
        id: itemId,
        time: rawTime,
        title: rawTitle,
      });
    }

    try {
      const nextState = await commitState((prev) => {
        const activeDaily = pruneExpiredDailySchedules(prev.dailySchedules, getAlmatyDateKey(0));
        const withoutDate = activeDaily.filter((s) => s.date !== date);
        const nextDaily: DailyDaySchedule[] =
          validatedItems.length === 0
            ? withoutDate
            : [
                ...withoutDate,
                {
                  date,
                  items: validatedItems,
                  updatedAt: new Date().toISOString(),
                },
              ].sort((a, b) => a.date.localeCompare(b.date));

        return {
          ...prev,
          dailySchedules: nextDaily,
        };
      });

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to save daily schedule (${date}):`, error);
      sendRouteError(res, error, 'Не удалось сохранить распорядок дня');
    }
  });

  app.delete('/api/board/daily-schedules/:date', async (req: Request, res: Response) => {
    const date = req.params.date;
    if (!isValidDateKey(date)) {
      res.status(400).json({ error: 'Некорректная дата расписания' });
      return;
    }

    try {
      const nextState = await commitState((prev) => {
        const activeDaily = pruneExpiredDailySchedules(prev.dailySchedules, getAlmatyDateKey(0));
        return {
          ...prev,
          dailySchedules: activeDaily.filter((s) => s.date !== date),
        };
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to delete daily schedule (${date}):`, error);
      sendRouteError(res, error, 'Не удалось очистить распорядок дня');
    }
  });

  // Battalion Events ("Сейчас в батальоне") routes
  app.post('/api/board/battalion-events', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const title =
      typeof body?.title === 'string'
        ? body.title.trim().slice(0, MAX_BATTALION_EVENT_TITLE_LENGTH)
        : '';
    const startDate = typeof body?.startDate === 'string' ? body.startDate.trim() : '';
    const endDate = typeof body?.endDate === 'string' ? body.endDate.trim() : '';

    if (!title) {
      res.status(400).json({ error: 'Укажите название мероприятия' });
      return;
    }
    if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
      res.status(400).json({ error: 'Укажите корректные даты начала и окончания (YYYY-MM-DD)' });
      return;
    }
    if (!isValidBattalionDateRange(startDate, endDate)) {
      res.status(400).json({ error: 'Дата окончания не может быть раньше даты начала' });
      return;
    }

    const nowIso = new Date().toISOString();
    const rawId = typeof body?.id === 'string' ? body.id.trim() : '';
    const id =
      /^[a-zA-Z0-9_-]{3,64}$/.test(rawId)
        ? rawId
        : `be-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      const nextState = await commitState((prev) => {
        if (prev.battalionEvents.length >= MAX_BATTALION_EVENTS) {
          throw new ApiValidationError(
            `Достигнут лимит мероприятий (${MAX_BATTALION_EVENTS}). Удалите старые записи.`
          );
        }
        const safeId = prev.battalionEvents.some((item) => item.id === id)
          ? `be-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          : id;
        const created: BattalionEvent = {
          id: safeId,
          title,
          startDate,
          endDate,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          battalionEvents: [...prev.battalionEvents, created],
        };
      });
      res.status(201).json(nextState);
    } catch (error) {
      console.error('[API] Failed to add battalion event:', error);
      sendRouteError(res, error, 'Не удалось добавить мероприятие');
    }
  });

  app.patch('/api/board/battalion-events/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор мероприятия' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const hasTitle = Object.prototype.hasOwnProperty.call(body ?? {}, 'title');
    const hasStartDate = Object.prototype.hasOwnProperty.call(body ?? {}, 'startDate');
    const hasEndDate = Object.prototype.hasOwnProperty.call(body ?? {}, 'endDate');

    try {
      const nextState = await commitState((prev) => {
        const existing = prev.battalionEvents.find((item) => item.id === id);
        if (!existing) {
          throw new ApiValidationError('Мероприятие не найдено', 404);
        }

        const nextTitle = hasTitle
          ? typeof body?.title === 'string'
            ? body.title.trim().slice(0, MAX_BATTALION_EVENT_TITLE_LENGTH)
            : ''
          : existing.title;
        const nextStartDate = hasStartDate
          ? typeof body?.startDate === 'string'
            ? body.startDate.trim()
            : ''
          : existing.startDate;
        const nextEndDate = hasEndDate
          ? typeof body?.endDate === 'string'
            ? body.endDate.trim()
            : ''
          : existing.endDate;

        if (!nextTitle) {
          throw new ApiValidationError('Укажите название мероприятия');
        }
        if (!isValidDateKey(nextStartDate) || !isValidDateKey(nextEndDate)) {
          throw new ApiValidationError('Укажите корректные даты начала и окончания (YYYY-MM-DD)');
        }
        if (!isValidBattalionDateRange(nextStartDate, nextEndDate)) {
          throw new ApiValidationError('Дата окончания не может быть раньше даты начала');
        }

        const nowIso = new Date().toISOString();
        return {
          ...prev,
          battalionEvents: prev.battalionEvents.map((item) =>
            item.id === id
              ? {
                  ...item,
                  title: nextTitle,
                  startDate: nextStartDate,
                  endDate: nextEndDate,
                  updatedAt: nowIso,
                }
              : item
          ),
        };
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to update battalion event (${id}):`, error);
      sendRouteError(res, error, 'Не удалось обновить мероприятие');
    }
  });

  app.delete('/api/board/battalion-events/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор мероприятия' });
      return;
    }

    try {
      const nextState = await commitState((prev) => {
        if (!prev.battalionEvents.some((item) => item.id === id)) {
          throw new ApiValidationError('Мероприятие не найдено', 404);
        }
        return {
          ...prev,
          battalionEvents: prev.battalionEvents.filter((item) => item.id !== id),
        };
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to delete battalion event (${id}):`, error);
      sendRouteError(res, error, 'Не удалось удалить мероприятие');
    }
  });

  // Photos & Gallery routes (Cloudflare R2 + dev-only local file fallback; zero Base64 in Firestore)
  app.get('/api/photos/upload-status', (_req: Request, res: Response) => {
    const cloudRunRuntime = isCloudRunRuntime();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      r2Enabled: isR2Configured(),
      localFallbackEnabled: !cloudRunRuntime,
      isCloudRun: cloudRunRuntime,
      storageBackend: repository.backend,
      maxSizeBytes: MAX_PHOTO_UPLOAD_BYTES,
    });
  });

  app.post('/api/photos/presign', async (req: Request, res: Response) => {
    if (!isR2Configured()) {
      res.status(503).json({
        error: 'Загрузка в Cloudflare R2 не настроена на сервере (отсутствуют переменные R2_*).',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const filename = typeof body?.filename === 'string' ? body.filename.trim().slice(0, 255) : '';
    const contentType =
      typeof body?.contentType === 'string' ? body.contentType.trim().slice(0, 100) : '';
    const sizeBytes = typeof body?.sizeBytes === 'number' ? body.sizeBytes : Number.NaN;

    try {
      const presigned = await createPresignedPhotoUpload({
        filename,
        contentType,
        sizeBytes,
      });
      res.json(presigned);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Не удалось подготовить загрузку фотографии';
      res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/photos/upload-local',
    express.raw({
      type: ['image/*', 'application/octet-stream'],
      limit: MAX_PHOTO_UPLOAD_BYTES + 1024 * 64,
    }),
    async (req: Request, res: Response) => {
      if (isCloudRunRuntime()) {
        res.status(503).json({
          error:
            'Локальная загрузка фотографий отключена в Cloud Run: временный диск контейнера стирается при перезапуске и деплое. Настройте Cloudflare R2 (R2_*) или добавьте фото по внешней HTTPS-ссылке.',
        });
        return;
      }

      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!rawBuffer || rawBuffer.length === 0) {
        res.status(400).json({ error: 'Пустой файл фотографии' });
        return;
      }
      if (rawBuffer.length > MAX_PHOTO_UPLOAD_BYTES) {
        res.status(400).json({
          error: `Размер файла превышает ${Math.round(MAX_PHOTO_UPLOAD_BYTES / (1024 * 1024))} МБ`,
        });
        return;
      }

      const rawFilename =
        typeof req.query.filename === 'string' ? req.query.filename.trim().slice(0, 255) : 'photo.jpg';
      const rawContentType =
        (typeof req.query.contentType === 'string' ? req.query.contentType : '') ||
        req.header('content-type') ||
        '';
      const resolved = resolvePhotoTypeAndExt(rawFilename, rawContentType);
      if (!resolved) {
        res.status(400).json({
          error: 'Неподдерживаемый формат фото. Используйте JPEG, PNG, WebP или AVIF.',
        });
        return;
      }

      try {
        const photosDir = resolveLocalPhotosDir();
        await fs.promises.mkdir(photosDir, { recursive: true });
        const filename = `${Date.now()}-${crypto.randomUUID()}.${resolved.ext}`;
        const filePath = path.join(photosDir, filename);
        await fs.promises.writeFile(filePath, rawBuffer);
        res.status(201).json({
          publicUrl: `/api/photos/file/${filename}`,
          storageKey: `${LOCAL_PHOTO_PREFIX}${filename}`,
          contentType: resolved.contentType,
          sizeBytes: rawBuffer.length,
        });
      } catch (error) {
        console.error('[Photos] Failed to store local fallback photo:', error);
        res.status(500).json({ error: 'Не удалось сохранить файл фотографии на сервере' });
      }
    }
  );

  app.get('/api/photos/file/:filename', async (req: Request, res: Response) => {
    const filename = req.params.filename;
    if (!isSafeLocalPhotoFilename(filename)) {
      res.status(400).type('text/plain').send('Invalid filename');
      return;
    }
    const filePath = path.join(resolveLocalPhotosDir(), filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).type('text/plain').send('Photo not found');
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  app.post('/api/board/photos', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawItems = Array.isArray(body?.items) ? body.items : [body];

    if (rawItems.length === 0 || rawItems.length > 30) {
      res.status(400).json({ error: 'Передайте от 1 до 30 фотографий за один запрос' });
      return;
    }

    try {
      const nextState = await commitState((prev) => {
        const personnelIds = new Set(prev.personnel.map((p) => p.id));
        const additions: BoardPhoto[] = [];

        for (let i = 0; i < rawItems.length; i += 1) {
          const entry = rawItems[i] as Record<string, unknown> | null;
          if (!entry || typeof entry !== 'object') {
            throw new ApiValidationError(`Некорректные данные фотографии №${i + 1}`);
          }
          const rawUrl = typeof entry.url === 'string' ? entry.url.trim() : '';
          if (!isSafePhotoUrl(rawUrl)) {
            throw new ApiValidationError(
              'Недопустимый URL фотографии (Base64-строки не допускаются)'
            );
          }
          const category: PhotoCategory =
            entry.category === 'personnel' ? 'personnel' : 'team';
          const personnelId =
            category === 'personnel' && typeof entry.personnelId === 'string'
              ? entry.personnelId.trim()
              : '';
          if (category === 'personnel' && (!personnelId || !personnelIds.has(personnelId))) {
            throw new ApiValidationError('Выберите существующего военнослужащего из справочника');
          }

          const caption =
            typeof entry.caption === 'string' && entry.caption.trim().length > 0
              ? entry.caption.trim().slice(0, 160)
              : undefined;

          const rawStorageKey =
            typeof entry.storageKey === 'string' ? entry.storageKey.trim() : '';
          const storageKey =
            rawStorageKey &&
            (isSafeR2PhotoStorageKey(rawStorageKey) ||
              (rawStorageKey.startsWith(LOCAL_PHOTO_PREFIX) &&
                isSafeLocalPhotoFilename(rawStorageKey.slice(LOCAL_PHOTO_PREFIX.length))))
              ? rawStorageKey
              : extractR2PhotoStorageKeyFromUrl(rawUrl);

          const sizeBytes =
            typeof entry.sizeBytes === 'number' &&
            Number.isFinite(entry.sizeBytes) &&
            entry.sizeBytes > 0 &&
            entry.sizeBytes <= MAX_PHOTO_UPLOAD_BYTES
              ? Math.round(entry.sizeBytes)
              : undefined;

          const mimeType =
            typeof entry.mimeType === 'string' &&
            entry.mimeType.trim().toLowerCase().startsWith('image/')
              ? entry.mimeType.trim().toLowerCase().slice(0, 64)
              : undefined;

          const id =
            typeof entry.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(entry.id.trim())
              ? entry.id.trim()
              : `photo-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

          if (prev.photos.some((p) => p.id === id) || additions.some((p) => p.id === id)) {
            continue;
          }

          additions.push({
            id,
            category,
            ...(category === 'personnel' ? { personnelId } : {}),
            ...(caption ? { caption } : {}),
            url: rawUrl,
            ...(storageKey ? { storageKey } : {}),
            ...(mimeType ? { mimeType } : {}),
            ...(sizeBytes ? { sizeBytes } : {}),
            uploadedAt: new Date().toISOString(),
          });
        }

        const combined = [...additions, ...prev.photos].slice(0, MAX_BOARD_PHOTOS);
        return {
          ...prev,
          photos: combined,
        };
      });

      res.status(201).json(nextState);
    } catch (error) {
      console.error('[API] Failed to save photos:', error);
      sendRouteError(res, error, 'Не удалось сохранить фотографии');
    }
  });

  app.patch('/api/board/photos/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор фотографии' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    try {
      let replacedAsset: BoardPhoto | undefined;
      const nextState = await commitState((prev) => {
        const existing = prev.photos.find((p) => p.id === id);
        if (!existing) {
          throw new ApiValidationError('Фотография не найдена');
        }
        const personnelIds = new Set(prev.personnel.map((p) => p.id));

        const nextCategory: PhotoCategory =
          body?.category === 'personnel' || body?.category === 'team'
            ? body.category
            : existing.category;

        const nextPersonnelId =
          nextCategory === 'personnel'
            ? typeof body?.personnelId === 'string'
              ? body.personnelId.trim()
              : existing.personnelId || ''
            : undefined;

        if (
          nextCategory === 'personnel' &&
          (!nextPersonnelId || !personnelIds.has(nextPersonnelId))
        ) {
          throw new ApiValidationError('Выберите существующего военнослужащего из справочника');
        }

        const hasUrl = typeof body?.url === 'string' && body.url.trim().length > 0;
        const nextUrl = hasUrl ? (body.url as string).trim() : existing.url;
        if (!isSafePhotoUrl(nextUrl)) {
          throw new ApiValidationError('Недопустимый URL фотографии');
        }

        const urlChanged = hasUrl && nextUrl !== existing.url;
        if (urlChanged) {
          replacedAsset = existing;
        }

        const rawNextStorageKey =
          typeof body?.storageKey === 'string' ? body.storageKey.trim() : '';
        const nextStorageKey = urlChanged
          ? rawNextStorageKey &&
            (isSafeR2PhotoStorageKey(rawNextStorageKey) ||
              (rawNextStorageKey.startsWith(LOCAL_PHOTO_PREFIX) &&
                isSafeLocalPhotoFilename(rawNextStorageKey.slice(LOCAL_PHOTO_PREFIX.length))))
            ? rawNextStorageKey
            : extractR2PhotoStorageKeyFromUrl(nextUrl)
          : existing.storageKey;

        const nextSizeBytes = urlChanged
          ? typeof body?.sizeBytes === 'number' &&
            Number.isFinite(body.sizeBytes) &&
            body.sizeBytes > 0 &&
            body.sizeBytes <= MAX_PHOTO_UPLOAD_BYTES
            ? Math.round(body.sizeBytes)
            : undefined
          : existing.sizeBytes;

        const nextMimeType = urlChanged
          ? typeof body?.mimeType === 'string' &&
            body.mimeType.trim().toLowerCase().startsWith('image/')
            ? body.mimeType.trim().toLowerCase().slice(0, 64)
            : undefined
          : existing.mimeType;

        const hasCaption = Object.prototype.hasOwnProperty.call(body ?? {}, 'caption');
        const nextCaption = hasCaption
          ? typeof body?.caption === 'string' && body.caption.trim().length > 0
            ? body.caption.trim().slice(0, 160)
            : undefined
          : existing.caption;

        return {
          ...prev,
          photos: prev.photos.map((p) => {
            if (p.id !== id) return p;
            return {
              id: p.id,
              category: nextCategory,
              ...(nextCategory === 'personnel' && nextPersonnelId
                ? { personnelId: nextPersonnelId }
                : {}),
              ...(nextCaption ? { caption: nextCaption } : {}),
              url: nextUrl,
              ...(nextStorageKey ? { storageKey: nextStorageKey } : {}),
              ...(nextMimeType ? { mimeType: nextMimeType } : {}),
              ...(nextSizeBytes ? { sizeBytes: nextSizeBytes } : {}),
              uploadedAt: urlChanged ? new Date().toISOString() : p.uploadedAt,
            };
          }),
        };
      });

      if (replacedAsset) {
        await deleteStoredPhotoAsset(replacedAsset, {
          backupRepository,
          liveState: nextState,
        });
      }

      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to update photo (${id}):`, error);
      sendRouteError(res, error, 'Не удалось обновить фотографию');
    }
  });

  app.delete('/api/board/photos/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор фотографии' });
      return;
    }

    try {
      let removedPhoto: BoardPhoto | undefined;
      const nextState = await commitState((prev) => {
        removedPhoto = prev.photos.find((p) => p.id === id);
        if (!removedPhoto) {
          return null;
        }
        return {
          ...prev,
          photos: prev.photos.filter((p) => p.id !== id),
        };
      });

      await deleteStoredPhotoAsset(removedPhoto, {
        backupRepository,
        liveState: nextState,
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to delete photo (${id}):`, error);
      sendRouteError(res, error, 'Не удалось удалить фотографию');
    }
  });

  // Multi-category RSS Ticker News routes
  app.post('/api/board/rss/refresh', async (_req: Request, res: Response) => {
    try {
      await ensureStorageReady();
    } catch (error) {
      sendRouteError(res, error, 'Хранилище данных временно недоступно');
      return;
    }

    const result = await syncRssNewsOnce();
    if (!result.ok) {
      res.status(502).json({
        error:
          result.error ||
          'Источники новостей временно недоступны. Сохранённые новости оставлены.',
        ...(result.failedSources ? { failedSources: result.failedSources } : {}),
        state: boardState,
      });
      return;
    }
    res.json({
      addedCount: result.addedCount,
      ...(result.failedSources ? { failedSources: result.failedSources } : {}),
      ...(result.warning ? { warning: result.warning } : {}),
      state: boardState,
    });
  });

  app.delete('/api/board/rss/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'Некорректный идентификатор новости' });
      return;
    }
    try {
      const nextState = await commitState((prev) => {
        const target = prev.rssNews.find((item) => item.id === id);
        if (!target) return null;
        const nextDismissed = Array.from(
          new Set([
            ...prev.dismissedRssIds,
            target.id,
            target.externalId,
            normalizeRssSourceUrl(target.sourceUrl),
          ])
        ).slice(-MAX_DISMISSED_RSS_IDS);

        return {
          ...prev,
          rssNews: prev.rssNews.filter((item) => item.id !== id),
          dismissedRssIds: nextDismissed,
        };
      });
      res.json(nextState);
    } catch (error) {
      console.error(`[API] Failed to dismiss RSS item (${id}):`, error);
      sendRouteError(res, error, 'Не удалось скрыть новость');
    }
  });

  // Backup & Restore routes
  app.get('/api/board/backups', async (_req: Request, res: Response) => {
    try {
      await ensureStorageReady();
      const backups = await backupRepository.listBackups();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        current: computeBackupSummary(boardState),
        backups,
      });
    } catch (error) {
      console.error('[Backup] Failed to list backups:', error);
      sendRouteError(res, error, 'Не удалось получить список резервных копий');
    }
  });

  app.get('/api/board/backup/export', async (_req: Request, res: Response) => {
    try {
      await ensureStorageReady();
      const envelope = createBackupEnvelope(boardState, 'manual');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="board-backup-${envelope.dateKey}.json"`
      );
      res.send(JSON.stringify(envelope, null, 2));
    } catch (error) {
      console.error('[Backup] Failed to export backup:', error);
      sendRouteError(res, error, 'Не удалось экспортировать резервную копию');
    }
  });

  app.get('/api/board/backups/:id/export', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isSafeBackupId(id)) {
      res.status(400).json({ error: 'Некорректный идентификатор резервной копии' });
      return;
    }
    try {
      await ensureStorageReady();
      const found = await backupRepository.getBackup(id.trim());
      if (!found) {
        res.status(404).json({ error: 'Резервная копия не найдена' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${found.backupId}.json"`
      );
      res.send(JSON.stringify(found, null, 2));
    } catch (error) {
      console.error(`[Backup] Failed to export backup ${id}:`, error);
      sendRouteError(res, error, 'Не удалось скачать резервную копию');
    }
  });

  const resolveRawBackupFromRequest = async (
    body: Record<string, unknown> | null | undefined
  ): Promise<unknown> => {
    if (body && typeof body.backupId === 'string' && body.backupId.trim().length > 0) {
      const id = body.backupId.trim();
      if (!isSafeBackupId(id)) {
        throw new BackupValidationError('Некорректный идентификатор резервной копии');
      }
      const found = await backupRepository.getBackup(id);
      if (!found) {
        throw new ApiValidationError('Выбранная резервная копия не найдена на сервере', 404);
      }
      return found;
    }
    return body?.backup ?? body;
  };

  app.post('/api/board/backup/preview', async (req: Request, res: Response) => {
    try {
      await ensureStorageReady();
      const rawEnvelope = await resolveRawBackupFromRequest(
        req.body as Record<string, unknown> | undefined
      );
      const { envelope, normalizedState, rawDutyCount, rawDailyCount } =
        validateUploadedBackupEnvelope(rawEnvelope);
      const preview = buildBackupPreview({
        currentState: boardState,
        envelope,
        normalizedState,
        rawDutyCount,
        rawDailyCount,
      });
      res.json(preview);
    } catch (error) {
      sendRouteError(res, error, 'Не удалось проверить файл резервной копии');
    }
  });

  app.post('/api/board/backup/restore', async (req: Request, res: Response) => {
    try {
      await ensureStorageReady();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawEnvelope = await resolveRawBackupFromRequest(body);
      const { envelope, normalizedState, rawDutyCount, rawDailyCount } =
        validateUploadedBackupEnvelope(rawEnvelope);
      const preview = buildBackupPreview({
        currentState: boardState,
        envelope,
        normalizedState,
        rawDutyCount,
        rawDailyCount,
      });

      if (preview.requiresExplicitConfirmation && body.confirmOlderOverwrite !== true) {
        res.status(409).json({
          error:
            'Выбранная резервная копия старше текущего состояния или уменьшает количество записей. Подтвердите перезапись.',
          requiresExplicitConfirmation: true,
          preview,
        });
        return;
      }

      // Mandatory pre-restore backup before touching live boardState
      let preRestoreEnvelope: BoardBackupEnvelope;
      try {
        preRestoreEnvelope = await saveBackupSerialized(boardState, 'pre-restore');
      } catch (backupError) {
        console.error('[Backup] Failed to save pre-restore snapshot; aborting restore:', backupError);
        throw new StorageUnavailableError(
          'Не удалось создать страховочную копию (pre-restore) перед восстановлением. Восстановление отменено.'
        );
      }

      const nextState = await commitState(
        () => ({
          ...normalizedState,
          isUserModified:
            Boolean(normalizedState.isUserModified) ||
            normalizedState.personnel.length > 0 ||
            normalizedState.photos.length > 0 ||
            normalizedState.dutySchedules.length > 0 ||
            normalizedState.dailySchedules.length > 0 ||
            normalizedState.battalionEvents.length > 0 ||
            normalizedState.announcements.length > 0 ||
            normalizedState.videos.length > 0,
        }),
        false
      );

      res.json({
        ok: true,
        preRestoreBackupId: preRestoreEnvelope.backupId,
        preview,
        state: nextState,
      });
    } catch (error) {
      console.error('[Backup] Failed to restore backup:', error);
      sendRouteError(res, error, 'Не удалось восстановить состояние из резервной копии');
    }
  });

  app.post('/api/board/hydrate', async (req: Request, res: Response) => {
    try {
      await ensureStorageReady();
    } catch (error) {
      sendRouteError(res, error, 'Хранилище данных временно недоступно');
      return;
    }

    // Never allow client cache to overwrite persisted or modified server state
    if (storageHasPersistedDoc || boardState.isUserModified || (boardState.updatedAt ?? 0) > 0) {
      res.status(409).json({
        error:
          'На сервере уже сохранено актуальное состояние. Перезапись из локального кэша браузера заблокирована.',
        state: boardState,
      });
      return;
    }

    const body = req.body as Partial<BoardState>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Некорректные данные состояния' });
      return;
    }
    if (!body.isUserModified || typeof body.updatedAt !== 'number' || body.updatedAt <= 0) {
      res.status(400).json({
        error: 'Локальное состояние не содержит подтверждённых пользовательских изменений',
      });
      return;
    }

    const sanitizedAnnouncements: Announcement[] = Array.isArray(body.announcements)
      ? body.announcements
          .filter(
            (a): a is Announcement =>
              Boolean(a) &&
              typeof a.id === 'string' &&
              typeof a.message === 'string' &&
              a.message.trim().length > 0 &&
              VALID_PRIORITIES.has(a.priority)
          )
          .slice(0, 200)
          .map((a) => ({
            id: a.id.slice(0, 64),
            title: typeof a.title === 'string' ? a.title.trim().slice(0, 200) || undefined : undefined,
            message: a.message.trim().slice(0, 2000),
            priority: a.priority,
            department:
              typeof a.department === 'string'
                ? a.department.trim().slice(0, 120) || 'Оперативный дежурный'
                : 'Оперативный дежурный',
            createdAt:
              typeof a.createdAt === 'string' && !Number.isNaN(Date.parse(a.createdAt))
                ? a.createdAt
                : new Date().toISOString(),
          }))
      : boardState.announcements;

    const sanitizedVideos: VideoItem[] = Array.isArray(body.videos)
      ? body.videos
          .filter(
            (v): v is VideoItem =>
              Boolean(v) &&
              typeof v.id === 'string' &&
              typeof v.url === 'string' &&
              isSafeVideoUrl(v.url)
          )
          .slice(0, 100)
          .map((v) => ({
            id: v.id.slice(0, 64),
            title:
              typeof v.title === 'string' && v.title.trim().length > 0
                ? v.title.trim().slice(0, 200)
                : 'Видеоролик',
            url: v.url.trim(),
            kind: detectVideoKind(v.url),
            durationSec: typeof v.durationSec === 'number' ? v.durationSec : undefined,
            ...(isSafeR2StorageKey(v.storageKey) ? { storageKey: v.storageKey.trim() } : {}),
            ...(typeof v.sizeBytes === 'number' &&
            Number.isFinite(v.sizeBytes) &&
            v.sizeBytes > 0 &&
            v.sizeBytes <= MAX_VIDEO_UPLOAD_BYTES
              ? { sizeBytes: Math.round(v.sizeBytes) }
              : {}),
            ...(typeof v.mimeType === 'string' &&
            v.mimeType.trim().toLowerCase().startsWith('video/') &&
            v.mimeType.trim().length <= 64
              ? { mimeType: v.mimeType.trim().toLowerCase() }
              : {}),
            addedAt:
              typeof v.addedAt === 'string' && !Number.isNaN(Date.parse(v.addedAt))
                ? v.addedAt
                : new Date().toISOString(),
          }))
      : boardState.videos;

    const nextMode: DisplayMode =
      body.displayMode && VALID_MODES.has(body.displayMode)
        ? body.displayMode
        : boardState.displayMode;

    const nextTicker =
      typeof body.tickerText === 'string'
        ? body.tickerText.trim().slice(0, 1000)
        : boardState.tickerText;

    const safeIndex =
      sanitizedVideos.length === 0
        ? 0
        : typeof body.activeVideoIndex === 'number' && body.activeVideoIndex >= 0
          ? body.activeVideoIndex % sanitizedVideos.length
          : 0;

    try {
      const nextState = await commitState(
        (prev, meta) => {
          if (meta.existed || prev.isUserModified || (prev.updatedAt ?? 0) > 0) {
            throw new HydrateConflictError(prev);
          }
          const normalizedDutyAndRssPayload = normalizeBoardState({
            personnel: body.personnel,
            dutySchedules: body.dutySchedules,
            dailySchedules: body.dailySchedules,
            photos: body.photos,
            battalionEvents: body.battalionEvents,
            rssNews: prev.rssNews.length > 0 ? prev.rssNews : body.rssNews,
            dismissedRssIds:
              prev.dismissedRssIds.length > 0
                ? prev.dismissedRssIds
                : body.dismissedRssIds,
          });
          return {
            announcements: sanitizedAnnouncements,
            videos: sanitizedVideos,
            displayMode: nextMode,
            activeVideoIndex: safeIndex,
            tickerText: nextTicker,
            rssNews: normalizedDutyAndRssPayload.rssNews,
            dismissedRssIds: normalizedDutyAndRssPayload.dismissedRssIds,
            personnel: normalizedDutyAndRssPayload.personnel,
            dutySchedules: normalizedDutyAndRssPayload.dutySchedules,
            dailySchedules: normalizedDutyAndRssPayload.dailySchedules,
            photos: normalizedDutyAndRssPayload.photos,
            battalionEvents: normalizedDutyAndRssPayload.battalionEvents,
          };
        },
        true
      );

      res.json(nextState);
    } catch (error) {
      if (!(error instanceof HydrateConflictError)) {
        console.error('[API] Failed to persist state hydration:', error);
      }
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  app.post('/api/board/reset', async (_req: Request, res: Response) => {
    try {
      await ensureStorageReady();

      // Mandatory pre-reset backup before clearing announcements/videos/ticker
      try {
        await saveBackupSerialized(boardState, 'pre-reset');
      } catch (backupError) {
        console.error('[Backup] Failed to save pre-reset snapshot; aborting reset:', backupError);
        throw new StorageUnavailableError(
          'Не удалось создать страховочную копию (pre-reset) перед сбросом. Сброс отменён.'
        );
      }

      const nextState = await commitState(
        (prev) => {
          const todayKey = getAlmatyDateKey(0);
          const activeDutyDateKey = getActiveDutyDateKey(0);
          const preservedPersonnel = prev.personnel;
          const preservedSchedules = pruneExpiredDutySchedules(prev.dutySchedules, activeDutyDateKey);
          const preservedDailySchedules = pruneExpiredDailySchedules(
            prev.dailySchedules,
            todayKey
          );
          const preservedPhotos = prev.photos;
          const preservedBattalionEvents = prev.battalionEvents;
          const preservedRssNews = prev.rssNews;
          const preservedDismissedRss = prev.dismissedRssIds;
          return {
            ...structuredClone(INITIAL_BOARD_STATE),
            rssNews: preservedRssNews,
            dismissedRssIds: preservedDismissedRss,
            personnel: preservedPersonnel,
            dutySchedules: preservedSchedules,
            dailySchedules: preservedDailySchedules,
            photos: preservedPhotos,
            battalionEvents: preservedBattalionEvents,
            isUserModified:
              preservedPersonnel.length > 0 ||
              preservedSchedules.length > 0 ||
              preservedDailySchedules.length > 0 ||
              preservedPhotos.length > 0 ||
              preservedBattalionEvents.length > 0 ||
              preservedRssNews.length > 0 ||
              preservedDismissedRss.length > 0,
          };
        },
        false
      );
      res.json(nextState);
    } catch (error) {
      console.error('[API] Failed to persist board reset:', error);
      sendRouteError(res, error, 'Не удалось сохранить состояние табло');
    }
  });

  const httpServer = http.createServer(app);

  // Mount Vite dev middleware in development or serve static dist/ in production
  const isCloudRunProd =
    Boolean(process.env.K_SERVICE) &&
    !process.env.K_SERVICE!.startsWith('ais-dev-') &&
    !process.env.K_SERVICE!.startsWith('ais-pre-');
  const isProd = process.env.NODE_ENV === 'production' || isCloudRunProd;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const baseDir = path.dirname(fileURLToPath(import.meta.url));
    const distPath = path.resolve(baseDir, 'dist');
    const assetsPath = path.join(distPath, 'assets');
    const indexHtmlPath = path.join(distPath, 'index.html');

    if (!fs.existsSync(indexHtmlPath)) {
      console.error(
        `[Server] Production build missing: ${indexHtmlPath} not found. Run "npm run build" before starting in production.`
      );
    }

    app.use(
      '/assets',
      express.static(assetsPath, {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
      })
    );

    // Never return index.html (text/html) for missing CSS/JS assets under /assets/*
    app.use('/assets', (_err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
      res.status(404).type('text/plain').send('Asset not found');
    });

    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
          }
        },
      })
    );

    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(500).type('text/plain').send('Production build not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.sendFile(indexHtmlPath);
    });
  }

  httpServer.on('error', (error) => {
    console.error(`HTTP server failed on 0.0.0.0:${PORT}:`, error);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;

    clearInterval(dutyPruneInterval);
    clearInterval(dailyBackupInterval);
    clearInterval(storageRecoveryInterval);
    if (rssPollInterval) {
      clearInterval(rssPollInterval);
    }

    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore already closed stream
      }
    }
    sseClients.clear();

    const forceExitTimer = setTimeout(() => {
      console.warn('[Server] Forced exit after shutdown timeout');
      process.exit(0);
    }, 8000);
    forceExitTimer.unref?.();

    const serverClosedPromise = new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
      httpServer.closeAllConnections?.();
    });

    try {
      await Promise.allSettled([commitQueue, backupWriteQueue]);
      unsubscribeRemote?.();
      await repository.close?.().catch(() => undefined);
      await serverClosedPromise;
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };

  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
