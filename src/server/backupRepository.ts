import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CollectionReference, Firestore } from '@google-cloud/firestore';
import {
  BACKUP_SCHEMA_VERSION,
  MAX_DAILY_BACKUPS,
  MAX_PRE_ACTION_BACKUPS,
  VALID_BACKUP_KINDS,
  computeBackupSummary,
} from '../data/backupConfig.ts';
import { getAlmatyDateKey } from '../data/dutyRosterConfig.ts';
import type {
  BackupKind,
  BackupPreviewResult,
  BoardBackupEnvelope,
  BoardBackupListItem,
  BoardState,
} from '../types/board.ts';
import {
  FileStateRepository,
  FirestoreStateRepository,
  normalizeBoardState,
  stripUndefinedDeep,
  type StateRepository,
} from './stateRepository.ts';

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

export interface BackupRepository {
  readonly backend: 'file' | 'firestore';
  readonly location: string;
  saveBackup(envelope: BoardBackupEnvelope): Promise<void>;
  listBackups(): Promise<BoardBackupListItem[]>;
  getBackup(backupId: string): Promise<BoardBackupEnvelope | null>;
  hasBackupForDate(dateKey: string, kind: BackupKind): Promise<boolean>;
  isMediaAssetReferencedInBackups(params: {
    storageKey?: string;
    url?: string;
  }): Promise<boolean>;
}

export function isSafeBackupId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    /^(daily|pre-reset|pre-restore|manual)-[a-zA-Z0-9_-]{4,80}$/.test(id.trim()) &&
    !id.includes('..')
  );
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item === undefined ? null : item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJsonStringify(obj[key])}`)
    .join(',')}}`;
}

export function computeStateChecksumSha256(state: BoardState): string {
  const clean = stripUndefinedDeep(state);
  return crypto
    .createHash('sha256')
    .update(canonicalJsonStringify(clean), 'utf8')
    .digest('hex');
}

export function createBackupEnvelope(
  state: BoardState,
  kind: BackupKind,
  now: Date = new Date()
): BoardBackupEnvelope {
  const cleanState = stripUndefinedDeep(structuredClone(normalizeBoardState(state)));
  // Preserve explicit updatedAt (e.g. 0 on pristine state) from source state
  if (typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt)) {
    cleanState.updatedAt = state.updatedAt;
  }
  cleanState.isUserModified = Boolean(state.isUserModified);

  const dateKey = getAlmatyDateKey(0, now);
  const ts = now.getTime();
  const suffix = crypto.randomBytes(3).toString('hex');
  const backupId =
    kind === 'daily'
      ? `daily-${dateKey}`
      : `${kind}-${ts}-${suffix}`;

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    backupId,
    kind,
    createdAt: now.toISOString(),
    dateKey,
    checksumSha256: computeStateChecksumSha256(cleanState),
    summary: computeBackupSummary(cleanState),
    state: cleanState,
  };
}

