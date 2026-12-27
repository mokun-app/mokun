/**
 * One parse of the handwritten TypeScript product sources, shared by the AST
 * ratchets in `structural-debt.inventory.test.ts`:
 *   - function length (≥ FUNCTION_LENGTH_THRESHOLD lines, baselined; the Tauri
 *     shell's Rust functions join it through `rust-source-scan.mjs`),
 *   - history markers in comments (dates, tracker sections, finding ids),
 *   - numeric provenance (named numeric constants need an `@provenance` tag),
 *   - wiring hooks (an optional `*Deps`/`*Options`/… member production never sets).
 * `node scripts/release/product-source-scan.mjs --write-baseline` rewrites the
 * function-length baseline (`npm run lint:function-length:baseline`);
 * `--write-numeric-baseline` rewrites the untagged-constant baseline
 * (`npm run lint:numeric-provenance:baseline`); `--write-source-rules-baseline`
 * rewrites the per-file counts of the detectors in `product-source-rules.mjs`
 * (`npm run lint:source-rules:baseline`).
 */

import ts from "typescript";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  NOT_NOTICE_SOURCES,
  mokunEnvReads,
  findUnusedExports,
  humanTextCuts,
  isHumanTextLayer,
  localLimitConstants,
  noticeMarkers,
  rawToolArgumentParses,
  testEnvironmentBranches,
  timerLiterals
} from "./product-source-rules.mjs";
import { rustFunctionLengths } from "./rust-source-scan.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/** @provenance contract — the function size rule in the root AGENTS.md */
export const FUNCTION_LENGTH_THRESHOLD = 81;
export const FUNCTION_LENGTH_BASELINE_PATH = path.join(
  REPO_ROOT,
  "packages/runtime/src/function-length.baseline.json"
);
export const NUMERIC_PROVENANCE_BASELINE_PATH = path.join(
  REPO_ROOT,
  "packages/runtime/src/numeric-provenance.baseline.json"
);

export const SOURCE_RULES_BASELINE_PATH = path.join(
  REPO_ROOT,
  "packages/runtime/src/source-rules.baseline.json"
);

const PRODUCT_ROOTS = [
  "packages/runtime/src",
  "packages/host/src",
  "packages/core/src",
  "apps/tauri-gui/src",
  "apps/tui/src"
];
const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "Resources",
  "Fixtures",
  "test",
  "test-support",
  "__snapshots__"
]);

const isProductTs = (name) =>
  /\.tsx?$/.test(name) && !/\.(test|generated)\.tsx?$|\.d\.ts$/.test(name);

function walk(dir, out, accept = isProductTs) {
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      walk(abs, out, accept);
    } else if (accept(name)) {
      out.push(abs);
    }
  }
}

/** Absolute paths of the handwritten product `.ts`/`.tsx` files, sorted. */
export function listProductTsFiles(root = REPO_ROOT) {
  const files = [];
  for (const rel of PRODUCT_ROOTS) walk(path.join(root, rel), files);
  return files.sort();
}

/** Object keys of the product's JSON data files (a config default shipped as data sets its members). */
function productJsonKeys(root) {
  const files = [];
  for (const rel of PRODUCT_ROOTS)
    walk(path.join(root, rel), files, (name) => name.endsWith(".json"));
  const keys = new Set();
  const collect = (value) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        keys.add(key);
        collect(child);
      }
    }
  };
  for (const file of files) {
    // A tsconfig with comments or a deliberately broken sample is not data.
    const text = readFileSync(file, "utf8");
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      continue;
    }
    collect(parsed);
  }
  return keys;
}

function parse(file, text) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

// ---------------------------------------------------------------- functions

const SKIP_WRAPPERS = new Set([
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.SatisfiesExpression,
  ts.SyntaxKind.NonNullExpression,
  ts.SyntaxKind.TypeAssertionExpression
]);

function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  );
}

function unwrap(node) {
  let current = node;
  while (current && SKIP_WRAPPERS.has(current.kind)) current = current.expression;
  return current;
}

function calleeLabel(call, sf) {
  const callee = unwrap(call.expression);
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return callee.getText(sf).slice(0, 24);
}

