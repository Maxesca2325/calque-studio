// Detects that this tab runs an older editor than the one deployed (its schema and renderer may not know new
// layer kinds). It reloads by itself when nothing is waiting to be saved, otherwise it asks.
declare const __CALQUE_BUILD__: string;
export const BUILD = __CALQUE_BUILD__;

let stale = false;
const pendingCounters = new Set<() => number>();
const listeners = new Set<() => void>();

export const isStale = () => stale;

/** Editors register how many edits are not yet confirmed by the server: a reload would lose them. */
export function registerPending(count: () => number) {
  pendingCounters.add(count);
  return () => { pendingCounters.delete(count); };
}

export function onStale(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export async function checkVersion(autoReload = true): Promise<boolean> {
  if (stale) return true;
  if (BUILD === 'dev') return false;
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const { build } = (await res.json()) as { build?: string };
    if (!build || build === BUILD) return false;
  } catch { return false; }
  stale = true;
  if (autoReload && [...pendingCounters].every((c) => c() === 0)) location.reload();
  else listeners.forEach((fn) => fn());
  return true;
}

export function watchVersion() {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkVersion(); });
  window.addEventListener('focus', () => void checkVersion());
  window.setInterval(() => void checkVersion(), 5 * 60 * 1000);
  void checkVersion();
}
