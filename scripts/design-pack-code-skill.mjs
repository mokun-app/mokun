/**
 * The code surface's design skill (`design-code`), staged from the pack's own
 * material instead of kept as a second copy: the type-neutral `shared/` notes
 * and a few `parts/` are read from the authored sources and rewritten for a
 * surface that has no Design tab, no artifact tools and no page preview, and
 * the craft notes are taken from the staged pin. Only `code-skill/SKILL.md`
 * (the code-specific body) is written by hand.
 *
 * Every rewrite names the exact text it replaces and fails staging when that
 * text is gone or occurs twice, so an edit of a shared note can never leave the
 * code variant carrying a stale or half-replaced sentence. A finished text that
 * still names a chat-only tool, path or tab fails staging too
 * (`codeSurfaceFindings`).
 *
 * The skill is `mode: code`: pack skills for the Design tab are `mode: chat`
 * and the code surface never sees them.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { BUILD_FROM_MOCKUP_BRIEF } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-handoff-brief.ts")
);

export const CODE_SKILL_ID = "design-code";
export const CODE_SKILL_SOURCE = "code-skill/SKILL.md";

/** The line of the authored skill that takes the hand-off's build brief (one source: `design-handoff-brief.ts`). */
export const BUILD_BRIEF_MARKER = "{{build-from-mockup-brief}}";

/** Craft notes (pinned, staged for every output type's skill) the code skill carries. */
export const CODE_CRAFT_NOTES = [
  "anti-ai-slop.md",
  "color.md",
  "state-coverage.md",
  "accessibility-baseline.md",
  "typography-hierarchy.md",
  "typography.md",
  "animation-discipline.md"
];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` as a pattern that matches it across the notes' hard-wrapped lines. */
const wrapped = (text) => new RegExp(escape(text).replace(/\s+/g, "\\s+"));

function replaceOnce(text, find, replacement, label) {
  const pattern = typeof find === "string" ? wrapped(find) : find;
  const global = new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`);
  const hits = [...text.matchAll(global)];
  if (hits.length !== 1) {
    throw new Error(
      `design pack: code skill edit "${label}" matched ${hits.length} times, expected 1`
    );
  }
  return text.replace(pattern, () => replacement);
}

/** The top-level bullet that starts with `lead`, with its indented continuation lines. */
const bulletPattern = (lead, trailing = "") =>
  new RegExp(`^- ${escape(lead)}[^\\n]*(?:\\n {2}[^\\n]*)*${trailing}`, "m");

const dropBullet = (text, lead) =>
  replaceOnce(text, bulletPattern(lead, "\\n"), "", `drop ${lead}`);

const replaceBullet = (text, lead, replacement) =>
  replaceOnce(text, bulletPattern(lead), replacement, `bullet ${lead}`);

/** Everything from the line starting with `from` up to (not including) the line starting with `to`. */
function replaceBetween(text, from, to, replacement) {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  if (start < 0 || end < 0 || text.indexOf(from, start + 1) >= 0) {
    throw new Error(`design pack: code skill section "${from}" … "${to}" not found exactly once`);
  }
  return `${text.slice(0, start)}${replacement}${text.slice(end)}`;
}

const BEFORE_RENDER_CHECK = "1. **The render check.**";
const BEFORE_LOOK = "2. **Look at it.**";

/**
 * The code variant of each source: where it is read from, the name it is
 * staged under and its rewrites. A source with none is staged as it is.
 */
