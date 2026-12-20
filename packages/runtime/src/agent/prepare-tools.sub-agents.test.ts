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
  it("are absent until the controller passes them", async () => {
    const result = await prepareControllerTools(ctx());
    expect(result.exposedToolNames.filter((n) => SUB_AGENT_TOOLS.includes(n))).toEqual([]);
  });

  it("join the end of the fixed block once and stay byte-stable across prepares", async () => {
    const cold = await prepareControllerTools(ctx());
    const first = await prepareControllerTools(
      ctx({ subAgentTools: createSubAgentToolDescriptors() })
    );
    expect(first.exposedToolNames.slice(0, cold.exposedToolNames.length)).toEqual(
      cold.exposedToolNames
    );
    expect(first.exposedToolNames.slice(cold.exposedToolNames.length)).toEqual(SUB_AGENT_TOOLS);

    const again = await prepareControllerTools(
      ctx({
        subAgentTools: createSubAgentToolDescriptors(),
        sessionExposedToolNames: first.exposedToolNames
      })
    );
    expect(again.exposedToolNames).toEqual(first.exposedToolNames);
  });

  it("follow the fixed chat block", async () => {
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

  it("states the delegation policy: asked, skill, project agent, or a large read-only investigation", () => {
    const [spawn] = createSubAgentToolDescriptors();
    expect(spawn?.description).toContain("the user asks for work to be delegated");
    expect(spawn?.description).toContain("a skill tells you to");
    expect(spawn?.description).toContain('agent_type "explore"');
    expect(spawn?.description).toContain("Otherwise do the work yourself");
  });
});
