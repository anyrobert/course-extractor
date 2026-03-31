import type { BrowserContext, Response } from "playwright";
import { isLikelyStreamSegmentUrl } from "./stream-url.js";

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function dedupeUrls(urls: string[]): string[] {
  return [...new Set(urls.map((u) => u.split("#")[0]))];
}

function pickBestM3u8(urls: string[]): string {
  if (urls.length === 0) return "";
  const master = urls.find((u) => /master/i.test(u));
  if (master) return master;
  return urls[0];
}

/**
 * Open a video embed URL (e.g. Bunny mediadelivery iframe) in a temporary page and
 * collect direct MP4 and HLS URLs from network responses.
 */
export async function probeEmbedForMediaUrls(
  context: BrowserContext,
  embedUrl: string,
  refererForNavigation: string,
): Promise<{ mp4: string[]; m3u8: string[]; bestM3u8: string }> {
  const mp4: string[] = [];
  const m3u8: string[] = [];
  const page = await context.newPage();
  const onResp = (r: Response) => {
    const u = r.url().split("#")[0];
    if (u.startsWith("blob:") || u.startsWith("data:")) return;
    const ct = (r.headers()["content-type"] || "").toLowerCase();
    if (
      /\.m3u8(\?|$)/i.test(u) ||
      ct.includes("application/vnd.apple.mpegurl") ||
      ct.includes("application/x-mpegurl")
    ) {
      m3u8.push(u);
    }
    if (/\.mp4(\?|$)/i.test(u) || ct.includes("video/mp4")) {
      mp4.push(u);
    }
  };
  page.on("response", onResp);
  try {
    await page.setExtraHTTPHeaders({ Referer: refererForNavigation });
    await page.goto(embedUrl, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await delay(3500);
    await page.waitForLoadState("networkidle", { timeout: 45_000 }).catch(() => {});
    await delay(1500);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
    await delay(800);
  } catch {
    /* partial load still yields some URLs */
  } finally {
    page.off("response", onResp);
    await page.close().catch(() => {});
  }
  const m3u8u = dedupeUrls(m3u8);
  let mp4u = dedupeUrls(mp4).filter((u) => !isLikelyStreamSegmentUrl(u));
  if (m3u8u.length > 0) {
    mp4u = [];
  }
  return { mp4: mp4u, m3u8: m3u8u, bestM3u8: pickBestM3u8(m3u8u) };
}
