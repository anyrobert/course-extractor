/**
 * HLS/DASH players fetch many small .mp4 (fMP4) or .m4s pieces; those are not standalone videos.
 */

export function isLikelyStreamSegmentUrl(url: string): boolean {
  const raw = url.split("#")[0];
  let pathname = "";
  try {
    pathname = new URL(raw).pathname.toLowerCase();
  } catch {
    pathname = raw.toLowerCase();
  }
  const u = raw.toLowerCase();

  if (/\.m3u8(\?|$)/i.test(raw)) return false;
  if (/\.webm(\?|$)/i.test(raw)) return false;

  if (
    /segment|\/seg|seg-|chunk|frag|part-|fmp4|\.m4s(\?|$)|init\.mp4|subtitles|caption/i.test(
      pathname + u,
    )
  ) {
    return true;
  }
  if (/\/hls\//i.test(pathname)) return true;
  // long numeric suffix: .../0000123.mp4
  if (/\d{5,}\.mp4(\?|$)/i.test(pathname)) return true;
  // common fMP4 chunk names
  if (/_\d{3,}\.mp4(\?|$)/i.test(pathname)) return true;

  return false;
}

const SMALL_FRAGMENT_BYTES = 2_500_000;

/**
 * Keep playlist / obvious full-file URLs; drop tiny video/mp4 responses (typical HLS fragments).
 */
export function shouldKeepNetworkVideoCapture(
  url: string,
  contentType: string,
  headers: { [name: string]: string },
): boolean {
  const ct = contentType.toLowerCase();
  const raw = url.split("#")[0];

  if (/\.m3u8(\?|$)/i.test(raw)) return true;
  if (/\.webm(\?|$)/i.test(raw)) return true;

  if (isLikelyStreamSegmentUrl(raw)) return false;

  if (/\.mp4(\?|$)/i.test(raw)) {
    const cl = headers["content-length"];
    if (cl) {
      const n = parseInt(cl, 10);
      if (!Number.isNaN(n) && n > 0 && n < SMALL_FRAGMENT_BYTES) return false;
    }
  }

  if (ct.includes("video/") && !/\.(mp4|webm|mov|m3u8)(\?|$)/i.test(raw)) {
    return false;
  }

  return true;
}
