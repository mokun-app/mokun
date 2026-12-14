// Writes v2/index.html: the draft landing page with one idea per screen, beside the main page
// for comparison. The copy lives in tools/copy/v2-en.mjs (English only while it is a draft);
// the header, footer and download block share the main page's words (copy/en.mjs).
//   node marketing/mokun_website/tools/build-v2.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import sharp from "sharp";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/en.mjs";
import v2 from "./copy/v2-en.mjs";
import { SITE_URL, REPO, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter } from "./page-chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = "../";
const pageUrl = `${SITE_URL}v2/`;

/**
 * The cache demo's example session (see `cache.assume` in the copy): context at turn 1, growth
 * per turn, and prefill speed.
 * @provenance measured — 680 tokens/s is pp8192 of Qwen3.6-35B-A3B Q8_0 in llama.cpp on an
 * M4 Pro 64 GB; start and growth are an illustrative coding session, said so on the page.
 */
const CACHE = { start: 8000, grow: 1200, rate: 680, turns: 40, shown: 30 };

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function size(file) {
  const { width, height } = await sharp(join(root, file)).metadata();
  return { width, height };
}

const stroke = `<svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg>`;

const icon = (id, cls = "icon") =>
  id === "windows"
    ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 4.5h7.5v7H3zM13.5 4.5H21v7h-7.5zM3 13h7.5v7H3zM13.5 13H21v7h-7.5z" /></svg>`
    : `<svg class="${cls}" aria-hidden="true"><use href="${base}assets/img/icons.svg#i-${id}" /></svg>`;

const img = async (file, alt, attrs = "") => {
  const { width, height } = await size(file);
  return `<img src="${base}${file}" width="${width}" height="${height}" alt="${esc(alt)}" ${attrs} />`;
};

/** A screen in both themes; phones get the app's narrow window where one exists. */
async function screen(name, alt, { narrow = false } = {}) {
  const lazy = 'loading="lazy" decoding="async"';
  const one = async (theme) => {
    const wide = await img(`assets/img/shots/${name}-${theme}.webp`, alt, lazy);
    if (!narrow) return wide.replace("<img ", `<img class="only-${theme}" `);
    const file = `assets/img/shots/${name}-narrow-${theme}.webp`;
    const { width, height } = await size(file);
    return `<picture class="only-${theme}"><source media="(max-width: 640px)" srcset="${base}${file}" width="${width}" height="${height}" />${wide}</picture>`;
  };
  return `${await one("light")}${await one("dark")}`;
}

/** Seconds as the demo shows them; the script in v2.js formats the same way. */
function duration(seconds) {
  if (seconds < 120) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  return `${(seconds / 60).toFixed(1)} min`;
}

function cacheDemo(c) {
  const { start, grow, rate, turns, shown } = CACHE;
  const context = start + grow * (shown - 1);
  const coldTurn = context / rate;
  const warmTurn = (shown === 1 ? start : grow) / rate;
  let coldTotal = 0;
  for (let t = 1; t <= shown; t++) coldTotal += (start + grow * (t - 1)) / rate;
  const warmTotal = context / rate;
  const max = (start + grow * (turns - 1)) / rate;
  const pct = (s) => `${Math.max(0.6, (s / max) * 100).toFixed(1)}%`;
  const row = (kind, label, each, total) => `
            <div class="cache__row cache__row--${kind}">
              <span class="cache__label">${label}</span>
              <span class="cache__bar"><i data-bar="${kind}" style="width: ${pct(each)}"></i></span>
              <span class="cache__value"><b data-each="${kind}">${duration(each)}</b> ${c.each} · <span data-total="${kind}">${duration(total)}</span> ${c.total}</span>
            </div>`;
  return `<div class="cache" data-cache data-start="${start}" data-grow="${grow}" data-rate="${rate}">
            <div class="cache__head">
              <span class="cache__turn">${c.turn} <b data-turn>${shown}</b></span>
              <span class="cache__ctx"><b data-context>${context.toLocaleString("en-US")}</b> ${c.tokens}</span>
            </div>
            <label class="visually-hidden" for="cache-turn">${c.slider}</label>
            <input class="cache__slider" id="cache-turn" type="range" min="1" max="${turns}" value="${shown}" />
            ${row("cold", c.cold, coldTurn, coldTotal)}
            ${row("warm", c.warm, warmTurn, warmTotal)}
            <p class="cache__assume">${c.assume}</p>
          </div>`;
}

