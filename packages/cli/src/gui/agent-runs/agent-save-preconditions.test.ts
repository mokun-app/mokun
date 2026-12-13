import { readAgentDefinition, resolveAgentTrust } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { createAgentsHost } from "./agent-ipc-host.js";
import { harness } from "./agent-runs-test-harness.js";

vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));
vi.mock("../workbench-wiring.js", () => ({ workbenchHub: () => ({ notify: vi.fn() }) }));

const definition = (name: string, grants: string[], prompt = "Check the inbox.") => ({
  name,
  description: "Checks things",
  prompt,
  grants
});

describe("saveAgent preconditions", () => {
  it("refuses a create over an existing file and a stale editor, and lets a current one save", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    const created = await host.saveAgent({
      scope: "project",
      projectId: "proj-a",
      definition: definition("inbox", ["Read"]),
      create: true
    });
    expect(created).toMatchObject({ success: true, trust: "trusted" });

    expect(
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("inbox", []),
        create: true
      })
    ).toMatchObject({ success: false, errorCode: "agent_exists" });

    const loaded = (await host.listAgents({ projectId: "proj-a" })).agents!.find(
      (a) => a.name === "inbox"
    )!;
    await host.addAgentGrant({
      name: "inbox",
      scope: "project",
      projectId: "proj-a",
      rule: "WebSearch"
    });
    const stale = await host.saveAgent({
      scope: "project",
      projectId: "proj-a",
      definition: definition("inbox", ["Read"], "Replaced by a stale editor."),
      expectedDigest: loaded.trustDigest
    });
    expect(stale).toMatchObject({ success: false, errorCode: "agent_changed" });

    const fresh = (await host.listAgents({ projectId: "proj-a" })).agents!.find(
      (a) => a.name === "inbox"
    )!;
    expect(fresh.grants).toEqual(["Read", "WebSearch"]);
    expect(
      await host.saveAgent({
        scope: "project",
        projectId: "proj-a",
        definition: definition("inbox", ["Read", "WebSearch"], "Second version."),
        expectedDigest: fresh.trustDigest
      })
    ).toMatchObject({ success: true });
  });

  it("records trust for the file written, not for a same-named twin in the other scope", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    await host.saveAgent({
      scope: "project",
      projectId: "proj-a",
      definition: definition("twin", ["Read"], "Project version.")
    });
    const saved = await host.saveAgent({
      scope: "user",
      projectId: "proj-a",
      definition: definition("twin", ["WebSearch"], "User version.")
    });
    expect(saved).toMatchObject({ success: true, trust: "trusted" });
    const userEntry = readAgentDefinition(saved.path!, "user")!;
    expect(resolveAgentTrust(h.configDir, h.projectRoot, userEntry)?.state).toBe("trusted");
  });
});
