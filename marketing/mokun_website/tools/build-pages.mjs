// Writes the landing page (index.html), the not-found page (404.html), the roadmap (roadmap.html,
// tools/roadmap-page.mjs) and the unlinked guides for the store reviewers (app-review.html for Apple, play-review.html for Google) from the copy in tools/copy/ (English only for now).
// One idea per screen; the written page is plain static HTML.
//   node marketing/mokun_website/tools/build-pages.mjs
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import sharp from "sharp";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/en.mjs";
import appReview from "./copy/app-review.mjs";
import playReview from "./copy/play-review.mjs";
import { EXTENSION_STORE_URL, SITE_URL, REPO, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter, tourVideo } from "./page-chrome.mjs";
import { renderRoadmap } from "./roadmap-page.mjs";
import { structuredData } from "./structured-data.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = "";
const pageUrl = SITE_URL;

/** Signal, Wi-Fi and battery for the drawn iPhone's status bar. */
const STATUS_ICONS = `<svg class="iphone__icons" viewBox="0 0 66 12" fill="currentColor"><rect x="0" y="8" width="3.2" height="4" rx="0.8" /><rect x="4.6" y="6" width="3.2" height="6" rx="0.8" /><rect x="9.2" y="3.6" width="3.2" height="8.4" rx="0.8" /><rect x="13.8" y="1" width="3.2" height="11" rx="0.8" /><path d="M29 2.2c2.9 0 5.5 1.1 7.5 3l-1.5 1.6a8.6 8.6 0 0 0-12 0l-1.5-1.6c2-1.9 4.6-3 7.5-3Zm0 4c1.8 0 3.4.7 4.6 1.9l-1.6 1.6a4.2 4.2 0 0 0-6 0l-1.6-1.6A6.4 6.4 0 0 1 29 6.2Zm0 4 1.7 1.8L29 13.7 27.3 12Z" /><rect x="42.5" y="1.5" width="20" height="9" rx="2.6" fill="none" stroke="currentColor" stroke-opacity="0.45" /><rect x="44.5" y="3.5" width="16" height="5" rx="1.3" /><rect x="63.6" y="4.4" width="1.7" height="3.2" rx="0.8" fill-opacity="0.45" /></svg>`;

/**
 * A logo printed through a CSS mask in the current colour. The url() goes on the element itself:
 * inside a custom property it would resolve against the stylesheet, not the page.
 */
const maskOf = (url) => `-webkit-mask-image: url(${url}); mask-image: url(${url})`;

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