export function validateUploadedBackupEnvelope(raw: unknown): {
  envelope: BoardBackupEnvelope;
  normalizedState: BoardState;
  checksumValid: true;
  rawDutyCount: number;
  rawDailyCount: number;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BackupValidationError('Файл не является корректным JSON-объектом резервной копии.');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new BackupValidationError(
      `Неподдерживаемая версия схемы резервной копии (${String(obj.schemaVersion)}). Ожидается версия ${BACKUP_SCHEMA_VERSION}.`
    );
  }

  if (!obj.state || typeof obj.state !== 'object' || Array.isArray(obj.state)) {
    throw new BackupValidationError('В резервной копии отсутствует блок состояния (state).');
  }

  const rawState = obj.state as Record<string, unknown>;
  const requiredArrays = [
    'announcements',
    'videos',
    'personnel',
    'dutySchedules',
    'dailySchedules',
    'photos',
    'battalionEvents',
  ] as const;

  for (const field of requiredArrays) {
    if (!Array.isArray(rawState[field])) {
      throw new BackupValidationError(
        `Нарушена структура резервной копии: поле "${field}" должно быть списком.`
      );
    }
  }

  const checksum =
    typeof obj.checksumSha256 === 'string' ? obj.checksumSha256.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(checksum)) {
    throw new BackupValidationError(
      'В резервной копии отсутствует корректная контрольная сумма SHA-256.'
    );
  }

  const computed = computeStateChecksumSha256(obj.state as BoardState).toLowerCase();
  if (computed !== checksum) {
    throw new BackupValidationError(
      'Контрольная сумма SHA-256 не совпадает: файл резервной копии повреждён или был изменён.'
    );
  }

  const kind: BackupKind =
    typeof obj.kind === 'string' && VALID_BACKUP_KINDS.has(obj.kind as BackupKind)
      ? (obj.kind as BackupKind)
      : 'manual';

  const backupId = isSafeBackupId(obj.backupId)
    ? obj.backupId.trim()
    : `manual-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  const createdAt =
    typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
      ? obj.createdAt
      : new Date().toISOString();

  const dateKey =
    typeof obj.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dateKey)
      ? obj.dateKey
      : getAlmatyDateKey(0);

  const normalizedState = normalizeBoardState(obj.state);
  if (
    typeof (obj.state as Partial<BoardState>).updatedAt === 'number' &&
    Number.isFinite((obj.state as Partial<BoardState>).updatedAt)
  ) {
    normalizedState.updatedAt = (obj.state as Partial<BoardState>).updatedAt;
  }

  const envelope: BoardBackupEnvelope = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    backupId,
    kind,
    createdAt,
    dateKey,
    checksumSha256: checksum,
    summary: computeBackupSummary(normalizedState),
    state: normalizedState,
  };

  return {
    envelope,
    normalizedState,
    checksumValid: true,
    rawDutyCount: (rawState.dutySchedules as unknown[]).length,
    rawDailyCount: (rawState.dailySchedules as unknown[]).length,
  };
}

export function buildBackupPreview(params: {
  currentState: BoardState;
  envelope: BoardBackupEnvelope;
  normalizedState: BoardState;
  rawDutyCount?: number;
  rawDailyCount?: number;
}): BackupPreviewResult {
  const before = computeBackupSummary(params.currentState);
  const after = computeBackupSummary(params.normalizedState);

  const isOlderThanCurrent =
    before.updatedAt > 0 && after.updatedAt < before.updatedAt;
  const reducesPersonnelOrPhotos =
    after.personnelCount < before.personnelCount ||
    after.photosCount < before.photosCount;
  const requiresExplicitConfirmation =
    isOlderThanCurrent || reducesPersonnelOrPhotos;

  const warnings: string[] = [];
  if (isOlderThanCurrent) {
    warnings.push(
      'Резервная копия создана раньше текущего состояния базы данных.'
    );
  }
  if (after.personnelCount < before.personnelCount) {
    warnings.push(
      `Количество военнослужащих уменьшится: ${before.personnelCount} → ${after.personnelCount}.`
    );
  }
  if (after.photosCount < before.photosCount) {
    warnings.push(
      `Количество фотографий уменьшится: ${before.photosCount} → ${after.photosCount}.`
    );
  }
  if (
    (typeof params.rawDutyCount === 'number' &&
      params.rawDutyCount > after.dutySchedulesCount) ||
    (typeof params.rawDailyCount === 'number' &&
      params.rawDailyCount > after.dailySchedulesCount)
  ) {
    warnings.push(
      'Прошедшие даты нарядов и распорядка дня из копии автоматически не восстанавливаются.'
    );
  }

  return {
    ok: true,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    backupId: params.envelope.backupId,
    kind: params.envelope.kind,
    createdAt: params.envelope.createdAt,
    dateKey: params.envelope.dateKey,
    checksumValid: true,
    isOlderThanCurrent,
    reducesPersonnelOrPhotos,
    requiresExplicitConfirmation,
    warnings,
    before,
    after,
  };
}

function toListItem(
  envelope: BoardBackupEnvelope,
  sizeBytes?: number
): BoardBackupListItem {
  return {
    backupId: envelope.backupId,
    kind: envelope.kind,
    createdAt: envelope.createdAt,
    dateKey: envelope.dateKey,
    checksumSha256: envelope.checksumSha256,
    summary: envelope.summary ?? computeBackupSummary(envelope.state),
    ...(typeof sizeBytes === 'number' ? { sizeBytes } : {}),
  };
}

function isPreOperationKind(kind: BackupKind): boolean {
  return kind === 'pre-reset' || kind === 'pre-restore';
}

function stateReferencesMediaAsset(
  rawState: unknown,
  storageKey: string,
  url: string
): boolean {
  if (!rawState || typeof rawState !== 'object') return false;
  const candidate = rawState as { photos?: unknown; videos?: unknown };

  if (Array.isArray(candidate.photos)) {
    for (const item of candidate.photos) {
      if (!item || typeof item !== 'object') continue;
      const photo = item as { storageKey?: unknown; url?: unknown };
      const photoKey = typeof photo.storageKey === 'string' ? photo.storageKey.trim() : '';
      const photoUrl = typeof photo.url === 'string' ? photo.url.trim() : '';
      if ((storageKey && photoKey === storageKey) || (url && photoUrl === url)) {
        return true;
      }
    }
  }

  if (Array.isArray(candidate.videos)) {
    for (const item of candidate.videos) {
      if (!item || typeof item !== 'object') continue;
      const video = item as { storageKey?: unknown; url?: unknown };
      const videoKey = typeof video.storageKey === 'string' ? video.storageKey.trim() : '';
      const videoUrl = typeof video.url === 'string' ? video.url.trim() : '';
      if ((storageKey && videoKey === storageKey) || (url && videoUrl === url)) {
        return true;
      }
    }
  }

  return false;
}

export class FileBackupRepository implements BackupRepository {
  public readonly backend = 'file' as const;
  public readonly location: string;
  private readonly backupsDir: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(backupsDir: string) {
    this.backupsDir = path.resolve(backupsDir);
    this.location = this.backupsDir;
  }

  private resolveBackupPath(backupId: string): string {
    if (!isSafeBackupId(backupId)) {
      throw new BackupValidationError('Некорректный идентификатор резервной копии');
    }
    return path.join(this.backupsDir, `${backupId.trim()}.json`);
  }

  async saveBackup(envelope: BoardBackupEnvelope): Promise<void> {
    if (!isSafeBackupId(envelope.backupId)) {
      throw new BackupValidationError('Некорректный идентификатор резервной копии');
    }

    const payload = JSON.stringify(stripUndefinedDeep(envelope), null, 2);
    const targetPath = this.resolveBackupPath(envelope.backupId);

    const task = this.writeQueue.then(async () => {
      await fs.promises.mkdir(this.backupsDir, { recursive: true });
      const tmpPath = `${targetPath}.tmp`;
      await fs.promises.writeFile(tmpPath, payload, 'utf-8');
      await fs.promises.rename(tmpPath, targetPath);
      await this.pruneRetentionLocked();
    });

    this.writeQueue = task.catch(() => undefined);
    await task;
  }

  private async readAllEnvelopes(): Promise<Array<{ item: BoardBackupListItem; filePath: string }>> {
    if (!fs.existsSync(this.backupsDir)) {
      return [];
    }
    const entries = await fs.promises.readdir(this.backupsDir);
    const results: Array<{ item: BoardBackupListItem; filePath: string }> = [];

    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const base = entry.slice(0, -'.json'.length);
      if (!isSafeBackupId(base)) continue;
      const filePath = path.join(this.backupsDir, entry);
      try {
        const raw = await fs.promises.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(raw) as BoardBackupEnvelope;
        if (!parsed || typeof parsed !== 'object' || !parsed.state) continue;
        results.push({
          item: toListItem(parsed, Buffer.byteLength(raw, 'utf8')),
          filePath,
        });
      } catch {
        // Skip unreadable/partial backup file without crashing listing
      }
    }

    results.sort(
      (a, b) => Date.parse(b.item.createdAt) - Date.parse(a.item.createdAt)
    );
    return results;
  }

  private async pruneRetentionLocked(): Promise<void> {
    const all = await this.readAllEnvelopes();
    const daily = all.filter((entry) => entry.item.kind === 'daily');
    const preOp = all.filter((entry) => isPreOperationKind(entry.item.kind));

    const toDelete = [
      ...daily.slice(MAX_DAILY_BACKUPS),
      ...preOp.slice(MAX_PRE_ACTION_BACKUPS),
    ];

    for (const victim of toDelete) {
      await fs.promises.unlink(victim.filePath).catch(() => undefined);
    }
  }

  async listBackups(): Promise<BoardBackupListItem[]> {
    const all = await this.readAllEnvelopes();
    return all.map((entry) => entry.item);
  }

  async getBackup(backupId: string): Promise<BoardBackupEnvelope | null> {
    const filePath = this.resolveBackupPath(backupId);
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = await fs.promises.readFile(filePath, 'utf-8');
      return JSON.parse(raw) as BoardBackupEnvelope;
    } catch {
      return null;
    }
  }

  async hasBackupForDate(dateKey: string, kind: BackupKind): Promise<boolean> {
    if (kind === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return fs.existsSync(path.join(this.backupsDir, `daily-${dateKey}.json`));
    }
    const all = await this.readAllEnvelopes();
    return all.some((entry) => entry.item.kind === kind && entry.item.dateKey === dateKey);
  }

  async isMediaAssetReferencedInBackups(params: {
    storageKey?: string;
    url?: string;
  }): Promise<boolean> {
    const cleanKey = params.storageKey?.trim() || '';
    const cleanUrl = params.url?.trim() || '';
    if (!cleanKey && !cleanUrl) return false;
    if (!fs.existsSync(this.backupsDir)) return false;

    try {
      const entries = await fs.promises.readdir(this.backupsDir);
      for (const entry of entries) {
        if (!entry.endsWith('.json')) continue;
        const base = entry.slice(0, -'.json'.length);
        if (!isSafeBackupId(base)) continue;
        const filePath = path.join(this.backupsDir, entry);
        try {
          const raw = await fs.promises.readFile(filePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<BoardBackupEnvelope>;
          if (stateReferencesMediaAsset(parsed?.state, cleanKey, cleanUrl)) {
            return true;
          }
        } catch {
          // Conservative fail-safe: preserve asset if any backup file could not be verified
          return true;
        }
      }
      return false;
    } catch {
      return true;
    }
  }
}

export class FirestoreBackupRepository implements BackupRepository {
  public readonly backend = 'firestore' as const;
  public readonly location: string;
  private readonly collectionRef: CollectionReference;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(firestore: Firestore, collectionName: string) {
    const cleanCollection = collectionName.trim();
    if (!cleanCollection || cleanCollection.includes('/')) {
      throw new Error(`Invalid FIRESTORE_BACKUP_COLLECTION="${collectionName}"`);
    }
    this.collectionRef = firestore.collection(cleanCollection);
    this.location = `firestore-collection://${cleanCollection}`;
  }

  async saveBackup(envelope: BoardBackupEnvelope): Promise<void> {
    if (!isSafeBackupId(envelope.backupId)) {
      throw new BackupValidationError('Некорректный идентификатор резервной копии');
    }
    const payload = stripUndefinedDeep(envelope);
    const docRef = this.collectionRef.doc(envelope.backupId);

    const task = this.writeQueue.then(async () => {
      await docRef.set(payload);
      await this.pruneRetentionLocked();
    });

    this.writeQueue = task.catch(() => undefined);
    await task;
  }

  private async pruneRetentionLocked(): Promise<void> {
    const all = await this.listBackups();
    const daily = all.filter((item) => item.kind === 'daily');
    const preOp = all.filter((item) => isPreOperationKind(item.kind));

    const toDelete = [
      ...daily.slice(MAX_DAILY_BACKUPS),
      ...preOp.slice(MAX_PRE_ACTION_BACKUPS),
    ];

    for (const victim of toDelete) {
      await this.collectionRef.doc(victim.backupId).delete().catch(() => undefined);
    }
  }

  async listBackups(): Promise<BoardBackupListItem[]> {
    let snap;
    try {
      snap = await this.collectionRef
        .select('backupId', 'kind', 'createdAt', 'dateKey', 'checksumSha256', 'summary')
        .get();
    } catch {
      snap = await this.collectionRef.get();
    }

    const items: BoardBackupListItem[] = [];
    for (const doc of snap.docs) {
      const data = doc.data() as Partial<BoardBackupEnvelope> | undefined;
      if (!data || !data.backupId || !data.kind || (!data.summary && !data.state)) {
        continue;
      }
      items.push(toListItem(data as BoardBackupEnvelope));
    }
    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return items;
  }

  async getBackup(backupId: string): Promise<BoardBackupEnvelope | null> {
    if (!isSafeBackupId(backupId)) {
      throw new BackupValidationError('Некорректный идентификатор резервной копии');
    }
    const doc = await this.collectionRef.doc(backupId.trim()).get();
    if (!doc.exists) return null;
    return (doc.data() as BoardBackupEnvelope) ?? null;
  }

  async hasBackupForDate(dateKey: string, kind: BackupKind): Promise<boolean> {
    if (kind === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      const doc = await this.collectionRef.doc(`daily-${dateKey}`).get();
      return doc.exists;
    }
    const all = await this.listBackups();
    return all.some((item) => item.kind === kind && item.dateKey === dateKey);
  }

  async isMediaAssetReferencedInBackups(params: {
    storageKey?: string;
    url?: string;
  }): Promise<boolean> {
    const cleanKey = params.storageKey?.trim() || '';
    const cleanUrl = params.url?.trim() || '';
    if (!cleanKey && !cleanUrl) return false;

    try {
      let snap;
      try {
        snap = await this.collectionRef.select('state.photos', 'state.videos').get();
      } catch {
        snap = await this.collectionRef.get();
      }
      for (const doc of snap.docs) {
        const data = doc.data() as { state?: unknown } | undefined;
        if (data?.state && stateReferencesMediaAsset(data.state, cleanKey, cleanUrl)) {
          return true;
        }
      }
      return false;
    } catch (error) {
      console.error(
        '[Backup] Failed to verify media references in Firestore backups; preserving asset:',
        error
      );
      return true;
    }
  }
}

export function createBackupRepository(
  stateRepository: StateRepository,
  env: NodeJS.ProcessEnv = process.env
): BackupRepository {
  if (stateRepository instanceof FirestoreStateRepository) {
    const collection = env.FIRESTORE_BACKUP_COLLECTION?.trim() || 'board_backups';
    return new FirestoreBackupRepository(stateRepository.getFirestore(), collection);
  }
  if (stateRepository instanceof FileStateRepository) {
    return new FileBackupRepository(path.join(stateRepository.getDataDir(), 'backups'));
  }
  return new FileBackupRepository(path.resolve(process.cwd(), '.data', 'backups'));
}
