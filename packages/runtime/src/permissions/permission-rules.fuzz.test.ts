import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../fuzz-config.js";

import {
  evaluatePermissionRules,
  globToRegExp,
  pathGlobMatches,
  type ParsedPermissionRule,
  type PermissionCallFacts
} from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

const ROOT = "/work/proj";
const NAMES = ["secrets", "src", "a", "b", ".env", "keys.pem", "node_modules", "x.ts"];

const segment = fc.constantFrom(...NAMES);
const relPath = fc.array(segment, { minLength: 1, maxLength: 5 });

const globPart = fc.constantFrom(...NAMES, "*", "**", "*.pem", "?", "[ab]", "{a,b}", ".*");
const ruleGlob = fc
  .tuple(
    fc.constantFrom("", "./", "/", "//work/proj/", "**/"),
    fc.array(globPart, { minLength: 1, maxLength: 4 })
  )
  .map(([lead, parts]) => `${lead}${parts.join("/")}`);

function denyRule(glob: string): ParsedPermissionRule {
  const rule = parsePermissionRule(`Read(${glob})`, "deny", "project");
  if (!rule) throw new Error(`rule did not parse: ${glob}`);
  return rule;
}

const permissionRuleMatches = (
  rule: ParsedPermissionRule,
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform
): boolean => evaluatePermissionRules([rule], facts, workspaceRoot, platform) !== undefined;

const readsOf = (rule: ParsedPermissionRule, p: string, platform: NodeJS.Platform) =>
  permissionRuleMatches(rule, { toolName: "workspace_read", paths: [p] }, ROOT, platform);

/** The same file spelled with detours the filesystem resolves away. */
function spellings(parts: string[]): string[] {
  const canon = parts.join("/");
  const detour = [parts[0], "x", "..", ...parts.slice(1)].join("/");
  return [
    canon,
    `./${canon}`,
    `${ROOT}/${canon}`,
    detour,
    `${parts.join("/./")}`,
    `${parts.join("//")}`,
    `../proj/${canon}`,
    `${ROOT}/a/../${canon}`,
    `a/../b/../${canon}`
  ];
}

