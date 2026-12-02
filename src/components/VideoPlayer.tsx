import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { extractYoutubeId } from '../data/sampleData';
import { VideoItem } from '../types/board';
import { formatSeconds } from '../utils/formatters';

interface VideoPlayerProps {
  video: VideoItem | undefined;
  totalCount: number;
  currentIndex: number;
  onNext: () => void;
  onPrev: () => void;
  compact?: boolean;
  kiosk?: boolean;
}

interface DemoSlideContent {
  code: string;
  heading: string;
  points: string[];
  accent: string;
}

const DEMO_CONTENT: Record<string, DemoSlideContent> = {
  'demo://safety-briefing': {
    code: 'РЕГЛАМЕНТ 01',
    heading: 'Пожарная безопасность и пути эвакуации',
    points: [
      'Свободный доступ к запасным выходам и первичным средствам пожаротушения',
      'При звуковом сигнале оповещения отключить питание рабочих стендов',
      'Сбор персонала на площадке № 2 согласно схеме объекта',
    ],
    accent: '#E59F2B',
  },
  'demo://access-protocol': {
    code: 'РЕГЛАМЕНТ 02',
    heading: 'Порядок прохода через контрольно-пропускной пункт',
    points: [
      'Предъявление электронного пропуска в развёрнутом виде на посту охраны',
      'Регистрация вносимого измерительного и фотооборудования у дежурного',
      'Парковка личного транспорта строго в отведённом внешнем секторе',
    ],
    accent: '#C8A24A',
  },
  'demo://equipment-check': {
    code: 'РЕГЛАМЕНТ 03',
    heading: 'Контроль средств индивидуальной защиты на смене',
    points: [
      'Проверка исправности защитных касок, очков и сигнальных жилетов до начала работ',
      'Ежесменный осмотр диэлектрических перчаток и страховочных систем',
      'При обнаружении дефекта — немедленная замена через склад снабжения',
    ],
    accent: '#7C9070',
  },
};