/** Name of a function-like node, from its declaration or the binding that holds it. */
function functionLabel(node, ancestors, sf) {
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (ts.isGetAccessorDeclaration(node)) return `get ${node.name.getText(sf)}`;
  if (ts.isSetAccessorDeclaration(node)) return `set ${node.name.getText(sf)}`;
  if (node.name) return node.name.getText(sf);
  let index = ancestors.length - 1;
  while (index >= 0 && SKIP_WRAPPERS.has(ancestors[index].kind)) index -= 1;
  const holder = ancestors[index];
  if (!holder) return "~anon";
  if (
    (ts.isVariableDeclaration(holder) ||
      ts.isPropertyAssignment(holder) ||
      ts.isPropertyDeclaration(holder)) &&
    unwrap(holder.initializer) === node
  ) {
    return holder.name.getText(sf);
  }
  if (ts.isBinaryExpression(holder) && holder.right === node) {
    return holder.left.getText(sf).slice(0, 40);
  }
  if (ts.isExportAssignment(holder)) return "default";
  if ((ts.isCallExpression(holder) || ts.isNewExpression(holder)) && holder.expression !== node) {
    return `~${calleeLabel(holder, sf)}`;
  }
  if (ts.isJsxExpression(holder) && ts.isJsxAttribute(ancestors[index - 1] ?? holder)) {
    return `~${ancestors[index - 1].name.getText(sf)}`;
  }
  return "~anon";
}

/** A named non-function holder (class, namespace, binding of an object) scopes what it contains. */
function containerLabel(node, sf) {
  if ((ts.isClassDeclaration(node) || ts.isClassExpression(node)) && node.name) {
    return node.name.text;
  }
  if (ts.isModuleDeclaration(node)) return node.name.getText(sf);
  if (
    (ts.isVariableDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isPropertyDeclaration(node)) &&
    node.initializer &&
    !isFunctionLike(unwrap(node.initializer))
  ) {
    return node.name.getText(sf);
  }
  return undefined;
}

/**
 * Functions of a source file with their length in lines (start of the node to its end).
 * Keys are `outer.Class.method>inner`-style name paths, so they survive line shifts;
 * unnamed callbacks are `~callee` / `~anon`, and a repeated key gets `#2`, `#3`…
 */
export function measureFunctions(sf, minLength = 1) {
  const found = [];
  const used = new Map();
  const ancestors = [];
  const join = (scope, inFunction, label) =>
    scope ? `${scope}${inFunction ? ">" : "."}${label}` : label;
  function visit(node, scope, inFunction) {
    let childScope = scope;
    let childInFunction = inFunction;
    if (isFunctionLike(node)) {
      const own = join(scope, inFunction, functionLabel(node, ancestors, sf));
      const seen = (used.get(own) ?? 0) + 1;
      used.set(own, seen);
      childScope = seen > 1 ? `${own}#${seen}` : own;
      childInFunction = true;
      if (node.body) {
        const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
        if (end - start + 1 >= minLength) found.push({ key: childScope, length: end - start + 1 });
      }
    } else {
      const label = containerLabel(node, sf);
      if (label) {
        childScope = join(scope, inFunction, label);
        childInFunction = false;
      }
    }
    ancestors.push(node);
    ts.forEachChild(node, (child) => visit(child, childScope, childInFunction));
    ancestors.pop();
  }
  visit(sf, "", false);
  return found;
}

// ----------------------------------------------------------------- comments

/**
 * Every comment of a source file as `{ line, text }`, string and template
 * contents excluded: only the gaps between AST children can hold comments, and
 * those gaps hold punctuation and keywords only, so scanning them is safe.
 */
