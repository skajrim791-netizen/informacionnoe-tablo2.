export type Priority = 'normal' | 'important' | 'urgent';

export type DisplayMode = 'announcements' | 'video';

export type AppView = 'admin' | 'tv';

export interface Announcement {
  id: string;
  title?: string;
  message: string;
  priority: Priority;
  department?: string;
  createdAt: string; // ISO timestamp
}

export type RssNewsCategory = 'mod' | 'kazakhstan' | 'world';

export type RssNewsLanguage = 'ru' | 'kk';

export interface RssNewsItem {
  id: string;
  externalId: string;
  title: string;
  summary: string;
  sourceUrl: string;
  publishedAt: string; // ISO timestamp
  category?: RssNewsCategory;
  sourceName?: string;
  language?: RssNewsLanguage;
}

export type VideoKind = 'mp4' | 'youtube' | 'demo';

export interface VideoItem {
  id: string;
  title: string;
  url: string;
  kind: VideoKind;
  durationSec?: number;
  addedAt: string;
  storageKey?: string;
  sizeBytes?: number;
  mimeType?: string;
}

export interface PersonnelMember {
  id: string;
  rank: string;
  lastName: string;
  firstName: string;
  middleName: string;
  birthMonthDay?: string; // MM-DD (year-independent, Asia/Almaty)
  createdAt: string; // ISO timestamp
}

export type PhotoCategory = 'personnel' | 'team';

export interface BoardPhoto {
  id: string;
  category: PhotoCategory;
  personnelId?: string;
  caption?: string;
  url: string;
  storageKey?: string;
  mimeType?: string;
  sizeBytes?: number;
  uploadedAt: string; // ISO timestamp
}

export type DutyGroupKey =
  | 'part'
  | 'park'
  | 'kpp'
  | 'hq'
  | 'floors'
  | 'patrol'
  | 'guard';

export interface DutySlotAssignment {
  slotId: string;
  personnelId: string;
}

export interface DutyDaySchedule {
  date: string; // YYYY-MM-DD (Asia/Almaty)
  groups: Partial<Record<DutyGroupKey, DutySlotAssignment[]>>;
  updatedAt: string; // ISO timestamp
}

export interface DailyScheduleItem {
  id: string;
  time: string; // HH:MM (24-hour, Asia/Almaty)
  title: string;
}

export interface DailyDaySchedule {
  date: string; // YYYY-MM-DD (Asia/Almaty)
  items: DailyScheduleItem[];
  updatedAt: string; // ISO timestamp
}

export interface BattalionEvent {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD (Asia/Almaty, inclusive)
  endDate: string; // YYYY-MM-DD (Asia/Almaty, inclusive)
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

export interface BoardState {
  schemaVersion?: number;
  announcements: Announcement[];
  videos: VideoItem[];
  displayMode: DisplayMode;
  activeVideoIndex: number;
  tickerText: string;
  rssNews: RssNewsItem[];
  dismissedRssIds: string[];
  personnel: PersonnelMember[];
  dutySchedules: DutyDaySchedule[];
  dailySchedules: DailyDaySchedule[];
  photos: BoardPhoto[];
  battalionEvents: BattalionEvent[];
  updatedAt?: number;
  isUserModified?: boolean;
}

export type BackupKind = 'daily' | 'pre-reset' | 'pre-restore' | 'manual';

export interface BoardBackupSummary {
  personnelCount: number;
  birthdaysCount: number;
  photosCount: number;
  dutySchedulesCount: number;
  dailySchedulesCount: number;
  battalionEventsCount: number;
  announcementsCount: number;
  videosCount: number;
  rssNewsCount: number;
  updatedAt: number;
  isUserModified: boolean;
}

export interface BoardBackupEnvelope {
  schemaVersion: number;
  backupId: string;
  kind: BackupKind;
  createdAt: string;
  dateKey: string;
  checksumSha256: string;
  summary: BoardBackupSummary;
  state: BoardState;
}

export interface BoardBackupListItem {
  backupId: string;
  kind: BackupKind;
  createdAt: string;
  dateKey: string;
  checksumSha256: string;
  summary: BoardBackupSummary;
  sizeBytes?: number;
}

export interface BackupPreviewResult {
  ok: boolean;
  schemaVersion: number;
  backupId: string;
  kind: BackupKind;
  createdAt: string;
  dateKey: string;
  checksumValid: boolean;
  isOlderThanCurrent: boolean;
  reducesPersonnelOrPhotos: boolean;
  requiresExplicitConfirmation: boolean;
  warnings: string[];
  before: BoardBackupSummary;
  after: BoardBackupSummary;
}

