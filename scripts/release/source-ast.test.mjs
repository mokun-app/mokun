import { describe, expect, it } from "vitest";
import {
  calls,
  importSpecifiers,
  newExpressions,
  parseSource,
  propertyAccesses,
  propertyAssignments,
  stringLiterals,
  stringUnionMembers,
  topLevelConst,
  typeAssertions
} from "./source-ast.mjs";

const SAMPLE = `
// import { fake } from "./comment.js";
import { a } from "./a.js";
import type { T } from "./types.js";
export { b } from "./b.js";
const lazy = await import("./lazy.js");
const legacy = require("./legacy.cjs");
/** ctx.docOnly */
const read = ctx.sessionId + ctx?.store;
const text = "ctx.inString";
type Kind = "alpha" | "beta" | number;
const TABLE = { one: "1", "two": "2" } as const;
host.recordRecovery(event, 3);
const client = new Client({});
const cast = value as Widget;
`;

describe("source-ast", () => {
  const sf = parseSource(SAMPLE);

  it("lists real module specifiers and ignores comments and strings", () => {
    expect(
      importSpecifiers(sf).map(({ specifier, typeOnly, deferred }) => [
        specifier,
        typeOnly,
        deferred
      ])
    ).toEqual([
      ["./a.js", false, false],
      ["./types.js", true, false],
      ["./b.js", false, false],
      ["./lazy.js", false, true],
      ["./legacy.cjs", false, true]
    ]);
  });

  it("finds property reads, calls and constructions by syntax", () => {
    expect(propertyAccesses(sf, "ctx").map((read) => read.name)).toEqual(["sessionId", "store"]);
    expect(calls(sf, "recordRecovery")).toHaveLength(1);
    expect(newExpressions(sf, "Client")).toHaveLength(1);
    expect(typeAssertions(sf).map((assertion) => assertion.type)).toContain("Widget");
  });

  it("reads string literals only from code", () => {
    const texts = stringLiterals(sf).map((literal) => literal.text);
    expect(texts).toContain("ctx.inString");
    expect(texts).not.toContain("./comment.js");
  });

  it("reads unions, tables and top-level constants", () => {
    expect(stringUnionMembers(sf, "Kind")).toEqual(["alpha", "beta"]);
    expect(propertyAssignments(sf, "two").map((entry) => entry.value.getText(sf))).toEqual(['"2"']);
    expect(topLevelConst(sf, "TABLE")?.getText(sf)).toBe('{ one: "1", "two": "2" }');
    expect(topLevelConst(sf, "missing")).toBeUndefined();
  });
});
