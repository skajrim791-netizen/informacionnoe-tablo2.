import type { BattalionEvent } from '../types/board.ts';
import { getAlmatyDateKey, isValidDateKey } from './dutyRosterConfig.ts';

export const MAX_BATTALION_EVENTS = 100;
export const MAX_BATTALION_EVENT_TITLE_LENGTH = 160;
export const BATTALION_EVENT_ROTATE_MS = 10_000;

export type BattalionEventStatus = 'active' | 'upcoming' | 'ended';

const RUSSIAN_MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

export function isValidBattalionDateRange(startDate: unknown, endDate: unknown): boolean {
  if (!isValidDateKey(startDate) || !isValidDateKey(endDate)) {
    return false;
  }
  return startDate <= endDate;
}

export function getBattalionEventStatus(
  event: Pick<BattalionEvent, 'startDate' | 'endDate'>,
  todayKey: string = getAlmatyDateKey(0)
): BattalionEventStatus {
  if (event.endDate < todayKey) return 'ended';
  if (event.startDate > todayKey) return 'upcoming';
  return 'active';
}

export function getActiveBattalionEvents(
  events: BattalionEvent[],
  todayKey: string = getAlmatyDateKey(0)
): BattalionEvent[] {
  return events
    .filter(
      (event) =>
        isValidBattalionDateRange(event.startDate, event.endDate) &&
        event.startDate <= todayKey &&
        todayKey <= event.endDate
    )
    .sort((a, b) => {
      const endDiff = a.endDate.localeCompare(b.endDate);
      if (endDiff !== 0) return endDiff;
      const startDiff = a.startDate.localeCompare(b.startDate);
      if (startDiff !== 0) return startDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

export function sortBattalionEventsForAdmin(
  events: BattalionEvent[],
  todayKey: string = getAlmatyDateKey(0)
): BattalionEvent[] {
  const rankOrder: Record<BattalionEventStatus, number> = {
    active: 0,
    upcoming: 1,
    ended: 2,
  };

  return [...events].sort((a, b) => {
    const statusA = getBattalionEventStatus(a, todayKey);
    const statusB = getBattalionEventStatus(b, todayKey);
    const rankDiff = rankOrder[statusA] - rankOrder[statusB];
    if (rankDiff !== 0) return rankDiff;

    if (statusA === 'ended') {
      const endDesc = b.endDate.localeCompare(a.endDate);
      if (endDesc !== 0) return endDesc;
      return b.startDate.localeCompare(a.startDate);
    }

    const startAsc = a.startDate.localeCompare(b.startDate);
    if (startAsc !== 0) return startAsc;
    return a.endDate.localeCompare(b.endDate);
  });
}

export function formatRussianDayMonth(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [, monthStr, dayStr] = dateKey.split('-');
  const monthIdx = Number(monthStr) - 1;
  const dayNum = Number(dayStr);
  const monthName = RUSSIAN_MONTHS_GENITIVE[monthIdx] ?? monthStr;
  return `${dayNum} ${monthName}`;
}

export function formatBattalionDateRange(startDate: string, endDate: string): string {
  const startLabel = formatRussianDayMonth(startDate);
  if (startDate === endDate) {
    return startLabel;
  }
  const endLabel = formatRussianDayMonth(endDate);
  return `${startLabel} — ${endLabel}`;
}
