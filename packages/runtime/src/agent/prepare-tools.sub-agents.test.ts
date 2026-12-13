import { describe, expect, it } from "vitest";

import { createSubAgentToolDescriptors } from "./spawn-sub-agent-tool.js";
import { CHAT_SURFACE_SENTINEL, prepareControllerTools } from "./prepare-tools.js";

function ctx(overrides: Record<string, unknown> = {}) {
  return {
    query: "read the config file",
    workspaceSummary: "root: /tmp/mokun-test\nproject: code",
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [] as string[],
    ...overrides
  };
}

const SUB_AGENT_TOOLS = ["spawn_subagent", "subagent_task"];

describe("sub-agent tools on the code surface", () => {
  it("are absent until the controller passes them (setting off)", async () => {
    const result = await prepareControllerTools(ctx());
    expect(result.exposedToolNames.filter((n) => SUB_AGENT_TOOLS.includes(n))).toEqual([]);
  });

  it("switching on mid-session appends both schemas once, at the end of the warm block", async () => {
    const cold = await prepareControllerTools(ctx());
    const warm = await prepareControllerTools(
      ctx({
        subAgentTools: createSubAgentToolDescriptors(),
        sessionExposedToolNames: cold.exposedToolNames
      })
    );
    expect(warm.exposedToolNames.slice(0, cold.exposedToolNames.length)).toEqual(
      cold.exposedToolNames
    );
    expect(warm.exposedToolNames.slice(cold.exposedToolNames.length)).toEqual(SUB_AGENT_TOOLS);

    const again = await prepareControllerTools(
      ctx({
        subAgentTools: createSubAgentToolDescriptors(),
        sessionExposedToolNames: warm.exposedToolNames
      })
    );
    expect(again.exposedToolNames).toEqual(warm.exposedToolNames);
  });

  it("follow the fixed chat block when opted in", async () => {
    const chat = await prepareControllerTools(
      ctx({
        workspaceSummary: `${CHAT_SURFACE_SENTINEL}\nProject: t`,
        subAgentTools: createSubAgentToolDescriptors()
      })
    );
    expect(chat.exposedToolNames.slice(-SUB_AGENT_TOOLS.length)).toEqual([...SUB_AGENT_TOOLS]);
  });
});

describe("spawn_subagent card", () => {
  it("tells the model to fan a multi-angle research out in one response, byte-stable per call", () => {
    const [spawn] = createSubAgentToolDescriptors();
    expect(spawn?.description).toContain("one explore agent per angle in the same response");
    expect(createSubAgentToolDescriptors()[0]?.description).toBe(spawn?.description);
  });
});
