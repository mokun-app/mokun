// Writes the landing page in every language from one template: index.html (English) and
// de/index.html (German). The copy lives in tools/copy/<lang>.mjs; edit it there and run
//   node marketing/mokun_website/tools/build-pages.mjs
// The written pages are plain static HTML; nothing is built at request time.
import { mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/en.mjs";
import de from "./copy/de.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SITE_URL = "https://mokun.app/";
export const REPO = "mokun-app/mokun";

const PAGES = [
  { copy: en, file: "index.html", base: "", suffix: "", other: { lang: "de", href: "de/" } },
  {
    copy: de,
    file: "de/index.html",
    base: "../",
    suffix: "-de",
    other: { lang: "en", href: "../" }
  }
];

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function render({ copy: c, base, suffix, other }) {
  const shot = (name, localized = true) =>
    `${base}assets/img/shots/${name}${localized ? suffix : ""}.webp`;
  const icon = (id) =>
    `<svg class="icon" aria-hidden="true"><use href="${base}assets/img/icons.svg#i-${id}" /></svg>`;
  const img = (src, w, h, alt, extra = "") =>
    `<img ${extra}src="${src}" width="${w}" height="${h}" loading="lazy" alt="${esc(alt)}" />`;

  const scene = (s, media, extraClass = "") => `
      <section class="scene${extraClass}" data-hour="${s.hour}" aria-label="${esc(s.label)}">
        <div class="shell">
          <div class="scene__head reveal">
            <div>
              <div class="scene__meta"><span class="scene__time">${s.time}</span><span>${s.meta}</span></div>
              <p class="scene__ask">${s.ask}</p>
            </div>
            <div>${s.notes.map((n) => `<p class="scene__note">${n}</p>`).join("")}</div>
          </div>
          <div class="scene__media reveal">${media}</div>
        </div>
      </section>`;

  const [windows, monday, slides, chrome, shop, tram, night] = c.day.scenes;
  const scenes = [
    scene(
      windows,
      `<div class="scene__shot">${img(shot("quotes-windows-crop"), 2200, 1405, windows.alt)}</div>`
    ),
    scene(
      monday,
      `<div class="scene__shot">${img(shot("automation-light"), 2000, 1344, monday.alt)}</div>`
    ),
    scene(
      slides,
      `<div class="scene__shot">${img(shot("design-crop-light"), 2000, 1440, slides.alt)}</div>
          <div class="templates">
            <ul>${c.day.templates.items
              .map(
                ([id, title]) =>
                  `<li>${img(`${base}assets/img/shots/template-${id}.webp`, 720, 450, title)}</li>`
              )
              .join("")}</ul>
            <p>${c.day.templates.caption}</p>
          </div>`
    ),
    scene(
      chrome,
      `<div class="scene__shot scene__shot--narrow">${img(shot("extension-light"), 1520, 1240, chrome.alt)}</div>`
    ),
    scene(
      shop,
      `<div class="scene__shot">${img(shot("code-crop-light"), 2000, 1440, shop.alt)}</div>
          <div class="scene__shot scene__aside">${img(shot("sub-agents-light"), 1800, 887, shop.altAside)}</div>`
    ),
    `
      <section class="scene scene--phone" data-hour="${tram.hour}" aria-label="${esc(tram.label)}">
        <div class="shell scene__head">
          <div class="reveal"><div class="phone">${img(shot("phone-chat-dark"), 800, 1739, tram.alt)}</div></div>
          <div class="reveal">
            <div class="scene__meta"><span class="scene__time">${tram.time}</span><span>${tram.meta}</span></div>
            <p class="scene__ask">${tram.ask}</p>
            ${tram.notes.map((n) => `<p class="scene__note" style="margin-top: 20px">${n}</p>`).join("")}
          </div>
        </div>
      </section>`,
    scene(
      night,
      `<div class="scene__shot">${img(shot("receipts-crop-dark"), 2000, 1440, night.alt)}</div>`
    )
  ].join("");

  const themeToggle = `
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="${esc(c.nav.theme)}">
            <svg class="only-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
            <svg class="only-dark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></svg>
          </button>`;

  const pageUrl = c.lang === "en" ? SITE_URL : `${SITE_URL}de/`;

  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(c.title)}</title>
    <meta name="description" content="${esc(c.description)}" />
    <meta name="theme-color" content="#fde2c6" />
    <link rel="canonical" href="${pageUrl}" />
    <link rel="alternate" hreflang="en" href="${SITE_URL}" />
    <link rel="alternate" hreflang="de" href="${SITE_URL}de/" />
    <link rel="alternate" hreflang="x-default" href="${SITE_URL}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:title" content="${esc(c.title)}" />
    <meta property="og:description" content="${esc(c.ogDescription)}" />
    <meta property="og:image" content="${SITE_URL}assets/img/og${suffix}.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="${base}assets/img/favicon.png" type="image/png" />
    <link rel="apple-touch-icon" href="${base}assets/img/logo-256.png" />
    <link rel="preload" href="${base}assets/fonts/pagella-400.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="${base}assets/fonts/geist.woff2" as="font" type="font/woff2" crossorigin />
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
    <a class="skip" href="#main">${c.nav.skip}</a>

    <header class="site-header">
      <div class="shell nav">
        <a class="brand" href="./" aria-label="${esc(c.nav.home)}">
          <img src="${base}assets/img/logo-256.png" alt="" width="34" height="34" />
          Mokun
        </a>
        <nav aria-label="${esc(c.nav.label)}">
          <ul class="nav__links">
            ${c.nav.links.map(([href, text]) => `<li><a href="${href}">${text}</a></li>`).join("\n            ")}
          </ul>
        </nav>
        <div class="nav__actions">
          <a class="lang" href="${other.href}" hreflang="${other.lang}" lang="${other.lang}">${c.nav.otherLanguage}</a>${themeToggle}
          <a class="btn btn--primary btn--small" href="#download">${c.nav.download}</a>
        </div>
      </div>
    </header>

    <main id="main">
      <section class="hero" aria-labelledby="hero-title">
        <div class="shell hero__grid">
          <div class="hero__text">
            <div class="hero__mark">
              <img src="${base}assets/img/logo-256.png" alt="${esc(c.hero.logoAlt)}" width="64" height="64" />
            </div>
            <h1 id="hero-title">${c.hero.title}</h1>
            <p class="hero__lede">${c.hero.lede}</p>
            <div class="cta-row">
              <a class="btn btn--primary" href="#download">${icon("download-simple")}${c.hero.download}</a>
              <a class="btn btn--ghost" href="#day">${c.hero.day}${icon("arrow-right")}</a>
            </div>
            <p class="hero__where">${c.hero.where}</p>
          </div>
          <div class="asks" aria-label="${esc(c.hero.asksLabel)}">
            ${c.hero.asks.map((a) => `<p class="ask">${a}</p>`).join("\n            ")}
          </div>
        </div>
      </section>

      <div class="shell day-head reveal" id="day">
        <div class="eyebrow">${c.day.eyebrow}</div>
        <h2>${c.day.title}</h2>
        <p>${c.day.intro}</p>
      </div>
${scenes}

      <section class="section shell" id="why" aria-labelledby="why-title">
        <div class="versus">
          <h2 id="why-title" class="reveal">${c.why.title}</h2>
          <div class="versus__body reveal">${c.why.paragraphs.map((p) => `<p>${p}</p>`).join("")}</div>
        </div>
      </section>

      <section class="section shell" id="everywhere" aria-labelledby="everywhere-title" style="padding-top: 0">
        <div class="section-head reveal">
          <div class="eyebrow">${c.everywhere.eyebrow}</div>
          <h2 id="everywhere-title">${c.everywhere.title}</h2>
          <p>${c.everywhere.intro}</p>
        </div>
        <div class="everywhere">
          <figure class="everywhere__mac reveal">
            ${img(shot("quotes-light"), 2400, 1500, c.everywhere.mac[2], 'class="only-light" ')}
            ${img(shot("quotes-dark"), 2400, 1500, c.everywhere.mac[2], 'class="only-dark" ')}
            <figcaption><b>${c.everywhere.mac[0]}</b>${c.everywhere.mac[1]}</figcaption>
          </figure>
          <figure class="everywhere__phone reveal">
            <div class="phone">
              ${img(shot("phone-drawer-light"), 800, 1739, c.everywhere.phone[2], 'class="only-light" ')}
              ${img(shot("phone-drawer-dark"), 800, 1739, c.everywhere.phone[2], 'class="only-dark" ')}
            </div>
            <figcaption><b>${c.everywhere.phone[0]}</b>${c.everywhere.phone[1]}</figcaption>
          </figure>
          <figure class="reveal">
            ${img(shot("quotes-linux"), 1800, 1125, c.everywhere.pc[2])}
            <figcaption><b>${c.everywhere.pc[0]}</b>${c.everywhere.pc[1]}</figcaption>
          </figure>
          <figure class="reveal">
            ${img(shot("extension-light"), 1520, 1240, c.everywhere.chrome[2], 'class="only-light" ')}
            ${img(shot("extension-dark"), 1520, 1240, c.everywhere.chrome[2], 'class="only-dark" ')}
            <figcaption><b>${c.everywhere.chrome[0]}</b>${c.everywhere.chrome[1]}</figcaption>
          </figure>
        </div>
      </section>

      <section class="under" id="local" aria-labelledby="local-title">
        <div class="section shell">
          <div class="section-head reveal">
            <div class="eyebrow">${c.local.eyebrow}</div>
            <h2 id="local-title">${c.local.title}</h2>
            <p>${c.local.intro}</p>
          </div>
          <div class="cache">
            <figure class="cache__chart reveal" aria-label="${esc(c.local.chartLabel)}">
              ${[
                [0, 34],
                [34, 12],
                [46, 15],
                [61, 9],
                [70, 18]
              ]
                .map(
                  ([hit, fresh], i) =>
                    `<div class="cache__row"><span>${c.local.turn} ${i + 1}</span><div class="cache__bar">${
                      hit ? `<span class="hit" style="--hit: ${hit}%"></span>` : ""
                    }<span class="new" style="--new: ${fresh}%"></span></div></div>`
                )
                .join("\n              ")}
              <figcaption class="cache__legend">
                <span><i></i>${c.local.legendHit}</span>
                <span><i class="new"></i>${c.local.legendNew}</span>
              </figcaption>
            </figure>
            <div class="cache__text reveal">
              ${c.local.paragraphs.map((p) => `<p>${p}</p>`).join("\n              ")}
              <p class="servers">LM Studio · Ollama · llama.cpp · vLLM · Jan · KoboldCpp · GPT4All</p>
            </div>
          </div>
          <div class="claims" id="trust">
            <h2 class="reveal">${c.trust.title}</h2>
            <dl class="reveal">
              ${c.trust.items.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("\n              ")}
            </dl>
          </div>
        </div>
      </section>

      <section class="section shell" id="need" aria-labelledby="need-title">
        <div class="section-head reveal">
          <div class="eyebrow">${c.need.eyebrow}</div>
          <h2 id="need-title">${c.need.title}</h2>
          <p>${c.need.intro}</p>
        </div>
        <div class="need reveal">
          ${c.need.columns
            .map(
              (col) =>
                `<div><h3>${col.title}</h3>${col.intro ? `<p>${col.intro}</p>` : ""}<ul>${col.items
                  .map((item) => `<li>${item}</li>`)
                  .join("")}</ul></div>`
            )
            .join("\n          ")}
        </div>
      </section>

      <section class="section shell" id="open" aria-labelledby="open-title" style="padding-top: 0">
        <div class="open">
          <div class="reveal">
            <div class="eyebrow">${c.open.eyebrow}</div>
            <h2 id="open-title">${c.open.title}</h2>
            ${c.open.paragraphs.map((p) => `<p>${p}</p>`).join("")}
            <div class="cta-row">
              <a class="btn btn--ghost" href="https://github.com/${REPO}">${c.open.repo}${icon("arrow-right")}</a>
            </div>
          </div>
          <pre class="dev reveal" aria-label="${esc(c.open.devLabel)}"><code>${c.open.dev}</code></pre>
        </div>
      </section>

      <section class="section shell" aria-labelledby="more-title" style="padding-top: 0">
        <div class="section-head reveal">
          <h2 id="more-title">${c.more.title}</h2>
        </div>
        <div class="more reveal">${c.more.paragraphs.map((p) => `<p>${p}</p>`).join("")}</div>
      </section>

      <section class="download" id="download" aria-labelledby="download-title"
        data-repo="${REPO}" data-labels='${esc(JSON.stringify(c.download.js))}'>
        <div class="section shell">
          <div class="section-head reveal">
            <div class="eyebrow" style="color: #8a4a12">${c.download.eyebrow}</div>
            <h2 id="download-title">${c.download.title}</h2>
            <p>${c.download.intro}</p>
          </div>
          <div class="download__primary reveal">
            <a class="btn btn--primary" data-download-primary href="https://github.com/${REPO}/releases">${icon("download-simple")}<span data-download-primary-label>${c.download.allReleases}</span></a>
            <p class="download__status" data-download-status>${c.download.pending}</p>
          </div>
          <ul class="platform-list reveal">
            ${c.download.platforms
              .map(
                (p) =>
                  `<li data-platform="${p.id}"><h3>${p.name}</h3><p>${p.needs}</p><div class="links" data-links><span>${p.soon}</span></div></li>`
              )
              .join("\n            ")}
          </ul>
          <p class="download__source reveal">${c.download.source.replace("{repo}", `https://github.com/${REPO}`)}</p>
        </div>
      </section>

      <section class="section shell" id="faq" aria-labelledby="faq-title">
        <div class="section-head">
          <h2 id="faq-title">${c.faq.title}</h2>
        </div>
        <div class="faq">
          ${c.faq.items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("\n          ")}
        </div>
      </section>

      <section class="section shell closing" aria-labelledby="closing-title" style="padding-top: 0">
        <img src="${base}assets/img/logo-256.png" alt="" width="96" height="96" />
        <h2 id="closing-title">${c.closing.title}</h2>
        <p>${c.closing.text}</p>
        <div class="cta-row">
          <a class="btn btn--primary" href="#download">${icon("download-simple")}${c.closing.download}</a>
          <a class="btn btn--ghost" href="https://github.com/${REPO}">${c.closing.github}</a>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="shell footer">
        <a class="brand" href="./">
          <img src="${base}assets/img/logo-256.png" alt="" width="28" height="28" />
          Mokun
        </a>
        <span>${c.footer.license}</span>
        <nav aria-label="${esc(c.footer.label)}">
          <a href="https://github.com/${REPO}">GitHub</a>
          <a href="mailto:hello@mokun.app">${c.footer.contact}</a>
          <a href="${base}impressum.html">Impressum</a>
          <a href="${base}privacy.html">Datenschutz</a>
        </nav>
      </div>
    </footer>
  </body>
</html>
`;
}

// Written already formatted, so a rebuild without changes leaves git clean.
for (const page of PAGES) {
  const file = join(root, page.file);
  mkdirSync(dirname(file), { recursive: true });
  const options = (await prettier.resolveConfig(file)) ?? {};
  writeFileSync(file, await prettier.format(render(page), { ...options, filepath: file }));
  console.log(`wrote ${page.file}`);
}
