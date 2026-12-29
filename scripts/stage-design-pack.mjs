/**
 * Stage the Design tab's content pack into a runtime bundle's `design-pack/`
 * dir — the one owner for every product that ships the runtime (macOS
 * `bundle-runtime.sh`, Tauri `prepare-backend-sidecar.mjs`).
 *
 * The runtime resolves it from `$MOKUN_DESIGN_PACK_DIR`, else
 * `$MOKUN_RESOURCES/runtime/design-pack` (`design/design-pack.ts`).
 *
 * Two inputs:
 *  - Mokun-authored text in `packages/runtime/design-pack/`: one skill per
 *    output type (`skills/<skill>/SKILL.md`), every template's guide
 *    (`skills/<skill>/templates/<id>/GUIDE.md`), `shared/*.md` (lands in every
 *    skill's `references/`), `every-design.md` (ends every output type's
 *    SKILL.md) and `parts/` (lands in the `references/` of the skills
 *    `SKILL_PARTS` names). All of it names only Mokun tools;
 *  - curated upstream files (template examples and assets, neutral design
 *    systems, craft notes) listed in `scripts/design-pack-pin.json`, fetched at
 *    the pinned revision into `.cache/design-pack/` and digest-verified — a
 *    mismatch always fails.
 *
 * Upstream text never reaches the model unreviewed: template guides are always
 * authored (an upstream SKILL.md is never staged), upstream markdown loses the
 * lines that address another host, upstream HTML loses its host attributes,
 * deck examples are rebuilt on the Mokun deck stage (`design-pack-deck-stage.mjs`),
 * and staging fails when a host directive survives (`hostDirectiveFindings`).
 *
 * Staged layout:
 *   design-pack/index.json                 catalog the runtime + clients read
 *   design-pack/NOTICE.md                  attribution (+ licenses/)
 *   design-pack/skills/<skill>/SKILL.md    authored
 *   design-pack/skills/<skill>/references/ shared references, parts + craft/
 *   design-pack/skills/<skill>/templates/<id>/GUIDE.md (authored) + upstream files
 *   design-pack/skills/design-code/        the code surface's design skill, derived from shared/ + parts/
 *                                          + staged craft notes (`design-pack-code-skill.mjs`)
 *   design-pack/design-systems/<id>/{DESIGN.md,tokens.css,manifest.json}
 *
 * CLI: node scripts/stage-design-pack.mjs <runtimeDest> [--strict] [--roles-drafts=<dir>]
 */

import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fetchWithRetry, readBytes } from "./lib/fetch-with-retry.mjs";
import { repairLines, repairStagedSystems } from "./design-pack-system-contrast.mjs";
import { GENERIC_FAMILIES } from "./design-pack-css.mjs";
import { CODE_SKILL_ID, stageCodeSkill } from "./design-pack-code-skill.mjs";
import { linkStagedSkills } from "./design-pack-skill-links.mjs";
import { adaptDeckExample } from "./design-pack-deck-stage.mjs";
import { buildFontsReadme, parseFontIndex } from "./design-pack-fonts-readme.mjs";
import {
  assertNoChromeInSource,
  bindStagedTemplates,
  checkStagedTemplates,
  stagedTemplateEntries
} from "./design-pack-template-roles.mjs";
import {
  composePrototypePage,
  readAuthoredTemplates,
  readPrototypeShell,
  usesPrototypeShell,
  isComposedPrototypePage,
  markPrototypeTemplates
} from "./design-pack-prototype-shell.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { withStatusOnRoles } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-on-roles.ts")
);
const { withSystemMarker } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-system-marker.ts")
);

export const DESIGN_PACK_PIN = "scripts/design-pack-pin.json";
export const DESIGN_PACK_AUTHORED = "packages/runtime/design-pack";
const CACHE_DIR = ".cache/design-pack";
const DECK_STAGE_PART = "deck-stage.html";

/**
 * Output type → authored skill. The runtime's `DesignOutputType` union mirrors
 * these keys (pinned by `design/design-pack.test.ts`).
 */
export const OUTPUT_TYPE_SKILLS = {
  auto: "design-auto",
  deck: "design-deck",
  app_mockup: "design-app-mockup",
  website: "design-website",
  document: "design-document",
  dashboard: "design-dashboard",
  research: "design-research",
  wireframe: "design-wireframe",
  animation: "design-animation",
  object_3d: "design-object-3d",
  resume: "design-resume",
  html_email: "design-html-email",
  color_type: "design-color-type",
  design_system: "design-design-system",
  blank: "design-blank"
};

/** Ends every output type's skill: how to draft, what the person is told and in which words. */
export const EVERY_DESIGN = "every-design.md";

function appendEveryDesign(skillFile, text) {
  writeFileSync(skillFile, `${readFileSync(skillFile, "utf8").trimEnd()}\n\n${text}`);
}

/**
 * Authored references for some skills only (`parts/<file>` →
 * `skills/<skill>/references/<file>`, page scripts in `references/vendor/`): material that would be noise, or wrong,
 * for the other output types.
 */
export const SKILL_PARTS = {
  "deck-stage.html": ["design-deck"],
  "deck-craft.md": ["design-deck"],
  "motion.md": ["design-animation", "design-object-3d", "design-website", "design-deck"],
  "video-export.md": ["design-animation", "design-object-3d"],
  "animejs.md": ["design-animation", "design-object-3d"],
  "motion-kit.js": ["design-animation", "design-object-3d"],
  "motion-stage.html": ["design-animation"],
  "motion-director.md": ["design-animation"],
  "motion-rhythm.md": ["design-animation", "design-object-3d"],
  "motion-colour.md": ["design-animation", "design-object-3d"],
  "motion-depth.md": ["design-animation", "design-object-3d"],
  "threejs.md": ["design-animation", "design-object-3d"],
  "threejs-starter.html": ["design-animation", "design-object-3d"],
  "theme-presets.md": ["design-color-type", "design-deck", "design-document", "design-blank"],
  "color-science.md": ["design-color-type", "design-design-system"],
  "visual-philosophy.md": ["design-blank"],
  "device-frames.html": ["design-app-mockup", "design-website", "design-deck", "design-blank"],
  "prototype-shell.md": ["design-app-mockup", "design-website"],
  "prototype-shell.html": ["design-app-mockup", "design-website"],
  "icons.md": [
    "design-deck",
    "design-app-mockup",
    "design-website",
    "design-document",
    "design-research",
    "design-blank",
    "design-design-system",
    "design-dashboard"
  ],
  "page-tokens.md": [
    "design-deck",
    "design-app-mockup",
    "design-website",
    "design-document",
    "design-research",
    "design-animation",
    "design-object-3d",
    "design-resume",
    "design-color-type",
    "design-blank",
    "design-dashboard"
  ]
};

