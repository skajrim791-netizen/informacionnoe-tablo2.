import crypto from 'node:crypto';
import {
  MAX_DISMISSED_RSS_IDS,
  MAX_RSS_ITEMS_PER_CATEGORY,
  MAX_RSS_NEWS_ITEMS,
  RSS_CATEGORIES_ORDER,
  getRssItemCategory,
  interleaveRssByCategory,
  normalizeRssCategory,
} from '../data/rssConfig.ts';
import type {
  RssNewsCategory,
  RssNewsItem,
  RssNewsLanguage,
} from '../types/board.ts';

export { MAX_DISMISSED_RSS_IDS, MAX_RSS_NEWS_ITEMS };

export const MOD_RSS_FEED_URL = 'https://www.gov.kz/api/v1/public/rss/mod/news/ru';
export const MOD_RSS_LABEL = 'НОВОСТИ МИНОБОРОНЫ РК';
export const MOD_RSS_POLL_INTERVAL_MS = 12 * 60 * 1000; // 12 minutes
const RSS_FETCH_TIMEOUT_MS = 12_000;
const SAME_HOST_DELAY_MS = 200;
const MAX_RSS_ITEM_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface RssFeedSource {
  id: string;
  url: string;
  category: RssNewsCategory;
  sourceName: string;
  language: RssNewsLanguage;
  allowedHosts: string[];
}

export const DEFAULT_RSS_SOURCES: RssFeedSource[] = [
  // 1. Новости Минобороны РК (приоритетная категория, RU + KK)
  {
    id: 'mod-ru',
    url: MOD_RSS_FEED_URL,
    category: 'mod',
    sourceName: 'Минобороны РК',
    language: 'ru',
    allowedHosts: ['gov.kz'],
  },
  {
    id: 'mod-kk',
    url: 'https://www.gov.kz/api/v1/public/rss/mod/news/kk',
    category: 'mod',
    sourceName: 'ҚР Қорғаныс министрлігі',
    language: 'kk',
    allowedHosts: ['gov.kz'],
  },

  // 2. Новости Казахстана (RU + KK)
  {
    id: 'akorda-ru',
    url: 'https://www.akorda.kz/ru/rss',
    category: 'kazakhstan',
    sourceName: 'Акорда',
    language: 'ru',
    allowedHosts: ['akorda.kz'],
  },
  {
    id: 'akorda-kk',
    url: 'https://www.akorda.kz/kz/rss',
    category: 'kazakhstan',
    sourceName: 'Ақорда',
    language: 'kk',
    allowedHosts: ['akorda.kz'],
  },
  {
    id: 'egemen-kk',
    url: 'https://egemen.kz/rss',
    category: 'kazakhstan',
    sourceName: 'Egemen Qazaqstan',
    language: 'kk',
    allowedHosts: ['egemen.kz'],
  },
  {
    id: 'kt-ru',
    url: 'https://www.kt.kz/rus/rss',
    category: 'kazakhstan',
    sourceName: 'Kazakhstan Today',
    language: 'ru',
    allowedHosts: ['kt.kz'],
  },
  {
    id: 'kt-kk',
    url: 'https://www.kt.kz/kaz/rss',
    category: 'kazakhstan',
    sourceName: 'Kazakhstan Today',
    language: 'kk',
    allowedHosts: ['kt.kz'],
  },
  {
    id: 'tengri-ru',
    url: 'https://tengrinews.kz/news.rss',
    category: 'kazakhstan',
    sourceName: 'Tengrinews',
    language: 'ru',
    allowedHosts: ['tengrinews.kz'],
  },
  {
    id: 'tengri-kk',
    url: 'https://kaz.tengrinews.kz/news.rss',
    category: 'kazakhstan',
    sourceName: 'Tengrinews KZ',
    language: 'kk',
    allowedHosts: ['tengrinews.kz'],
  },

  // 3. Мировые новости (RU + международная повестка РК на RU/KK)
  {
    id: 'un-ru',
    url: 'https://news.un.org/feed/subscribe/ru/news/all/rss.xml',
    category: 'world',
    sourceName: 'Новости ООН',
    language: 'ru',
    allowedHosts: ['news.un.org', 'un.org'],
  },
  {
    id: 'euronews-ru',
    url: 'https://ru.euronews.com/rss',
    category: 'world',
    sourceName: 'Euronews',
    language: 'ru',
    allowedHosts: ['euronews.com'],
  },
  {
    id: 'dw-ru',
    url: 'https://rss.dw.com/xml/rss-ru-news',
    category: 'world',
    sourceName: 'DW',
    language: 'ru',
    allowedHosts: ['dw.com', 'rss.dw.com'],
  },
  {
    id: 'bbc-ru',
    url: 'https://feeds.bbci.co.uk/russian/rss.xml',
    category: 'world',
    sourceName: 'BBC News',
    language: 'ru',
    allowedHosts: ['bbc.com', 'bbc.co.uk'],
  },
  {
    id: 'mfa-ru',
    url: 'https://www.gov.kz/api/v1/public/rss/mfa/news/ru',
    category: 'world',
    sourceName: 'МИД РК',
    language: 'ru',
    allowedHosts: ['gov.kz'],
  },
  {
    id: 'mfa-kk',
    url: 'https://www.gov.kz/api/v1/public/rss/mfa/news/kk',
    category: 'world',
    sourceName: 'ҚР СІМ',
    language: 'kk',
    allowedHosts: ['gov.kz'],
  },
];

