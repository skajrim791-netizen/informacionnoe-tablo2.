import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react';
import {
  DUTY_GROUPS,
  formatDutyDateShort,
  formatPersonnelDisplay,
  getActiveDutyDateKey,
  getMsUntilNextDutySwitch,
  isGroupComplete,
} from '../data/dutyRosterConfig';
import { BoardState, DutyGroupKey } from '../types/board';

interface TodayDutyWidgetProps {
  state: BoardState;
  kiosk?: boolean;
}

const SHORT_GROUP_HOLD_MS = 6500;
const TOP_INITIAL_PAUSE_MS = 2200;
const SCROLL_DOWN_PX_PER_SEC = 26;
const MIN_SCROLL_DOWN_MS = 2500;
const BOTTOM_PAUSE_MS = 2600;
const SCROLL_UP_PX_PER_SEC = 48;
const MIN_SCROLL_UP_MS = 1800;
const TOP_END_PAUSE_MS = 600;
const OVERFLOW_TOLERANCE_PX = 2;

function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

export interface DutyScrollFrame {
  offsetPx: number;
  cycleCompleted: boolean;
}

export function computeDutyScrollFrame(
  elapsedMs: number,
  overflowPx: number
): DutyScrollFrame {
  const safeElapsed = Math.max(0, elapsedMs);
  const safeOverflow = Math.max(0, overflowPx);

  if (safeOverflow <= OVERFLOW_TOLERANCE_PX) {
    return {
      offsetPx: 0,
      cycleCompleted: safeElapsed >= SHORT_GROUP_HOLD_MS,
    };
  }

  const downDurationMs = Math.max(
    MIN_SCROLL_DOWN_MS,
    Math.round((safeOverflow / SCROLL_DOWN_PX_PER_SEC) * 1000)
  );
  const upDurationMs = Math.max(
    MIN_SCROLL_UP_MS,
    Math.round((safeOverflow / SCROLL_UP_PX_PER_SEC) * 1000)
  );

  const tDownStart = TOP_INITIAL_PAUSE_MS;
  const tBottomStart = tDownStart + downDurationMs;
  const tUpStart = tBottomStart + BOTTOM_PAUSE_MS;
  const tTopReturnEnd = tUpStart + upDurationMs;
  const tCycleEnd = tTopReturnEnd + TOP_END_PAUSE_MS;

  if (safeElapsed < tDownStart) {
    return { offsetPx: 0, cycleCompleted: false };
  }

  if (safeElapsed < tBottomStart) {
    const progress = (safeElapsed - tDownStart) / downDurationMs;
    return {
      offsetPx: safeOverflow * easeInOutSine(progress),
      cycleCompleted: false,
    };
  }

  if (safeElapsed < tUpStart) {
    return { offsetPx: safeOverflow, cycleCompleted: false };
  }

  if (safeElapsed < tTopReturnEnd) {
    const progress = (safeElapsed - tUpStart) / upDurationMs;
    return {
      offsetPx: safeOverflow * (1 - easeInOutSine(progress)),
      cycleCompleted: false,
    };
  }

  return {
    offsetPx: 0,
    cycleCompleted: safeElapsed >= tCycleEnd,
  };
}

