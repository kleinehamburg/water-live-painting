import { isWaterPayload } from './water-contract.js';

async function readCandidate(url, { fetchImpl, timeoutMs }) {
  const requestUrl = new URL(url);
  requestUrl.searchParams.set('t', String(Date.now()));
  const response = await fetchImpl(requestUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`Water request returned ${response.status}`);
  const data = await response.json();
  if (!isWaterPayload(data)) throw new Error('Water payload is malformed');
  return data;
}

export async function loadFirstAvailableWater({
  apiUrl,
  staticUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12_000
} = {}) {
  const candidates = [
    ['api', apiUrl],
    ['static', staticUrl]
  ].filter(([, url]) => Boolean(url));

  for (const [sourceMode, url] of candidates) {
    try {
      return {
        sourceMode,
        data: await readCandidate(url, { fetchImpl, timeoutMs })
      };
    } catch {
      // Try the next source.
    }
  }
  return null;
}
