import assert from "node:assert/strict";
import test from "node:test";
import {
  dedupeMediadeliveryEmbeds,
  mediadeliveryStreamKeyFromEmbedUrl,
} from "../src/download/mediadelivery-dedupe.js";

test("mediadeliveryStreamKeyFromEmbedUrl parses library and video id", () => {
  assert.equal(
    mediadeliveryStreamKeyFromEmbedUrl(
      "https://iframe.mediadelivery.net/embed/143806/dc647fc7-9a9c-44ae-a6af-941c88dd3fd8?autoplay=false",
    ),
    "143806/dc647fc7-9a9c-44ae-a6af-941c88dd3fd8",
  );
});

test("dedupeMediadeliveryEmbeds keeps one iframe per stream, prefers PARTE label", () => {
  const base =
    "https://iframe.mediadelivery.net/embed/143806/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const out = dedupeMediadeliveryEmbeds([
    { url: `${base}?x=1`, label: "PARTE 01" },
    { url: `${base}?y=2`, label: "Parabéns! Próxima Aula" },
    {
      url: "https://iframe.mediadelivery.net/embed/143806/bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee",
      label: "Material Complementar",
    },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].label, "PARTE 01");
  assert.ok(out[1].url.includes("bbbbbbbb"));
});
