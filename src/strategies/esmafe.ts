import type { Page } from "playwright";
import type {
  CourseModuleOutline,
  DashboardCourse,
  DashboardCourseLists,
  SiteCredentials,
  SiteStrategy,
} from "./types.js";
import { scrapeCourseOutlineFromDom } from "./browser/esmafe-course-outline.js";
import { scrapeActiveTabCoursesDOM } from "./browser/esmafe-dashboard-scrape.js";
import { enrichPairsFromActivePanelDOM } from "./browser/esmafe-enrich-pairs.js";

const DASHBOARD_URL = "https://legado.esmafe.com/dashboard/";

async function clickDashboardTab(page: Page, label: string): Promise<void> {
  const nameRe = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const byElementor = page.locator(".elementor-tab-title").filter({ hasText: nameRe });
  const byRole = page.getByRole("tab", { name: nameRe });
  const tab = byElementor.or(byRole).first();
  await tab.waitFor({ state: "visible", timeout: 15_000 });
  await tab.click();
  await page.locator(".elementor-tab-content.elementor-active").first().waitFor({
    state: "visible",
    timeout: 10_000,
  });
}

/**
 * Reads course cards from the currently active Elementor tab panel (dashboard).
 * Picks up `/curso/...` URLs from title links (common on "Concluídos") and
 * "ACESSE O CURSO" buttons (common on "Cursos Ativos").
 */
async function scrapeActiveTabCourses(page: Page): Promise<DashboardCourse[]> {
  return page.evaluate(scrapeActiveTabCoursesDOM);
}

function normalizeTitleForMatch(s: string): string {
  return s
    .replace(/\u00a0/g, " ")
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function titlesLikelyMatch(courseTitle: string, linkTitle: string): boolean {
  const A = normalizeTitleForMatch(courseTitle);
  const B = normalizeTitleForMatch(linkTitle);
  if (A === B) return true;
  if (A.length < 5 || B.length < 5) return false;
  const shorter = A.length <= B.length ? A : B;
  const longer = A.length > B.length ? A : B;
  const prefix = shorter.slice(0, Math.min(40, shorter.length));
  return longer.includes(prefix);
}

/**
 * Fills missing `accessUrl` by re-querying `/curso/...` links in the active tab and
 * matching titles (handles "Concluídos" cards where only the title is linked).
 */
async function enrichMissingCourseUrls(
  page: Page,
  courses: DashboardCourse[],
): Promise<DashboardCourse[]> {
  const active = page.locator(".elementor-tab-content.elementor-active").first();
  const pairs = await active.evaluate(enrichPairsFromActivePanelDOM);

  const withoutUrl = courses.filter((c) => !c.accessUrl?.trim());
  if (pairs.length === 0) return courses;

  return courses.map((c) => {
    if (c.accessUrl?.trim()) return c;
    const hit = pairs.find((p) => titlesLikelyMatch(c.title, p.title));
    if (hit) return { ...c, accessUrl: hit.href };
    if (pairs.length === 1 && withoutUrl.length === 1) return { ...c, accessUrl: pairs[0].href };
    return c;
  });
}

async function expandCourseOutlineInPage(page: Page): Promise<void> {
  const details = page.locator("details:not([open])");
  const n = await details.count();
  for (let i = 0; i < Math.min(n, 80); i++) {
    await details.nth(i).locator("summary").click({ timeout: 1500 }).catch(() => {});
  }
  const collapsed = page.locator('[aria-expanded="false"]').filter({
    has: page.locator("text=AULAS"),
  });
  const m = await collapsed.count();
  for (let i = 0; i < Math.min(m, 40); i++) {
    await collapsed.nth(i).click({ timeout: 1500 }).catch(() => {});
  }
}

function dedupeOutline(mods: CourseModuleOutline[]): CourseModuleOutline[] {
  const out: CourseModuleOutline[] = [];
  const seenLesson = new Set<string>();
  for (const m of mods) {
    const lessons = m.lessons.filter((l) => {
      const k = `${l.href}|${l.title}`;
      if (seenLesson.has(k)) return false;
      seenLesson.add(k);
      return true;
    });
    if (lessons.length === 0 && !m.moduleTitle) continue;
    out.push({ ...m, lessons });
  }
  return out;
}

export const esmafeStrategy: SiteStrategy = {
  id: "esmafe",

  async login(page: Page, credentials: SiteCredentials): Promise<void> {
    await page.goto(DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 120_000 });

    const loginForm = page.locator("form.woocommerce-form-login");
    const loggedInNav = page.locator(".woocommerce-MyAccount-navigation");

    const initial = await Promise.race([
      loginForm.waitFor({ state: "visible", timeout: 60_000 }).then(() => "login" as const),
      loggedInNav.waitFor({ state: "visible", timeout: 60_000 }).then(() => "ok" as const),
    ]).catch(() => "timeout" as const);

    if (initial === "ok") return;
    if (initial === "timeout") {
      throw new Error(
        "Esmafe login: timed out waiting for login form or account navigation. Try HEADLESS=false.",
      );
    }

    await page.locator("#username").fill(credentials.username);
    await page.locator("#password").fill(credentials.password);

    await page.locator('button.woocommerce-form-login__submit[name="login"]').click();

    const error = page.locator(".woocommerce-error").first();

    const outcome = await Promise.race([
      loggedInNav.waitFor({ state: "visible", timeout: 45_000 }).then(() => "ok" as const),
      error.waitFor({ state: "visible", timeout: 45_000 }).then(() => "error" as const),
    ]).catch(() => "timeout" as const);

    if (outcome === "error") {
      const msg = (await error.first().innerText().catch(() => "")).trim();
      throw new Error(
        msg ? `Esmafe login failed: ${msg}` : "Esmafe login failed: invalid credentials or site error.",
      );
    }

    if (outcome === "timeout") {
      throw new Error(
        "Esmafe login: timed out waiting for account navigation or error message. Check credentials and selectors.",
      );
    }
  },

  async listDashboardCourses(page: Page): Promise<DashboardCourseLists> {
    await page.goto(DASHBOARD_URL, { waitUntil: "domcontentloaded" });
    await page
      .getByText("Cursos Ativos", { exact: false })
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });

    await clickDashboardTab(page, "Cursos Ativos");
    let cursosAtivos = await scrapeActiveTabCourses(page);
    cursosAtivos = await enrichMissingCourseUrls(page, cursosAtivos);

    await clickDashboardTab(page, "Concluídos");
    let concluidos = await scrapeActiveTabCourses(page);
    concluidos = await enrichMissingCourseUrls(page, concluidos);

    return { cursosAtivos, concluidos };
  },

  async listCourseOutline(page: Page, courseUrl: string): Promise<CourseModuleOutline[]> {
    await page.goto(courseUrl, { waitUntil: "domcontentloaded" });
    await page
      .locator("main, .course, .sensei-course-theme, li.course-progress-module, [class*='sensei-lms']")
      .first()
      .waitFor({ state: "attached", timeout: 45_000 })
      .catch(() => {});

    await expandCourseOutlineInPage(page);
    const raw = await page.evaluate(scrapeCourseOutlineFromDom);

    return dedupeOutline(raw);
  },
};