/**
 * Markup and vocabulary of the hosts upstream files were written for. A staged
 * line naming one of them would tell the model to do something Mokun does not
 * offer; staging fails when one survives the rewrite.
 */
const HOST_DIRECTIVES = [
  /<artifact\b/i,
  /<\/artifact>/i,
  /<question-form\b/i,
  /\bdata-od-[a-z-]+/i,
  /\bod\.craft\b/,
  /\bod (?:brand|skill|preview)\b/,
  /\bOD (?:preview|artifact|host|[Dd]aemon)\b/,
  /\bTodoWrite\b|\bstr_replace\w*|\bwrite_file\b|\bagent-browser\b/,
  /\bassets\/deck-stage\.js\b/
];

/**
 * Claims that a checker of another host enforces or flags something. Mokun has
 * no such linter: the model would believe a rule is policed (or look for the
 * tool) when only it applies the rule. Not dropped line by line — a wrapped
 * sentence would be left in halves — but rewritten in `HOST_TOOLING_REWRITES`;
 * a claim that survives the rewrite fails staging like any host directive.
 */
const HOST_TOOLING_CLAIMS = [
  /\blint-artifact\b/i,
  /\bapps\/daemon\b/,
  /\bdaemon\b/i,
  /\blinter\b/i,
  /\bauto-(?:enforced|checked)\b/i
];

/**
 * Host directives and tooling claims in a staged text file (`[]` when clean).
 * A page's own copy (`page`: HTML an example shows) may talk about daemons or
 * linters; only guidance text makes claims about the host's tooling.
 */
