import { afterEach, describe, expect, it } from "vitest";

import {
  attachMcpToolInventory,
  buildMcpServerCatalog,
  buildMcpToolInventory,
  filterMcpServersToPool,
  filterToolsForLazyMcpLoad,
  isMcpToolDisabled,
  lookupMcpToolRisk,
  MCP_NATIVE_ROUTE_MAX_TOOLS,
  mcpActivationPool,
  mcpActivationPoolFromTools,
  omitDisabledMcpTools,
  resolveMcpServerRoute,
  resolvePinnedMcpServerIds
} from "./mcp-tool-policy.js";
import {
  bridgedMcpToolName,
  parseMcpRawToolName,
  parseMcpServerId,
  setLiveMcpServerIds
} from "./mcp-tool-names.js";

describe("mcp-tool-policy", () => {
  it("parses bridged MCP server ids", () => {
    expect(parseMcpServerId("mcp_linear_create_issue")).toBe("linear");
    expect(parseMcpRawToolName("mcp_linear_create_issue")).toBe("create_issue");
    expect(parseMcpRawToolName("workspace_read")).toBeNull();
  });

  it("filters deferred MCP tools while keeping builtins and enable_mcp_server", () => {
    const tools = [
      { name: "workspace_read" },
      { name: "enable_mcp_server" },
      { name: "mcp_linear_create_issue" },
      { name: "mcp_playwright_browser_navigate" }
    ];
    const filtered = filterToolsForLazyMcpLoad(tools, {
      lazyMcpEnabled: true,
      pinnedMcpToolNames: new Set(["mcp_playwright_browser_navigate"]),
      taskEnabledServers: new Set(["linear"])
    });
    expect(filtered.map((tool) => tool.name)).toEqual([
      "workspace_read",
      "enable_mcp_server",
      "mcp_linear_create_issue",
      "mcp_playwright_browser_navigate"
    ]);
  });

  it("strips settings-disabled MCP tools even when pinned or lazy-load is off", () => {
    const tools = [
      { name: "workspace_read" },
      { name: "enable_mcp_server" },
      { name: "mcp_github_search" },
      { name: "mcp_playwright_browser_navigate" }
    ];
    const opts = {
      lazyMcpEnabled: false,
      pinnedMcpToolNames: new Set(["mcp_github_search", "mcp_playwright_browser_navigate"]),
      taskEnabledServers: new Set(["github"]),
      disabledServerIds: ["github"]
    };
    expect(filterToolsForLazyMcpLoad(tools, opts).map((tool) => tool.name)).toEqual([
      "workspace_read",
      "enable_mcp_server",
      "mcp_playwright_browser_navigate"
    ]);
    expect(
      filterToolsForLazyMcpLoad(tools, { ...opts, lazyMcpEnabled: true }).map((tool) => tool.name)
    ).toEqual(["workspace_read", "enable_mcp_server", "mcp_playwright_browser_navigate"]);
  });

  it("marks catalog loaded only when a schema is on the wire, not merely task-enabled", () => {
    const all = [
      { name: "mcp_playwright_browser_navigate" },
      { name: "mcp_playwright_browser_click" },
      { name: "mcp_codegraph-workspace_codegraph_explore" }
    ];
    const catalog = buildMcpServerCatalog(
      all,
      new Set(["mcp_codegraph-workspace_codegraph_explore"]),
      new Set(["playwright", "codegraph-workspace"])
    );
    expect(catalog).toEqual([
      {
        serverId: "codegraph-workspace",
        toolCount: 1,
        loaded: true,
        loadedToolCount: 1,
        taskEnabled: true,
        sampleToolNames: ["mcp_codegraph-workspace_codegraph_explore"],
        route: "native"
      },
      {
        serverId: "playwright",
        toolCount: 2,
        loaded: false,
        loadedToolCount: 0,
        taskEnabled: true,
        sampleToolNames: ["mcp_playwright_browser_click", "mcp_playwright_browser_navigate"],
        route: "native"
      }
    ]);
  });

  it("counts the wired tools of a server that standing pins put only partly on the wire", () => {
    const tools = ["navigate", "snapshot", "click"].map((raw) => ({ name: `mcp_lab_${raw}` }));
    const [entry] = buildMcpServerCatalog(tools, new Set(["mcp_lab_navigate"]), new Set(), {
      pinnedToolNames: ["mcp_lab_navigate"]
    });
    expect(entry).toMatchObject({
      toolCount: 3,
      loaded: true,
      loadedToolCount: 1,
      route: "native"
    });
  });

  it("omits settings-disabled servers from the model catalog while their tools linger", () => {
    const catalog = buildMcpServerCatalog(
      [{ name: "mcp_playwright_browser_navigate" }, { name: "mcp_github_search" }],
      new Set(["mcp_playwright_browser_navigate", "mcp_github_search"]),
      new Set(["playwright", "github"]),
      { excludeServerIds: ["github"] }
    );
    expect(catalog.map((entry) => entry.serverId)).toEqual(["playwright"]);
  });

  it("treats omitted disabled names as the connected set", () => {
    expect([...mcpActivationPool({ connectedServerIds: ["playwright", "github"] })].sort()).toEqual(
      ["github", "playwright"]
    );
    expect(
      [...mcpActivationPoolFromTools([{ name: "mcp_playwright_browser_navigate" }])].sort()
    ).toEqual(["playwright"]);
  });

  it("keeps auto-attached servers that are not on the settings deny list", () => {
    const pool = mcpActivationPool({
      connectedServerIds: ["playwright", "codegraph-workspace", "github"],
      disabledServerNames: ["github"]
    });
    expect([...pool].sort()).toEqual(["codegraph-workspace", "playwright"]);
    expect(filterMcpServersToPool(["github", "playwright", ""], pool)).toEqual(["playwright"]);
  });

  it("an empty deny list admits every connected server", () => {
    expect([
      ...mcpActivationPool({ connectedServerIds: ["playwright"], disabledServerNames: [] })
    ]).toEqual(["playwright"]);
  });

  it("strips per-tool deny-listed MCP tools while keeping other tools on that server", () => {
    const tools = [
      { name: "workspace_read" },
      { name: "mcp_github_search" },
      { name: "mcp_github_create_issue" },
      { name: "mcp_playwright_browser_navigate" }
    ];
    expect(
      filterToolsForLazyMcpLoad(tools, {
        lazyMcpEnabled: false,
        pinnedMcpToolNames: new Set(),
        taskEnabledServers: new Set(["github", "playwright"]),
        disabledToolsByServer: { github: ["create_issue"] }
      }).map((tool) => tool.name)
    ).toEqual(["workspace_read", "mcp_github_search", "mcp_playwright_browser_navigate"]);
  });

  it("builds a settings inventory with live tools and leftover deny-listed names", () => {
    expect(
      buildMcpToolInventory({
        serverId: "github",
        liveTools: [
          {
            name: "mcp_github_search",
            serverId: "github",
            description: "[MCP: github] Search issues"
          },
          { name: "mcp_playwright_browser_navigate", serverId: "playwright", description: "nav" }
        ],
        disabledTools: ["create_issue"]
      })
    ).toEqual([
      { name: "create_issue", description: "", enabled: false },
      { name: "search", description: "Search issues", enabled: true }
    ]);
  });

  it("attaches per-server inventory and connected flags for the settings list", () => {
    expect(
      attachMcpToolInventory(
        [{ name: "github", disabledTools: ["create_issue"] }, { name: "playwright" }],
        [
          {
            name: "mcp_github_search",
            serverId: "github",
            description: "[MCP: github] Search issues"
          }
        ]
      )
    ).toEqual([
      {
        name: "github",
        disabledTools: ["create_issue"],
        connected: true,
        tools: [
          { name: "create_issue", description: "", enabled: false },
          { name: "search", description: "Search issues", enabled: true }
        ]
      },
      { name: "playwright", connected: false, tools: [] }
    ]);
  });

  it("asks for every MCP tool unless the user always-allowed it", () => {
    expect(lookupMcpToolRisk("mcp_linear_delete_issue")).toBeUndefined();
    expect(lookupMcpToolRisk("mcp_wikipedia_search")).toBeUndefined();
    expect(lookupMcpToolRisk("mcp_linear_search", ["mcp_linear_search"])).toBe("low");
    expect(lookupMcpToolRisk("workspace_read", ["workspace_read"])).toBeUndefined();
  });

  it("runs a tool its connected server declares read-only without asking", () => {
    const readOnly = (name: string) => name === "mcp_events_get_event";
    expect(lookupMcpToolRisk("mcp_events_get_event", [], readOnly)).toBe("low");
    expect(lookupMcpToolRisk("mcp_events_delete_event", [], readOnly)).toBeUndefined();
    expect(lookupMcpToolRisk("workspace_read", [], () => true)).toBeUndefined();
  });

  it("routes small or pinned servers natively and large ones through search/call", () => {
    expect(resolveMcpServerRoute({ toolCount: MCP_NATIVE_ROUTE_MAX_TOOLS, pinned: false })).toBe(
      "native"
    );
    expect(
      resolveMcpServerRoute({ toolCount: MCP_NATIVE_ROUTE_MAX_TOOLS + 1, pinned: false })
    ).toBe("call");
    expect(resolveMcpServerRoute({ toolCount: 200, pinned: true })).toBe("native");
    expect([
      ...resolvePinnedMcpServerIds(["github"], ["mcp_codegraph-workspace_codegraph_explore"])
    ]).toEqual(["github", "codegraph-workspace"]);
    const big = Array.from({ length: MCP_NATIVE_ROUTE_MAX_TOOLS + 1 }, (_, i) => ({
      name: `mcp_atlassian_op_${i}`
    }));
    const [entry] = buildMcpServerCatalog(big, new Set(), new Set());
    expect(entry?.route).toBe("call");
    const [pinned] = buildMcpServerCatalog(big, new Set(), new Set(), {
      pinnedToolNames: ["mcp_atlassian_op_0"]
    });
    expect(pinned?.route).toBe("native");
  });
});

