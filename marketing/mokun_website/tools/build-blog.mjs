// Writes the blog once its first post is published: blog/index.html, one page per published post
// in tools/blog/posts/*.md, the release notes (blog/releases.html: docs/releases/<version>.md of
// every release published on GitHub, read with the GitHub CLI `gh`), the Atom feed (blog/feed.xml), the blog lines of
// sitemap.xml and llms.txt. While every post is a draft none of that exists on the site.
//   node marketing/mokun_website/tools/build-blog.mjs
// Every build also writes a preview of the whole blog, drafts included, to tools/blog/preview/
// (never published, git-ignored): http://localhost:8091/tools/blog/preview/ with tools/serve.py.
// Publishing a post: replace `draft: true` with `date: YYYY-MM-DD`, build again.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import * as prettier from "prettier";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import en from "./copy/en.mjs";
import words from "./copy/blog.mjs";
import { REPO, SITE_URL, legalFooterLinks } from "./legal-pages.mjs";
import { siteHead, siteHeader, siteFooter } from "./page-chrome.mjs";
import { renderMarkdown } from "./blog/markdown.mjs";
import { BLOG_URL, loadPosts } from "./blog/posts.mjs";

const site = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(site, "..", "..");
/** Who stands behind the site; also the author of a post that names none. */
const AUTHOR = "Mokun";

/** Where a set of pages goes: the live blog, or the preview with every draft. */
const LIVE = { dir: join(site, "blog"), base: "../", preview: false };
const PREVIEW = { dir: join(site, "tools", "blog", "preview"), base: "../../../", preview: true };

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const longDate = (iso) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${iso}T00:00:00Z`));

/**
 * Tag → publish day (UTC) of every release published on GitHub. A draft, a pre-release or a tag
 * without a release stays off the page, so the page lists exactly what can be downloaded.
 */
function publishedReleases() {
  let out;
  try {
    out = execFileSync(
      "gh",
      [
        "release",
        "list",
        "--repo",
        REPO,
        "--limit",
        "1000",
        "--exclude-drafts",
        "--exclude-pre-releases",
        "--json",
        "tagName,publishedAt"
      ],
      { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
  } catch (error) {
    throw new Error(
      `The release notes need the published releases from GitHub: install the GitHub CLI and run \`gh auth login\`.\n${error.stderr ?? error.message}`
    );
  }
  return new Map(JSON.parse(out).map((r) => [r.tagName, r.publishedAt.slice(0, 10)]));
}

/** docs/releases/<version>.md of every published release, newest first. */
function loadReleases() {
  const dir = join(repoRoot, "docs", "releases");
  const published = publishedReleases();
  const byVersion = (a, b) => b.version.localeCompare(a.version, "en", { numeric: true });
  return readdirSync(dir)
    .map((name) => /^(\d+\.\d+\.\d+)\.md$/.exec(name)?.[1])
    .filter((version) => version && published.has(`v${version}`))
    .map((version) => ({
      version,
      date: published.get(`v${version}`),
      body: readFileSync(join(dir, `${version}.md`), "utf8")
    }))
    .sort(byVersion);
}

/** Head, header and footer of a blog page; every preview page stays out of search engines. */
function page(
  target,
  { title, description, canonical, robots, head = "", main, type = "website" }
) {
  const { base } = target;
  if (target.preview) robots = "noindex, nofollow";
  return `<!doctype html>
<html lang="en">
  <head>
    ${siteHead({
      base,
      title,
      description,
      canonical,
      alternates: [],
      og: { description, image: `${SITE_URL}assets/img/og.png`, type },
      ...(robots ? { robots } : {})
    })}
    <link rel="alternate" type="application/atom+xml" title="${esc(words.feed.title)}" href="${BLOG_URL}feed.xml" />
    ${head}
  </head>
  <body class="page--plain">
    <a class="skip" href="#main">${en.nav.skip}</a>
    ${siteHeader({ base, copy: en, links: en.nav.links, download: en.nav.download, home: base })}

    <main id="main" class="shell post">
${main}
    </main>

    ${siteFooter({
      base,
      copy: en.footer,
      legalLinks: legalFooterLinks("en", base),
      home: base
    })}
  </body>
</html>
`;
}