export function hostDirectiveFindings(text, { page = false } = {}) {
  const lines = text.split(/\r?\n/);
  const out = [];
  lines.forEach((line, i) => {
    if (
      HOST_DIRECTIVES.some((re) => re.test(line)) ||
      (!page && HOST_TOOLING_CLAIMS.some((re) => re.test(line)))
    )
      out.push(`${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return out;
}

/**
 * The upstream craft notes' statements about their host's linter, in the words
 * of the pinned revision (whitespace-tolerant: the notes are hard-wrapped).
 */
const HOST_TOOLING_REWRITES = [
  [
    /Several rules below are\s+auto-enforced by the daemon's `lint-artifact` linter — failing an\s+enforced rule is not a style preference, it is a regression\. The\s+rest are guidance for agents and reviewers and are flagged inline as\s+"\(guidance, not auto-checked\)" so the contract with the linter stays\s+honest\./,
    "The seven cardinal sins below are must-fix: breaking one is a regression, not a style preference. The rest is guidance for you and for reviewers."
  ],
  [/\(MIT\), tightened to match OpenDesign's lint surface\./, "(MIT)."],
  [/the patterns the linter blocks at P0 \(must-fix\)/, "the P0 patterns (must-fix)"],
  [
    /\s*\(The daemon's `lint-artifact` flags any of these as a solid\s+accent; keep this list in sync with `AI_DEFAULT_INDIGO` in\s+`apps\/daemon\/src\/lint-artifact\.ts`\.\)/,
    ""
  ],
  [/\s*\*\(guidance, not\s+auto-checked\)\*/g, ""],
  [
    /the linter only flags hardcoded hex, so `var\(--accent\)` uses are\s+unaffected/,
    "`var(--accent)` uses are unaffected"
  ],
  [/Heuristic rules and\s+linter-checked items live/, "Heuristic rules live"],
  [/own the auto-checked rules;/, "own the rules they cover;"],
  [
    /The rules below are guidance, not auto-checked\. Reviewers and the agent\s+apply them; the linter does not\. Where a law has a sibling rule already\s+auto-checked elsewhere/,
    "The rules below are guidance that you and reviewers apply. Where a law has a sibling rule already covered elsewhere"
  ]
];

/** Upstream markdown without the lines that address another host and without claims of its linter. */
export function sanitizeUpstreamMarkdown(text) {
  const rewritten = HOST_TOOLING_REWRITES.reduce(
    (acc, [pattern, replacement]) => acc.replace(pattern, replacement),
    text
  );
  return rewritten.split(/(\r?\n)/).reduce((acc, part, i, parts) => {
    if (i % 2 === 1) return acc;
    if (HOST_DIRECTIVES.some((re) => re.test(part))) return acc;
    return acc + part + (parts[i + 1] ?? "");
  }, "");
}

/** Upstream HTML without the attributes another host's editor reads. */
export function sanitizeUpstreamHtml(text) {
  // A page whose own styles or scripts select by those attributes keeps them under a neutral
  // name, so dropping the host's vocabulary never drops the page's styling.
  if (/\[data-od-[a-z-]+|dataset\.od[A-Z]|["']data-od-[a-z-]+["']/.test(text)) {
    return text.replace(/data-od-/gi, "data-tpl-").replace(/dataset\.od([A-Z])/g, "dataset.tpl$1");
  }
  return text.replace(/\s+data-od-[a-z-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, "");
}

export function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/** `<source>/<path>` digest key of an upstream file. */
export function packFileKey(source, rel) {
  return `${source}/${rel}`;
}

/**
 * Upstream selection as path prefixes per source: the update helper lists the
 * pinned tree below them, the stager maps each pinned file to its target.
 */
export function packSelection(pin) {
  const out = [];
  for (const template of pin.templates ?? []) {
    for (const file of template.files ?? []) {
      out.push({ source: template.source, file: `${template.path}/${file}` });
    }
  }
  const systems = pin.designSystems;
  for (const id of systems?.ids ?? []) {
    for (const file of [...systems.files, ...(systems.catalogFiles ?? [])]) {
      out.push({ source: systems.source, file: `design-systems/${id}/${file}` });
    }
  }
  for (const file of pin.craft?.files ?? []) {
    out.push({ source: pin.craft.source, file: `${pin.craft.path}/${file}` });
  }
  for (const group of [...(pin.libraries ?? []), ...(pin.fonts ? [pin.fonts] : [])]) {
    for (const file of group.files)
      out.push({ source: group.source, file: `${group.path}/${file}` });
  }
  for (const [name, source] of Object.entries(pin.sources ?? {})) {
    if (source.licenseFile) out.push({ source: name, file: source.licenseFile });
  }
  return out;
}

/**
 * Whether a pinned file is staged byte for byte: vendored libraries, fonts
 * (Reserved Font Names forbid touching them) and license texts. Such a file
 * is not guidance text, so it is neither rewritten nor scanned for host
 * directives.
 */
export function isVerbatim(pin, source, rel) {
  if (pin.sources?.[source]?.licenseFile === rel) return true;
  return [...(pin.libraries ?? []), ...(pin.fonts ? [pin.fonts] : [])].some(
    (group) => group.source === source && group.files.some((f) => `${group.path}/${f}` === rel)
  );
}

function libraryDir(skill) {
  return `skills/${skill}/references/vendor`;
}

/**
 * Where a part lands in a skill: page scripts (`.js`) beside the vendored libraries, where a page
 * copies every script it loads from; guidance and starters in `references/`.
 */
export function partTarget(skill, part) {
  return part.endsWith(".js")
    ? `${libraryDir(skill)}/${part}`
    : `skills/${skill}/references/${part}`;
}

function assertKnownSkills(group, skills) {
  const unknown = group.skills.filter((skill) => !skills.includes(skill));
  if (unknown.length > 0) {
    throw new Error(`design pack: ${group.source}/${group.path} names unknown skills ${unknown}`);
  }
}

/** Whether an upstream path is part of the selection. */
export function isSelected(selection, source, rel) {
  return selection.some((entry) => entry.source === source && entry.file === rel);
}

/**
 * Minimal YAML front-matter reader for the few scalar keys the catalog needs
 * (`name`, `en_name`, `description`, `en_description`): plain, quoted and `|`
 * block scalars. Anything else is ignored.
 */
export function readFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const lines = match[1].split(/\r?\n/);
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    const [, key, rawValue] = kv;
    let value = rawValue.trim();
    if (value === "|" || value === ">" || value === "|-" || value === ">-") {
      const block = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1] === "")) {
        block.push(lines[++i].trim());
      }
      value = block.join(value.startsWith(">") ? " " : "\n").trim();
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

/**
 * A front-matter key whose value is a list: `- item` lines under `key:` or an inline
 * `[a, b]`. Items are plain or quoted scalars; a missing key is an empty list.
 */
export function frontmatterList(text, key) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const lines = block.split(/\r?\n/);
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (at < 0) return [];
  const unquote = (value) => value.trim().replace(/^(["'])(.*)\1$/, "$2");
  const inline = /^\[(.*)\]\s*$/.exec(lines[at].slice(key.length + 1).trim());
  if (inline) return inline[1].split(",").map(unquote).filter(Boolean);
  const items = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^\s+-\s+(.+)$/.exec(line);
    if (!item) break;
    items.push(unquote(item[1]));
  }
  return items;
}

function humanizeSlug(slug) {
  return slug
    .split("-")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

/** First distinct hex colors of a DESIGN.md's color section — swatches for the picker. */
export function designSystemSwatches(designMd, limit = 5) {
  const section = /##\s*\d*\.?\s*Colou?r[\s\S]*?(?=\n##\s|$)/i.exec(designMd)?.[0] ?? designMd;
  const seen = [];
  for (const [hex] of section.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const color = hex.toUpperCase();
    if (!seen.includes(color)) seen.push(color);
    if (seen.length >= limit) break;
  }
  return seen;
}

const SWATCH_ROLES = [
  "bg",
  "fg",
  "accent",
  "surface-warm",
  "surface",
  "muted",
  "success",
  "danger"
];

/** `#rgb` / `#rrggbb` → `#RRGGBB`, anything else null. */
function hexColor(value) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${hex.toUpperCase()}`;
}

/**
 * Swatches from a system's token roles (canvas, ink, accent, surfaces, muted,
 * status — the first `:root` block), else from its DESIGN.md color section.
 */
export function tokenSwatches(tokensCss, designMd = "", limit = 5) {
  const root = /:root\s*\{([\s\S]*?)\}/.exec(tokensCss.replace(/\/\*[\s\S]*?\*\//g, ""))?.[1] ?? "";
  const values = new Map(
    [...root.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)].map(([, name, value]) => [name, value])
  );
  const seen = [];
  for (const role of SWATCH_ROLES) {
    const color = hexColor(values.get(role) ?? "");
    if (color && !seen.includes(color)) seen.push(color);
    if (seen.length >= limit) break;
  }
  return seen.length >= 3 ? seen : designSystemSwatches(designMd, limit);
}

/**
 * A DESIGN.md's one-line summary: the first `> ` quote that is not a
 * `Key: value` field (`> Category: …`, `> Surface: …`), else the first prose
 * line of the header before the first section.
 */
export function designSystemSummary(designMd) {
  const head = designMd.slice(designMd.search(/^# /m) + 1).split(/^(?:## |---\s*$)/m)[0];
  const lines = head.split(/\r?\n/).slice(1);
  // A quote's continuation lines (`> …` without a field key) belong to it.
  const quotes = [];
  for (const line of lines) {
    const text = /^>\s*(.*)$/.exec(line)?.[1]?.trim();
    if (text === undefined || text === "") {
      quotes.push(null);
    } else if (/^[A-Z][\w ]{0,20}:\s/.test(text)) {
      quotes.push(null);
    } else if (quotes.length > 0 && typeof quotes.at(-1) === "string") {
      quotes[quotes.length - 1] += ` ${text}`;
    } else {
      quotes.push(text);
    }
  }
  const quote = quotes.find((text) => typeof text === "string");
  if (quote) return quote;
  return lines.map((line) => line.trim()).find((line) => line && !/^[>#|-]/.test(line)) ?? "";
}

/** A manifest name as a catalog title: no "Design System" suffix. */
export function designSystemTitle(name) {
  return name.replace(/\s+Design(?:\s+System)?$/i, "").trim();
}

/**
 * Upstream `tokens.css` without its comments: they address Open Design's own
 * pipeline (paste the block, components.html fixtures, its lint). The values
 * stay byte-for-byte; the roles are documented in the system's DESIGN.md.
 */
export function stagedTokensCss(css, credit) {
  const body = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return `/* ${credit} */\n${body}\n`;
}

const TOKEN_FONT_ROLES = { primary: "body", body: "body", display: "display", mono: "mono" };

/**
 * The font families a system's DESIGN.md declares in its structured line
 * `- **Families:** primary=Nunito, display=Nunito, mono=JetBrains Mono`, keyed
 * by token role (`body`, `display`, `mono`).
 */
export function declaredFontFamilies(designMd) {
  const line = /^[ \t]*-[ \t]+\*\*Families:\*\*[ \t]*(.+)$/m.exec(designMd)?.[1];
  const roles = {};
  for (const pair of line?.split(/,\s*(?=[a-z]+\s*=)/i) ?? []) {
    const eq = pair.indexOf("=");
    const role = TOKEN_FONT_ROLES[pair.slice(0, eq).trim().toLowerCase()];
    const family = pair.slice(eq + 1).trim();
    if (eq > 0 && role && family && !/["';{}]/.test(family)) roles[role] ??= family;
  }
  return roles;
}

function splitFamilyList(value) {
  const families = [];
  let current = "";
  let quote = "";
  for (const char of value) {
    if (quote) quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === ",") {
      families.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) families.push(current.trim());
  return families;
}

const familyKey = (family) => family.replace(/^["']|["']$/g, "").toLowerCase();
const cssFamily = (family) => (/^[A-Za-z_-][\w-]*$/.test(family) ? family : `"${family}"`);

/**
 * The declaration value with `family` as its first family. The upstream
 * fallback tail (and with it its serif / sans / mono generic) stays; a replaced
 * leading generic or system family stays behind the declared one.
 */
function withFirstFamily(value, family) {
  const [first, ...rest] = splitFamilyList(value);
  if (familyKey(first) === familyKey(family)) return value;
  const tail = GENERIC_FAMILIES.has(familyKey(first)) ? [first, ...rest] : rest;
  const kept = tail.filter((entry) => familyKey(entry) !== familyKey(family));
  return [cssFamily(family), ...kept].join(", ");
}

/**
 * Make the `--font-display` / `--font-body` / `--font-mono` declarations lead
 * with the families the system's DESIGN.md declares, so the tokens agree with
 * the text the model reads. Without a `Families:` line the CSS is untouched.
 */
export function alignTokenFonts(css, designMd) {
  const roles = declaredFontFamilies(designMd ?? "");
  return css.replace(
    /(?<![\w-])(--font-(display|body|mono)\s*:)([^;{}]*)(?=;)/g,
    (declaration, head, role, value) => {
      const family = roles[role];
      if (!family || /var\(/.test(value)) return declaration;
      const lead = /^\s*/.exec(value)[0];
      const trail = /\s*$/.exec(value)[0];
      const next = withFirstFamily(value.trim(), family);
      return `${head}${lead}${next}${trail}`;
    }
  );
}

/** Every staged system's `tokens.css` gets a pass of `rewrite` (the status on-roles, the system marker). */
function rewriteSystemTokens(dest, rewrite) {
  for (const id of listDirs(path.join(dest, "design-systems"))) {
    const file = path.join(dest, "design-systems", id, "tokens.css");
    if (existsSync(file)) writeFileSync(file, rewrite(readFileSync(file, "utf8")));
  }
}

/** The upstream file a template's staged `example.html` comes from (pin `example`). */
export function templateExampleFile(template) {
  return template.example ?? "example.html";
}

function templateTarget(template, rel) {
  const skill = OUTPUT_TYPE_SKILLS[template.outputType];
  if (!skill) throw new Error(`template ${template.id}: unknown outputType ${template.outputType}`);
  const file = rel.slice(template.path.length + 1);
  const staged = file === templateExampleFile(template) ? "example.html" : file;
  return `skills/${skill}/templates/${template.id}/${staged}`;
}

const TAILWIND_PLAY_CDN = /<script\s+src=["']https:\/\/cdn\.tailwindcss\.com\/?["']\s*><\/script>/i;

/**
 * Replace the Tailwind Play CDN script (not reachable under the artifact
 * network policy, and a runtime compiler) with the utilities the page uses,
 * compiled once and committed under `packages/runtime/design-pack/ports/`.
 */
export function portTailwindPage(html, css) {
  if (!TAILWIND_PLAY_CDN.test(html)) throw new Error("tailwind port: no Tailwind Play CDN script");
  return html.replace(
    TAILWIND_PLAY_CDN,
    () => `<style data-tailwind-port>\n${css.trim()}\n</style>`
  );
}

/**
 * Staged targets of one upstream file (`[]` when it is not part of the pack).
 * Craft notes are copied into every authored skill so `read_skill_file`
 * reaches them from whichever skill is active.
 */
export function packTargets(pin, source, rel, skills = Object.values(OUTPUT_TYPE_SKILLS)) {
  for (const template of pin.templates ?? []) {
    if (
      template.source === source &&
      (template.files ?? []).some((f) => `${template.path}/${f}` === rel)
    ) {
      return [templateTarget(template, rel)];
    }
  }
  const systems = pin.designSystems;
  if (systems?.source === source) {
    const m = /^design-systems\/([^/]+)\/(.+)$/.exec(rel);
    if (m && systems.ids.includes(m[1]) && systems.files.includes(m[2])) {
      return [`design-systems/${m[1]}/${m[2]}`];
    }
  }
  if (pin.craft?.source === source && rel.startsWith(`${pin.craft.path}/`)) {
    const file = rel.slice(pin.craft.path.length + 1);
    if (pin.craft.files.includes(file)) {
      return skills.map((skill) => `skills/${skill}/references/craft/${file}`);
    }
  }
  for (const library of pin.libraries ?? []) {
    if (library.source !== source) continue;
    assertKnownSkills(library, skills);
    const file = rel.slice(library.path.length + 1);
    if (rel.startsWith(`${library.path}/`) && library.files.includes(file)) {
      return library.skills.map((skill) => `${libraryDir(skill)}/${file}`);
    }
  }
  const fonts = pin.fonts;
  if (fonts?.source === source && rel.startsWith(`${fonts.path}/`)) {
    const file = rel.slice(fonts.path.length + 1);
    if (fonts.files.includes(file)) {
      assertKnownSkills(fonts, skills);
      return [`fonts/${file}`, ...fonts.skills.map((skill) => `skills/${skill}/fonts/${file}`)];
    }
  }
  if (pin.sources?.[source]?.licenseFile === rel) {
    // A library's license travels beside it.
    const beside = (pin.libraries ?? [])
      .filter((library) => library.source === source)
      .flatMap((library) => library.skills)
      .filter((skill, i, all) => all.indexOf(skill) === i)
      .map((skill) => `${libraryDir(skill)}/${source}-LICENSE.md`);
    return [`licenses/${source}-LICENSE`, ...beside];
  }
  return [];
}

/**
 * Whether a pinned upstream file is read only to build the catalog
 * (`manifest.json`: name, category) and is not staged itself.
 */
export function isCatalogOnly(pin, source, rel) {
  const systems = pin.designSystems;
  if (systems?.source !== source) return false;
  const m = /^design-systems\/([^/]+)\/(.+)$/.exec(rel);
  return Boolean(m && systems.ids.includes(m[1]) && (systems.catalogFiles ?? []).includes(m[2]));
}

/**
 * The catalog `index.json` — what the runtime and the clients list.
 * `readUpstream` reads a pinned upstream file by its path (catalog-only files
 * such as a system's manifest); it defaults to the staged reader.
 */
export function buildDesignPackIndex(
  pin,
  readStaged,
  readUpstream = readStaged,
  authored = [],
  authoredTemplates = []
) {
  const templates = [...authoredTemplates, ...(pin.templates ?? [])].map((template) => {
    const skill = OUTPUT_TYPE_SKILLS[template.outputType];
    const base = `skills/${skill}/templates/${template.id}`;
    // The authored guide names the template for people ("Start from" chips).
    const { data } = readFrontmatter(readStaged(`${base}/GUIDE.md`) ?? "");
    const example = readStaged(`${base}/example.html`);
    return {
      id: template.id,
      outputType: template.outputType,
      skill,
      title: String(data.title || "").trim() || humanizeSlug(template.id),
      description: String(data.description || "")
        .trim()
        .replace(/\s+/g, " "),
      guide: `templates/${template.id}/GUIDE.md`,
      ...(example !== null ? { example: `templates/${template.id}/example.html` } : {}),
      ...(example !== null && isComposedPrototypePage(example) ? { prototype: true } : {}),
      source: template.source
    };
  });
  const designSystems = (pin.designSystems?.ids ?? []).map((id) => {
    const manifest = JSON.parse(readUpstream(`design-systems/${id}/manifest.json`) ?? "{}");
    const designMd = readStaged(`design-systems/${id}/DESIGN.md`) ?? "";
    const summary = designSystemSummary(designMd);
    const name = String(manifest.name || "");
    return {
      id,
      title: String(
        pin.designSystems.titles?.[id] || (name && designSystemTitle(name)) || humanizeSlug(id)
      ),
      category: String(manifest.category || ""),
      summary,
      swatches: tokenSwatches(readStaged(`design-systems/${id}/tokens.css`) ?? "", designMd)
    };
  });
  for (const { id, source } of authored) {
    const designMd = readStaged(`design-systems/${id}/DESIGN.md`) ?? "";
    designSystems.push({
      id,
      title: source.name,
      category: source.category,
      summary: designSystemSummary(designMd),
      swatches: tokenSwatches(readStaged(`design-systems/${id}/tokens.css`) ?? "", designMd)
    });
  }
  return {
    schemaVersion: 1,
    revisions: Object.fromEntries(
      Object.entries(pin.sources ?? {}).map(([name, source]) => [name, source.revision])
    ),
    outputTypes: Object.fromEntries(
      Object.entries(OUTPUT_TYPE_SKILLS).map(([type, skill]) => [type, { skill }])
    ),
    templates,
    designSystems
  };
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/**
 * Derived works under Apache-2.0 point at one copy of the license (§4(a)); the
 * text is the one `anthropics/skills` ships beside each skill.
 */
const APACHE_AUTHORED = "licenses/Apache-2.0.txt";
const APACHE_STAGED = "licenses/apache-2.0-LICENSE";

/** NOTICE.md: every upstream source and every derived work, with its license. */
export function buildNotice(pin, authored = []) {
  const lines = [
    "# Design pack — third-party notices",
    "",
    "Mokun's Design tab bundles curated files from the projects below. Each keeps its license;",
    "template folders that carry their own `LICENSE` file are covered by it.",
    ""
  ];
  for (const [name, source] of Object.entries(pin.sources ?? {})) {
    lines.push(
      `## ${source.attribution || name}`,
      "",
      `- Repository: https://github.com/${source.repo} (revision \`${source.revision}\`)`,
      `- License: ${source.license}${source.licenseFile ? ` — full text in \`licenses/${name}-LICENSE\`` : ""}`,
      `- Used: ${source.used ?? "design templates, design systems and craft notes as listed in Mokun's `scripts/design-pack-pin.json`"}.`,
      ""
    );
  }
  if ((pin.libraries ?? []).length > 0) {
    lines.push(
      "## Bundled libraries",
      "",
      "Shipped unmodified in the `references/vendor/` folder of the skills named; the license text sits beside each file.",
      ""
    );
    for (const library of pin.libraries) {
      const source = pin.sources?.[library.source];
      for (const file of library.files) {
        lines.push(
          `- \`${file}\` — ${source?.attribution ?? library.source}, ${source?.license ?? "see source"}. License text: \`${library.source}-LICENSE.md\`. Skills: ${library.skills.join(", ")}.`
        );
      }
    }
    lines.push("");
  }
  if (pin.fonts) {
    const source = pin.sources?.[pin.fonts.source];
    lines.push(
      "## Fonts",
      "",
      `The \`.woff\` files in \`fonts/\` (and in the \`fonts/\` folder of ${pin.fonts.skills.join(", ")}) come from https://github.com/${source?.repo ?? pin.fonts.source} (revision \`${source?.revision ?? ""}\`). Each family is licensed under the SIL Open Font License 1.1; \`fonts/LICENSES.md\` lists the family, author and license of every file and \`fonts/OFL.txt\` is the license text.`,
      "",
      "The files are shipped byte for byte; the Reserved Font Names of the licenses forbid modified versions under the same names.",
      ""
    );
  }
  if (authored.length > 0) {
    lines.push(
      "## Open-source design systems",
      "",
      "Tokens and rules written for Mokun from the public design tokens of the projects below, each",
      "under its own license (the verbatim license text is in `licenses/`). No logos, brand fonts or",
      "other brand assets are included; every product name and trademark belongs to its owner.",
      ""
    );
    for (const { id, source } of authored) {
      lines.push(
        `- **${source.name}** — https://github.com/${source.repo} (revision \`${source.revision}\`), ${source.license}, ${source.copyright}. License text: \`licenses/design-system-${id}-LICENSE\`.`
      );
    }
    lines.push("");
  }
  const origins = (pin.templates ?? []).filter((template) => template.origin);
  if (origins.length > 0) {
    lines.push(
      "## Template origins",
      "",
      "Templates the sources above vendor from other projects; each stays under its original license.",
      ""
    );
    for (const template of origins) {
      lines.push(
        `- \`${template.id}\` — https://github.com/${template.origin.repo} (${template.origin.license})`
      );
    }
    lines.push("");
  }
  for (const derived of pin.derived ?? []) {
    lines.push(
      `## ${derived.name}`,
      "",
      `- Repository: https://github.com/${derived.repo}, revision \`${derived.revision}\`${derived.upstream ? ` (English mirror of https://github.com/${derived.upstream})` : ""}`,
      `- License: ${derived.license}. ${derived.copyright ?? ""}`.trimEnd(),
      `- Used: ideas rewritten for Mokun in ${derived.usedFor}.`,
      ...(derived.license === "Apache-2.0" ? [`- License text: \`${APACHE_STAGED}\`.`] : []),
      "",
      ...(derived.license === "MIT" ? [MIT_TEXT, ""] : [])
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function cachePath(root, pin, key) {
  const slash = key.indexOf("/");
  const source = key.slice(0, slash);
  const revision = pin.sources?.[source]?.revision;
  if (!revision) throw new Error(`design pack: unknown source ${source}`);
  return path.join(root, CACHE_DIR, source, revision, key.slice(slash + 1));
}

async function fetchPinnedFile(pin, key, target, fetchImpl) {
  const slash = key.indexOf("/");
  const source = pin.sources[key.slice(0, slash)];
  const url = `https://raw.githubusercontent.com/${source.repo}/${source.revision}/${key.slice(slash + 1)}`;
  const buffer = await fetchWithRetry(url, readBytes, { fetchImpl });
  mkdirSync(path.dirname(target), { recursive: true });
  // Partial file beside its destination keeps the rename atomic on every mount.
  const part = `${target}.${process.pid}.part`;
  writeFileSync(part, buffer);
  renameSync(part, target);
}

/** Make the cache hold every pinned file with its pinned digest. */
async function fillCache({ root, pin, fetchImpl, log }) {
  const digests = pin.fileDigests ?? {};
  for (const [key, want] of Object.entries(digests)) {
    const target = cachePath(root, pin, key);
    if (existsSync(target) && sha256Buffer(readFileSync(target)) === want) continue;
    log(`[design-pack] fetching ${key}`);
    await fetchPinnedFile(pin, key, target, fetchImpl);
    const got = sha256Buffer(readFileSync(target));
    if (got !== want) {
      rmSync(target, { force: true });
      throw new Error(`digest mismatch for ${key}`);
    }
  }
}

/** Every library and font file has a digest: a missing upstream file fails, never drops out. */
function checkPinnedAssets(pin) {
  const digests = pin.fileDigests ?? {};
  for (const group of [...(pin.libraries ?? []), ...(pin.fonts ? [pin.fonts] : [])]) {
    for (const file of group.files) {
      const key = packFileKey(group.source, `${group.path}/${file}`);
      if (!Object.hasOwn(digests, key)) {
        throw new Error(
          `design pack: pinned asset ${key} has no digest — run npm run design-pack:update-pin`
        );
      }
    }
  }
}

/** Copy an authored folder; a template's `roles.json` is a staging input, not part of the pack. */
function copyTree(from, to) {
  if (!existsSync(from)) return;
  cpSync(from, to, { recursive: true, filter: (src) => path.basename(src) !== "roles.json" });
}

function listDirs(dir) {
  return existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];
}

const AUTHORED_SYSTEM_FIELDS = ["name", "category", "license", "repo", "revision", "copyright"];

/**
 * The design systems Mokun ships from open-source projects, written from the
 * public tokens of each (`design-systems/<id>/{DESIGN.md,tokens.css,LICENSE,source.json}`
 * under the authored pack). `source.json` names the project, revision and
 * license the values come from; the project's verbatim `LICENSE` travels with
 * the system. Nothing is staged for an incomplete system: it fails loudly.
 */
export function readAuthoredSystems(authored, upstreamIds = []) {
  const dir = path.join(authored, "design-systems");
  return listDirs(dir).map((id) => {
    const base = path.join(dir, id);
    for (const file of ["DESIGN.md", "tokens.css", "LICENSE", "source.json"]) {
      if (!existsSync(path.join(base, file))) {
        throw new Error(`design pack: authored system ${id} has no ${file}`);
      }
    }
    if (upstreamIds.includes(id)) {
      throw new Error(`design pack: authored system ${id} shadows an upstream system`);
    }
    const source = JSON.parse(readFileSync(path.join(base, "source.json"), "utf8"));
    const missing = AUTHORED_SYSTEM_FIELDS.filter((field) => !String(source[field] ?? "").trim());
    if (missing.length > 0) {
      throw new Error(
        `design pack: authored system ${id} lacks ${missing.join(", ")} in source.json`
      );
    }
    return { id, source };
  });
}

/**
 * Every pinned template has an authored guide, and every authored guide belongs to a pinned
 * template or to an authored one (a folder with its own `example.html`).
 */
function checkAuthoredGuides(pin, authored, authoredTemplates = []) {
  const pinned = new Set(authoredTemplates.map((t) => `${t.skill}/${t.id}`));
  for (const template of pin.templates ?? []) {
    const skill = OUTPUT_TYPE_SKILLS[template.outputType];
    pinned.add(`${skill}/${template.id}`);
    if (!existsSync(path.join(authored, "skills", skill, "templates", template.id, "GUIDE.md"))) {
      throw new Error(`design pack: template ${template.id} has no authored GUIDE.md`);
    }
  }
  for (const skill of listDirs(path.join(authored, "skills"))) {
    for (const id of listDirs(path.join(authored, "skills", skill, "templates"))) {
      if (!pinned.has(`${skill}/${id}`)) {
        throw new Error(`design pack: authored template ${skill}/${id} is not in the pin`);
      }
    }
  }
}

/**
 * The staged text of one upstream file, or null to copy its bytes: markdown
 * without host lines, HTML without host attributes, a deck example rebuilt on
 * the Mokun deck stage.
 */
export function stagedText(
  pin,
  source,
  rel,
  bytes,
  stageHtml,
  readAuthored = () => null,
  readSource = () => null
) {
  if (isVerbatim(pin, source, rel)) return null;
  if (rel.endsWith(".md")) return sanitizeUpstreamMarkdown(bytes.toString("utf8"));
  const system = /^design-systems\/([^/]+)\/tokens\.css$/.exec(rel);
  if (system && pin.designSystems?.source === source) {
    const repo = pin.sources?.[source]?.repo ?? source;
    const license = pin.sources?.[source]?.license ?? "";
    const designMd = readSource(`design-systems/${system[1]}/DESIGN.md`);
    return stagedTokensCss(
      alignTokenFonts(bytes.toString("utf8"), designMd),
      `${system[1]} design tokens — from https://github.com/${repo} (${license}); upstream comments removed for Mokun.`
    );
  }
  if (!rel.endsWith(".html")) return null;
  let html = sanitizeUpstreamHtml(bytes.toString("utf8"));
  const template = (pin.templates ?? []).find(
    (t) => t.source === source && rel === `${t.path}/${templateExampleFile(t)}`
  );
  if (!template) return html;
  const folder = `${OUTPUT_TYPE_SKILLS[template.outputType]}/${template.id}`;
  assertNoChromeInSource(html, folder);
  if (template.port?.tailwind) {
    const css = readAuthored(template.port.tailwind);
    if (css === null)
      throw new Error(`template ${template.id}: port ${template.port.tailwind} missing`);
    html = portTailwindPage(html, css);
  }
  if (template.deck) {
    const repo = template.origin?.repo ?? pin.sources?.[source]?.repo ?? source;
    const license = template.origin?.license ?? pin.sources?.[source]?.license ?? "";
    const credit = `Adapted for Mokun from https://github.com/${repo} (${license}): navigation replaced by the Mokun deck stage.`;
    html = adaptDeckExample(html, template.deck, stageHtml, credit).html;
  }
  return html;
}

function listFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(path.join(dir, entry.name), base)
      : [path.relative(base, path.join(dir, entry.name))]
  );
}

