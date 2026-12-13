import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { prepareToolCallThroughAirlock } from "./tool-airlock.js";
import { applyDeclaredArgumentRules } from "./declared-argument-rules.js";
import { isLossNote } from "./normalization-kinds.js";
import { measureToolFidelity } from "./fidelity-registry.js";

const SEARCH_SCHEMA = {
  type: "object",
  properties: {
    query: { type: "string" },
    queries: { type: "array", items: { type: "string" } },
    source_kind: { type: "string", enum: ["academic", "news"] },
    recency: { type: "string", enum: ["day", "week"] }
  }
};

describe("applyDeclaredArgumentRules", () => {
  it("folds a scalar into its plural twin, scalar first, without duplicates", () => {
    const args: Record<string, unknown> = { query: "alpha", queries: ["beta", "alpha"] };
    const notes = applyDeclaredArgumentRules("web_search", args, SEARCH_SCHEMA);
    expect(args).toEqual({ queries: ["alpha", "beta"] });
    expect(notes).toEqual(["merge_scalar_into_plural:/query"]);
    expect(notes.some(isLossNote)).toBe(false);
  });

  it("leaves a lone scalar and tools without twins alone", () => {
    const lone: Record<string, unknown> = { query: "alpha" };
    expect(applyDeclaredArgumentRules("web_search", lone, SEARCH_SCHEMA)).toEqual([]);
    expect(lone).toEqual({ query: "alpha" });
    const other: Record<string, unknown> = { query: "x", queries: ["y"] };
    expect(applyDeclaredArgumentRules("workspace_search", other, undefined)).toEqual([]);
  });

  it("merges path into paths for workspace_read, but never widens a delete", () => {
    const read: Record<string, unknown> = { path: "src/a.ts", paths: ["src/b.ts"] };
    applyDeclaredArgumentRules("workspace_read", read, undefined);
    expect(read).toEqual({ paths: ["src/a.ts", "src/b.ts"] });
    const remove: Record<string, unknown> = { path: "a.txt", paths: ["b.txt"] };
    expect(applyDeclaredArgumentRules("workspace_delete", remove, undefined)).toEqual([]);
    expect(remove).toEqual({ path: "a.txt", paths: ["b.txt"] });
  });

  it("merges url into urls for the fetch family", () => {
    const args: Record<string, unknown> = { url: "https://a.test", urls: ["https://b.test"] };
    applyDeclaredArgumentRules("web_fetch", args, undefined);
    expect(args.urls).toEqual(["https://a.test", "https://b.test"]);
  });

  it("drops an unknown filter value with a loss note and keeps a valid one", () => {
    const args: Record<string, unknown> = { query: "q", source_kind: "travel", recency: "week" };
    const notes = applyDeclaredArgumentRules("web_search", args, SEARCH_SCHEMA);
    expect(args).toEqual({ query: "q", recency: "week" });
    expect(notes).toEqual(["drop_unknown_filter_value:/source_kind"]);
    expect(notes.every(isLossNote)).toBe(true);
  });
});

describe("web_search and workspace_read fidelity", () => {
  it("reports queries beyond the cap as not run", () => {
    const queries = ["a", "b", "c", "d", "e", "f", "g"];
    const report = measureToolFidelity("web_search", { queries }, null, []);
    expect(report?.requested).toEqual({ queries: 7 });
    expect(report?.delivered).toEqual({ queries: 5 });
    expect(report?.dropped[0]?.what).toBe("2 of 7 queries");
  });

  it("is silent within the caps", () => {
    expect(measureToolFidelity("web_search", { queries: ["a", "b"] }, null, [])).toBeUndefined();
  });

  it("reports paths beyond the cap", () => {
    const paths = ["a", "b", "c", "d", "e", "f"];
    const report = measureToolFidelity("workspace_read", { paths }, null, []);
    expect(report?.delivered).toEqual({ paths: 5 });
  });
});

describe("through the airlock", () => {
  it("runs a web_search naming query, queries and an invented source_kind", () => {
    const schema = BUILTIN_TOOLS.find((tool) => tool.function.name === "web_search")?.function
      .parameters as Record<string, unknown>;
    const prepared = prepareToolCallThroughAirlock(
      {
        id: "c1",
        type: "function",
        function: {
          name: "web_search",
          arguments: JSON.stringify({ query: "a", queries: ["b"], source_kind: "travel" })
        }
      },
      schema,
      "enforce"
    );
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args).toEqual({ queries: ["a", "b"] });
    expect(prepared.input.normalizations).toEqual(
      expect.arrayContaining([
        "merge_scalar_into_plural:/query",
        "drop_unknown_filter_value:/source_kind"
      ])
    );
  });
});

describe("workspace_verify_project retired profile", () => {
  const schema = BUILTIN_TOOLS.find((tool) => tool.function.name === "workspace_verify_project")
    ?.function.parameters as Record<string, unknown>;
  const prepare = (args: Record<string, unknown>) =>
    prepareToolCallThroughAirlock(
      {
        id: "c2",
        type: "function",
        function: { name: "workspace_verify_project", arguments: JSON.stringify(args) }
      },
      schema,
      "enforce"
    );

  it("offers only the profiles that differ", () => {
    const profile = (schema.properties as Record<string, { enum?: string[] }>).profile;
    expect(profile?.enum).toEqual(["default", "full"]);
  });

  it("runs profile static as full and reports the mapping without a loss", () => {
    const prepared = prepare({ profile: "static", paths: ["src"] });
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args).toEqual({ profile: "full", paths: ["src"] });
    expect(prepared.input.normalizations).toEqual(["map_retired_value:/profile"]);
    expect(prepared.input.normalizations.some(isLossNote)).toBe(false);
  });

  it("leaves full, default and an absent profile untouched", () => {
    for (const args of [{ profile: "full" }, { profile: "default" }, {}]) {
      const prepared = prepare(args);
      expect(prepared.args).toEqual(args);
      expect(prepared.input.normalizations).toEqual([]);
    }
  });

  it("still refuses a profile that never existed", () => {
    expect(prepare({ profile: "everything" }).rejectedOutcome).toBeDefined();
  });
});

describe("browser action aliases", () => {
  const schema = BUILTIN_TOOLS.find((tool) => tool.function.name === "browser")?.function
    .parameters as Record<string, unknown>;

  it("reads an action under another name instead of refusing the call", () => {
    const prepared = prepareToolCallThroughAirlock(
      {
        id: "c3",
        type: "function",
        function: {
          name: "browser",
          arguments: JSON.stringify({ action: "fill", target: { ref: "e7" }, value: "tulips" })
        }
      },
      schema,
      "enforce"
    );
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args).toMatchObject({ action: "type", value: "tulips" });
    expect(prepared.input.normalizations).toContain("map_retired_value:/action");
  });
});