/** The post as schema.org data; `<` is escaped so no front-matter value can close the script. */
function postLd(post) {
  const data = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    url: post.url,
    image: `${SITE_URL}assets/img/og.png`,
    author: post.author
      ? { "@type": "Person", name: post.author }
      : { "@type": "Organization", name: AUTHOR, url: SITE_URL },
    publisher: { "@type": "Organization", name: AUTHOR, url: SITE_URL }
  });
  return data.replace(/</g, "\\u003c");
}

function renderPost(target, post) {
  const w = words.post;
  const stamp = post.draft
    ? w.draft
    : `<time datetime="${post.date}">${longDate(post.date)}</time>`;
  return page(target, {
    title: `${post.title} — Mokun`,
    description: post.description,
    canonical: post.url,
    type: "article",
    head: post.draft ? "" : `<script type="application/ld+json">${postLd(post)}</script>`,
    main: `      <article class="post__article">
        <p class="post__meta"><a href="./">${w.back}</a> · ${stamp}${post.author ? ` · ${esc(post.author)}` : ""} · ${w.minutes(post.minutes)}</p>
        <h1>${esc(post.title)}</h1>
        <p class="post__lede">${esc(post.description)}</p>
${renderMarkdown(post.body)}
        <aside class="post__end">
          <h2>${w.endTitle}</h2>
          <p>${w.endText}</p>
          <p class="post__links"><a class="btn btn--primary" href="${target.base}#download">${w.endLink}</a>${
            post.source
              ? ` <a class="btn btn--plain" href="https://github.com/${REPO}/blob/main/${post.source}">${w.source}</a>`
              : ""
          }</p>
        </aside>
      </article>`
  });
}

function renderIndex(target, posts, releases) {
  const w = words.index;
  const latest = releases[0];
  const list = posts.length
    ? `<ol class="post-list">
${posts
  .map(
    (post) => `          <li>
            ${post.draft ? `<span>${words.post.draft}</span>` : `<time datetime="${post.date}">${longDate(post.date)}</time>`}
            <h2><a href="${post.slug}.html">${esc(post.title)}</a></h2>
            <p>${esc(post.description)}</p>
          </li>`
  )
  .join("\n")}
        </ol>`
    : "";
  return page(target, {
    title: w.title,
    description: w.description,
    canonical: BLOG_URL,
    main: `      <header class="post__head">
        <h1>${w.heading}</h1>
        <p class="post__lede">${w.lede}</p>
      </header>
      ${list}
      ${
        latest
          ? `<a class="release-card" href="releases.html">
        <span class="release-card__title">${words.releases.heading}</span>
        <span class="release-card__latest">${words.releases.latest(latest.version)}</span>
      </a>`
          : ""
      }`
  });
}

function renderReleases(target, releases) {
  const w = words.releases;
  return page(target, {
    title: w.title,
    description: w.description,
    canonical: `${BLOG_URL}releases.html`,
    main: `      <article class="post__article releases">
        <p class="post__meta"><a href="./">${words.post.back}</a></p>
        <h1>${w.heading}</h1>
${releases
  .map(
    (r) => `        <section class="release" id="v${r.version.replace(/\./g, "-")}">
          <h2>${r.version}</h2>
          <p class="post__meta"><time datetime="${r.date}">${longDate(r.date)}</time> · <a href="https://github.com/${REPO}/releases/tag/v${r.version}">${w.download}</a></p>
${renderMarkdown(r.body, { headingOffset: 1 })}
        </section>`
  )
  .join("\n")}
      </article>`
  });
}

