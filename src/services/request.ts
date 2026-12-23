import { Platform } from 'react-native';

/** Free services ask apps to say who they are. A browser already does and allows no other name. */
export const APP_NAME = Platform.OS === 'web' ? undefined : { 'User-Agent': 'HikingApp/1.0' };

/** The service asks for a pause. `wait` is in milliseconds. */
export class BusyError extends Error {
  constructor(service: string, public wait: number) {
    super(`${service} has too many requests right now. Try again in a minute.`);
  }
}

/** Loads JSON, with messages a person can act on. */
export async function getJson(url: string, service: string, headers?: Record<string, string>): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(url, { signal: abort.signal, headers });
    if (res.status === 429) throw new BusyError(service, (Number(res.headers.get('retry-after')) || 60) * 1000);
    if (!res.ok) throw new Error(`${service} did not answer (${res.status}).`);
    return await res.json();
  } catch (e) {
    if (e instanceof TypeError || abort.signal.aborted) throw new Error(`${service} could not be reached. Are you online?`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
