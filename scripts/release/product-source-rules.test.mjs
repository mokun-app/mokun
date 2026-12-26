import { describe, expect, it } from "vitest";
import {
  mokunEnvReads,
  findUnusedExports,
  humanTextCuts,
  isBarrel,
  isHumanTextLayer,
  localLimitConstants,
  noticeMarkers,
  rawToolArgumentParses,
  testEnvironmentBranches,
  timerLiterals
} from "./product-source-rules.mjs";
import { historyMarkers } from "./product-source-scan.mjs";
import { parseSource } from "./source-ast.mjs";

const keys = (sites) => sites.map((site) => site.key);

describe("timer and deadline literals", () => {
  it("flags a literal handed to a timer or a deadline property, not an index or a name", () => {
    const sf = parseSource(`
      setTimeout(fn, 900);
      win.setInterval(fn, 6 * 60 * 1000);
      await sleep(400);
      AbortSignal.timeout(2_000);
      run({ timeout: 15_000, timeoutMs: 4_000, retryTimeoutMs: 9 });
      setTimeout(fn, DELAY_MS);
      setTimeout(fn, 0);
      sleep(1);
      run({ timeout: LIMIT, label: 900 });
    `);
    expect(keys(timerLiterals(sf))).toEqual([
      "setTimeout()",
      "setInterval()",
      "sleep()",
      "timeout()",
      "{ timeout: n }",
      "{ timeoutMs: n }",
      "{ retryTimeoutMs: n }"
    ]);
  });
});

describe("local limit constants", () => {
  it("flags a limit-named number in a function or camelCase at module level, unless tagged", () => {
    const sf = parseSource(`
      const MODULE_LIMIT = 40;
      // @provenance cap
      const maxChars = 100;
      const idleDebounceMs = 250;
      function f() {
        const retryLimit = 3;
        const IDLE_MS = 5_000;
        const tokens = 4_000;
        const budget = scaleToolBudget(6_000);
        const maxBytes = 1;
        const plainLimit = other;
        // @provenance derived
        const tagged = 1;
        const taggedCap = 9; // not a tag
      }
    `);
    expect(keys(localLimitConstants(sf))).toEqual([
      "idleDebounceMs",
      "retryLimit",
      "IDLE_MS",
      "taggedCap"
    ]);
  });
});

describe("raw tool-argument parsing", () => {
  it("flags JSON.parse of function.arguments, directly and through an alias", () => {
    const sf = parseSource(`
      const a = JSON.parse(call.function.arguments);
      const b = JSON.parse(tc.function?.arguments ?? "{}");
      const raw = call.function.arguments || "{}";
      const c = JSON.parse(raw);
      const { arguments: payload } = call.function;
      const d = JSON.parse(payload as string);
      const e = JSON.parse(settings.arguments);
      const f = parseNormalizedToolArguments(call.function.arguments);
      const g = JSON.parse(other);
    `);
    expect(rawToolArgumentParses(sf)).toHaveLength(4);
  });
});

describe("notice markers", () => {
  it("finds bracketed heads anywhere in a literal, not in comments or lowercase brackets", () => {
    const sf = parseSource(
      [
        'const a = "[TODO GATE] finish";',
        "const b = `see ${x} then [REPAIR STALL: n=${n}] and [MOKUN_CHAT_MODE name=1]`;",
        "const c = 'row [A1 p. 3] and [note] and [OK]';",
        "// [COMMENT HEAD] not a literal",
        'const d = "x [WARNING — slow]";'
      ].join("\n")
    );
    expect(keys(noticeMarkers(sf))).toEqual([
      "TODO GATE",
      "REPAIR STALL",
      "MOKUN_CHAT_MODE",
      "WARNING"
    ]);
  });
});

describe("human-text cuts", () => {
  it("flags budget cuts of text-named receivers, not arrays, positions or grapheme-safe cuts", () => {
    const sf = parseSource(`
      const a = message.slice(0, 80);
      const b = result.error.message.trim().slice(0, MAX_CHARS);
      const c = summary.substring(0, 200);
      const d = body.substr(0, 40);
      const e = messages.slice(0, 5);
      const f = text.slice(0, idx);
      const g = text.slice(0, text.indexOf("\\n"));
      const h = text.slice(0, -1);
      const i = text.slice(0, graphemeCutIndex(text, 80));
      const j = hash.slice(0, 8);
      const k = text.slice(2, 9);
      const l = userPrompt.slice(0, limit);
    `);
    expect(humanTextCuts(sf)).toHaveLength(5);
    expect(keys(humanTextCuts(sf))[0]).toBe(".slice(0, n)");
  });

  it("limits the rule to the layers whose strings reach the model or the user", () => {
    expect(isHumanTextLayer("packages/runtime/src/agent/x.ts")).toBe(true);
    expect(isHumanTextLayer("packages/runtime/src/provider/provider-errors.ts")).toBe(true);
    expect(isHumanTextLayer("packages/runtime/src/whiteboard/x.ts")).toBe(true);
    expect(isHumanTextLayer("packages/runtime/src/settings/app-settings.ts")).toBe(true);
    expect(isHumanTextLayer("packages/runtime/src/settings/caveman-prompt.ts")).toBe(true);
    expect(isHumanTextLayer("packages/runtime/src/settings/x.ts")).toBe(false);
    expect(isHumanTextLayer("packages/runtime/src/utils/x.ts")).toBe(false);
    expect(isHumanTextLayer("packages/host/src/x.ts")).toBe(false);
  });
});