async function render() {
  const c = v2;
  const title = c.hero.title.replace("{mark}", `<span class="mark">${c.hero.mark}${stroke}</span>`);
  const poster = await size("assets/video/promo-poster.webp");
  const tallPoster = await size("assets/video/promo-tall-poster.webp");

  const scenes = [];
  for (const [i, s] of c.work.scenes.entries()) {
    let visual;
    if (s.templates) {
      const pages = await Promise.all(
        s.templates.map(
          async ([id, alt]) =>
            `<li>${await img(`assets/img/shots/template-${id}.webp`, alt, 'loading="lazy" decoding="async"')}</li>`
        )
      );
      visual = `<figure class="scene__pages rise"><ul class="pages">${pages.join("")}</ul><figcaption>${s.caption}</figcaption></figure>`;
    } else {
      const { width, height } = await size(`assets/img/shots/${s.shot}-light.webp`);
      visual = `<div class="frame scene__shot rise" style="--ratio: ${width} / ${height}">${await screen(s.shot, s.alt, { narrow: true })}</div>`;
    }
    scenes.push(`
          <article class="scene${i % 2 ? " scene--flip" : ""}" id="scene-${s.id}" aria-labelledby="scene-${s.id}-title">
            <div class="scene__text rise">
              <span class="mode__tag">${icon(s.icon)}${s.name}</span>
              <h3 id="scene-${s.id}-title">${s.title}</h3>
              <p>${s.text}</p>
            </div>
            ${visual}
          </article>`);
  }

  const ways = [];
  for (const [shot, label, alt] of c.ways.items) {
    const picture =
      shot === "phone"
        ? await img("assets/img/shots/phone-chat-dark.webp", alt, 'loading="lazy" decoding="async"')
        : await screen(shot, alt);
    ways.push(
      `<figure class="way way--${shot} rise"><div class="way__pic">${picture}</div><figcaption>${label}</figcaption></figure>`
    );
  }

  const [corner, ...columns] = ["", ...c.sizes.columns];
  const table = `<table class="sizes">
            <thead><tr><td>${corner}</td>${columns.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
            <tbody>${c.sizes.rows
              .map(
                ([h, ...cells]) =>
                  `<tr><th scope="row">${h}</th>${cells.map((cell, i) => `<td data-col="${esc(columns[i])}">${cell}</td>`).join("")}</tr>`
              )
              .join("")}</tbody>
          </table>`;

  const d = en.download;
  const share = `mailto:?subject=${encodeURIComponent(d.phone.subject)}&body=${encodeURIComponent(pageUrl)}`;

  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base,
      title: c.title,
      description: c.description,
      canonical: pageUrl,
      alternates: [["en", pageUrl]],
      og: { description: c.description, image: `${SITE_URL}assets/img/og.png` }
    })}
    <meta name="robots" content="noindex" />
    <link rel="stylesheet" href="v2.css" />
    <script src="v2.js" defer></script>
  </head>
  <body class="v2">
    <a class="skip" href="#main">${en.nav.skip}</a>
    ${siteHeader({ base, copy: en, other: { lang: "de", href: "../de/" }, links: c.nav.links, download: en.nav.download })}

    <main id="main">
      <section class="hero hero2 grain" aria-labelledby="hero-title">
        <div class="shell">
          <p class="kicker rise">${c.hero.kicker}</p>
          <h1 id="hero-title" class="rise" style="--i: 1">${title}</h1>
          <p class="hero2__lede rise" style="--i: 2">${c.hero.lede}</p>
          <div class="ctas rise" style="--i: 3">
            <a class="btn btn--primary" href="#download" data-hero-download>${icon("download-simple")}<span data-hero-download-label>${c.hero.download}</span></a>
          </div>
          <p class="hero2__terms rise" style="--i: 3">${c.hero.terms}</p>
        </div>
        <figure class="stage2 rise" style="--i: 4">
          <img class="stage__pet" src="${base}assets/img/hand/cup.svg" width="160" height="160" alt="" />
          <div class="tour frame" data-tour data-wide="${base}assets/video/promo.mp4" data-tall="${base}assets/video/promo-tall.mp4">
            <picture>
              <source media="(max-width: 640px)" srcset="${base}assets/video/promo-tall-poster.webp" width="${tallPoster.width}" height="${tallPoster.height}" />
              <img src="${base}assets/video/promo-poster.webp" width="${poster.width}" height="${poster.height}" alt="${esc(en.hero.posterAlt)}" fetchpriority="high" />
            </picture>
            <a class="tour__play" href="${base}assets/video/promo.mp4" data-tour-play><span class="visually-hidden">${en.hero.play}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg></a>
          </div>
          <figcaption>${en.hero.caption}</figcaption>
        </figure>
      </section>

      <section class="say grain" aria-label="Why it matters">
        <p class="say__text rise">${c.why}</p>
      </section>

      <section class="sec band grain" id="cache" aria-labelledby="cache-title">
        <div class="shell narrow">
          <h2 id="cache-title" class="rise">${c.cache.title}</h2>
          <p class="lede rise" style="--i: 1">${c.cache.lede}</p>
          ${cacheDemo(c.cache)}
        </div>
      </section>

      <section class="sec grain" id="work" aria-labelledby="work-title">
        <div class="shell">
          <h2 id="work-title" class="center rise">${c.work.title}</h2>
          <div class="scenes">${scenes.join("")}
          </div>
          <p class="scenes__more rise">${icon("lightning")}${c.work.more}</p>
        </div>
      </section>

      <section class="sec sec--follow grain" id="sizes" aria-labelledby="sizes-title">
        <div class="shell">
          <div class="sec__head">
            <h2 id="sizes-title" class="rise">${c.sizes.title}</h2>
            <p class="lede rise" style="--i: 1">${c.sizes.lede}</p>
          </div>
          <div class="sizes__wrap rise">${table}</div>
          <p class="sizes__fine">${c.sizes.fine}</p>
          <p class="sizes__finds">${c.sizes.finds}</p>
        </div>
      </section>

      <section class="say band grain" aria-labelledby="yours-title">
        <h2 id="yours-title" class="say__text rise">${c.yours.title}</h2>
        <p class="say__sub rise" style="--i: 1">${c.yours.text}</p>
      </section>

      <section class="sec grain" id="ways" aria-labelledby="ways-title">
        <div class="shell">
          <h2 id="ways-title" class="center rise">${c.ways.title}</h2>
          <div class="ways">${ways.join("")}</div>
        </div>
      </section>

      <section class="sec sec--follow grain" id="open" aria-labelledby="open-title">
        <div class="shell narrow center">
          <h2 id="open-title" class="rise">${c.open.title}</h2>
          <p class="lede rise" style="--i: 1">${c.open.text}</p>
          <div class="ctas rise" style="--i: 2"><a class="btn btn--plain" href="https://github.com/${REPO}">${c.open.repo}${icon("arrow-right")}</a></div>
        </div>
      </section>

      <section class="sec sec--follow grain" aria-labelledby="download-title">
        <div class="shell">
          <div class="download rise" id="download" data-repo="${REPO}" data-labels="${esc(JSON.stringify(d.js))}">
            <h2 id="download-title">${d.title}</h2>
            <p class="download__lede">${d.lede}</p>
            <a class="btn btn--primary" data-download-primary href="https://github.com/${REPO}/releases">${icon("download-simple")}<span data-download-primary-label>${d.allReleases}</span></a>
            <p class="download__status" data-download-status>${d.pending}</p>
            <p class="download__phone">${d.phone.text} <a href="${share}" data-share data-share-url="${pageUrl}" data-share-title="${esc(d.phone.subject)}">${d.phone.share}</a></p>
            <img class="download__cup" src="${base}assets/img/hand/app-icon.svg" width="230" height="230" alt="" loading="lazy" decoding="async" />
            <ul class="platforms">
              ${d.platforms
                .map(
                  (p) =>
                    `<li data-platform="${p.id}" id="get-${p.id}">${icon(p.icon, "os")}<h3>${p.name}</h3><p>${p.needs}</p><div class="links" data-links><span>${p.soon}</span></div><span class="platforms__here">${d.here}</span></li>`
                )
                .join("\n              ")}
            </ul>
            <p class="download__source">${d.source.replace("{repo}", `https://github.com/${REPO}`)}</p>
          </div>
        </div>
      </section>

      <section class="sec sec--follow grain" id="faq" aria-labelledby="faq-title">
        <div class="shell narrow">
          <h2 id="faq-title" class="rise">${c.faq.title}</h2>
          <div class="faq">
            ${c.faq.items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("\n            ")}
          </div>
        </div>
      </section>
    </main>

    <div class="bar" data-sticky hidden inert>
      <img src="${base}assets/img/hand/app-icon.svg" width="28" height="28" alt="" />
      <span class="bar__name">${c.bar.name}</span>
      <span class="bar__note">${c.bar.note}</span>
      <a class="btn btn--primary" href="#download">${c.bar.download}</a>
    </div>

    ${siteFooter({
      base,
      copy: en.footer,
      product: c.nav.links.concat([["#download", en.nav.download]]),
      legalLinks: legalFooterLinks("en", base)
    })}
  </body>
</html>
`;
}

const file = join(root, "v2/index.html");
mkdirSync(dirname(file), { recursive: true });
const options = (await prettier.resolveConfig(file)) ?? {};
writeFileSync(file, await prettier.format(await render(), { ...options, filepath: file }));
console.log("wrote v2/index.html");
