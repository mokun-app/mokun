/**
 * Content boundary of the Tauri client: it renders what the runtime says and
 * does not rebuild runtime knowledge. The import boundary lives in
 * `package-boundary.inventory.test.ts`; this file matches on the TypeScript AST
 * for two leaks: a table over runtime tool names, and a parser of text the
 * runtime writes into messages or headers. Both lists of markers come from the
 * runtime owners.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { listProductTsFiles, REPO_ROOT } from "../../../scripts/release/product-source-scan.mjs";
import { allNodes, parseSource } from "../../../scripts/release/source-ast.mjs";
import { NEW_FILES_OPEN_TAG } from "./agent/agent-runs/agent-run-prompt.js";
import { ACTION_PATH_PREFIX } from "./agent/airlock/default-dual-channel.js";
import { SUB_AGENT_STARTED_PREFIX } from "./agent/event-bridge/event-bridge-child-added.js";
import { EXPORT_NOTE_KEYS } from "./contracts/export-note-keys.js";
import { PROVIDER_FAILURE_PREFIX } from "./provider/openai-error-mapping.js";
import { BUILTIN_TOOLS } from "./tools/agent-tools.js";

const TAURI_SRC = path.join(REPO_ROOT, "apps/tauri-gui/src");

const TOOL_NAMES: ReadonlySet<string> = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));

/**
 * Distinct runtime tool names in one file from which it counts as a table. Some
 * names are plain words (`browser`, `git`, `session`) that also key unrelated
 * UI maps and message catalogs.
 * @provenance measured Over the Tauri product sources, distinct names per file:
 * 1 to 3 in unrelated UI code and catalogs (at most 3), then 5 and 16 in the two
 * files that map tool names; no file has 4.
 */
const TOOL_NAME_TABLE_MIN = 4;

interface Marker {
  text: string;
  /** The text only marks a line when the literal starts with it. */
  atStart?: boolean;
}

/** `template` is an ordinary word, so that note key alone marks nothing. */
const RUNTIME_TEXT_MARKERS: readonly Marker[] = [
  { text: NEW_FILES_OPEN_TAG },
  { text: SUB_AGENT_STARTED_PREFIX },
  { text: PROVIDER_FAILURE_PREFIX },
  { text: ACTION_PATH_PREFIX.trim(), atStart: true },
  ...Object.values(EXPORT_NOTE_KEYS)
    .filter((key) => key !== EXPORT_NOTE_KEYS.template)
    .map((text) => ({ text }))
];

type Rule = "tool-name-table" | "runtime-text-parser";

/** Files that still break a rule. Shrink-only: a row whose file is clean fails. */
const ALLOWED: ReadonlyArray<{ file: string; rule: Rule; reason: string }> = [
  {
    file: "application/artifact-catalog.ts",
    rule: "runtime-text-parser",
    reason: "reads file paths out of action lines"
  },
  {
    file: "application/diff-apply-plane.ts",
    rule: "tool-name-table",
    reason: "decides diff statistics by tool name"
  },
  {
    file: "domain/agent-run-chat.ts",
    rule: "runtime-text-parser",
    reason: "fallback that reads the run prompt's file block"
  },
  {
    file: "domain/design-export.ts",
    rule: "runtime-text-parser",
    reason: "parses and words the export note"
  },
  {
    file: "domain/failure-notice.ts",
    rule: "runtime-text-parser",
    reason: "strips the provider error prefix from notice text"
  },
  {
    file: "domain/generation-status.ts",
    rule: "tool-name-table",
    reason: "labels the active tool by name"
  },
  {
    file: "domain/sub-agents.ts",
    rule: "runtime-text-parser",
    reason: "parses sub-agent notice lines of old sessions"
  }
];

/** Runtime tool names a file spells as string values or object keys (types excluded). */
function toolNamesIn(sf: ts.SourceFile): string[] {
  const found = new Set<string>();
  for (const node of allNodes(sf)) {
    if (ts.isStringLiteralLike(node) && !ts.isLiteralTypeNode(node.parent)) {
      if (TOOL_NAMES.has(node.text)) found.add(node.text);
    } else if (
      (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
      ts.isIdentifier(node.name) &&
      TOOL_NAMES.has(node.name.text)
    ) {
      found.add(node.name.text);
    }
  }
  return [...found].sort();
}

/** The text of a string, template part or regex (escapes dropped); undefined for other nodes. */
function literalText(node: ts.Node): string | undefined {
  if (ts.isRegularExpressionLiteral(node)) return node.text.replace(/\\(.)/g, "$1");
  if (ts.isStringLiteralLike(node) && ts.isLiteralTypeNode(node.parent)) return undefined;
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) return node.text;
  if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return node.text;
  return undefined;
}

