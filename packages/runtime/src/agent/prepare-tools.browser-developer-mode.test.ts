import { describe, expect, it } from "vitest";

import { BROWSER_PANE_DEVELOPER_ACTIONS } from "../tools/definitions/browser-pane-tools.js";
import type { AgentControllerDeps } from "./controller/agent-controller-deps.js";
import { ControllerToolSurface } from "./controller/agent-controller-tool-surface.js";
import type { AgentStore } from "./store/agent-store.js";
import { CHAT_SURFACE_SENTINEL, prepareControllerTools } from "./prepare-tools.js";
import { buildFrozenWireToolSpecs } from "../tools/wire-tool-specs.js";

function ctx(overrides: Record<string, unknown> = {}) {
  return {
    query: "measure the layout of the page",
    workspaceSummary: "root: /tmp/mokun-test\nproject: code",
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [] as string[],
    ...overrides
  };
}

type RouterTool = { name: string; description?: string; parameters?: unknown };

/** The browser tool as the model reads it: the frozen wire bytes of schema and card. */
async function browserWire(overrides: Record<string, unknown>): Promise<string> {
  const { routerTools } = await prepareControllerTools(ctx(overrides));
  const tool = (routerTools as RouterTool[]).find((t) => t.name === "browser");
  expect(tool).toBeDefined();
  const [frozen] = buildFrozenWireToolSpecs(
    [
      {
        type: "function",
        function: {
          name: "browser",
          ...(tool!.description ? { description: tool!.description } : {}),
          ...(tool!.parameters ? { parameters: tool!.parameters as Record<string, unknown> } : {})
        }
      }
    ],
    { intentTracing: false }
  );
  return JSON.stringify(frozen);
}

describe("browser tool follows the Developer mode setting", () => {
  it("offers console, network and evaluate when developer mode is on", async () => {
    for (const overrides of [
      { browserDeveloperMode: true },
      { browserDeveloperMode: true, workspaceSummary: `${CHAT_SURFACE_SENTINEL}\nProject: t` }
    ]) {
      const wire = await browserWire(overrides);
      for (const action of BROWSER_PANE_DEVELOPER_ACTIONS) expect(wire).toContain(`"${action}"`);
      expect(wire).toContain('"expression"');
    }
  });

  it("leaves them out of schema and card when developer mode is off", async () => {
    for (const overrides of [
      { browserDeveloperMode: false },
      { browserDeveloperMode: false, workspaceSummary: `${CHAT_SURFACE_SENTINEL}\nProject: t` }
    ]) {
      const wire = await browserWire(overrides);
      for (const action of BROWSER_PANE_DEVELOPER_ACTIONS) expect(wire).not.toContain(action);
      expect(wire).not.toContain("expression");
      expect(wire).toContain('"navigate"');
      expect(wire).toContain('"screenshot"');
    }
  });

  it("keeps the full definition for callers that pass no setting", async () => {
    expect(await browserWire({})).toContain('"evaluate"');
  });
});

describe("controller latches the setting for the session", () => {
  function surface(read: () => boolean) {
    const deps = {
      getWorkspaceSummary: () => "root: /tmp/mokun-test\nproject: code",
      getBrowserDeveloperMode: read
    } as unknown as AgentControllerDeps;
    return new ControllerToolSurface(deps, {} as AgentStore);
  }

  async function browserActions(toolSurface: ControllerToolSurface): Promise<string[]> {
    const { routerTools } = await toolSurface.prepare({
      query: "look at the page",
      rerankReason: "initial",
      executeBuiltinTool: async () => ""
    });
    const tool = routerTools.find((t) => t.name === "browser");
    const action = (tool!.parameters as { properties: { action: { enum: string[] } } }).properties
      .action;
    return action.enum;
  }

  it("keeps the first reading until the session is reset", async () => {
    let developerMode = false;
    const toolSurface = surface(() => developerMode);
    expect(await browserActions(toolSurface)).not.toContain("evaluate");

    developerMode = true;
    expect(await browserActions(toolSurface)).not.toContain("evaluate");

    toolSurface.resetForSession();
    expect(await browserActions(toolSurface)).toContain("evaluate");

    developerMode = false;
    expect(await browserActions(toolSurface)).toContain("evaluate");
  });
});
