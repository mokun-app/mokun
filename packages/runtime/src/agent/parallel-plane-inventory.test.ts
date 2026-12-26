/**
 * Regression net for parallel planes: symbols and copy of retired twins stay
 * absent from runtime sources, no named twin module appears beside its owner,
 * and user-text task-shape classifiers are read through the submit snapshot.
 * Everything is matched on the TypeScript AST, so comments never count and an
 * aliased import still does.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";
import { READ_ONLY_BUILTIN_TOOLS } from "../tools/tool-effects-read-only.js";
import { TOOL_EFFECTS } from "../tools/tool-effects.js";

const RUNTIME_SRC_MARKER = "packages/runtime/src/";

interface Source {
  /** Path relative to `packages/runtime/src/`. */
  rel: string;
  text: string;
}

const SOURCES: Source[] = listProductTsFiles()
  .map((abs) => abs.split(path.sep).join("/"))
  .filter((abs) => abs.includes(RUNTIME_SRC_MARKER))
  .map((abs) => ({
    rel: abs.slice(abs.indexOf(RUNTIME_SRC_MARKER) + RUNTIME_SRC_MARKER.length),
    text: readFileSync(abs, "utf8")
  }));

/** Parses a source only when it mentions one of the needles (the scan stays fast). */
function parseIfMentions(source: Source, needles: readonly string[]): ts.SourceFile | null {
  if (!needles.some((needle) => source.text.includes(needle))) return null;
  return ts.createSourceFile(source.rel, source.text, ts.ScriptTarget.Latest, true);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The text a string-ish node can put on the wire (literals and template parts). */
function stringText(node: ts.Node): string | undefined {
  if (
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  ) {
    return node.text;
  }
  return undefined;
}

/** Symbols and copy of planes that were folded into their owner. */
const RETIRED_IDENTIFIERS = new Set([
  "EditFailureTracker",
  "parseJsonLoose",
  "IMG_CONTEXT_SENTINEL",
  "DocumentAttachmentStore",
  "attachImageFromData",
  "attachDocumentFromData",
  "mergeStickyDocumentAttachments",
  "shouldRehydrateSessionDocuments"
]);
const RETIRED_COPY = [
  "[EDIT FALLBACK]",
  "[ADAPTIVE MODE]",
  "[IMG_CONTEXT]",
  "could NOT be restored for this resumed task"
];
const RETIRED_MODULE = /edit-fallback/;

/** Free-form `[SYSTEM: …]` steering prose; structured control owns every such voice. */
const FREE_FORM_SYSTEM_PROSE = /\[SYSTEM(?: WARNING)?:/;

function retiredTwinUses(source: Source): string[] {
  const tree = parseIfMentions(source, [
    ...RETIRED_IDENTIFIERS,
    ...RETIRED_COPY,
    "edit-fallback",
    "[SYSTEM"
  ]);
  if (!tree) return [];
  const hits: string[] = [];
  walk(tree, (node) => {
    if (ts.isIdentifier(node) && RETIRED_IDENTIFIERS.has(node.text)) hits.push(node.text);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (RETIRED_MODULE.test(node.moduleSpecifier.text)) hits.push(node.moduleSpecifier.text);
    }
    const text = stringText(node);
    if (text === undefined) return;
    for (const copy of RETIRED_COPY) if (text.includes(copy)) hits.push(copy);
    if (FREE_FORM_SYSTEM_PROSE.test(text)) hits.push(text.slice(0, 40));
  });
  return hits;
}

describe("parallel-plane twin inventory", () => {
  it("scans the runtime sources at all", () => {
    expect(SOURCES.length).toBeGreaterThan(500);
  });

  it("does not reintroduce a retired twin symbol, module or copy", () => {
    const offenders = SOURCES.flatMap((source) =>
      retiredTwinUses(source).map((hit) => `${source.rel}: ${hit}`)
    );
    expect(offenders).toEqual([]);
  });

  it("flags free-form [SYSTEM: …] prose in strings but not in comments", () => {
    // Every reusable steering family renders through RecoveryMode, a run-control
    // advisory, or a tool diagnostic envelope.
    const hits = retiredTwinUses({
      rel: "a.ts",
      text: 'const warn = "[SYSTEM WARNING: loop detected]"; // [SYSTEM: comment]'
    });
    expect(hits).toEqual(["[SYSTEM WARNING: loop detected]"]);
  });
});

/**
 * AGENTS.md "Named twins that must never exist": a module with one of these
 * basenames anywhere under runtime/src is a second plane beside its owner.
 */
const FORBIDDEN_TWIN_BASENAMES: Record<string, string> = {
  "intent-policy.ts": "contrastive-match.ts → task-harness-semantic.ts",
  "product-policy.ts": "stack-selection / project-map-bootstrap / mode-reminder",
  "tail-policy.ts": "session-manifest.ts / run-controls.ts",
  "kv-policy.ts": "history-prefix-guard.ts / prefix-reuse.ts",
  "security-policy.ts": "shell-safety-policy.ts / permission-middleware.ts / mcp-tool-policy.ts"
};

/** Pure user-text modules: every export counts as a classifier unless listed here. */
const PURE_USER_TEXT_MODULES = ["agent/task-harness/task-harness-act-class.ts"] as const;

/** Exports of pure user-text modules that do not read user text. */
const NON_CLASSIFIER_EXPORTS = new Set([
  "isImplementationActClass", // reads a UserActClass, not text
  "unicodeWordRegExp" // regex construction helper
]);

function exportedValueNames(source: Source): string[] {
  const tree = ts.createSourceFile(source.rel, source.text, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  for (const statement of tree.statements) {
    const exported = ts
      .getModifiers(statement as ts.HasModifiers)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name) names.push(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return names;
}

const USER_TEXT_CLASSIFIERS = [
  ...new Set([
    ...PURE_USER_TEXT_MODULES.flatMap((rel) => {
      const source = SOURCES.find((candidate) => candidate.rel === rel);
      if (!source) throw new Error(`missing pure user-text module ${rel}`);
      return exportedValueNames(source);
    }).filter((name) => !NON_CLASSIFIER_EXPORTS.has(name)),
    "classifyUserActClass",
    "detectLargeTaskFromMessage"
  ])
];

/** Modules that define a classifier (or are the snapshot owner). */
const CLASSIFIER_OWNERS = new Set([
  "agent/greenfield-task-detection.ts",
  // The snapshot owner's submit-text views, split out for size only.
  "agent/task-harness/task-harness-submit-views.ts",
  "agent/task-harness/task-harness-act-class.ts",
  "embeddings/task-harness-semantic.ts",
  "agent/standalone-html-policy.ts",
  "agent/policy/run-goal-policy.ts",
  "agent/verification-check-family.ts"
]);

/** Justified non-owner callers — chat-surface planning or legacy fallbacks only. */
const USER_TEXT_CLASSIFIER_ALLOWLIST: Record<string, { names: string[]; reason: string }> = {};

/** Declarations of a snapshot-shaped name (imports are not declarations). */
const SNAPSHOT_SHAPE_NAME =
  /^\w*(?:TaskShape|RunShape|SubmitShape|TaskHarness\w*(?:Context|Snapshot))$/;

function snapshotShapeDeclarations(source: Source): string[] {
  const tree = parseIfMentions(source, ["TaskShape", "RunShape", "SubmitShape", "TaskHarness"]);
  if (!tree) return [];
  const names: string[] = [];
  walk(tree, (node) => {
    if (
      (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
      SNAPSHOT_SHAPE_NAME.test(node.name.text)
    ) {
      names.push(node.name.text);
    }
  });
  return names;
}

function identifiersNamed(source: Source, names: readonly string[]): Set<string> {
  const tree = parseIfMentions(source, names);
  const found = new Set<string>();
  if (!tree) return found;
  walk(tree, (node) => {
    if (ts.isIdentifier(node) && names.includes(node.text)) found.add(node.text);
  });
  return found;
}

/** `userMessage.trim() / .match() / .test()` and `.test(msg | text | userMessage)`. */
function readsRawUserText(source: Source): boolean {
  const tree = parseIfMentions(source, ["userMessage", "msg", "text"]);
  if (!tree) return false;
  let reads = false;
  walk(tree, (node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const { expression: target, name } = node.expression;
    if (
      ts.isIdentifier(target) &&
      target.text === "userMessage" &&
      ["trim", "match", "test"].includes(name.text)
    ) {
      reads = true;
    }
    const [first] = node.arguments;
    if (
      name.text === "test" &&
      first &&
      ts.isIdentifier(first) &&
      ["msg", "text", "userMessage"].includes(first.text)
    ) {
      reads = true;
    }
  });
  return reads;
}

describe("named-twin and task-shape owner inventory (AGENTS.md)", () => {
  it("never mints a named twin module beside its owner", () => {
    const offenders = SOURCES.filter(
      ({ rel }) => path.posix.basename(rel) in FORBIDDEN_TWIN_BASENAMES
    ).map(({ rel }) => `${rel} (owner: ${FORBIDDEN_TWIN_BASENAMES[path.posix.basename(rel)]})`);
    expect(offenders).toEqual([]);
  });

  it("keeps TaskHarnessContext as the only task-shape snapshot type", () => {
    const offenders = SOURCES.filter(
      ({ rel }) => rel !== "agent/task-harness/task-harness-types.ts"
    ).flatMap((source) =>
      snapshotShapeDeclarations(source).map((name) => `${source.rel}: ${name}`)
    );
    expect(offenders).toEqual([]);
    expect(
      snapshotShapeDeclarations({
        rel: "a.ts",
        text: 'import type { TaskHarnessContext } from "./t.js"; interface SubmitShape { a: 1 }'
      })
    ).toEqual(["SubmitShape"]);
  });

  it("derives the classifier list from the owner modules' exports", () => {
    expect(USER_TEXT_CLASSIFIERS).toContain("hasPastedFailureOutput");
  });

  it("routes user-text classifiers through the snapshot owner (ratchet)", () => {
    const seen = new Map<string, Set<string>>();
    for (const source of SOURCES) {
      if (CLASSIFIER_OWNERS.has(source.rel)) continue;
      const names = identifiersNamed(source, USER_TEXT_CLASSIFIERS);
      if (names.size > 0) seen.set(source.rel, names);
    }
    const offenders: string[] = [];
    for (const [rel, names] of seen) {
      const allowed = new Set(USER_TEXT_CLASSIFIER_ALLOWLIST[rel]?.names ?? []);
      for (const name of names) {
        if (!allowed.has(name)) offenders.push(`${rel}: ${name}`);
      }
    }
    expect(offenders, "read TaskHarnessContext instead of re-classifying raw user text").toEqual(
      []
    );

    const stale: string[] = [];
    for (const [rel, entry] of Object.entries(USER_TEXT_CLASSIFIER_ALLOWLIST)) {
      for (const name of entry.names) {
        if (!seen.get(rel)?.has(name)) stale.push(`${rel}: ${name}`);
      }
    }
    expect(stale, "allowlist only shrinks — drop entries that no longer call").toEqual([]);
  });

  it("keeps verification planes off raw user text", () => {
    const planes = new Set([
      "agent/verification-router.ts",
      "agent/harness-check-plan.ts",
      "agent/verification-enablement.ts",
      "agent/orchestrator/phases/assemble-request-tool-surface.ts"
    ]);
    const scanned = SOURCES.filter(({ rel }) => planes.has(rel));
    expect(scanned.map(({ rel }) => rel).sort()).toEqual([...planes].sort());
    expect(scanned.filter(readsRawUserText).map(({ rel }) => rel)).toEqual([]);
    expect(
      readsRawUserText({
        rel: "a.ts",
        text: "const ok = /fix/.test(userMessage) || userMessage?.trim();"
      })
    ).toBe(true);
  });
});

/** Builtin tools the effects registry classifies — a hand-kept Set of these names is a table beside the owner. */
const CLASSIFIED_BUILTIN_TOOLS: ReadonlySet<string> = new Set([
  ...Object.keys(TOOL_EFFECTS),
  ...READ_ONLY_BUILTIN_TOOLS
]);

const EFFECTS_PLANE_FILE = /^tools\/tool-effects[\w-]*\.ts$/;

/** Classified builtin tool names inside `new Set([...])` array literals (generic or not). */
function toolNameSetLiterals(source: Source, classified: ReadonlySet<string>): string[][] {
  const tree = parseIfMentions(source, ["new Set"]);
  if (!tree) return [];
  const literals: string[][] = [];
  walk(tree, (node) => {
    if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) return;
    if (node.expression.text !== "Set") return;
    const [first] = node.arguments ?? [];
    if (!first || !ts.isArrayLiteralExpression(first)) return;
    const names = first.elements.flatMap((element) =>
      ts.isStringLiteralLike(element) && classified.has(element.text) ? [element.text] : []
    );
    if (names.length > 0) literals.push(names);
  });
  return literals;
}

/**
 * Hand-kept tool-name tables that survive outside the effects plane, frozen as
 * Set-literal counts per file. Some name a property the registry does not carry
 * (a network destination argument, the command a task view records, a prompt
 * surface group, a progress class); others still copy a write / shell / read-only
 * class and are candidates for `FILE_WRITE_TOOLS`, `SHELL_WRITE_TOOLS` or
 * `toolCallParallelSafe`. Never add a row or raise a count: derive from
 * `tools/tool-effects*.ts`, and lower the count when a table goes.
 */
const TOOL_NAME_TABLE_ALLOWLIST: Record<string, number> = {
  "agent/airlock/converted-tools.ts": 2,
  "agent/airlock/semantic-normalizer.ts": 2,
  "agent/artifact-tool-names.ts": 1,
  "agent/code-surface-policy.ts": 3,
  "tools/compact-tool-schemas.ts": 1,
  "tools/workspace-write/edit-guidance.ts": 2,
  "agent/orchestrator/submit-document-evidence.ts": 1,
  "agent/evidence/verification-evidence.ts": 2,
  "agent/presentation/formatters/tool-result-artifact-formatters.ts": 1,
  "agent/presentation/formatters/tool-result-shell-formatters.ts": 1,
  "agent/presentation/formatters/tool-results.ts": 1,
  "agent/harness-check-plan.ts": 3,
  "agent/change-magnitude.ts": 2,
  "tools/intent-field.ts": 1,
  "agent/orchestrator/chat-html-render-check.ts": 1,
  "agent/orchestrator/discovery-craft-policy.ts": 1,
  "agent/orchestrator/explore-budget-policy.ts": 1,
  "agent/orchestrator/slice-advance.ts": 1,
  "agent/turn/tool-call/tool-risk-map.ts": 1,
  "agent/orchestrator/tool-call/tool-call-post-effects-background-wait.ts": 1,
  "agent/orchestrator/tool-call/tool-call-post-effects-context.ts": 1,
  "agent/orchestrator/tool-call/tool-call-pre-guards-pending-attachment.ts": 2,
  "agent/turn/run/turn-cycle-fingerprint.ts": 1,
  "tools/tool-result-budget.ts": 5,
  "agent/orchestrator/web-research-policy.ts": 1,
  "agent/turn/write/write-completion-policy.ts": 1,
  "agent/permission/permission-ask-policy.ts": 1,
  "agent/project-layer-renderer.ts": 1,
  "agent/project-map/project-map-guards.ts": 1,
  "agent/provenance/egress-destinations.ts": 2,
  "agent/provenance/result-origin.ts": 1,
  "agent/workplan/slice-orchestrator.ts": 1,
  "agent/sub-agent/sub-agent-loop-guards.ts": 1,
  "agent/workplan/store.ts": 1,
  "permissions/permission-rules.ts": 1,
  "agent/trace/tool-mode.ts": 3,
  "tools/chat-tool-surface.ts": 2,
  "tools/definitions/handlers/artifact-tool-handlers.ts": 1,
  "tools/definitions/handlers/inline-widget-handlers.ts": 1,
  "tools/definitions/handlers/lsp-nav-tool-handlers.ts": 1,
  "tools/definitions/handlers/mcp-capability-tool-handlers.ts": 1,
  "tools/definitions/handlers/memory-tool-handlers.ts": 1,
  "tools/definitions/handlers/project-chat-tool-handlers.ts": 1,
  "tools/definitions/handlers/project-knowledge-tool-handlers.ts": 1,
  "tools/definitions/handlers/session-message-tool-handlers.ts": 1,
  "tools/definitions/handlers/shell-tool-handlers.ts": 1,
  "tools/skill-loader-tool-names.ts": 1,
  "tools/definitions/handlers/web-tool-handlers.ts": 1,
  "tools/definitions/handlers/workspace-read-tool-handlers.ts": 1,
  "tools/definitions/handlers/workspace-remove-tool-handlers.ts": 1,
  "tools/definitions/handlers/workspace-write-tool-handlers.ts": 1,
  "tools/shell/shell-allow-prefix-policy.ts": 1,
  "tools/shell/shell-governance.ts": 1,
  "agent/dialect/tool-arg-normalize.ts": 2,
  "tools/definitions/tool-call-purpose.ts": 1,
  "tools/tool-reranker.ts": 1
};

describe("tool-name tables beside the effects registry (ratchet)", () => {
  it("keeps hand-kept builtin tool-name Sets inside the effects plane", () => {
    const found: Record<string, number> = {};
    for (const source of SOURCES) {
      if (EFFECTS_PLANE_FILE.test(source.rel)) continue;
      const count = toolNameSetLiterals(source, CLASSIFIED_BUILTIN_TOOLS).length;
      if (count > 0) found[source.rel] = count;
    }
    const grown = Object.entries(found).filter(
      ([rel, count]) => count > (TOOL_NAME_TABLE_ALLOWLIST[rel] ?? 0)
    );
    expect(grown, "derive from tools/tool-effects*.ts instead of adding a Set").toEqual([]);
    const stale = Object.entries(TOOL_NAME_TABLE_ALLOWLIST).filter(
      ([rel, count]) => (found[rel] ?? 0) < count
    );
    expect(stale, "allowlist only shrinks — lower or drop entries that went").toEqual([]);
  });

  it("matches only classified builtin names inside Set literals", () => {
    const classified = new Set(["workspace_create"]);
    const text = [
      'const a = new Set(["workspace_create", "other"]);',
      'const b = new Set<string>(["workspace_create"]);',
      'const c = new Set(["other"]);',
      "const d = new Set(KNOWN);"
    ].join("\n");
    expect(toolNameSetLiterals({ rel: "a.ts", text }, classified)).toEqual([
      ["workspace_create"],
      ["workspace_create"]
    ]);
  });
});

/**
 * The git control entry names (hooks, config, config.worktree, commondir) and
 * the git dirs they apply under have one owner, `git-protected-paths.ts`; the
 * write plane asks through its predicate. A second list that carries them is a
 * twin: an array or object list holding `commondir`, three of the four names,
 * or a `.git` segment beside `hooks` / `config`.
 */
const GIT_CONTROL_OWNER = "sandbox/git-protected-paths.ts";
const GIT_CONTROL_NAMES = ["hooks", "config", "config.worktree", "commondir"];

function listedStrings(node: ts.Node): string[] {
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((element) => {
      if (ts.isStringLiteralLike(element)) return [element.text];
      if (ts.isObjectLiteralExpression(element) || ts.isArrayLiteralExpression(element)) {
        return listedStrings(element);
      }
      return [];
    });
  }
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((property) =>
      ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.initializer)
        ? [property.initializer.text]
        : []
    );
  }
  return [];
}

