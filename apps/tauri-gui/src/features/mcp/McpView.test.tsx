// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mcpNeedsReconnect } from "./mcp-model.js";
import {
  McpView,
  readMcpConnector,
  readMcpServer,
  validateServerJson,
  type McpActions
} from "./McpView.js";

const servers = [
  {
    name: "files",
    transport: "stdio",
    enabled: true,
    scope: "global",
    bundled: false,
    connected: true,
    tools: [
      { name: "read_file", description: "Read a file", enabled: true },
      { name: "write_file", description: "Write a file", enabled: false }
    ]
  },
  {
    name: "web",
    transport: "http",
    enabled: false,
    bundled: true,
    connected: false,
    tools: [
      { name: "web_search", description: "Search the web", enabled: true },
      { name: "web_fetch", description: "Fetch a page", enabled: true }
    ]
  }
];
const connectors = [
  {
    id: "github",
    name: "github",
    title: "GitHub",
    subtitle: "Issues and PRs",
    vendor: "GitHub",
    auth: "oauth",
    kind: "remote",
    json: '{"mcpServers":{"github":{"url":"https://x"}}}'
  }
];

function actions(overrides: Partial<McpActions> = {}): McpActions {
  return {
    list: async () => servers,
    toggle: async () => true,
    reconnect: async () => true,
    update: async () => true,
    setDisabledTools: async () => true,
    addJson: async () => true,
    remove: async () => true,
    connectors: async () => connectors,
    ...overrides
  };
}

describe("readMcpServer / readMcpConnector", () => {
  it("validates server entries defensively", () => {
    expect(readMcpServer({ name: "x", transport: "http", enabled: true })?.transport).toBe("http");
    expect(readMcpServer({ transport: "http" })).toBeNull();
    expect(readMcpServer(null)).toBeNull();
  });

  it("reads the awaitsIdleChat wire flag only when true", () => {
    const row = { name: "x", transport: "stdio", enabled: true };
    expect(readMcpServer({ ...row, awaitsIdleChat: true })?.awaitsIdleChat).toBe(true);
    expect(readMcpServer({ ...row, awaitsIdleChat: false })?.awaitsIdleChat).toBeUndefined();
    expect(readMcpServer(row)?.awaitsIdleChat).toBeUndefined();
  });

  it("reads the sign-in marks of a connector that needs a sign-in", () => {
    const row = { name: "x", transport: "http", enabled: true };
    const needs = readMcpServer({ ...row, needsSignIn: true, signInReason: "token_rejected" });
    expect(needs?.needsSignIn).toBe(true);
    expect(needs?.signInReason).toBe("token_rejected");
    expect(readMcpServer({ ...row, needsSignIn: false })?.needsSignIn).toBeUndefined();
  });

  it("validates connectors and requires a json payload", () => {
    expect(readMcpConnector({ id: "a", title: "A", json: "{}" })?.id).toBe("a");
    expect(readMcpConnector({ id: "a", title: "A" })).toBeNull();
  });

  it("keeps official brand SVG when present", () => {
    const svg = '<svg viewBox="0 0 24 24"><circle r="10"/></svg>';
    expect(readMcpConnector({ id: "gh", title: "GitHub", json: "{}", iconSvg: svg })?.iconSvg).toBe(
      svg
    );
    expect(
      readMcpConnector({ id: "gh", title: "GitHub", json: "{}", iconSvg: "not-svg" })?.iconSvg
    ).toBeUndefined();
  });
});

describe("validateServerJson", () => {
  it("accepts an mcpServers map and rejects everything else", () => {
    expect(validateServerJson('{"mcpServers":{"a":{"command":"x"}}}')).toBeNull();
    expect(validateServerJson("not json")).toMatch(/JSON/);
    expect(validateServerJson("{}")).toMatch(/mcpServers/);
    expect(validateServerJson('{"mcpServers":{}}')).toMatch(/No servers/);
  });
});

