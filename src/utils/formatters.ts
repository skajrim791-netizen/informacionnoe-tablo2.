import { Priority } from '../types/board';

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
];

const RUSSIAN_WEEKDAYS = [
  'Воскресенье',
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
];

export function formatRussianDate(date: Date): string {
  const weekday = RUSSIAN_WEEKDAYS[date.getDay()];
  const day = date.getDate();
  const month = RUSSIAN_MONTHS_GENITIVE[date.getMonth()];
  const year = date.getFullYear();
  return `${weekday}, ${day} ${month} ${year} г.`;
}

export function formatDigitalClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatRssDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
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
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
}

export function formatSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface PriorityMeta {
  label: string;
  shortLabel: string;
  weight: number;
  cardClass: string;
  headerRuleClass: string;
  tagTextClass: string;
  tagBgClass: string;
}

export const PRIORITY_CONFIG: Record<Priority, PriorityMeta> = {
  urgent: {
    label: 'Срочное',
    shortLabel: 'СРОЧНО',
    weight: 3,
    cardClass: 'bg-[#231618] border border-red-500/75',
    headerRuleClass: 'border-b border-red-500/30',
    tagTextClass: 'text-red-300',
    tagBgClass: 'bg-red-500/15 border border-red-500/45',
  },
  important: {
    label: 'Важное',
    shortLabel: 'ВАЖНО',
    weight: 2,
    cardClass: 'bg-[#1F1C16] border border-amber-500/60',
    headerRuleClass: 'border-b border-amber-500/25',
    tagTextClass: 'text-amber-300',
    tagBgClass: 'bg-amber-500/15 border border-amber-500/40',
  },
  normal: {
    label: 'Обычное',
    shortLabel: 'ОБЫЧНОЕ',
    weight: 1,
    cardClass: 'bg-[#181B20] border border-[#2C323B]',
    headerRuleClass: 'border-b border-[#262B33]',
    tagTextClass: 'text-[#9CA898]',
    tagBgClass: 'bg-[#7C9070]/12 border border-[#7C9070]/35',
  },
};