const TRACKING_QUERY_PARAMS = new Set([
  'at_medium',
  'at_campaign',
  'maca',
  'fbclid',
  'yclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'from',
]);

// Targeted filter for commercial ads, bookmakers/gambling, financial scams, and explicit tabloid spam.
// Avoids blocking legitimate political, economic, military, or societal news.
const AD_OR_SPAM_TEXT_PATTERNS: RegExp[] = [
  /(^|[^\p{L}])на\s+прав(ах|е)\s+реклам\p{L}*/iu,
  /(^|[^\p{L}])партн[её]рск(ий|ая|ое|ие)\s+материал\p{L}*/iu,
  /(^|[^\p{L}])рекламн(ый|ая|ое|ые)\s+(материал|публикац\p{L}*|стать\p{L}*|пост)/iu,
  /(^|[^\p{L}])демеушілік\s+материал\p{L}*/iu,
  /(^|[^\p{L}])серіктестік\s+материал\p{L}*/iu,
  /(^|[^\p{L}])жарнама(лық)?\s+(материал|хабарландыру|негізінде)/iu,
  /(^|[^\p{L}])erid\s*:/iu,
  /(^|[^\p{L}])промокод\p{L}*/iu,
  /(^|[^\p{L}])букмекер(ск\p{L}*)?/iu,
  /(^|[^\p{L}])ставк(и|а)\s+на\s+спорт/iu,
  /(^|[^\p{L}])онлайн[-\s]?казино/iu,
  /(^|[^\p{L}])игров(ые|ых)\s+автомат\p{L}*/iu,
  /(^|[^\p{L}])фрибет\p{L}*/iu,
  /(^|[^\p{L}])тотализатор\p{L}*/iu,
  /(^|[^\p{L}])(1xbet|parimatch|olimpbet|fonbet|melbet|mostbet|pin-?up)([^\p{L}]|$)/iu,
  /(^|[^\p{L}])финансов(ая|ой)\s+пирамид\p{L}*/iu,
  /(^|[^\p{L}])быстр(ый|ого)\s+заработ(ок|ка)\s+в\s+интернете/iu,
  /(^|[^\p{L}])(порнограф\p{L}*|эротик\p{L}*)([^\p{L}]|$)/iu,
];

const BLOCKED_FEED_CATEGORIES = new Set([
  'реклама',
  'промо',
  'партнерский материал',
  'партнёрский материал',
  'на правах рекламы',
  'спецпроект',
  'жарнама',
  'серіктестік',
  'sponsored',
  'sponsor',
  'advertorial',
  'promo',
  'promotion',
  'шоу-бизнес',
  'жұлдыздар',
]);

