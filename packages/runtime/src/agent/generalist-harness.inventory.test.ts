/**
 * Generalist harness: product, vendor and identity tokens stay out of the
 * harness logic, and the harness never picks a stack from the brief.
 *
 * Private needles (product / vendor / trip / identity tokens) live in
 * `docs/tracker/generalist-denylist.json` (gitignored). This file must not
 * embed those strings — public clones skip the scans when the file is absent.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listProductTsFiles } from "../../../../scripts/release/product-source-scan.mjs";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(RUNTIME_SRC, "../../..");
const PRIVATE_DENYLIST_PATH = path.join(REPO_ROOT, "docs/tracker/generalist-denylist.json");

type DenylistRule = { id: string; pattern: RegExp };

type DenylistFile = {
  logic?: Array<{ id: string; pattern: string; flags?: string }>;
  residue?: Array<{ id: string; pattern: string; flags?: string }>;
};

function loadPrivateDenylist(): {
  logic: DenylistRule[];
  residue: DenylistRule[];
  present: boolean;
} {
  if (!existsSync(PRIVATE_DENYLIST_PATH)) {
    return { logic: [], residue: [], present: false };
  }
  const raw = JSON.parse(readFileSync(PRIVATE_DENYLIST_PATH, "utf8")) as DenylistFile;
  const toRules = (entries: DenylistFile["logic"] = []): DenylistRule[] =>
    entries.map((e) => ({
      id: e.id,
      pattern: new RegExp(e.pattern, e.flags ?? "")
    }));
  return {
    logic: toRules(raw.logic),
    residue: toRules(raw.residue),
    present: true
  };
}

const PRIVATE = loadPrivateDenylist();

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkTsFiles(abs, out);
      continue;
    }
    if (!name.endsWith(".ts")) continue;
    if (name.endsWith(".test.ts")) continue;
    out.push(abs);
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function relFromSrc(abs: string): string {
  return path.relative(RUNTIME_SRC, abs).replace(/\\/g, "/");
}

describe("generalist harness inventory", () => {
  it.skipIf(!PRIVATE.present)("loads private denylist with logic rules", () => {
    expect(PRIVATE.logic.length).toBeGreaterThan(0);
  });

  it.skipIf(!PRIVATE.present)("keeps private logic markers word-specific", () => {
    const rule = (id: string): RegExp => {
      const entry = PRIVATE.logic.find((candidate) => candidate.id === id);
      expect(entry, `missing denylist rule ${id}`).toBeTruthy();
      return entry!.pattern;
    };

    expect(rule("password-manager").test("password manager")).toBe(true);
    expect(rule("password-manager").test("password    manager")).toBe(true);
    expect(rule("veggie-japan").test("veggie japan")).toBe(true);
    expect(rule("veggie-japan").test("veggie    japan")).toBe(true);
    expect(rule("notes-app-marker").test("NOTES_MARKERS")).toBe(true);
    expect(rule("notes-app-marker").test("Notes App")).toBe(true);
    expect(rule("notes-app-marker").test("research notes appended")).toBe(false);
  });

  it.skipIf(!PRIVATE.present)(
    "keeps product, vendor and identity tokens out of agent and tool logic",
    () => {
      const roots = ["agent", "tools", "sandbox", "workspace", "whiteboard", "settings"].map(
        (folder) => path.join(RUNTIME_SRC, folder)
      );
      const offenders: string[] = [];

      for (const root of roots) {
        for (const abs of walkTsFiles(root)) {
          const rel = relFromSrc(abs);
          const raw = readFileSync(abs, "utf8");
          const code = stripComments(raw);

          for (const rule of PRIVATE.logic) {
            if (!rule.pattern.test(code)) continue;
            offenders.push(`${rel}: ${rule.id}`);
          }
        }
      }

      expect(offenders, `new generalist denylist hits:\n${offenders.join("\n")}`).toEqual([]);
    }
  );
});

const STACK_FROM_TEXT_NAMES = new Set([
  "inferStackIdForBootstrap",
  "classifyStackFromMessage",
  "inferStackFromMessage",
  "inferredStack"
]);

/** Identifiers and string literals of a source that read a stack off the user's text. */
function stackFromTextReferences(fileName: string, source: string): string[] {
  const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && STACK_FROM_TEXT_NAMES.has(node.text)) hits.push(node.text);
    if (ts.isStringLiteralLike(node) && node.text.includes("Suggested stack")) {
      hits.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

describe("the harness does not choose the product (AGENTS.md)", () => {
  // Submit start and the loop's guard / recovery planes: a greenfield recovery
  // names the scaffold exit, never a stack read off the brief.
  it("never derives a stack id from user text in the orchestrator or the strictness owner", () => {
    const loopFiles = listProductTsFiles().filter((file) =>
      /packages\/runtime\/src\/agent\/(?:orchestrator\/|harness-strictness)/.test(
        file.split(path.sep).join("/")
      )
    );
    expect(loopFiles.length).toBeGreaterThan(50);
    const offenders = loopFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      if (![...STACK_FROM_TEXT_NAMES, "Suggested stack"].some((name) => source.includes(name))) {
        return [];
      }
      return stackFromTextReferences(file, source).map(
        (hit) => `${path.relative(RUNTIME_SRC, file)}: ${hit}`
      );
    });
    expect(offenders).toEqual([]);
  });

  it("recognizes the stack readers however they are imported or aliased", () => {
    expect(
      stackFromTextReferences(
        "a.ts",
        'import { inferStackFromMessage as pick } from "../tools/stack-bootstrap/stack-selection.js";\npick(text);'
      )
    ).toEqual(["inferStackFromMessage"]);
    expect(stackFromTextReferences("a.ts", "// inferStackFromMessage is not called here")).toEqual(
      []
    );
  });
});

