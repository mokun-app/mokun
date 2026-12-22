// The legal pages and their footer links, shared by build-pages.mjs (landing footer) and
// build-legal.mjs (the pages themselves). Both languages keep the same four pages; the file
// names differ per language (EN at the site root, DE under de/), so a link is always relative
// to the page that holds it.

export const SITE_URL = "https://mokun.app/";
export const REPO = "mokun-app/mokun";
export const YOUTUBE_URL = "https://www.youtube.com/channel/UC0Iz75hwhJb96TyS_tOMU_g";
export const EXTENSION_STORE_URL =
  "https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn";

export const LEGAL_LAST_UPDATED = { en: "13 December 2026", de: "13. Dezember 2026" };

/** key → file name and footer label per language. */
export const LEGAL_PAGES = {
  impressum: {
    en: { file: "impressum.html", label: "Legal notice" },
    de: { file: "impressum.html", label: "Impressum" }
  },
  privacy: {
    en: { file: "privacy.html", label: "Website privacy" },
    de: { file: "datenschutz.html", label: "Datenschutz" }
  },
  app: {
    en: { file: "app-privacy.html", label: "App privacy" },
    de: { file: "app-datenschutz.html", label: "App-Datenschutz" }
  },
  extension: {
    en: { file: "extension-privacy.html", label: "Extension privacy" },
    de: { file: "erweiterung-datenschutz.html", label: "Datenschutz Erweiterung" }
  }
};

/** Footer links to the four pages, as seen from a page in `lang` (`prefix` for other folders). */
export function legalFooterLinks(lang, prefix = "") {
  return Object.values(LEGAL_PAGES)
    .map((page) => `<a href="${prefix}${page[lang].file}">${page[lang].label}</a>`)
    .join("\n          ");
}
