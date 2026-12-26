import { describe, expect, it } from "vitest";

import { ControllerMcpSurface } from "./controller-mcp-surface.js";

const tool = (serverId: string) => ({
  name: `mcp_${serverId}_search`,
  serverId,
  execute: async () => ""
});

function build() {
  const surface = new ControllerMcpSurface({
    mcpTools: [tool("alpha"), tool("beta")],
    getChatMcpServers: () => []
  });
  surface.setInspectorTaskEnabledMcpServers(["alpha"]);
  surface.seedAutoAttachedMcpServers(["beta"]);
  return surface;
}

describe("ControllerMcpSurface", () => {
  it("releases at compaction what nothing pins or used", () => {
    const surface = build();
    surface.releaseUnusedServers([]);
    expect([...surface.taskEnabledMcpServers]).toEqual(["alpha"]);
  });

  it("drops enables, pins and holds on a session switch", () => {
    const surface = build();
    surface.sessionComposerMcpPins.add("beta");
    surface.mcpServerHold.hold(["beta"]);
    surface.resetForSession();
    expect([...surface.taskEnabledMcpServers]).toEqual([]);
    expect([...surface.sessionComposerMcpPins]).toEqual([]);
    expect(surface.mcpServerHold.active()).toEqual([]);
    expect(surface.inspectorTaskEnabledMcpServers).toBeNull();
  });
});
