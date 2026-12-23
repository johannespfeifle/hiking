/** Loads JSON, with messages a person can act on. */
export async function getJson(url: string, service: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (res.status === 429) throw new Error(`${service} has too many requests right now. Try again in a minute.`);
    if (!res.ok) throw new Error(`${service} did not answer (${res.status}).`);
    return await res.json();
  } catch (e) {
    if (e instanceof TypeError || abort.signal.aborted) throw new Error(`${service} could not be reached. Are you online?`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
