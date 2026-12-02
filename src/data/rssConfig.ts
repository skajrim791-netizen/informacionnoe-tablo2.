import type { RssNewsCategory, RssNewsItem, RssNewsLanguage } from '../types/board.ts';

export const MAX_RSS_ITEMS_PER_CATEGORY = 6;
export const RSS_CATEGORIES_ORDER: RssNewsCategory[] = ['mod', 'kazakhstan', 'world'];
export const MAX_RSS_NEWS_ITEMS = MAX_RSS_ITEMS_PER_CATEGORY * RSS_CATEGORIES_ORDER.length; // 18
export const MAX_DISMISSED_RSS_IDS = 250;

export interface RssCategoryMeta {
  label: string;
  tickerBadge: string;
  badgeClass: string;
  sourceTextClass: string;
}

export const RSS_CATEGORY_META: Record<RssNewsCategory, RssCategoryMeta> = {
  mod: {
    label: 'Минобороны РК',
    tickerBadge: 'МИНОБОРОНЫ РК',
    badgeClass: 'bg-[#C8A24A]/15 border border-[#C8A24A]/45 text-[#F6D373]',
    sourceTextClass: 'text-[#D8B96A]',
  },
  kazakhstan: {
    label: 'Казахстан',
    tickerBadge: 'КАЗАХСТАН',
    badgeClass: 'bg-[#7C9070]/15 border border-[#7C9070]/45 text-[#B6CBA9]',
    sourceTextClass: 'text-[#A9C29C]',
  },
  world: {
    label: 'Мир',
    tickerBadge: 'МИР',
    badgeClass: 'bg-[#5B7A9F]/15 border border-[#5B7A9F]/45 text-[#A9C7E8]',
    sourceTextClass: 'text-[#9BBBE0]',
  },
};

export function normalizeRssCategory(value: unknown): RssNewsCategory {
  if (value === 'kazakhstan' || value === 'world' || value === 'mod') {
    return value;
  }
  return 'mod';
}

export function normalizeRssLanguage(value: unknown): RssNewsLanguage | undefined {
  if (value === 'ru' || value === 'kk') {
    return value;
  }
  return undefined;
}

export function getRssItemCategory(item: Pick<RssNewsItem, 'category'>): RssNewsCategory {
  return normalizeRssCategory(item.category);
}

export function getRssItemSourceName(
  item: Pick<RssNewsItem, 'category' | 'sourceName'>
): string {
  if (typeof item.sourceName === 'string' && item.sourceName.trim().length > 0) {
    return item.sourceName.trim();
  }
  const category = getRssItemCategory(item);
  return RSS_CATEGORY_META[category].label;
}

export function interleaveRssByCategory(items: RssNewsItem[]): RssNewsItem[] {
  if (items.length <= 1) return items;

  const buckets: Record<RssNewsCategory, RssNewsItem[]> = {
    mod: [],
    kazakhstan: [],
    world: [],
  };

  for (const item of items) {
    const category = getRssItemCategory(item);
    buckets[category].push(item);
  }

  for (const category of RSS_CATEGORIES_ORDER) {
    buckets[category].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  }

  const result: RssNewsItem[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const category of RSS_CATEGORIES_ORDER) {
      const next = buckets[category].shift();
      if (next) {
        result.push(next);
        added = true;
      }
    }
  }

  return result;
}
