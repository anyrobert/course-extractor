import pc from "picocolors";

const TTY = process.stdout.isTTY;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function truncateMiddle(s: string, max: number): string {
  if (s.length <= max) return s;
  const half = Math.floor((max - 1) / 2);
  return `${s.slice(0, half)}…${s.slice(-half)}`;
}

export type ProgressLineOptions = {
  /** Prefix like "[1/2]" — use when multiple downloads run in parallel (avoids clobbering one TTY line). */
  parallelTag?: string;
};

export type ProgressLine = {
  /** First line: what is being downloaded */
  start(kind: string, label: string): void;
  /** Update same line (TTY) or occasional lines (non-TTY) */
  update(text: string): void;
  /** Clear progress line and leave cursor ready for next log */
  finish(): void;
};

export function createProgressLine(opts?: ProgressLineOptions): ProgressLine {
  const tag = opts?.parallelTag?.trim();
  const parallel = Boolean(tag);
  let lastWrite = 0;
  const throttleMs = parallel ? 2000 : 350;

  return {
    start(kind, label) {
      const line = truncateMiddle(label, 76);
      const prefix = parallel ? `${tag} ` : "";
      const kindColor = kind === "pdf" ? pc.blue : pc.magenta;
      process.stdout.write(`  ${pc.dim("[")}${kindColor(kind)}${pc.dim("]")} ${prefix}${line}\n`);
    },
    update(text) {
      const now = Date.now();
      if (now - lastWrite < throttleMs) return;
      lastWrite = now;
      const t = truncateMiddle(text, 100);
      if (parallel) {
        process.stdout.write(`    ${tag} ${t}\n`);
      } else if (TTY) {
        process.stdout.write(`\r\x1b[K    ${t}`);
      } else {
        process.stdout.write(`    ${t}\n`);
      }
    },
    finish() {
      if (!parallel && TTY) process.stdout.write("\n");
    },
  };
}
