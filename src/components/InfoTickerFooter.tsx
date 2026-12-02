import { ExternalLink } from 'lucide-react';
import {
  RSS_CATEGORY_META,
  getRssItemCategory,
  getRssItemSourceName,
  interleaveRssByCategory,
} from '../data/rssConfig';
import { RssNewsItem } from '../types/board';
import { formatRssDateTime } from '../utils/formatters';

interface InfoTickerFooterProps {
  tickerText: string;
  rssNews: RssNewsItem[];
  tall?: boolean;
}

export function InfoTickerFooter({
  tickerText,
  rssNews,
  tall = false,
}: InfoTickerFooterProps) {
  const cleanTickerText = tickerText.trim();
  const orderedRssNews = interleaveRssByCategory(rssNews);
  const hasContent = cleanTickerText.length > 0 || orderedRssNews.length > 0;

  const trackSpeedClass =
    orderedRssNews.length >= 13
      ? 'ticker-track-extended'
      : orderedRssNews.length >= 7
        ? 'ticker-track-medium'
        : '';

  const renderTrackHalf = (prefix: string, isClone: boolean) => (
    <div
      className="inline-flex items-center whitespace-nowrap"
      aria-hidden={isClone || undefined}
    >
      {cleanTickerText && (
        <span className="inline-flex items-center mr-8 text-[#ECEFF3]">
          <span>{cleanTickerText}</span>
          <span className="ml-8 text-[#C8A24A]" aria-hidden="true">
            ·
          </span>
        </span>
      )}

      {orderedRssNews.map((item) => {
        const category = getRssItemCategory(item);
        const categoryMeta = RSS_CATEGORY_META[category];
        const sourceName = getRssItemSourceName(item);
        const formattedDate = formatRssDateTime(item.publishedAt);
        return (
          <span
            key={`${prefix}-${item.id}`}
            className="inline-flex items-center gap-2.5 mr-10"
          >
            <span
              className={`px-2 py-0.5 rounded-md ${categoryMeta.badgeClass} text-[11px] sm:text-xs font-bold tracking-wider whitespace-nowrap`}
            >
              {categoryMeta.tickerBadge}
            </span>
            <span
              className={`text-xs sm:text-sm font-semibold ${categoryMeta.sourceTextClass} whitespace-nowrap`}
            >
              {sourceName}
            </span>
            {formattedDate && (
              <span className="font-mono tabular-nums text-xs sm:text-sm text-[#9AA4B2] whitespace-nowrap">
                {formattedDate}
              </span>
            )}
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={isClone ? -1 : undefined}
              title={item.summary || item.title}
              className="inline-flex items-center gap-1.5 text-[#F2F5F9] hover:text-[#F6D373] hover:underline transition-colors whitespace-nowrap"
            >
              <span>{item.title}</span>
              <ExternalLink
                className="w-3.5 h-3.5 text-[#C8A24A] shrink-0"
                aria-hidden="true"
              />
            </a>
            <span className="ml-3 text-[#C8A24A]/75" aria-hidden="true">
              ·
            </span>
          </span>
        );
      })}
    </div>
  );

  return (
    <footer
      className={`w-full bg-[#16191F] border-t border-[#2A303A] flex items-stretch shrink-0 ${
        tall ? 'h-14 lg:h-16' : 'h-12 lg:h-14'
      }`}
    >
      <div
        className={`${
          tall ? 'px-5 sm:px-7' : 'px-4 sm:px-6'
        } bg-[#C8A24A] text-[#111317] flex items-center justify-center shrink-0`}
      >
        <span className="font-display text-sm sm:text-base lg:text-lg font-bold tracking-wider whitespace-nowrap">
          ИНФОЛЕНТА
        </span>
      </div>
      <div className="flex-1 overflow-hidden flex items-center ticker-container">
        {hasContent && (
          <div
            className={`ticker-track ${trackSpeedClass} text-base sm:text-lg lg:text-xl font-medium text-[#ECEFF3] whitespace-nowrap`.trim()}
          >
            {renderTrackHalf('primary', false)}
            {renderTrackHalf('clone', true)}
          </div>
        )}
      </div>
    </footer>
  );
}
