import { writeFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { splitDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { executeBuiltinTool, type BuiltinToolExecutorDeps } from "../builtin-tool-executor.js";

let deps: BuiltinToolExecutorDeps;

beforeAll(async () => {
  const workspaceRoot = await makeTempDir("mokun-search-failure-");
  writeFileSync(path.join(workspaceRoot, "mascot.ts"), "export const petMascot = 1;\n");
  deps = {
    workspaceRoot,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    }
  };
});

async function search(args: Record<string, unknown>) {
  const call = {
    id: "c1",
    type: "function",
    function: { name: "workspace_search", arguments: JSON.stringify(args) }
  } as ProviderToolCall;
  return splitDualChannelTrailer(await executeBuiltinTool(deps, call));
}

describe("workspace_search failure reaches model and GUI as a failure", () => {
  it("shows the error, not '(no matches)', in the summary and actions", async () => {
    const { body, channel } = await search({ query: "(", regex: true });
    expect(body).toMatch(/^Failed: \(search error: /);
    expect(body).toContain("regex:false");
    expect(body).not.toContain("[No exact match");
    expect(channel?.displaySummary).toContain("failed");
    expect(channel?.displaySummary).not.toContain("no matches");
    expect(channel?.displayActions?.[0]).toMatch(/^\(search error: /);
    expect(channel?.displayActions).not.toContain("(no matches)");
  });

  it("names the missing path the same way every time", async () => {
    const { body } = await search({ query: "petMascot", path: "no/such/dir" });
    expect(body).toBe("Failed: (search error: path does not exist: no/such/dir)");
  });

  it("keeps the empty result an empty result", async () => {
    const { body, channel } = await search({ query: "definitelyNotPresentAnywhere" });
    expect(body).toContain("(no matches)");
    expect(channel?.displaySummary).toContain("no matches");
  });

  it("still reports hits for a working query", async () => {
    const { channel } = await search({ query: "petMascot", output_mode: "files" });
    expect(channel?.displaySummary).toContain("1 hit");
  });
});
