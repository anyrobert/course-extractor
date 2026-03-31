import { constants as fsConstants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page, Response } from "playwright";
import {
  hasPdfBeenDownloaded,
  markPdfDownloaded,
  seedDownloadedPdfNamesFromDisk,
} from "./downloaded-names.js";
import { extractLessonMediaFromFrame } from "../strategies/browser/esmafe-lesson-media.js";
import { probeEmbedForMediaUrls } from "./embed-probe.js";
import { ffmpegDownloadM3u8, hasFfmpeg } from "./ffmpeg-hls.js";
import { getLessonDownloadConcurrency, runPool } from "./concurrency.js";
import { downloadBinaryWithProgress, formatHttpProgress } from "./download-binary.js";
import { filenameFromUrl, sanitizeFileName, sanitizeFolderName } from "./sanitize.js";
import { createProgressLine, truncateMiddle } from "./terminal-progress.js";
import { dedupeMediadeliveryEmbeds } from "./mediadelivery-dedupe.js";
import { shouldKeepNetworkVideoCapture } from "./stream-url.js";

export type CollectedMedia = {
  videos: { url: string; label: string }[];
  embedVideoIframes: { url: string; label: string }[];
  pdfs: { url: string; suggestedName: string }[];
  complementarPdfs: { url: string; suggestedName: string }[];
};

let seededDiskOnce = false;

function dedupeLabeledUrls(
  items: { url: string; label: string }[],
): { url: string; label: string }[] {
  const seen = new Set<string>();
  const out: { url: string; label: string }[] = [];
  for (const v of items) {
    const key = v.url.split("#")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: key, label: v.label });
  }
  return out;
}

function dedupePdfs(
  items: { url: string; suggestedName: string }[],
): { url: string; suggestedName: string }[] {
  const seen = new Set<string>();
  const out: { url: string; suggestedName: string }[] = [];
  for (const p of items) {
    const key = p.url.split("#")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: key, suggestedName: p.suggestedName });
  }
  return out;
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function recordNetworkMedia(response: Response, networkVideo: Set<string>, networkPdf: Set<string>): void {
  const url = response.url().split("#")[0];
  if (url.startsWith("blob:") || url.startsWith("data:")) return;
  const ct = (response.headers()["content-type"] || "").toLowerCase();
  if (ct.includes("video/") || /\.m3u8(\?|$)/i.test(url) || /\.mp4(\?|$)/i.test(url) || /\.webm(\?|$)/i.test(url)) {
    if (shouldKeepNetworkVideoCapture(url, ct, response.headers())) {
      networkVideo.add(url);
    }
  }
  if (ct.includes("application/pdf") || /\.pdf(\?|$)/i.test(url)) {
    networkPdf.add(url);
  }
}

