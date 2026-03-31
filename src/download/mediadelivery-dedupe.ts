/**
 * Bunny Stream embeds: same video is often mounted in several iframes (lesson body,
 * congratulations banner, Material Complementar). They share one stream id in the URL.
 */

export function mediadeliveryStreamKeyFromEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url.split("#")[0]);
    if (!u.hostname.toLowerCase().includes("mediadelivery.net")) return null;
    const m = u.pathname.match(/\/embed\/(\d+)\/([a-f0-9-]+)/i);
    if (!m) return null;
    return `${m[1]}/${m[2].toLowerCase()}`;
  } catch {
    return null;
  }
}

/** Higher score wins when two iframes point at the same stream. */
function embedLabelPriority(label: string): number {
  const t = label.toLowerCase();
  if (/parte\s*\d+/.test(t)) return 100;
  if (/\bparte\b/.test(t)) return 50;
  if (/material\s*complementar/.test(t)) return 0;
  if (/parab[eé]ns|pr[oó]xima\s*aula|aprovad/.test(t)) return 0;
  return 25;
}

type Acc = { url: string; label: string; score: number; minIdx: number };

/**
 * One entry per Bunny video id; best label wins (e.g. PARTE 01 over Parabéns banner).
 * Order follows first DOM occurrence of that stream (min index among all iframes with that id).
 */
export function dedupeMediadeliveryEmbeds(
  items: { url: string; label: string }[],
): { url: string; label: string }[] {
  const byKey = new Map<string, Acc>();

  items.forEach((e, idx) => {
    const streamKey = mediadeliveryStreamKeyFromEmbedUrl(e.url);
    const key = streamKey ?? `raw:${e.url.split("?")[0].split("#")[0]}`;
    const score = embedLabelPriority(e.label);
    const cur = byKey.get(key);
    if (!cur) {
      byKey.set(key, {
        url: e.url,
        label: e.label,
        score,
        minIdx: idx,
      });
      return;
    }
    cur.minIdx = Math.min(cur.minIdx, idx);
    if (score > cur.score) {
      cur.url = e.url;
      cur.label = e.label;
      cur.score = score;
    }
  });

  return [...byKey.values()]
    .sort((a, b) => a.minIdx - b.minIdx)
    .map(({ url, label }) => ({ url, label }));
}
