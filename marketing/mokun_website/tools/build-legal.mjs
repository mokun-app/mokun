// Writes the legal pages in both languages: impressum.html, privacy.html, app-privacy.html,
// extension-privacy.html (English, site root) and the German set under de/. The texts live in
// tools/copy/legal-<lang>.mjs; edit them there and run
//   node marketing/mokun_website/tools/build-legal.mjs
// The footer links come from tools/legal-pages.mjs, which build-pages.mjs shares.
import { mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/legal-en.mjs";
import de from "./copy/legal-de.mjs";
import { LEGAL_PAGES, SITE_URL, REPO, legalFooterLinks } from "./legal-pages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const LANGS = {
  en: { copy: en, dir: "", base: "", other: "de", otherPrefix: "de/", otherName: "Deutsch" },
  de: { copy: de, dir: "de/", base: "../", other: "en", otherPrefix: "../", otherName: "English" }
};

const moon = `<svg class="only-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>`;
const sun = `<svg class="only-dark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></svg>`;

function render(lang, key) {
  const { copy, dir, base, other, otherPrefix, otherName } = LANGS[lang];
  const page = copy.pages[key];
  const self = LEGAL_PAGES[key][lang].file;
  const counterpart = LEGAL_PAGES[key][other].file;
  const url = (l, file) => `${SITE_URL}${l === "de" ? "de/" : ""}${file}`;
  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${page.title} — Mokun</title>
    <meta name="description" content="${page.description}" />
    <link rel="canonical" href="${url(lang, self)}" />
    <link rel="alternate" hreflang="${lang}" href="${url(lang, self)}" />
    <link rel="alternate" hreflang="${other}" href="${url(other, counterpart)}" />
    <link rel="icon" href="${base}assets/img/favicon.png" type="image/png" />
    <script>
      document.documentElement.classList.add("js");
      try {
        const theme = localStorage.getItem("mokun-theme");
        if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
      } catch {}
    </script>
    <link rel="stylesheet" href="${base}assets/css/site.css" />
    <script src="${base}assets/js/site.js" defer></script>
  </head>
  <body>
    <a class="skip" href="#main">${copy.skip}</a>
    <header class="site-header">
      <div class="shell nav">
        <a class="brand" href="./" aria-label="${copy.home}">
          <img src="${base}assets/img/logo-256.png" alt="" width="34" height="34" />
          Mokun
        </a>
        <div class="nav__actions">
          <a class="lang" href="${otherPrefix}${counterpart}" hreflang="${other}" lang="${other}">${otherName}</a>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="${copy.theme}">
            ${moon}
            ${sun}
          </button>
        </div>
      </div>
    </header>

    <main id="main" class="shell legal">
      <article>
        <h1>${page.heading}</h1>
        <p class="legal__stand">${copy.updated}: ${copy.date}</p>
${page.body}
      </article>
    </main>

    <footer class="site-footer">
      <div class="shell footer">
        <a class="brand" href="./">
          <img src="${base}assets/img/logo-256.png" alt="" width="28" height="28" />
          Mokun
        </a>
        <span>${copy.license}</span>
        <nav aria-label="${copy.footerLabel}">
          <a href="https://github.com/${REPO}">GitHub</a>
          <a href="mailto:hello@mokun.app">${copy.contact}</a>
          ${legalFooterLinks(lang)}
        </nav>
      </div>
    </footer>
  </body>
</html>
`;
}

for (const lang of Object.keys(LANGS)) {
  mkdirSync(join(root, LANGS[lang].dir || "."), { recursive: true });
  for (const key of Object.keys(LEGAL_PAGES)) {
    const file = join(root, LANGS[lang].dir, LEGAL_PAGES[key][lang].file);
    const options = (await prettier.resolveConfig(file)) ?? {};
    const html = await prettier.format(render(lang, key), { ...options, filepath: file });
    writeFileSync(file, html);
    console.log(`wrote ${file}`);
  }
}
