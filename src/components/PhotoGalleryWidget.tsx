import { useEffect, useMemo, useState } from 'react';
import { Camera } from 'lucide-react';
import { resolveGalleryPresentation } from '../data/birthdayConfig';
import { formatPersonnelDisplay, getAlmatyDateKey } from '../data/dutyRosterConfig';
import { BoardState } from '../types/board';

interface PhotoGalleryWidgetProps {
  state: BoardState;
}

const SLIDE_INTERVAL_MS = 6500;

export function PhotoGalleryWidget({ state }: PhotoGalleryWidgetProps) {
  const [todayKey, setTodayKey] = useState<string>(() => getAlmatyDateKey(0));
  const [slideIndex, setSlideIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, true>>({});

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getAlmatyDateKey(0);
      setTodayKey((prev) => (prev === next ? prev : next));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Reset failed URL cache whenever board photo list changes
  useEffect(() => {
    setFailedUrls({});
  }, [state.photos]);

  const resolution = useMemo(
    () => resolveGalleryPresentation(state.personnel, state.photos, todayKey),
    [state.personnel, state.photos, todayKey]
  );

  const validSlides = useMemo(
    () => resolution.slides.filter((slide) => !failedUrls[slide.photo.url]),
    [resolution.slides, failedUrls]
  );

  useEffect(() => {
    if (slideIndex >= validSlides.length) {
      setSlideIndex(0);
    }
  }, [slideIndex, validSlides.length]);

  useEffect(() => {
    if (validSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % validSlides.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [validSlides.length]);

  const isTodayBirthdayMode = resolution.mode === 'today_birthdays';

  return (
    <section
      aria-label="Фотогалерея"
      className={`relative flex-1 min-h-[280px] md:min-h-0 w-full rounded-2xl border overflow-hidden transition-colors ${
        isTodayBirthdayMode
          ? 'bg-[#16191F] border-[#C8A24A]/65'
          : 'bg-[#16191F] border-[#292E38]'
      }`}
    >
      {validSlides.length > 0 ? (
        validSlides.map((slide, idx) => {
          const isActive = idx === slideIndex;
          return (
            <img
              key={slide.photo.id}
              src={slide.photo.url}
              alt={
                slide.member
                  ? formatPersonnelDisplay(slide.member)
                  : slide.photo.caption || 'Фотография'
              }
              aria-hidden={!isActive}
              onError={() => {
                setFailedUrls((prev) =>
                  prev[slide.photo.url] ? prev : { ...prev, [slide.photo.url]: true }
                );
              }}
              className={`absolute inset-0 w-full h-full object-cover object-center block select-none transition-opacity duration-700 ease-in-out ${
                isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
              }`}
            />
          );
        })
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#16191F]">
          <Camera className="w-8 h-8 text-[#363E4D]" aria-hidden="true" />
        </div>
      )}
    </section>
  );
}
