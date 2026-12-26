/**
 * Structural debt ratchets: file size (dated waivers from 650 lines, a
 * shrink-only baseline from 400), function length, host surface, provenance.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import {
  FILE_LENGTH_BASELINE_PATH,
  FILE_LENGTH_THRESHOLD,
  FILE_LENGTH_WAIVER_AT,
  baselinedFileLengths,
  measureFileLengths
} from "../../../scripts/release/file-length-ratchet.mjs";
import { isUtcDateActive, isValidUtcDate } from "../../../scripts/release/quality-date.mjs";
import {
  FUNCTION_LENGTH_THRESHOLD,
  PROVENANCE_KINDS,
  SOURCE_RULE_NAMES,
  extractComments,
  historyMarkers,
  measureFunctions,
  measureSourceRules,
  numericConstants,
  optionalWiringMembers,
  scanProductSources,
  writtenMemberNames
} from "../../../scripts/release/product-source-scan.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * Paths allowed to remain ≥650 with a dated extraction owner. The table IS the
 * ratchet: every ≥650 product file needs a row, and a row whose file dropped
 * below the threshold is stale and must be deleted — so the class can only
 * shrink, without a hand-maintained count that drifts from the tree.
 * Adding a path requires a subtraction-ledger row and expiry.
 */
export const GOD_FILE_WAIVERS: Record<string, { owner: string; expiresAt: string; plan: string }> =
  {
    "packages/runtime/src/tools/phosphor-icon-names.ts": {
      owner: "artifact schemas",
      expiresAt: "2026-12-31",
      plan: "Generated icon catalog — split only if hand-edited"
    }
  };

function listGodFiles(): string[] {
  return Object.keys(measureFileLengths(FILE_LENGTH_WAIVER_AT));
}

/**
 * Line counts of the product files between the module size rule and the waiver
 * line. Shrink-only: a file may not enter or grow, and a row whose file left
 * the class is stale.
 */
const FILE_LENGTH_BASELINE: Record<string, number> = JSON.parse(
  readFileSync(FILE_LENGTH_BASELINE_PATH, "utf8")
);

describe("structural debt inventory (Phase 5)", () => {
  it("drops waivers whose file fell below the threshold (no stale rows)", () => {
    const hits = new Set(listGodFiles());
    const stale = Object.keys(GOD_FILE_WAIVERS).filter((file) => !hits.has(file));
    expect(stale).toEqual([]);
  });

  it("requires every ≥650 product file to carry a dated waiver", () => {
    const hits = listGodFiles();
    const missing = hits.filter((file) => !(file in GOD_FILE_WAIVERS));
    expect(missing).toEqual([]);
  });

  it("forbids new ≥650 paths outside the waiver table", () => {
    const hits = new Set(listGodFiles());
    for (const file of hits) {
      expect(GOD_FILE_WAIVERS[file], file).toBeTruthy();
      const waiver = GOD_FILE_WAIVERS[file]!;
      expect(
        isUtcDateActive(waiver.expiresAt),
        `${file}: waiver expired or invalid (${waiver.expiresAt})`
      ).toBe(true);
    }
  });

  it(`lets no file reach ${FILE_LENGTH_THRESHOLD} lines or grow past its baseline`, () => {
    const grown = Object.entries(baselinedFileLengths())
      .filter(([file, lines]) => lines > (FILE_LENGTH_BASELINE[file] ?? 0))
      .map(([file, lines]) => `${file}: ${lines} > baseline ${FILE_LENGTH_BASELINE[file] ?? 0}`);
    expect(
      grown,
      `Split by domain into modules of at most ${FILE_LENGTH_THRESHOLD} lines; do not add or raise a baseline row.`
    ).toEqual([]);
  });

  it("drops file-length baseline rows whose file left the class", () => {
    const current = baselinedFileLengths();
    const stale = Object.keys(FILE_LENGTH_BASELINE).filter((file) => !(file in current));
    expect(
      stale,
      "Delete these rows from file-length.baseline.json (or run `npm run lint:file-length:baseline`) so the class only shrinks."
    ).toEqual([]);
  });

  it("treats waiver dates as real UTC calendar deadlines", () => {
    expect(isValidUtcDate("2026-02-29")).toBe(false);
    expect(isValidUtcDate("2028-02-29")).toBe(true);
    expect(isValidUtcDate("2026-09-30-extra")).toBe(false);
    expect(isUtcDateActive("2026-09-08", new Date("2026-09-08T23:59:59.000Z"))).toBe(true);
    expect(isUtcDateActive("2026-09-08", new Date("2026-09-09T00:00:00.000Z"))).toBe(false);
  });
});

