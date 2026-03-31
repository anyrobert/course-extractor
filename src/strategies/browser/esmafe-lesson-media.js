/**
 * Runs inside a single frame (frame.evaluate). Plain JS for Playwright.
 * @returns {{
 *   videos: Array<{ url: string, label: string }>,
 *   embedVideoIframes: Array<{ url: string, label: string }>,
 *   pdfs: Array<{ url: string, suggestedName: string }>,
 *   complementarPdfs: Array<{ url: string, suggestedName: string }>
 * }}
 */
export function extractLessonMediaFromFrame() {
  const videos = [];
  const embedVideoIframes = [];
  const pdfs = [];
  const complementarPdfs = [];

  const complementarRoots = [];
  document.querySelectorAll("h1, h2, h3, h4, h5, h6, .elementor-heading-title").forEach((h) => {
    if (/material\s*complementar/i.test((h.textContent || "").trim())) {
      const root =
        h.closest("section") ||
        h.closest(".elementor-top-section") ||
        h.closest(".e-con") ||
        h.closest(".elementor-element") ||
        h.parentElement;
      if (root) complementarRoots.push(root);
    }
  });

  const isInsideComplementar = (el) =>
    complementarRoots.length > 0 && complementarRoots.some((r) => r.contains(el));

  const pushVideo = (url, label) => {
    if (!url || !/^https?:/i.test(url)) return;
    if (url.startsWith("blob:") || url.startsWith("data:")) return;
    videos.push({ url, label: (label || "").trim().slice(0, 120) });
  };

  const findNearLabel = (el) => {
    let p = el;
    for (let i = 0; i < 12 && p; i++) {
      const h = p.querySelector("h1, h2, h3, h4, h5, .elementor-heading-title");
      if (h && h.textContent && h.textContent.trim()) return h.textContent.trim().slice(0, 120);
      const prev = p.previousElementSibling;
      if (prev) {
        const hh = prev.querySelector("h1, h2, h3, h4, h5") || prev;
        if (hh && hh.textContent && hh.textContent.trim() && hh.textContent.trim().length < 200) {
          return hh.textContent.trim().slice(0, 120);
        }
      }
      p = p.parentElement;
    }
    return "";
  };

  document.querySelectorAll("video").forEach((v) => {
    const label = findNearLabel(v);
    if (v.currentSrc) pushVideo(v.currentSrc, label);
    if (v.src) pushVideo(v.src, label);
    v.querySelectorAll("source[src]").forEach((s) => {
      pushVideo(s.src, label);
    });
  });

  const pushPdf = (a, href, name) => {
    const item = { url: href.split("#")[0], suggestedName: name };
    if (isInsideComplementar(a)) complementarPdfs.push(item);
    else pdfs.push(item);
  };

  document.querySelectorAll("a[href]").forEach((a) => {
    const href = a.href;
    if (!href) return;
    if (!/\.pdf(\?|#|$)/i.test(href) && !/\/[^/?#]+\.pdf(\?|#|$)/i.test(href)) return;
    let name = (a.getAttribute("download") || "").trim();
    if (!name) {
      const t = (a.textContent || "").trim();
      if (t && t.length < 200 && /\.pdf$/i.test(t)) name = t;
    }
    if (!name) {
      try {
        const u = new URL(href);
        name = decodeURIComponent(u.pathname.split("/").pop() || "document.pdf");
      } catch {
        name = "document.pdf";
      }
    }
    if (!/\.pdf$/i.test(name)) name = `${name.replace(/\.+$/, "")}.pdf`;
    pushPdf(a, href, name);
  });

  document.querySelectorAll("iframe[src]").forEach((ifr) => {
    const raw = ifr.getAttribute("src") || "";
    if (!raw || !/^https?:/i.test(raw)) return;
    if (!/iframe\.mediadelivery\.net|mediadelivery\.net\/embed/i.test(raw)) return;
    const label = findNearLabel(ifr);
    embedVideoIframes.push({ url: raw.split("#")[0], label: (label || "").trim().slice(0, 120) });
  });

  document.querySelectorAll("iframe[src], embed[src], object[data]").forEach((el) => {
    const raw = el.getAttribute("src") || el.getAttribute("data") || "";
    if (!raw || !/^https?:/i.test(raw)) return;
    if (!/\.pdf(\?|#|$)/i.test(raw)) return;
    let name = "document.pdf";
    try {
      name = decodeURIComponent(new URL(raw).pathname.split("/").pop() || name);
    } catch {
      /* keep */
    }
    const item = { url: raw.split("#")[0], suggestedName: name };
    if (isInsideComplementar(el)) complementarPdfs.push(item);
    else pdfs.push(item);
  });

  return { videos, embedVideoIframes, pdfs, complementarPdfs };
}