/**
 * Fonts an authored template's guide names (`fonts:` in its front matter): each file is copied
 * byte for byte from the pinned fonts into the staged template's `assets/fonts/`, so a page
 * copied from the template finds them beside it. A name the pin does not list fails staging.
 */
function stageTemplateFonts({ root, pin, dest, authored, authoredTemplates }) {
  let count = 0;
  for (const { id, skill } of authoredTemplates) {
    const guide = readFileSync(
      path.join(authored, "skills", skill, "templates", id, "GUIDE.md"),
      "utf8"
    );
    for (const file of frontmatterList(guide, "fonts")) {
      const group = pin.fonts;
      if (!group || path.basename(file) !== file || !group.files.includes(file)) {
        throw new Error(`design pack: template ${skill}/${id} names unknown font ${file}`);
      }
      const from = cachePath(root, pin, packFileKey(group.source, `${group.path}/${file}`));
      const to = path.join(dest, "skills", skill, "templates", id, "assets", "fonts", file);
      mkdirSync(path.dirname(to), { recursive: true });
      cpSync(from, to);
      count++;
    }
  }
  return count;
}

/** `fonts/README.md` of every skill that ships the pinned fonts, written from the staged `index.json`. */
function stageFontsReadme(dest, pin) {
  if (!pin.fonts) return 0;
  const readme = buildFontsReadme(
    parseFontIndex(readFileSync(path.join(dest, "fonts", "index.json"), "utf8"))
  );
  for (const skill of pin.fonts.skills) {
    writeFileSync(path.join(dest, "skills", skill, "fonts", "README.md"), readme);
  }
  return pin.fonts.skills.length;
}

