import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import { isShellCommandAllowed } from "../../tools/shell/shell-allowlist-policy.js";
import {
  expandShellCommandSegments,
  shellCommandHasUnbalancedQuotes,
  splitShellCommandSegments
} from "./shell-command-segments.js";
import { parseShell } from "./shell-parse.js";
import { classifyShellSafety } from "../../tools/shell/shell-safety-policy.js";
import { shellWords } from "./shell-words.js";

const WS = "/work/proj";

const GLYPHS = [
  "'",
  '"',
  "`",
  "$(",
  ")",
  "(",
  "{",
  "}",
  "$",
  "${",
  "\\",
  ";",
  "&&",
  "||",
  "&",
  "|",
  "|&",
  "\n",
  "<<EOF\n",
  "EOF",
  "<<-",
  "<(",
  ">(",
  ">",
  ">>",
  "2>&1",
  "#",
  " ",
  "\t",
  "  ",
  "ls",
  "git status",
  "rm -rf x",
  "curl x",
  "sh",
  "x=1",
  "*",
  "?",
  "[a-z]",
  "{a,b}",
  "!",
  "~",
  "$((1+1))",
  "\\\n",
  "\r"
];

const hostile = fc
  .array(fc.oneof(fc.constantFrom(...GLYPHS), fc.string({ maxLength: 4 })), { maxLength: 30 })
  .map((parts) => parts.join(""));

/** @provenance design only a runaway parse reaches this on a loaded machine */
const MAX_PARSE_MS = 5000;

const BASES = ["git status", "npm test", "ls", "cat notes.txt", "echo hi", "node build.js"];

const space = fc.constantFrom("", " ", "  ", "\t", " \t ");
const dangerous = fc.constantFrom(
  (s: string) => `;${s}rm -rf x`,
  (s: string) => `&&${s}curl x`,
  (s: string) => `||${s}curl x`,
  (s: string) => `&${s}rm -rf x`,
  (s: string) => `|${s}sh`,
  (s: string) => `|&${s}sh`,
  (s: string) => `\n${s}rm -rf x`,
  (s: string) => `${s}$(x)`,
  (s: string) => `${s}"$(x)"`,
  (s: string) => `${s}\`x\``,
  (s: string) => `${s}"\`x\`"`,
  (s: string) => `${s}<(x)`
);

describe("shell parser properties", () => {
  it("no entry point throws on any text, and each answers within a time bound", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          hostile,
          fc.string({ maxLength: 120 }),
          fc.string({ unit: "binary", maxLength: 80 })
        ),
        (text) => {
          const start = performance.now();
          const parse = parseShell(text);
          expect(typeof parse.ok).toBe("boolean");
          expect(Array.isArray(splitShellCommandSegments(text))).toBe(true);
          expect(Array.isArray(splitShellCommandSegments(text, { splitPipes: false }))).toBe(true);
          expect(Array.isArray(expandShellCommandSegments(text))).toBe(true);
          expect(typeof shellCommandHasUnbalancedQuotes(text)).toBe("boolean");
          expect(Array.isArray(shellWords(text))).toBe(true);
          expect(typeof isShellCommandAllowed(text, [text, "ls"], WS)).toBe("boolean");
          expect(typeof isShellCommandAllowed(text, ["ls"])).toBe("boolean");
          expect(classifyShellSafety(text, WS).level).toBeTypeOf("string");
          expect(performance.now() - start).toBeLessThan(MAX_PARSE_MS);
        }
      ),
      fuzzParams(400)
    );
  });

  it("a line the parser rejects is one opaque segment and is never allowed", () => {
    fc.assert(
      fc.property(hostile, fc.constantFrom(...BASES), (text, base) => {
        const parse = parseShell(text);
        fc.pre(!parse.ok && text.trim().length > 0);
        expect(splitShellCommandSegments(text)).toEqual([text.trim()]);
        expect(shellCommandHasUnbalancedQuotes(text)).toBe(true);
        for (const allowed of [
          [text],
          [text.trim()],
          [base],
          [base, text.trim().split(/\s+/)[0] ?? ""]
        ]) {
          expect(isShellCommandAllowed(text, allowed, WS), JSON.stringify(text)).toBe(false);
          expect(isShellCommandAllowed(text, allowed), JSON.stringify(text)).toBe(false);
        }
      }),
      fuzzParams(600)
    );
  });

  it("a prefix-allowed command stops being allowed once something dangerous is appended", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...BASES),
        space,
        space,
        dangerous,
        fc.boolean(),
        (base, before, after, attach, rooted) => {
          const allowed = [base];
          expect(isShellCommandAllowed(base, allowed, rooted ? WS : undefined)).toBe(true);
          const line = `${before}${base}${after}${attach(after)}`;
          expect(
            isShellCommandAllowed(line, allowed, rooted ? WS : undefined),
            JSON.stringify(line)
          ).toBe(false);
        }
      ),
      fuzzParams(500)
    );
  });

  it("quoting the allowed command's words does not hide the appended command", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...BASES),
        fc.constantFrom("'", '"'),
        space,
        dangerous,
        (base, quote, gap, attach) => {
          const quoted = base
            .split(" ")
            .map((word) => `${quote}${word}${quote}`)
            .join(" ");
          const line = `${quoted}${gap}${attach(gap)}`;
          expect(isShellCommandAllowed(line, [base, quoted], WS), JSON.stringify(line)).toBe(false);
        }
      ),
      fuzzParams(300)
    );
  });

  it("a command named like an Object.prototype member is judged as an ordinary command", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"),
        fc.constantFrom("", " -c select", " x y"),
        (word, rest) => {
          const line = `${word}${rest}`;
          expect(() => classifyShellSafety(line, WS)).not.toThrow();
          expect(classifyShellSafety(line, WS).level).toBe("none");
          expect(isShellCommandAllowed(line, [word], WS)).toBe(true);
        }
      ),
      fuzzParams(30)
    );
  });
});
