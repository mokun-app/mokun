// The roadmap page (roadmap.html at the site root, linked from the header): what is being built,
// then what is planned. Its words are in copy/roadmap.mjs; build-pages.mjs writes it.
import { blogIsLive } from "./blog/posts.mjs";
import en from "./copy/en.mjs";
import roadmap from "./copy/roadmap.mjs";
import { REPO, SITE_URL, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter } from "./page-chrome.mjs";

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const card = (item) => `            <li class="roadmap__item">
              <h3>${esc(item.title)}</h3>
              <p>${esc(item.text)}</p>
            </li>`;

const group = (g) => `        <section class="roadmap__group">
          <h2>${g.heading}</h2>
          <ol class="roadmap__list">
${g.items.map(card).join("\n")}
          </ol>
        </section>`;

export function renderRoadmap() {
  const c = en;
  const r = roadmap;
  const base = "";
  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base,
      title: r.title,
      description: r.description,
      canonical: `${SITE_URL}roadmap.html`,
      alternates: [],
      og: { description: r.description, image: `${SITE_URL}assets/img/og.png` }
    })}
  </head>
  <body class="page--plain">
    <a class="skip" href="#main">${c.nav.skip}</a>
    ${siteHeader({ base, copy: c, links: c.nav.links, download: c.nav.download, home: "./" })}

    <main id="main" class="shell post roadmap">
      <header class="post__head">
        <h1>${r.heading}</h1>
        <p class="post__lede">${r.lede}</p>
      </header>
${r.groups.map(group).join("\n")}
      <aside class="post__end">
        <h2>${r.end.title}</h2>
        <p>${r.end.text}</p>
        <p class="post__links"><a class="btn btn--primary" href="https://github.com/${REPO}/issues">${r.end.link}</a>${
          blogIsLive()
            ? ` <a class="btn btn--plain" href="blog/releases.html">${r.end.releases}</a>`
            : ""
        }</p>
      </aside>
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
