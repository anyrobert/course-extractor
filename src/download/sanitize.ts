import path from "node:path";

/** Safe single path segment for a folder name. */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/\u00a0/g, " ")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const s = cleaned || "lesson";
  return s.replace(/\.+$/, "") || "lesson";
}

/** Safe filename; preserves extension if present. */
export function sanitizeFileName(name: string, fallbackExt: string): string {
  const base = path.basename(name.replace(/\u00a0/g, " "));
  const withoutBad = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").trim();
  if (!withoutBad) return `file${fallbackExt.startsWith(".") ? fallbackExt : `.${fallbackExt}`}`;
  if (!path.extname(withoutBad) && fallbackExt) {
    const ext = fallbackExt.startsWith(".") ? fallbackExt : `.${fallbackExt}`;
    return `${withoutBad}${ext}`;
  }
  return withoutBad.slice(0, 200);
}

export function filenameFromUrl(urlStr: string, fallback: string): string {
  try {
    const u = new URL(urlStr);
    const seg = decodeURIComponent(u.pathname.split("/").pop() || "");
    if (seg) return seg;
  } catch {
    /* ignore */
  }
  return fallback;
}
