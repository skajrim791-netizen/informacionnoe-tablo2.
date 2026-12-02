import type { BoardPhoto, PersonnelMember } from '../types/board.ts';
import { getAlmatyDateKey } from './dutyRosterConfig.ts';

export const MAX_PHOTO_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per photo
export const MAX_BOARD_PHOTOS = 200;

export interface BirthdayMonthOption {
  month: number;
  label: string;
  genitive: string;
  maxDays: number;
}

export const BIRTHDAY_MONTHS: readonly BirthdayMonthOption[] = [
  { month: 1, label: 'Январь', genitive: 'января', maxDays: 31 },
  { month: 2, label: 'Февраль', genitive: 'февраля', maxDays: 29 },
  { month: 3, label: 'Март', genitive: 'марта', maxDays: 31 },
  { month: 4, label: 'Апрель', genitive: 'апреля', maxDays: 30 },
  { month: 5, label: 'Май', genitive: 'мая', maxDays: 31 },
  { month: 6, label: 'Июнь', genitive: 'июня', maxDays: 30 },
  { month: 7, label: 'Июль', genitive: 'июля', maxDays: 31 },
  { month: 8, label: 'Август', genitive: 'августа', maxDays: 31 },
  { month: 9, label: 'Сентябрь', genitive: 'сентября', maxDays: 30 },
  { month: 10, label: 'Октябрь', genitive: 'октября', maxDays: 31 },
  { month: 11, label: 'Ноябрь', genitive: 'ноября', maxDays: 30 },
  { month: 12, label: 'Декабрь', genitive: 'декабря', maxDays: 31 },
];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isValidBirthMonthDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(trimmed)) {
    return false;
  }
  const [mStr, dStr] = trimmed.split('-');
  const month = Number(mStr);
  const day = Number(dStr);
  const meta = BIRTHDAY_MONTHS[month - 1];
  if (!meta) return false;
  return day >= 1 && day <= meta.maxDays;
}

export function normalizeBirthMonthDay(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return isValidBirthMonthDay(trimmed) ? trimmed : undefined;
}

export function buildBirthMonthDay(month: number | '', day: number | ''): string | undefined {
  if (typeof month !== 'number' || typeof day !== 'number') return undefined;
  const candidate = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidBirthMonthDay(candidate) ? candidate : undefined;
}

export function parseBirthMonthDay(
  monthDay: string | undefined
): { month: number; day: number } | null {
  if (!isValidBirthMonthDay(monthDay)) return null;
  const [mStr, dStr] = monthDay.split('-');
  return { month: Number(mStr), day: Number(dStr) };
}

export function formatBirthMonthDayRu(monthDay: string | undefined): string {
  const parsed = parseBirthMonthDay(monthDay);
  if (!parsed) return '';
  const meta = BIRTHDAY_MONTHS[parsed.month - 1];
  return `${parsed.day} ${meta ? meta.genitive : String(parsed.month).padStart(2, '0')}`;
}