describe("server ids that contain an underscore", () => {
  afterEach(() => setLiveMcpServerIds([]));

  it("honors a user-disabled tool of server `my_server` from the settings list alone", () => {
    const disabled = new Map([["my_server", new Set(["delete_page"])]]);
    expect(isMcpToolDisabled("mcp_my_server_delete_page", disabled)).toBe(true);
    expect(isMcpToolDisabled("mcp_my_server_read_page", disabled)).toBe(false);
  });

  it("resolves the owner against the live bridge's ids, longest first", () => {
    setLiveMcpServerIds(["my", "my_server"]);
    expect(parseMcpServerId("mcp_my_server_delete_page")).toBe("my_server");
    expect(parseMcpRawToolName("mcp_my_server_delete_page")).toBe("delete_page");
    expect(parseMcpServerId("mcp_my_other_tool")).toBe("my");
  });

  it("keeps a settings-disabled server `my` from taking down server `my_server`", () => {
    setLiveMcpServerIds(["my", "my_server"]);
    const tools = [{ name: "mcp_my_a", serverId: "my" }, { name: "mcp_my_server_b" }];
    const kept = filterToolsForLazyMcpLoad(tools, {
      taskEnabledServers: new Set(),
      pinnedMcpToolNames: new Set(),
      lazyMcpEnabled: false,
      disabledServerIds: ["my"]
    });
    expect(kept.map((tool) => tool.name)).toEqual(["mcp_my_server_b"]);
  });

  it("prefers the server id a bridged tool carries over its name", () => {
    const groups = buildMcpServerCatalog(
      [{ name: "mcp_my_server_b", serverId: "my_server" }],
      new Set(),
      new Set()
    );
    expect(groups.map((entry) => entry.serverId)).toEqual(["my_server"]);
  });
});