describe("test-environment branches", () => {
  it("flags VITEST, NODE_ENV === test and import.meta.vitest", () => {
    const sf = parseSource(`
      if (process.env.VITEST) a();
      if (process.env["VITEST_WORKER_ID"]) a();
      if (process.env.NODE_ENV === "test") a();
      if (import.meta.vitest) a();
      if (process.env.NODE_ENV === "production") a();
      if (process.env.CI) a();
    `);
    expect(keys(testEnvironmentBranches(sf))).toEqual([
      "process.env.VITEST",
      "process.env.VITEST_WORKER_ID",
      'NODE_ENV === "test"',
      "import.meta.vitest"
    ]);
  });
});

describe("MOKUN_* environment reads", () => {
  it("counts reads and env-name literals, not writes, object keys or labels", () => {
    const sf = parseSource(`
      const a = process.env.MOKUN_ONE;
      const b = env["MOKUN_TWO"];
      const { MOKUN_THREE: three } = process.env;
      const c = envInt("MOKUN_FOUR");
      const ENV_FLAGS = ["MOKUN_FIVE"] as const;
      process.env.MOKUN_SIX = "1";
      env["MOKUN_EIGHT"] = "1";
      const label = "MOKUN_DECK";
      const child = { MOKUN_SEVEN: "1" };
    `);
    expect(keys(mokunEnvReads(sf))).toEqual([
      "MOKUN_ONE",
      "MOKUN_TWO",
      "MOKUN_THREE",
      "MOKUN_FOUR",
      "MOKUN_FIVE"
    ]);
  });
});

describe("extended history markers", () => {
  const hits = (text) =>
    historyMarkers([{ line: 1, text }], { extended: true }).map((hit) => hit.pattern);

  it("reads dates, ids, phases, narration and product comparisons", () => {
    expect(hits("// Sampling card, Aug 2026")).toEqual(["monthYear"]);
    expect(hits("// seen in session 4a45c6c5 and trace 75954b4f")).toEqual(["sessionId"]);
    expect(hits("// The Phase-4 planner")).toEqual(["phaseName"]);
    expect(hits("// It used to hand-roll the retry")).toEqual(["usedToNarration"]);
    expect(hits("// The cache no longer reads the file")).toEqual(["noLonger"]);
    expect(hits("// The guard was removed with the loop")).toEqual(["wasRemoved"]);
    expect(hits("// Zed-parity scrolling, inspired by Claude")).toEqual(["productComparison"]);
    expect(hits("// legacy from the v1 wire")).toEqual(["legacyFrom"]);
  });

  it("keeps runtime-state wording, purpose clauses, cross-client parity and calibration lines out", () => {
    expect(hits("// Drops rows when the tab no longer exists")).toEqual([]);
    expect(hits("// Submit identity used to scope records")).toEqual([]);
    expect(hits("// Swift parity: same keys")).toEqual([]);
    expect(hits("// A session id is a hex string")).toEqual([]);
    expect(hits("// measured Aug 2026: p95 40 ms")).toEqual([]);
  });
});

describe("unused exports", () => {
  const files = (entries) =>
    Object.entries(entries).map(([file, text]) => ({ file, sf: parseSource(text, file) }));
  const resolveFor = (from) => (specifier) =>
    specifier.startsWith(".")
      ? new URL(specifier.replace(/\.js$/, ".ts"), `file:///${from}`).pathname.slice(1)
      : undefined;
  const find = (entries, candidates) => findUnusedExports(files(entries), candidates, resolveFor);

  it("separates unused, test-only and used names", () => {
    const result = find(
      {
        "src/lib.ts": [
          "export const used = 1;",
          "export const unused = 2;",
          "export const onlyTests = 3;",
          "export const localOnly = 4;",
          "export function localUser() { return localOnly; }",
          "export interface Shape { a: 1 }",
          "export { used as renamed };"
        ].join("\n"),
        "src/user.ts": 'import { used, localUser } from "./lib.js"; used; localUser;',
        "src/lib.test.ts": 'import { onlyTests } from "./lib.js"; onlyTests;'
      },
      ["src/lib.ts", "src/user.ts"]
    );
    expect(result.unused.map((site) => site.name).sort()).toEqual(["Shape", "unused"]);
    expect(result.testOnly.map((site) => site.name)).toEqual(["onlyTests"]);
  });

  it("treats namespace members, whole-module reach and barrel re-exports as use", () => {
    const result = find(
      {
        "src/a.ts": "export const one = 1; export const two = 2;",
        "src/b.ts": "export const three = 3;",
        "src/c.ts": "export const four = 4;",
        "src/d.ts": "export const five = 5;",
        "src/index.ts": 'export { four } from "./c.js"; export * from "./d.js";',
        "src/user.ts": 'import * as a from "./a.js"; a.one; const m = await import("./b.js");'
      },
      ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"]
    );
    expect(result.unused.map((site) => site.name)).toEqual(["two"]);
  });

  it("reads the names a script destructures from loadRuntimeSource", () => {
    const result = find(
      {
        "src/a.ts": "export const one = 1; export const two = 2;",
        "src/user.ts": 'const { one } = await loadRuntimeSource(() => import("./a.js"));'
      },
      ["src/a.ts"]
    );
    expect(result.unused.map((site) => site.name)).toEqual(["two"]);
  });

  it("recognises barrel file names", () => {
    expect(isBarrel("packages/runtime/src/index.ts")).toBe(true);
    expect(isBarrel("packages/runtime/src/index-tools.ts")).toBe(true);
    expect(isBarrel("packages/runtime/src/agent/indexer.ts")).toBe(false);
  });
});