export const CODE_REFERENCES = [
  {
    from: "shared/anti-generic.md",
    edits: [
      (text) =>
        replaceOnce(
          text,
          " (`brand-and-facts.md`)",
          " (in a repository, its own logo and image files)",
          "brand pointer"
        ),
      (text) =>
        replaceOnce(
          text,
          " The exception is a 3D object skill's scene, whose subject is modelled from geometry in code.",
          "",
          "3D exception"
        ),
      (text) =>
        replaceOnce(
          text,
          " Animation pieces follow their skill's motion rules instead.",
          "",
          "motion pointer"
        ),
      (text) => replaceOnce(text, " (`workflow.md`, ground the design)", "", "workflow pointer")
    ]
  },
  {
    from: "shared/critique.md",
    edits: [
      (text) =>
        replaceBetween(
          text,
          "Weighting by output:",
          "## The report",
          [
            "Weighting by what it is:",
            "",
            "- A product screen or component: function and craft first — every real state (empty, loading,",
            "  error), tap targets of at least 44 px, believable content, the product's own components.",
            "- A landing or marketing page: function and hierarchy first — the first screen says what it is",
            "  and what to do.",
            "- A dashboard: function first — the most important number is found first, every chart answers",
            "  one question.",
            "- A mockup of something new: craft and originality too — one deliberate decision, values that",
            "  pass contrast.",
            "",
            ""
          ].join("\n")
        )
    ]
  },
  {
    from: "shared/design-directions.md",
    edits: [
      (text) =>
        replaceOnce(
          text,
          "(the first screen or two slides) in the same artifact folder",
          "(the first screen) in the same mockup folder (`.mokun/mockups/<name>/`)",
          "variant folder"
        ),
      (text) =>
        replaceBetween(
          text,
          "## Fit by format",
          "Whatever the direction",
          [
            "## Fit by format",
            "",
            "- Websites and landing pages: 3, 5, 11, 17; 6 when the experience is the product.",
            "- Data-heavy pages and dashboards: 2, 4, 10, 16.",
            "- Covers and campaign pages: 9, 12, 13, 15, 18.",
            "",
            ""
          ].join("\n")
        ),
      (text) =>
        replaceOnce(
          text,
          "the rest of the pack still applies",
          "the rest of this skill still applies",
          "pack wording"
        )
    ]
  },
  {
    from: "shared/verification.md",
    edits: [
      (text) =>
        replaceBetween(
          text,
          BEFORE_RENDER_CHECK,
          BEFORE_LOOK,
          [
            "1. **The automatic checks.** After a write Mokun runs its checks and reports them as",
            "   `[AUTO VERIFY]`; fix what they report as failing first. Silence is not proof of a good",
            "   look: continue with the steps below.",
            ""
          ].join("\n")
        ),
      (text) =>
        replaceOnce(
          text,
          'Run `workspace_browser_verify` with `html_path` set to the page and `mode: "inspect"`',
          'Run `workspace_browser_verify` with `mode: "inspect"` and `html_path` set to a static page (only that page\'s own folder is served) or `url` set to the running product or to a server rooted at the repository root',
          "inspect call"
        ),
      (text) =>
        replaceOnce(
          text,
          /\s*\(a deck: `screenshot: true`[\s\S]*?opens slide N\)/,
          "",
          "deck contact sheets"
        ),
      (text) =>
        replaceOnce(
          text,
          "`document.querySelectorAll('[data-slide]').length === 12` for a deck",
          "`document.querySelectorAll('[role=\"tab\"]').length === 3` for three tabs",
          "structure example"
        ),
      (text) =>
        replaceOnce(
          text,
          "\n\nWhen a check fails:",
          [
            "",
            "8. **Beside the product.** For a change or mockup next to existing screens, open the real",
            "   route with `browser`, `screenshot` it and compare: same components, spacing, type and",
            "   colors, no look the product does not have.",
            "",
            "When a check fails:"
          ].join("\n"),
          "product comparison"
        )
    ]
  },
  {
    from: "parts/page-tokens.md",
    edits: [
      (text) =>
        replaceBullet(
          text,
          "**Link, never copy or retype.**",
          [
            "- **Link, never copy or retype.** Link the token stylesheet in `<head>`, before the page's own",
            "  `<style>`, by a path relative to the page: the notice lists workspace paths, so work the",
            "  relative path out from the page's folder. Refer to logos and assets the same way (`<img src>`).",
            "  Never paste the stylesheet into the page and never write its values as literals. The files stay",
            "  where they are, so a page in another folder is opened from a server rooted at the repository",
            "  root."
          ].join("\n")
        ),
      (text) =>
        replaceBullet(
          text,
          "**Colors drawn by script**",
          [
            "- **Colors drawn by script** (canvas, chart libraries, WebGL, `el.style`) come from the roles",
            "  too, never from literals: read them with",
            '  `getComputedStyle(document.documentElement).getPropertyValue("--accent")` when you draw.'
          ].join("\n")
        ),
      (text) =>
        replaceBullet(
          text,
          "**Faded text**",
          [
            "- **Faded text** (ink at an alpha, a dimmed element) is not AA in every system: take a tier the",
            "  system defines — `var(--fg-2)`, `var(--muted)` — instead."
          ].join("\n")
        ),
      (text) => dropBullet(text, "**A template's tokens:**"),
      (text) => dropBullet(text, "**Components from a slide deck:**"),
      (text) =>
        replaceBullet(
          text,
          "A read-only folder named in the brief",
          "- The repository is the code to match: read its tokens and components with `workspace_read` before you choose a value."
        ),
      (text) =>
        replaceOnce(
          text,
          "The user fine-tunes the page through the roles (the Design tab's Controls). ",
          "",
          "tweaks sentence"
        )
    ]
  },
  { from: "parts/color-science.md", edits: [] }
];