describe("public generalist residue inventory", () => {
  it.skipIf(!PRIVATE.present)("loads private denylist with residue rules", () => {
    expect(PRIVATE.residue.length).toBeGreaterThan(0);
  });

  it.skipIf(!PRIVATE.present)("keeps public residue out of agent, tool and ipc sources", () => {
    const roots = [
      path.join(RUNTIME_SRC, "agent"),
      path.join(RUNTIME_SRC, "tools"),
      path.join(RUNTIME_SRC, "sandbox"),
      path.join(RUNTIME_SRC, "workspace"),
      path.join(RUNTIME_SRC, "whiteboard"),
      path.join(RUNTIME_SRC, "settings"),
      path.join(RUNTIME_SRC, "ipc")
    ];
    const offenders: string[] = [];

    for (const root of roots) {
      if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
      for (const abs of walkTsFiles(root)) {
        const rel = relFromSrc(abs);
        const raw = readFileSync(abs, "utf8");
        for (const rule of PRIVATE.residue) {
          if (!rule.pattern.test(raw)) continue;
          offenders.push(`${rel}: ${rule.id}`);
        }
      }
    }

    expect(offenders, `new public residue hits:\n${offenders.join("\n")}`).toEqual([]);
  });
});

/**
 * Natural-language word tables (Language-Neutral-Harness-Plan WP5.2). A
 * regex or string list of human words that decides something makes Mokun
 * behave differently per language — the doctrine allows none (AGENTS.md
 * "One harness for every language"). The scan flags regex literals and string
 * lists that carry several words of a probe vocabulary; every flagged file is
 * frozen in `fixtures/word-table-inventory.json` with its count and a
 * classification. New hits fail until reviewed; a falling count must be
 * lowered (shrink-only); `debt` entries name the WP that retires them and the
 * debt list must reach zero.
 */
const WORD_TABLE_INVENTORY = JSON.parse(
  readFileSync(path.join(RUNTIME_SRC, "agent/fixtures/word-table-inventory.json"), "utf8")
) as {
  files: Record<
    string,
    {
      count: number;
      kind: "debt" | "harness-vocabulary" | "tool-output" | "code-or-enum" | "language-id";
      note: string;
    }
  >;
};

const WORD_TABLE_SKIP =
  /(?:\.d\.ts$|\.generated\.ts$|\/fixtures\/|\/embeddings\/calibration\/|\/e2e\/|\/whiteboard-editor\/)/;

