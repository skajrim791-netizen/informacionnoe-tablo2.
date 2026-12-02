import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock } from 'lucide-react';
import {
  AlmatyTimeSnapshot,
  getAlmatyTimeSnapshot,
  resolveDailyScheduleStatus,
} from '../data/dailyScheduleConfig';
import { formatDutyDateShort } from '../data/dutyRosterConfig';
import { BoardState } from '../types/board';

interface DailyScheduleWidgetProps {
  state: BoardState;
}

export function DailyScheduleWidget({ state }: DailyScheduleWidgetProps) {
  const [almatyNow, setAlmatyNow] = useState<AlmatyTimeSnapshot>(() =>
    getAlmatyTimeSnapshot()
  );

  // Sync every second with Asia/Almaty time for exact transition when next event starts
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getAlmatyTimeSnapshot();
      setAlmatyNow((prev) =>
        prev.dateKey === next.dateKey && prev.totalMinutes === next.totalMinutes
          ? prev
          : next
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const todaySchedule = useMemo(
    () => state.dailySchedules.find((s) => s.date === almatyNow.dateKey),
    [state.dailySchedules, almatyNow.dateKey]
  );

  const resolution = useMemo(
    () => resolveDailyScheduleStatus(todaySchedule?.items ?? [], almatyNow.totalMinutes),
    [todaySchedule, almatyNow.totalMinutes]
  );

  return (
    <section
      aria-label="Распорядок дня"
      className="bg-[#16191F] border border-[#292E38] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 shrink-0 overflow-hidden"
    >
      {/* Compact Widget Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-[#252A33]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 lg:w-7 lg:h-7 rounded-lg bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0">
            <CalendarClock className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#C8A24A]" aria-hidden="true" />
          </div>
          <h2 className="font-display text-sm sm:text-base lg:text-lg font-bold tracking-wide text-[#F4F6F9] leading-none">
            РАСПОРЯДОК ДНЯ
          </h2>
          <span className="font-mono tabular-nums text-[11px] lg:text-xs text-[#95A0AE]">
            · {formatDutyDateShort(almatyNow.dateKey)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {resolution.phase === 'active' && (
            <span className="px-2 py-0.5 rounded-md bg-[#C8A24A]/15 border border-[#C8A24A]/45 text-[10px] lg:text-[11px] font-bold tracking-wider uppercase text-[#F7D77E]">
              По распорядку
            </span>
          )}
          {resolution.phase === 'upcoming' && (
            <span className="px-2 py-0.5 rounded-md bg-[#1D212A] border border-[#2E3542] text-[10px] lg:text-[11px] font-semibold tracking-wider uppercase text-[#A8B2C0]">
              Ожидание начала
            </span>
          )}
          {resolution.phase === 'completed' && (
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/35 text-[10px] lg:text-[11px] font-semibold tracking-wider uppercase text-emerald-300">
              Завершён
            </span>
          )}
        </div>
      </div>

      {/* Content Stages */}
      {resolution.phase === 'empty' ? (
        <div className="py-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <p className="font-display text-sm sm:text-base font-semibold tracking-wide text-[#D8E0EB]">
            РАСПОРЯДОК ДНЯ НЕ СОСТАВЛЕН
          </p>
          <span className="text-xs text-[#8892A0]">
            Мероприятия на сегодня не запланированы
          </span>
        </div>
      ) : resolution.phase === 'completed' ? (
        <div className="px-3 py-2 rounded-xl bg-[#1A1D24] border border-[#2A303B] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <p className="text-xs sm:text-sm lg:text-base font-semibold text-[#E8EDF4] leading-snug">
              Мероприятия по расписанию на сегодня завершены
            </p>
          </div>
          {resolution.lastItem && (
            <span className="text-[11px] lg:text-xs text-[#8D97A5] font-mono tabular-nums shrink-0">
              Крайнее: {resolution.lastItem.time} · {resolution.lastItem.title}
            </span>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 lg:gap-2.5">
          {/* Current Event (Gold Accent) */}
          <div
            className={`sm:col-span-7 rounded-xl px-3 py-2 flex items-center gap-2.5 min-w-0 ${
              resolution.currentItem
                ? 'bg-[#C8A24A]/12 border border-[#C8A24A]/65'
                : 'bg-[#1A1D24] border border-[#282E38]'
            }`}
          >
            {resolution.currentItem ? (
              <>
                <span className="px-2 py-0.5 rounded-md bg-[#C8A24A] text-[#111317] font-mono tabular-nums text-xs sm:text-sm font-bold shrink-0">
                  {resolution.currentItem.time}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold tracking-wider uppercase text-[#F7D77E] leading-none mb-0.5">
                    Текущее мероприятие
                  </span>
                  <p className="text-xs sm:text-sm lg:text-[15px] font-bold text-[#F7F9FB] leading-snug whitespace-normal break-words">
                    {resolution.currentItem.title}
                  </p>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-[#C8A24A] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-[10px] font-semibold tracking-wider uppercase text-[#9AA4B2] leading-none mb-0.5">
                    Сейчас
                  </span>
                  <p className="text-xs sm:text-sm font-medium text-[#D5DCE6] leading-snug">
                    До начала первого мероприятия
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Next Event (Subdued Style) */}
          <div className="sm:col-span-5 rounded-xl px-3 py-2 bg-[#1A1D24] border border-[#282E38] flex items-center gap-2.5 min-w-0">
            {resolution.nextItem ? (
              <>
                <span className="px-2 py-0.5 rounded-md bg-[#222732] border border-[#323947] text-[#B7C0CE] font-mono tabular-nums text-xs sm:text-sm font-semibold shrink-0">
                  {resolution.nextItem.time}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold tracking-wider uppercase text-[#86909E] leading-none mb-0.5">
                    {resolution.phase === 'upcoming' ? 'Первое по плану' : 'Далее'}
                  </span>
                  <p className="text-xs sm:text-sm font-medium text-[#BCC5D1] leading-snug whitespace-normal break-words">
                    {resolution.nextItem.title}
                  </p>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold tracking-wider uppercase text-[#86909E] leading-none mb-0.5">
                  Далее
                </span>
                <p className="text-xs sm:text-sm text-[#95A0AE] leading-snug">
                  Заключительное мероприятие на сегодня
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
