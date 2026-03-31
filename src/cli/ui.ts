import pc from "picocolors";
import path from "node:path";
import type { DownloadLessonResult } from "../download/download-lesson.js";

// ── Primitives ──────────────────────────────────────────────────────

export const rule = (): string => pc.dim("─".repeat(50));

export function sectionHeader(title: string): string {
  return `\n${pc.bold(pc.cyan(title))}\n${rule()}`;
}

export function statusBadge(label: string): string {
  if (label === "Ativo") return pc.bold(pc.green("● Ativo"));
  if (label === "Concluído") return pc.bold(pc.blue("✔ Concluído"));
  return pc.yellow(label);
}

export function shortPath(absolute: string): string {
  const rel = path.relative(process.cwd(), absolute);
  return rel.startsWith("..") ? absolute : `./${rel}`;
}

// ── Download result ─────────────────────────────────────────────────

export function printDownloadResult(result: DownloadLessonResult): void {
  console.log(sectionHeader("Download Complete"));
  console.log(`  ${pc.dim("Folder:")} ${shortPath(result.dir)}`);

  const sections = [
    { label: "Videos", items: result.downloadedVideos },
    { label: "PDFs", items: result.downloadedPdfs },
    { label: "Material Complementar", items: result.downloadedComplementarPdfs },
  ] as const;

  for (const { label, items } of sections) {
    if (items.length > 0) {
      console.log(`  ${pc.green(`${label}: ${items.length}`)}`);
      for (const p of items) {
        console.log(`    ${pc.dim("→")} ${pc.dim(shortPath(p))}`);
      }
    }
  }

  if (result.skipped.length) {
    console.log(`  ${pc.yellow(`Skipped: ${result.skipped.length}`)}`);
    for (const s of result.skipped) {
      console.log(`    ${pc.yellow("⚠")} ${pc.dim(s.url)}`);
      console.log(`      ${pc.dim(s.reason)}`);
    }
  }
  console.log("");
}