async function render() {
  const c = en;
  const title = c.hero.title
    .replace("{mark}", `<span class="mark">${c.hero.mark}${stroke}</span>`)
    .split("<br />")
    .map((line) => `<span class="line">${line}</span>`)
    .join(" ");

  // One set of names, printed twice so the belt can loop; the copy is hidden from readers.
  const worksItems = c.works.items
    .map(
      ([name, logo]) =>
        `<li>${logo ? `<i class="logo" style="${maskOf(`${base}assets/img/providers/${logo}.svg`)}"></i>` : ""}${name}</li>`
    )
    .join("");

  const tabs = c.modes.tabs
    .map(
      (t, i) =>
        `<button type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${icon(t.icon)}${t.name}</button>`
    )
    .join("");
  const panels = [];
  for (const [i, t] of c.modes.tabs.entries()) {
    let visual;
    if (t.templates) {
      const pages = await Promise.all(
        t.templates.map(
          async ([id, alt]) =>
            `<li>${await img(`assets/img/shots/template-${id}.webp`, alt, 'loading="lazy" decoding="async"')}</li>`
        )
      );
      visual = `<ul class="pages pages--wall">${pages.join("")}</ul>`;
    } else {
      const { width, height } = await size(`assets/img/shots/${t.shot}-light.webp`);
      visual = `<div class="frame panel__shot" style="--ratio: ${width} / ${height}">${await screen(t.shot, t.alt, { narrow: true })}</div>`;
    }
    panels.push(`
            <div class="panel" id="panel-${t.id}" role="tabpanel" aria-labelledby="tab-${t.id}"${i === 0 ? "" : " hidden"}>
              <p class="panel__line">${t.line}</p>
              ${visual}
            </div>`);
  }

  const term = c.terminal;
  const termSize = await size(`assets/img/shots/${term.shot}-light.webp`);
  const terminal = `<div class="frame panel__shot rise" style="--i: 2; --ratio: ${termSize.width} / ${termSize.height}">${await screen(term.shot, term.alt, { narrow: true })}</div>`;

  const tuned = c.tuned.items
    .map(
      ([ic, h, p], i) =>
        `<li class="tile rise" style="--i: ${i}"><span class="tile__icon">${icon(ic)}</span><h3>${h}</h3><p>${p}</p></li>`
    )
    .join("");

  const big = c.features.big;
  const bigShot = await screen(big.shot, big.alt, { narrow: true });
  const features = c.features.items
    .map(
      ([ic, h, p], i) =>
        `<li class="feat rise" style="--i: ${i % 3}"><span class="tile__icon">${icon(ic)}</span><h3>${h}</h3><p>${p}</p></li>`
    )
    .join("");

  const ways = [];
  for (const [shot, label, alt, soon] of c.ways.items) {
    const picture = await screen(shot, alt);
    // The phone screen sits in a drawn iPhone, with the status bar the capture leaves out.
    const frame =
      shot === "phone-chat"
        ? `<div class="iphone__box"><div class="iphone"><div class="iphone__screen"><div class="iphone__status" aria-hidden="true"><span>9:41</span><i class="iphone__island"></i>${STATUS_ICONS}</div>${picture}</div></div></div>`
        : `<div class="way__pic">${picture}</div>`;
    ways.push(
      `<figure class="way way--${shot} rise">${frame}<figcaption>${label}${soon ? ` <span class="soon">${c.ways.soon}</span>` : ""}</figcaption></figure>`
    );
  }

  const g = c.get;
  const phone = c.get.phone;
  const share = `mailto:?subject=${encodeURIComponent(phone.subject)}&body=${encodeURIComponent(pageUrl)}`;

  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base,
      title: c.title,
      description: c.description,
      canonical: pageUrl,
      alternates: [
        ["en", pageUrl],
        ["x-default", pageUrl]
      ],
      og: { description: c.ogDescription, image: `${SITE_URL}assets/img/og.png`, imageAlt: c.title }
    })}
    ${structuredData({
      lang: "en",
      url: pageUrl,
      description: c.description,
      features: [
        ...c.tuned.items.map(([, h]) => h),
        c.features.big.name,
        ...c.features.items.map(([, h]) => h)
      ],
      faq: c.faq.items
    })}
    <link rel="preload" href="${base}assets/video/promo-poster.webp" as="image" media="(min-width: 641px)" />
    <link rel="preload" href="${base}assets/video/promo-tall-poster.webp" as="image" media="(max-width: 640px)" />
  </head>
  <body>
    <a class="skip" href="#main">${c.nav.skip}</a>
    ${siteHeader({ base, copy: c, links: c.nav.links, download: c.nav.download })}

    <main id="main">
      <section class="hero hero2 grain" aria-labelledby="hero-title">
        <div class="shell">
          <p class="kicker rise">${c.hero.kicker}</p>
          <h1 id="hero-title" class="rise" style="--i: 1">${title}</h1>
          <p class="hero2__lede rise" style="--i: 2">${c.hero.lede}</p>
          <div class="ctas rise" style="--i: 3">
            <a class="btn btn--primary" href="#download" data-hero-download>${icon("download-simple")}<span data-hero-download-label>${c.hero.download}</span></a>
            <a class="btn btn--plain" href="https://github.com/${REPO}">${c.hero.github}${icon("arrow-right")}</a>
          </div>
          <p class="hero2__terms rise" style="--i: 3">${c.hero.terms}</p>
        </div>
        <figure class="stage2 rise" style="--i: 4">
          <img class="stage__pet" src="${base}assets/img/hand/cup.svg" width="160" height="160" alt="" />
          ${tourVideo(base, c.hero.video)}
          <figcaption>${c.hero.caption}</figcaption>
        </figure>
      </section>

      <section class="works" aria-label="${esc(c.works.label)}">
        <span class="works__label">${c.works.label}</span>
        <div class="works__belt">
          <ul class="works__track">${worksItems}</ul>
          <ul class="works__track" aria-hidden="true">${worksItems}</ul>
        </div>
      </section>

      <section class="sec grain" id="modes" aria-labelledby="modes-title">
        <div class="shell">
          <h2 id="modes-title" class="center rise">${c.modes.title}</h2>
          <div class="switch rise" role="tablist" aria-label="${esc(c.modes.label)}">${tabs}</div>
          <div class="panels">${panels.join("")}
          </div>
        </div>
      </section>

      <section class="sec sec--follow grain" id="terminal" aria-labelledby="terminal-title">
        <div class="shell">
          <div class="sec__head center-head">
            <h2 id="terminal-title" class="rise">${term.title}</h2>
            <p class="lede rise" style="--i: 1">${term.lede}</p>
          </div>
          ${terminal}
        </div>
      </section>

      <section class="sec grain" id="tuned" aria-labelledby="tuned-title">
        <div class="shell">
          <div class="sec__head center-head">
            <span class="badge rise">${icon("seal-check")}Qwen 3.6 · Gemma 4</span>
            <h2 id="tuned-title" class="rise">${c.tuned.title}</h2>
            <p class="lede rise" style="--i: 1">${c.tuned.lede}</p>
          </div>
          <ul class="tiles">${tuned}</ul>
        </div>
      </section>

      <section class="sec sec--follow grain" id="features" aria-labelledby="features-title">
        <div class="shell">
          <h2 id="features-title" class="center rise">${c.features.title}</h2>
          <div class="bento">
            <article class="bento__big rise">
              <div class="bento__text">
                <span class="tile__icon">${icon(big.icon)}</span>
                <h3>${big.name}</h3>
                <p>${big.text}</p>
              </div>
              <div class="bento__shot">${bigShot}</div>
            </article>
            <ul class="feats">${features}</ul>
          </div>
        </div>
      </section>

      <section class="say band grain" aria-labelledby="yours-title">
        <span class="say__icon rise">${icon("shield-check")}</span>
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
          <div class="maker rise" style="--i: 2">
            <img src="${base}assets/img/hand/cup.svg" width="56" height="56" alt="" loading="lazy" decoding="async" />
            ${c.open.maker.map((p) => `<p>${p}</p>`).join("\n            ")}
          </div>
          <div class="ctas rise" style="--i: 3"><a class="btn btn--plain" href="https://github.com/${REPO}">${c.open.repo}${icon("arrow-right")}</a></div>
        </div>
      </section>

      <section class="sec sec--follow grain" aria-labelledby="download-title">
        <div class="shell">
          <div class="getmokun" id="download" data-releases="https://github.com/${REPO}/releases/latest">
            <img class="getmokun__cup" src="${base}assets/img/hand/app-icon.svg" width="120" height="120" alt="" loading="lazy" decoding="async" />
            <h2 id="download-title">${g.title}</h2>
            <p class="getmokun__lede">${g.lede}</p>
            <p class="download__phone">${phone.text} <a href="${share}" data-share data-share-url="${pageUrl}" data-share-title="${esc(phone.subject)}">${phone.share}</a></p>
            <ul class="getmokun__desktop">
              ${g.desktop
                .map(
                  (p) =>
                    `<li class="dlcard" data-platform="${p.id}"><span class="dlcard__here">${g.here}</span><span class="dlcard__icon">${icon(p.icon)}</span><h3>${p.name}</h3><p>${p.needs}</p><div class="dlcard__links${p.packages ? " dlcard__links--packages" : ""}">${p.links
                      .map(([label, asset], i) =>
                        p.packages
                          ? `<a class="dlcard__pkg" href="https://github.com/${REPO}/releases/latest" data-asset="${asset}">${icon("download-simple")}${label}</a>`
                          : `<a class="${i === 0 ? "btn btn--primary" : "dlcard__alt"}" href="https://github.com/${REPO}/releases/latest" data-asset="${asset}">${i === 0 ? icon("download-simple") : ""}${label}</a>`
                      )
                      .join("")}</div></li>`
                )
                .join("\n              ")}
            </ul>
            <p class="getmokun__row">${icon(g.extension.icon)}<span>${g.extension.text}</span><a class="dlcard__pkg" href="${EXTENSION_STORE_URL}">${g.extension.link}</a></p>
            <p class="getmokun__row getmokun__row--soon">${icon(g.later.icon)}<span>${g.later.text}</span><span class="soon">${g.soon}</span></p>
            <p class="getmokun__source"><a href="https://github.com/${REPO}/releases">${g.all}</a> · ${g.source.replace("{repo}", `https://github.com/${REPO}`)}</p>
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

    ${siteFooter({
      base,
      copy: c.footer,
      legalLinks: legalFooterLinks("en", base)
    })}
  </body>