export function extractComments(sf) {
  const text = sf.text;
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    sf.languageVariant,
    undefined,
    undefined
  );
  const comments = [];
  const seen = new Set();
  function gap(start, end) {
    if (end <= start) return;
    scanner.setText(text, start, end - start);
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
      if (
        kind !== ts.SyntaxKind.SingleLineCommentTrivia &&
        kind !== ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        continue;
      }
      const pos = scanner.getTokenStart();
      if (seen.has(pos)) continue;
      seen.add(pos);
      comments.push({
        line: sf.getLineAndCharacterOfPosition(pos).line + 1,
        text: scanner.getTokenText()
      });
    }
  }
  function visit(node) {
    if (node.kind < ts.SyntaxKind.FirstNode) return;
    let cursor = node.pos;
    ts.forEachChild(node, (child) => {
      gap(cursor, child.getStart(sf));
      cursor = child.end;
      visit(child);
    });
    gap(cursor, node.end);
  }
  visit(sf);
  return comments;
}

/**
 * History in a comment: dates, tracker sections, phases, finding / issue ids,
 * "used to <verb>" narration.
 * Short ids are matched by shape (`(R7)`, `audit B4`, `n15`, `CQ-S-02`, `bug #1066`)
 * so labels such as `[A1 p. 3]` or `S3` stay out.
 */
export const HISTORY_PATTERNS = {
  isoDate: /\b20\d\d-\d\d-\d\d\b/g,
  yearMonth: /\b20[2-3]\d-[01]\d\b(?!-\d)/g,
  usedTo: /\bused to (?:be|live|hand-roll|arrive|re-append)\b/gi,
  harness20: /Harness 2\.0/g,
  // `Word§` is the edit-anchor delimiter (a letter right before it), not a section reference.
  sectionRef: /(?<![A-Za-z])§/g,
  trackerDoc: /docs\/tracker\//g,
  phase: /\bPhase \d/g,
  findingId:
    /\b(?:audit|KV|finding|pattern) [A-Z]\d{1,2}\b|\([A-Z]\d{1,2}(?:[/,] ?[A-Z]\d{1,2})*\)|\bn\d{2}\b|\bCQR?-(?:[A-Z]-)?\d{2,3}\b|\b(?:bug|issues?|Claude Code) #\d{3,6}\b/g
};

/** Words that make "no longer" / "previously" a statement about runtime state, not about the code's past. */
const RUNTIME_CONDITION = /\b(?:if|when|once|until|unless|whether|while|after|before)\b/i;
const MONTHS =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";

/**
 * Further history shapes, baselined per file (`source-rules.baseline.json`)
 * instead of ceilinged at zero. `conditional` patterns skip a line that also
 * holds a runtime condition word ("when the tab no longer exists").
 */
