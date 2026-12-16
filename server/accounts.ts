import { rest, SupabaseError, type Rest, type SupabaseConfig } from './supabase';
import { SupabaseStore, type Store } from './store';
import { SupabaseFiles, type FileBucket, type FileStorage } from './files';
import { Assets } from './assets';
import type { ContextSubmission } from './contextSubmissions';
import { contextSubmissionPayload } from './contextSubmissions';
import { sanitizeOwnerMetrics, type OwnerMetrics } from './ownerMetrics';

/** What a valid credential opens. */
export interface Workspace {
  workspace: string;
  google: boolean;
  googleEmail: string | null;
  createdAt: string;
  /** Max's own workspace (opened by the old studio password too). */
  owner: boolean;
}

/** The data a request may touch: everything here is limited to one workspace by the database. */
export interface Scope { store: Store; files: FileStorage; assets: Assets; db: Rest; who: Workspace }

export class AccountError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/**
 * Private workspaces in Supabase, created automatically (no sign-up). Each request carries one secret:
 * a workspace key, an OAuth access token, or Max's old studio password. The database works out the
 * workspace from it and its row-level security keeps every other workspace out of reach.
 */
export class Accounts {
  private cache = new Map<string, { who: Workspace | null; until: number }>();
  /** Calls reserved to this server (new workspaces, OAuth, Google). */
  readonly server: Rest;

  private serverHeaders: Record<string, string>;

  /** Where file bytes go (the public bucket), when the storage function is deployed. */
  readonly bucket?: FileBucket;

  constructor(private cfg: SupabaseConfig, private studioToken: string | undefined, serverKey: string | undefined, useBucket = true) {
    this.serverHeaders = serverKey ? { 'x-calque-server': serverKey } : {};
    this.bucket = serverKey && useBucket ? { url: cfg.url, serverKey } : undefined;
    this.server = rest(cfg, this.serverHeaders);
  }

  /** Server calls that also act for the holder of `secret`. */
  serverWith(secret: string) { return rest(this.cfg, { ...this.serverHeaders, ...this.headers(secret) }); }

  /** Headers that carry a caller's secret to the database. */
  headers(secret: string): Record<string, string> {
    return this.studioToken && secret === this.studioToken ? { 'x-studio-key': secret } : { 'x-calque-key': secret };
  }

  db(secret: string) { return rest(this.cfg, this.headers(secret)); }

  /** The workspace a secret opens, or null. Remembered 60 s per server instance. */
  async resolve(secret: string | null | undefined): Promise<Workspace | null> {
    if (!secret || secret.length > 200) return null;
    const hit = this.cache.get(secret);
    if (hit && hit.until > Date.now()) return hit.who;
    const who = await this.db(secret).rpc<Workspace | null>('calque_whoami');
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(secret, { who, until: Date.now() + 60_000 });
    return who;
  }

  forget(secret: string) { this.cache.delete(secret); }

  scope(secret: string, who: Workspace): Scope {
    const db = this.db(secret);
    const files = new SupabaseFiles(db, this.bucket);
    return { db, who, store: new SupabaseStore(db), files, assets: new Assets(files, who.workspace) };
  }

  /** New empty workspace; returns its first key. */
  async newWorkspace(ip: string): Promise<string> {
    try {
      return await this.server.rpc<string>('calque_new_workspace', { p_ip: ip });
    } catch (e) {
      if (e instanceof SupabaseError && /rate_limited/.test(e.message)) {
        throw new AccountError(429, 'RATE_LIMITED', 'Trop de nouveaux espaces créés depuis cette connexion. Réessaie dans une heure.');
      }
      throw e;
    }
  }
  /** Store one community context submission. Server-only RPC; submissions stay private. */
  async submitContext(submission: ContextSubmission, ip: string): Promise<{ id: string; status: string }> {
    try {
      return await this.server.rpc<{ id: string; status: string }>('calque_submit_context', {
        p_payload: contextSubmissionPayload(submission),
        p_ip: ip,
      });
    } catch (e) {
      if (e instanceof SupabaseError && /rate_limited/.test(e.message)) {
        throw new AccountError(429, 'RATE_LIMITED', 'Trop d’envois depuis cette connexion. Réessaie plus tard.');
      }
      if (e instanceof SupabaseError && /calque_submit_context|PGRST202|404/.test(e.message)) {
        throw new AccountError(503, 'CONTEXT_NOT_READY', 'La collecte de contexte n’est pas encore activée côté base de données.');
      }
      throw e;
    }
  }

  /**
   * Aggregate product metrics for Maxime only. A non-owner gets the same 404 as
   * an unknown route, so the dashboard is not discoverable by probing.
   */
  async ownerMetrics(secret: string): Promise<OwnerMetrics> {
    const who = await this.resolve(secret);
    if (!who?.owner) throw new AccountError(404, 'NOT_FOUND', 'Not found');
    try {
      const raw = await this.serverWith(secret).rpc<unknown>('calque_owner_metrics');
      return sanitizeOwnerMetrics(raw);
    } catch (e) {
      if (e instanceof SupabaseError && /calque_owner_metrics|PGRST202|404/.test(e.message)) {
        throw new AccountError(503, 'OWNER_METRICS_NOT_READY', 'Le tableau de bord propriétaire n’est pas encore activé côté base de données.');
      }
      if (e instanceof SupabaseError && /forbidden|42501/.test(e.message)) {
        throw new AccountError(404, 'NOT_FOUND', 'Not found');
      }
      throw e;
    }
  }

}

