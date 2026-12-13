import { describe, expect, it } from "vitest";

import { AIRLOCK_ENFORCE_EXCLUDED, resolveToolAirlockMode } from "./converted-tools.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { FILE_WRITE_TOOLS } from "../../tools/tool-effects.js";

describe("resolveToolAirlockMode", () => {
  it("enforces every builtin that is not explicitly excluded", () => {
    // The regression: enforcement was gated on a hand-maintained membership
    // list, so workspace_delete and workspace_move — absent from it — ran with
    // no schema enforcement at all.
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      if (AIRLOCK_ENFORCE_EXCLUDED.has(name)) continue;
      expect(resolveToolAirlockMode(name, "enforce"), name).toBe("enforce");
    }
  });

  it("enforces every file-write tool", () => {
    for (const name of [...FILE_WRITE_TOOLS]) {
      expect(resolveToolAirlockMode(name, "enforce"), name).toBe("enforce");
    }
  });

  it("keeps excluded and MCP tools in observe", () => {
    expect(resolveToolAirlockMode("request_user_input", "enforce")).toBe("observe");
    expect(resolveToolAirlockMode("request_run_goal", "enforce")).toBe("observe");
    expect(resolveToolAirlockMode("mcp_someserver_do_thing", "enforce")).toBe("observe");
  });

  it("never escalates a run that asked for off or observe", () => {
    expect(resolveToolAirlockMode("workspace_create", "off")).toBe("off");
    expect(resolveToolAirlockMode("workspace_create", "observe")).toBe("observe");
  });
});