const STOPWORDS_FOR_DEDUP = new Set([
  'как',
  'что',
  'для',
  'при',
  'или',
  'над',
  'под',
  'про',
  'без',
  'уже',
  'еще',
  'ещё',
  'это',
  'так',
  'все',
  'всё',
  'был',
  'была',
  'были',
  'будет',
  'года',
  'году',
  'более',
  'после',
  'через',
  'между',
  'около',
  'вместо',
  'заявил',
  'сообщил',
  'рассказал',
  'қазақстан',
  'қазақстанда',
  'туралы',
  'және',
  'үшін',
  'бойынша',
  'осы',
  'деп',
  'болды',
]);

function unwrapCdata(input: string): string {
  return input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

export function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#34;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&nbsp;': ' ',
    '&laquo;': '«',
    '&raquo;': '»',
    '&ndash;': '–',
    '&mdash;': '—',
  };

  let out = input;
  // Decode up to 2 passes to handle double-escaped entities like &amp;nbsp;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = out
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_m, dec: string) => {
        const code = Number.parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      })
      .replace(/&(amp|lt|gt|quot|apos|nbsp|laquo|raquo|ndash|mdash);/gi, (m) => {
        return named[m.toLowerCase()] ?? m;
      });
    if (next === out) break;
    out = next;
  }
  return out;
}

