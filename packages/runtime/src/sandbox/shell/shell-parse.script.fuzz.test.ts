/**
 * Scripts put together from commands with known names: the parser must find
 * every one of them as a command of its own. A command read as an argument of
 * its neighbour reaches no safety check.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";
import { classifyShellSafety } from "../../tools/shell/shell-safety-policy.js";
import { splitShellCommandSegments } from "./shell-command-segments.js";
import { parseShell } from "./shell-parse.js";

const command = fc
  .tuple(
    fc.constantFrom("", "", "", "A=1 ", "> f "),
    fc.constantFrom("", " x", " -v 'a b'", ' "q $y"', " -30", " *.ts", " $(pwd)", " \\\n  y"),
    fc.constantFrom("", "", " 2>/dev/null", " > out 2>&1", " 2>&1", " < in", " >> f", " <<< hi")
  )
  .map(([before, args, redirect]) => `${before}cmd${args}${redirect}`);
const joined = (
  part: fc.Arbitrary<string>,
  maxLength: number,
  ...by: string[]
): fc.Arbitrary<string> =>
  fc
    .tuple(part, fc.array(fc.tuple(fc.constantFrom(...by), part), { maxLength: maxLength - 1 }))
    .map(([first, rest]) => first + rest.flat().join(""));
const pipeline = joined(command, 5, " | ", " |& ", " |\n  ", "|");
const list = joined(pipeline, 3, " && ", " || ", " && \\\n ");
const LINE_ENDS = ["\n", "\n", "; ", " &\n", "\n\n", " # note\n", "\n# note \\\n"];
const compound = fc
  .tuple(joined(list, 3, ...LINE_ENDS), list)
  .chain(([body, one]) =>
    fc.constantFrom(
      `{ ${body}\n}`,
      `( ${body}\n) | cmd`,
      `if ${one}; then\n${body}\nfi`,
      `for i in a b; do\n${body}\ndone > h`,
      `while ${one}; do ${body}\ndone`,
      `case $x in\n  a) ${one} ;;\n  *) ${body}\n  ;;\nesac`,
      `f() {\n${body}\n}`,
      `cmd <<'EOF'\ncd "data"\nEOF\n${body}`
    )
  );
const script = joined(fc.oneof({ weight: 4, arbitrary: list }, compound), 5, ...LINE_ENDS);

/** The script with `cmd` numbered in order, and the names a shell would run. */
function numbered(text: string): { source: string; names: string[] } {
  const names: string[] = [];
  const source = text.replace(/\bcmd\b/g, () => {
    names.push(`cmd${names.length}`);
    return names.at(-1)!;
  });
  return { source, names };
}

describe("every command of a script", () => {
  it("is a unit of its own in a script the parser reads", () => {
    fc.assert(
      fc.property(script, (text) => {
        const { source, names } = numbered(text);
        const parse = parseShell(source);
        // Text the grammar rejects is one opaque command, which every check asks about.
        if (!parse.ok) return;
        const found = parse.units
          .filter((unit) => unit.kind === "command")
          .map((unit) => unit.words.map((word) => word.text).filter((w) => /^cmd\d+$/.test(w)));
        expect(found.filter((unit) => unit.length > 0)).toEqual(names.map((name) => [name]));
      }),
      fuzzParams(300)
    );
  });

  it.each([
    "ls | sort | head -3\nrm -rf ~/x 2>/dev/null | cat",
    "ls | sort | head -3 2>&1\nrm -rf ~/x 2>/dev/null",
    "ls | sort | head -3 > out # note\nrm -rf ~/x 2>/dev/null | cat",
    "A=1 ls | sort | cat < in\n! rm -rf ~/x && ls"
  ])("is judged after a long pipeline: %j", (source) => {
    expect(classifyShellSafety(source, "/work/proj").level).toBe("destructive");
    expect(splitShellCommandSegments(source).some((s) => /^(?:! )?rm -rf/.test(s))).toBe(true);
    expect(parseShell(source).source).toBe(source);
  });
});
