/**
 * Ratchet: Swift client chrome text goes through the String Catalog.
 *
 * SwiftUI extracts literals passed straight to `Text`, `Button`, `Label` …
 * (LocalizedStringKey). A literal handed to a `String` parameter — our own
 * components' `title:` / `help:` / `placeholder:`, a presenter's `return
 * "…"`, a toast — is shown verbatim in every language. This counts those
 * per file (Mac app, Companion, share extension, shared kit) and fails when a
 * file has more than its baseline row or a new file has any; a lower count
 * must be written back (`UPDATE_SWIFT_UI_LITERAL_BASELINE=1`). Wrap the text
 * as `String(localized: "…")` (kit: `bundle: .module`). A heuristic by
 * design: it only has to stop growth, the String Catalog is the authority.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const BASELINE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "swift-ui-literal.baseline.json"
);

const ROOTS = [
  "packages/swift-gui/Mokun",
  "packages/ios-gui/MokunCompanion",
  "packages/ios-gui/MokunShare",
  "packages/MokunGUIKit/Sources"
];

/** Sample data for previews and fixtures is not chrome. */
const SKIPPED_DIRS = new Set(["Fixtures", "PreviewSupport", "Resources"]);

/** Prose: a capitalized word, not a URL. Interpolations count too. */
const PROSE = String.raw`"(?=[A-Z][a-z])(?![^"\n]*://)(?:[^"\\\n]|\\.)*"`;

const PATTERNS: readonly RegExp[] = [
  new RegExp(
    String.raw`\b(?:title|label|help|placeholder|message|subtitle|detail|caption|prompt|hint|tooltip|emptyTitle|emptyMessage|confirmTitle|actionTitle|buttonTitle|accessibilityLabel|headline)\s*:\s*` +
      PROSE,
    "g"
  ),
  new RegExp(String.raw`\breturn\s+` + PROSE, "g"),
  new RegExp(String.raw`\bshowToast\(\s*` + PROSE, "g"),
  new RegExp(String.raw`\?\s*` + PROSE + String.raw`\s*:\s*` + PROSE, "g")
];

function swiftFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (!SKIPPED_DIRS.has(name)) swiftFiles(abs, out);
    } else if (name.endsWith(".swift")) {
      out.push(abs);
    }
  }
  return out;
}

/** Source without comments and without the trailing `#Preview` blocks. */
function chromeSource(text: string): string {
  const preview = text.indexOf("#Preview");
  const body = preview >= 0 ? text.slice(0, preview) : text;
  return body
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

/**
 * Shared components whose text parameters are `LocalizedStringResource`: a
 * literal passed to them is extracted into the String Catalog, so it is not
 * verbatim chrome. Dynamic text goes through `.verbatim(...)`.
 */
const LOCALIZED_CALLEES = new Set([
  "MokunToolbarButton",
  "MokunToolbarMenu",
  "MokunToolbarLabelButton",
  "DesignCommentsToggle",
  "MokunToolbarLabelMenu",
  "MokunToolbarLabel",
  "MokunEmptyState",
  "mokunAlert",
  "SearchSectionHeader",
  "listState",
  "MokunSegmentedControl",
  "Segment",
  "MokunAction",
  "Pressed",
  "quietButton",
  "SidebarNavRow",
  "PaletteSearchField",
  "ExplorerSearchField",
  "BrowserLaunchpadHeading",
  "DesignLengthGrip",
  "DesignQuickEditField"
]);

/** `.init(value: …, help: …)` — the segment initializer of `MokunSegmentedControl`, spelled by its element type. */
function isSegmentInit(source: string, openParen: number): boolean {
  return source
    .slice(openParen + 1)
    .trimStart()
    .startsWith("value:");
}

/** Name of the call whose argument list contains `index` (innermost enclosing `name(`). */
function enclosingCallee(source: string, index: number): string | undefined {
  const open = enclosingOpenParen(source, index);
  if (open === undefined) return undefined;
  const name = /[A-Za-z_][A-Za-z0-9_]*$/.exec(source.slice(Math.max(0, open - 48), open))?.[0];
  return name === "init" && isSegmentInit(source, open) ? "Segment" : name;
}

function enclosingOpenParen(source: string, index: number): number | undefined {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const c = source[i];
    if (c === ")") depth++;
    else if (c === "(") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return undefined;
}

function matchCount(source: string, pattern: RegExp): number {
  let n = 0;
  for (const m of source.matchAll(pattern)) {
    if (!LOCALIZED_CALLEES.has(enclosingCallee(source, m.index ?? 0) ?? "")) n++;
  }
  return n;
}

function literalCount(file: string): number {
  const source = chromeSource(readFileSync(file, "utf8"));
  return PATTERNS.reduce((sum, pattern) => sum + matchCount(source, pattern), 0);
}

function measure(): Record<string, number> {
  const rows: Record<string, number> = {};
  for (const root of ROOTS) {
    for (const file of swiftFiles(path.join(REPO_ROOT, root)).sort()) {
      const count = literalCount(file);
      if (count > 0) rows[path.relative(REPO_ROOT, file).split(path.sep).join("/")] = count;
    }
  }
  return rows;
}

function readBaseline(): Record<string, number> {
  return JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
}

describe("Swift UI literal ratchet", () => {
  it("adds no verbatim chrome text outside the String Catalog", () => {
    const measured = measure();
    if (process.env.UPDATE_SWIFT_UI_LITERAL_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify(measured, null, 2)}\n`);
    }
    const baseline = readBaseline();
    const grown = Object.entries(measured)
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} > ${baseline[file] ?? 0}`);
    expect(grown, 'wrap new UI text as String(localized: "…")').toEqual([]);
  });

  it("keeps the baseline tight", () => {
    const measured = measure();
    const stale = Object.entries(readBaseline())
      .filter(([file, count]) => (measured[file] ?? 0) < count)
      .map(([file, count]) => `${file}: ${measured[file] ?? 0} < ${count}`);
    expect(stale, "lower the baseline (UPDATE_SWIFT_UI_LITERAL_BASELINE=1)").toEqual([]);
  });

  it("recognizes the verbatim forms it counts", () => {
    const sample = [
      'MokunToolbarButton(title: "New chat", help: "Start a chat")',
      'return "Stopped"',
      'appState.showToast("Could not save")',
      'let label = done ? "Done" : "Running"',
      'Text(String(localized: "Fine"))',
      'title: "https://example.com"',
      'id: "Settings"'
    ].join("\n");
    const hits = PATTERNS.reduce((sum, pattern) => sum + (sample.match(pattern)?.length ?? 0), 0);
    expect(hits).toBe(5);
  });

  it("does not count literals handed to a LocalizedStringResource component", () => {
    const sample = [
      'MokunToolbarButton(systemImage: "plus", help: "New chat") { add() }',
      'MokunEmptyState(systemImage: "tray", title: "Nothing here", text: "Add one.")',
      'Foo(title: "Verbatim", child: MokunToolbarButton(systemImage: "x", help: "Close"))'
    ].join("\n");
    const hits = PATTERNS.reduce((sum, pattern) => sum + matchCount(sample, pattern), 0);
    expect(hits).toBe(1);
  });
});