/**
 * Count of history markers (dates, tracker sections, phases, finding ids) in
 * product comments, calibration lines excluded. The ceiling only goes down:
 * history belongs in the commit body, not the source. Pattern definitions live
 * in `HISTORY_PATTERNS` (scripts/release/product-source-scan.mjs).
 */
export const HISTORY_COMMENT_BASELINE = 0;

/** `<repo-relative path>#<name path>` → line count of every function at or over the threshold. */
const FUNCTION_LENGTH_BASELINE: Record<string, number> = JSON.parse(
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "function-length.baseline.json"),
    "utf8"
  )
);

/** `<repo-relative path>#<NAME>` of every named numeric constant that still lacks an `@provenance` tag. */
const NUMERIC_PROVENANCE_BASELINE: string[] = JSON.parse(
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "numeric-provenance.baseline.json"),
    "utf8"
  )
);

/**
 * Per-file counts of the detectors in `scripts/release/product-source-rules.mjs` (and the extended
 * history patterns), plus the unlisted control markers. A file may not exceed its row, a new file
 * may not appear, and a row above the file's real count is stale: `npm run lint:source-rules:baseline`
 * rewrites the file after a fix.
 */
const SOURCE_RULES_BASELINE: Record<string, Record<string, number>> = JSON.parse(
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "source-rules.baseline.json"),
    "utf8"
  )
);

/** What each baselined rule asks for; the heuristic of each detector is documented in `product-source-rules.mjs`. */
const SOURCE_RULE_GUIDANCE: Record<string, string> = {
  extendedHistory:
    "Comments narrate history (month-year stamps, session ids, Phase-N, 'used to', 'no longer does', 'was removed', '<Product>-parity', 'inspired by'). State the why that is true today; history goes in the commit body.",
  timerLiterals:
    "A numeric literal sets a timer or deadline. Variable external latency comes from utils/learned-deadline.ts; a fixed bound becomes a named constant with an @provenance tag.",
  localLimitConstants:
    "A local limit / budget / deadline constant holds a bare number. Name it at module level with an @provenance tag (see Glossary: Provenance tag), derive it, or scale it with scaleToolBudget.",
  rawToolArgumentParses:
    "JSON.parse of a provider's function.arguments outside the airlock. Use parseNormalizedToolArguments (agent/dialect/tool-arg-normalize.ts) so no tool silently narrows its input.",
  humanTextCuts:
    "slice / substring / substr cuts human text by code units and can split a grapheme or a script. Use truncate (utils/text-utils.ts), graphemeCutIndex or latinEquivalentCutIndex (utils/text-segmentation.ts).",
  testEnvironmentBranches:
    "Product code branches on the test runner (VITEST, NODE_ENV=test, import.meta.vitest). Inject the seam through the options or deps the test builds instead.",
  unusedExports:
    "An exported name no file imports and its own file does not use. Delete it, or drop the export keyword if only its file needs it."
};

