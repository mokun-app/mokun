// The blog's posts: Markdown files in tools/blog/posts/ with front matter. Read by build-blog.mjs
// and by the landing copy (copy/en.mjs), which links the blog only once a post is published.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "../legal-pages.mjs";
import { parseFrontMatter } from "./markdown.mjs";

const postsDir = join(dirname(fileURLToPath(import.meta.url)), "posts");
export const BLOG_URL = `${SITE_URL}blog/`;
/** Words a reader gets through in a minute, for the "min read" line. @provenance prior */
const WORDS_PER_MINUTE = 230;

/** Words of a text in any script (ICU word boundaries). */
const wordCount = (text) =>
  [...new Intl.Segmenter("en", { granularity: "word" }).segment(text)].filter(
    (part) => part.isWordLike
  ).length;

/** Every post, drafts included; published ones newest first, drafts after them. */
export function loadPosts() {
  return readdirSync(postsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => {
      const { meta, body } = parseFrontMatter(readFileSync(join(postsDir, name), "utf8"));
      const slug = name.replace(/\.md$/, "");
      for (const key of ["title", "description"]) {
        if (!meta[key]) throw new Error(`${name}: front matter needs ${key}`);
      }
      if (!meta.draft && !/^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? "")) {
        throw new Error(`${name}: a published post needs date: YYYY-MM-DD`);
      }
      return {
        slug,
        ...meta,
        draft: meta.draft === true,
        author: typeof meta.author === "string" && meta.author ? meta.author : null,
        body,
        minutes: Math.max(1, Math.round(wordCount(body) / WORDS_PER_MINUTE)),
        url: `${BLOG_URL}${slug}.html`
      };
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** The blog is on the site from its first published post on; until then nothing of it is. */
export function blogIsLive() {
  return loadPosts().some((post) => !post.draft);
}
