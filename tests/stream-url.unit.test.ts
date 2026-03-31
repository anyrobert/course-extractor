import assert from "node:assert/strict";
import test from "node:test";
import {
  isLikelyStreamSegmentUrl,
  shouldKeepNetworkVideoCapture,
} from "../src/download/stream-url.js";

test("isLikelyStreamSegmentUrl flags fMP4 / HLS fragment URLs", () => {
  assert.equal(
    isLikelyStreamSegmentUrl(
      "https://example.b-cdn.net/v/abc/segment-0001.mp4",
    ),
    true,
  );
  assert.equal(
    isLikelyStreamSegmentUrl("https://cdn.test/hls/720p/video.mp4"),
    true,
  );
  assert.equal(
    isLikelyStreamSegmentUrl(
      "https://iframe.mediadelivery.net/playlist.m3u8",
    ),
    false,
  );
});

test("shouldKeepNetworkVideoCapture drops tiny mp4 fragments", () => {
  assert.equal(
    shouldKeepNetworkVideoCapture(
      "https://cdn.example/full-lecture.mp4",
      "video/mp4",
      { "content-length": "50000000" },
    ),
    true,
  );
  assert.equal(
    shouldKeepNetworkVideoCapture(
      "https://cdn.example/clip.mp4",
      "video/mp4",
      { "content-length": "120000" },
    ),
    false,
  );
});