function renderFeed(posts, releases) {
  const updated = posts[0]?.date ?? releases[0]?.date ?? new Date().toISOString().slice(0, 10);
  const entries = posts
    .map(
      (post) => `  <entry>
    <title>${esc(post.title)}</title>
    <link href="${post.url}" />
    <id>${post.url}</id>
    <updated>${post.date}T00:00:00Z</updated>
    <summary>${esc(post.description)}</summary>${
      post.author ? `\n    <author><name>${esc(post.author)}</name></author>` : ""
    }
    <content type="html">${esc(renderMarkdown(post.body))}</content>
  </entry>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(words.feed.title)}</title>
  <subtitle>${esc(words.feed.subtitle)}</subtitle>
  <link href="${BLOG_URL}" />
  <link rel="self" href="${BLOG_URL}feed.xml" />
  <id>${BLOG_URL}</id>
  <updated>${updated}T00:00:00Z</updated>
  <author><name>${AUTHOR}</name></author>
${entries}
</feed>
`;
}

const SITEMAP_START = "  <!-- blog: written by tools/build-blog.mjs -->";
const SITEMAP_END = "  <!-- /blog -->";
const LLMS_LINES = [`- [Blog](${BLOG_URL})`, `- [Release notes](${BLOG_URL}releases.html)`];
const LLMS_AFTER = "- [Downloads](https://github.com/mokun-app/mokun/releases/latest)";

/** The blog lines of sitemap.xml: written between the markers while live, removed otherwise. */
function updateSitemap(posts, releases) {
  const file = join(site, "sitemap.xml");
  const pattern = new RegExp(
    `\\n${SITEMAP_START.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[\\s\\S]*?${SITEMAP_END}`
  );
  const text = readFileSync(file, "utf8").replace(pattern, "");
  if (!posts.length) return writeFileSync(file, text);
  const urls = [
    `  <url><loc>${BLOG_URL}</loc><lastmod>${posts[0].date}</lastmod></url>`,
    `  <url><loc>${BLOG_URL}releases.html</loc>${releases[0] ? `<lastmod>${releases[0].date}</lastmod>` : ""}</url>`,
    ...posts.map((post) => `  <url><loc>${post.url}</loc><lastmod>${post.date}</lastmod></url>`)
  ];
  writeFileSync(
    file,
    text.replace("</urlset>", `${[SITEMAP_START, ...urls, SITEMAP_END].join("\n")}\n</urlset>`)
  );
}

/** The blog's links in llms.txt, under the downloads link, while live. */
function updateLlms(live) {
  const file = join(site, "llms.txt");
  const lines = readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => !LLMS_LINES.includes(line));
  if (live) lines.splice(lines.indexOf(LLMS_AFTER) + 1, 0, ...LLMS_LINES);
  writeFileSync(file, lines.join("\n"));
}

async function write(target, name, text) {
  const file = join(target.dir, name);
  const options = (await prettier.resolveConfig(file)) ?? {};
  const out = name.endsWith(".xml")
    ? text
    : await prettier.format(text, { ...options, filepath: file });
  writeFileSync(file, out);
}

/** One set of blog pages into `target.dir`, which starts empty. */
async function writeBlog(target, posts, releases) {
  rmSync(target.dir, { recursive: true, force: true });
  mkdirSync(target.dir, { recursive: true });
  await write(target, "index.html", renderIndex(target, posts, releases));
  await write(target, "releases.html", renderReleases(target, releases));
  for (const post of posts) await write(target, `${post.slug}.html`, renderPost(target, post));
}

const posts = loadPosts();
const published = posts.filter((post) => !post.draft);
const releases = loadReleases();

await writeBlog(PREVIEW, posts, releases);
console.log(
  `preview: tools/blog/preview/ (${posts.length} posts, ${posts.length - published.length} drafts)`
);
if (published.length) {
  await writeBlog(LIVE, published, releases);
  await write(LIVE, "feed.xml", renderFeed(published, releases));
  console.log(`live: blog/ (${published.length} posts)`);
} else {
  rmSync(LIVE.dir, { recursive: true, force: true });
  console.log("live: none — every post is a draft, so the site has no blog");
}
updateSitemap(published, releases);
updateLlms(published.length > 0);
