const MAX_CONCURRENCY = 8;

/**
 * How many lesson video downloads (HLS / HTTP) run at once. Default 2 so two long
 * parts can remux in parallel. Set in .env as DOWNLOAD_CONCURRENCY=3, etc.
 */
export function getLessonDownloadConcurrency(): number {
  const raw = process.env.DOWNLOAD_CONCURRENCY?.trim();
  if (!raw) return 2;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return 2;
  return Math.min(n, MAX_CONCURRENCY);
}

/**
 * Run async work over items with at most `limit` in flight at once.
 */
export async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const n = items.length;
  if (n === 0) return;
  const cap = Math.max(1, Math.min(limit, n));
  let next = 0;

  async function runWorker(): Promise<void> {
    for (;;) {
      const i = next++;
      if (i >= n) return;
      await worker(items[i]);
    }
  }

  await Promise.all(Array.from({ length: cap }, () => runWorker()));
}
