import { useEffect, useMemo, useState } from 'react';
import { Cake, CalendarHeart } from 'lucide-react';
import {
  formatBirthMonthDayRu,
  formatDaysUntilRu,
  getUpcomingBirthdays,
} from '../data/birthdayConfig';
import { formatDutyDateShort, formatPersonnelDisplay, getAlmatyDateKey } from '../data/dutyRosterConfig';
import { BoardState } from '../types/board';

interface BirthdaysWidgetProps {
  state: BoardState;
}

export function BirthdaysWidget({ state }: BirthdaysWidgetProps) {
  const [todayKey, setTodayKey] = useState<string>(() => getAlmatyDateKey(0));

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getAlmatyDateKey(0);
      setTodayKey((prev) => (prev === next ? prev : next));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(
    () => getUpcomingBirthdays(state.personnel, todayKey),
    [state.personnel, todayKey]
  );

  const hasToday = summary.todayBirthdays.length > 0;
  const visibleUpcoming = summary.upcomingBirthdays.slice(0, 3);

  return (
    <section
      aria-label="Дни рождения"
      className={`rounded-2xl p-3 sm:p-3.5 border shrink-0 overflow-hidden transition-colors ${
        hasToday
          ? 'bg-[#1C1810] border-[#C8A24A]/70'
          : 'bg-[#16191F] border-[#292E38]'
      }`}
    >
      {/* Header */}
      <div
        className={`pb-2 mb-2 border-b flex items-center justify-between gap-2 ${
          hasToday ? 'border-[#C8A24A]/35' : 'border-[#252A33]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-6 h-6 lg:w-7 lg:h-7 rounded-lg flex items-center justify-center shrink-0 ${
              hasToday
                ? 'bg-[#C8A24A]/25 border border-[#C8A24A]/55'
                : 'bg-[#C8A24A]/15 border border-[#C8A24A]/35'
            }`}
          >
            {hasToday ? (
              <Cake className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#F6D373]" aria-hidden="true" />
            ) : (
              <CalendarHeart className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#C8A24A]" aria-hidden="true" />
            )}
          </div>
          <h2 className="font-display text-sm sm:text-base font-bold tracking-wide text-[#F4F6F9] leading-none truncate">
            {hasToday ? 'ДНИ РОЖДЕНИЯ' : 'БЛИЖАЙШИЕ ДНИ РОЖДЕНИЯ'}
          </h2>
        </div>

        <span
          className={`font-mono tabular-nums text-[10px] lg:text-[11px] font-semibold shrink-0 ${
            hasToday ? 'text-[#F6D373]' : 'text-[#95A0AE]'
          }`}
        >
          {formatDutyDateShort(todayKey)}
        </span>
      </div>

      {hasToday ? (
        <div className="space-y-1.5">
          <div className="px-2.5 py-1 rounded-lg bg-[#C8A24A] text-[#111317] flex items-center justify-between gap-2">
            <span className="text-[10px] lg:text-[11px] font-extrabold tracking-wider uppercase">
              СЕГОДНЯ ДЕНЬ РОЖДЕНИЯ
            </span>
            <span className="font-mono tabular-nums text-[10px] lg:text-[11px] font-bold">
              {formatBirthMonthDayRu(summary.todayBirthdays[0].birthMonthDay)}
            </span>
          </div>

          <div className="space-y-1 max-h-[124px] overflow-hidden">
            {summary.todayBirthdays.map((entry) => (
              <div
                key={entry.member.id}
                className="px-2.5 py-1.5 rounded-xl bg-[#241E12] border border-[#C8A24A]/45 flex items-center justify-between gap-2 min-w-0"
              >
                <span className="text-xs sm:text-sm font-bold text-[#FFF7E2] leading-snug whitespace-normal break-words min-w-0">
                  {formatPersonnelDisplay(entry.member)}
                </span>
                <span className="font-mono tabular-nums text-[10px] font-semibold text-[#F6D373] shrink-0">
                  {formatBirthMonthDayRu(entry.birthMonthDay)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : visibleUpcoming.length > 0 ? (
        <div className="space-y-1.5">
          {visibleUpcoming.map((entry, idx) => (
            <div
              key={entry.member.id}
              className={`px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
                idx === 0
                  ? 'bg-[#1B2029] border-[#C8A24A]/40'
                  : 'bg-[#191C23] border-[#262C36]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-[13px] font-semibold text-[#EEF1F4] leading-snug whitespace-normal break-words">
                  {formatPersonnelDisplay(entry.member)}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="block text-[11px] font-semibold text-[#C8A24A] leading-tight">
                  {formatBirthMonthDayRu(entry.birthMonthDay)}
                </span>
                <span className="block text-[10px] text-[#8E98A6] leading-tight">
                  {formatDaysUntilRu(entry.daysUntil)}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="py-2 px-1 text-center">
          <p className="text-xs font-medium text-[#CBD2DC]">
            Даты рождения пока не заполнены
          </p>
          <p className="text-[11px] text-[#858F9E] mt-0.5">
            Укажите день и месяц в справочнике военнослужащих
          </p>
        </div>
      )}
    </section>
  );
}
