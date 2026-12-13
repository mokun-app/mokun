// An automation's home project: shown on every row, chosen on save, changed by a move.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { findAgentDefinitionFile, saveAgentDefinition } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { saveChatProject } from "../chat-project-index.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { agentRunHub } from "./agent-run-hub.js";
import { harness, type Harness } from "./agent-runs-test-harness.js";

vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));
vi.mock("../workbench-wiring.js", () => ({ workbenchHub: () => ({ notify: vi.fn() }) }));

const definition = (name: string) => ({
  name,
  description: "Checks things",
  prompt: "Check the inbox.",
  grants: ["Read"]
});

/** A second chat project next to the harness's `proj-a`, with the given extras. */
function addProject(h: Harness, id: string, extra: Record<string, unknown> = {}): string {
  const rootPath = path.join(path.dirname(h.projectRoot), id);
  mkdirSync(rootPath, { recursive: true });
  saveChatProject(h.configDir, {
    id,
    name: id.toUpperCase(),
    summary: "",
    rootPath,
    createdAt: 1,
    updatedAt: 1,
    documents: [],
    readOnlyPaths: [],
    ...extra
  });
  return rootPath;
}

describe("automation home project", () => {
  it("names the home of every automation, whatever project is asked for", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    const other = addProject(h, "proj-b");
    saveAgentDefinition(
      { workspaceRoot: h.projectRoot, configDir: h.configDir },
      "project",
      definition("alpha")
    );
    saveAgentDefinition(
      { workspaceRoot: other, configDir: h.configDir },
      "project",
      definition("beta")
    );
    saveAgentDefinition(
      { workspaceRoot: h.projectRoot, configDir: h.configDir },
      "user",
      definition("everywhere")
    );

    const all = await host.listAgents({ allProjects: true });

    const byName = Object.fromEntries((all.agents ?? []).map((a) => [a.name, a]));
    expect(byName.alpha).toMatchObject({
      homeProjectId: "proj-a",
      homeProjectName: "Project A",
      callable: false
    });
    expect(byName.beta).toMatchObject({
      homeProjectId: "proj-b",
      homeProjectName: "PROJ-B",
      callable: false
    });
    expect(byName.everywhere).toMatchObject({
      homeProjectId: null,
      homeProjectName: null,
      callable: true
    });
    expect(all.agents?.filter((a) => a.name === "everywhere")).toHaveLength(1);
    expect(all.projectId).toBeUndefined();
  });

  it("leaves archived and design projects out of the global listing", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    const archived = addProject(h, "proj-old", { archivedAt: 5 });
    const design = addProject(h, "proj-look", { design: { kind: "app" } });
    for (const root of [archived, design]) {
      saveAgentDefinition(
        { workspaceRoot: root, configDir: h.configDir },
        "project",
        definition(`in-${path.basename(root)}`)
      );
    }

    const names = ((await host.listAgents({ allProjects: true })).agents ?? []).map((a) => a.name);

    expect(names).not.toContain("in-proj-old");
    expect(names).not.toContain("in-proj-look");
  });

  it("saves into the chosen project, or into none with null, and refuses unusable homes", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    addProject(h, "proj-old", { archivedAt: 5 });

    const none = await host.saveAgent({
      scope: "project",
      projectId: null,
      definition: definition("loose")
    });
    const there = await host.saveAgent({
      scope: "project",
      projectId: "proj-a",
      definition: definition("tied")
    });

    expect(none.success && there.success).toBe(true);
    const listed = (await host.listAgents({ allProjects: true })).agents ?? [];
    expect(listed.find((a) => a.name === "loose")).toMatchObject({
      homeProjectId: null,
      callable: false
    });
    expect(listed.find((a) => a.name === "tied")).toMatchObject({ homeProjectId: "proj-a" });
    for (const [projectId, errorCode] of [
      ["nowhere", "project_not_found"],
      ["proj-old", "project_archived"]
    ] as const) {
      expect(
        await host.saveAgent({ scope: "project", projectId, definition: definition("x") })
      ).toMatchObject({
        success: false,
        errorCode
      });
    }
  });

  describe("moving", () => {
    const end = (scope: "project" | "user", projectId: string | null) => ({ scope, projectId });

    it("moves the file to another project and carries the pause and the consent", async () => {
      const h = await harness();
      const host = createAgentsHost(h.ctx);
      const other = addProject(h, "proj-b");
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("mover")
      });
      await host.setAgentPaused({
        name: "mover",
        scope: "project",
        projectId: "proj-a",
        paused: true
      });

      const result = await host.moveAgent({
        name: "mover",
        from: end("project", "proj-a"),
        to: end("project", "proj-b")
      });

      expect(result).toMatchObject({ success: true, trust: "trusted" });
      const paths = (root: string) => ({ workspaceRoot: root, configDir: h.configDir });
      expect(findAgentDefinitionFile(paths(h.projectRoot), "project", "mover")).toBeUndefined();
      expect(findAgentDefinitionFile(paths(other), "project", "mover")).toBeDefined();
      const moved = (await host.listAgents({ allProjects: true })).agents?.find(
        (a) => a.name === "mover"
      );
      expect(moved).toMatchObject({ homeProjectId: "proj-b", paused: true, trust: "trusted" });
    });

    it("moves between a project and none, and to app-wide only without a project", async () => {
      const h = await harness();
      const host = createAgentsHost(h.ctx);
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("mover")
      });

      expect(
        await host.moveAgent({
          name: "mover",
          from: end("project", "proj-a"),
          to: end("user", "proj-a")
        })
      ).toMatchObject({ success: false, errorCode: "callable_needs_no_project" });
      expect(
        await host.moveAgent({
          name: "mover",
          from: end("project", "proj-a"),
          to: end("user", null)
        })
      ).toMatchObject({ success: true });
      const row = (await host.listAgents({ allProjects: true })).agents?.find(
        (a) => a.name === "mover"
      );
      expect(row).toMatchObject({ homeProjectId: null, callable: true });
      expect(
        await host.moveAgent({
          name: "mover",
          from: end("user", null),
          to: end("project", "proj-a")
        })
      ).toMatchObject({ success: true });
    });

    it("does not make a definition app-wide that nobody reviewed", async () => {
      const h = await harness();
      const host = createAgentsHost(h.ctx);
      saveAgentDefinition(
        { workspaceRoot: h.projectRoot, configDir: h.configDir },
        "project",
        definition("arrived")
      );

      expect(
        await host.moveAgent({
          name: "arrived",
          from: end("project", "proj-a"),
          to: end("user", null)
        })
      ).toMatchObject({ success: false, errorCode: "needs_trust" });
    });

    it("refuses an unknown name, the same home, a taken name, an unusable project and a live run", async () => {
      const h = await harness();
      const host = createAgentsHost(h.ctx);
      addProject(h, "proj-b");
      addProject(h, "proj-old", { archivedAt: 5 });
      addProject(h, "proj-look", { design: { kind: "app" } });
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("mover")
      });
      await host.saveAgent({
        scope: "project",
        projectId: "proj-b",
        definition: definition("mover")
      });
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("busy")
      });
      const move = (name: string, to: ReturnType<typeof end>) =>
        host.moveAgent({ name, from: end("project", "proj-a"), to });

      expect(await move("ghost", end("project", "proj-b"))).toMatchObject({
        errorCode: "agent_not_found"
      });
      expect(await move("mover", end("project", "proj-a"))).toMatchObject({
        errorCode: "same_home"
      });
      expect(await move("mover", end("project", "proj-b"))).toMatchObject({
        errorCode: "agent_exists"
      });
      expect(await move("busy", end("project", "nowhere"))).toMatchObject({
        errorCode: "project_not_found"
      });
      expect(await move("busy", end("project", "proj-old"))).toMatchObject({
        errorCode: "project_archived"
      });
      expect(await move("busy", end("project", "proj-look"))).toMatchObject({
        errorCode: "project_design"
      });

      agentRunHub(h.ctx).ledger.start({
        sessionId: "run-live",
        projectRoot: h.projectRoot,
        agent: "busy",
        trigger: "manual",
        startedAt: Date.now(),
        status: "running"
      });
      expect(await move("busy", end("project", "proj-b"))).toMatchObject({
        errorCode: "agent_running"
      });
    });
  });
});