export const EXTENDED_HISTORY_PATTERNS = {
  monthYear: { regex: new RegExp(`\\b${MONTHS}\\.? 20[2-3]\\d\\b`, "g") },
  dottedDate: { regex: /\b\d{1,2}\.\d{1,2}\.20[2-3]\d\b|\b\d{1,2}\/\d{1,2}\/20[2-3]\d\b/g },
  sessionId: {
    regex:
      /\b(?:session|trace|chat|thread)s?[ _:#-]+(?:id[ :=]*)?(?=[0-9a-f-]*\d)(?=[0-9a-f-]*[a-f])[0-9a-f]{8}(?:-[0-9a-f]{4}){0,3}[0-9a-f]*\b/gi
  },
  phaseName: { regex: /\bPhase[- ]\d/g },
  usedToNarration: { regex: /\b(?:it|they|we|this|that|which|who|there|once|also)\s+used to\b/gi },
  noLonger: {
    regex:
      /\bno longer (?:reads?|writes?|calls?|uses?|needs?|emits?|sends?|requires?|ships?|runs?|applies|apply|carries|holds|takes|returns|exposes|offers|does|do|has|have)\b|\b(?:is|are|was|were) no longer (?:used|needed|read|written|called|required|emitted|sent|supported|part of)\b/gi,
    conditional: true
  },
  previously: {
    regex:
      /\b(?:was|were|had been|has been|have been) previously\b|\bpreviously (?:was|were|had|did|lived|shipped)\b/gi,
    conditional: true
  },
  wasRemoved: {
    regex: /\b(?:was|were|been|got|is now) (?:removed|retired|dropped|deprecated|replaced)\b/gi,
    conditional: true
  },
  legacyFrom: { regex: /\blegacy from\b|\bformerly\b/gi },
  // Swift / Mac / Tauri / Canvas parity names a cross-client contract, not another product.
  productComparison: {
    regex:
      /\b(?!(?:Swift|Mac|Tauri|Canvas|Windows|Visual|Companion|iOS|Feature|Design)\b)[A-Z][A-Za-z0-9]*[- ]parity\b|\b[A-Z][A-Za-z0-9]+-like\b|\binspired by\b|\b[a-z]*-?inspired\b/g
  }
};

/** A line that carries a measured / calibrated distribution is documentation, not history. */
const CALIBRATION_LINE = /measured|calibrat/i;

/**
 * GUI design-rule references (`(C5)`, `(P3/P4)`, families of `docs/GUI-Design-Rules.md`)
 * are current citations in client code, not finding ids.
 */
const GUI_RULE_REF = /\([CPSTV]\d{1,2}(?:[/,] ?[CPSTV]\d{1,2})*\)/g;

/** Marker counts per comment line: `[{ line, pattern, count }]` (calibration lines skipped). */
export function historyMarkers(comments, { guiRuleRefs = false, extended = false } = {}) {
  const hits = [];
  const patterns = extended
    ? Object.entries(EXTENDED_HISTORY_PATTERNS).map(([name, spec]) => [name, spec.regex, spec])
    : Object.entries(HISTORY_PATTERNS).map(([name, regex]) => [name, regex, {}]);
  for (const comment of comments) {
    comment.text.split("\n").forEach((rawLine, offset) => {
      if (CALIBRATION_LINE.test(rawLine)) return;
      const lineText = guiRuleRefs ? rawLine.replace(GUI_RULE_REF, "") : rawLine;
      for (const [pattern, regex, spec] of patterns) {
        if (spec.conditional && RUNTIME_CONDITION.test(lineText)) continue;
        const count = lineText.match(regex)?.length ?? 0;
        if (count > 0) hits.push({ line: comment.line + offset, pattern, count });
      }
    });
  }
  return hits;
}

// ------------------------------------------------------- numeric provenance

/** Where a named numeric constant's value comes from; see the Glossary entry "Provenance tag". */
export const PROVENANCE_KINDS = [
  "measured",
  "calibrated",
  "derived",
  "external",
  "cap",
  "prior",
  "contract",
  "design"
];
const PROVENANCE_TAG = new RegExp(`@provenance\\s+(${PROVENANCE_KINDS.join("|")})\\b`);
const UPPER_SNAKE = /^_?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
/** Values that are indices, flags or halves rather than tunables, when they stand alone. */
const EXEMPT_VALUES = new Set([-1, 0, 1, 2]);
const ARITHMETIC_OPERATORS = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AsteriskAsteriskToken
]);

/**
 * `{ literals, value }` when the expression is only numeric literals, bare
 * identifiers and arithmetic (`4 * 1024`, `1_400 / BUDGET`), else undefined.
 * `value` is set when the expression is a single (signed) literal.
 */
function numericShape(node) {
  const expr = unwrap(node);
  if (!expr) return undefined;
  if (ts.isNumericLiteral(expr)) return { literals: 1, value: Number(expr.text.replace(/_/g, "")) };
  if (ts.isIdentifier(expr)) return { literals: 0 };
  if (ts.isPrefixUnaryExpression(expr)) {
    if (expr.operator !== ts.SyntaxKind.MinusToken && expr.operator !== ts.SyntaxKind.PlusToken) {
      return undefined;
    }
    const inner = numericShape(expr.operand);
    if (!inner) return undefined;
    const sign = expr.operator === ts.SyntaxKind.MinusToken ? -1 : 1;
    return {
      literals: inner.literals,
      value: inner.value === undefined ? undefined : sign * inner.value
    };
  }
  if (ts.isBinaryExpression(expr) && ARITHMETIC_OPERATORS.has(expr.operatorToken.kind)) {
    const left = numericShape(expr.left);
    const right = numericShape(expr.right);
    return left && right ? { literals: left.literals + right.literals } : undefined;
  }
  return undefined;
}

