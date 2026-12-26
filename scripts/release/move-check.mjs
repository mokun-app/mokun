#!/usr/bin/env node
/**
 * Checks what the compiler does not see when files are moved:
 *
 * - a moved file whose content changed beyond its module specifiers (a move
 *   that also edits is no longer a move), or changed so much that git lists it
 *   as removed,
 * - the old path of a moved file still written somewhere (tests that name
 *   source files, docs, scripts, baselines),
 * - a `vi.mock("./x")` that names no file: it mocks nothing and says nothing.
 *
 *   node scripts/release/move-check.mjs [--base <rev>]
 *
 * Compares `<rev>` (default `HEAD`) with the working tree, so it runs before
 * the commit of a move and, with `--base`, over a finished range.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

import { allNodes, parseSource } from "./source-ast.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const SOURCE_FILE = /\.(ts|tsx|mts|mjs|js)$/;
const TEST_FILE = /\.test\.(ts|tsx|mts|mjs)$/;
const MOCK_CALLS = new Set(["mock", "doMock", "unmock", "doUnmock", "importActual", "importMock"]);

function isModuleLoadCall(node) {
  if (!ts.isCallExpression(node) || node.arguments.length === 0) return false;
  const callee = node.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (ts.isIdentifier(callee) && callee.text === "require") return true;
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === "vi" &&
    MOCK_CALLS.has(callee.name.text)
  );
}

/** Every string literal that names a module in `sf`, as `{ node, declaration }`. */
function moduleSpecifierNodes(sf) {
  const found = [];
  for (const node of allNodes(sf)) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      found.push({ node: node.moduleSpecifier, declaration: node });
    } else if (isModuleLoadCall(node) && ts.isStringLiteralLike(node.arguments[0])) {
      found.push({ node: node.arguments[0], declaration: undefined });
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "URL" &&
      node.arguments?.length === 2 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text.startsWith(".")
    ) {
      found.push({ node: node.arguments[0], declaration: undefined });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      found.push({ node: node.argument.literal, declaration: undefined });
    }
  }
  return found;
}

const squeeze = (text) => text.replace(/\s+/g, "").replace(/,(?=[)}\]])/g, "");

/**
 * What a file says apart from where its modules live: the import and
 * re-export declarations with their specifier blanked, sorted, and the rest of
 * the text with every other module specifier blanked. Whitespace and trailing
 * commas are dropped, so a formatter re-wrapping a longer path changes nothing.
 */
export function moveInvariantText(text, fileName = "source.ts") {
  const sf = parseSource(text, fileName);
  const blanks = [];
  const declarations = [];
  for (const { node, declaration } of moduleSpecifierNodes(sf)) {
    if (!declaration) {
      blanks.push([node.getStart(sf), node.getEnd()]);
      continue;
    }
    const start = declaration.getStart(sf);
    const before = text.slice(start, node.getStart(sf));
    const after = text.slice(node.getEnd(), declaration.getEnd());
    declarations.push({ start, end: declaration.getEnd(), text: squeeze(`${before}""${after}`) });
  }
  const cuts = [
    ...blanks.map(([start, end]) => ({ start, end, replacement: '""' })),
    ...declarations.map(({ start, end }) => ({ start, end, replacement: "" }))
  ].sort((a, b) => b.start - a.start);
  let body = text;
  for (const { start, end, replacement } of cuts) {
    body = body.slice(0, start) + replacement + body.slice(end);
  }
  return {
    imports: declarations.map((declaration) => declaration.text).sort(),
    body: squeeze(body)
  };
}

/** True when two versions of a file differ only in module specifiers and layout. */
export function isPureMove(before, after, fileName = "source.ts") {
  if (!SOURCE_FILE.test(fileName)) return before === after;
  const a = moveInvariantText(before, fileName);
  const b = moveInvariantText(after, fileName);
  return a.body === b.body && a.imports.join("\n") === b.imports.join("\n");
}

