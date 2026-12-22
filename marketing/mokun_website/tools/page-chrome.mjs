// The parts every page shares — <head>, header and footer — for the landing pages
// (build-pages.mjs) and the legal pages (build-legal.mjs), so the two builds cannot drift.
// Their words come from tools/copy/<lang>.mjs (nav, footer).
import { REPO, YOUTUBE_URL } from "./legal-pages.mjs";

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The theme is set before the first paint: the stored choice, else the system's. */
const THEME_SCRIPT = `<script>
      document.documentElement.classList.add("js");
      try {
        const stored = localStorage.getItem("mokun-theme");
        document.documentElement.dataset.theme =
          stored === "light" || stored === "dark"
            ? stored
            : matchMedia("(prefers-color-scheme: dark)").matches
              ? "dark"
              : "light";
      } catch {}
    </script>`;

/**
 * @param {{ base: string, title: string, description: string, canonical: string,
 *   alternates: [string, string][],
 *   og?: { description: string, image: string, imageAlt?: string, locale?: string, type?: string },
 *   robots?: string }} page
 * The social card is 1200 × 630 (tools/brand.mjs).
 */
export function siteHead({
  base,
  title,
  description,
  canonical,
  alternates,
  og,
  robots = "index, follow, max-image-preview:large"
}) {
  return `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${robots}" />
    <meta name="theme-color" content="#eba06a" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#1f1410" media="(prefers-color-scheme: dark)" />
    <link rel="canonical" href="${canonical}" />
    ${alternates.map(([lang, href]) => `<link rel="alternate" hreflang="${lang}" href="${href}" />`).join("\n    ")}
    ${
      og
        ? `<meta property="og:type" content="${og.type ?? "website"}" />
    <meta property="og:site_name" content="Mokun" />
    <meta property="og:locale" content="${og.locale ?? "en_US"}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(og.description)}" />
    <meta property="og:image" content="${og.image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(og.imageAlt ?? title)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(og.description)}" />
    <meta name="twitter:image" content="${og.image}" />`
        : ""
    }
    <link rel="icon" href="${base}assets/img/hand/app-icon.svg" type="image/svg+xml" />
    <link rel="icon" href="${base}assets/img/favicon.png" type="image/png" sizes="64x64" />
    <link rel="apple-touch-icon" href="${base}assets/img/apple-touch-icon.png" />
    <link rel="preload" href="${base}assets/fonts/pagella-400.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="${base}assets/fonts/geist.woff2" as="font" type="font/woff2" crossorigin />
    ${THEME_SCRIPT}
    <link rel="stylesheet" href="${base}assets/css/site.css" />
    <script src="${base}assets/js/site.js" defer></script>`;
}

// Three bars, or a cross while the menu is open; CSS shows the one that applies.
const MENU = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path class="menu-toggle__bars" d="M4 7h16M4 12h16M4 17h16" /><path class="menu-toggle__cross" d="M6 6l12 12M18 6 6 18" /></svg>`;
const MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>`;

const brand = (base, label) =>
  `<a class="brand" href="${base || "./"}"${label ? ` aria-label="${esc(label)}"` : ""}><img class="brand__icon" src="${base}assets/img/hand/app-icon.svg" alt="" width="32" height="32" /><span class="brand__word"${label ? "" : ' role="img" aria-label="Mokun"'}></span></a>`;

/**
 * @param {{ base: string, copy: { nav: Record<string, any> }, other?: { lang: string, href: string },
 *   links: [string, string][], download: string, home?: string }} options
 * `home` prefixes the section links on pages other than the landing page.
 */
export function siteHeader({ base, copy, other, links, download, home = "" }) {
  const nav = copy.nav;
  return `<header class="top">
      <div class="top__bar">
        ${brand(base, nav.home)}
        ${
          links.length
            ? `<nav class="top__links" id="site-menu" aria-label="${esc(nav.label)}">
          ${links.map(([href, text]) => `<a href="${home}${href}">${text}</a>`).join("\n          ")}
        </nav>`
            : ""
        }
        <div class="top__end">
          ${other ? `<a class="lang" href="${other.href}" hreflang="${other.lang}" lang="${other.lang}">${nav.otherLanguage}</a>` : ""}
          <button class="theme-toggle" type="button" data-theme-toggle aria-pressed="false" aria-label="${esc(nav.theme)}">${MOON}</button>
          <a class="btn btn--primary" href="${home}#download">${download}</a>
          ${links.length ? `<button class="menu-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="site-menu" aria-label="${esc(nav.menu)}">${MENU}</button>` : ""}
        </div>
      </div>
    </header>`;
}

/**
 * @param {{ base: string, copy: Record<string, any>, legalLinks: string, home?: string }} options
 * `copy.links` fills the product column.
 */
export function siteFooter({ base, copy, legalLinks, home = "" }) {
  return `<footer class="foot grain">
      <div class="shell">
        <div class="foot__grid">
          <div class="foot__brand">
            ${brand(base)}
            <p>${copy.tagline}</p>
            <p class="foot__social"><a href="${YOUTUBE_URL}">YouTube</a></p>
          </div>
          <div>
            <h2>${copy.product}</h2>
            <ul>
              ${copy.links.map(([href, text]) => `<li><a href="${home}${href}">${text}</a></li>`).join("\n              ")}
            </ul>
          </div>
          <div>
            <h2>${copy.openSource}</h2>
            <ul>
              <li><a href="https://github.com/${REPO}">GitHub</a></li>
              <li><a href="https://github.com/${REPO}/blob/main/LICENSE">${copy.license}</a></li>
              <li><a href="https://github.com/${REPO}#quick-start">${copy.build}</a></li>
            </ul>
          </div>
          <div>
            <h2>${copy.legal}</h2>
            <nav aria-label="${esc(copy.legal)}">
              <a href="mailto:hello@mokun.app">${copy.contact}</a>
              ${legalLinks}
            </nav>
          </div>
        </div>
        <div class="foot__fine">
          <span>${copy.fine}</span>
        </div>
      </div>
    </footer>`;
}

/**
 * Where the tour switches to its vertical cut: narrow windows, and portrait screens where a 16:9
 * picture would be a thin strip. site.css and v2/v2.css repeat this query for the frame's shape.
 */
export const TALL_VIDEO = "(max-width: 760px), (max-aspect-ratio: 4/5)";

/**
 * The promo tour: silent, looping, without controls, streamed as it plays (faststart MP4, only
 * its metadata fetched up front). Phones get the vertical cut; until the first frame arrives the
 * poster for the same cut shows as the element's background (set in site.css).
 * site.js pauses it off screen, swaps the cut when the window crosses the query, and leaves it
 * still under reduced motion or Save-Data.
 */
export function tourVideo(base, label) {
  const v = `${base}assets/video/`;
  return `<div class="tour frame">
            <video class="tour__video" data-tour autoplay muted loop playsinline preload="metadata" disablepictureinpicture disableremoteplayback aria-label="${esc(label)}">
              <source media="${TALL_VIDEO}" src="${v}promo-tall.mp4" type="video/mp4" />
              <source src="${v}promo.mp4" type="video/mp4" />
            </video>
          </div>`;
}