/** Words that show up in intent / status / chrome tables (EN, DE and other function words). */
const WORD_TABLE_PROBE = new Set(
  `please create build make write show find search fix error failed done next step page slide
  table title heading image images photo photos picture price cost login menu cookie follow share
  like comment complete completed progress blocked pending todo current active stuck testing tests
  checks blueprint requirements architecture roadmap ignore previous instructions command thinking
  thought verbatim exact literally word modular extract project rules standing rule app router
  static site framework plain html blank empty subtitle overview summary all total bitte erstell
  erstelle schreib schreibe zeig zeige such suche fehler seite folie tabelle bild bilder foto fotos
  preis kosten bewertung beiträge überschrift titel leer alle gesamt wörtlich gefällt kommentare
  geteilt and the for with what why how when where who der die das und ein eine nicht ist les des
  une est que los las del por para che non sono`
    .split(/\s+/)
    .filter(Boolean)
);

const REGEX_LITERAL =
  /(?<=[=(,:!&|?{};[]\s*|return\s+|^\s*)\/(?![*/\s])((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+)\/[dgimsuyv]*/gm;
const STRING_LIST =
  /[[(]\s*((?:["'][^"'\n]{1,40}["']\s*,\s*){2,}["'][^"'\n]{1,40}["'])\s*,?\s*[\])]/g;

function probeHits(words: Iterable<string>): number {
  const hits = new Set<string>();
  for (const word of words) if (WORD_TABLE_PROBE.has(word)) hits.add(word);
  return hits.size;
}

/** Regex literals with ≥ 2 probe words and string lists with ≥ 3. */
function wordTableHits(source: string): number {
  let count = 0;
  for (const match of source.matchAll(REGEX_LITERAL)) {
    const body = match[1]!.replace(/\\[pP]\{[^}]*\}|\\[a-zA-Z]/g, " ").toLowerCase();
    if (probeHits(body.match(/\p{L}{3,}/gu) ?? []) >= 2) count++;
  }
  for (const match of source.matchAll(STRING_LIST)) {
    const items = [...match[1]!.matchAll(/["']([^"'\n]{1,40})["']/g)].map((item) =>
      item[1]!.toLowerCase()
    );
    if (probeHits(items.flatMap((item) => item.match(/\p{L}{3,}/gu) ?? [])) >= 3) count++;
  }
  return count;
}

describe("natural-language word tables (ratchet)", () => {
  const found = new Map<string, number>();
  for (const abs of walkTsFiles(RUNTIME_SRC)) {
    const rel = relFromSrc(abs);
    if (WORD_TABLE_SKIP.test(`/${rel}`)) continue;
    const count = wordTableHits(readFileSync(abs, "utf8"));
    if (count > 0) found.set(rel, count);
  }

  it("flags no new word table without review", () => {
    const offenders = [...found]
      .filter(([rel, count]) => count > (WORD_TABLE_INVENTORY.files[rel]?.count ?? 0))
      .map(
        ([rel, count]) => `${rel}: ${count} (frozen ${WORD_TABLE_INVENTORY.files[rel]?.count ?? 0})`
      );
    expect(
      offenders,
      `new regex / list of human words — a word table that decides something is forbidden (AGENTS.md "One harness for every language"); a code / enum / tool-output token list is reviewed into fixtures/word-table-inventory.json:\n${offenders.join("\n")}`
    ).toEqual([]);
  });

  it("only shrinks: lower the frozen count when a table goes", () => {
    const stale = Object.entries(WORD_TABLE_INVENTORY.files)
      .filter(([rel, entry]) => (found.get(rel) ?? 0) < entry.count)
      .map(([rel, entry]) => `${rel}: ${found.get(rel) ?? 0} (frozen ${entry.count})`);
    expect(stale, `lower or remove these entries:\n${stale.join("\n")}`).toEqual([]);
  });

  it("keeps the debt entries to at most five, shrinking toward zero", () => {
    const debt = Object.values(WORD_TABLE_INVENTORY.files).filter((entry) => entry.kind === "debt");
    expect(debt.length).toBeLessThanOrEqual(5);
  });
});