async function collectLessonMedia(
  page: Page,
  networkVideo: Set<string>,
  networkPdf: Set<string>,
): Promise<CollectedMedia> {
  await delay(2000);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await delay(1200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await delay(500);

  const videos: { url: string; label: string }[] = [];
  const embedVideoIframes: { url: string; label: string }[] = [];
  const pdfs: { url: string; suggestedName: string }[] = [];
  const complementarPdfs: { url: string; suggestedName: string }[] = [];

  for (const frame of page.frames()) {
    try {
      const data = await frame.evaluate(extractLessonMediaFromFrame);
      for (const v of data.videos) videos.push(v);
      for (const e of data.embedVideoIframes ?? []) embedVideoIframes.push(e);
      for (const p of data.pdfs) pdfs.push(p);
      for (const p of data.complementarPdfs) complementarPdfs.push(p);
    } catch {
      /* cross-origin */
    }
  }

  const dedupedEmbeds = dedupeMediadeliveryEmbeds(dedupeLabeledUrls(embedVideoIframes));
  for (const u of networkVideo) {
    if (dedupedEmbeds.length > 0) {
      continue;
    }
    videos.push({ url: u, label: "" });
  }
  for (const u of networkPdf) {
    pdfs.push({
      url: u,
      suggestedName: filenameFromUrl(u, "document.pdf"),
    });
  }

  return {
    videos: dedupeLabeledUrls(videos),
    embedVideoIframes: dedupedEmbeds,
    pdfs: dedupePdfs(pdfs),
    complementarPdfs: dedupePdfs(complementarPdfs),
  };
}

async function resolveLessonTitle(page: Page, lessonUrl: string): Promise<string> {
  const fromDom = await page
    .locator("h1")
    .first()
    .textContent()
    .catch(() => null);
  if (fromDom?.trim()) return fromDom.trim();
  try {
    const u = new URL(lessonUrl);
    const slug = u.pathname.split("/").filter(Boolean).pop() || "lesson";
    return slug.replace(/-/g, " ");
  } catch {
    return "lesson";
  }
}

function videoFileName(index: number, url: string, label: string): string {
  const fromUrl = filenameFromUrl(url, "");
  if (/\.(mp4|webm|mov)(\?|$)/i.test(fromUrl)) {
    return sanitizeFileName(fromUrl.split("?")[0], ".mp4");
  }
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  if (slug) return `${slug}-${index + 1}.mp4`;
  return `video-${String(index + 1).padStart(2, "0")}.mp4`;
}

/** Mediadelivery embeds: parte-01.mp4, parte-02.mp4, … by order on the lesson page. */
function embedPartFileName(partIndex: number): string {
  return `parte-${String(partIndex + 1).padStart(2, "0")}.mp4`;
}

async function resolveUniquePdfDest(
  dir: string,
  baseName: string,
): Promise<string> {
  let dest = path.join(dir, baseName);
  let collision = 0;
  while (collision < 100) {
    try {
      await access(dest, fsConstants.F_OK);
      collision += 1;
      const stem = path.basename(baseName, ".pdf");
      dest = path.join(dir, `${stem}-${collision}.pdf`);
    } catch {
      break;
    }
  }
  return dest;
}

export type DownloadLessonResult = {
  dir: string;
  materialComplementarDir: string;
  downloadedVideos: string[];
  downloadedPdfs: string[];
  downloadedComplementarPdfs: string[];
  skipped: { url: string; reason: string }[];
};

export async function downloadLessonAssets(
  page: Page,
  lessonUrl: string,
  rootDir: string,
): Promise<DownloadLessonResult> {
  if (!seededDiskOnce) {
    await seedDownloadedPdfNamesFromDisk(rootDir);
    seededDiskOnce = true;
  }

  const referer = lessonUrl;
  const networkVideo = new Set<string>();
  const networkPdf = new Set<string>();

  const onResponse = (response: Response): void => {
    recordNetworkMedia(response, networkVideo, networkPdf);
  };
  page.on("response", onResponse);

  const materialComplementarDir = path.join(rootDir, "Material Complementar");

  try {
    await page.goto(lessonUrl, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page
      .locator("main, article, body")
      .first()
      .waitFor({ state: "attached", timeout: 30_000 })
      .catch(() => {});

    const collected = await collectLessonMedia(page, networkVideo, networkPdf);
    const title = await resolveLessonTitle(page, lessonUrl);
    const folder = sanitizeFolderName(title);
    const outDir = path.join(rootDir, folder);

    const ctx = page.context();
    const request = ctx.request;

    const completedVideoPaths: { slot: number; path: string }[] = [];
    const downloadedPdfs: string[] = [];
    const downloadedComplementarPdfs: string[] = [];
    const skipped: { url: string; reason: string }[] = [];

    await mkdir(outDir, { recursive: true });
    await mkdir(materialComplementarDir, { recursive: true });

    type VideoJob =
      | { kind: "direct"; v: CollectedMedia["videos"][0]; slot: number }
      | {
          kind: "embed";
          emb: CollectedMedia["embedVideoIframes"][0];
          slot: number;
          partIndex: number;
        };

    const videoJobs: VideoJob[] = [];
    let slot = 0;
    let embedPartIdx = 0;
    const skipDirectVideos = collected.embedVideoIframes.length > 0;
    for (const v of collected.videos) {
      if (skipDirectVideos) {
        continue;
      }
      const u = v.url;
      if (/\.m3u8(\?|$)/i.test(u) && !hasFfmpeg()) {
        skipped.push({
          url: u,
          reason:
            "HLS (.m3u8) — install ffmpeg on PATH to remux to MP4, or capture a direct MP4 URL",
        });
        continue;
      }
      videoJobs.push({ kind: "direct", v, slot: slot++ });
    }
    for (const emb of collected.embedVideoIframes) {
      videoJobs.push({ kind: "embed", emb, slot: slot++, partIndex: embedPartIdx++ });
    }

    const concurrency = getLessonDownloadConcurrency();
    const parallelUi = concurrency > 1 && videoJobs.length > 1;
    if (parallelUi) {
      process.stdout.write(
        `  ${videoJobs.length} video task(s), concurrency ${concurrency}\n`,
      );
    }

    await runPool(videoJobs, concurrency, async (job) => {
      const tag = parallelUi ? `[${job.slot + 1}/${videoJobs.length}]` : undefined;
      const line = createProgressLine(tag ? { parallelTag: tag } : undefined);

      if (job.kind === "direct") {
        const { v, slot: s } = job;
        const u = v.url;
        if (/\.m3u8(\?|$)/i.test(u)) {
          const name = videoFileName(s, u, v.label);
          const dest = path.join(outDir, name);
          line.start("HLS", `${name}${v.label ? ` — ${v.label}` : ""}`);
          try {
            await ffmpegDownloadM3u8(u, dest, referer, (t) => line.update(t));
            completedVideoPaths.push({ slot: job.slot, path: dest });
          } catch (e) {
            skipped.push({
              url: u,
              reason: e instanceof Error ? e.message : String(e),
            });
          } finally {
            line.finish();
          }
          return;
        }
        const name = videoFileName(s, u, v.label);
        const dest = path.join(outDir, name);
        line.start("video", `${name}${v.label ? ` — ${v.label}` : ""}`);
        try {
          await downloadBinaryWithProgress(ctx, request, u, dest, referer, (loaded, total) => {
            line.update(formatHttpProgress(loaded, total));
          });
          completedVideoPaths.push({ slot: job.slot, path: dest });
        } catch (e) {
          skipped.push({
            url: u,
            reason: e instanceof Error ? e.message : String(e),
          });
        } finally {
          line.finish();
        }
        return;
      }

      const { emb, partIndex } = job;
      const embedReferer = emb.url;
      const partName = embedPartFileName(partIndex);
      const labelHint = emb.label ? ` — ${emb.label}` : "";
      process.stdout.write(
        `  [embed] ${tag ? `${tag} ` : ""}Probing player… ${truncateMiddle(emb.label || emb.url, 64)}\n`,
      );
      let probed;
      try {
        probed = await probeEmbedForMediaUrls(ctx, emb.url, referer);
      } catch (e) {
        skipped.push({
          url: emb.url,
          reason: e instanceof Error ? e.message : String(e),
        });
        return;
      }
      const m3u8Url = probed.bestM3u8 || probed.m3u8[0];
      if (m3u8Url && hasFfmpeg()) {
        const dest = path.join(outDir, partName);
        line.start("HLS", `${partName}${labelHint}`);
        try {
          await ffmpegDownloadM3u8(m3u8Url, dest, embedReferer, (t) => line.update(t));
          completedVideoPaths.push({ slot: job.slot, path: dest });
        } catch (e) {
          skipped.push({
            url: emb.url,
            reason: e instanceof Error ? e.message : String(e),
          });
        } finally {
          line.finish();
        }
        return;
      }
      const mp4Url = probed.mp4[0];
      if (mp4Url) {
        const dest = path.join(outDir, partName);
        line.start("video", `${partName}${labelHint}`);
        try {
          await downloadBinaryWithProgress(ctx, request, mp4Url, dest, embedReferer, (loaded, total) => {
            line.update(formatHttpProgress(loaded, total));
          });
          completedVideoPaths.push({ slot: job.slot, path: dest });
        } catch (e) {
          skipped.push({
            url: emb.url,
            reason: e instanceof Error ? e.message : String(e),
          });
        } finally {
          line.finish();
        }
        return;
      }
      if (m3u8Url && !hasFfmpeg()) {
        skipped.push({
          url: emb.url,
          reason:
            "Embed exposes HLS (.m3u8) only — install ffmpeg on PATH to save as MP4 from the iframe player",
        });
        return;
      }
      skipped.push({
        url: emb.url,
        reason:
          "No MP4 or HLS URL captured from the embed (DRM, token expiry, or different player)",
      });
    });

    completedVideoPaths.sort((a, b) => a.slot - b.slot);
    const downloadedVideos = completedVideoPaths.map((x) => x.path);

    const downloadPdfTo = async (
      p: { url: string; suggestedName: string },
      targetDir: string,
      intoComplementar: boolean,
    ): Promise<void> => {
      const baseName = sanitizeFileName(p.suggestedName, ".pdf");
      if (hasPdfBeenDownloaded(baseName)) {
        skipped.push({
          url: p.url,
          reason: `skipped — PDF "${baseName}" already downloaded earlier (same filename)`,
        });
        return;
      }
      const dest = await resolveUniquePdfDest(targetDir, baseName);
      const line = createProgressLine();
      line.start("pdf", path.basename(dest));
      try {
        await downloadBinaryWithProgress(ctx, request, p.url, dest, referer, (loaded, total) => {
          line.update(formatHttpProgress(loaded, total));
        });
        markPdfDownloaded(path.basename(dest));
        if (intoComplementar) downloadedComplementarPdfs.push(dest);
        else downloadedPdfs.push(dest);
      } catch (e) {
        skipped.push({
          url: p.url,
          reason: e instanceof Error ? e.message : String(e),
        });
      } finally {
        line.finish();
      }
    };

    for (const p of collected.pdfs) {
      await downloadPdfTo(p, outDir, false);
    }

    for (const p of collected.complementarPdfs) {
      await downloadPdfTo(p, materialComplementarDir, true);
    }

    return {
      dir: outDir,
      materialComplementarDir,
      downloadedVideos,
      downloadedPdfs,
      downloadedComplementarPdfs,
      skipped,
    };
  } finally {
    page.off("response", onResponse);
  }
}