</html>
`;
}

/**
 * The page GitHub Pages serves for any missing path. It can be shown at any depth, so every link
 * and asset starts at the site root ("/") instead of being relative.
 */
function renderNotFound() {
  const c = en;
  const n = c.notFound;
  const root = "/";
  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base: root,
      title: n.title,
      description: c.description,
      canonical: `${SITE_URL}404.html`,
      alternates: [],
      robots: "noindex"
    })}
  </head>
  <body class="page--plain">
    <a class="skip" href="#main">${c.nav.skip}</a>
    ${siteHeader({ base: root, copy: c, links: c.nav.links, download: c.nav.download, home: root })}

    <main id="main" class="notfound grain">
      <img class="notfound__cup" src="${root}assets/img/hand/cup.svg" width="200" height="200" alt="" />
      <p class="notfound__code">404</p>
      <h1>${n.heading}</h1>
      <p class="notfound__text">${n.text}</p>
      <div class="ctas">
        <a class="btn btn--primary" href="${root}">${n.home}</a>
        <a class="btn btn--plain" href="${root}#download">${n.download}</a>
      </div>
    </main>

    ${siteFooter({
      base: root,
      copy: c.footer,
      legalLinks: legalFooterLinks("en", root),
      home: root
    })}
  </body>
</html>
`;
}