export function TodayDutyWidget({ state, kiosk = false }: TodayDutyWidgetProps) {
  const [activeDutyDateKey, setActiveDutyDateKey] = useState<string>(() => getActiveDutyDateKey(0));
  const [activeIndex, setActiveIndex] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  // Switch daily duty roster automatically at 08:30:00 UTC+06:00 without page reload
  useEffect(() => {
    let switchTimeoutId: number | null = null;

    const syncActiveDutyDate = () => {
      const next = getActiveDutyDateKey(0);
      setActiveDutyDateKey((prev) => (prev === next ? prev : next));
    };

    const scheduleNextSwitch = () => {
      if (switchTimeoutId !== null) {
        window.clearTimeout(switchTimeoutId);
      }
      const delayMs = Math.max(50, getMsUntilNextDutySwitch() + 25);
      switchTimeoutId = window.setTimeout(() => {
        syncActiveDutyDate();
        scheduleNextSwitch();
      }, delayMs);
    };

    syncActiveDutyDate();
    scheduleNextSwitch();

    const fallbackInterval = window.setInterval(syncActiveDutyDate, 15_000);
    const handleWakeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncActiveDutyDate();
      scheduleNextSwitch();
    };

    window.addEventListener('focus', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);

    return () => {
      if (switchTimeoutId !== null) {
        window.clearTimeout(switchTimeoutId);
      }
      window.clearInterval(fallbackInterval);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
    };
  }, []);

  const personnelById = useMemo(
    () => new Map(state.personnel.map((p) => [p.id, p])),
    [state.personnel]
  );

  const personnelIdSet = useMemo(
    () => new Set(state.personnel.map((p) => p.id)),
    [state.personnel]
  );

  const activeSchedule = useMemo(
    () => state.dutySchedules.find((s) => s.date === activeDutyDateKey),
    [state.dutySchedules, activeDutyDateKey]
  );

  const activeGroups = useMemo(() => {
    if (!activeSchedule) return [];
    return DUTY_GROUPS.filter((group) =>
      isGroupComplete(group.key, activeSchedule.groups[group.key], personnelIdSet)
    );
  }, [activeSchedule, personnelIdSet]);

  useEffect(() => {
    if (activeIndex >= activeGroups.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, activeGroups.length]);

  const currentGroup = activeGroups[activeIndex] ?? null;

  const getSlotPersonLabel = (groupKey: DutyGroupKey, slotId: string): string => {
    const list = activeSchedule?.groups[groupKey];
    const match = list?.find((item) => item.slotId === slotId);
    if (!match) return '—';
    const member = personnelById.get(match.personnelId);
    return member ? formatPersonnelDisplay(member) : '—';
  };

  // Signature changes whenever date, active group, or displayed names change
  const contentSignature = useMemo(() => {
    if (!currentGroup || !activeSchedule) return `${activeDutyDateKey}:empty`;
    const list = activeSchedule.groups[currentGroup.key] ?? [];
    const pairs = list
      .map((item) => {
        const member = personnelById.get(item.personnelId);
        const label = member ? formatPersonnelDisplay(member) : item.personnelId;
        return `${item.slotId}=${label}`;
      })
      .join('|');
    return `${activeDutyDateKey}:${currentGroup.key}:${pairs}`;
  }, [currentGroup, activeSchedule, activeDutyDateKey, personnelById]);

  const activeGroupsCount = activeGroups.length;

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;

    if (!currentGroup || !viewport || !track) {
      return;
    }

    let rafId = 0;
    let cancelled = false;
    let cycleStartMs = 0;
    let overflowPx = 0;

    const applyTransform = (offsetPx: number) => {
      track.style.transform = `translate3d(0, -${offsetPx.toFixed(2)}px, 0)`;
    };

    const measureOverflow = () => {
      const viewHeight = viewport.clientHeight;
      const contentHeight = track.scrollHeight;
      const nextOverflow = Math.max(0, Math.ceil(contentHeight - viewHeight));
      overflowPx = nextOverflow <= OVERFLOW_TOLERANCE_PX ? 0 : nextOverflow;
    };

    // Always start from the very top when group, date, or roster data changes
    applyTransform(0);
    measureOverflow();

    const onResize = () => {
      measureOverflow();
      if (overflowPx === 0) {
        applyTransform(0);
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            onResize();
          })
        : null;

    resizeObserver?.observe(viewport);
    resizeObserver?.observe(track);
    window.addEventListener('resize', onResize);

    const step = (nowMs: number) => {
      if (cancelled) return;
      if (cycleStartMs === 0) {
        cycleStartMs = nowMs;
        measureOverflow();
      }

      const elapsed = nowMs - cycleStartMs;
      const { offsetPx, cycleCompleted } = computeDutyScrollFrame(elapsed, overflowPx);
      applyTransform(offsetPx);

      if (cycleCompleted) {
        if (activeGroupsCount > 1) {
          setActiveIndex((prev) => (prev + 1) % activeGroupsCount);
          return;
        }
        // Single active group: restart smooth cycle cleanly from top
        cycleStartMs = nowMs;
        measureOverflow();
        applyTransform(0);
      }

      rafId = window.requestAnimationFrame(step);
    };

    // Wait one frame after render/mount so layout dimensions settle before starting
    rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      measureOverflow();
      cycleStartMs = performance.now();
      rafId = window.requestAnimationFrame(step);
    });

    return () => {
      cancelled = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      track.style.transform = 'translate3d(0, 0, 0)';
    };
  }, [contentSignature, activeGroupsCount, currentGroup]);

  return (
    <aside className="bg-[#16191F] border border-[#292E38] rounded-2xl p-3 sm:p-3.5 lg:p-4 flex flex-col min-h-0 max-h-full w-full overflow-hidden">
      {/* Widget Header */}
      <div className="pb-2 mb-2 border-b border-[#252A33] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 lg:w-8 lg:h-8 rounded-xl bg-[#C8A24A]/15 border border-[#C8A24A]/35 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#C8A24A]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base lg:text-lg font-bold tracking-wide text-[#F4F6F9] leading-tight">
              СЕГОДНЯ В НАРЯДЕ
            </h2>
            <p className="font-mono tabular-nums text-[10px] lg:text-[11px] text-[#95A0AE] leading-tight">
              {formatDutyDateShort(activeDutyDateKey)}
            </p>
          </div>
        </div>

        {activeGroups.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            {!kiosk && activeGroups.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((prev) => (prev - 1 + activeGroups.length) % activeGroups.length)
                }
                aria-label="Предыдущий наряд"
                className="w-6 h-6 rounded-lg bg-[#1C2029] border border-[#2E3542] flex items-center justify-center text-[#CBD3DF] hover:bg-[#252B36] transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
            <span className="px-2 py-0.5 rounded-md bg-[#1F242E] border border-[#303744] font-mono tabular-nums text-[11px] font-semibold text-[#C8A24A]">
              {activeIndex + 1} / {activeGroups.length}
            </span>
            {!kiosk && activeGroups.length > 1 && (
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % activeGroups.length)}
                aria-label="Следующий наряд"
                className="w-6 h-6 rounded-lg bg-[#1C2029] border border-[#2E3542] flex items-center justify-center text-[#CBD3DF] hover:bg-[#252B36] transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Group Stage */}
      {!currentGroup ? (
        <div className="flex flex-col items-center justify-center text-center px-2 py-3 sm:py-4">
          <p className="font-display text-sm sm:text-base font-semibold text-[#DCE2EB] tracking-wide">
            НАРЯДЫ НА СЕГОДНЯ НЕ НАЗНАЧЕНЫ
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[#8B95A3] max-w-xs leading-snug">
            Данные о заступившем суточном наряде появятся после утверждения в панели управления.
          </p>
        </div>
      ) : (
        <div
          key={`${activeDutyDateKey}-${currentGroup.key}`}
          className="flex-1 min-h-0 flex flex-col duty-fade-in overflow-hidden"
        >
          {/* Active Group Title Strip (stationary inside widget) */}
          <div className="px-2.5 py-1.5 mb-2 rounded-xl bg-[#1E222B] border border-[#C8A24A]/45 flex items-center justify-between gap-2 shrink-0">
            <span className="font-display text-xs sm:text-sm lg:text-base font-bold tracking-wider text-[#F7D77E] leading-tight whitespace-normal break-words">
              {currentGroup.title}
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#BCC5D1] shrink-0">
              {currentGroup.slots.length} чел.
            </span>
          </div>

          {/* Scrollable Inner Roster Viewport */}
          <div ref={viewportRef} className="flex-1 min-h-0 overflow-hidden relative">
            <div ref={trackRef} className="pb-1 will-change-transform">
              {currentGroup.key === 'floors' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 gap-2">
                  {([1, 2, 3, 4] as const).map((floorNum) => {
                    const floorSlots = currentGroup.slots.filter((s) => s.floor === floorNum);
                    return (
                      <div
                        key={floorNum}
                        className="p-2 rounded-xl bg-[#1A1D24] border border-[#282E39] flex flex-col min-w-0"
                      >
                        <div className="pb-1 mb-1 border-b border-[#252B36] flex items-center justify-between">
                          <span className="text-[10px] font-bold tracking-wider uppercase text-[#C8A24A]">
                            {floorNum}-Й ЭТАЖ
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {floorSlots.map((slot) => {
                            const roleShort = slot.slotNumber
                              ? `Дневальный №${slot.slotNumber}`
                              : 'Дежурный';
                            return (
                              <div key={slot.slotId} className="min-w-0">
                                <p className="text-[10px] lg:text-[11px] text-[#8E98A6] leading-tight whitespace-normal break-words">
                                  {roleShort}
                                </p>
                                <p className="text-xs lg:text-[13px] font-semibold text-[#F2F5F9] leading-snug whitespace-normal break-words">
                                  {getSlotPersonLabel(currentGroup.key, slot.slotId)}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : currentGroup.key === 'guard' ? (
                <div className="flex flex-col gap-1.5">
                  {/* Top 3 command posts */}
                  <div className="grid grid-cols-1 gap-1.5 shrink-0">
                    {currentGroup.slots.slice(0, 3).map((slot) => (
                      <div
                        key={slot.slotId}
                        className="px-2.5 py-1.5 rounded-xl bg-[#1D2129] border border-[#2E3543] flex flex-col gap-0.5 min-w-0"
                      >
                        <span className="text-[11px] text-[#A5AFBC] leading-tight whitespace-normal break-words">
                          {slot.label}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-[#F7F9FB] leading-snug whitespace-normal break-words">
                          {getSlotPersonLabel(currentGroup.key, slot.slotId)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* 6 sentries in 2 compact columns */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 gap-1.5">
                    {currentGroup.slots.slice(3).map((slot) => (
                      <div
                        key={slot.slotId}
                        className="px-2.5 py-1.5 rounded-xl bg-[#191C23] border border-[#262B35] flex flex-col justify-center min-w-0"
                      >
                        <span className="text-[10px] lg:text-[11px] text-[#8E98A6] leading-tight whitespace-normal break-words">
                          {slot.label}
                        </span>
                        <span className="text-xs lg:text-[13px] font-semibold text-[#EEF1F4] leading-snug whitespace-normal break-words mt-0.5">
                          {getSlotPersonLabel(currentGroup.key, slot.slotId)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {currentGroup.slots.map((slot) => (
                    <div
                      key={slot.slotId}
                      className="px-3 py-1.5 lg:py-2 rounded-xl bg-[#1A1D24] border border-[#282E38] flex flex-col gap-0.5 min-w-0"
                    >
                      <span className="text-[11px] lg:text-xs font-medium text-[#9EA8B6] leading-tight whitespace-normal break-words">
                        {slot.label}
                      </span>
                      <span className="text-xs sm:text-sm lg:text-[15px] font-bold text-[#F5F7FA] leading-snug whitespace-normal break-words">
                        {getSlotPersonLabel(currentGroup.key, slot.slotId)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rotation Dots Indicator (stationary footer inside widget) */}
      {activeGroups.length > 1 && (
        <div className="pt-2 mt-2 border-t border-[#232832] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10px] text-[#8D97A5] whitespace-nowrap">
            Автосмена групп наряда
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {activeGroups.map((grp, idx) => {
              const isActive = idx === activeIndex;
              return (
                <span
                  key={grp.key}
                  aria-label={grp.title}
                  className={`h-1.5 rounded-full transition-all ${
                    isActive ? 'w-4 bg-[#C8A24A]' : 'w-1.5 bg-[#323946]'
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
