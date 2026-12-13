/**
 * `read_skill_file` resolves a path against the skill root, and only the skills a shared or part
 * file is staged into have the files it names. Each staged `.md` of a skill therefore gets its
 * backticked and linked paths checked here:
 *
 * - a path that resolves at the skill root stays as it is;
 * - a path that resolves only beside the file that names it (`brand-and-facts.md` from
 *   `references/workflow.md`) is rewritten to the skill-root path (`references/brand-and-facts.md`),
 *   except under `templates/`, whose paths are relative to the page copied into the chat;
 * - a path that resolves nowhere but is a pack path (`references/…`, `library/…`, …) or the name of
 *   a file some skill ships is a finding: that skill lacks a file its text sends the model to;
 * - anything else is a workspace path (`DESIGN.md`, `tokens.css`, `artifacts/…`) and is left alone.
 *
 * A token is rewritten or reported only when it is a whole path, never a sentence part; a token in a
 * code fence is rewritten only when it resolves, and never reported.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const TOKEN = /`([^`\n]+)`|\]\(([^)\s]+)\)/g;
const PATH_SHAPE = /^[\w@.+-]+(?:\/[\w@.+-]+)*\/?$/;
const EXTENSION = /\.[A-Za-z][A-Za-z0-9]{0,4}$/;
const FENCE = /^\s*(?:```|~~~)/;

/** Top folders of a skill: a path under one that resolves nowhere is a dangling reference. */
const PACK_PREFIX = /^(?:references|templates|library|clip|fonts)\//;

/** Files of the user's design system or draft folder, which never live in a skill. */
const WORKSPACE_FILES = new Set(["DESIGN.md", "tokens.css", "tokens.json", "icons.json"]);

/** The skill-relative path a token names, with its `#anchor` and `./` dropped (null: not a path). */
function tokenTarget(token) {
  const [bare] = token.split("#");
  if (!PATH_SHAPE.test(bare) || !(bare.includes("/") || EXTENSION.test(bare))) return null;
  const target = path.posix.normalize(bare).replace(/\/$/, "");
  return target.startsWith("../") || target === ".." || target === "." ? null : target;
}

/** What to do with one token of `file`: `ok`, `ignore`, `missing` or `{ rewrite }`. */
function judge(token, { file, has, knownNames }) {
  const target = tokenTarget(token);
  if (target === null) return "ignore";
  const bare = !target.includes("/");
  if (has(target)) return "ok";
  if (bare && WORKSPACE_FILES.has(target)) return "ignore";
  if (!file.startsWith("templates/")) {
    const beside = path.posix.join(path.posix.dirname(file), target);
    if (beside !== target && has(beside)) return { rewrite: beside };
  }
  return PACK_PREFIX.test(target) || knownNames.has(path.posix.basename(target))
    ? "missing"
    : "ignore";
}

/** `token` with its path part replaced by `to`, keeping a trailing `/` and `#anchor`. */
function withTarget(token, to) {
  const [bare, ...anchor] = token.split("#");
  const slash = bare.endsWith("/") ? "/" : "";
  return [`${to}${slash}`, ...anchor].join("#");
}

/**
 * One staged text checked and rewritten.
 * `has(rel)` tells whether a skill-root path (file or folder) exists; `knownNames` are the
 * basenames of the files any skill ships under `references/`.
 *
 * @returns {{ text: string, rewrites: number, missing: string[] }}
 */
export function linkSkillText(text, { file, has, knownNames }) {
  let rewrites = 0;
  const missing = [];
  let fenced = false;
  const lines = text.split("\n").map((line, i) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      return line;
    }
    return line.replace(TOKEN, (whole, code, link) => {
      const token = code ?? link;
      const verdict = judge(token, { file, has, knownNames });
      if (verdict === "missing" && !fenced) missing.push(`${file}:${i + 1}: ${token}`);
      if (typeof verdict === "string") return whole;
      rewrites++;
      const next = withTarget(token, verdict.rewrite);
      return code !== undefined ? `\`${next}\`` : `](${next})`;
    });
  });
  return { text: lines.join("\n"), rewrites, missing };
}

/** Every file below `dir`, as `/`-separated paths relative to it. */
function walk(dir, base = "") {
  return readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((entry) => {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    return entry.isDirectory() ? walk(dir, rel) : [rel];
  });
}

/** Every file of the skill and every folder above one. */
function pathSet(files) {
  const all = new Set(files);
  for (const file of files) {
    for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) {
      all.add(dir);
    }
  }
  return all;
}

/**
 * Check and rewrite the markdown of every staged skill (`dest` = `<runtime>/design-pack`);
 * `verbatim` holds the staged paths (relative to `dest`) that must stay byte for byte.
 *
 * @returns {{ rewrites: number, findings: string[] }}
 */
export function linkStagedSkills(dest, verbatim = new Set()) {
  const skillsDir = path.join(dest, "skills");
  const skills = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const trees = skills.map((e) => ({ id: e.name, files: walk(path.join(skillsDir, e.name)) }));
  const knownNames = new Set(
    trees.flatMap(({ files }) =>
      files.filter((f) => f.startsWith("references/")).map((f) => path.posix.basename(f))
    )
  );
  let rewrites = 0;
  const findings = [];
  for (const { id, files } of trees) {
    const known = pathSet(files);
    for (const file of files.filter((f) => f.endsWith(".md"))) {
      if (verbatim.has(`skills/${id}/${file}`)) continue;
      const abs = path.join(skillsDir, id, file);
      const before = readFileSync(abs, "utf8");
      const out = linkSkillText(before, { file, has: (rel) => known.has(rel), knownNames });
      if (out.text !== before) writeFileSync(abs, out.text);
      rewrites += out.rewrites;
      findings.push(...out.missing.map((line) => `skills/${id}/${line}`));
    }
  }
  return { rewrites, findings };
}
