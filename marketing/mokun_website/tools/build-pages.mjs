// Writes the landing page in every language from one template: index.html (English) and
// de/index.html (German). The copy lives in tools/copy/<lang>.mjs; edit it there and run
//   node marketing/mokun_website/tools/build-pages.mjs
// The written pages are plain static HTML; nothing is built at request time.
import { mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import sharp from "sharp";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/en.mjs";
import de from "./copy/de.mjs";
import { SITE_URL, REPO, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter } from "./page-chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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

/** The model providers named in the ink band, local servers first. */
const PROVIDERS = [
  ["lmstudio", "LM Studio", "local"],
  ["ollama", "Ollama", "local"],
  ["llamacpp", "llama.cpp", "local"],
  ["chatgpt", "ChatGPT", "plan"],
  ["anthropic", "Anthropic"],
  ["openai", "OpenAI"],
  ["gemini", "Google Gemini"],
  ["openrouter", "OpenRouter"],
  ["deepseek", "DeepSeek"],
  ["mistral", "Mistral AI"],
  ["xai", "xAI"],
  ["groq", "Groq"],
  ["azure", "Azure OpenAI"],
  ["together", "Together AI"],
  ["fireworks", "Fireworks AI"],
  ["cerebras", "Cerebras"],
  ["sambanova", "SambaNova"],
  ["deepinfra", "DeepInfra"],
  ["novita", "Novita AI"],
  ["nebius", "Nebius"],
  ["moonshot", "Moonshot AI"],
  ["zai", "Z.AI"],
  ["dashscope", "Alibaba Model Studio"],
  ["minimax", "MiniMax"],
  ["edenai", "Eden AI"],
  ["opencodego", "OpenCode Go"]
];

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const sizes = new Map();
async function size(file) {
  if (!sizes.has(file)) {
    const { width, height } = await sharp(join(root, file)).metadata();
    sizes.set(file, { width, height });
  }
  return sizes.get(file);
}

/** The hand-drawn stroke under an emphasized word. */
const stroke = `<svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg>`;

/** Structured data for search engines: the app, its price and platforms. */
const jsonLd = (c, pageUrl) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Mokun",
    url: pageUrl,
    description: c.ogDescription,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "macOS, Windows, Linux, iOS",
    license: "https://www.apache.org/licenses/LICENSE-2.0",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    codeRepository: `https://github.com/${REPO}`,
    inLanguage: c.lang
  }).replace(/</g, "\\u003c");

