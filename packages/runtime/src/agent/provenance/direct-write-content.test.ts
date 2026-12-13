import { describe, expect, it } from "vitest";

import { extractDirectTextWrites } from "./direct-write-content.js";

const call = (name: string, args: string) => ({
  id: "call-1",
  type: "function" as const,
  function: { name, arguments: args }
});

describe("extractDirectTextWrites", () => {
  it("reads a write whose arguments the model double-encoded", () => {
    const doubled = JSON.stringify(JSON.stringify({ path: "notes/a.md", content: "hello" }));
    expect(extractDirectTextWrites(call("workspace_create", doubled))).toEqual([
      { path: "notes/a.md", content: "hello" }
    ]);
  });

  it("reads no write from arguments that are not an object", () => {
    expect(extractDirectTextWrites(call("workspace_create", "[1]"))).toEqual([]);
    expect(extractDirectTextWrites(call("workspace_create", "{"))).toEqual([]);
  });
});
