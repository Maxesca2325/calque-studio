// Free HD stock photos from Pexels (https://www.pexels.com/api/), key in PEXELS_API_KEY.
export class StockError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

export interface StockPhoto {
  id: number;
  alt: string;
  width: number;
  height: number;
  photographer: string;
  photographer_url: string;
  page_url: string;
  avg_color: string;
  /** HD file to pass to import_image (≈ 1880 px). */
  url: string;
  /** Small preview (≈ 350 px tall). */
  preview_url: string;
}

interface PexelsPhoto {
  id: number; width: number; height: number; url: string; alt: string | null; avg_color: string | null;
  photographer: string; photographer_url: string;
  src: { large2x: string; large: string; medium: string };
}

export async function searchStockPhotos(
  query: string,
  opts: { orientation?: 'landscape' | 'portrait' | 'square'; count?: number } = {},
  key = process.env.PEXELS_API_KEY,
): Promise<StockPhoto[]> {
  if (!key) throw new StockError('Stock photos are not configured: set the PEXELS_API_KEY environment variable (free key at https://www.pexels.com/api/).', 503);
  const q = query.trim().slice(0, 100);
  if (!q) throw new StockError('Give a search query', 400);
  const count = Math.max(1, Math.min(opts.count ?? 6, 12));
  const params = new URLSearchParams({ query: q, per_page: String(count) });
  if (opts.orientation) params.set('orientation', opts.orientation);
  const res = await fetch(`https://api.pexels.com/v1/search?${params}`, { headers: { authorization: key }, signal: AbortSignal.timeout(15000) });
  if (res.status === 401 || res.status === 403) throw new StockError('Pexels refused the API key (PEXELS_API_KEY).', 502);
  if (res.status === 429) throw new StockError('Pexels rate limit reached, try again later.', 429);
  if (!res.ok) throw new StockError(`Pexels search failed: HTTP ${res.status}`);
  const data = (await res.json()) as { photos?: PexelsPhoto[] };
  return (data.photos ?? []).map((p) => ({
    id: p.id, alt: p.alt ?? '', width: p.width, height: p.height,
    photographer: p.photographer, photographer_url: p.photographer_url, page_url: p.url,
    avg_color: p.avg_color ?? '#808080', url: p.src.large2x, preview_url: p.src.medium,
  }));
}