/** Chat-only vocabulary: artifact tools and folder, the Design tab, its Canvas and Tweaks. */
const CHAT_ONLY = [
  /\b[a-z]+_artifacts?\b/,
  /\bartifacts\//,
  /\bDesign tab\b/,
  /\bCanvas\b/,
  /\bTweaks\b/,
  /\b__mokunColor\b/
];

/**
 * Lines of a staged text that name something the code surface does not have
 * (`[]` when clean): the chat-only vocabulary, or the id of a pack skill
 * (`packSkills`) — those are `mode: chat` and cannot be loaded here.
 */
export function codeSurfaceFindings(text, packSkills = []) {
  const skillIds = packSkills.map((id) => new RegExp(`(?<![\\w-])${escape(id)}(?![\\w-])`));
  return text
    .split(/\r?\n/)
    .flatMap((line, i) =>
      [...CHAT_ONLY, ...skillIds].some((re) => re.test(line))
        ? [`${i + 1}: ${line.trim().slice(0, 120)}`]
        : []
    );
}

/**
 * The code skill's files, keyed by path inside `skills/design-code/`.
 * `readCraft(file)` returns a staged craft note's text (or null); `packSkills`
 * are the ids of the Design tab's skills, which none of the text may name.
 */
export function buildCodeSkillFiles({ authored, readCraft, packSkills = [] }) {
  const files = new Map();
  const skillSource = path.join(authored, CODE_SKILL_SOURCE);
  if (!existsSync(skillSource)) throw new Error(`design pack: ${CODE_SKILL_SOURCE} missing`);
  files.set(
    "SKILL.md",
    replaceOnce(
      readFileSync(skillSource, "utf8"),
      new RegExp(`^ +${escape(BUILD_BRIEF_MARKER)}$`, "m"),
      BUILD_FROM_MOCKUP_BRIEF.map((line) => `   ${line}`).join("\n"),
      "build brief"
    )
  );
  for (const { from, edits } of CODE_REFERENCES) {
    const source = path.join(authored, from);
    if (!existsSync(source)) throw new Error(`design pack: ${from} missing`);
    files.set(
      `references/${path.basename(from)}`,
      edits.reduce((text, edit) => edit(text), readFileSync(source, "utf8"))
    );
  }
  for (const note of CODE_CRAFT_NOTES) {
    const text = readCraft(note);
    if (text === null) throw new Error(`design pack: craft note ${note} is not staged`);
    files.set(`references/craft/${note}`, text);
  }
  for (const [file, text] of files) {
    const findings = codeSurfaceFindings(text, packSkills);
    if (findings.length > 0) {
      throw new Error(
        `design pack: code skill ${file} names what the code surface lacks:\n${findings.join("\n")}`
      );
    }
  }
  return files;
}

/**
 * Write the code skill into a staged pack (`dest` = `<runtime>/design-pack`).
 * Craft notes are read from `craftSkill`'s staged references, so call this
 * after the pinned files are staged. Returns the number of files written.
 */
export function stageCodeSkill({ authored, dest, craftSkill, packSkills }) {
  const craftDir = path.join(dest, "skills", craftSkill, "references", "craft");
  const files = buildCodeSkillFiles({
    authored,
    packSkills,
    readCraft: (note) => {
      const file = path.join(craftDir, note);
      return existsSync(file) ? readFileSync(file, "utf8") : null;
    }
  });
  const skillDir = path.join(dest, "skills", CODE_SKILL_ID);
  for (const [rel, text] of files) {
    const target = path.join(skillDir, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return files.size;
}
