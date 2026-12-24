import { describe, expect, it } from "vitest";

import { BROWSER_PANE_ENGINES } from "../tools/definitions/browser-pane-tools.js";
import type { AgentControllerDeps } from "./controller/agent-controller-deps.js";
import { ControllerToolSurface } from "./controller/agent-controller-tool-surface.js";
import type { AgentStore } from "./store/agent-store.js";
import { prepareControllerTools } from "./prepare-tools.js";

type BrowserProperties = Record<string, { enum?: string[] }>;

function ctx(overrides: Record<string, unknown>) {
  return {
    query: "open the page in my own browser",
    workspaceSummary: "root: /tmp/mokun-test\nproject: code",
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [] as string[],
    ...overrides
  };
}

function propertiesOf(tools: Array<{ name: string; parameters?: unknown }>): BrowserProperties {
  const tool = tools.find((candidate) => candidate.name === "browser");
  return (tool!.parameters as { properties: BrowserProperties }).properties;
}

describe("browser tool offers the user's own Chrome only where the extension is installed", () => {
  it("adds the engine key for an installed extension, and nothing otherwise", async () => {
    const installed = await prepareControllerTools(ctx({ browserChromeEngine: true }));
    expect(propertiesOf(installed.routerTools).engine?.enum).toEqual([...BROWSER_PANE_ENGINES]);
    for (const overrides of [{ browserChromeEngine: false }, {}]) {
      const absent = await prepareControllerTools(ctx(overrides));
      expect(propertiesOf(absent.routerTools).engine).toBeUndefined();
    }
  });

  it("keeps the developer mode and the engine key independent", async () => {
    const both = await prepareControllerTools(
      ctx({ browserDeveloperMode: false, browserChromeEngine: true })
    );
    const properties = propertiesOf(both.routerTools);
    expect(properties.engine).toBeDefined();
    expect(properties.expression).toBeUndefined();
  });

  it("latches the probe's first answer for the session, so the schema bytes stay put", async () => {
    let installed = false;
    const deps = {
      getWorkspaceSummary: () => "root: /tmp/mokun-test\nproject: code",
      getBrowserChromeEngine: () => installed
    } as unknown as AgentControllerDeps;
    const surface = new ControllerToolSurface(deps, {} as AgentStore);
    const prepare = async () =>
      propertiesOf(
        (
          await surface.prepare({
            query: "look",
            rerankReason: "initial",
            executeBuiltinTool: async () => ""
          })
        ).routerTools
      );
    expect((await prepare()).engine).toBeUndefined();
    installed = true;
    expect((await prepare()).engine).toBeUndefined();
    surface.resetForSession();
    expect((await prepare()).engine).toBeDefined();
  });
});
