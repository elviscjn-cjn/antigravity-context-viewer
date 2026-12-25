export const READ_CACHE_DEFAULT_MAX_ENTRIES = 256;

export function stableSerializeKey(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerializeKey(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerializeKey(value[k])}`).join(',')}}`;
}

export function createSingleFlightReadCache({
  defaultWindowMs = 350,
  maxEntries = READ_CACHE_DEFAULT_MAX_ENTRIES,
  now = () => Date.now()
} = {}) {
  const parsedMaxEntries = Number(maxEntries);
  const safeMaxEntries = Number.isFinite(parsedMaxEntries)
    ? Math.max(0, Math.floor(parsedMaxEntries))
    : READ_CACHE_DEFAULT_MAX_ENTRIES;
  const cache = new Map();
  const inFlight = new Map();
  let epoch = 0;
  const stats = {
    executions: 0,
    cacheHits: 0,
    coalescedHits: 0,
    invalidations: 0,
    evictions: 0
  };

  const setWithLruEviction = (key, entry) => {
    if (safeMaxEntries <= 0) return;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, entry);
    while (cache.size > safeMaxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
      stats.evictions += 1;
    }
  };

  const run = async (key, loader, {
    ttlMs = defaultWindowMs,
    bypassCache = false,
    coalesceInFlight = true,
    shouldCache = null
  } = {}) => {
    const safeTtlMs = Math.max(0, Number(ttlMs) || 0);
    const currentNow = Number(now());

    if (!bypassCache && safeTtlMs > 0) {
      const hit = cache.get(key);
      if (hit && (currentNow - hit.at) < safeTtlMs) {
        cache.delete(key);
        cache.set(key, hit);
        stats.cacheHits += 1;
        return hit.value;
      }
      if (hit) cache.delete(key);
    }

    if (!bypassCache && coalesceInFlight) {
      const existing = inFlight.get(key);
      if (existing) {
        stats.coalescedHits += 1;
        return existing;
      }
    }

    const startEpoch = epoch;
    stats.executions += 1;
    let rawPromise;
    try {
      rawPromise = Promise.resolve(loader());
    } catch (syncErr) {
      rawPromise = Promise.reject(syncErr);
    }
    const promise = rawPromise
      .then((value) => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
        const allowStore = typeof shouldCache === 'function' ? Boolean(shouldCache(value)) : true;
        if (epoch === startEpoch && safeTtlMs > 0 && allowStore) {
          setWithLruEviction(key, { at: Number(now()), value });
        }
        return value;
      }, (err) => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
        throw err;
      });

    if (!bypassCache && coalesceInFlight) {
      inFlight.set(key, promise);
    }
    return promise;
  };

  const invalidate = () => {
    epoch += 1;
    cache.clear();
    inFlight.clear();
    stats.invalidations += 1;
  };

  return {
    run,
    invalidate,
    getStats: () => ({
      ...stats,
      epoch,
      maxEntries: safeMaxEntries,
      cacheSize: cache.size,
      inFlightSize: inFlight.size
    })
  };
}