export function VideoPlayer({
  video,
  totalCount,
  currentIndex,
  onNext,
  onPrev,
  compact = false,
  kiosk = false,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(16);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Reset playback state when active video changes
  useEffect(() => {
    setIsPlaying(true);
    setProgress(0);
    setCurrentTime(0);
    setVideoError(null);
    setDuration(video?.durationSec || 16);
  }, [video?.id, video?.url, video?.durationSec]);

  // Procedural 60fps canvas briefing playback for built-in demo reels
  useEffect(() => {
    if (!video || video.kind !== 'demo') return;

    const totalSec = video.durationSec || 16;
    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const slide: DemoSlideContent =
      DEMO_CONTENT[video.url] || {
        code: 'МАТЕРИАЛ',
        heading: video.title,
        points: [
          'Информационный видеоролик системы оповещения',
          'Последовательное воспроизведение активного плейлиста',
        ],
        accent: '#C8A24A',
      };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (isPlaying) {
        elapsed += dt;
        if (elapsed >= totalSec) {
          onNext();
          return;
        }
        setCurrentTime(elapsed);
        setProgress((elapsed / totalSec) * 100);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;

          // Deep matte graphite background
          ctx.fillStyle = '#12151A';
          ctx.fillRect(0, 0, w, h);

          // Subtle technical grid
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
          ctx.lineWidth = 1;
          const gridStep = 48;
          for (let x = 0; x < w; x += gridStep) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y < h; y += gridStep) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          // Subtle animated scan sweep line
          const scanX = ((elapsed * 140) % (w + 200)) - 100;
          const grad = ctx.createLinearGradient(scanX - 90, 0, scanX + 90, 0);
          grad.addColorStop(0, 'rgba(200, 162, 74, 0)');
          grad.addColorStop(0.5, 'rgba(200, 162, 74, 0.06)');
          grad.addColorStop(1, 'rgba(200, 162, 74, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(scanX - 90, 0, 180, h);

          // Corner framing brackets
          const m = 42;
          const bLen = 28;
          ctx.strokeStyle = slide.accent;
          ctx.lineWidth = 2.5;
          // Top-left
          ctx.beginPath();
          ctx.moveTo(m, m + bLen);
          ctx.lineTo(m, m);
          ctx.lineTo(m + bLen, m);
          ctx.stroke();
          // Top-right
          ctx.beginPath();
          ctx.moveTo(w - m - bLen, m);
          ctx.lineTo(w - m, m);
          ctx.lineTo(w - m, m + bLen);
          ctx.stroke();
          // Bottom-left
          ctx.beginPath();
          ctx.moveTo(m, h - m - bLen);
          ctx.lineTo(m, h - m);
          ctx.lineTo(m + bLen, h - m);
          ctx.stroke();
          // Bottom-right
          ctx.beginPath();
          ctx.moveTo(w - m - bLen, h - m);
          ctx.lineTo(w - m, h - m);
          ctx.lineTo(w - m, h - m - bLen);
          ctx.stroke();

          // Category code line
          ctx.fillStyle = slide.accent;
          ctx.font = '600 20px "JetBrains Mono", monospace';
          ctx.fillText(slide.code, 96, 118);

          // Main heading
          ctx.fillStyle = '#F3F5F8';
          ctx.font = '700 46px "Oswald", sans-serif';
          ctx.fillText(slide.heading.toUpperCase(), 96, 180, w - 192);

          // Divider hairline
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(96, 206, w - 192, 1.5);

          // Sequential reveal points
          slide.points.forEach((point, idx) => {
            const threshold = idx * 2.2;
            const alpha = Math.max(0.18, Math.min(1, (elapsed - threshold + 1.2) / 0.8));
            const yPos = 280 + idx * 96;

            ctx.globalAlpha = alpha;
            ctx.fillStyle = slide.accent;
            ctx.font = '700 22px "JetBrains Mono", monospace';
            ctx.fillText(`0${idx + 1}`, 96, yPos);

            ctx.fillStyle = '#DCE2EA';
            ctx.font = '500 26px "Manrope", sans-serif';
            ctx.fillText(point, 152, yPos, w - 248);
          });
          ctx.globalAlpha = 1;

          // Bottom timeline indicator inside canvas
          const barW = w - 192;
          const barY = h - 84;
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(96, barY, barW, 4);
          ctx.fillStyle = slide.accent;
          ctx.fillRect(96, barY, barW * (elapsed / totalSec), 4);
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [video, isPlaying, onNext]);

  // YouTube iframe ended message listener + fallback timer
  useEffect(() => {
    if (!video || video.kind !== 'youtube') return;

    const handleMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      try {
        const payload = JSON.parse(event.data);
        if (payload?.event === 'onStateChange' && payload?.info === 0) {
          onNext();
        }
      } catch {
        // ignore non-JSON messages
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [video, onNext]);

  // MP4 native video controls sync
  useEffect(() => {
    if (!video || video.kind !== 'mp4') return;
    const el = videoRef.current;
    if (!el) return;
    if (isPlaying) {
      el.play().catch(() => {
        // Autoplay might require muted state
        el.muted = true;
        setIsMuted(true);
        el.play().catch(() => {});
      });
    } else {
      el.pause();
    }
  }, [isPlaying, video]);

  // In passive kiosk mode (/display), recover automatically if one video fails to decode/load
  useEffect(() => {
    if (!kiosk || !videoError || totalCount <= 1) return;
    const timer = window.setTimeout(() => {
      onNext();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [kiosk, videoError, totalCount, onNext]);

  if (!video) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#14171C] border border-[#2A2F38] rounded-2xl p-8 text-center">
        <p className="text-xl font-semibold text-[#EEF1F4] mb-2">
          Плейлист видео пуст
        </p>
        <p className="text-sm text-[#8F98A6] max-w-md">
          Добавьте ссылки на видеоролики в панели управления, чтобы запустить
          последовательное воспроизведение.
        </p>
      </div>
    );
  }

  const youtubeId = video.kind === 'youtube' ? extractYoutubeId(video.url) : null;

  return (
    <div className="relative w-full h-full bg-[#0D0F12] border border-[#2B303A] rounded-2xl overflow-hidden group flex flex-col">
      {/* Main Media Stage */}
      <div className="relative flex-1 w-full h-full min-h-0 flex items-center justify-center bg-[#0D0F12]">
        {video.kind === 'demo' && (
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            className="w-full h-full object-contain"
          />
        )}

        {video.kind === 'youtube' && youtubeId && (
          <iframe
            ref={iframeRef}
            key={video.id}
            src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&mute=${
              isMuted ? 1 : 0
            }&rel=0&enablejsapi=1&playsinline=1`}
            title={video.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        )}

        {video.kind === 'youtube' && !youtubeId && (
          <div className="flex flex-col items-center justify-center p-6 text-center gap-3">
            <AlertTriangle className="w-10 h-10 text-amber-400" />
            <p className="text-base font-medium text-[#EEF1F4]">
              Некорректная ссылка YouTube
            </p>
            <p className="text-xs text-[#8F98A6] break-all max-w-md">{video.url}</p>
            {!kiosk && totalCount > 1 && (
              <button
                type="button"
                onClick={onNext}
                className="mt-2 px-4 py-2 text-xs font-medium bg-[#C8A24A] text-[#111317] rounded hover:bg-[#D5B25E] transition-colors"
              >
                Перейти к следующему видео
              </button>
            )}
          </div>
        )}

        {video.kind === 'mp4' && !videoError && (
          <video
            ref={videoRef}
            key={video.id}
            src={video.url}
            autoPlay
            loop={totalCount <= 1}
            muted={isMuted}
            playsInline
            preload="auto"
            onEnded={() => {
              if (totalCount <= 1) {
                const el = videoRef.current;
                if (el) {
                  el.currentTime = 0;
                  el.play().catch(() => {});
                }
                return;
              }
              onNext();
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              setCurrentTime(el.currentTime);
              if (el.duration && Number.isFinite(el.duration)) {
                setDuration(el.duration);
                setProgress((el.currentTime / el.duration) * 100);
              }
            }}
            onError={() => {
              setVideoError(
                'Не удалось воспроизвести видеофайл (проверьте формат MP4 H.264 или доступность источника).'
              );
            }}
            className="w-full h-full object-contain bg-black"
          />
        )}

        {video.kind === 'mp4' && videoError && (
          <div className="flex flex-col items-center justify-center p-6 text-center gap-3 max-w-lg">
            <AlertTriangle className="w-10 h-10 text-amber-400" />
            <p className="text-base font-semibold text-[#EEF1F4]">{video.title}</p>
            <p className="text-sm text-[#9AA3B0]">{videoError}</p>
            <p className="text-xs font-mono text-[#6F7885] break-all">{video.url}</p>
            {!kiosk && (
              <div className="flex items-center gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setVideoError(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#22262E] text-[#EEF1F4] border border-[#353B47] rounded-xl hover:bg-[#2A2F39] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Повторить
                </button>
                {totalCount > 1 && (
                  <button
                    type="button"
                    onClick={onNext}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#C8A24A] text-[#111317] rounded-xl hover:bg-[#D5B25E] transition-colors"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Следующий ролик
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Transport & Queue Overlay */}
      <div
        className={`bg-[#15181E]/95 border-t border-[#2A2F38] px-4 ${
          compact ? 'py-2' : 'py-3'
        } flex items-center justify-between gap-4`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-[#8F98A6] mb-0.5">
            <span className="font-mono tabular-nums text-[#C8A24A] font-semibold">
              {currentIndex + 1} / {totalCount}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {video.kind === 'demo'
                ? 'Встроенный ролик'
                : video.kind === 'youtube'
                  ? 'YouTube'
                  : video.storageKey
                    ? 'Загруженное видео'
                    : 'Видеопоток'}
            </span>
            {video.kind !== 'youtube' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatSeconds(currentTime)} / {formatSeconds(duration)}
                </span>
              </>
            )}
          </div>
          <p className="text-sm font-medium text-[#EEF1F4] truncate">{video.title}</p>
        </div>

        {!kiosk && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={totalCount <= 1}
              aria-label="Предыдущее видео"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#20242C] border border-[#2F3540] text-[#DCE2EA] hover:bg-[#2A303A] disabled:opacity-40 transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {video.kind !== 'youtube' && (
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#C8A24A] text-[#111317] hover:bg-[#D5B25E] transition-colors"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
            )}

            {video.kind === 'mp4' && (
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#20242C] border border-[#2F3540] text-[#DCE2EA] hover:bg-[#2A303A] transition-colors"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            )}

            <button
              type="button"
              onClick={onNext}
              disabled={totalCount <= 1}
              aria-label="Следующее видео"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#20242C] border border-[#2F3540] text-[#DCE2EA] hover:bg-[#2A303A] disabled:opacity-40 transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Thin playback progress line at very bottom */}
      {video.kind !== 'youtube' && (
        <div className="h-1 w-full bg-[#22262F]">
          <div
            className="h-full bg-[#C8A24A] transition-[width] duration-150 ease-linear"
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      )}
    </div>
  );
}