/** Runtime markers that a file's literals name. */
function markersIn(sf: ts.SourceFile): string[] {
  const found = new Set<string>();
  for (const node of allNodes(sf)) {
    const text = literalText(node)
      ?.toLowerCase()
      .replace(/^\/\^?/, "");
    if (text === undefined) continue;
    for (const marker of RUNTIME_TEXT_MARKERS) {
      const wanted = marker.text.toLowerCase();
      if (marker.atStart ? text.startsWith(wanted) : text.includes(wanted)) found.add(marker.text);
    }
  }
  return [...found].sort();
}

/** What one source breaks: the rule and the names or markers that show it. */
function violations(sf: ts.SourceFile): Array<{ rule: Rule; evidence: string[] }> {
  const names = toolNamesIn(sf);
  const markers = markersIn(sf);
  return [
    ...(names.length >= TOOL_NAME_TABLE_MIN
      ? [{ rule: "tool-name-table" as const, evidence: names }]
      : []),
    ...(markers.length > 0 ? [{ rule: "runtime-text-parser" as const, evidence: markers }] : [])
  ];
}

const measured = listProductTsFiles()
  .filter((abs) => abs.startsWith(TAURI_SRC + path.sep))
  .flatMap((abs) => {
    const file = path.relative(TAURI_SRC, abs).split(path.sep).join("/");
    return violations(parseSource(readFileSync(abs, "utf8"), abs)).map((hit) => ({ file, ...hit }));
  });

const keyOf = (row: { file: string; rule: Rule }): string => `${row.rule}: ${row.file}`;

describe("Tauri client content boundary", () => {
  it("adds no tool-name table and no parser of runtime text", () => {
    const allowed = new Set(ALLOWED.map(keyOf));
    const added = measured
      .filter((hit) => !allowed.has(keyOf(hit)))
      .map((hit) => `${keyOf(hit)} (${hit.evidence.join(", ")})`);
    expect(
      added,
      "The runtime owns tool labels and message text: send a structured field and render it. Do not add an allowlist row."
    ).toEqual([]);
  });

  it("drops allowlist rows whose file no longer breaks the rule", () => {
    const present = new Set(measured.map(keyOf));
    expect(ALLOWED.map(keyOf).filter((key) => !present.has(key))).toEqual([]);
  });

  describe("detectors", () => {
    const rules = (code: string): Rule[] =>
      violations(parseSource(code, "probe.ts")).map((hit) => hit.rule);

    it.each([
      'const L = { shell_exec: "a", workspace_read: "b", web_search: "c", web_fetch: "d" };',
      'const L = new Map([["shell_exec", 1], ["workspace_read", 2], ["git", 3], ["web_fetch", 4]]);',
      'switch (t) { case "shell_exec": case "workspace_read": case "web_search": case "web_fetch": break; }'
    ])("flags the tool-name table %s", (code) => {
      expect(rules(code)).toEqual(["tool-name-table"]);
    });

    it.each([
      "const NEW_FILES = /<new_files>\\n(.*)\\n<\\/new_files>/;",
      'const start = text.indexOf("<new_files>");',
      'if (text.startsWith("▶ Sub-agent started:")) open();',
      "const clean = text.replace(/^Provider request failed with\\s*\\d{3}/i, '');",
      'if (line.toLowerCase().startsWith("path:")) add(line);',
      'if (key === "missing-fonts") fonts(value);',
      "const at = `${head}<new_files>`;"
    ])("flags the runtime-text parser %s", (code) => {
      expect(rules(code)).toEqual(["runtime-text-parser"]);
    });

    it.each([
      'const L = { git: "a", browser: "b", session: "c" };',
      'type T = "shell_exec" | "workspace_read" | "web_search" | "web_fetch";',
      '// shell_exec workspace_read web_search web_fetch <new_files>\nconst a = "x";',
      'const note = uiText("design.export.missingFonts");',
      'const hint = "no such path: here"; const key = "template";'
    ])("allows %s", (code) => {
      expect(rules(code)).toEqual([]);
    });
  });
});