async function render({ copy: c, base, suffix, other }) {
  const icon = (id, cls = "icon") =>
    id === "windows"
      ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 4.5h7.5v7H3zM13.5 4.5H21v7h-7.5zM3 13h7.5v7H3zM13.5 13H21v7h-7.5z" /></svg>`
      : `<svg class="${cls}" aria-hidden="true"><use href="${base}assets/img/icons.svg#i-${id}" /></svg>`;

  /** One <img>, with its stored size so the layout does not jump while it loads. */
  const img = async (file, alt, attrs = "") => {
    const { width, height } = await size(file);
    return `<img src="${base}${file}" width="${width}" height="${height}" alt="${esc(alt)}" ${attrs} />`;
  };
  /**
   * A screen in both themes (`<name>-light` / `<name>-dark`), in this page's language; the
   * theme switch shows one. With `narrow`, phones get the app's own narrow window
   * (`<name>-narrow-<theme>`) instead of the desktop window shrunk to an unreadable size.
   */
  const screen = async (name, alt, { narrow = false } = {}) => {
    const lazy = 'loading="lazy" decoding="async"';
    const one = async (theme) => {
      const wide = await img(`assets/img/shots/${name}-${theme}${suffix}.webp`, alt, lazy);
      if (!narrow) return wide.replace("<img ", `<img class="only-${theme}" `);
      const file = `assets/img/shots/${name}-narrow-${theme}${suffix}.webp`;
      const { width, height } = await size(file);
      return `<picture class="only-${theme}"><source media="(max-width: 640px)" srcset="${base}${file}" width="${width}" height="${height}" />${wide}</picture>`;
    };
    return `${await one("light")}${await one("dark")}`;
  };
  const cup = (name, width, cls, alt = "") =>
    `<img class="${cls}" src="${base}assets/img/hand/sub-${name}.svg" width="${width}" height="${width}" alt="${esc(alt)}" loading="lazy" decoding="async" />`;

  // Each line of the motto wraps on its own, balanced, so a narrow screen leaves no widow.
  const title = c.hero.title
    .replace("{mark}", `<span class="mark">${c.hero.mark}${stroke}</span>`)
    .split("<br />")
    .map((line) => `<span class="line">${line}</span>`)
    .join(" ");

  // The tour: a poster and a play button, so nothing moves until the visitor asks for it.
  // Phones get the vertical cut. Without JavaScript the button is a link to the video file.
  const poster = await size("assets/video/promo-poster.webp");
  const tallPoster = await size("assets/video/promo-tall-poster.webp");
  const tour = `<div class="tour frame" data-tour data-wide="${base}assets/video/promo.mp4" data-tall="${base}assets/video/promo-tall.mp4">
            <picture>
              <source media="(max-width: 640px)" srcset="${base}assets/video/promo-tall-poster.webp" width="${tallPoster.width}" height="${tallPoster.height}" />
              <img src="${base}assets/video/promo-poster.webp" width="${poster.width}" height="${poster.height}" alt="${esc(c.hero.posterAlt)}" fetchpriority="high" />
            </picture>
            <a class="tour__play" href="${base}assets/video/promo.mp4" data-tour-play><span class="visually-hidden">${c.hero.play}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg></a>
          </div>`;

  const facts = (items) =>
    items
      .map(([h, p], i) => `<div class="rise" style="--i: ${i % 2}"><h3>${h}</h3><p>${p}</p></div>`)
      .join("\n            ");

  const jobs = c.jobs.items
    .map(
      (job, i) => `
            <li class="card job${i % 2 ? " card--apricot" : ""} rise" style="--i: ${i % 3}">
              ${cup(job.cup, 104, "job__cup")}
              <p class="job__who">${job.who}</p>
              <p class="job__ask">${c.jobs.quotes[0]}${job.ask}${c.jobs.quotes[1]}</p>
              <dl class="job__get">
                <dt>${c.jobs.get}</dt>
                <dd>${job.get}</dd>
              </dl>
              <p class="job__note">${job.note}</p>
            </li>`
    )
    .join("");

  const modeRows = [];
  for (const [i, m] of c.modes.rows.entries()) {
    let visual;
    if (m.templates) {
      // Design shows what it makes: real template pages, not the empty start screen.
      const pages = await Promise.all(
        m.templates.items.map(
          async ([id, alt]) =>
            `<li>${await img(`assets/img/shots/template-${id}.webp`, alt, 'loading="lazy" decoding="async"')}</li>`
        )
      );
      visual = `<figure class="mode__pages rise" style="--i: ${1 + (i % 2)}">
                <ul class="pages">${pages.join("")}</ul>
                <figcaption>${m.templates.caption}</figcaption>
              </figure>`;
    } else {
      const { width, height } = await size(`assets/img/shots/${m.shot}-light${suffix}.webp`);
      visual = `<div class="frame mode__shot rise" style="--i: ${1 + (i % 2)}; --ratio: ${width} / ${height}">
                ${await screen(m.shot, m.alt, { narrow: true })}
              </div>`;
    }
    modeRows.push(`
            <article class="mode" id="mode-${m.id}" aria-labelledby="mode-${m.id}-title">
              <div class="mode__text rise">
                <span class="mode__tag">${icon(m.icon)}${m.name}</span>
                <h3 id="mode-${m.id}-title">${m.title}</h3>
                ${m.text.map((p) => `<p>${p}</p>`).join("\n                ")}
              </div>
              ${visual}
            </article>`);
  }

  const crew = c.modes.crew.cups
    .map(([id, name]) => `<li>${cup(id, 92, "", "")}<span>${name}</span></li>`)
    .join("");

  // Names only: provider logos are trademarks, and a wall of them says less than the list.
  const providers = PROVIDERS.map(([, name, kind]) => {
    const tag =
      kind === "local" ? c.local.models.local : kind === "plan" ? c.local.models.plan : "";
    return `<li${kind === "local" ? ' class="is-local"' : ""}>${name}${tag ? `<span class="visually-hidden"> (${tag})</span>` : ""}</li>`;
  }).join("");

  const osPanels = [];
  // macOS first without JavaScript; the script opens the visitor's own system.
  for (const [i, [id, , caption]] of c.devices.os.entries()) {
    const shotName = id === "mac" ? "quotes" : `quotes-${id}`;
    osPanels.push(`
                  <figure class="os-panel" id="os-${id}" role="tabpanel" aria-labelledby="os-tab-${id}"${i === 0 ? "" : " hidden"}>
                    <figcaption>${caption}</figcaption>
                    <div class="laptop">
                      <div class="laptop__screen"><div class="laptop__view">${await screen(shotName, c.devices.shotAlt)}</div></div>
                      <div class="laptop__base"></div>
                    </div>
                  </figure>`);
  }
  const osTabs = c.devices.os
    .map(
      ([id, name], i) =>
        `<button type="button" role="tab" id="os-tab-${id}" data-os="${id}" aria-controls="os-${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${icon(id === "mac" ? "apple-logo" : id === "linux" ? "linux-logo" : "windows")}${name}</button>`
    )
    .join("");

  const pageUrl = c.lang === "en" ? SITE_URL : `${SITE_URL}de/`;
  const share = `mailto:?subject=${encodeURIComponent(c.download.phone.subject)}&body=${encodeURIComponent(pageUrl)}`;

  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    ${siteHead({
      base,
      title: c.title,
      description: c.description,
      canonical: pageUrl,
      alternates: [
        ["en", SITE_URL],
        ["de", `${SITE_URL}de/`],
        ["x-default", SITE_URL]
      ],
      og: { description: c.ogDescription, image: `${SITE_URL}assets/img/og${suffix}.png` }
    })}
    <script type="application/ld+json">${jsonLd(c, pageUrl)}</script>
  </head>
  <body>
    <a class="skip" href="#main">${c.nav.skip}</a>
    ${siteHeader({ base, copy: c, other, links: c.nav.links, download: c.nav.download })}

    <main id="main">
      <section class="hero grain" aria-labelledby="hero-title">
        <div class="shell hero__grid">
          <div class="hero__text">
            <h1 id="hero-title" class="rise">${title}</h1>
            <p class="hero__lede rise" style="--i: 1">${c.hero.lede}</p>
            <p class="hero__terms rise" style="--i: 2">${c.hero.terms}</p>
            <div class="ctas rise" style="--i: 3">
              <a class="btn btn--primary" href="#download" data-hero-download>${icon("download-simple")}<span data-hero-download-label>${c.hero.download}</span></a>
              <a class="btn btn--plain" href="#local">${c.hero.secondary}</a>
            </div>
            <p class="hero__platforms rise" style="--i: 4">${c.hero.platforms}</p>
          </div>
          <figure class="stage rise" style="--i: 2">
            <img class="stage__pet" src="${base}assets/img/hand/cup.svg" width="160" height="160" alt="${esc(c.hero.petAlt)}" />
            ${tour}
            <figcaption>${c.hero.caption}</figcaption>
          </figure>
        </div>
      </section>

      <section class="sec band grain" id="local" aria-labelledby="local-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="local-title" class="rise">${c.local.title}</h2>
            <p class="lede rise" style="--i: 1">${c.local.lede}</p>
          </div>
          <div class="facts facts--three">
            ${facts(c.local.facts)}
          </div>
          <div class="hardware rise">
            <h3>${c.local.hardware.title}</h3>
            ${c.local.hardware.text.map((p) => `<p>${p}</p>`).join("\n            ")}
          </div>
          <div class="models">
            <div class="rise">
              <h3>${c.local.models.title}</h3>
              ${c.local.models.text.map((p) => `<p>${p}</p>`).join("\n              ")}
            </div>
            <div class="rise" style="--i: 1">
              <ul class="providers" aria-label="${esc(c.local.models.label)}">${providers}<li>${c.local.models.more}</li></ul>
            </div>
          </div>
          <div class="stays">
            <h3 class="rise">${c.local.stays.title}</h3>
            <div class="facts facts--three">
              ${facts(c.local.stays.facts)}
            </div>
          </div>
        </div>
      </section>

      <section class="sec grain" id="jobs" aria-labelledby="jobs-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="jobs-title" class="rise">${c.jobs.title}</h2>
            <p class="lede rise" style="--i: 1">${c.jobs.lede}</p>
          </div>
          <ul class="jobs">${jobs}
          </ul>
        </div>
      </section>

      <section class="sec sec--follow grain" id="modes" aria-labelledby="modes-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="modes-title" class="rise">${c.modes.title}</h2>
            <p class="lede rise" style="--i: 1">${c.modes.lede}</p>
          </div>
          <div class="modes">${modeRows.join("")}
          </div>
        </div>
        <figure class="crew grain" aria-label="${esc(c.modes.crew.label)}">
          <ul>${crew}</ul>
          <figcaption>${c.modes.crew.caption}</figcaption>
        </figure>
      </section>

      <section class="sec grain" id="devices" aria-labelledby="devices-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="devices-title" class="rise">${c.devices.title}</h2>
            <p class="lede rise" style="--i: 1">${c.devices.lede}</p>
          </div>
          <div class="os-switch rise" role="tablist" aria-label="${esc(c.devices.switchLabel)}">${osTabs}</div>
          <div class="devices">
            <div class="devices__desk">${osPanels.join("")}
            </div>
            <figure class="devices__browser rise" style="--i: 1">
              <div class="browser">
                <div class="browser__bar" aria-hidden="true"><i></i><i></i><i></i></div>
                ${await screen("extension", c.devices.browser[1])}
              </div>
              <figcaption>${c.devices.browser[0]}</figcaption>
            </figure>
            <figure class="devices__phone rise" style="--i: 2">
              ${await img(`assets/img/shots/phone-chat-dark${suffix}.webp`, c.devices.phone[1], 'loading="lazy" decoding="async"')}
              <figcaption>${c.devices.phone[0]}</figcaption>
            </figure>
          </div>
          <ul class="trio">
            ${c.devices.trio
              .map(
                ([h, p], i) =>
                  `<li class="card rise" style="--i: ${i}"><h3>${h}</h3><p>${p}</p></li>`
              )
              .join("\n            ")}
          </ul>
        </div>
      </section>

      <section class="sec sec--follow grain" id="open" aria-labelledby="open-title">
        <div class="shell">
          <div class="open">
            <div class="rise">
              <h2 id="open-title">${c.open.title}</h2>
              ${c.open.paragraphs.map((p) => `<p>${p}</p>`).join("\n              ")}
              <div class="ctas">
                <a class="btn btn--plain" href="https://github.com/${REPO}">${c.open.repo}${icon("arrow-right")}</a>
              </div>
            </div>
            <pre class="dev rise" style="--i: 1" aria-label="${esc(c.open.devLabel)}"><code>${c.open.dev}</code></pre>
          </div>
        </div>
      </section>

      <section class="sec sec--follow grain" aria-labelledby="download-title">
        <div class="shell">
          <div class="download rise" id="download" data-repo="${REPO}" data-labels="${esc(JSON.stringify(c.download.js))}">
            <h2 id="download-title">${c.download.title}</h2>
            <p class="download__lede">${c.download.lede}</p>
            <a class="btn btn--primary" data-download-primary href="https://github.com/${REPO}/releases">${icon("download-simple")}<span data-download-primary-label>${c.download.allReleases}</span></a>
            <p class="download__status" data-download-status>${c.download.pending}</p>
            <p class="download__phone">${c.download.phone.text} <a href="${share}" data-share data-share-url="${pageUrl}" data-share-title="${esc(c.download.phone.subject)}">${c.download.phone.share}</a></p>
            <img class="download__cup" src="${base}assets/img/hand/app-icon.svg" width="230" height="230" alt="" loading="lazy" decoding="async" />
            <ul class="platforms">
              ${c.download.platforms
                .map(
                  (p) =>
                    `<li data-platform="${p.id}" id="get-${p.id}">${icon(p.icon, "os")}<h3>${p.name}</h3><p>${p.needs}</p><div class="links" data-links><span>${p.soon}</span></div><span class="platforms__here">${c.download.here}</span></li>`
                )
                .join("\n              ")}
            </ul>
            <p class="download__source">${c.download.source.replace("{repo}", `https://github.com/${REPO}`)}</p>
          </div>
        </div>
      </section>

      <section class="sec sec--follow grain" id="faq" aria-labelledby="faq-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="faq-title">${c.faq.title}</h2>
          </div>
          <div class="faq">
            ${c.faq.items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("\n            ")}
          </div>
        </div>
      </section>
    </main>

    ${siteFooter({
      base,
      copy: c.footer,
      lang: c.lang,
      product: c.nav.links.concat([["#download", c.nav.download]]),
      legalLinks: legalFooterLinks(c.lang)
    })}
  </body>
</html>
`;
}

// Written already formatted, so a rebuild without changes leaves git clean.
for (const page of PAGES) {
  const file = join(root, page.file);
  mkdirSync(dirname(file), { recursive: true });
  const options = (await prettier.resolveConfig(file)) ?? {};
  writeFileSync(file, await prettier.format(await render(page), { ...options, filepath: file }));
  console.log(`wrote ${page.file}`);
}
