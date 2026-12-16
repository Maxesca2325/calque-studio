export interface OwnerMetrics {
  generatedAt: string;
  visitors: {
    totalWorkspaces: number;
    new24h: number;
    new7d: number;
    new30d: number;
    active24h: number;
    active7d: number;
    active30d: number;
    googleLinked: number;
  };
  usage: {
    workspacesWithProjects: number;
    workspacesWithExports: number;
    workspacesWithAi: number;
    projects: number;
    projectsActive7d: number;
    projectsActive30d: number;
    exports: number;
    assets: number;
    storageBytes: number;
  };
  ai: {
    keys: number;
    oauthTokens: number;
    oauthClients: number;
    workspaces: number;
  };
  context: {
    available: boolean;
    total: number;
    pending: number;
    reviewed: number;
    integrated: number;
    rejected: number;
    new7d: number;
    countries: number;
    languages: number;
    formats: { flyer: number; affiche: number; carrousel: number; autre: number };
  };
  series: { day: string; newWorkspaces: number; projectsUpdated: number }[];
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const count = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

const counts = <T extends string>(value: unknown, keys: readonly T[]): Record<T, number> => {
  const source = record(value);
  return Object.fromEntries(keys.map((key) => [key, count(source[key])])) as Record<T, number>;
};

/**
 * Whitelist the aggregate shape before it reaches the browser. Even if the RPC
 * later returns extra fields, personal data cannot leak through this endpoint.
 */
export function sanitizeOwnerMetrics(input: unknown): OwnerMetrics {
  const root = record(input);
  const context = record(root.context);
  const generatedAt = typeof root.generatedAt === 'string' && !Number.isNaN(Date.parse(root.generatedAt))
    ? root.generatedAt
    : new Date().toISOString();
  const series = Array.isArray(root.series)
    ? root.series.slice(-31).flatMap((item) => {
        const row = record(item);
        const day = typeof row.day === 'string' ? row.day.slice(0, 10) : '';
        return /^\d{4}-\d{2}-\d{2}$/.test(day)
          ? [{ day, newWorkspaces: count(row.newWorkspaces), projectsUpdated: count(row.projectsUpdated) }]
          : [];
      })
    : [];

  return {
    generatedAt,
    visitors: counts(root.visitors, [
      'totalWorkspaces', 'new24h', 'new7d', 'new30d',
      'active24h', 'active7d', 'active30d', 'googleLinked',
    ] as const),
    usage: counts(root.usage, [
      'workspacesWithProjects', 'workspacesWithExports', 'workspacesWithAi',
      'projects', 'projectsActive7d', 'projectsActive30d',
      'exports', 'assets', 'storageBytes',
    ] as const),
    ai: counts(root.ai, ['keys', 'oauthTokens', 'oauthClients', 'workspaces'] as const),
    context: {
      available: context.available === true,
      ...counts(context, ['total', 'pending', 'reviewed', 'integrated', 'rejected', 'new7d', 'countries', 'languages'] as const),
      formats: counts(context.formats, ['flyer', 'affiche', 'carrousel', 'autre'] as const),
    },
    series,
  };
}

/** Guessable dashboard names never reveal or serve the owner dashboard. */
export function isAdminProbe(pathname: string): boolean {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return path === '/admin'
    || path.startsWith('/admin/')
    || path === '/api/admin'
    || path.startsWith('/api/admin/')
    || path === '/dashboard'
    || path.startsWith('/dashboard/');
}
