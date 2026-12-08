import { LyricLine } from '../types';

const cache = new Map<string, LyricLine[] | null>();

function parseLrc(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrcText.split('\n')) {
    const matches = [...rawLine.matchAll(timeTagRegex)];
    if (matches.length === 0) continue;
    const text = rawLine.replace(timeTagRegex, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = parseInt(m[1], 10);
      const sec = parseInt(m[2], 10);
      const msStr = m[3] || '0';
      const ms = parseInt(msStr.padEnd(3, '0').slice(0, 3), 10);
      lines.push({
        timeSec: min * 60 + sec + ms / 1000,
        text,
      });
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export async function fetchSyncedLyrics(title: string, artist: string): Promise<LyricLine[] | null> {
  if (!title) return null;
  const key = `${title.toLowerCase().trim()}|${artist.toLowerCase().trim()}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const primaryArtist = artist.split(',')[0].trim();
    const q = new URLSearchParams({
      q: `${title} ${primaryArtist}`.trim(),
    });

    const res = await fetch(`https://lrclib.net/api/search?${q.toString()}`, {
      signal: controller.signal,
    });

    if (!res.ok) {
      cache.set(key, null);
      return null;
    }

    const items = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
    if (!Array.isArray(items) || items.length === 0) {
      cache.set(key, null);
      return null;
    }

    const withSynced = items.find((x) => x.syncedLyrics && x.syncedLyrics.includes('['));
    if (withSynced?.syncedLyrics) {
      const parsed = parseLrc(withSynced.syncedLyrics);
      if (parsed.length > 0) {
        cache.set(key, parsed);
        return parsed;
      }
    }

    cache.set(key, null);
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
