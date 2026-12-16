import { supabase } from './supabase';
import { isSupabaseConfigured } from './env';

interface CacheEntry {
  url: string;
  expiresAtMs: number;
}

const urlCache = new Map<string, CacheEntry>();
const pendingRequests = new Map<string, Promise<string | null>>();

/**
 * Resolves and caches a Supabase Storage signed URL for `ttlSeconds` (minus a safety margin)
 * so repeated tab switches or list re-renders reuse the active URL without extra network calls.
 */
export async function getCachedSignedUrl(
  path: string,
  options?: { bucket?: string; ttlSeconds?: number; thumbWidth?: number }
): Promise<string | null> {
  if (!isSupabaseConfigured || !path) return null;
  const bucket = options?.bucket ?? 'studio-files';
  const ttlSeconds = options?.ttlSeconds ?? 3600;
  const thumbKey = options?.thumbWidth ? `:w${options.thumbWidth}` : '';
  const cacheKey = `${bucket}:${path}${thumbKey}`;

  const cached = urlCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now() + 60_000) {
    return cached.url;
  }

  const inflight = pendingRequests.get(cacheKey);
  if (inflight) return inflight;

  const req = (async () => {
    const transform = options?.thumbWidth
      ? { width: options.thumbWidth, quality: 75 }
      : undefined;
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, ttlSeconds, transform ? { transform } : undefined);

    if (error || !data?.signedUrl) {
      return null;
    }
    urlCache.set(cacheKey, {
      url: data.signedUrl,
      expiresAtMs: Date.now() + ttlSeconds * 1000,
    });
    return data.signedUrl;
  })();

  pendingRequests.set(cacheKey, req);
  try {
    return await req;
  } finally {
    pendingRequests.delete(cacheKey);
  }
}

export function clearSignedUrlCache(): void {
  urlCache.clear();
}
