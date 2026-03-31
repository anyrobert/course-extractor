import assert from "node:assert/strict";
import "dotenv/config";
import { chromium } from "playwright";
import test from "node:test";
import { esmafeStrategy } from "../src/strategies/esmafe.js";
import type { DashboardCourseLists, SiteCredentials } from "../src/strategies/types.js";

const hasCreds = Boolean(
  process.env.ESMAFE_USERNAME?.trim() && process.env.ESMAFE_PASSWORD,
);

function pickFirstCourseUrl(lists: DashboardCourseLists): string | undefined {
  for (const c of lists.cursosAtivos) {
    if (c.accessUrl?.trim()) return c.accessUrl.trim();
  }
  for (const c of lists.concluidos) {
    if (c.accessUrl?.trim()) return c.accessUrl.trim();
  }
  return undefined;
}

function credentials(): SiteCredentials {
  return {
    username: process.env.ESMAFE_USERNAME!.trim(),
    password: process.env.ESMAFE_PASSWORD!,
  };
}

test(
  "esmafe E2E: login → list dashboard → course outline",
  { skip: !hasCreds, timeout: 180_000 },
  async (t) => {
    const browser = await chromium.launch({
      headless: process.env.HEADLESS !== "false",
    });
    const context = await browser.newContext({ locale: "pt-BR" });
    const page = await context.newPage();

    try {
      await t.test("login shows My Account navigation", async () => {
        await esmafeStrategy.login(page, credentials());
        await page.locator(".woocommerce-MyAccount-navigation").waitFor({
          state: "visible",
          timeout: 45_000,
        });
        assert.ok(await page.locator(".woocommerce-MyAccount-navigation").isVisible());
      });

      await t.test("listDashboardCourses returns both tab arrays", async () => {
        const lists = await esmafeStrategy.listDashboardCourses!(page);
        assert.ok(Array.isArray(lists.cursosAtivos));
        assert.ok(Array.isArray(lists.concluidos));
      });

      await t.test("listCourseOutline returns modules for a course URL", async () => {
        const envUrl = process.env.ESMAFE_TEST_COURSE_URL?.trim();
        const lists = await esmafeStrategy.listDashboardCourses!(page);
        const url = envUrl || pickFirstCourseUrl(lists);
        if (!url) {
          assert.fail(
            "No course URL: set ESMAFE_TEST_COURSE_URL or ensure dashboard lists a course with accessUrl",
          );
        }
        const outline = await esmafeStrategy.listCourseOutline!(page, url);
        assert.ok(Array.isArray(outline));
      });
    } finally {
      await browser.close();
    }
  },
);
