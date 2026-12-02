import type {
  BackupKind,
  BoardBackupSummary,
  BoardState,
} from '../types/board.ts';

export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_DAILY_BACKUPS = 30;
export const MAX_PRE_ACTION_BACKUPS = 5;

export const VALID_BACKUP_KINDS = new Set<BackupKind>([
  'daily',
  'pre-reset',
  'pre-restore',
  'manual',
]);

export function computeBackupSummary(state: BoardState): BoardBackupSummary {
  const personnel = Array.isArray(state.personnel) ? state.personnel : [];
  const birthdaysCount = personnel.filter(
    (member) => typeof member?.birthMonthDay === 'string' && member.birthMonthDay.trim().length > 0
  ).length;

  return {
    personnelCount: personnel.length,
    birthdaysCount,
    photosCount: Array.isArray(state.photos) ? state.photos.length : 0,
    dutySchedulesCount: Array.isArray(state.dutySchedules) ? state.dutySchedules.length : 0,
    dailySchedulesCount: Array.isArray(state.dailySchedules) ? state.dailySchedules.length : 0,
    battalionEventsCount: Array.isArray(state.battalionEvents) ? state.battalionEvents.length : 0,
    announcementsCount: Array.isArray(state.announcements) ? state.announcements.length : 0,
    videosCount: Array.isArray(state.videos) ? state.videos.length : 0,
    rssNewsCount: Array.isArray(state.rssNews) ? state.rssNews.length : 0,
    updatedAt:
      typeof state.updatedAt === 'number' && Number.isFinite(state.updatedAt)
        ? state.updatedAt
        : 0,
    isUserModified: Boolean(state.isUserModified),
  };
}

export function formatBackupKindRu(kind: BackupKind): string {
  switch (kind) {
    case 'daily':
      return 'Ежедневная автокопия';
    case 'pre-reset':
      return 'Перед сбросом примера';
    case 'pre-restore':
      return 'Перед восстановлением';
    case 'manual':
      return 'Ручной экспорт';
    default:
      return kind;
  }
}

export function formatBackupTimestampRu(ts: number | string): string {
  if (ts === 0 || ts === '') return 'не сохранялось';
  const date = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  if (Number.isNaN(date.getTime())) return 'неизвестно';
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Asia/Almaty',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
