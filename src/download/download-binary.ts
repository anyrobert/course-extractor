import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { finished } from "node:stream/promises";
import type { APIRequestContext, BrowserContext } from "playwright";
import { formatBytes } from "./terminal-progress.js";

async function cookieHeader(context: BrowserContext): Promise<string> {
  const cookies = await context.cookies();
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

export type DownloadProgress = (loaded: number, total: number | null) => void;

/**
 * Stream download with byte progress when Content-Length is present.
 * Falls back to Playwright request if fetch fails (TLS / redirects edge cases).
 */
export async function downloadBinaryWithProgress(
  context: BrowserContext,
  request: APIRequestContext,
  url: string,
  destPath: string,
  referer: string,
  onProgress: DownloadProgress,
): Promise<void> {
  const headers: Record<string, string> = {
    Referer: referer,
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  };
  try {
    headers.Cookie = await cookieHeader(context);
  } catch {
    /* ignore */
  }

  let res: Response;
  try {
    res = await fetch(url, { headers, redirect: "follow" });
  } catch {
    await fallbackPlaywright(request, url, destPath, referer);
    onProgress(1, 1);
    return;
  }

  if (!res.ok) {
    await fallbackPlaywright(request, url, destPath, referer);
    onProgress(1, 1);
    return;
  }

  const cl = res.headers.get("content-length");
  let total: number | null = cl ? parseInt(cl, 10) : null;
  if (total !== null && (Number.isNaN(total) || total < 0)) total = null;

  await mkdir(path.dirname(destPath), { recursive: true });
  const body = res.body;
  if (!body) {
    await fallbackPlaywright(request, url, destPath, referer);
    onProgress(1, 1);
    return;
  }

  const reader = body.getReader();
  const stream = createWriteStream(destPath);
  let loaded = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        loaded += value.length;
        await new Promise<void>((resolve, reject) => {
          stream.write(value, (err) => (err ? reject(err) : resolve()));
        });
        onProgress(loaded, total);
      }
    }
    stream.end();
    await finished(stream);
  } catch (e) {
    stream.destroy();
    throw e;
  }
}

async function fallbackPlaywright(
  request: APIRequestContext,
  url: string,
  destPath: string,
  referer: string,
): Promise<void> {
  const res = await request.get(url, {
    headers: { Referer: referer },
    timeout: 600_000,
  });
  if (!res.ok()) {
    throw new Error(`GET ${url} → ${res.status()} ${res.statusText()}`);
  }
  const body = await res.body();
  await mkdir(path.dirname(destPath), { recursive: true });
  await writeFile(destPath, body);
}

export function formatHttpProgress(loaded: number, total: number | null): string {
  if (total != null && total > 0) {
    const pct = Math.min(100, Math.round((loaded / total) * 100));
    return `${pct}%  ${formatBytes(loaded)} / ${formatBytes(total)}`;
  }
  return `${formatBytes(loaded)} downloaded`;
}