/** The comments directly above a node (no blank line between them) plus its same-line trailing ones. */
function adjacentCommentTexts(sf, node, trailingEnds) {
  const text = sf.text;
  const found = [];
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  let boundary = node.getStart(sf);
  for (let i = ranges.length - 1; i >= 0; i -= 1) {
    if ((text.slice(ranges[i].end, boundary).match(/\n/g) ?? []).length > 1) break;
    found.push(text.slice(ranges[i].pos, ranges[i].end));
    boundary = ranges[i].pos;
  }
  for (const end of trailingEnds) {
    for (const range of ts.getTrailingCommentRanges(text, end) ?? []) {
      found.push(text.slice(range.pos, range.end));
    }
  }
  return found;
}

function numericConstant(sf, name, initializer, commentOwner, trailingEnds, prefix) {
  if (!ts.isIdentifier(name) || !UPPER_SNAKE.test(name.text)) return undefined;
  const shape = initializer && numericShape(initializer);
  if (!shape || shape.literals === 0) return undefined;
  if (shape.value !== undefined && EXEMPT_VALUES.has(shape.value)) return undefined;
  const kind = adjacentCommentTexts(sf, commentOwner, trailingEnds)
    .map((comment) => PROVENANCE_TAG.exec(comment)?.[1])
    .find(Boolean);
  return {
    key: `${prefix}${name.text}`,
    line: sf.getLineAndCharacterOfPosition(name.getStart(sf)).line + 1,
    kind
  };
}

/**
 * Named numeric constants of a source file: module-level `const` and class-level
 * `static`/`readonly` declarations in UPPER_SNAKE_CASE whose initializer is a
 * numeric literal or arithmetic over literals and identifiers (calls are not
 * counted; -1, 0, 1, 2 alone are exempt). `kind` is the `@provenance` tag found
 * in the leading JSDoc / line comment or a trailing same-line comment, else
 * undefined. Class members are keyed `Class.NAME`.
 */
export function numericConstants(sf) {
  const found = [];
  const add = (entry) => entry && found.push(entry);
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement)) {
      if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      const declarations = statement.declarationList.declarations;
      declarations.forEach((declaration, index) => {
        const last = index === declarations.length - 1;
        add(
          numericConstant(
            sf,
            declaration.name,
            declaration.initializer,
            index === 0 ? statement : declaration,
            last ? [declaration.end, statement.end] : [declaration.end],
            ""
          )
        );
      });
    } else if (ts.isClassDeclaration(statement) && statement.name) {
      for (const member of statement.members) {
        if (!ts.isPropertyDeclaration(member)) continue;
        const flags = ts.getCombinedModifierFlags(member);
        if (!(flags & (ts.ModifierFlags.Static | ts.ModifierFlags.Readonly))) continue;
        add(
          numericConstant(
            sf,
            member.name,
            member.initializer,
            member,
            [member.end],
            `${statement.name.text}.`
          )
        );
      }
    }
  }
  return found;
}

// ------------------------------------------------------------ wiring hooks

/** Interfaces a caller builds to wire a component; their optional members are hooks or knobs. */
const WIRING_INTERFACE = /(?:Deps|Dependencies|Options|Config|Host|Hooks|Callbacks|Env|Context)$/;
const TEST_SEAM_DOC = /\bTest seam\b/;

