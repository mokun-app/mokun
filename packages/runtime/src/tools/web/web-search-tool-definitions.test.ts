import { describe, expect, it } from "vitest";

import { prepareToolCallThroughAirlock } from "../../agent/airlock/tool-airlock.js";
import { createWebSearchToolDefinitions } from "./web-search-tool-definitions.js";

function webFetchSchema(): Record<string, unknown> {
  const tool = createWebSearchToolDefinitions().find((entry) => entry.name === "web_fetch");
  return tool!.parameters as unknown as Record<string, unknown>;
}

describe("web_fetch wire schema", () => {
  it("offers one name per argument; aliases stay host-side and still run under enforce", () => {
    const schema = webFetchSchema();
    const properties = Object.keys((schema.properties ?? {}) as Record<string, unknown>);
    for (const alias of ["action", "research_goal", "cookie"]) {
      expect(properties).not.toContain(alias);
    }
    const args = {
      url: "https://example.com",
      action: "collect",
      research_goal: "g",
      cookie: "a=1"
    };
    const prepared = prepareToolCallThroughAirlock(
      {
        id: "c1",
        type: "function",
        function: { name: "web_fetch", arguments: JSON.stringify(args) }
      },
      schema,
      "enforce"
    );
    expect(prepared.input.validationErrors).toEqual([]);
    expect(prepared.args).toMatchObject(args);
  });
});

describe("web research cards teach batching", () => {
  it("name only arguments the schemas declare", () => {
    const tools = createWebSearchToolDefinitions();
    const search = tools.find((entry) => entry.name === "web_search")!;
    const fetchTool = tools.find((entry) => entry.name === "web_fetch")!;
    const searchProps = Object.keys((search.parameters.properties ?? {}) as object);
    const fetchProps = Object.keys((fetchTool.parameters.properties ?? {}) as object);
    expect(searchProps).toContain("queries");
    expect(fetchProps).toEqual(expect.arrayContaining(["urls", "goal"]));
    expect(search.description).toContain("`queries`");
    expect(search.description).toContain("`urls`");
    expect(fetchTool.description).toContain("`urls`");
  });
});
