/**
 * Whether a String Catalog's uncommitted diff is only what an `xcodebuild`
 * writes from the committed Swift source: key order, `extractionState`, and
 * `comment` fields copied from `comment:` arguments. Such a diff belongs to no
 * session's change, so whoever finds it commits it on its own
 * (docs/Localization.md, *Editing a String Catalog*). Anything else — a new or
 * removed key, a changed translation, a comment the committed source does not
 * carry — belongs to the change that caused it and is reported as blocking.
 *
 * `node scripts/release/xcstrings-sync-check.mjs [catalog…]` checks the given
 * catalogs, or every changed one; exit 0 means every changed catalog is sync.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT, STRING_CATALOGS } from "./l10n-catalog-strings.mjs";

/** Per-key fields an Xcode build derives from the source. */
const SYNC_FIELDS = new Set(["comment", "extractionState"]);

function withoutSyncFields(entry) {
  return Object.fromEntries(
    Object.entries(entry ?? {}).filter(([field]) => !SYNC_FIELDS.has(field))
  );
}

/** JSON with object keys sorted, so key order never counts as a change. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Xcode joins the comments of every call site of one key with a newline. */
function commentParts(comment) {
  return typeof comment === "string" ? comment.split("\n").filter((part) => part.length > 0) : [];
}

/**
 * Classify `after` against `before` (both parsed `.xcstrings`).
 * `commentInSource(text)` answers whether the committed source carries that
 * `comment:` text.
 */
export function classifyCatalogDiff(before, after, commentInSource) {
  const blocking = [];
  const synced = [];
  const { strings: beforeStrings = {}, ...beforeTop } = before;
  const { strings: afterStrings = {}, ...afterTop } = after;
  if (canonical(beforeTop) !== canonical(afterTop)) {
    blocking.push({ key: null, reason: "catalog header changed" });
  }
  for (const key of Object.keys(beforeStrings)) {
    if (!Object.hasOwn(afterStrings, key)) blocking.push({ key, reason: "key removed" });
  }
  for (const [key, entry] of Object.entries(afterStrings)) {
    if (!Object.hasOwn(beforeStrings, key)) {
      blocking.push({ key, reason: "key added" });
      continue;
    }
    const previous = beforeStrings[key];
    if (canonical(withoutSyncFields(previous)) !== canonical(withoutSyncFields(entry))) {
      blocking.push({ key, reason: "translation changed" });
      continue;
    }
    const known = new Set(commentParts(previous?.comment));
    const foreign = commentParts(entry?.comment).filter(
      (part) => !known.has(part) && !commentInSource(part)
    );
    if (foreign.length > 0) {
      blocking.push({
        key,
        reason: `comment not in committed source: ${JSON.stringify(foreign[0])}`
      });
      continue;
    }
    if (canonical(previous) !== canonical(entry)) synced.push(key);
  }
  return { sync: blocking.length === 0, synced, blocking };
}

function git(args, root) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** Whether a tracked Swift file at HEAD contains `text` as a `comment:` argument. */
function committedSwiftComment(root) {
  const cache = new Map();
  return (text) => {
    if (!cache.has(text)) {
      try {
        git(
          ["grep", "-q", "-F", "-e", `comment: ${JSON.stringify(text)}`, "HEAD", "--", "*.swift"],
          root
        );
        cache.set(text, true);
      } catch {
        // `git grep -q` exits 1 when nothing matches.
        cache.set(text, false);
      }
    }
    return cache.get(text);
  };
}

function changedCatalogs(root) {
  const changed = new Set(
    git(["diff", "--name-only", "HEAD", "--", ...STRING_CATALOGS], root).split("\n")
  );
  return STRING_CATALOGS.filter((file) => changed.has(file));
}

export function checkWorkingTree(files, root = REPO_ROOT) {
  const commentInSource = committedSwiftComment(root);
  return files.map((file) => {
    const absolute = path.join(root, file);
    if (!existsSync(absolute)) {
      return {
        file,
        sync: false,
        synced: [],
        blocking: [{ key: null, reason: "catalog deleted" }]
      };
    }
    const before = JSON.parse(git(["show", `HEAD:${file}`], root));
    const after = JSON.parse(readFileSync(absolute, "utf8"));
    return { file, ...classifyCatalogDiff(before, after, commentInSource) };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : changedCatalogs(REPO_ROOT);
  if (files.length === 0) console.log("no String Catalog changed");
  let allSync = true;
  for (const result of checkWorkingTree(files)) {
    allSync &&= result.sync;
    if (result.sync) {
      console.log(`sync\t${result.file}\t${result.synced.length} keys`);
      continue;
    }
    console.log(`not sync\t${result.file}`);
    for (const { key, reason } of result.blocking)
      console.log(`  ${key ?? "(catalog)"}\t${reason}`);
  }
  process.exitCode = allSync ? 0 : 1;
}