function memberName(name) {
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

/**
 * Optional members of wiring interfaces (`interface FooDeps {…}` or
 * `type FooOptions = {…}`), keyed `Owner.member`. `testSeam` is true when the
 * member's own comment says "Test seam": production keeps the default on
 * purpose and only tests replace it.
 */
export function optionalWiringMembers(sf) {
  const found = [];
  const collect = (owner, members) => {
    if (!WIRING_INTERFACE.test(owner)) return;
    for (const member of members) {
      if (!(ts.isPropertySignature(member) || ts.isMethodSignature(member))) continue;
      const name = member.questionToken ? memberName(member.name) : undefined;
      if (!name) continue;
      found.push({
        key: `${owner}.${name}`,
        name,
        line: sf.getLineAndCharacterOfPosition(member.getStart(sf)).line + 1,
        testSeam: adjacentCommentTexts(sf, member, []).some((text) => TEST_SEAM_DOC.test(text))
      });
    }
  };
  const visit = (node) => {
    if (ts.isInterfaceDeclaration(node)) collect(node.name.text, node.members);
    else if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
      collect(node.name.text, node.type.members);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** Member names a source file sets: object-literal keys, JSX attributes, class members, `x.name =`. */
export function writtenMemberNames(sf) {
  const names = new Set();
  const add = (name) => {
    const text = memberName(name);
    if (text) names.add(text);
  };
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) node.properties.forEach((p) => add(p.name));
    else if (ts.isClassLike(node)) node.members.forEach((m) => add(m.name));
    else if (ts.isJsxAttribute(node)) add(node.name);
    else if (ts.isParameter(node) && node.modifiers?.length) add(node.name);
    else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left)
    ) {
      add(node.left.name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return names;
}

// --------------------------------------------------------------------- scan

const RUNTIME_SRC = "packages/runtime/src/";
/** Normalizer owners: the one place a provider's argument string is parsed. */
const TOOL_ARGUMENT_OWNERS = [`${RUNTIME_SRC}agent/airlock/`];

function collectSites(sites, file, sf) {
  const add = (name, found) => {
    for (const site of found) sites[name].push({ file, ...site });
  };
  if (file.startsWith("packages/")) {
    add("timerLiterals", timerLiterals(sf));
    add("localLimitConstants", localLimitConstants(sf));
  }
  if (!TOOL_ARGUMENT_OWNERS.some((owner) => file.startsWith(owner))) {
    add("rawToolArgumentParses", rawToolArgumentParses(sf));
  }
  if (isHumanTextLayer(file)) add("humanTextCuts", humanTextCuts(sf));
  add("testEnvironmentBranches", testEnvironmentBranches(sf));
  add("mokunEnvReads", mokunEnvReads(sf));
}

/**
 * Scan every product file once.
 * @returns {{ fileCount: number, functions: Record<string, number>, historyHits: Array<{ file: string, line: number, pattern: string, count: number }>, extendedHistoryHits: Array<{ file: string, line: number, pattern: string, count: number }>, sites: Record<string, Array<{ file: string, line: number, key: string }>>, numeric: Array<{ key: string, line: number, kind: string | undefined }>, wiring: Array<{ file: string, key: string, name: string, line: number, testSeam: boolean }>, writtenNames: Set<string> }}
 */
export function scanProductSources(root = REPO_ROOT) {
  const functions = rustFunctionLengths(root, FUNCTION_LENGTH_THRESHOLD);
  const historyHits = [];
  const extendedHistoryHits = [];
  /** Detector name → `{ file, line, key }` sites; see `product-source-rules.mjs`. */
  const sites = {
    timerLiterals: [],
    localLimitConstants: [],
    rawToolArgumentParses: [],
    humanTextCuts: [],
    testEnvironmentBranches: [],
    mokunEnvReads: []
  };
  const numeric = [];
  const wiring = [];
  const writtenNames = productJsonKeys(root);
  const files = listProductTsFiles(root);
  for (const abs of files) {
    const file = path.relative(root, abs).split(path.sep).join("/");
    const sf = parse(abs, readFileSync(abs, "utf8"));
    for (const { key, length } of measureFunctions(sf, FUNCTION_LENGTH_THRESHOLD)) {
      functions[`${file}#${key}`] = length;
    }
    for (const constant of numericConstants(sf)) {
      numeric.push({ ...constant, key: `${file}#${constant.key}` });
    }
    for (const member of optionalWiringMembers(sf)) wiring.push({ ...member, file });
    for (const name of writtenMemberNames(sf)) writtenNames.add(name);
    const guiRuleRefs = file.startsWith("apps/tauri-gui/");
    const comments = extractComments(sf);
    for (const hit of historyMarkers(comments, { guiRuleRefs })) historyHits.push({ file, ...hit });
    for (const hit of historyMarkers(comments, { guiRuleRefs, extended: true })) {
      extendedHistoryHits.push({ file, ...hit });
    }
    collectSites(sites, file, sf);
  }
  return {
    fileCount: files.length,
    functions,
    historyHits,
    extendedHistoryHits,
    numeric,
    wiring,
    writtenNames,
    sites
  };
}

// ------------------------------------------------------------- unused exports

const EXPORT_ROOTS = ["packages/runtime/src", "packages/host/src"];
const IMPORTER_ROOTS = [
  "packages/runtime/src",
  "packages/host/src",
  "packages/core/src",
  "apps/tauri-gui/src",
  "apps/tui/src",
  "apps/browser-extension/src",
  "scripts"
];
const IMPORTER_SKIPPED = new Set(["node_modules", "dist", "Resources", "__snapshots__"]);
const IMPORTER_FILE = /\.[mc]?[jt]sx?$/;

function listImporterFiles(root) {
  const out = [];
  const visit = (dir) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (IMPORTER_SKIPPED.has(name)) continue;
      const abs = path.join(dir, name);
      if (statSync(abs).isDirectory()) visit(abs);
      else if (IMPORTER_FILE.test(name) && !name.endsWith(".d.ts")) out.push(abs);
    }
  };
  for (const rel of IMPORTER_ROOTS) visit(path.join(root, rel));
  return out;
}