export function stripHtmlToPlainText(raw: string): string {
  const decoded = decodeHtmlEntities(unwrapCdata(raw));
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateSummary(text: string, maxLength = 220): string {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > 80 ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trim()}…`;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeRssSourceUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

function isAllowedSourceHost(url: string, allowedHosts?: string[]): boolean {
  if (!allowedHosts || allowedHosts.length === 0) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return allowedHosts.some((allowed) => {
      const normalized = allowed.toLowerCase();
      return host === normalized || host.endsWith(`.${normalized}`);
    });
  } catch {
    return false;
  }
}

export function isUnwantedRssContent(params: {
  title: string;
  summary?: string;
  categories?: string[];
  sourceUrl?: string;
  allowedHosts?: string[];
}): boolean {
  const { title, summary = '', categories = [], sourceUrl, allowedHosts } = params;

  if (sourceUrl && !isAllowedSourceHost(sourceUrl, allowedHosts)) {
    return true;
  }

  for (const rawCat of categories) {
    const normalizedCat = rawCat.trim().toLowerCase();
    if (BLOCKED_FEED_CATEGORIES.has(normalizedCat)) {
      return true;
    }
  }

  const combined = `${title} ${summary}`;
  return AD_OR_SPAM_TEXT_PATTERNS.some((pattern) => pattern.test(combined));
}

function extractTagValue(itemXml: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = regex.exec(itemXml);
  return match ? match[1] : '';
}

function extractAllTagValues(itemXml: string, tagName: string): string[] {
  const regex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const values: string[] = [];
  for (const match of itemXml.matchAll(regex)) {
    const cleaned = stripHtmlToPlainText(match[1]);
    if (cleaned) values.push(cleaned);
  }
  return values;
}

function extractAtomLink(entryXml: string): string {
  const altMatch =
    /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(entryXml) ||
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i.exec(entryXml) ||
    /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(entryXml);
  return altMatch ? decodeHtmlEntities(altMatch[1].trim()) : '';
}

function makeStableRssItemId(externalId: string): string {
  const hash = crypto.createHash('sha1').update(externalId).digest('hex').slice(0, 16);
  return `rss-${hash}`;
}

export interface ParseRssMeta {
  category?: RssNewsCategory;
  sourceName?: string;
  language?: RssNewsLanguage;
  allowedHosts?: string[];
  baseUrl?: string;
  nowMs?: number;
}

function resolveFeedItemUrl(rawUrl: string, baseUrl?: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (isSafeHttpUrl(trimmed)) {
    return normalizeRssSourceUrl(trimmed);
  }
  if (baseUrl && trimmed.startsWith('/')) {
    try {
      const resolved = new URL(trimmed, baseUrl).toString();
      return isSafeHttpUrl(resolved) ? normalizeRssSourceUrl(resolved) : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function parseRssFeedXml(xmlText: string, meta: ParseRssMeta = {}): RssNewsItem[] {
  const nowMs = meta.nowMs ?? Date.now();
  const category = normalizeRssCategory(meta.category);
  const sourceName = meta.sourceName?.trim() || 'Минобороны РК';
  const language = meta.language;

  const rssBlocks = xmlText.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];
  const isAtom = rssBlocks.length === 0;
  const itemBlocks = isAtom
    ? xmlText.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) ?? []
    : rssBlocks;

  const parsedItems: RssNewsItem[] = [];

  for (const itemXml of itemBlocks) {
    const rawTitle = extractTagValue(itemXml, 'title');
    const rawLink = isAtom
      ? extractAtomLink(itemXml) || unwrapCdata(extractTagValue(itemXml, 'link')).trim()
      : unwrapCdata(extractTagValue(itemXml, 'link')).trim();
    const rawGuid = unwrapCdata(extractTagValue(itemXml, isAtom ? 'id' : 'guid')).trim();
    const rawDesc = isAtom
      ? extractTagValue(itemXml, 'summary') || extractTagValue(itemXml, 'content')
      : extractTagValue(itemXml, 'description');
    const rawPubDate = unwrapCdata(
      extractTagValue(itemXml, isAtom ? 'updated' : 'pubDate') ||
        extractTagValue(itemXml, 'published') ||
        extractTagValue(itemXml, 'dc:date')
    ).trim();
    const itemCategories = extractAllTagValues(itemXml, 'category');

    const title = stripHtmlToPlainText(rawTitle).slice(0, 260);
    if (!title || title.length < 8) continue;

    const candidateUrl =
      resolveFeedItemUrl(rawLink, meta.baseUrl) ||
      resolveFeedItemUrl(rawGuid, meta.baseUrl);
    if (!candidateUrl) continue;

    const plainSummary = stripHtmlToPlainText(rawDesc);
    const summary = truncateSummary(plainSummary || title, 220);

    if (
      isUnwantedRssContent({
        title,
        summary,
        categories: itemCategories,
        sourceUrl: candidateUrl,
        allowedHosts: meta.allowedHosts,
      })
    ) {
      continue;
    }

    const parsedTimestamp = Date.parse(rawPubDate);
    if (rawPubDate && !Number.isNaN(parsedTimestamp)) {
      if (nowMs - parsedTimestamp > MAX_RSS_ITEM_AGE_MS) {
        continue;
      }
      if (parsedTimestamp - nowMs > MAX_FUTURE_SKEW_MS) {
        continue;
      }
    }

    const publishedAt = !Number.isNaN(parsedTimestamp)
      ? new Date(Math.min(parsedTimestamp, nowMs)).toISOString()
      : new Date(nowMs).toISOString();

    const externalId = (rawGuid || candidateUrl).trim().slice(0, 512);

    parsedItems.push({
      id: makeStableRssItemId(`${category}:${externalId}`),
      externalId,
      title,
      summary,
      sourceUrl: candidateUrl,
      publishedAt,
      category,
      sourceName,
      ...(language ? { language } : {}),
    });
  }

  return parsedItems;
}

export function parseModRssXml(xmlText: string): RssNewsItem[] {
  return parseRssFeedXml(xmlText, {
    category: 'mod',
    sourceName: 'Минобороны РК',
    language: 'ru',
  });
}

function tokenizeHeadline(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS_FOR_DEDUP.has(token));
}

function areHeadlinesSimilar(aTokens: string[], bTokens: string[]): boolean {
  if (aTokens.length === 0 || bTokens.length === 0) return false;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return false;
  const jaccard = intersection / union;
  const minOverlap = intersection / Math.min(setA.size, setB.size);
  return jaccard >= 0.7 || (intersection >= 4 && minOverlap >= 0.8);
}

function getBilingualMirrorKey(item: Pick<RssNewsItem, 'sourceUrl' | 'publishedAt'>): string | null {
  try {
    const parsed = new URL(item.sourceUrl);
    const host = parsed.hostname.toLowerCase();

    // Kazakhstan Today publishes exact bilingual mirror URLs sharing trailing numeric ID
    if (host === 'kt.kz' || host.endsWith('.kt.kz')) {
      const idMatch = /_(\d{6,})\.html$/i.exec(parsed.pathname);
      if (idMatch) {
        return `mirror:kt:${idMatch[1]}`;
      }
    }

    // Akorda publishes exact RU/KZ twin decrees at identical timestamps
    if (host === 'akorda.kz' || host.endsWith('.akorda.kz')) {
      const ts = Date.parse(item.publishedAt);
      if (!Number.isNaN(ts)) {
        return `mirror:akorda:${Math.round(ts / 120_000)}`;
      }
    }

    // MOD RK / MFA RK gov.kz feeds often share exact bilingual timestamps
    if (host === 'gov.kz' || host.endsWith('.gov.kz')) {
      const ts = Date.parse(item.publishedAt);
      if (!Number.isNaN(ts) && parsed.pathname.includes('/mod/')) {
        return `mirror:gov-mod:${Math.round(ts / 300_000)}`;
      }
      if (!Number.isNaN(ts) && parsed.pathname.includes('/mfa/')) {
        return `mirror:gov-mfa:${Math.round(ts / 300_000)}`;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function deduplicateNewsPool(
  candidates: RssNewsItem[],
  dismissedSet: Set<string>
): RssNewsItem[] {
  const sorted = [...candidates].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );

  const seenExternalIds = new Set<string>();
  const seenUrls = new Set<string>();
  const seenMirrors = new Set<string>();
  const keptTokens: Array<{ lang: string; tokens: string[] }> = [];
  const deduped: RssNewsItem[] = [];

  for (const item of sorted) {
    const normalizedUrl = normalizeRssSourceUrl(item.sourceUrl);
    if (
      dismissedSet.has(item.id) ||
      dismissedSet.has(item.externalId) ||
      dismissedSet.has(normalizedUrl)
    ) {
      continue;
    }

    if (seenExternalIds.has(item.externalId) || seenUrls.has(normalizedUrl)) {
      continue;
    }

    const mirrorKey = getBilingualMirrorKey({
      sourceUrl: normalizedUrl,
      publishedAt: item.publishedAt,
    });
    if (mirrorKey && seenMirrors.has(mirrorKey)) {
      continue;
    }

    const tokens = tokenizeHeadline(item.title);
    const lang = item.language ?? 'ru';
    const isDuplicateTitle = keptTokens.some(
      (prev) => prev.lang === lang && areHeadlinesSimilar(prev.tokens, tokens)
    );
    if (isDuplicateTitle) {
      continue;
    }

    seenExternalIds.add(item.externalId);
    seenUrls.add(normalizedUrl);
    if (mirrorKey) seenMirrors.add(mirrorKey);
    keptTokens.push({ lang, tokens });
    deduped.push({
      ...item,
      sourceUrl: normalizedUrl,
      category: getRssItemCategory(item),
    });
  }

  return deduped;
}

function selectBalancedCategoryItems(
  dedupedPool: RssNewsItem[],
  limit: number,
  reservedKazakhSlots: number
): RssNewsItem[] {
  if (dedupedPool.length <= limit) {
    return dedupedPool;
  }

  const selected: RssNewsItem[] = [];
  const selectedIds = new Set<string>();

  if (reservedKazakhSlots > 0) {
    const kkItems = dedupedPool.filter((item) => item.language === 'kk');
    for (const item of kkItems.slice(0, reservedKazakhSlots)) {
      selected.push(item);
      selectedIds.add(item.id);
    }
  }

  for (const item of dedupedPool) {
    if (selected.length >= limit) break;
    if (selectedIds.has(item.id)) continue;
    selected.push(item);
    selectedIds.add(item.id);
  }

  return selected.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

export function mergeRssNewsItems(params: {
  existing: RssNewsItem[];
  incoming: RssNewsItem[];
  dismissedIds: string[];
  limit?: number;
  succeededCategories?: Set<RssNewsCategory>;
}): { items: RssNewsItem[]; addedCount: number; changed: boolean } {
  const {
    existing,
    incoming,
    dismissedIds,
    limit = MAX_RSS_NEWS_ITEMS,
    succeededCategories,
  } = params;

  const dismissedSet = new Set(dismissedIds);
  const perCategoryLimit = Math.max(
    1,
    Math.floor(limit / RSS_CATEGORIES_ORDER.length) || MAX_RSS_ITEMS_PER_CATEGORY
  );

  const existingById = new Set(existing.map((item) => item.externalId));
  const selectedAll: RssNewsItem[] = [];

  for (const category of RSS_CATEGORIES_ORDER) {
    const existingCat = existing
      .filter((item) => getRssItemCategory(item) === category)
      .filter(
        (item) =>
          !dismissedSet.has(item.id) &&
          !dismissedSet.has(item.externalId) &&
          !dismissedSet.has(normalizeRssSourceUrl(item.sourceUrl))
      );

    const incomingCat = incoming.filter((item) => getRssItemCategory(item) === category);

    // If a category failed completely during sync, preserve all existing items untouched.
    if (succeededCategories && !succeededCategories.has(category) && incomingCat.length === 0) {
      selectedAll.push(...existingCat.slice(0, perCategoryLimit));
      continue;
    }

    const dedupedCat = deduplicateNewsPool([...incomingCat, ...existingCat], dismissedSet);
    const reservedKk = category === 'world' ? 1 : 2;
    const pickedCat = selectBalancedCategoryItems(dedupedCat, perCategoryLimit, reservedKk);
    selectedAll.push(...pickedCat);
  }

  const finalItems = interleaveRssByCategory(selectedAll).slice(0, limit);
  const addedCount = finalItems.filter((item) => !existingById.has(item.externalId)).length;

  const changed =
    finalItems.length !== existing.length ||
    finalItems.some(
      (item, idx) =>
        item.externalId !== existing[idx]?.externalId ||
        item.category !== existing[idx]?.category ||
        item.sourceName !== existing[idx]?.sourceName
    );

  return {
    items: finalItems,
    addedCount,
    changed,
  };
}

function parseEnvFeedList(rawEnv: string | undefined, category: RssNewsCategory): RssFeedSource[] | null {
  if (rawEnv === undefined) return null;
  const trimmed = rawEnv.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'off') {
    return [];
  }

  const entries = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  const customSources: RssFeedSource[] = [];
  entries.forEach((entry, index) => {
    const [rawUrl, rawName, rawLang] = entry.split('|').map((p) => p.trim());
    if (!isSafeHttpUrl(rawUrl)) return;
    let host = '';
    try {
      host = new URL(rawUrl).hostname.toLowerCase();
    } catch {
      return;
    }
    const language: RssNewsLanguage = rawLang === 'kk' ? 'kk' : 'ru';
    customSources.push({
      id: `env-${category}-${index + 1}`,
      url: rawUrl,
      category,
      sourceName: rawName || host,
      language,
      allowedHosts: host ? [host] : [],
    });
  });

  return customSources;
}

export function getConfiguredRssSources(): RssFeedSource[] {
  const customModUrl = process.env.MOD_RSS_FEED_URL?.trim();
  const envMod = parseEnvFeedList(process.env.RSS_FEED_URLS_MOD, 'mod');
  const envKz = parseEnvFeedList(process.env.RSS_FEED_URLS_KAZAKHSTAN, 'kazakhstan');
  const envWorld = parseEnvFeedList(process.env.RSS_FEED_URLS_WORLD, 'world');

  const modSources =
    envMod ??
    DEFAULT_RSS_SOURCES.filter((s) => s.category === 'mod').map((source) => {
      if (source.id === 'mod-ru' && customModUrl && isSafeHttpUrl(customModUrl)) {
        return { ...source, url: customModUrl };
      }
      return source;
    });

  const kzSources = envKz ?? DEFAULT_RSS_SOURCES.filter((s) => s.category === 'kazakhstan');
  const worldSources = envWorld ?? DEFAULT_RSS_SOURCES.filter((s) => s.category === 'world');

  return [...modSources, ...kzSources, ...worldSources];
}

export async function fetchSingleRssSource(source: RssFeedSource): Promise<RssNewsItem[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), RSS_FETCH_TIMEOUT_MS);

  try {
    const requestFeed = (headers: Record<string, string>) =>
      fetch(source.url, {
        method: 'GET',
        headers,
        signal: controller.signal,
        redirect: 'follow',
      });

    let response = await requestFeed({
      Accept: 'application/xml, text/xml, application/rss+xml;q=0.9, */*;q=0.1',
      'Accept-Language': 'ru-RU,ru;q=0.9,kk;q=0.8,en;q=0.7',
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    });

    if (response.status === 406) {
      response = await requestFeed({
        Accept: '*/*',
        'User-Agent': 'Mozilla/5.0',
      });
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const xmlText = await response.text();
    if (!/<item\b/i.test(xmlText) && !/<entry\b/i.test(xmlText)) {
      throw new Error('RSS response contains no <item> or <entry> records');
    }

    const items = parseRssFeedXml(xmlText, {
      category: source.category,
      sourceName: source.sourceName,
      language: source.language,
      allowedHosts: source.allowedHosts,
      baseUrl: response.url || source.url,
    });

    if (items.length === 0) {
      throw new Error('Parsed zero valid news items after hygiene checks');
    }

    return items;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchModRssNews(
  feedUrl: string = MOD_RSS_FEED_URL
): Promise<RssNewsItem[]> {
  return fetchSingleRssSource({
    id: 'mod-ru',
    url: feedUrl,
    category: 'mod',
    sourceName: 'Минобороны РК',
    language: 'ru',
    allowedHosts: [],
  });
}

export interface MultiRssFetchFailure {
  sourceId: string;
  sourceName: string;
  category: RssNewsCategory;
  error: string;
}

export interface MultiRssFetchResult {
  items: RssNewsItem[];
  succeededCategories: Set<RssNewsCategory>;
  succeededSources: number;
  totalSources: number;
  failures: MultiRssFetchFailure[];
}

function getHostnameForPacing(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return rawUrl;
  }
}

export async function fetchAllRssNews(
  sources: RssFeedSource[] = getConfiguredRssSources()
): Promise<MultiRssFetchResult> {
  const byHost = new Map<string, Array<{ index: number; source: RssFeedSource }>>();
  sources.forEach((source, index) => {
    const host = getHostnameForPacing(source.url);
    const group = byHost.get(host);
    if (group) {
      group.push({ index, source });
    } else {
      byHost.set(host, [{ index, source }]);
    }
  });

  const orderedResults: Array<
    | { ok: true; source: RssFeedSource; items: RssNewsItem[] }
    | { ok: false; source: RssFeedSource; error: string }
  > = new Array(sources.length);

  await Promise.all(
    Array.from(byHost.values()).map(async (hostGroup) => {
      for (let i = 0; i < hostGroup.length; i += 1) {
        const { index, source } = hostGroup[i];
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, SAME_HOST_DELAY_MS));
        }
        try {
          const fetchedItems = await fetchSingleRssSource(source);
          orderedResults[index] = { ok: true, source, items: fetchedItems };
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Unknown RSS fetch error';
          orderedResults[index] = { ok: false, source, error: reason };
        }
      }
    })
  );

  const items: RssNewsItem[] = [];
  const succeededCategories = new Set<RssNewsCategory>();
  const failures: MultiRssFetchFailure[] = [];
  let succeededSources = 0;

  for (const outcome of orderedResults) {
    if (!outcome) continue;
    if (outcome.ok) {
      succeededSources += 1;
      succeededCategories.add(outcome.source.category);
      items.push(...outcome.items);
    } else {
      failures.push({
        sourceId: outcome.source.id,
        sourceName: `${outcome.source.sourceName} (${outcome.source.language.toUpperCase()})`,
        category: outcome.source.category,
        error: outcome.error,
      });
    }
  }

  return {
    items,
    succeededCategories,
    succeededSources,
    totalSources: sources.length,
    failures,
  };
}
