import assert from "node:assert/strict";
import test from "node:test";
import { scrapeCourseOutlineFromDom } from "../src/strategies/browser/esmafe-course-outline.js";
import { scrapeActiveTabCoursesDOM } from "../src/strategies/browser/esmafe-dashboard-scrape.js";
import { enrichPairsFromActivePanelDOM } from "../src/strategies/browser/esmafe-enrich-pairs.js";
import { extractLessonMediaFromFrame } from "../src/strategies/browser/esmafe-lesson-media.js";

/**
 * Playwright serializes page.evaluate() functions; ts/tsx must not inject __name
 * into these (plain .js sources).
 */
test("browser evaluate scripts do not reference __name", () => {
  for (const fn of [
    scrapeActiveTabCoursesDOM,
    enrichPairsFromActivePanelDOM,
    scrapeCourseOutlineFromDom,
    extractLessonMediaFromFrame,
  ]) {
    const s = fn.toString();
    assert.ok(
      !s.includes("__name"),
      `${fn.name || "anonymous"} should not contain __name after bundling`,
    );
  }
});
