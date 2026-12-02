import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertOctagon, AlertTriangle, Info } from 'lucide-react';
import { Announcement, BoardState } from '../types/board';
import { useTarazWeather } from '../hooks/useTarazWeather';
import {
  PRIORITY_CONFIG,
  formatDigitalClock,
  formatRussianDate,
  formatShortTime,
} from '../utils/formatters';
import { BirthdaysWidget } from './BirthdaysWidget';
import { CurrentBattalionEventWidget } from './CurrentBattalionEventWidget';
import { DailyScheduleWidget } from './DailyScheduleWidget';
import { InfoTickerFooter } from './InfoTickerFooter';
import { PhotoGalleryWidget } from './PhotoGalleryWidget';
import { TacticalLogo } from './TacticalLogo';
import { TarazWeatherWidget } from './TarazWeatherWidget';
import { TodayDutyWidget } from './TodayDutyWidget';
import { VideoPlayer } from './VideoPlayer';

interface DisplayPageProps {
  state: BoardState;
  onNextVideo: () => void;
  onPrevVideo: () => void;
}

const CARDS_PER_PAGE = 4;
const AUTO_ROTATE_MS = 14000;

export function DisplayPage({ state, onNextVideo, onPrevVideo }: DisplayPageProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [pageIndex, setPageIndex] = useState(0);
  const { weather, isLoading: isWeatherLoading } = useTarazWeather();

  // Live 1-second digital clock
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Browser fullscreen toggle via double-click or "F" key (zero visible controls)
  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore if browser or iframe restricts fullscreen API
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleFullscreen]);

  // Sort announcements: urgent -> important -> normal, then newest first
  const sortedAnnouncements = useMemo(() => {
    return [...state.announcements].sort((a, b) => {
      const weightDiff =
        PRIORITY_CONFIG[b.priority].weight - PRIORITY_CONFIG[a.priority].weight;
      if (weightDiff !== 0) return weightDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [state.announcements]);

  const totalPages = Math.max(1, Math.ceil(sortedAnnouncements.length / CARDS_PER_PAGE));

  useEffect(() => {
    if (pageIndex >= totalPages) {
      setPageIndex(0);
    }
  }, [pageIndex, totalPages]);

  // Auto-cycle pages when more than 4 announcements exist
  useEffect(() => {
    if (state.displayMode !== 'announcements' || totalPages <= 1) return;
    const timer = window.setInterval(() => {
      setPageIndex((prev) => (prev + 1) % totalPages);
    }, AUTO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [state.displayMode, totalPages]);

  const visibleAnnouncements = sortedAnnouncements.slice(
    pageIndex * CARDS_PER_PAGE,
    pageIndex * CARDS_PER_PAGE + CARDS_PER_PAGE
  );

  const activeVideo = state.videos[state.activeVideoIndex] ?? state.videos[0];
  const urgentCount = sortedAnnouncements.filter((a) => a.priority === 'urgent').length;

  const renderPriorityIcon = (priority: Announcement['priority']) => {
    if (priority === 'urgent') {
      return <AlertOctagon className="w-5 h-5 lg:w-6 lg:h-6 text-red-400 shrink-0" aria-hidden="true" />;
    }
    if (priority === 'important') {
      return <AlertTriangle className="w-5 h-5 lg:w-6 lg:h-6 text-amber-400 shrink-0" aria-hidden="true" />;
    }
    return <Info className="w-5 h-5 lg:w-6 lg:h-6 text-[#9CA898] shrink-0" aria-hidden="true" />;
  };

  return (
    <div
      onDoubleClick={() => void toggleFullscreen()}
      className="min-h-screen md:h-screen w-full bg-[#111317] graphite-grid text-[#EEF1F4] flex flex-col justify-between overflow-x-hidden md:overflow-hidden select-none"
    >
      {/* Top Header: Taraz Weather Widget + Current Battalion Event + Digital Clock & Current Russian Date */}
      <header className="w-full px-4 sm:px-6 lg:px-10 py-2 lg:py-2.5 border-b border-[#252A33] bg-[#14171C]/95 flex flex-col md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center gap-2 md:gap-3 lg:gap-5 shrink-0">
        <div className="min-w-0 flex flex-col items-start gap-1 md:col-start-1">
          <TarazWeatherWidget weather={weather} isLoading={isWeatherLoading} />
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-[13px] text-[#95A0AE] leading-tight">
            <span>Оперативное информирование персонала</span>
            {urgentCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-400 font-semibold tabular-nums">
                  Срочных сообщений: {urgentCount}
                </span>
              </>
            )}
          </div>
        </div>

        <CurrentBattalionEventWidget state={state} />

        {/* High-Contrast Digital Clock & Date */}
        <div className="flex sm:flex-row md:flex-col items-baseline md:items-end justify-between md:justify-center gap-2 md:gap-0.5 shrink-0 md:col-start-3">
          <time
            dateTime={now.toISOString()}
            className="font-mono tabular-nums text-3xl sm:text-4xl lg:text-[2.75rem] xl:text-[3rem] font-bold tracking-tight text-[#F7F9FB] leading-none"
          >
            {formatDigitalClock(now)}
          </time>
          <p className="text-xs sm:text-sm lg:text-base font-medium text-[#C8A24A] tracking-wide leading-tight">
            {formatRussianDate(now)}
          </p>
        </div>
      </header>

      {/* Main 16:9 Information Content Area */}
      <main className="flex-1 min-h-0 w-full px-4 sm:px-6 lg:px-10 pt-2 pb-2.5 lg:pt-2.5 lg:pb-3 flex flex-col">
        {state.displayMode === 'announcements' ? (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row items-stretch gap-3 lg:gap-3.5 xl:gap-4">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3">
              <DailyScheduleWidget state={state} />

              {visibleAnnouncements.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center bg-[#16191F] border border-[#282D36] rounded-2xl p-6 lg:p-8 text-center">
                  <TacticalLogo className="w-12 h-12 lg:w-14 lg:h-14 mb-4 opacity-85" />
                  <p className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#E2E7EE] tracking-wide">
                    АКТИВНЫХ ОБЪЯВЛЕНИЙ НЕТ
                  </p>
                  <p className="mt-2.5 text-sm sm:text-base lg:text-lg text-[#8E98A6] max-w-xl">
                    Система работает в штатном режиме. Новые объявления появятся на экране
                    автоматически сразу после публикации.
                  </p>
                </div>
              ) : (
                <div
                  className={`flex-1 min-h-0 grid gap-3 lg:gap-4 ${
                    visibleAnnouncements.length === 1
                      ? 'grid-cols-1'
                      : visibleAnnouncements.length === 2
                        ? 'grid-cols-1 lg:grid-cols-2'
                        : 'grid-cols-1 md:grid-cols-2 md:grid-rows-2'
                  }`}
                >
                  {visibleAnnouncements.map((item) => {
                    const meta = PRIORITY_CONFIG[item.priority];
                    const isSingle = visibleAnnouncements.length === 1;
                    return (
                      <article
                        key={item.id}
                        className={`${meta.cardClass} rounded-2xl flex flex-col justify-between p-3.5 sm:p-4 lg:p-5 min-h-0 overflow-hidden`}
                      >
                        <div className="min-h-0 flex flex-col">
                          <div
                            className={`pb-2 mb-2.5 ${meta.headerRuleClass} flex items-center justify-between gap-3 shrink-0`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderPriorityIcon(item.priority)}
                              <span
                                className={`px-2.5 py-0.5 text-xs sm:text-sm lg:text-base font-mono font-bold tracking-wider rounded-md ${meta.tagBgClass} ${meta.tagTextClass} whitespace-nowrap shrink-0`}
                              >
                                {meta.shortLabel}
                              </span>
                              {item.department && (
                                <span className="text-xs sm:text-sm lg:text-base text-[#A5AFBC] truncate">
                                  · {item.department}
                                </span>
                              )}
                            </div>
                            <time
                              dateTime={item.createdAt}
                              className="font-mono tabular-nums text-xs sm:text-sm lg:text-base text-[#8F99A8] whitespace-nowrap shrink-0"
                            >
                              {formatShortTime(item.createdAt)}
                            </time>
                          </div>

                          {item.title && (
                            <h2
                              className={`font-display font-bold tracking-wide text-[#F7F9FB] mb-2 leading-tight shrink-0 ${
                                isSingle
                                  ? 'text-3xl sm:text-4xl lg:text-5xl'
                                  : 'text-lg sm:text-xl lg:text-2xl'
                              }`}
                            >
                              {item.title}
                            </h2>
                          )}

                          <p
                            className={`text-[#DDE3EB] leading-relaxed font-medium overflow-hidden ${
                              isSingle
                                ? 'text-xl sm:text-2xl lg:text-3xl max-w-5xl'
                                : 'text-sm sm:text-base lg:text-lg'
                            }`}
                          >
                            {item.message}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Non-interactive page status when > 4 announcements */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 shrink-0 text-xs sm:text-sm text-[#8D97A5]">
                  <span className="tabular-nums">
                    Всего объявлений: {sortedAnnouncements.length}
                  </span>
                  <span className="font-mono tabular-nums text-[#C8A24A]">
                    Страница {pageIndex + 1} / {totalPages}
                  </span>
                </div>
              )}
            </div>

            {/* Center Column: Birthdays (Top) + Photo Gallery / Our Team (Bottom) */}
            <div className="w-full md:w-[240px] lg:w-[270px] xl:w-[300px] 2xl:w-[360px] shrink-0 min-h-0 md:h-full md:max-h-full overflow-hidden flex flex-col gap-3">
              <BirthdaysWidget state={state} />
              <PhotoGalleryWidget state={state} />
            </div>

            {/* Right Column: Today Duty Roster */}
            <div className="w-full md:w-[240px] lg:w-[265px] xl:w-[290px] 2xl:w-[350px] shrink-0 min-h-0 md:h-full md:max-h-full overflow-hidden flex flex-col">
              <TodayDutyWidget state={state} kiosk />
            </div>
          </div>
        ) : (
          /* Passive Kiosk Video Mode */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
            <div className="lg:col-span-9 min-h-[260px] lg:min-h-0 h-full">
              <VideoPlayer
                video={activeVideo}
                totalCount={state.videos.length}
                currentIndex={state.activeVideoIndex}
                onNext={onNextVideo}
                onPrev={onPrevVideo}
                kiosk
              />
            </div>

            <aside className="lg:col-span-3 bg-[#16191F] border border-[#292E38] rounded-2xl p-5 flex flex-col min-h-0">
              <div className="pb-3 mb-3 border-b border-[#252A33] flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
                  ОЧЕРЕДЬ ВИДЕО
                </h2>
                <span className="font-mono tabular-nums text-xs text-[#C8A24A]">
                  {state.videos.length} шт.
                </span>
              </div>

              <div className="flex-1 overflow-hidden space-y-2.5">
                {state.videos.length === 0 ? (
                  <p className="text-sm text-[#8B95A3] py-4">
                    Плейлист видеороликов пуст.
                  </p>
                ) : (
                  state.videos.map((vid, idx) => {
                    const isActive = idx === state.activeVideoIndex;
                    return (
                      <div
                        key={vid.id}
                        className={`w-full p-3 rounded-xl border ${
                          isActive
                            ? 'bg-[#22262F] border-[#C8A24A]/70 text-[#F7F9FB]'
                            : 'bg-[#1A1D24] border-[#262B34] text-[#B5BECB]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs mb-1">
                          <span
                            className={`font-mono tabular-nums font-semibold ${
                              isActive ? 'text-[#C8A24A]' : 'text-[#7F8998]'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="text-[11px] text-[#8A94A3]">
                            {isActive
                              ? 'В эфире'
                              : vid.kind === 'youtube'
                                ? 'YouTube'
                                : vid.kind === 'demo'
                                  ? 'Регламент'
                                  : 'Видео'}
                          </span>
                        </div>
                        <p className="text-sm font-medium leading-snug line-clamp-2">
                          {vid.title}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Bottom Scrolling Ticker */}
      <InfoTickerFooter tickerText={state.tickerText} rssNews={state.rssNews} tall />
    </div>
  );
}