describe("provider-legal bridged names", () => {
  afterEach(() => setLiveMcpServerIds([]));

  it("leaves legal names untouched and replaces everything else with an underscore", () => {
    expect(bridgedMcpToolName("github", "create_issue")).toBe("mcp_github_create_issue");
    expect(bridgedMcpToolName("my server", "files.read")).toBe("mcp_my_server_files_read");
  });

  it("recovers the real server id of a sanitized name from the known ids", () => {
    setLiveMcpServerIds(["Team Wiki"]);
    const name = bridgedMcpToolName("Team Wiki", "page.get");
    expect(parseMcpServerId(name)).toBe("Team Wiki");
    expect(parseMcpRawToolName(name)).toBe("page_get");
    const disabled = new Map([["Team Wiki", new Set(["page.get"])]]);
    expect(isMcpToolDisabled(name, disabled)).toBe(true);
  });
});

describe("disabled tools resolve the owner from the tool's own serverId", () => {
  afterEach(() => setLiveMcpServerIds([]));

  const servers = ["github", "github_x", "a", "a_b", "a_b_c"];
  const tools = ["x_delete", "b_c_run", "c_run", "run", "delete"];

  it("disables exactly (server, tool) pairs, whatever the bridged names collide into", () => {
    setLiveMcpServerIds(servers);
    for (const owner of servers) {
      for (const raw of tools) {
        const disabled = new Map([[owner, new Set([raw])]]);
        for (const other of servers) {
          for (const rawOther of tools) {
            const tool = { name: bridgedMcpToolName(other, rawOther), serverId: other };
            expect(isMcpToolDisabled(tool, disabled)).toBe(other === owner && rawOther === raw);
          }
        }
      }
    }
  });

  it("omits `x_delete` of `github` while `github_x`'s `delete` stays", () => {
    setLiveMcpServerIds(["github", "github_x"]);
    const kept = omitDisabledMcpTools(
      [
        { name: bridgedMcpToolName("github", "x_delete"), serverId: "github" },
        { name: bridgedMcpToolName("github_x", "delete"), serverId: "github_x" }
      ],
      { github: ["x_delete"] }
    );
    expect(kept.map((tool) => tool.serverId)).toEqual(["github_x"]);
  });
});
