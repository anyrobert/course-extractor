/**
 * Runs in the browser (page.evaluate). Plain JS — no __name injection.
 * @returns {Array<{ moduleTitle: string, statusBadge?: string, lessons: Array<{ title: string, href: string }> }>}
 */
export function scrapeCourseOutlineFromDom() {
  const isLessonHref = (href) =>
    /\/aula\//i.test(href) && !/login|painel|wp-admin/i.test(href);

  const dedupe = (mods) => {
    const seen = new Set();
    return mods.map((m) => ({
      moduleTitle: m.moduleTitle,
      statusBadge: m.statusBadge,
      lessons: m.lessons.filter((l) => {
        const k = `${l.href}|${l.title}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }),
    }));
  };

  const modules = [];

  const legacyModules = document.querySelectorAll("li.course-progress-module");
  if (legacyModules.length > 0) {
    legacyModules.forEach((li) => {
      const title =
        li.querySelector("h2, h3, h4, .module-title")?.textContent?.trim() ?? "";
      const badge =
        li
          .querySelector(
            ".completed, .status, [class*='lesson-status'], [class*='finaliz']",
          )
          ?.textContent?.trim() ?? undefined;
      const lessons = [];
      li.querySelectorAll("a[href]").forEach((a) => {
        const href = a.href;
        if (!isLessonHref(href)) return;
        const t = (a.textContent ?? "").replace(/\s+/g, " ").trim();
        if (t) lessons.push({ title: t, href });
      });
      modules.push({
        moduleTitle: title || "(Módulo)",
        statusBadge: badge,
        lessons,
      });
    });
    if (modules.some((m) => m.lessons.length > 0)) return dedupe(modules);
  }

  const outlineModuleBlocks = document.querySelectorAll(
    ".wp-block-sensei-lms-course-outline-module, [class*='course-outline-module']",
  );
  if (outlineModuleBlocks.length > 0) {
    outlineModuleBlocks.forEach((mod) => {
      const title =
        mod.querySelector("h2, h3, h4, [class*='title']")?.textContent?.trim() ?? "";
      const lessons = [];
      mod.querySelectorAll("a[href]").forEach((a) => {
        const href = a.href;
        if (!isLessonHref(href)) return;
        const t = (a.textContent ?? "").replace(/\s+/g, " ").trim();
        if (t) lessons.push({ title: t, href });
      });
      modules.push({ moduleTitle: title || "(Módulo)", lessons });
    });
    if (modules.some((m) => m.lessons.length > 0)) return dedupe(modules);
  }

  const nav = document.querySelector(
    "[class*='sensei-lms-course-navigation'], nav[aria-label*='Course' i], nav[aria-label*='Curso' i]",
  );
  if (nav) {
    const sectionBlocks = nav.querySelectorAll("section, li, [class*='__module']");
    const seenTitles = new Set();
    sectionBlocks.forEach((el) => {
      const title =
        el.querySelector("h2, h3, h4, [role='heading']")?.textContent?.trim() ?? "";
      const links = Array.from(el.querySelectorAll("a[href]")).filter((a) =>
        isLessonHref(a.href),
      );
      if (links.length === 0 || !title || title.length < 3) return;
      if (seenTitles.has(title)) return;
      seenTitles.add(title);
      const lessons = links.map((a) => ({
        title: (a.textContent ?? "").replace(/\s+/g, " ").trim(),
        href: a.href,
      }));
      modules.push({ moduleTitle: title, lessons });
    });
    if (modules.length > 0) return dedupe(modules);
  }

  const root = document.querySelector("main") ?? document.body;
  const lessonAnchors = Array.from(root.querySelectorAll("a[href]")).filter((a) =>
    isLessonHref(a.href),
  );
  if (lessonAnchors.length === 0) return [];

  const byModule = new Map();
  const headings = root.querySelectorAll("h1, h2, h3, h4");
  const headingEls = new Set(Array.from(headings));

  for (const a of lessonAnchors) {
    let mod = "(Sem módulo)";
    let el = a;
    for (let depth = 0; el && depth < 18; depth++) {
      const prev = el.previousElementSibling;
      if (prev && headingEls.has(prev)) {
        mod = prev.textContent?.replace(/\s+/g, " ").trim() ?? mod;
        break;
      }
      const parentEl = el.parentElement;
      if (!parentEl) break;
      const h = parentEl.querySelector(":scope > h2, :scope > h3, :scope > h4");
      if (h && headingEls.has(h)) {
        mod = h.textContent?.replace(/\s+/g, " ").trim() ?? mod;
        break;
      }
      el = parentEl;
    }
    const t = (a.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    const list = byModule.get(mod) ?? [];
    list.push({ title: t, href: a.href });
    byModule.set(mod, list);
  }

  const grouped = Array.from(byModule.entries()).map(([moduleTitle, lessons]) => ({
    moduleTitle,
    lessons,
  }));
  if (grouped.length) return dedupe(grouped);
  return dedupe([
    {
      moduleTitle: "(Todas as aulas)",
      lessons: lessonAnchors.map((a) => ({
        title: (a.textContent ?? "").replace(/\s+/g, " ").trim(),
        href: a.href,
      })),
    },
  ]);
}
