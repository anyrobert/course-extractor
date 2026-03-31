import { spawn, spawnSync } from "node:child_process";

export function hasFfmpeg(): boolean {
  try {
    const r = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
    return r.status === 0;
  } catch {
    return false;
  }
}

function parseHms(h: string, m: string, s: string): number {
  return parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseFloat(s);
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatProgressLine(
  totalSec: number | null,
  curSec: number | null,
  elapsedWallMs: number,
  sizeKb: string | null,
): string {
  const elapsedS = Math.floor(elapsedWallMs / 1000);
  const wall = `${Math.floor(elapsedS / 60)}:${String(elapsedS % 60).padStart(2, "0")}`;

  if (totalSec != null && totalSec > 0 && curSec != null && Number.isFinite(curSec)) {
    const pct = Math.min(99, Math.round((curSec / totalSec) * 100));
    const sz = sizeKb ? `  ${sizeKb}` : "";
    return `${pct}%  ${formatClock(curSec)} / ${formatClock(totalSec)}  (ffmpeg ${wall})${sz}`;
  }
  if (curSec != null && Number.isFinite(curSec) && curSec > 0) {
    const sz = sizeKb ? `  ${sizeKb}` : "";
    return `${formatClock(curSec)} encoded  (ffmpeg ${wall})${sz}`;
  }
  return `remuxing HLS…  ${wall}`;
}

/**
 * Remux HLS to MP4 (copy streams). Requires ffmpeg on PATH.
 * Parses ffmpeg stderr for time/duration when available.
 */
export function ffmpegDownloadM3u8(
  m3u8Url: string,
  outPath: string,
  referer: string,
  onProgress?: (line: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const headerBlock = `Referer: ${referer}\r\nUser-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36\r\n`;
    const args = [
      "-y",
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "info",
      "-headers",
      headerBlock,
      "-i",
      m3u8Url,
      "-c",
      "copy",
      "-bsf:a",
      "aac_adtstoasc",
      outPath,
    ];
    const p = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let buf = "";
    let totalSec: number | null = null;
    const started = Date.now();
    let lastEmit = 0;

    const emit = (): void => {
      if (!onProgress) return;
      const now = Date.now();
      if (now - lastEmit < 400) return;
      lastEmit = now;

      const durN = buf.match(/Duration:\s*N\/A/i);
      if (!durN) {
        const dm = buf.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
        if (dm) totalSec = parseHms(dm[1], dm[2], dm[3]);
      } else {
        totalSec = null;
      }

      const timeMatches = [...buf.matchAll(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/g)];
      const lastT = timeMatches[timeMatches.length - 1];
      let curSec: number | null = null;
      if (lastT) curSec = parseHms(lastT[1], lastT[2], lastT[3]);

      const sizeM = buf.match(/size=\s*([\d.]+)([kK]i?B|kB|B)/i);
      const sizeKb = sizeM ? `size ${sizeM[1]}${sizeM[2]}` : null;

      onProgress(
        formatProgressLine(totalSec, curSec, Date.now() - started, sizeKb),
      );
    };

    const tick = setInterval(() => {
      if (onProgress) emit();
    }, 1500);

    p.stderr?.on("data", (d: Buffer) => {
      const s = d.toString();
      stderr += s;
      buf += s;
      if (buf.length > 400_000) buf = buf.slice(-200_000);
      emit();
    });
    p.on("error", (err) => {
      clearInterval(tick);
      reject(err);
    });
    p.on("close", (code) => {
      clearInterval(tick);
      if (code === 0) {
        onProgress?.("100%  done");
        resolve();
      } else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}
