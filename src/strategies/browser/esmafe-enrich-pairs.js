/**
 * Runs in the browser via locator.evaluate — first arg is the matched element.
 * @param {Element} root
 * @returns {Array<{ href: string, title: string }>}
 */
export function enrichPairsFromActivePanelDOM(root) {
  if (!root) return [];
  const out = [];
  const seen = new Set();
  const isCoursePath = (path) => {
    const p = path.replace(/\/+$/, "") || "/";
    return /\/curso\/[^/]+/i.test(p);
  };
  for (const a of root.querySelectorAll("a[href]")) {
    const href = (a.href || "").split("#")[0];
    if (!href || seen.has(href)) continue;
    try {
      if (!isCoursePath(new URL(href).pathname)) continue;
    } catch {
      continue;
    }
    if (/wp-admin|cart|checkout|lost-password/i.test(href)) continue;
    seen.add(href);
    const block =
      a.closest(".elementor-widget-wrap") ??
      a.closest(".elementor-element") ??
      a.closest(".course") ??
      a.closest("section") ??
      a.parentElement?.parentElement;
    let title =
      block?.querySelector("h1, h2, h3, h4, .course-title")?.textContent?.trim() ?? "";
    const linkText = (a.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!title) title = linkText;
    out.push({ href, title });
  }
  return out;
}