function resolveModule(fromAbs, specifier) {
  const base = path.resolve(path.dirname(fromAbs), specifier);
  const stem = base.replace(/\.(js|mjs)$/, "");
  return [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    `${stem}.mts`,
    `${stem}.mjs`,
    `${stem}.js`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx")
  ].some((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/** Relative `vi.mock`-family paths in a test file that name no module, as `{ specifier, line }`. */
export function danglingMockPaths(abs, text = readFileSync(abs, "utf8")) {
  const sf = parseSource(text, abs);
  const found = [];
  for (const node of allNodes(sf)) {
    if (!isModuleLoadCall(node) || !ts.isPropertyAccessExpression(node.expression)) continue;
    const arg = node.arguments[0];
    if (!ts.isStringLiteralLike(arg) || !arg.text.startsWith(".")) continue;
    if (resolveModule(abs, arg.text)) continue;
    found.push({
      specifier: arg.text,
      line: sf.getLineAndCharacterOfPosition(arg.getStart(sf)).line + 1
    });
  }
  return found;
}

function walkTests(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkTests(abs, out);
    else if (TEST_FILE.test(name)) out.push(abs);
  }
  return out;
}

function git(args, cwd = REPO_ROOT) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** Files git sees as renamed between `base` and the working tree, as `{ from, to }`. */
export function renamedFiles(base, cwd = REPO_ROOT) {
  return git(["diff", "-M50%", "--name-status", "--diff-filter=R", "-z", base], cwd)
    .split("\0")
    .reduce((rows, field, index, fields) => {
      if (/^R\d*$/.test(field)) rows.push({ from: fields[index + 1], to: fields[index + 2] });
      return rows;
    }, []);
}

const WORD = /[A-Za-z0-9_-]/;
/** After a file stem, a `/` means a folder of the same name, not the file. */
const WORD_OR_SEGMENT = /[A-Za-z0-9_/-]/;

/** Calibration packs hold invented sample text; a path in them is data, not a reference. */
const SAMPLE_DATA = /\/embeddings\/calibration\//;

/**
 * Lines of `text` that still write `needle` as a whole path segment run. `movedTo` is the
 * new stem when it only extends the old one (`a/list` → `a/list.generated`): that spelling
 * is the new path, not a stale one.
 */
export function mentionsOf(needle, text, movedTo = "") {
  const extended = movedTo.startsWith(needle) ? movedTo : "";
  const lines = [];
  text.split("\n").forEach((line, index) => {
    let at = line.indexOf(needle);
    while (at >= 0) {
      const before = line[at - 1] ?? "";
      const after = line[at + needle.length] ?? "";
      const isNewPath = extended !== "" && line.startsWith(extended, at);
      if (!isNewPath && !WORD.test(before) && !WORD_OR_SEGMENT.test(after)) {
        lines.push(index + 1);
        break;
      }
      at = line.indexOf(needle, at + 1);
    }
  });
  return lines;
}

/**
 * Source files that are gone without a rename. In a move this is a file git no
 * longer pairs with its new place because too much of it changed.
 */
export function removedFiles(base, cwd = REPO_ROOT) {
  return git(["diff", "-M50%", "--name-only", "--diff-filter=D", "-z", base], cwd)
    .split("\0")
    .filter((file) => SOURCE_FILE.test(file));
}

/** The path a moved file was known by inside its package: `packages/x/src/a/b.ts` → `a/b`. */
export function packageRelativeStem(repoPath) {
  return repoPath.replace(/^(packages|apps)\/[^/]+\/src\//, "").replace(/\.[a-z]+$/, "");
}

function staleMentions(renames, cwd) {
  const found = [];
  for (const { from, to } of renames) {
    const needle = packageRelativeStem(from);
    if (needle === packageRelativeStem(to) || !needle.includes("/")) continue;
    let hits = "";
    try {
      hits = git(["grep", "-l", "-F", "-z", needle], cwd);
    } catch {
      continue; // git grep exits 1 when nothing matches
    }
    for (const file of hits.split("\0").filter(Boolean)) {
      if (SAMPLE_DATA.test(`/${file}`)) continue;
      const lines = mentionsOf(
        needle,
        readFileSync(path.join(cwd, file), "utf8"),
        packageRelativeStem(to)
      );
      if (lines.length) found.push({ needle, file, lines });
    }
  }
  return found;
}

/** Runs all three checks for `base` against the working tree of `cwd`. */
export function checkMoves(base = "HEAD", cwd = REPO_ROOT) {
  const renames = renamedFiles(base, cwd);
  const edited = renames
    .filter(({ from, to }) => {
      const before = git(["show", `${base}:${from}`], cwd);
      return !isPureMove(before, readFileSync(path.join(cwd, to), "utf8"), to);
    })
    .map(({ from, to }) => `${from} -> ${to}`);
  const mocks = ["packages", "apps", "scripts"]
    .map((dir) => path.join(cwd, dir))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => walkTests(dir))
    .flatMap((abs) =>
      danglingMockPaths(abs).map(
        ({ specifier, line }) => `${path.relative(cwd, abs)}:${line} ${specifier}`
      )
    );
  return {
    renames,
    edited,
    removed: removedFiles(base, cwd),
    mentions: staleMentions(renames, cwd),
    mocks
  };
}

function main() {
  const at = process.argv.indexOf("--base");
  const base = at >= 0 ? process.argv[at + 1] : "HEAD";
  const { renames, edited, removed, mentions, mocks } = checkMoves(base);
  console.log(`moved files since ${base}: ${renames.length}`);
  if (edited.length) {
    console.log(`\nmoved and edited (only module paths may change in a move):`);
    for (const row of edited) console.log(`  ${row}`);
  }
  if (removed.length) {
    console.log(`\nremoved without a new place (deleted, or moved and rewritten):`);
    for (const row of removed) console.log(`  ${row}`);
  }
  if (mentions.length) {
    console.log(`\nold path still written:`);
    for (const { needle, file, lines } of mentions) {
      console.log(`  ${needle}  in ${file}:${lines.slice(0, 5).join(",")}`);
    }
  }
  if (mocks.length) {
    console.log(`\nvi.mock paths that name no module:`);
    for (const row of mocks) console.log(`  ${row}`);
  }
  if (edited.length || removed.length || mentions.length || mocks.length) process.exitCode = 1;
  else console.log("moves are clean");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
