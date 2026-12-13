import { FileStore, SupabaseStore, type Store } from './store';
import { LocalFiles, SupabaseFiles, type FileStorage } from './files';
import { Assets } from './assets';
import { rest } from './supabase';
import { BrandStore } from './brands';
import { ASSETS_DIR, EXPORTS_DIR, PROJECTS_DIR } from './paths';

// Not secret: the publishable key opens nothing without the studio password (RLS on x-studio-key).
const DEFAULT_SUPABASE = {
  url: 'https://qtbkxxgaxzijyhjqyorc.supabase.co',
  key: 'sb_publishable_-HJhQvj2ZPLk6zfBpQAmdA_pi9U7MTb',
};

export type Realtime = { type: 'sse' } | { type: 'supabase'; url: string; key: string };

export interface Runtime {
  store: Store;
  files: FileStorage;
  assets: Assets;
  brands: BrandStore;
  publicUrl: string;
  token?: string;
  realtime: Realtime;
}

export function createRuntime(env: NodeJS.ProcessEnv = process.env): Runtime {
  const port = Number(env.PORT ?? 8787);
  // Hosts expose their public address: Vercel (VERCEL_PROJECT_PRODUCTION_URL), Render, Hugging Face.
  const publicUrl = (env.PUBLIC_URL
    ?? (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined)
    ?? env.RENDER_EXTERNAL_URL
    ?? (env.SPACE_HOST ? `https://${env.SPACE_HOST}` : `http://localhost:${port}`)).replace(/\/$/, '');
  const token = env.STUDIO_TOKEN || undefined;
  const mode = env.STUDIO_STORAGE ?? (env.VERCEL ? 'supabase' : 'file');

  if (mode === 'supabase') {
    if (!token) throw new Error('STUDIO_TOKEN is required with Supabase storage');
    const url = env.SUPABASE_URL ?? DEFAULT_SUPABASE.url;
    const key = env.SUPABASE_KEY ?? DEFAULT_SUPABASE.key;
    const db = rest({ url, key, studioKey: token });
    const files = new SupabaseFiles(db);
    return { store: new SupabaseStore(db), files, assets: new Assets(files), brands: new BrandStore(files), publicUrl, token, realtime: { type: 'supabase', url, key } };
  }
  const files = new LocalFiles({ asset: ASSETS_DIR, export: EXPORTS_DIR });
  return { store: new FileStore(PROJECTS_DIR), files, assets: new Assets(files), brands: new BrandStore(files), publicUrl, token, realtime: { type: 'sse' } };
}