function getEffectiveDateKeyForYear(month: number, day: number, year: number): string {
  const safeDay = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function getNextBirthdayDateKey(
  birthMonthDay: string,
  todayDateKey: string = getAlmatyDateKey(0)
): string {
  const parsed = parseBirthMonthDay(birthMonthDay);
  if (!parsed) return todayDateKey;
  const todayYear = Number(todayDateKey.slice(0, 4));
  const thisYearKey = getEffectiveDateKeyForYear(parsed.month, parsed.day, todayYear);
  if (thisYearKey >= todayDateKey) {
    return thisYearKey;
  }
  return getEffectiveDateKeyForYear(parsed.month, parsed.day, todayYear + 1);
}

export function computeDaysBetweenDateKeys(fromDateKey: string, toDateKey: string): number {
  const [fy, fm, fd] = fromDateKey.split('-').map(Number);
  const [ty, tm, td] = toDateKey.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export interface UpcomingBirthdayEntry {
  member: PersonnelMember;
  birthMonthDay: string;
  nextDateKey: string;
  daysUntil: number;
  isToday: boolean;
}

export interface BirthdayCalendarSummary {
  todayDateKey: string;
  todayBirthdays: UpcomingBirthdayEntry[];
  upcomingBirthdays: UpcomingBirthdayEntry[];
  nearestUpcomingBirthdays: UpcomingBirthdayEntry[];
  totalWithBirthdays: number;
}

export function getUpcomingBirthdays(
  personnel: PersonnelMember[],
  todayDateKey: string = getAlmatyDateKey(0)
): BirthdayCalendarSummary {
  const entries: UpcomingBirthdayEntry[] = [];

  for (const member of personnel) {
    if (!isValidBirthMonthDay(member.birthMonthDay)) continue;
    const nextDateKey = getNextBirthdayDateKey(member.birthMonthDay, todayDateKey);
    const daysUntil = Math.max(0, computeDaysBetweenDateKeys(todayDateKey, nextDateKey));
    entries.push({
      member,
      birthMonthDay: member.birthMonthDay,
      nextDateKey,
      daysUntil,
      isToday: daysUntil === 0,
    });
  }

  entries.sort((a, b) => {
    if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
    const ln = a.member.lastName.localeCompare(b.member.lastName, 'ru');
    if (ln !== 0) return ln;
    return a.member.firstName.localeCompare(b.member.firstName, 'ru');
  });

  const todayBirthdays = entries.filter((e) => e.isToday);
  const upcomingBirthdays = entries.filter((e) => !e.isToday);
  const nearestDays = upcomingBirthdays.length > 0 ? upcomingBirthdays[0].daysUntil : -1;
  const nearestUpcomingBirthdays =
    nearestDays >= 0 ? upcomingBirthdays.filter((e) => e.daysUntil === nearestDays) : [];

  return {
    todayDateKey,
    todayBirthdays,
    upcomingBirthdays,
    nearestUpcomingBirthdays,
    totalWithBirthdays: entries.length,
  };
}

export function formatDaysUntilRu(daysUntil: number): string {
  if (daysUntil <= 0) return 'Сегодня';
  if (daysUntil === 1) return 'Завтра';
  const mod10 = daysUntil % 10;
  const mod100 = daysUntil % 100;
  if (mod10 === 1 && mod100 !== 11) return `через ${daysUntil} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `через ${daysUntil} дня`;
  }
  return `через ${daysUntil} дн.`;
}

export type GalleryDisplayMode =
  | 'today_birthdays'
  | 'upcoming_birthdays'
  | 'team_album'
  | 'empty';

export interface GallerySlide {
  photo: BoardPhoto;
  member?: PersonnelMember;
  birthMonthDay?: string;
}

export interface GalleryResolution {
  mode: GalleryDisplayMode;
  slides: GallerySlide[];
  summary: BirthdayCalendarSummary;
}

export function resolveGalleryPresentation(
  personnel: PersonnelMember[],
  photos: BoardPhoto[],
  todayDateKey: string = getAlmatyDateKey(0)
): GalleryResolution {
  const summary = getUpcomingBirthdays(personnel, todayDateKey);
  const personnelMap = new Map(personnel.map((p) => [p.id, p]));

  // 1. When today has birthday celebrants -> show photos of today's celebrants
  if (summary.todayBirthdays.length > 0) {
    const todayIds = new Set(summary.todayBirthdays.map((b) => b.member.id));
    const slides: GallerySlide[] = photos
      .filter((p) => p.category === 'personnel' && p.personnelId && todayIds.has(p.personnelId))
      .map((photo) => {
        const member = photo.personnelId ? personnelMap.get(photo.personnelId) : undefined;
        return {
          photo,
          member,
          birthMonthDay: member?.birthMonthDay,
        };
      });

    if (slides.length > 0) {
      return {
        mode: 'today_birthdays',
        slides,
        summary,
      };
    }
  }

  // 2. When today has no birthdays (or today's celebrants have no uploaded photos) -> show only "НАШ КОЛЛЕКТИВ" album
  const teamSlides: GallerySlide[] = photos
    .filter((p) => p.category === 'team')
    .map((photo) => ({ photo }));

  if (teamSlides.length > 0) {
    return {
      mode: summary.todayBirthdays.length > 0 ? 'today_birthdays' : 'team_album',
      slides: teamSlides,
      summary,
    };
  }

  return {
    mode: 'empty',
    slides: [],
    summary,
  };
}
