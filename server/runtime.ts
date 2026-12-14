import { FileStore, SupabaseStore, type Store } from './store';
import { LocalFiles, SupabaseFiles, type FileStorage } from './files';
import { Assets } from './assets';
import { rest } from './supabase';
import { BrandStore } from './brands';
import { Accounts } from './accounts';
import { ASSETS_DIR, EXPORTS_DIR, PROJECTS_DIR } from './paths';

// Not secret: the publishable key opens nothing without a workspace key (row-level security).
const DEFAULT_SUPABASE = {
  url: 'https://qtbkxxgaxzijyhjqyorc.supabase.co',
  key: 'sb_publishable_-HJhQvj2ZPLk6zfBpQAmdA_pi9U7MTb',
};

export type Realtime = { type: 'sse' } | { type: 'supabase'; url: string; key: string };

export interface GoogleConfig { clientId: string; clientSecret: string }

export interface Runtime {
  /**
   * Storage for this request. In hosted mode the handler swaps these for the caller's own workspace
   * (see Accounts.scope); the values here are only used by the local, single-person server.
   */
  store: Store;
  files: FileStorage;
  assets: Assets;
  brands: BrandStore;
  publicUrl: string;
  token?: string;
  realtime: Realtime;
  /** Hosted mode: one private workspace per person. */
  accounts?: Accounts;
  /** "Garder mes projets" with Google: on when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. */
  google?: GoogleConfig;
  /** Editor link for a project that also opens the caller's workspace in a browser (hosted mode). */
  editorUrl?: (id: string) => Promise<string>;
  /** Hosted mode: a new permanent key of the caller's workspace (client approval links write with it). */
  newKey?: (label: string) => Promise<string>;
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
    const serverKey = env.CALQUE_SERVER_KEY || undefined;
    if (!serverKey) throw new Error('CALQUE_SERVER_KEY is required with Supabase storage (same value as private.settings server_key)');
    const cfg = { url: env.SUPABASE_URL ?? DEFAULT_SUPABASE.url, key: env.SUPABASE_KEY ?? DEFAULT_SUPABASE.key };
    // CALQUE_FILE_BUCKET=off keeps every new file in the database (local tests without the storage function).
    const accounts = new Accounts(cfg, token, serverKey, env.CALQUE_FILE_BUCKET !== 'off');
    // Placeholder with no credentials: the database shows it nothing. Every request gets its own scope.
    const db = rest(cfg);
    const files = new SupabaseFiles(db, accounts.bucket);
    const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : undefined;
    return {
      store: new SupabaseStore(db), files, assets: new Assets(files), brands: new BrandStore(files), publicUrl, token,
      realtime: { type: 'supabase', url: cfg.url, key: cfg.key }, accounts, google,
    };
  }
  const files = new LocalFiles({ asset: ASSETS_DIR, export: EXPORTS_DIR });
  return { store: new FileStore(PROJECTS_DIR), files, assets: new Assets(files), brands: new BrandStore(files), publicUrl, token, realtime: { type: 'sse' } };
}
