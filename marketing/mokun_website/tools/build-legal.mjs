// Writes the legal pages in both languages: impressum.html, privacy.html, app-privacy.html,
// extension-privacy.html (English, site root) and the German set under de/. The texts live in
// tools/copy/legal-<lang>.mjs; edit them there and run
//   node marketing/mokun_website/tools/build-legal.mjs
// The footer links come from tools/legal-pages.mjs; head, header and footer from
// tools/page-chrome.mjs, with the landing page's words — both shared with build-pages.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/legal-en.mjs";
import de from "./copy/legal-de.mjs";
import siteEn from "./copy/en.mjs";
import siteDe from "./copy/de.mjs";
import { LEGAL_PAGES, SITE_URL, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter } from "./page-chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const LANGS = {
  en: { copy: en, dir: "", base: "", other: "de", otherPrefix: "de/" },
  de: { copy: de, dir: "de/", base: "../", other: "en", otherPrefix: "../" }
};

const SITE = { en: siteEn, de: siteDe };

function render(lang, key) {
  const { copy, base, other, otherPrefix } = LANGS[lang];
  const site = SITE[lang];
  const page = copy.pages[key];
  const self = LEGAL_PAGES[key][lang].file;
  const counterpart = LEGAL_PAGES[key][other].file;
  const url = (l, file) => `${SITE_URL}${l === "de" ? "de/" : ""}${file}`;
  // The landing page sits in the same folder as each legal page.
  // The landing page lives at the site root, in English only for now.
  const home = base || "./";
  return `<!doctype html>
<html lang="${lang}">
  <head>
    ${siteHead({
      base,
      title: `${page.title} — Mokun`,
      description: page.description,
      canonical: url(lang, self),
      alternates: [
        [lang, url(lang, self)],
        [other, url(other, counterpart)]
      ]
    })}
  </head>
  <body class="page--plain">
    <a class="skip" href="#main">${copy.skip}</a>
    ${siteHeader({
      base,
      copy: site,
      other: { lang: other, href: `${otherPrefix}${counterpart}` },
      links: site.nav.links,
      download: site.nav.download,
      home
    })}

    <main id="main" class="shell legal">
      <article>
        <h1>${page.heading}</h1>
        <p class="legal__stand">${copy.updated}: ${page.date ?? copy.date}</p>
${page.body}
      </article>
    </main>

    ${siteFooter({
      base,
      copy: site.footer,
      product: site.nav.links.concat([["#download", site.nav.download]]),
      legalLinks: legalFooterLinks(lang),
      home
    })}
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
