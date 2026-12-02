import { useEffect, useMemo, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import {
  BATTALION_EVENT_ROTATE_MS,
  formatBattalionDateRange,
  getActiveBattalionEvents,
} from '../data/battalionEventsConfig';
import { getAlmatyDateKey } from '../data/dutyRosterConfig';
import { BoardState } from '../types/board';

interface CurrentBattalionEventWidgetProps {
  state: BoardState;
  compact?: boolean;
}

export function CurrentBattalionEventWidget({
  state,
  compact = false,
}: CurrentBattalionEventWidgetProps) {
  const [todayKey, setTodayKey] = useState<string>(() => getAlmatyDateKey(0));
  const [activeIndex, setActiveIndex] = useState(0);

  // Sync current calendar date in Asia/Almaty for midnight transitions
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = getAlmatyDateKey(0);
      setTodayKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeEvents = useMemo(
    () => getActiveBattalionEvents(state.battalionEvents, todayKey),
    [state.battalionEvents, todayKey]
  );

  useEffect(() => {
    if (activeEvents.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((prev) => (prev >= activeEvents.length ? 0 : prev));
  }, [activeEvents.length]);

  useEffect(() => {
    if (activeEvents.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % activeEvents.length);
    }, BATTALION_EVENT_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [activeEvents.length]);

  if (activeEvents.length === 0) {
    return null;
  }

  const safeIndex = activeIndex % activeEvents.length;
  const currentEvent = activeEvents[safeIndex];
  const dateRangeLabel = formatBattalionDateRange(
    currentEvent.startDate,
    currentEvent.endDate
  );

  return (
    <section
      aria-label="Сейчас в батальоне"
      className={`w-full md:col-start-2 md:justify-self-center max-w-[580px] xl:max-w-[700px] min-w-0 rounded-xl bg-[#181C24] border border-[#C8A24A]/45 flex flex-col justify-center overflow-hidden ${
        compact ? 'px-3 py-1.5 lg:px-4' : 'px-3.5 py-1.5 lg:px-4 lg:py-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          <CalendarRange
            className="w-3.5 h-3.5 text-[#C8A24A] shrink-0"
            aria-hidden="true"
          />
          <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.14em] text-[#C8A24A] leading-none truncate">
            СЕЙЧАС В БАТАЛЬОНЕ
          </span>
        </div>

        {activeEvents.length > 1 && (
          <span className="text-[10px] font-mono tabular-nums text-[#8F99A8] leading-none shrink-0">
            {safeIndex + 1} / {activeEvents.length}
          </span>
        )}
      </div>

      <div key={currentEvent.id} className="duty-fade-in min-w-0 mt-0.5">
        <p
          title={currentEvent.title}
          className="font-display text-base sm:text-lg lg:text-[1.2rem] xl:text-[1.35rem] font-bold tracking-wide text-[#F7F9FB] leading-tight truncate"
        >
          {currentEvent.title}
        </p>
        <p className="text-[11px] sm:text-xs font-medium text-[#BCC5D1] leading-tight truncate mt-0.5">
          {dateRangeLabel}
        </p>
      </div>
    </section>
  );
}