describe("McpView", () => {
  it("re-lists the servers when the connected or total count changes", async () => {
    const list = vi.fn(async () => servers);
    // One actions object, as the app passes: a new one per render would re-list on its own.
    const stable = actions({ list });
    const view = (connected: number, total: number) => (
      <McpView mode="light" actions={stable} serverCounts={{ connected, total }} />
    );
    const { rerender } = render(view(1, 2));
    await screen.findByText("files");
    const initial = list.mock.calls.length;
    rerender(view(1, 2));
    expect(list.mock.calls.length).toBe(initial);
    rerender(view(2, 2));
    await waitFor(() => expect(list.mock.calls.length).toBe(initial + 1));
  });

  it("shows one status and one action on a connector that needs a sign-in", async () => {
    const reconnect = vi.fn(async () => true);
    const rows = [
      {
        name: "notes",
        transport: "http",
        enabled: true,
        bundled: false,
        scope: "global",
        connected: false,
        needsSignIn: true,
        signInReason: "not_signed_in"
      },
      {
        name: "vault",
        transport: "http",
        enabled: true,
        bundled: false,
        scope: "global",
        connected: false,
        needsSignIn: true,
        signInReason: "key_store_locked"
      }
    ];
    render(<McpView mode="light" actions={actions({ list: async () => rows, reconnect })} />);
    expect(await screen.findByText("Needs sign-in")).toBeDefined();
    expect(screen.getByText("Saved sign-in unavailable")).toBeDefined();
    expect(screen.queryByText("HTTP")).toBeNull();
    const again = screen.getAllByRole("button", { name: "Sign in again" });
    expect(again).toHaveLength(2);
    fireEvent.click(again[0]!);
    await waitFor(() => expect(reconnect).toHaveBeenCalledWith("notes"));
  });

  it("reads connectError and decides when a row needs a reconnect", () => {
    const row = { name: "notes-demo", transport: "stdio", enabled: true, connected: false };
    expect(readMcpServer({ ...row, connectError: "spawn notes-demo ENOENT" })?.connectError).toBe(
      "spawn notes-demo ENOENT"
    );
    expect(readMcpServer({ ...row, connectError: "" })?.connectError).toBeUndefined();
    const need = (extra: Record<string, unknown>) =>
      mcpNeedsReconnect(readMcpServer({ ...row, ...extra })!);
    expect(need({})).toBe(true);
    expect(need({ connected: true })).toBe(false);
    expect(need({ connected: undefined })).toBe(false);
    expect(need({ enabled: false })).toBe(false);
    expect(need({ needsSignIn: true })).toBe(false);
  });

  it("shows why an enabled connector is down once in its row and once in its editor", async () => {
    const reason = "spawn notes-demo ENOENT";
    const rows = [
      {
        name: "notes-demo",
        transport: "stdio",
        enabled: true,
        bundled: false,
        scope: "global",
        command: "notes-demo",
        connected: false,
        connectError: reason
      }
    ];
    render(<McpView mode="light" actions={actions({ list: async () => rows })} />);
    expect(await screen.findByText(reason)).toBeDefined();
    expect(screen.queryByText("STDIO")).toBeNull();
    fireEvent.click(screen.getByLabelText("Edit connector notes-demo"));
    await waitFor(() => expect(screen.getAllByText(reason)).toHaveLength(2));
  });

  it("lists servers and toggles them", async () => {
    const toggle = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ toggle })} />);
    expect(await screen.findByText("files")).toBeDefined();
    expect(screen.getByLabelText("Enable connector files").getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByLabelText("Enable connector web"));
    await waitFor(() => expect(toggle).toHaveBeenCalledWith("web", true, "global"));
  });

  it("removes non-bundled servers only after confirming; bundled have no remove", async () => {
    const remove = vi.fn(async () => true);
    render(<McpView mode="dark" actions={actions({ remove })} />);
    await screen.findByText("files");
    expect(screen.queryByLabelText("Remove connector web")).toBeNull();
    fireEvent.click(screen.getByLabelText("Remove connector files"));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete connector" })
    );
    await waitFor(() => expect(remove).toHaveBeenCalledWith("files"));
  });

  it("reconnects from the edit sheet; list rows have no reconnect chrome", async () => {
    const reconnect = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ reconnect })} />);
    await screen.findByText("files");
    expect(screen.queryByLabelText("Reconnect connector files")).toBeNull();
    fireEvent.click(screen.getByLabelText("Edit connector files"));
    fireEvent.click(await screen.findByLabelText("Reconnect connector files"));
    await waitFor(() => expect(reconnect).toHaveBeenCalledWith("files"));
  });

  it("reports a failed reconnect honestly", async () => {
    const reconnect = vi.fn(async () => false);
    render(<McpView mode="light" actions={actions({ reconnect })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Edit connector files"));
    fireEvent.click(await screen.findByLabelText("Reconnect connector files"));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toMatch(/Could not reconnect files/u);
  });

  it("edits a custom server through the canonical update owner", async () => {
    const update = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ update })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Edit connector files"));
    const field = (await screen.findByLabelText("Edit connector JSON")) as HTMLTextAreaElement;
    expect(field.value).toContain('"files"');
    fireEvent.click(screen.getByLabelText("Save connector"));
    await waitFor(() => expect(update).toHaveBeenCalledWith("files", expect.any(String), "global"));
  });

  it("switches a stdio server to start in the project folder through the edit JSON", async () => {
    const update = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ update })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Edit connector files"));
    const toggle = await screen.findByRole("switch", { name: "Start in project folder" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    const field = screen.getByLabelText("Edit connector JSON") as HTMLTextAreaElement;
    expect(JSON.parse(field.value).mcpServers.files.startInProject).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: "Start in project folder" }));
    expect(JSON.parse(field.value).mcpServers.files).not.toHaveProperty("startInProject");
    fireEvent.click(screen.getByRole("switch", { name: "Start in project folder" }));
    fireEvent.click(screen.getByLabelText("Save connector"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        "files",
        expect.stringContaining("startInProject"),
        "global"
      )
    );
  });

  it("shows the switch on for a server that already starts in the project", async () => {
    const row = {
      name: "docs",
      transport: "stdio",
      enabled: true,
      bundled: false,
      startInProject: true
    };
    expect(readMcpServer(row)?.startInProject).toBe(true);
    render(<McpView mode="light" actions={actions({ list: async () => [row] })} />);
    await screen.findByText("docs");
    fireEvent.click(screen.getByLabelText("Edit connector docs"));
    const toggle = await screen.findByRole("switch", { name: "Start in project folder" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("offers no project-folder switch for remote or bundled servers", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Tools of connector web"));
    expect(screen.queryByRole("switch", { name: "Start in project folder" })).toBeNull();
  });

  it("bundled servers get the tools list but no JSON edit", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Tools of connector web"));
    expect(screen.queryByLabelText("Edit connector JSON")).toBeNull();
    expect(await screen.findByLabelText("Enable tool web_search of web")).toBeDefined();
  });

  it("persists a tool deny-list through the canonical owner", async () => {
    const setDisabledTools = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ setDisabledTools })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Tools of connector web"));
    // Disabling the enabled tool flips the deny-list to exactly that name.
    fireEvent.click(screen.getByLabelText("Enable tool web_search of web"));
    await waitFor(() => expect(setDisabledTools).toHaveBeenCalledWith("web", ["web_search"]));
  });

  it("adds a server to the chosen scope (Swift addGlobal toggle)", async () => {
    const addJson = vi.fn(async () => false);
    render(<McpView mode="light" actions={actions({ addJson })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByText("Add custom connector"));
    fireEvent.change(screen.getByLabelText("Add connector JSON"), {
      target: { value: '{"mcpServers":{"a":{"command":"x"}}}' }
    });
    // Project scope is the default (Swift `addGlobal = false`).
    fireEvent.click(screen.getByLabelText("Add connector"));
    await waitFor(() =>
      expect(addJson).toHaveBeenCalledWith('{"mcpServers":{"a":{"command":"x"}}}', "project")
    );
    fireEvent.click(screen.getByLabelText("Save for all chats"));
    fireEvent.click(screen.getByLabelText("Add connector"));
    await waitFor(() => expect(addJson).toHaveBeenCalledWith(expect.any(String), "global"));
  });

  it("tests a pasted server without adding it and renders the runtime summary", async () => {
    const addJson = vi.fn(async () => true);
    const probe = vi.fn(async () => ({
      headline: "Reachable — sign-in opens in your browser when you add it",
      tone: "ok" as const,
      lines: ["Sign-in required (HTTP 401)"]
    }));
    render(<McpView mode="light" actions={actions({ addJson, probe })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByText("Add custom connector"));
    const json = '{"mcpServers":{"remote":{"url":"https://mcp.example.com/mcp"}}}';
    fireEvent.change(screen.getByLabelText("Add connector JSON"), { target: { value: json } });
    fireEvent.click(screen.getByLabelText("Test connection"));
    await screen.findByText("Reachable — sign-in opens in your browser when you add it");
    expect(screen.getByText("Sign-in required (HTTP 401)")).toBeTruthy();
    expect(probe).toHaveBeenCalledWith(json);
    expect(addJson).not.toHaveBeenCalled();
  });

  it("hides Test connection when the runtime port has no probe", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByText("Add custom connector"));
    expect(screen.queryByLabelText("Test connection")).toBeNull();
  });

  it("hands any pasted text to the runtime and shows its refusal", async () => {
    const addJson = vi.fn(async () => false);
    render(<McpView mode="light" actions={actions({ addJson })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByText("Add custom connector"));
    fireEvent.change(screen.getByLabelText("Add connector JSON"), {
      target: { value: "https://mcp.example.test/sse" }
    });
    fireEvent.click(screen.getByLabelText("Add connector"));
    await waitFor(() =>
      expect(addJson).toHaveBeenCalledWith("https://mcp.example.test/sse", "project")
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("adds a connector from the catalog", async () => {
    const addJson = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions({ addJson })} />);
    await screen.findByText("files");
    fireEvent.click(screen.getByLabelText("Add connector GitHub"));
    await waitFor(() =>
      expect(addJson).toHaveBeenCalledWith(connectors[0]!.json, "global", {
        waitForAttach: false
      })
    );
  });

  it("shows Connected when the connector URL is already installed", async () => {
    const installed = [
      ...servers,
      {
        name: "github",
        transport: "http",
        enabled: true,
        bundled: false,
        url: "https://x"
      }
    ];
    render(<McpView mode="light" actions={actions({ list: async () => installed })} />);
    await screen.findByText("files");
    expect(screen.getByLabelText("GitHub connected").textContent).toBe("Connected");
    expect(screen.queryByLabelText("Add connector GitHub")).toBeNull();
  });

  it("shows the user's own connectors before the ready-made ones", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");
    const catalog = screen.getByRole("region", { name: "Ready-made" });
    const own = screen.getByRole("list", { name: "Connectors" });
    expect(own.compareDocumentPosition(catalog) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows enabled and total counts in the summary row", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");
    expect(screen.getByText("1 enabled")).toBeDefined();
    expect(screen.getByText("2 total")).toBeDefined();
  });

  it("keeps the Swift compact connector rhythm and MCP switch accent", async () => {
    render(<McpView mode="light" actions={actions()} />);
    await screen.findByText("files");

    expect(screen.getByLabelText("Enable connector files").style.background).toBe(
      "rgb(247, 160, 102)"
    );
    // SF 14 pt line box (ceil 16.7) — modal-hosted chrome runs +2 pt.
    expect(screen.getByText("Issues and PRs").style.lineHeight).toBe("17px");
    // The Mac card sets 14 pt on the Connect label Text, not on the button.
    const label = screen.getByLabelText("Add connector GitHub").querySelector("span");
    expect(label?.style.fontSize).toBe("14px");
  });

  it("renders official connector brand marks when iconSvg is provided", async () => {
    const withIcon = [
      {
        ...connectors[0]!,
        iconSvg: '<svg viewBox="0 0 24 24" fill="#181717"><circle r="10"/></svg>'
      }
    ];
    render(<McpView mode="light" actions={actions({ connectors: async () => withIcon })} />);
    await screen.findByText("files");
    const mark = document.querySelector('section[aria-label="Ready-made"] svg');
    expect(mark).not.toBeNull();
  });
  const projectServer = {
    name: "repo-tools",
    transport: "stdio",
    enabled: true,
    scope: "project",
    bundled: false,
    connected: false
  };

  it("labels project servers as a project, and shared-space servers as general chats", async () => {
    const list = async () => [projectServer];
    const { unmount } = render(<McpView mode="light" actions={actions({ list })} />);
    await screen.findByText("repo-tools");
    expect(screen.getByText("Only chats in this project")).toBeDefined();
    expect(screen.getByText("THIS PROJECT")).toBeDefined();
    unmount();

    render(<McpView mode="light" actions={actions({ list })} sharedChatSpace />);
    await screen.findByText("repo-tools");
    expect(screen.getByText("Only chats outside projects")).toBeDefined();
    expect(screen.getByText("GENERAL CHATS")).toBeDefined();
    expect(screen.queryByText("Only chats in this project")).toBeNull();
    expect(screen.queryByText("THIS PROJECT")).toBeNull();
  });

  it("shows a waiting line, not a connection error, for a server awaiting the running chat", async () => {
    const waiting = { ...projectServer, awaitsIdleChat: true, tools: [] };
    render(<McpView mode="light" actions={actions({ list: async () => [waiting] })} />);
    await screen.findByText("repo-tools");
    expect(screen.getByText("Starts when the running chat finishes")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Edit connector repo-tools"));
    expect(screen.getAllByText("Starts when the running chat finishes").length).toBe(2);
    expect(screen.queryByText(/could not connect/)).toBeNull();
    expect(screen.queryByLabelText("Reconnect connector repo-tools")).toBeNull();
  });

  it("re-lists when the running chat ends", async () => {
    const list = vi.fn(async () => [projectServer]);
    const stable = actions({ list });
    const view = render(<McpView mode="light" actions={stable} chatRunning />);
    await screen.findByText("repo-tools");
    expect(list).toHaveBeenCalledTimes(1);
    view.rerender(<McpView mode="light" actions={stable} chatRunning={false} />);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("a slow older list never overwrites a newer one", async () => {
    let releaseFirst: (rows: typeof servers) => void = () => {};
    const list = vi
      .fn<() => Promise<typeof servers>>()
      .mockImplementationOnce(() => new Promise((resolve) => (releaseFirst = resolve)))
      .mockImplementation(async () => servers.slice(1));
    const stable = actions({ list });
    const view = render(<McpView mode="light" actions={stable} chatRunning />);
    view.rerender(<McpView mode="light" actions={stable} chatRunning={false} />);
    await screen.findByText("web");
    releaseFirst(servers.slice(0, 1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("files")).toBeNull();
    expect(screen.getByText("web")).toBeTruthy();
  });
});

describe("edit sheet stored values", () => {
  it("names the stored env variables and headers apart and keeps them out of the JSON", async () => {
    const stored = readMcpServer({
      name: "orchard",
      transport: "streamable-http",
      enabled: true,
      scope: "global",
      url: "https://example.com/mcp",
      env: { ORCHARD_REGION: "north" },
      headers: { Authorization: "invented-value" }
    })!;
    render(<McpView mode="light" actions={actions({ list: async () => [stored] })} />);
    fireEvent.click(await screen.findByLabelText("Edit connector orchard"));
    expect(screen.getByText("Environment variables")).toBeTruthy();
    expect(screen.getByText("ORCHARD_REGION")).toBeTruthy();
    expect(screen.getByText("Headers")).toBeTruthy();
    expect(screen.getByText("Authorization")).toBeTruthy();
    expect(screen.getByText("Stored with this connector and kept when you save.")).toBeTruthy();
    const json = screen.getByLabelText("Edit connector JSON");
    expect((json as HTMLTextAreaElement).value).not.toContain("ORCHARD_REGION");
    expect(document.body.textContent).not.toContain("invented-value");
  });
});
