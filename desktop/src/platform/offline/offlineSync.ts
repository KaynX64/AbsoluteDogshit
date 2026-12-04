import { API_BASE_URL } from '../../config/api';
import { waitForOfflineAccount } from './offlineQueue';
import { saveBootstrapPages } from './offlineBootstrap';

let cacheBootstrap: { token: string; promise: Promise<void> } | undefined;

/* ── Bootstrap: preload patient + EMR cache after login ────────── */
export function bootstrapOfflineCache(): Promise<void> {
  const token = localStorage.getItem('valetudo_token');
  if (!token || !window.electronAPI?.offlineCacheBootstrap) return Promise.resolve();
  if (cacheBootstrap?.token === token) return cacheBootstrap.promise;

  const promise = writeOfflineCache(token).finally(() => {
    if (cacheBootstrap?.promise === promise) cacheBootstrap = undefined;
  });
  cacheBootstrap = { token, promise };
  return promise;
}

async function writeOfflineCache(token: string): Promise<void> {
  try {
    await waitForOfflineAccount();
    const isCurrentSession = () => localStorage.getItem('valetudo_token') === token;

    let firstPage = true;
    const result = await saveBootstrapPages(
      async cursor => {
        const params = new URLSearchParams({ paging: '1' });
        if (cursor) params.set('cursor', cursor);
        const response = await fetch(`${API_BASE_URL}/api/sync/bootstrap?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if ((response.status === 401 || response.status === 403) && isCurrentSession()) {
          await window.electronAPI?.offlineCacheBootstrap({ resetScope: true });
        }
        return response;
      },
      async page => {
        if (!isCurrentSession()) return false;
        const saved = await window.electronAPI?.offlineCacheBootstrap({ ...page, resetScope: firstPage });
        firstPage = false;
        if (saved?.success !== true) console.warn('[Offline] SQLite cache write failed.');
        return saved?.success === true && isCurrentSession();
      },
    );
    if (!result || !isCurrentSession()) return;

    if (import.meta.env.DEV) {
      console.debug(`[Offline] Patient roster refreshed: ${result.patientCount} records.`);
      console.debug(`[Offline] EMR updates saved: ${result.encounterCount} records.`);
    }
  } catch (err) {
    console.warn('[Offline] Bootstrap failed (non-fatal):', err);
  }
}