/** Host directives anywhere in the staged markdown and HTML (verbatim files excepted). */
function scanStagedText(dest, verbatim) {
  return listFiles(dest)
    .filter((rel) => /\.(md|html)$/.test(rel) && !verbatim.has(rel.split(path.sep).join("/")))
    .flatMap((rel) =>
      hostDirectiveFindings(readFileSync(path.join(dest, rel), "utf8"), {
        page: rel.endsWith(".html")
      }).map((finding) => `${rel}:${finding}`)
    );
}

/**
 * Stage the pack into `<runtimeDest>/design-pack`.
 *
 * @returns {Promise<{ staged: boolean, reason?: string, files?: number }>}
 */
export async function stageDesignPack({
  root,
  runtimeDest,
  strict = false,
  rolesDrafts = null,
  log = console.error,
  fetchImpl = globalThis.fetch
}) {
  const pin = JSON.parse(readFileSync(path.join(root, DESIGN_PACK_PIN), "utf8"));
  const dest = path.join(runtimeDest, "design-pack");
  const authored = path.join(root, DESIGN_PACK_AUTHORED);
  const keys = Object.keys(pin.fileDigests ?? {});
  checkPinnedAssets(pin);
  if (keys.length === 0) {
    const reason = "pin has no fileDigests — run npm run design-pack:update-pin";
    if (strict) throw new Error(`design pack ${reason}`);
    log(`[design-pack] WARNING: ${reason}`);
    return { staged: false, reason };
  }
  try {
    await fillCache({ root, pin, fetchImpl, log });
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (strict || /digest mismatch/.test(reason)) throw new Error(`design pack: ${reason}`);
    log(`[design-pack] WARNING: ${reason} — the Design tab ships without its pack`);
    return { staged: false, reason };
  }

  rmSync(dest, { recursive: true, force: true });
  const skills = listDirs(path.join(authored, "skills"));
  const missing = Object.values(OUTPUT_TYPE_SKILLS).filter((skill) => !skills.includes(skill));
  if (missing.length > 0)
    throw new Error(`design pack: authored skills missing: ${missing.join(", ")}`);
  const authoredTemplates = readAuthoredTemplates(
    authored,
    Object.fromEntries(Object.entries(OUTPUT_TYPE_SKILLS).map(([type, skill]) => [skill, type])),
    new Set((pin.templates ?? []).map((t) => `${OUTPUT_TYPE_SKILLS[t.outputType]}/${t.id}`))
  );
  checkAuthoredGuides(pin, authored, authoredTemplates);
  let shell = null;
  const prototypeIds = new Map();
  const composeShell = (file, name) => {
    const html = readFileSync(file, "utf8");
    if (!usesPrototypeShell(html)) return false;
    shell ??= readPrototypeShell(authored);
    writeFileSync(file, composePrototypePage(html, shell, name));
    return true;
  };
  const everyDesign = readFileSync(path.join(authored, EVERY_DESIGN), "utf8");
  for (const skill of skills) {
    const skillDest = path.join(dest, "skills", skill);
    copyTree(path.join(authored, "skills", skill), skillDest);
    copyTree(path.join(authored, "shared"), path.join(skillDest, "references"));
    appendEveryDesign(path.join(skillDest, "SKILL.md"), everyDesign);
  }
  for (const { id, skill } of authoredTemplates) {
    const example = path.join(dest, "skills", skill, "templates", id, "example.html");
    assertNoChromeInSource(readFileSync(example, "utf8"), `${skill}/${id}`);
    if (composeShell(example, `${skill}/${id}`)) {
      const ids = prototypeIds.get(skill) ?? new Set();
      prototypeIds.set(skill, ids.add(id));
    }
  }
  for (const [skill, ids] of prototypeIds) {
    const file = path.join(dest, "skills", skill, "SKILL.md");
    writeFileSync(file, markPrototypeTemplates(readFileSync(file, "utf8"), ids));
  }
  const fontFiles = stageTemplateFonts({ root, pin, dest, authored, authoredTemplates });
  for (const [part, partSkills] of Object.entries(SKILL_PARTS)) {
    const from = path.join(authored, "parts", part);
    if (!existsSync(from)) throw new Error(`design pack: part ${part} missing`);
    for (const skill of partSkills) {
      const to = path.join(dest, partTarget(skill, part));
      mkdirSync(path.dirname(to), { recursive: true });
      cpSync(from, to);
      if (part.endsWith(".html")) composeShell(to, part);
    }
  }

  const stageHtml = readFileSync(path.join(authored, "parts", DECK_STAGE_PART), "utf8");
  const readAuthored = (rel) => {
    const abs = path.join(authored, rel);
    return existsSync(abs) ? readFileSync(abs, "utf8") : null;
  };
  let files = fontFiles;
  const verbatim = new Set();
  for (const key of keys) {
    const slash = key.indexOf("/");
    const source = key.slice(0, slash);
    const rel = key.slice(slash + 1);
    if (isCatalogOnly(pin, source, rel)) continue;
    const targets = packTargets(pin, source, rel, skills);
    if (targets.length === 0) throw new Error(`design pack: pinned file ${key} has no target`);
    const bytes = readFileSync(cachePath(root, pin, key));
    const readSource = (sibling) => {
      const abs = cachePath(root, pin, `${source}/${sibling}`);
      return existsSync(abs) ? readFileSync(abs, "utf8") : null;
    };
    const text = stagedText(pin, source, rel, bytes, stageHtml, readAuthored, readSource);
    for (const target of targets) {
      const abs = path.join(dest, target);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, text ?? bytes);
      if (isVerbatim(pin, source, rel)) verbatim.add(target);
      files++;
    }
  }
  files += stageFontsReadme(dest, pin);
  const authoredSystems = readAuthoredSystems(authored, pin.designSystems?.ids ?? []);
  for (const { id } of authoredSystems) {
    const from = path.join(authored, "design-systems", id);
    mkdirSync(path.join(dest, "design-systems", id), { recursive: true });
    for (const file of ["DESIGN.md", "tokens.css"]) {
      cpSync(path.join(from, file), path.join(dest, "design-systems", id, file));
    }
    mkdirSync(path.join(dest, "licenses"), { recursive: true });
    cpSync(path.join(from, "LICENSE"), path.join(dest, "licenses", `design-system-${id}-LICENSE`));
    files += 3;
  }
  if ((pin.derived ?? []).some((derived) => derived.license === "Apache-2.0")) {
    const from = path.join(authored, APACHE_AUTHORED);
    if (!existsSync(from)) throw new Error(`design pack: ${APACHE_AUTHORED} missing`);
    mkdirSync(path.join(dest, "licenses"), { recursive: true });
    cpSync(from, path.join(dest, APACHE_STAGED));
  }
  rewriteSystemTokens(dest, withStatusOnRoles);
  for (const line of repairLines(repairStagedSystems(dest))) log(`[design-pack] contrast: ${line}`);
  rewriteSystemTokens(dest, withSystemMarker);
  const stagedTemplates = [...authoredTemplates, ...(pin.templates ?? [])];
  bindStagedTemplates(dest, authored, stagedTemplates, OUTPUT_TYPE_SKILLS, rolesDrafts);
  stageCodeSkill({
    authored,
    dest,
    craftSkill: OUTPUT_TYPE_SKILLS.auto,
    packSkills: Object.values(OUTPUT_TYPE_SKILLS)
  });
  const links = linkStagedSkills(dest, verbatim);
  if (links.findings.length > 0) {
    throw new Error(`design pack: references a skill does not ship:\n${links.findings.join("\n")}`);
  }
  log(
    `[design-pack] skill links: ${links.rewrites} file-relative references made skill-root paths`
  );
  const findings = scanStagedText(dest, verbatim);
  if (findings.length > 0) {
    throw new Error(`design pack: host directives in staged files:\n${findings.join("\n")}`);
  }

  checkStagedTemplates(stagedTemplateEntries(dest, stagedTemplates, OUTPUT_TYPE_SKILLS), log);

  const readStaged = (rel) => {
    const abs = path.join(dest, rel);
    return existsSync(abs) ? readFileSync(abs, "utf8") : null;
  };
  const readUpstream = (rel) => {
    const abs = cachePath(root, pin, packFileKey(pin.designSystems?.source ?? "", rel));
    return existsSync(abs) ? readFileSync(abs, "utf8") : null;
  };
  const index = buildDesignPackIndex(
    pin,
    readStaged,
    readUpstream,
    authoredSystems,
    authoredTemplates
  );
  writeFileSync(path.join(dest, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  writeFileSync(path.join(dest, "NOTICE.md"), buildNotice(pin, authoredSystems));
  log(
    `[design-pack] staged ${files} upstream files + ${skills.length + 1} skills (with ${CODE_SKILL_ID}) into ${dest}`
  );
  return { staged: true, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const destArg = args.find((arg) => !arg.startsWith("--"));
  if (!destArg) {
    console.error("usage: stage-design-pack.mjs <runtimeDest> [--strict] [--roles-drafts=<dir>]");
    process.exit(1);
  }
  stageDesignPack({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    runtimeDest: path.resolve(destArg),
    strict: args.includes("--strict"),
    rolesDrafts: (() => {
      const flag = args.find((arg) => arg.startsWith("--roles-drafts="));
      return flag ? path.resolve(flag.slice("--roles-drafts=".length)) : null;
    })()
  }).catch((error) => {
    console.error(`[design-pack] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
