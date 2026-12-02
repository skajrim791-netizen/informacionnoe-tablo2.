import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Film,
  Info,
  LayoutGrid,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
} from 'lucide-react';
import { Announcement, BoardState, DisplayMode } from '../types/board';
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
import { TarazWeatherWidget } from './TarazWeatherWidget';
import { TodayDutyWidget } from './TodayDutyWidget';
import { VideoPlayer } from './VideoPlayer';

interface TvDisplayProps {
  state: BoardState;
  onSetDisplayMode: (mode: DisplayMode) => void;
  onNextVideo: () => void;
  onPrevVideo: () => void;
  onSelectVideo: (index: number) => void;
  onOpenAdmin: () => void;
}

const CARDS_PER_PAGE = 4;
const AUTO_ROTATE_MS = 14000;

export function TvDisplay({
  state,
  onSetDisplayMode,
  onNextVideo,
  onPrevVideo,
  onSelectVideo,
  onOpenAdmin,
}: TvDisplayProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const { weather, isLoading: isWeatherLoading } = useTarazWeather();

  // Live 1-second digital clock
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback safely if iframe restricts fullscreen API
      setIsFullscreen((prev) => !prev);
    }
  };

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

  // Auto-rotate announcement pages on TV when more than 1 page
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
      return <AlertOctagon className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />;
    }
    if (priority === 'important') {
      return <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />;
    }
    return <Info className="w-5 h-5 text-[#9CA898] shrink-0" aria-hidden="true" />;
  };

  return (
    <div className="min-h-screen md:h-screen w-full bg-[#111317] graphite-grid text-[#EEF1F4] flex flex-col justify-between overflow-x-hidden md:overflow-hidden select-none">
      {/* Top Operator Bar (compact, clean, single-line controls) */}
      <div className="w-full bg-[#15181E]/95 border-b border-[#252A33] px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#1D2129] border border-[#2C323C] rounded-xl">
            <button
              type="button"
              onClick={() => onSetDisplayMode('announcements')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                state.displayMode === 'announcements'
                  ? 'bg-[#C8A24A] text-[#111317]'
                  : 'text-[#A8B1BE] hover:text-[#EEF1F4]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Объявления
            </button>
            <button
              type="button"
              onClick={() => onSetDisplayMode('video')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                state.displayMode === 'video'
                  ? 'bg-[#C8A24A] text-[#111317]'
                  : 'text-[#A8B1BE] hover:text-[#EEF1F4]'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              Видеорежим
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1D2129] border border-[#2F3540] text-[#D7DEE8] rounded-xl hover:bg-[#272C36] transition-colors whitespace-nowrap shrink-0"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                Обычный вид
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                Полный экран
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#242933] border border-[#38404E] text-[#EEF1F4] rounded-xl hover:bg-[#2F3643] transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C8A24A]" />
            Панель управления
          </button>
        </div>
      </div>

      {/* TV Header: Taraz Weather Widget + Current Battalion Event + Digital Clock & Russian Date */}
      <header className="w-full px-4 sm:px-6 lg:px-10 py-1.5 lg:py-2 border-b border-[#252A33] bg-[#14171C]/90 flex flex-col md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center gap-2 md:gap-3 lg:gap-5 shrink-0">
        <div className="min-w-0 flex flex-col items-start gap-1 md:col-start-1">
          <TarazWeatherWidget weather={weather} isLoading={isWeatherLoading} compact />
          <div className="flex items-center gap-2 text-xs sm:text-[13px] text-[#95A0AE] leading-tight">
            <span>Оперативное информирование персонала</span>
            {urgentCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-400 font-semibold">
                  Срочных сообщений: {urgentCount}
                </span>
              </>
            )}
          </div>
        </div>

        <CurrentBattalionEventWidget state={state} compact />

        {/* High-Contrast Digital Clock & Date */}
        <div className="flex sm:flex-row md:flex-col items-baseline md:items-end justify-between md:justify-center gap-2 md:gap-0.5 shrink-0 md:col-start-3">
          <time
            dateTime={now.toISOString()}
            className="font-mono tabular-nums text-3xl sm:text-4xl lg:text-[2.625rem] xl:text-[2.875rem] font-bold tracking-tight text-[#F7F9FB] leading-none"
          >
            {formatDigitalClock(now)}
          </time>
          <p className="text-xs sm:text-sm lg:text-base font-medium text-[#C8A24A] tracking-wide leading-tight">
            {formatRussianDate(now)}
          </p>
        </div>
      </header>

      {/* Main 16:9 Content Stage */}
      <main className="flex-1 min-h-0 w-full px-4 sm:px-6 lg:px-10 pt-2 pb-2.5 lg:pt-2.5 lg:pb-3 flex flex-col">
        {state.displayMode === 'announcements' ? (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row items-stretch gap-3 lg:gap-3.5 xl:gap-4">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3">
              <DailyScheduleWidget state={state} />

              {visibleAnnouncements.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center bg-[#16191F] border border-[#282D36] rounded-2xl p-6 text-center">
                  <p className="font-display text-2xl lg:text-3xl font-semibold text-[#E2E7EE] tracking-wide">
                    АКТИВНЫХ ОБЪЯВЛЕНИЙ НЕТ
                  </p>
                  <p className="mt-2 text-sm sm:text-base text-[#8E98A6] max-w-md">
                    Все уведомления сняты с публикации. Добавьте новое сообщение в
                    панели управления или переключитесь на видеорежим.
                  </p>
                  <div className="mt-5 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="px-4 py-2.5 text-sm font-semibold bg-[#C8A24A] text-[#111317] rounded-xl hover:bg-[#D5B25E] transition-colors"
                    >
                      Перейти в панель управления
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetDisplayMode('video')}
                      className="px-4 py-2.5 text-sm font-medium bg-[#1F242D] border border-[#323946] text-[#EEF1F4] rounded-xl hover:bg-[#292F3B] transition-colors"
                    >
                      Включить видеорежим
                    </button>
                  </div>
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
                        className={`${meta.cardClass} rounded-2xl flex flex-col justify-between p-3.5 sm:p-4 min-h-0 overflow-hidden transition-colors`}
                      >
                        <div className="min-h-0 flex flex-col">
                          {/* Card Top Strip: Priority label + unboxed metadata */}
                          <div
                            className={`pb-2 mb-2.5 ${meta.headerRuleClass} flex items-center justify-between gap-3 shrink-0`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderPriorityIcon(item.priority)}
                              <span
                                className={`px-2 py-0.5 text-xs sm:text-sm font-mono font-bold tracking-wider rounded-md ${meta.tagBgClass} ${meta.tagTextClass} whitespace-nowrap shrink-0`}
                              >
                                {meta.shortLabel}
                              </span>
                              {item.department && (
                                <span className="text-xs sm:text-sm text-[#A5AFBC] truncate">
                                  · {item.department}
                                </span>
                              )}
                            </div>
                            <span className="font-mono tabular-nums text-xs sm:text-sm text-[#8F99A8] whitespace-nowrap shrink-0">
                              {formatShortTime(item.createdAt)}
                            </span>
                          </div>

                          {/* Announcement Headline & Message */}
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
                                ? 'text-xl sm:text-2xl lg:text-3xl max-w-4xl'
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

              {/* Pagination Strip when > 4 announcements */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 shrink-0">
                  <span className="text-xs sm:text-sm text-[#8D97A5]">
                    Всего объявлений: {sortedAnnouncements.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPageIndex((p) => (p - 1 + totalPages) % totalPages)
                      }
                      aria-label="Предыдущая страница"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#1B1F26] border border-[#2C323C] text-[#DCE2EA] hover:bg-[#252A34] transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono tabular-nums text-xs sm:text-sm text-[#D5DCE6] px-2">
                      Страница {pageIndex + 1} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPageIndex((p) => (p + 1) % totalPages)}
                      aria-label="Следующая страница"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#1B1F26] border border-[#2C323C] text-[#DCE2EA] hover:bg-[#252A34] transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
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
              <TodayDutyWidget state={state} />
            </div>
          </div>
        ) : (
          /* VIDEO MODE STAGE */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
            <div className="lg:col-span-9 min-h-[260px] lg:min-h-0 h-full">
              <VideoPlayer
                video={activeVideo}
                totalCount={state.videos.length}
                currentIndex={state.activeVideoIndex}
                onNext={onNextVideo}
                onPrev={onPrevVideo}
              />
            </div>

            {/* Right Queue Column on TV */}
            <aside className="lg:col-span-3 bg-[#16191F] border border-[#292E38] rounded-2xl p-4 flex flex-col min-h-0">
              <div className="pb-3 mb-3 border-b border-[#252A33] flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold tracking-wide text-[#F3F5F8]">
                  ОЧЕРЕДЬ ВИДЕО
                </h2>
                <span className="font-mono tabular-nums text-xs text-[#C8A24A]">
                  {state.videos.length} шт.
                </span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {state.videos.length === 0 ? (
                  <p className="text-sm text-[#8B95A3] py-4">
                    Плейлист пуст. Добавьте ссылки в панели администратора.
                  </p>
                ) : (
                  state.videos.map((vid, idx) => {
                    const isActive = idx === state.activeVideoIndex;
                    return (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => onSelectVideo(idx)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors ${
                          isActive
                            ? 'bg-[#22262F] border-[#C8A24A]/70 text-[#F7F9FB]'
                            : 'bg-[#1A1D24] border-[#262B34] text-[#B5BECB] hover:bg-[#20242C]'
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
                            {isActive ? 'В эфире' : vid.kind === 'youtube' ? 'YouTube' : vid.kind === 'demo' ? 'Регламент' : 'Видео'}
                          </span>
                        </div>
                        <p className="text-sm font-medium leading-snug line-clamp-2">
                          {vid.title}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Bottom Scrolling Ticker (Бегущая строка) */}
      <InfoTickerFooter tickerText={state.tickerText} rssNews={state.rssNews} />
    </div>
  );
}