function sourceOf(text: string): ts.SourceFile {
  return ts.createSourceFile("sample.ts", text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
}

describe("product source AST ratchets", () => {
  // One parse of every product file feeds both ratchets.
  let scan: ReturnType<typeof scanProductSources>;
  let measured: ReturnType<typeof measureSourceRules>;
  beforeAll(() => {
    scan = scanProductSources(REPO_ROOT);
    measured = measureSourceRules(REPO_ROOT, scan);
  }, 120_000);

  it.each(SOURCE_RULE_NAMES)("%s: no file grows or appears beyond the baseline", (rule) => {
    const baseline = SOURCE_RULES_BASELINE[rule] ?? {};
    const current = measured[rule as keyof typeof measured] as Record<string, number>;
    const grown = Object.entries(current)
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} > baseline ${baseline[file] ?? 0}`);
    expect(grown, SOURCE_RULE_GUIDANCE[rule]).toEqual([]);
  });

  it.each(SOURCE_RULE_NAMES)("%s: no baseline row is above the file's real count", (rule) => {
    const baseline = SOURCE_RULES_BASELINE[rule] ?? {};
    const current = measured[rule as keyof typeof measured] as Record<string, number>;
    const stale = Object.entries(baseline)
      .filter(([file, count]) => (current[file] ?? 0) < count)
      .map(([file, count]) => `${file}: ${current[file] ?? 0} < baseline ${count}`);
    expect(
      stale,
      `Lower these rows (npm run lint:source-rules:baseline) so the class only shrinks. ${SOURCE_RULE_GUIDANCE[rule]}`
    ).toEqual([]);
  });

  it(`keeps every function under ${FUNCTION_LENGTH_THRESHOLD} lines unless it is baselined`, () => {
    const offenders = Object.entries(scan.functions)
      .filter(([key]) => !(key in FUNCTION_LENGTH_BASELINE))
      .map(([key, length]) => `${key}: ${length} lines`);
    expect(
      offenders,
      "Extract named functions with explicit parameters; do not add a baseline row."
    ).toEqual([]);
  });

  it("never lets a baselined function grow", () => {
    const grown = Object.entries(FUNCTION_LENGTH_BASELINE)
      .filter(([key, recorded]) => (scan.functions[key] ?? 0) > recorded)
      .map(([key, recorded]) => `${key}: ${scan.functions[key]} > baseline ${recorded}`);
    expect(grown).toEqual([]);
  });

  it("drops baseline rows whose function is gone or fell under the threshold", () => {
    const stale = Object.keys(FUNCTION_LENGTH_BASELINE).filter((key) => !(key in scan.functions));
    expect(
      stale,
      "Delete these rows from function-length.baseline.json (or run `npm run lint:function-length:baseline`) so the class only shrinks."
    ).toEqual([]);
  });

  it("requires an @provenance tag on every new named numeric constant", () => {
    const baselined = new Set(NUMERIC_PROVENANCE_BASELINE);
    const offenders = scan.numeric
      .filter((constant) => !constant.kind && !baselined.has(constant.key))
      .map((constant) => `${constant.key} (line ${constant.line})`);
    expect(
      offenders,
      `State where the value comes from: add \`@provenance <kind>\` (${PROVENANCE_KINDS.join(" | ")}) on its own line at the end of the constant's JSDoc, or as \`// @provenance <kind>\` on the line above. See "Provenance tag" in docs/Glossary.md; do not add a baseline row.`
    ).toEqual([]);
  });

  it("drops numeric-provenance baseline rows whose constant is gone or now tagged", () => {
    const untagged = new Set(
      scan.numeric.filter((constant) => !constant.kind).map((constant) => constant.key)
    );
    const stale = NUMERIC_PROVENANCE_BASELINE.filter((key) => !untagged.has(key));
    expect(
      stale,
      "Delete these rows from numeric-provenance.baseline.json (or run `npm run lint:numeric-provenance:baseline`) so the class only shrinks."
    ).toEqual([]);
  });

  it("holds the history-in-comments total at or below its ceiling", () => {
    const total = scan.historyHits.reduce((sum, hit) => sum + hit.count, 0);
    const perFile = new Map<string, string[]>();
    for (const hit of scan.historyHits) {
      perFile.set(hit.file, [...(perFile.get(hit.file) ?? []), `${hit.line}:${hit.pattern}`]);
    }
    const worst = [...perFile.entries()]
      .sort(([, a], [, b]) => b.length - a.length)
      .slice(0, 10)
      .map(([file, spots]) => `${file} (${spots.length}) ${spots.slice(0, 4).join(" ")}`);
    expect(
      total,
      `Comments carry history markers (dates, §, Phase n, tracker paths, finding ids): ${total} > ${HISTORY_COMMENT_BASELINE}. State the why that is true today and put history in the commit body. Heaviest files:\n${worst.join("\n")}`
    ).toBeLessThanOrEqual(HISTORY_COMMENT_BASELINE);
  });

  it("leaves no optional wiring hook that production never sets", () => {
    const unwired = scan.wiring
      .filter(
        (member) => member.file.startsWith("packages/") && !member.file.includes("/fixtures/")
      )
      .filter((member) => !member.testSeam && !scan.writtenNames.has(member.name))
      .map((member) => `${member.file}:${member.line} ${member.key}`);
    expect(
      unwired,
      'No product source sets these optional members, so their default always decides. Wire the real value, or delete the member with its default; a deliberate test-only replacement says "Test seam" in the member\'s doc comment.'
    ).toEqual([]);
  });
});

