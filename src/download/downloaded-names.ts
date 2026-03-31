import { readdir } from "node:fs/promises";
import path from "node:path";

/** Normalized basename for dedupe (lowercase). */
const downloadedPdfBasenames = new Set<string>();

export function normalizePdfBasename(filename: string): string {
  return path.basename(filename).toLowerCase();
}

export function hasPdfBeenDownloaded(suggestedName: string): boolean {
  return downloadedPdfBasenames.has(normalizePdfBasename(suggestedName));
}

export function markPdfDownloaded(suggestedName: string): void {
  downloadedPdfBasenames.add(normalizePdfBasename(suggestedName));
}

/**
 * Seed from existing files so we skip duplicates across CLI runs and lessons.
 */
export async function seedDownloadedPdfNamesFromDisk(downloadsRoot: string): Promise<void> {
  const seedFlatPdfs = async (dir: string): Promise<void> => {
    try {
      const ents = await readdir(dir, { withFileTypes: true });
      for (const ent of ents) {
        if (ent.isFile() && ent.name.toLowerCase().endsWith(".pdf")) {
          markPdfDownloaded(ent.name);
        }
      }
    } catch {
      /* missing dir */
    }
  };

  await seedFlatPdfs(path.join(downloadsRoot, "Material Complementar"));

  try {
    const top = await readdir(downloadsRoot, { withFileTypes: true });
    for (const ent of top) {
      if (ent.isDirectory() && ent.name !== "Material Complementar") {
        await seedFlatPdfs(path.join(downloadsRoot, ent.name));
      }
    }
  } catch {
    /* downloads missing */
  }
}
