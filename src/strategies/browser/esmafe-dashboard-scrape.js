/**
 * Runs in the browser (page.evaluate). Plain JS so ts/tsx does not inject __name.
 * @returns {Array<{ title: string, progressSummary?: string, accessUrl?: string }>}
 */
export function scrapeActiveTabCoursesDOM() {
  const active =
    document.querySelector(".elementor-tab-content.elementor-active") ??
    document.querySelector(".elementor-tabs-content-wrapper .elementor-active");

  if (!active || !(active instanceof HTMLElement)) {
    return [];
  }

  const isCoursePageHref = (href) => {
    if (!href || /wp-admin|wp-login|cart|checkout|lost-password/i.test(href)) {
      return false;
    }
    try {
      const u = new URL(href);
      const path = u.pathname.replace(/\/+$/, "") || "/";
      if (!/\/curso\/[^/]+/i.test(path)) return false;
      const seg = path.split("/").filter(Boolean);
      const ci = seg.findIndex((s) => s.toLowerCase() === "curso");
      if (ci < 0) return false;
      const slug = seg[ci + 1];
      if (!slug || /^(categoria|category|page|tag)$/i.test(slug)) return false;
      return true;
    } catch {
      return false;
    }
  };

  const hrefKey = (href) => {
    try {
      const u = new URL(href);
      u.hash = "";
      return u.href.replace(/\/$/, "");
    } catch {
      return href.split("#")[0];
    }
  };

  const cardBlock = (a) =>
    a.closest(".elementor-widget-wrap") ??
    a.closest(".elementor-element") ??
    a.closest(".course") ??
    a.closest("section") ??
    a.parentElement?.parentElement ??
    a.parentElement;

  const titleFromCard = (block, linkText) => {
    if (block) {
      const heading = block.querySelector("h1, h2, h3, h4, .course-title");
      const h = heading?.textContent?.trim();
      if (h && h.length > 2) return h;
    }
    const t = linkText.trim();
    if (t.length > 2 && !/^acesse\s+o\s+curso$/i.test(t)) return t;
    return "";
  };

  const byHref = new Map();

  const pushRow = (hrefRaw, anchor) => {
    const href = hrefRaw.split("#")[0];
    if (!isCoursePageHref(href)) return;
    const key = hrefKey(href);
    if (byHref.has(key)) return;
    const block = cardBlock(anchor);
    const linkText = (anchor.textContent ?? "").replace(/\s+/g, " ").trim();
    let title = titleFromCard(block, linkText);
    if (!title) title = linkText || "(Curso)";
    const blob = block?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    let progressSummary;
    const progressMatch = blob.match(
      /\d+\s*Aulas?.{0,200}?(?:finalizadas|conclu)[^.]*/i,
    );
    if (progressMatch) progressSummary = progressMatch[0].trim();
    else {
      const alt = blob.match(/\d+\s*de\s*\d+\s*aulas?/i);
      if (alt) progressSummary = alt[0].trim();
    }
    byHref.set(key, { title, progressSummary, accessUrl: href });
  };

  for (const el of active.querySelectorAll("a[href]")) {
    pushRow(el.href, el);
  }

  const accessAnchors = Array.from(active.querySelectorAll("a")).filter((el) =>
    /acesse\s+o\s+curso/i.test((el.textContent ?? "").trim()),
  );
  for (const a of accessAnchors) {
    const href = (a.href ?? "").split("#")[0];
    if (!href || byHref.has(hrefKey(href))) continue;
    const block = cardBlock(a);
    let title =
      block?.querySelector("h1, h2, h3, h4, .course-title")?.textContent?.trim() ?? "";
    if (!title) {
      const prev = a.previousElementSibling;
      if (prev) title = prev.textContent?.trim() ?? "";
    }
    if (!title) title = (a.textContent ?? "").trim();

    const blob = block?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    let progressSummary;
    const progressMatch = blob.match(
      /\d+\s*Aulas?.{0,200}?(?:finalizadas|conclu)[^.]*/i,
    );
    if (progressMatch) progressSummary = progressMatch[0].trim();
    else {
      const alt = blob.match(/\d+\s*de\s*\d+\s*aulas?/i);
      if (alt) progressSummary = alt[0].trim();
    }

    if (isCoursePageHref(href)) {
      byHref.set(hrefKey(href), { title, progressSummary, accessUrl: href });
    }
  }

  if (byHref.size > 0) return Array.from(byHref.values());

  const out = [];
  const headings = Array.from(active.querySelectorAll("h2, h3, .course-title"));
  for (const h of headings) {
    const t = h.textContent?.trim();
    if (t && t.length > 3) out.push({ title: t });
  }
  return out;
}