/** Public class properties a caller could assign: neither `readonly` nor `private`. */
function assignableClassProperties(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node)) {
      for (const member of node.members) {
        if (!ts.isPropertyDeclaration(member)) continue;
        const kinds = new Set((member.modifiers ?? []).map((modifier) => modifier.kind));
        if (kinds.has(ts.SyntaxKind.ReadonlyKeyword) || kinds.has(ts.SyntaxKind.PrivateKeyword)) {
          continue;
        }
        found.push(`${node.name?.text ?? "class"}.${member.name.getText(source)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("loop turn state ownership", () => {
  const ORCHESTRATOR_DIR = "packages/runtime/src/agent/orchestrator";
  const LOOP_TURN_DIR = `${ORCHESTRATOR_DIR}/loop-turn`;

  it("keeps LoopTurnContext and its state units free of assignable fields", () => {
    const files = readdirSync(path.join(REPO_ROOT, LOOP_TURN_DIR)).filter(
      (name) => /^loop-turn-.*\.ts$/.test(name) && !name.endsWith(".test.ts")
    );
    expect(files).toContain("loop-turn-context.ts");
    const assignable = files.flatMap((name) =>
      assignableClassProperties(
        sourceOf(readFileSync(path.join(REPO_ROOT, LOOP_TURN_DIR, name), "utf8"))
      ).map((property) => `${name}: ${property}`)
    );
    expect(
      assignable,
      "Run state changes through a named method of the unit that owns it: make the property private or readonly and add the method to that unit (loop-turn-*-state.ts)."
    ).toEqual([]);
  });

  /**
   * Wiring and configuration the orchestrator host still takes by assignment
   * (set once by `instance-bootstrap.ts` or through a public setter). The list
   * only shrinks: a new assignable host field fails, and so does a row whose
   * field is gone or became readonly.
   */
  const HOST_ASSIGNABLE_BASELINE = [
    "embedTexts",
    "enableThinking",
    "forkSkillCall",
    "gateway",
    "gatewayForRole",
    "getServedContextTokens",
    "history",
    "loopGuard",
    "maxTurns",
    "middlewares",
    "modelForRole",
    "modelProfileCache",
    "refreshToolsForContext",
    "resolveAttachments",
    "resolveCapabilityCall",
    "searchProjectKnowledge",
    "sessionSuccessfulToolchainInstall",
    "subAgentHandler",
    "systemPrompt",
    "toolContextReminder"
  ];

  it("keeps the orchestrator host's assignable fields at or below the baseline", () => {
    const source = (name: string): ts.SourceFile =>
      sourceOf(readFileSync(path.join(REPO_ROOT, ORCHESTRATOR_DIR, name), "utf8"));
    const assignable = assignableClassProperties(source("orchestrator-state.ts"))
      .map((property) => property.replace("AgentOrchestratorState.", ""))
      .sort();
    expect(
      assignable,
      "Host run state lives in a unit (host-*-state.ts) and changes through its named methods; wiring is readonly. Do not add a baseline row — and delete the row of a field that left."
    ).toEqual(HOST_ASSIGNABLE_BASELINE);

    const units = readdirSync(path.join(REPO_ROOT, ORCHESTRATOR_DIR)).filter(
      (name) => /^host-.*-state\.ts$/.test(name) && !name.endsWith(".test.ts")
    );
    expect(units.length).toBeGreaterThan(0);
    expect(
      units.flatMap((name) =>
        assignableClassProperties(source(name)).map((property) => `${name}: ${property}`)
      )
    ).toEqual([]);
  });

  /**
   * Members of each group of the host surface (`phases/types.ts`). The numbers
   * only shrink: a phase that needs something new takes it as a parameter or
   * from the state unit that owns it, and a member that left lowers its row.
   */
  const HOST_SURFACE_BASELINE: Record<string, number> = {
    OrchestratorServices: 15,
    OrchestratorRunState: 9,
    OrchestratorSettings: 8,
    OrchestratorCallbacks: 10,
    OrchestratorControl: 11
  };

  /**
   * What one phase alone reads (`phases/phase-hosts.ts`): its member count and
   * the phase files that may name the interface. A member a second phase
   * starts to read moves to the shared surface, where its group's row forbids
   * the growth.
   */
  const PHASE_HOST_BASELINE: Record<string, { members: number; files: RegExp }> = {
    AssemblePhaseHost: { members: 1, files: /^assemble-request/ },
    StreamPhaseHost: { members: 1, files: /^stream-turn/ },
    ExecutePhaseHost: { members: 12, files: /^execute-tools/ },
    FinalizePhaseHost: { members: 2, files: /^(finalize-turn|completion-verification)/ },
    RunLoopPhaseHost: { members: 4, files: /^run-loop/ }
  };

  const interfaceSizes = (file: string): Record<string, number> => {
    const source = sourceOf(readFileSync(path.join(REPO_ROOT, ORCHESTRATOR_DIR, file), "utf8"));
    const sizes: Record<string, number> = {};
    for (const statement of source.statements) {
      if (ts.isInterfaceDeclaration(statement)) {
        sizes[statement.name.text] = statement.members.length;
      }
    }
    return sizes;
  };

  it("keeps each group of the orchestrator host surface at its baseline size", () => {
    const types = sourceOf(
      readFileSync(path.join(REPO_ROOT, ORCHESTRATOR_DIR, "phases", "types.ts"), "utf8")
    );
    let hostGroups: string[] = [];
    for (const statement of types.statements) {
      if (!ts.isInterfaceDeclaration(statement)) continue;
      if (statement.name.text === "OrchestratorHost") {
        expect(statement.members, "OrchestratorHost declares no member of its own").toHaveLength(0);
        hostGroups = (statement.heritageClauses ?? [])
          .flatMap((clause) => clause.types.map((type) => type.expression.getText(types)))
          .sort();
      }
    }
    expect(hostGroups, "a new group is a new row here, with its size").toEqual(
      Object.keys(HOST_SURFACE_BASELINE).sort()
    );
    const sizes = interfaceSizes("phases/types.ts");
    expect(
      Object.fromEntries(Object.keys(HOST_SURFACE_BASELINE).map((name) => [name, sizes[name]])),
      "The host surface only shrinks: pass what one phase needs as a parameter or keep it in its state unit; when a member leaves, lower the row."
    ).toEqual(HOST_SURFACE_BASELINE);
  });

  it("keeps each phase host at its baseline size and inside its phase", () => {
    expect(
      interfaceSizes("phases/phase-hosts.ts"),
      "A phase host only shrinks, and a new one is a new row here with its phase files."
    ).toEqual(
      Object.fromEntries(
        Object.entries(PHASE_HOST_BASELINE).map(([name, row]) => [name, row.members])
      )
    );
    const phaseDir = path.join(REPO_ROOT, ORCHESTRATOR_DIR, "phases");
    const outside: string[] = [];
    for (const file of readdirSync(phaseDir)) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file === "phase-hosts.ts") continue;
      const source = sourceOf(readFileSync(path.join(phaseDir, file), "utf8"));
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && node.text in PHASE_HOST_BASELINE) {
          if (!PHASE_HOST_BASELINE[node.text]!.files.test(file))
            outside.push(`${file}: ${node.text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(
      [...new Set(outside)],
      "Only the phase's own files name its host; a caller from another phase takes the callee's exported host type."
    ).toEqual([]);
  });

  it("recognizes an assignable property and skips readonly and private ones", () => {
    const sample = sourceOf(
      "class Sample { open = 0; readonly fixed = 1; private hidden = 2; private readonly both = 3; method() {} }"
    );
    expect(assignableClassProperties(sample)).toEqual(["Sample.open"]);
  });
});

