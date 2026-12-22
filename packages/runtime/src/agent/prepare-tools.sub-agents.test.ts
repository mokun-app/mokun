import { describe, expect, it } from "vitest";

import { createSubAgentToolDescriptors, withSerialLaneNote } from "./spawn-sub-agent-tool.js";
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

describe("withSerialLaneNote", () => {
  it("adds the queue sentence to the spawn card only", () => {
    const base = createSubAgentToolDescriptors();
    const [spawn, task] = withSerialLaneNote(base);
    expect(spawn?.description).toContain("one request at a time");
    expect(spawn?.description?.startsWith(base[0]?.description ?? "?")).toBe(true);
    expect(task).toBe(base[1]);
    expect(base[0]?.description).not.toContain("one request at a time");
  });
});

describe("spawn_subagent model list", () => {
  const choice = (model: string, extra: Record<string, unknown> = {}) => ({
    provider: "cloudco",
    providerLabel: "CloudCo",
    model,
    ...extra
  });
  const two = [
    choice("nimbus-large", { hosting: "hosted" }),
    choice("acme/quark-8b", { hosting: "local", loaded: true, displayName: "Quark 8B" })
  ];

  it("is absent for a single model and the schema has no `model`", () => {
    const [spawn] = createSubAgentToolDescriptors([], [choice("nimbus-large")]);
    expect(spawn?.description).not.toContain("Models —");
    expect(spawn?.parameters).not.toHaveProperty("properties.model");
  });

  it("lists each model with its known facts and offers the argument", () => {
    const [spawn] = createSubAgentToolDescriptors([], two);
    expect(spawn?.description).toContain("- nimbus-large — CloudCo, hosted\n");
    expect(spawn?.description).toContain("- acme/quark-8b — CloudCo, local, loaded, Quark 8B");
    expect(spawn?.parameters).toHaveProperty("properties.model.type", "string");
  });

  it("offers `provider` only when an id is listed under several providers", () => {
    const [plainSpawn] = createSubAgentToolDescriptors([], two);
    expect(plainSpawn?.parameters).not.toHaveProperty("properties.provider");
    expect(plainSpawn?.description).not.toContain("`provider`");
    const shared = [
      ...two,
      {
        ...choice("nimbus-large", { hosting: "hosted" }),
        provider: "otherco",
        providerLabel: "OtherCo"
      }
    ];
    const [spawn] = createSubAgentToolDescriptors([], shared);
    expect(spawn?.parameters).toHaveProperty("properties.provider.type", "string");
    expect(spawn?.description).toContain(
      "unless you also pass `provider`, which the user must have named"
    );
    expect(spawn?.description).toContain("- nimbus-large — OtherCo, hosted");
  });

  it("is byte-stable across builds and prepares of one session", async () => {
    const first = createSubAgentToolDescriptors([], two);
    expect(JSON.stringify(createSubAgentToolDescriptors([], two))).toBe(JSON.stringify(first));
    const a = await prepareControllerTools(ctx({ subAgentTools: first }));
    const b = await prepareControllerTools(
      ctx({ subAgentTools: first, sessionExposedToolNames: a.exposedToolNames })
    );
    expect(b.exposedToolNames).toEqual(a.exposedToolNames);
  });

  it("names project agents in the policy only when some are listed", () => {
    const [none] = createSubAgentToolDescriptors();
    expect(none?.description).not.toContain("project agent");
    const [some] = createSubAgentToolDescriptors([
      {
        name: "reviewer",
        description: "Reviews diffs",
        prompt: "p",
        agentType: "explore",
        source: "project",
        path: "/tmp/x.md"
      }
    ]);
    expect(some?.description).toContain("a project agent listed below fits the task");
  });
});