describe("permission glob properties", () => {
  it("a deny rule keeps matching a path after path normalization", () => {
    fc.assert(
      fc.property(
        ruleGlob,
        relPath,
        fc.constantFrom<NodeJS.Platform>("darwin", "linux"),
        (glob, parts, platform) => {
          const rule = denyRule(glob);
          const verdict = readsOf(rule, parts.join("/"), platform);
          for (const spelling of spellings(parts)) {
            expect(readsOf(rule, spelling, platform), `${glob} vs ${spelling}`).toBe(verdict);
          }
          // The decision plane agrees: a matching deny rule is what evaluate returns (a folder
          // read that merely contains the ruled place asks instead of denying).
          const decided = evaluatePermissionRules(
            [rule],
            { toolName: "workspace_read", paths: [parts.join("/")] },
            ROOT,
            platform
          );
          expect(decided !== undefined).toBe(verdict);
        }
      ),
      fuzzParams(600)
    );
  });

  it("a deny rule on a directory covers everything below it, however deep", () => {
    fc.assert(
      fc.property(segment, relPath, (dir, below) => {
        const rule = denyRule(`${dir}/**`);
        const target = [dir, ...below].join("/");
        expect(readsOf(rule, target, "linux")).toBe(true);
        expect(readsOf(rule, `${target}/x/../${below[0]}`, "linux")).toBe(true);
        expect(readsOf(rule, `${dir}/x/../${below.join("/")}`, "linux")).toBe(true);
      }),
      fuzzParams(200)
    );
  });

  it("a deny rule folds case where the filesystem does", () => {
    fc.assert(
      fc.property(ruleGlob, relPath, (glob, parts) => {
        const rule = denyRule(glob);
        const path = parts.join("/");
        if (readsOf(rule, path, "darwin"))
          expect(readsOf(rule, path.toUpperCase(), "darwin")).toBe(true);
      }),
      fuzzParams(300)
    );
  });

  it("no rule text or path throws, and matching finishes quickly", () => {
    const glyphs = [
      "*",
      "**",
      "/",
      "?",
      "[a-c]",
      "[",
      "]",
      "{a,b}",
      "{",
      "}",
      "a",
      "(",
      ")",
      "|",
      "\\",
      "!",
      "@(a)",
      "+(a)",
      "..",
      "~/",
      "//"
    ];
    const hostileGlob = fc
      .array(fc.oneof(fc.constantFrom(...glyphs), fc.string({ maxLength: 3 })), { maxLength: 10 })
      .map((p) => p.join(""));
    const longPath = fc
      .tuple(fc.constantFrom("a", "aa", "ab/"), fc.integer({ min: 1, max: 24 }))
      .map(([unit, n]) => unit.repeat(n));
    fc.assert(
      fc.property(
        hostileGlob,
        fc.oneof(longPath, fc.string({ maxLength: 60 })),
        fc.constantFrom("Read", "Edit", "Write"),
        fc.constantFrom("deny", "ask", "allow"),
        (glob, target, tool, decision) => {
          const start = performance.now();
          const rule = parsePermissionRule(`${tool}(${glob})`, decision, "user");
          if (rule) {
            let result: boolean | undefined;
            try {
              result = permissionRuleMatches(
                rule,
                { toolName: "workspace_read", paths: [target] },
                ROOT,
                "linux"
              );
            } catch (error) {
              // picomatch refuses some malformed globs; the refusal must be an Error, not a hang.
              expect(error).toBeInstanceOf(Error);
            }
            expect(result === undefined || typeof result === "boolean").toBe(true);
          }
          expect(performance.now() - start).toBeLessThan(MAX_MATCH_MS);
        }
      ),
      fuzzParams(800)
    );
  });

  it("a rule that ends in backslashes terminates", () => {
    for (const glob of ["src\\\\", "src\\", "a\\\\\\\\"]) {
      const rule = denyRule(glob);
      expect(typeof readsOf(rule, glob, "linux"), glob).toBe("boolean");
      expect(readsOf(rule, "src/other", "linux"), glob).toBe(false);
    }
  });

  it("a realistic stack of globstars matches a deep path in bounded time", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 5, max: 60 }),
        (stars, length) => {
          const start = performance.now();
          globToRegExp(`${"**/a/".repeat(stars)}b`).test(`/${"a/".repeat(length)}c`);
          expect(performance.now() - start).toBeLessThan(MAX_MATCH_MS);
        }
      ),
      fuzzParams(40)
    );
  });

  // picomatch compiles each `**` to a nested quantifier, so a rule that stacks them backtracks
  // with a degree equal to the stack depth. A project deny rule is attacker-writable: what the
  // work budget cannot afford is answered without matching — matched for a deny, not for an allow.
  it("a stack of six globstars is answered within the work budget", () => {
    const glob = `${"**/a/".repeat(6)}b`;
    const target = `/${"a/".repeat(36)}c`;
    const start = performance.now();
    expect(pathGlobMatches(glob, target, true)).toBe(true);
    expect(pathGlobMatches(glob, target, false)).toBe(false);
    expect(performance.now() - start).toBeLessThan(20);
  });

  it("stacked directory-spanning wildcards are answered within the work budget", () => {
    for (const stack of [6, 8]) {
      const glob = `${"**/*a".repeat(stack)}b`;
      const target = `/${"a/".repeat(40)}c`;
      const start = performance.now();
      expect(pathGlobMatches(glob, target, true)).toBe(true);
      expect(pathGlobMatches(glob, target, false)).toBe(false);
      expect(performance.now() - start).toBeLessThan(20);
    }
  });

  it("repeated globstars collapse and match what one globstar matches", () => {
    const start = performance.now();
    const stacked = `${"**/".repeat(40)}a/b`;
    expect(pathGlobMatches(stacked, `/${"d/".repeat(300)}a/b`, false)).toBe(true);
    expect(pathGlobMatches(stacked, `/${"d/".repeat(300)}a/c`, false)).toBe(false);
    expect(pathGlobMatches("/src/**/**", "/src/a/b", false)).toBe(true);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it("a rule inside the budget matches exactly as its regexp does", () => {
    const glob = "/ws/**/node_modules/**/*.js";
    expect(pathGlobMatches(glob, "/ws/a/node_modules/b/c.js", false)).toBe(true);
    expect(pathGlobMatches(glob, "/ws/a/lib/c.js", false)).toBe(false);
  });
});

/** @provenance design only a catastrophic regex or a hang reaches this on a loaded machine */
const MAX_MATCH_MS = 3000;