/**
 * Exported names of runtime / cli product files that no file imports and the
 * declaring file does not use; barrels (`index.ts`, `index-*.ts`) and what they
 * re-export are the public surface and stay out. `testOnly` lists names only
 * test files import.
 */
export function scanUnusedExports(root = REPO_ROOT) {
  const abs = listImporterFiles(root);
  const rels = abs.map((file) => path.relative(root, file).split(path.sep).join("/"));
  const known = new Set(rels);
  const resolveFor = (fromFile) => (specifier) => {
    if (!specifier.startsWith(".")) return undefined;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
    const stem = base.replace(/\.[mc]?js$/, "");
    for (const candidate of [
      base,
      `${stem}.ts`,
      `${stem}.tsx`,
      `${stem}.mts`,
      `${base}/index.ts`
    ]) {
      if (known.has(candidate)) return candidate;
    }
    return base;
  };
  const files = abs.map((file, index) => ({
    file: rels[index],
    sf: parse(file, readFileSync(file, "utf8"))
  }));
  const candidates = rels.filter(
    (file) =>
      EXPORT_ROOTS.some((rootDir) => file.startsWith(`${rootDir}/`)) &&
      isProductTs(path.posix.basename(file)) &&
      !/(?:^|\/)(?:test|test-support|Fixtures)\//.test(file) &&
      // Loaded by file name through a dynamic import, never by a static one.
      !file.endsWith(".display-examples.ts")
  );
  return findUnusedExports(files, candidates, resolveFor);
}

// ------------------------------------------------------------ marker registry