/**
 * A guide for a store's reviewers (copy/app-review.mjs, copy/play-review.mjs): a plain page in the legal pages'
 * layout, linked from nowhere on the site and kept out of search engines.
 */
function renderReviewGuide(name, r) {
  const c = en;
  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base,
      title: r.title,
      description: r.description,
      canonical: `${SITE_URL}${name}`,
      alternates: [],
      robots: "noindex, nofollow"
    })}
  </head>
  <body class="page--plain">
    <a class="skip" href="#main">${c.nav.skip}</a>
    ${siteHeader({ base, copy: c, links: c.nav.links, download: c.nav.download, home: "./" })}

    <main id="main" class="shell legal">
      <article>
        <h1>${r.heading}</h1>
        <p class="legal__stand">${r.stand}</p>
${r.body}
      </article>
    </main>

    ${siteFooter({
      base,
      copy: c.footer,
      legalLinks: legalFooterLinks("en", base),
      home: "./"
    })}
  </body>
</html>
`;
}

for (const [name, page] of [
  ["index.html", render],
  ["404.html", renderNotFound],
  ["roadmap.html", renderRoadmap],
  ["app-review.html", (name) => renderReviewGuide(name, appReview)],
  ["play-review.html", (name) => renderReviewGuide(name, playReview)]
]) {
  const file = join(root, name);
  mkdirSync(dirname(file), { recursive: true });
  const options = (await prettier.resolveConfig(file)) ?? {};
  writeFileSync(file, await prettier.format(await page(name), { ...options, filepath: file }));
  console.log(`wrote ${name}`);
}