describe("product source scan primitives", () => {
  it("names functions by path and numbers repeated keys", () => {
    const sf = sourceOf(`
      export class Box {
        get size() { return 1; }
        put(x: number) { return () => x; }
      }
      export const make = () => {
        const helper = function () { return 2; };
        items.map((i) => i);
        items.map((i) => i + 1);
        return helper;
      };
      const table = { build() { return 3; } };
    `);
    expect(measureFunctions(sf).map((fn) => fn.key)).toEqual([
      "Box.get size",
      "Box.put",
      "Box.put>~anon",
      "make",
      "make>helper",
      "make>~map",
      "make>~map#2",
      "table.build"
    ]);
  });

  it("measures a function from its first to its last line, ignoring the doc comment", () => {
    const sf = sourceOf("/** doc */\nfunction f() {\n  return 1;\n}\n");
    expect(measureFunctions(sf)).toEqual([{ key: "f", length: 3 }]);
  });

  it("reads comments only, not string or template contents", () => {
    const sf = sourceOf(
      "const a = '// not a comment';\nconst b = `/* nor this ${a} */`;\n// real\nfunction f() {\n  /* inner */\n}\n"
    );
    expect(extractComments(sf).map((comment) => comment.text)).toEqual(["// real", "/* inner */"]);
  });

  it("counts history markers but skips calibration lines and plain labels", () => {
    const comments = [
      { line: 1, text: "// Phase 4 retro (2026-10-07), see docs/tracker/Plan.md §3 (audit B4)" },
      {
        line: 2,
        text: "/**\n * measured 2026-10-07 on the bundled model\n * Source label [A1 p. 3] and S3\n */"
      },
      { line: 3, text: "// The cap used to live here (soak 2026-07)." },
      { line: 4, text: "// A handle used to hold the lock; a range 2026-10-07 is one date." }
    ];
    const byPattern = Object.fromEntries(
      historyMarkers(comments).map((hit) => [hit.pattern, hit.count])
    );
    expect(byPattern).toEqual({
      isoDate: 1,
      sectionRef: 1,
      trackerDoc: 1,
      phase: 1,
      findingId: 1,
      yearMonth: 1,
      usedTo: 1
    });
  });

  it("reads GUI design-rule citations in client code as references, not finding ids", () => {
    const comments = [
      { line: 1, text: "// Refusal stays inline (C5); rows as the switcher's (P3/P4) (R7)" }
    ];
    expect(historyMarkers(comments).map((hit) => hit.count)).toEqual([3]);
    expect(historyMarkers(comments, { guiRuleRefs: true })).toEqual([
      { line: 1, pattern: "findingId", count: 1 }
    ]);
  });

  it("counts named numeric constants and reads their @provenance tag", () => {
    const sf = sourceOf(`
      /**
       * Why this size.
       * @provenance measured
       */
      export const DOC_TAGGED = 4 * 1024;
      // @provenance cap
      const LINE_TAGGED = 60_000;
      const TRAILING_TAGGED = 250; // @provenance prior
      const UNTAGGED = 1_400 / DOC_TAGGED;
      /** Mentions a tag in prose only, @provenance is missing a kind. */
      const BAD_KIND = 9;
      // @provenance cap

      const AFTER_GAP = 12;
      const NEGATIVE = -5;
      class Gate {
        /** @provenance design */
        static readonly STATIC_TAGGED = 7;
        private static readonly STATIC_UNTAGGED = 0.35;
        readonly instanceField = 3;
      }
    `);
    expect(numericConstants(sf).map((constant) => [constant.key, constant.kind ?? null])).toEqual([
      ["DOC_TAGGED", "measured"],
      ["LINE_TAGGED", "cap"],
      ["TRAILING_TAGGED", "prior"],
      ["UNTAGGED", null],
      ["BAD_KIND", null],
      ["AFTER_GAP", null],
      ["NEGATIVE", null],
      ["Gate.STATIC_TAGGED", "design"],
      ["Gate.STATIC_UNTAGGED", null]
    ]);
  });

  it("leaves indices, calls, aliases, non-constant names and non-numeric values out of the numeric count", () => {
    const sf = sourceOf(`
      const NONE = -1;
      const ZERO = 0;
      const ONE = 1;
      const TWO = 2;
      const SCALED = scaleToolBudget(6_000);
      const ALIAS = OTHER_LIMIT;
      const SPREAD = [1, 2, 3];
      const LABEL = "40";
      const camelLimit = 40;
      let MUTABLE = 40;
      const FLOOR = Math.floor(2.5);
      function inner() {
        const LOCAL_LIMIT = 99;
        return LOCAL_LIMIT;
      }
    `);
    expect(numericConstants(sf)).toEqual([]);
  });

  it("does not read a provenance tag as a history marker", () => {
    const comments = extractComments(
      sourceOf(
        "/**\n * Why.\n * @provenance calibrated\n */\nconst X = 5;\n// @provenance cap\nconst Y = 6;\n"
      )
    );
    expect(historyMarkers(comments)).toEqual([]);
  });

  it("lists optional members of wiring interfaces and the member names a file sets", () => {
    const sf = sourceOf(`
      interface ProbeDeps {
        required: () => void;
        /** Test seam — defaults to Date.now. */
        now?: () => number;
        onDone?: () => void;
      }
      type ProbeOptions = { limit?: number };
      interface ProbeResult { note?: string }
      const deps = { required() {}, ["computed"]: 1 };
      class Probe { constructor(private readonly host: unknown) {} field = 1; }
      target.assigned = 2;
    `);
    expect(optionalWiringMembers(sf).map((m) => [m.key, m.testSeam])).toEqual([
      ["ProbeDeps.now", true],
      ["ProbeDeps.onDone", false],
      ["ProbeOptions.limit", false]
    ]);
    expect([...writtenMemberNames(sf)].sort()).toEqual(["assigned", "field", "host", "required"]);
  });
});
