import type { DailyDaySchedule, DailyScheduleItem } from '../types/board.ts';
import { ALMATY_TIMEZONE, getAlmatyDateKey, isValidDateKey } from './dutyRosterConfig.ts';

export const LAST_DAILY_EVENT_ACTIVE_MINUTES = 30;
export const MAX_DAILY_ITEMS_PER_DAY = 200;

export function isValidTimeHHMM(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function parseTimeToMinutes(time: string): number {
  if (!isValidTimeHHMM(time)) return -1;
  const [hStr, mStr] = time.trim().split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export interface AlmatyTimeSnapshot {
  dateKey: string;
  hours: number;
  minutes: number;
  seconds: number;
  totalMinutes: number;
  clockHHMM: string;
}

export function getAlmatyTimeSnapshot(baseDate: Date = new Date()): AlmatyTimeSnapshot {
  const dateKey = getAlmatyDateKey(0, baseDate);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: ALMATY_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(baseDate);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hours = rawHour === 24 ? 0 : rawHour;
  const minutes = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const seconds = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  const clockHHMM = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  return {
    dateKey,
    hours,
    minutes,
    seconds,
    totalMinutes: hours * 60 + minutes,
    clockHHMM,
  };
}

export function sortDailyScheduleItems(items: DailyScheduleItem[]): DailyScheduleItem[] {
  return items
    .map((item, idx) => ({ item, idx, mins: parseTimeToMinutes(item.time) }))
    .sort((a, b) => {
      if (a.mins !== b.mins) return a.mins - b.mins;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export function pruneExpiredDailySchedules(
  schedules: DailyDaySchedule[],
  todayKey: string = getAlmatyDateKey(0)
): DailyDaySchedule[] {
  return schedules
    .filter((schedule) => isValidDateKey(schedule.date) && schedule.date >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type DailySchedulePhase = 'empty' | 'upcoming' | 'active' | 'completed';

export interface DailyScheduleResolution {
  phase: DailySchedulePhase;
  sortedItems: DailyScheduleItem[];
  currentItem: DailyScheduleItem | null;
  nextItem: DailyScheduleItem | null;
  lastItem: DailyScheduleItem | null;
}

export function resolveDailyScheduleStatus(
  items: DailyScheduleItem[],
  nowMinutes: number
): DailyScheduleResolution {
  const validItems = items.filter(
    (item) =>
      Boolean(item) &&
      typeof item.id === 'string' &&
      item.id.trim().length > 0 &&
      isValidTimeHHMM(item.time) &&
      typeof item.title === 'string' &&
      item.title.trim().length > 0
  );

  if (validItems.length === 0) {
    return {
      phase: 'empty',
      sortedItems: [],
      currentItem: null,
      nextItem: null,
      lastItem: null,
    };
  }

  const sortedItems = sortDailyScheduleItems(validItems);
  const firstMinutes = parseTimeToMinutes(sortedItems[0].time);
  const lastItem = sortedItems[sortedItems.length - 1];

  if (nowMinutes < firstMinutes) {
    return {
      phase: 'upcoming',
      sortedItems,
      currentItem: null,
      nextItem: sortedItems[0],
      lastItem,
    };
  }

  let activeIdx = 0;
  for (let i = 0; i < sortedItems.length; i += 1) {
    if (parseTimeToMinutes(sortedItems[i].time) <= nowMinutes) {
      activeIdx = i;
    } else {
      break;
    }
  }

  const currentCandidate = sortedItems[activeIdx];
  const isLast = activeIdx === sortedItems.length - 1;

  if (isLast) {
    const lastStartMinutes = parseTimeToMinutes(currentCandidate.time);
    if (nowMinutes >= lastStartMinutes + LAST_DAILY_EVENT_ACTIVE_MINUTES) {
      return {
        phase: 'completed',
        sortedItems,
        currentItem: null,
        nextItem: null,
        lastItem,
      };
    }
    return {
      phase: 'active',
      sortedItems,
      currentItem: currentCandidate,
      nextItem: null,
      lastItem,
    };
  }

  return {
    phase: 'active',
    sortedItems,
    currentItem: currentCandidate,
    nextItem: sortedItems[activeIdx + 1],
    lastItem,
  };
}