/** String entries of the `HARNESS_NOTICE_HEADS` array literal (the control plane's head registry). */
export function registeredNoticeHeads(root = REPO_ROOT) {
  const file = path.join(root, RUNTIME_SRC, "utils/control-notice-heads.ts");
  const sf = parse(file, readFileSync(file, "utf8"));
  const heads = new Set();
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "HARNESS_NOTICE_HEADS" &&
      node.initializer &&
      ts.isArrayLiteralExpression(unwrap(node.initializer))
    ) {
      for (const element of unwrap(node.initializer).elements) {
        if (ts.isStringLiteralLike(element)) heads.add(element.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return heads;
}

/** `{ file, line, key }` of every bracketed control marker written in the runtime's product source. */
export function scanNoticeMarkers(root = REPO_ROOT) {
  const found = [];
  for (const abs of listProductTsFiles(root)) {
    const file = path.relative(root, abs).split(path.sep).join("/");
    if (!file.startsWith(RUNTIME_SRC)) continue;
    const rel = file.slice(RUNTIME_SRC.length);
    if (
      rel === "utils/control-notice-heads.ts" ||
      NOT_NOTICE_SOURCES.some((prefix) => rel.startsWith(prefix))
    ) {
      continue;
    }
    const text = readFileSync(abs, "utf8");
    if (!text.includes("[")) continue;
    for (const site of noticeMarkers(parse(abs, text))) found.push({ file, ...site });
  }
  return found;
}

/** `file#HEAD` of every bracketed control marker the source writes that is not both registered and documented. */
export function unlistedNoticeMarkers(markerSites, registered, documentedText) {
  const rows = new Set();
  for (const { file, key } of markerSites) {
    if (!registered.has(key) || !documentedText.includes(`[${key}`)) rows.add(`${file}#${key}`);
  }
  return [...rows].sort((a, b) => a.localeCompare(b));
}

/** Sites of one detector as `{ file: count }`, sorted by file. */
export function countByFile(sitesOrHits) {
  const counts = {};
  for (const site of sitesOrHits) counts[site.file] = (counts[site.file] ?? 0) + (site.count ?? 1);
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** The per-file detectors the baseline file records, in file order. */
export const SOURCE_RULE_NAMES = [
  "extendedHistory",
  "timerLiterals",
  "localLimitConstants",
  "rawToolArgumentParses",
  "humanTextCuts",
  "testEnvironmentBranches",
  "unusedExports"
];

/** Current per-file counts of every baselined detector, plus the unlisted-marker rows. */
export function measureSourceRules(root = REPO_ROOT, scan = scanProductSources(root)) {
  const unused = scanUnusedExports(root).unused;
  const documented = readFileSync(
    path.join(root, "docs/Harness-Intentional-Exceptions.md"),
    "utf8"
  );
  return {
    extendedHistory: countByFile(scan.extendedHistoryHits),
    timerLiterals: countByFile(scan.sites.timerLiterals),
    localLimitConstants: countByFile(scan.sites.localLimitConstants),
    rawToolArgumentParses: countByFile(scan.sites.rawToolArgumentParses),
    humanTextCuts: countByFile(scan.sites.humanTextCuts),
    testEnvironmentBranches: countByFile(scan.sites.testEnvironmentBranches),
    unusedExports: countByFile(unused),
    unlistedMarkers: unlistedNoticeMarkers(
      scanNoticeMarkers(root),
      registeredNoticeHeads(root),
      documented
    )
  };
}

function writeJson(file, value, summary) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  console.log(`Wrote ${file} ${summary}`);
}

function main() {
  const writeFunctions = process.argv.includes("--write-baseline");
  const writeNumeric = process.argv.includes("--write-numeric-baseline");
  const writeRules = process.argv.includes("--write-source-rules-baseline");
  if (writeRules) {
    const measured = measureSourceRules();
    const total = (rows) => (Array.isArray(rows) ? rows.length : Object.keys(rows).length);
    writeJson(
      SOURCE_RULES_BASELINE_PATH,
      measured,
      Object.entries(measured)
        .map(([rule, rows]) => `${rule}=${total(rows)}`)
        .join(" ")
    );
    return;
  }
  if (!writeFunctions && !writeNumeric) {
    console.error(
      "usage: product-source-scan.mjs --write-baseline | --write-numeric-baseline | --write-source-rules-baseline"
    );
    process.exitCode = 2;
    return;
  }
  const { functions, numeric } = scanProductSources();
  if (writeFunctions) {
    const sorted = Object.fromEntries(
      Object.entries(functions).sort(([a], [b]) => a.localeCompare(b))
    );
    writeJson(
      FUNCTION_LENGTH_BASELINE_PATH,
      sorted,
      `functions>=${FUNCTION_LENGTH_THRESHOLD}=${Object.keys(sorted).length}`
    );
  }
  if (writeNumeric) {
    const untagged = numeric
      .filter((constant) => !constant.kind)
      .map((constant) => constant.key)
      .sort((a, b) => a.localeCompare(b));
    writeJson(
      NUMERIC_PROVENANCE_BASELINE_PATH,
      untagged,
      `untagged=${untagged.length} of ${numeric.length} named numeric constants`
    );
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === path.resolve(fileURLToPath(import.meta.url))) main();
