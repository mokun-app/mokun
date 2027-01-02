#!/usr/bin/env node
// App-help generator: the user manual (`docs/GUI-Guide.md`), the feature catalog
// (`docs/Features.md`) and `contracts/settings-panes.json` in, the topic files and the
// generated regions of the built-in `mokun-help` skill out
// (`packages/runtime/src/app-help/mokun-help/`). The docs stay the one source; the skill
// ships a copy because `docs/` is not part of the app.
// Run `npm run app-help:generate` after editing those docs or the contract;
// `scripts/app-help.inventory.test.mjs` fails on stale output.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as prettier from "prettier";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SKILL_DIR = "packages/runtime/src/app-help/mokun-help";
const TOPICS_DIR = "topics";

/** The manual pages a topic is cut from, with the prefix its file names carry. */
export const SOURCES = [
  { file: "docs/GUI-Guide.md", prefix: "guide" },
  { file: "docs/Features.md", prefix: "features" }
];

/** Sections that only point at other documents: nothing to answer from. */
const SKIPPED_HEADINGS = new Set(["Related", "Related docs"]);

/** `do-this-thing` from a heading; ASCII words only (the manual is English). */
export function slugOf(heading) {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Relative links point into the repo, which the app does not ship: keep the
 * text, drop the target. Web links stay.
 */
export function dropRelativeLinks(markdown) {
  return markdown.replace(/(?<!!)\[([^\]]+)\]\((?!https?:|mailto:)[^)]*\)/g, "$1");
}

/**
 * The `## ` sections of a manual page, each with the `### ` headings it holds.
 * Text before the first section becomes the `about` section under the page title.
 * Fenced code blocks are copied whole: a `##` inside one is not a heading.
 */
export function splitSections(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const sections = [];
  let title = "";
  let current = { heading: "", lines: [] };
  let fenced = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const h1 = !fenced && /^# (.+)$/.exec(line);
    const h2 = !fenced && /^## (.+)$/.exec(line);
    if (h1 && !title) {
      title = h1[1].trim();
      continue;
    }
    if (h2) {
      sections.push(current);
      current = { heading: h2[1].trim(), lines: [] };
      continue;
    }
    // A rule between sections goes; inside an example `---` is part of the file shown.
    current.lines.push(!fenced && /^\s*---\s*$/.test(line) ? "" : line);
  }
  sections.push(current);
  return sections
    .map((section) => ({
      heading: section.heading || `About the ${title || "manual"}`,
      body: section.lines.join("\n").trim(),
      subheadings: section.lines
        .filter((line) => /^### /.test(line))
        .map((line) => line.slice(4).trim())
    }))
    .filter((section) => section.body && !SKIPPED_HEADINGS.has(section.heading));
}

/** Topic records for every source page: unique file names, in manual order. */
export function topicsOf(sources) {
  const topics = [];
  const used = new Set();
  for (const { prefix, markdown } of sources) {
    for (const section of splitSections(markdown)) {
      let name = `${prefix}-${slugOf(section.heading)}`;
      for (let n = 2; used.has(name); n += 1) name = `${prefix}-${slugOf(section.heading)}-${n}`;
      used.add(name);
      topics.push({
        file: `${TOPICS_DIR}/${name}.md`,
        heading: section.heading,
        subheadings: section.subheadings,
        text: `# ${section.heading}\n\n${dropRelativeLinks(section.body)}\n`
      });
    }
  }
  return topics;
}

export function renderPaneList(contract) {
  return contract.panes
    .map((pane) => `- ${pane.title}: \`${contract.link.replace("<id>", pane.id)}\``)
    .join("\n");
}

export function renderTopicIndex(topics) {
  return topics
    .map((topic) => {
      const holds = topic.subheadings.length > 0 ? ` (${topic.subheadings.join("; ")})` : "";
      return `- \`${topic.file}\` — ${topic.heading}${holds}`;
    })
    .join("\n");
}

/** `text` with the lines between `<!-- generated: name -->` and `<!-- /generated -->` set to `content`. */
export function replaceRegion(text, name, content) {
  const open = `<!-- generated: ${name} -->`;
  const start = text.indexOf(open);
  const end = start < 0 ? -1 : text.indexOf("<!-- /generated -->", start);
  if (start < 0 || end < 0) throw new Error(`SKILL.md has no "${name}" region`);
  return `${text.slice(0, start + open.length)}\n\n${content}\n\n${text.slice(end)}`;
}

async function formatted(file, text) {
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...options, filepath: file });
}

/** Every generated file of the skill, by path relative to the repo root, formatted. */
export async function renderAppHelp(root = REPO_ROOT) {
  const read = (file) => readFileSync(path.join(root, file), "utf8");
  const topics = topicsOf(SOURCES.map(({ file, prefix }) => ({ prefix, markdown: read(file) })));
  const contract = JSON.parse(read("contracts/settings-panes.json"));
  const skillFile = `${SKILL_DIR}/SKILL.md`;
  let skill = read(skillFile);
  skill = replaceRegion(skill, "settings-panes", renderPaneList(contract));
  skill = replaceRegion(skill, "topics", renderTopicIndex(topics));
  const out = new Map([[skillFile, skill]]);
  for (const topic of topics) out.set(`${SKILL_DIR}/${topic.file}`, topic.text);
  for (const [file, text] of out) out.set(file, await formatted(path.join(root, file), text));
  return out;
}

/** Topic files on disk that the manual no longer produces. */
function orphanTopics(root, rendered) {
  const dir = path.join(root, SKILL_DIR, TOPICS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => `${SKILL_DIR}/${TOPICS_DIR}/${name}`)
    .filter((file) => !rendered.has(file));
}

/** Files whose committed text differs from a fresh render, plus orphaned topics. */
export async function staleAppHelpFiles(root = REPO_ROOT) {
  const rendered = await renderAppHelp(root);
  const stale = [...rendered]
    .filter(([file, text]) => {
      const full = path.join(root, file);
      return !existsSync(full) || readFileSync(full, "utf8") !== text;
    })
    .map(([file]) => file);
  return [...stale, ...orphanTopics(root, rendered)];
}

export async function writeAppHelp(root = REPO_ROOT) {
  const rendered = await renderAppHelp(root);
  for (const file of orphanTopics(root, rendered)) rmSync(path.join(root, file));
  for (const [file, text] of rendered) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return [...rendered.keys()];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = await writeAppHelp();
  console.log(`app-help: wrote ${files.length} files under ${SKILL_DIR}`);
}
