// Free stock photos from Unsplash, Pixabay or Pexels: the first provider with a key is used, or the one asked for.
export class StockError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

export const STOCK_PROVIDERS = ['unsplash', 'pixabay', 'pexels'] as const;
export type StockProvider = (typeof STOCK_PROVIDERS)[number];
export type Orientation = 'landscape' | 'portrait' | 'square';

const ENV_KEY: Record<StockProvider, string> = {
  unsplash: 'UNSPLASH_ACCESS_KEY',
  pixabay: 'PIXABAY_API_KEY',
  pexels: 'PEXELS_API_KEY',
};

/** Same shape whatever the provider, so the editor and agents never care which one answered. */
export interface StockPhoto {
  id: string;
  source: StockProvider;
  alt: string;
  width: number;
  height: number;
  photographer: string;
  photographer_url: string;
  page_url: string;
  avg_color: string;
  /** HD file to pass to import_image. */
  url: string;
  /** Small preview. */
  preview_url: string;
}

type Env = Record<string, string | undefined>;
type Search = (key: string, query: string, count: number, orientation?: Orientation) => Promise<StockPhoto[]>;

async function getJson(url: string, init: RequestInit, provider: string) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  if (res.status === 401 || res.status === 403) throw new StockError(`${provider} refused the API key (${ENV_KEY[provider.toLowerCase() as StockProvider]}).`, 502);
  if (res.status === 429) throw new StockError(`${provider} rate limit reached, try again later.`, 429);
  if (!res.ok) throw new StockError(`${provider} search failed: HTTP ${res.status}`);
  return res.json();
}

// Unsplash asks apps to call each photo's download_location when the photo is used (import_image does it).
const UTM = 'utm_source=calque_studio&utm_medium=referral';
const unsplashDownloads = new Map<string, string>();
const DOWNLOADS_MAX = 2000;

const unsplash: Search = async (key, query, count, orientation) => {
  const p = new URLSearchParams({ query, per_page: String(count), content_filter: 'high' });
  if (orientation) p.set('orientation', orientation === 'square' ? 'squarish' : orientation);
  const data = await getJson(`https://api.unsplash.com/search/photos?${p}`, { headers: { authorization: `Client-ID ${key}`, 'accept-version': 'v1' } }, 'Unsplash') as {
    results?: { id: string; width: number; height: number; color: string | null; alt_description: string | null; description: string | null;
      urls: { regular: string; small: string }; links: { html: string; download_location: string };
      user: { name: string; links: { html: string } } }[];
  };
  return (data.results ?? []).map((r) => {
    if (unsplashDownloads.size >= DOWNLOADS_MAX) unsplashDownloads.delete(unsplashDownloads.keys().next().value as string);
    unsplashDownloads.set(r.urls.regular, r.links.download_location);
    return {
      id: r.id, source: 'unsplash', alt: r.alt_description ?? r.description ?? '', width: r.width, height: r.height,
      photographer: r.user.name, photographer_url: `${r.user.links.html}?${UTM}`, page_url: `${r.links.html}?${UTM}`,
      avg_color: r.color ?? '#808080', url: r.urls.regular, preview_url: r.urls.small,
    };
  });
};

const pixabay: Search = async (key, query, count, orientation) => {
  // Pixabay's minimum page size is 3.
  const p = new URLSearchParams({ key, q: query, image_type: 'photo', safesearch: 'true', per_page: String(Math.max(3, count)) });
  if (orientation === 'landscape') p.set('orientation', 'horizontal');
  if (orientation === 'portrait') p.set('orientation', 'vertical');
  const data = await getJson(`https://pixabay.com/api/?${p}`, {}, 'Pixabay') as {
    hits?: { id: number; pageURL: string; tags: string; webformatURL: string; largeImageURL: string; imageWidth: number; imageHeight: number;
      user: string; user_id: number }[];
  };
  let hits = data.hits ?? [];
  if (orientation === 'square') hits = hits.filter((h) => Math.abs(h.imageWidth / h.imageHeight - 1) < 0.2);
  return hits.slice(0, count).map((h) => ({
    id: String(h.id), source: 'pixabay', alt: h.tags, width: h.imageWidth, height: h.imageHeight,
    photographer: h.user, photographer_url: `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/`, page_url: h.pageURL,
    avg_color: '#808080', url: h.largeImageURL, preview_url: h.webformatURL,
  }));
};

const pexels: Search = async (key, query, count, orientation) => {
  const p = new URLSearchParams({ query, per_page: String(count) });
  if (orientation) p.set('orientation', orientation);
  const data = await getJson(`https://api.pexels.com/v1/search?${p}`, { headers: { authorization: key } }, 'Pexels') as {
    photos?: { id: number; width: number; height: number; url: string; alt: string | null; avg_color: string | null;
      photographer: string; photographer_url: string; src: { large2x: string; medium: string } }[];
  };
  return (data.photos ?? []).map((ph) => ({
    id: String(ph.id), source: 'pexels', alt: ph.alt ?? '', width: ph.width, height: ph.height,
    photographer: ph.photographer, photographer_url: ph.photographer_url, page_url: ph.url,
    avg_color: ph.avg_color ?? '#808080', url: ph.src.large2x, preview_url: ph.src.medium,
  }));
};

const SEARCH: Record<StockProvider, Search> = { unsplash, pixabay, pexels };

export function configuredProviders(env: Env = process.env): StockProvider[] {
  return STOCK_PROVIDERS.filter((p) => !!env[ENV_KEY[p]]);
}

export async function searchStockPhotos(
  query: string,
  opts: { orientation?: Orientation; count?: number; provider?: StockProvider } = {},
  env: Env = process.env,
): Promise<StockPhoto[]> {
  const ready = configuredProviders(env);
  if (!ready.length) {
    throw new StockError('Stock photos are not configured: set one of UNSPLASH_ACCESS_KEY (https://unsplash.com/developers), PIXABAY_API_KEY (https://pixabay.com/api/docs/) or PEXELS_API_KEY (https://www.pexels.com/api/).', 503);
  }
  if (opts.provider && !ready.includes(opts.provider)) {
    throw new StockError(`Provider "${opts.provider}" is not configured (${ENV_KEY[opts.provider]} missing). Configured: ${ready.join(', ')}.`, 400);
  }
  const provider = opts.provider ?? ready[0];
  const q = query.trim().slice(0, 100);
  if (!q) throw new StockError('Give a search query', 400);
  const count = Math.max(1, Math.min(opts.count ?? 6, 12));
  return SEARCH[provider](env[ENV_KEY[provider]]!, q, count, opts.orientation);
}

/** Tells Unsplash a searched photo is being used (their API guideline). Best effort: never blocks the import. */
export async function trackStockUse(url: string, env: Env = process.env) {
  const loc = unsplashDownloads.get(url);
  const key = env.UNSPLASH_ACCESS_KEY;
  if (!loc || !key) return;
  unsplashDownloads.delete(url);
  await fetch(loc, { headers: { authorization: `Client-ID ${key}` }, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
}