function secondGitControlLists(source: Source): string[] {
  if (source.rel === GIT_CONTROL_OWNER) return [];
  const tree = parseIfMentions(source, GIT_CONTROL_NAMES);
  if (!tree) return [];
  const hits: string[] = [];
  walk(tree, (node) => {
    const listed = listedStrings(node);
    const names = GIT_CONTROL_NAMES.filter((name) => listed.includes(name));
    const twin =
      names.includes("commondir") ||
      names.length >= 3 ||
      (listed.includes(".git") && (names.includes("hooks") || names.includes("config")));
    if (twin) hits.push(listed.join(","));
  });
  return hits;
}

describe("git control entries have one owner", () => {
  it("keeps a second list of the git control names out of the runtime sources", () => {
    const offenders = SOURCES.filter((source) => !/\.test\.ts$/.test(source.rel)).flatMap(
      (source) => secondGitControlLists(source).map((hit) => `${source.rel}: ${hit}`)
    );
    expect(offenders).toEqual([]);
  });

  it("recognises the retired shape", () => {
    expect(
      secondGitControlLists({
        rel: "a.ts",
        text: 'const L = [[".git", "hooks"], [".git", "config"]]; const M = ["config", "commondir"];'
      }).length
    ).toBeGreaterThan(1);
  });
});
