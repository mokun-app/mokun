// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";
import { AppRoot } from "./App.js";

// xterm needs a real layout engine; the fake draws what it is given as text.
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 100;
    rows = 30;
    options = {};
    private host: HTMLElement | null = null;
    loadAddon(): void {}
    open(host: HTMLElement): void {
      this.host = host;
    }
    focus(): void {}
    attachCustomKeyEventHandler(): void {}
    write(text: string): void {
      this.host?.append(text);
    }
    onData() {
      return { dispose: () => undefined };
    }
    onKey() {
      return { dispose: () => undefined };
    }
    onResize() {
      return { dispose: () => undefined };
    }
    onSelectionChange() {
      return { dispose: () => undefined };
    }
    onRender() {
      return { dispose: () => undefined };
    }
    getSelection(): string {
      return "";
    }
    getSelectionPosition(): undefined {
      return undefined;
    }
    dispose(): void {}
  }
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit(): void {}
  }
}));
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const catalog = [
  { id: "s1", title: "First", updatedAt: 2 },
  { id: "s2", title: "Second", updatedAt: 1 }
];

/** Unified runtime `attach` result (`attachmentWireResult` shape). */
function attachResult(params: unknown, kind: "image" | "document" = "document"): unknown {
  const filename = (params as { filename?: string }).filename ?? "file";
  const id = `att-${filename}`;
  return {
    success: true,
    id,
    filename,
    attachment: {
      id,
      kind,
      mediaClass: kind,
      mediaType: kind === "image" ? "image/png" : "application/pdf",
      label: filename,
      originalPath: `/data/attachments/${id}`,
      bytes: 4,
      sourceHash: "hash",
      status: "ready"
    }
  };
}

function fakeTransport(): FakeTransport {
  const transport = new FakeTransport("app-conn");
  transport.respondOk("listSessions", () => ({ sessions: catalog }));
  transport.respondOk("switchSession", () => ({ success: true }));
  transport.respondOk("createSession", () => ({ sessionId: "s-fresh" }));
  transport.respondOk("loadWorkspaceGitChanges", () => ({
    success: true,
    files: [
      {
        id: "src/a.ts",
        path: "src/a.ts",
        status: " M",
        patch: "@@ -1,1 +1,1 @@\n-old\n+new",
        hunks: [
          {
            id: "hunk-0",
            header: "@@ -1,1 +1,1 @@",
            lines: [
              { raw: "-old", kind: "removed" },
              { raw: "+new", kind: "added" }
            ]
          }
        ],
        insertions: 1,
        deletions: 1,
        isUntracked: false
      }
    ]
  }));
  transport.respondOk("discardWorkspaceGitHunk", () => ({ success: true }));
  transport.respondOk("setModel", () => ({ success: true }));
  transport.respondOk("startInspectorShellTask", () => ({
    success: true,
    taskId: "shell_app1",
    pty: true
  }));
  transport.respondOk("readInspectorShellTask", () => ({
    success: true,
    status: "completed",
    output: "hi\r\n",
    nextOffset: 4,
    exitCode: 0
  }));
  transport.respondOk("killInspectorShellTask", () => ({ success: true }));
  transport.respondOk("listMemories", () => ({
    memories: [{ id: "m1", topic: "Auth", content: "Auth lives here", tags: ["auth"] }],
    total: 1
  }));
  transport.respondOk("deleteMemory", () => ({ success: true }));
  transport.respondOk("listProviders", () => ({
    providers: [
      {
        id: "lm",
        name: "LM Studio",
        description: "Local",
        isLocal: true,
        requiresApiKey: false,
        defaultBaseUrl: "http://x",
        isActive: true
      }
    ]
  }));
  transport.respondOk("testConnection", () => ({ success: true, models: ["m1"] }));
  transport.respondOk("getPendingMcpProjectServers", () => ({ pending: [] }));
  transport.respondOk("listWorkspaceFiles", () => ({
    success: true,
    root: "",
    entries: [{ path: "a.ts", name: "a.ts", isDirectory: false, size: 10, modifiedAtMs: 5 }],
    truncated: false
  }));
  transport.respondOk("readWorkspaceFile", () => ({
    success: true,
    path: "a.ts",
    content: "const a = 1;\n",
    sizeBytes: 13,
    modifiedAtMs: 5,
    truncated: false
  }));
  transport.respondOk("writeWorkspaceFile", () => ({ success: true, modifiedAtMs: 9 }));
  return transport;
}

/**
 * Opens a project pane through "Project settings…" — the chat switcher's, or the Code tree's row
 * menu of the folder in front — and the Settings window's project group.
 */
function openCustomizePane(label: string): void {
  const switcher = screen.queryByRole("button", { name: /^Switch chat project$/ });
  if (switcher) fireEvent.click(switcher);
  else {
    const row = document.querySelector<HTMLButtonElement>("button[data-project-id]");
    if (!row) throw new Error("no Code tree row");
    fireEvent.contextMenu(row);
  }
  fireEvent.click(screen.getByRole("menuitem", { name: /Project settings…/ }));
  const dialog = screen.queryByRole("dialog", { name: "Settings" });
  if (dialog) {
    fireEvent.click(within(dialog).getByRole("button", { name: label }));
    return;
  }
  // The Code tree's entry opens the folder's home on its Settings tab.
  const sections: Record<string, string> = { "Sub-Agents": "Sub-agents", MCP: "Connectors" };
  // The sidebar's own Skills / Connectors rows come first; the home's section list is the last.
  fireEvent.click(screen.getAllByRole("button", { name: sections[label] ?? label }).at(-1)!);
}

/** Opens the memories list of the Code folder in front: its home's Knowledge tab. */
function openCodeHomeMemories(): void {
  const row = document.querySelector<HTMLButtonElement>("button[data-project-id]");
  if (!row) throw new Error("no Code tree row");
  fireEvent.click(row);
  fireEvent.click(screen.getByRole("radio", { name: /^Knowledge/ }));
  fireEvent.click(screen.getByRole("button", { name: "Memories" }));
}

/** Opens a Settings pane through the footer gear + the dialog's pane list. */
function openSettingsPane(label: string): void {
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
}

/** Wide viewport so the inspector column mounts (auto mode needs ≥1180px). */
/** Code shows its inspector only beside an open chat: a state snapshot focuses one. */
function openChat(transport: FakeTransport): void {
  act(() => transport.emit("state", emptySessionSnapshot("s1")));
}

function wideViewport(): void {
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
}

describe("App", () => {
  it("boots, loads the catalog, and follows snapshots and selection", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    expect(await screen.findByText("First")).toBeDefined();
    expect(screen.getByText("Second")).toBeDefined();

    fireEvent.click(screen.getByText("Second"));
    await waitFor(() => expect(transport.methodsCalled("switchSession")).toHaveLength(1));
    expect(transport.methodsCalled("switchSession")[0]?.params).toEqual({ id: "s2" });

    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s2") });
    });
    await waitFor(() => expect(screen.getByText("demo")).toBeDefined());
  });

  it("focuses another chat while one generates and shows every live chat's status", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        generating: true,
        sessionActivity: {
          s1: {
            status: "running",
            generating: true,
            phase: "streaming",
            pendingPermission: false,
            pendingUserInput: false
          }
        }
      });
    });
    const second = await screen.findByRole("button", { name: /^Second,/ });
    fireEvent.click(second);
    // Focus is not a run: no refusal while s1 generates, and no cancel.
    await waitFor(() => expect(transport.methodsCalled("switchSession")).toHaveLength(1));
    expect(transport.methodsCalled("switchSession")[0]?.sessionId).toBeUndefined();
    expect(transport.methodsCalled("cancel")).toHaveLength(0);
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s2"),
        sessionActivity: {
          s1: {
            status: "waiting_permission",
            generating: true,
            phase: "tool",
            pendingPermission: true,
            pendingUserInput: false
          },
          s2: {
            status: "idle",
            generating: false,
            phase: "idle",
            pendingPermission: false,
            pendingUserInput: false
          }
        }
      });
    });
    const first = await screen.findByRole("button", { name: /^First,/ });
    await waitFor(() =>
      expect(first.querySelector("[data-status]")?.getAttribute("data-status")).toBe(
        "needsApproval"
      )
    );
    // A send goes to the displayed chat, never the one still running.
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter" });
    await waitFor(() => expect(transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(transport.methodsCalled("sendMessage")[0]?.sessionId).toBe("s2");
  });

  it("creates sessions from the sidebar", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByLabelText("New chat"));
    await waitFor(() => expect(transport.methodsCalled("createSession")).toHaveLength(1));
  });

  it("starts an incognito chat from the New chat row without a sidebar row", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => transport.emit("state", emptySessionSnapshot("s1")));
    // Code surface: no incognito button.
    expect(screen.queryByRole("button", { name: "New incognito chat" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    fireEvent.click(await screen.findByRole("button", { name: "New incognito chat" }));
    await waitFor(() => expect(transport.methodsCalled("createSession")).toHaveLength(1));
    expect(transport.methodsCalled("createSession")[0]?.params).toEqual({ incognito: true });
    act(() => transport.emit("state", { ...emptySessionSnapshot("s-fresh"), incognito: true }));
    expect(await screen.findByText("Incognito. Nothing sticks.")).toBeDefined();
    // The empty state explains incognito on its own; the chip waits for a conversation.
    expect(screen.queryByRole("button", { name: "Incognito · deleted when you leave" })).toBeNull();
    // Never saved, so never a sidebar row.
    expect(screen.queryByRole("button", { name: /^Untitled chat,/ })).toBeNull();
  });

  it("leaves an incognito chat for a normal one from the chip, after asking", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() =>
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        incognito: true,
        messages: [{ id: "u1", order: 1, createdAt: 1, role: "user", text: "Plan a picnic" }]
      })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Incognito · deleted when you leave" })
    );
    // The chip asks first: nothing is created until the destructive answer.
    expect(transport.methodsCalled("createSession")).toHaveLength(0);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Leave and delete" })
    );
    await waitFor(() => expect(transport.methodsCalled("createSession")).toHaveLength(1));
    // The Chat tab starts a chat without a project, whatever was open.
    expect(transport.methodsCalled("createSession")[0]?.params).toEqual({
      chatProjectId: "default-chat"
    });
    // A normal chat gets its row with its first message, not before.
    expect(screen.queryByRole("button", { name: /^Untitled chat,/ })).toBeNull();
  });

  it("reports an unavailable bridge honestly with the composer gated", async () => {
    render(<AppRoot workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    // The chat column says it, in the one wording table's words.
    expect(await screen.findByText("Can't reach the runtime")).toBeDefined();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Fix a bug" })).toBeNull();
    // The sidebar's list reports it too; both Retry buttons re-run the connect.
    expect(screen.getByText("Couldn't load chats")).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(2);
    // Retry re-runs the connect; the bridge fails again and the state returns.
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[1]!);
    expect(await screen.findAllByRole("button", { name: "Retry" })).toHaveLength(2);
  });

  it("lists uncommitted files, opens one in the column beside the chat and discards a hunk", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    openChat(transport);
    // The slot is offered once the git probe succeeds.
    fireEvent.click(await screen.findByRole("tab", { name: "Uncommitted files" }));
    const row = await screen.findByLabelText("Show changes in src/a.ts");
    expect(screen.queryByRole("radio", { name: "Uncommitted" })).toBeNull();
    const loadsBeforeDiscard = transport.methodsCalled("loadWorkspaceGitChanges").length;
    fireEvent.click(row);
    // The column opens at the file; the list stays beside it and marks the row.
    const scope = await screen.findByRole("radio", { name: "Uncommitted" });
    expect(scope.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("region", { name: "a.ts" }).textContent).toContain("new");
    expect(row.getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Last answer" }));
    expect(screen.getByText("No changes in this chat yet")).toBeDefined();
    expect(row.getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Uncommitted" }));
    fireEvent.click(screen.getByLabelText("Discard hunk in src/a.ts"));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" })
    );
    await waitFor(() => expect(transport.methodsCalled("discardWorkspaceGitHunk")).toHaveLength(1));
    expect(transport.methodsCalled("discardWorkspaceGitHunk")[0]?.params).toEqual({
      path: "src/a.ts",
      patchBody: "@@ -1,1 +1,1 @@\n-old\n+new",
      sessionId: "s1"
    });
    expect(transport.methodsCalled("loadWorkspaceGitChanges").at(-1)?.params).toMatchObject({
      sessionId: "s1"
    });
    await waitFor(() =>
      expect(transport.methodsCalled("loadWorkspaceGitChanges").length).toBeGreaterThan(
        loadsBeforeDiscard
      )
    );
  });

  it("has no Changes slot in Chat and never asks the runtime for git changes there", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    const codeLoads = () => transport.methodsCalled("loadWorkspaceGitChanges").length;
    await waitFor(() => expect(codeLoads()).toBeGreaterThan(0));
    // Code asks without naming a folder.
    for (const call of transport.methodsCalled("loadWorkspaceGitChanges")) {
      expect(call.params).not.toHaveProperty("folder");
    }
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show inspector" }));
    const before = codeLoads();
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1"), workingFolder: "/tmp/work" });
    });
    expect(await screen.findByRole("tab", { name: "Folder" })).toBeDefined();
    expect(screen.queryByRole("tab", { name: "Uncommitted files" })).toBeNull();
    expect(codeLoads()).toBe(before);
  });

  it("opens the file references on # in Chat as in Code", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    await waitFor(() => expect(transport.methodsCalled("listSessions").length).toBeGreaterThan(1));
    act(() =>
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        workspaceRoot: "/tmp/mokun-ws"
      })
    );
    const composer = screen.getByRole("textbox", { name: /message/i }) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "#", selectionStart: 1 } });
    expect(await screen.findByText("File reference")).toBeDefined();
  });

  it("edits the theme from the app page of Settings", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    // The chat's model reads images itself: Settings has no Models pane.
    openSettingsPane("Appearance");
    expect(screen.queryByRole("button", { name: "Models" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
  });

  it("uploads picked files through attach, sends their ids, and clears drafts", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => transport.emit("state", emptySessionSnapshot("s1")));
    const input = screen.getByLabelText("Attach files") as HTMLInputElement;
    expect(input.multiple).toBe(true);
    fireEvent.change(input, {
      target: {
        files: [new File(["px"], "a.png", { type: "image/png" }), new File(["data"], "b.pdf")]
      }
    });
    await waitFor(() => expect(transport.methodsCalled("attach")).toHaveLength(2));
    expect(transport.methodsCalled("attach")[1]?.params).toEqual({
      data: expect.any(String),
      filename: "b.pdf"
    });
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "see attached" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(transport.methodsCalled("sendMessage")[0]?.params).toEqual({
      text: "see attached",
      attachments: ["att-a.png", "att-b.pdf"],
      clientMessageId: expect.any(String)
    });
    await waitFor(() => expect(screen.queryByText("b.pdf")).toBeNull());
  });

  it("sends attachment-only messages with empty text", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => transport.emit("state", emptySessionSnapshot("s1")));
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["px"], "shot.png", { type: "image/png" })] }
    });
    await waitFor(() => expect(transport.methodsCalled("attach")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(transport.methodsCalled("sendMessage")[0]?.params).toEqual({
      text: "",
      attachments: ["att-shot.png"],
      clientMessageId: expect.any(String)
    });
  });

  it("blocks sending while an attachment is still uploading", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params));
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute = transport.execute.bind(transport);
    transport.execute = async (connectionId, request) => {
      if (request.method === "attach") await gate;
      return execute(connectionId, request);
    };
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => transport.emit("state", emptySessionSnapshot("s1")));
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["data"], "slow.pdf")] }
    });
    expect(await screen.findByText("Uploading…")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "wait for it" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    expect(await screen.findByText(/Attachments are still uploading/)).toBeDefined();
    expect(transport.methodsCalled("sendMessage")).toHaveLength(0);
    await act(async () => {
      release();
      await gate;
    });
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(transport.methodsCalled("sendMessage")[0]?.params).toEqual({
      text: "wait for it",
      attachments: ["att-slow.pdf"],
      clientMessageId: expect.any(String)
    });
  });

  it("restores the draft and flags expired attachments on attachment_missing", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params));
    transport.respondOk("sendMessage", () => ({
      success: false,
      code: "attachment_missing",
      reason: "Attachment expired — attach it again",
      missing: ["att-b.pdf"]
    }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => transport.emit("state", emptySessionSnapshot("s1")));
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["data"], "b.pdf")] }
    });
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "read this" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(
      await screen.findByText("Attachment expired — attach it again — your draft was kept.")
    ).toBeDefined();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("read this");
    expect(screen.getByLabelText("Retry b.pdf")).toBeDefined();
  });

  it("removes drafts and detaches confirmed uploads", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params, "image"));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["px"], "a.png", { type: "image/png" })] }
    });
    await waitFor(() => expect(screen.getByText("a.png")).toBeDefined());
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    fireEvent.click(screen.getByLabelText("Remove a.png"));
    await waitFor(() => expect(transport.methodsCalled("detach")).toHaveLength(1));
    expect(transport.methodsCalled("detach")[0]?.params).toEqual({ id: "att-a.png" });
    expect(screen.queryByText("a.png")).toBeNull();
  });

  it("clears and detaches drafts when the focused chat changes", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1") });
    });
    fireEvent.change(screen.getByLabelText("Attach files"), {
      target: { files: [new File(["data"], "notes.txt")] }
    });
    await waitFor(() => expect(screen.queryByText("Uploading…")).toBeNull());
    expect(screen.getByText("notes.txt")).toBeDefined();
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s-other") });
    });
    await waitFor(() => expect(screen.queryByText("notes.txt")).toBeNull());
    expect(transport.methodsCalled("detach")[0]?.params).toEqual({ id: "att-notes.txt" });
  });

  it("attaches files pasted into the composer and leaves text paste alone", async () => {
    const transport = fakeTransport();
    transport.respondOk("attach", (params) => attachResult(params, "image"));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    const shot = new File(["px"], "image.png", { type: "image/png" });
    fireEvent.paste(screen.getByLabelText("Message"), {
      clipboardData: {
        files: Object.assign([shot], { item: () => shot }),
        types: ["Files"],
        getData: () => ""
      }
    });
    await waitFor(() => expect(transport.methodsCalled("attach")).toHaveLength(1));
    expect(transport.methodsCalled("attach")[0]?.params).toEqual({
      data: expect.any(String),
      filename: "image.png"
    });
    fireEvent.paste(screen.getByLabelText("Message"), {
      clipboardData: {
        files: Object.assign([], { item: () => null }),
        types: ["text/plain"],
        getData: () => "hello"
      }
    });
    expect(transport.methodsCalled("attach")).toHaveLength(1);
  });

  it("opens the user's login shell in the bottom terminal toggled from the titlebar", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    // A shell opens once the runtime has said which project it serves.
    act(() =>
      transport.emit("state", { ...emptySessionSnapshot("s1"), workspaceRoot: "/tmp/mokun-ws" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Show terminal" }));
    await waitFor(() => expect(transport.methodsCalled("startInspectorShellTask")).toHaveLength(1));
    expect(transport.methodsCalled("startInspectorShellTask")[0]?.params).toEqual({
      cols: 100,
      rows: 30
    });
    await waitFor(() => expect(transport.methodsCalled("readInspectorShellTask")).toHaveLength(1));
    expect(transport.methodsCalled("readInspectorShellTask")[0]?.params).toEqual({
      taskId: "shell_app1",
      offset: 0,
      waitMs: expect.any(Number)
    });
    expect(await screen.findByText(/Shell exited with code 0/)).toBeDefined();
    expect(screen.queryByLabelText("Shell command")).toBeNull();
  });

  it("manages memories through the sidebar dialog", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    openCodeHomeMemories();
    expect(await screen.findByText("Auth")).toBeDefined();
    expect(transport.methodsCalled("listMemories")[0]?.params).toEqual({ maxResults: 200 });
    fireEvent.click(screen.getByLabelText("Delete memory Auth"));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })
    );
    await waitFor(() => expect(transport.methodsCalled("deleteMemory")).toHaveLength(1));
    expect(transport.methodsCalled("deleteMemory")[0]?.params).toEqual({ id: "m1" });
  });

  it("lists skills in the sidebar dialog without a per-skill switch", async () => {
    const transport = fakeTransport();
    transport.respondOk("listSkills", () => ({
      skills: [{ id: "review", name: "Review", description: "Reviews diffs" }]
    }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    openCustomizePane("Skills");
    expect(await screen.findByText("Review")).toBeDefined();
    expect(screen.queryByLabelText("Enable skill Review")).toBeNull();
  });

  it("reviews pending MCP servers with risk acknowledgment", async () => {
    const QUESTION = /wants? to start programs/;
    const transport = fakeTransport();
    let trusted = false;
    transport.respondOk("getPendingMcpProjectServers", () => ({
      pending: trusted
        ? []
        : [
            {
              server: { name: "gh", transport: "stdio", command: "npx", args: ["github-mcp"] },
              commandSummary: "npx github-mcp",
              sourceKind: "project",
              sourcePath: "/ws/.mokun/mcp.json",
              launchDigest: "digest-gh"
            }
          ]
    }));
    transport.respondOk("trustMcpProjectServer", () => {
      trusted = true;
      return { success: true };
    });
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() =>
      expect(transport.methodsCalled("getPendingMcpProjectServers")).toHaveLength(1)
    );
    // The question opens by itself; put off, it waits behind the page's Review.
    expect(await screen.findByText(QUESTION)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
    openCustomizePane("MCP");
    expect(await screen.findByText("Project connectors need trust")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Review pending connectors"));
    expect(await screen.findByText(QUESTION)).toBeDefined();
    expect(screen.getByText("npx github-mcp")).toBeDefined();
    fireEvent.click(screen.getByLabelText("gh"));
    fireEvent.click(screen.getByText("Allow ticked"));
    await waitFor(() =>
      expect(
        transport.methodsCalled("trustMcpProjectServer").filter((action) => {
          const params = action.params as { name?: string };
          return params.name === "gh";
        })
      ).toHaveLength(1)
    );
    expect(transport.methodsCalled("trustMcpProjectServer")[0]?.params).toEqual({
      name: "gh",
      launchDigest: "digest-gh"
    });
    await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
  });

  it("resolves permission prompts with verdicts", async () => {
    const transport = fakeTransport();
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "c1",
          toolName: "shell_start",
          reason: "Needs approval",
          presentation: {
            title: "Run this command?",
            subtitle: "shell start",
            alwaysLabel: "Always",
            alwaysOptions: []
          }
        }
      });
    });
    expect(await screen.findByText("Run this command?")).toBeDefined();
    // The ask renders in the composer's dock, not as a modal.
    const card = screen.getByRole("region", { name: "Permission for shell_start" });
    expect(card.closest("[data-composer-dock]")).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    // No runtime-offered rule → no "Always".
    expect(screen.queryByText("Always")).toBeNull();
    fireEvent.click(screen.getByText("Deny"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: false,
      toolCallId: "c1"
    });
  });

  it("persists runtime-suggested prefixes before allowing on Always", async () => {
    const transport = fakeTransport();
    transport.respondOk("addAllowedCommands", () => ({ success: true }));
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "c2",
          toolName: "shell_exec",
          reason: "npm test",
          command: "npm test",
          suggestedPrefixes: ["npm test"],
          presentation: {
            title: "Run this command?",
            subtitle: "shell exec",
            preview: "npm test",
            alwaysLabel: "Always",
            alwaysOptions: [
              {
                id: "prefix",
                kind: "prefix",
                label: "Commands starting with npm test",
                help: "Always allow: npm test",
                value: "npm test",
                values: ["npm test"]
              }
            ]
          }
        }
      });
    });
    fireEvent.click(await screen.findByText("Always"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("addAllowedCommands")[0]?.params).toEqual({
      prefixes: ["npm test"],
      toolCallId: "c2"
    });
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: true,
      toolCallId: "c2"
    });
  });

  it("remembers the offered folder for out-of-workspace writes", async () => {
    const transport = fakeTransport();
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "c3",
          toolName: "workspace_write",
          reason: "Write /tmp/out/a.txt",
          rememberPathPrefix: "/tmp/out",
          presentation: {
            title: "Write outside the project",
            subtitle: "/tmp/out",
            preview: "Write /tmp/out/a.txt",
            alwaysLabel: "Always",
            alwaysOptions: [
              {
                id: "path",
                kind: "path",
                label: "Anything inside /tmp/out",
                help: "Always allow writes in /tmp/out",
                value: "/tmp/out"
              }
            ]
          }
        }
      });
    });
    expect(await screen.findByText("Write outside the project")).toBeDefined();
    fireEvent.click(screen.getByText("Always"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: true,
      toolCallId: "c3",
      rememberPathPrefix: "/tmp/out"
    });
    expect(transport.methodsCalled("addAllowedCommands")).toHaveLength(0);
  });

  it("confirms the offered browser host rule for always", async () => {
    const transport = fakeTransport();
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "c4",
          toolName: "browser",
          reason: "Click button “Next”\non shop.example.com/cart",
          rememberRule: { rule: "browser(domain:shop.example.com)", label: "shop.example.com" },
          presentation: {
            title: "Allow this browser action?",
            subtitle: "Browser",
            alwaysLabel: "Always on shop.example.com",
            alwaysOptions: [
              {
                id: "rule",
                kind: "rule",
                label: "Always on shop.example.com",
                help: "Always allow browser actions like this on shop.example.com.",
                value: "browser(domain:shop.example.com)"
              }
            ]
          }
        }
      });
    });
    fireEvent.click(await screen.findByText("Always on shop.example.com"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: true,
      toolCallId: "c4",
      rememberRule: "browser(domain:shop.example.com)"
    });
    expect(transport.methodsCalled("addAllowedCommands")).toHaveLength(0);
  });

  it("answers a group question by its first call and switches the chat when asked", async () => {
    const transport = fakeTransport();
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "m1",
          toolCallIds: ["m1", "m2", "m3"],
          toolName: "workspace_move",
          reason: "move a.pdf to R/a.pdf\nmove b.pdf to R/b.pdf\nmove c.pdf to R/c.pdf",
          presentation: {
            title: "Apply 3 changes?",
            subtitle: "Approval mode: Ask before edits",
            preview: "move a.pdf to R/a.pdf\nmove b.pdf to R/b.pdf\nmove c.pdf to R/c.pdf",
            alwaysLabel: "Allow edits in this chat",
            alwaysOptions: [
              {
                id: "mode",
                kind: "mode",
                label: "Allow edits in this chat",
                help: "Switches this chat to Accept edits",
                value: "accept-edits"
              }
            ]
          }
        }
      });
    });
    expect(await screen.findByText("Apply 3 changes?")).toBeTruthy();
    fireEvent.click(await screen.findByText("Allow edits in this chat"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: true,
      toolCallId: "m1",
      rememberMode: "accept-edits"
    });
    expect(transport.methodsCalled("addAllowedCommands")).toHaveLength(0);
  });

  it("remembers the scope picked from a menu of several", async () => {
    const transport = fakeTransport();
    transport.respondOk("addAllowedCommands", () => ({ success: true }));
    transport.respondOk("resolvePermission", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingPermission: {
          toolCallId: "c5",
          toolName: "shell_exec",
          reason: "npm test",
          presentation: {
            title: "Run this command?",
            subtitle: "shell exec",
            preview: "npm test",
            alwaysLabel: "Always",
            alwaysOptions: [
              {
                id: "rule",
                kind: "rule",
                label: "In this chat only: Install packages",
                help: "Allow Install packages for this chat only.",
                value: "session-shell:x"
              },
              {
                id: "prefix",
                kind: "prefix",
                label: "Commands starting with npm test and 1 more",
                help: "Always allow: npm test, npm",
                value: "npm test",
                values: ["npm test", "npm"],
                scope: "project",
                group: "npm test and 1 more",
                shortLabel: "In this project"
              }
            ]
          }
        }
      });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Always" }));
    expect(screen.getByText("npm test and 1 more")).toBeDefined();
    fireEvent.click(screen.getByText("In this project"));
    await waitFor(() => expect(transport.methodsCalled("resolvePermission")).toHaveLength(1));
    expect(transport.methodsCalled("addAllowedCommands")[0]?.params).toEqual({
      prefixes: ["npm test", "npm"],
      scope: "project",
      toolCallId: "c5"
    });
    expect(transport.methodsCalled("resolvePermission")[0]?.params).toEqual({
      allowed: true,
      toolCallId: "c5"
    });
  });

  it("submits user-input options and freeform answers", async () => {
    const transport = fakeTransport();
    transport.respondOk("resolveUserInput", () => ({ success: true }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        pendingUserInput: {
          id: "q1",
          kind: "choice",
          question: "Pick one",
          options: [{ id: "o1", label: "One" }],
          allowFreeform: true
        }
      });
    });
    expect(await screen.findByText("Pick one")).toBeDefined();
    fireEvent.click(screen.getByText("One"));
    await waitFor(() => expect(transport.methodsCalled("resolveUserInput")).toHaveLength(1));
    expect(transport.methodsCalled("resolveUserInput")[0]?.params).toEqual({
      id: "q1",
      answer: "One",
      optionId: "o1"
    });
  });

  it("shows runtime errors with dismissal", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1") });
    });
    // Flat broadcast shape (no data envelope) straight from the bridge.
    act(() => {
      transport.emit("runtimeError", {
        type: "runtimeError",
        category: "provider",
        message: "Connection reset",
        timestamp: 5
      });
    });
    expect(await screen.findByText("Connection reset")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Dismiss error"));
    await waitFor(() => expect(screen.queryByText("Connection reset")).toBeNull());
  });

  it("switches to the editor, opens files, and saves with baselines", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    openChat(transport);
    fireEvent.click(await screen.findByRole("tab", { name: "Uncommitted files" }));
    fireEvent.click(await screen.findByLabelText("Show changes in src/a.ts"));
    fireEvent.click(await screen.findByLabelText("Open src/a.ts"));
    // The editor has no private tree: it opens the requested file in a tab.
    // The editor chunk loads on first show (a cold transform of CodeMirror in tests).
    expect(await screen.findByRole("tab", { name: "src/a.ts" }, { timeout: 10_000 })).toBeDefined();
    await waitFor(() =>
      expect(document.querySelector(".cm-content")?.textContent).toContain("const a = 1;")
    );
    expect(transport.methodsCalled("readWorkspaceFile")[0]?.params).toEqual({
      path: "src/a.ts",
      maxBytes: 4 * 1024 * 1024
    });
  });

  it("opens files from Quick Open (Mod+P) through the runtime search into editor tabs", async () => {
    const transport = fakeTransport();
    transport.respondOk("searchWorkspaceFiles", () => ({
      success: true,
      results: [{ path: "src/a.ts", score: 90, positions: [4] }],
      candidateCount: 1,
      truncated: false
    }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1") });
    });
    fireEvent.keyDown(document.body, { key: "p", code: "KeyP", ctrlKey: true, bubbles: true });
    const input = await screen.findByRole("combobox", {
      name: "Go to file… (append :line to jump)"
    });
    fireEvent.change(input, { target: { value: "a" } });
    await waitFor(() => expect(transport.methodsCalled("searchWorkspaceFiles")).toHaveLength(1));
    expect(transport.methodsCalled("searchWorkspaceFiles")[0]?.params).toEqual({
      query: "a",
      limit: 60
    });
    await screen.findByRole("option", { name: /a\.ts/ });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByRole("tab", { name: "src/a.ts (preview)" })).toBeDefined();
    await waitFor(() =>
      expect(document.querySelector(".cm-content")?.textContent).toContain("const a = 1;")
    );
  });

  it("fetches provider models through Settings › Providers", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() =>
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        connectedProviders: [
          {
            provider: "lm",
            label: "LM Studio",
            kind: "local",
            enabledModelCount: 1,
            credential: "notRequired",
            isLive: true
          }
        ]
      })
    );
    openSettingsPane("Providers");
    expect((await screen.findAllByText("LM Studio")).length).toBeGreaterThan(0);
    const before = transport.methodsCalled("getModels").length;
    fireEvent.click((await screen.findAllByRole("button", { name: "Check again" }))[0] as Element);
    await waitFor(() =>
      expect(transport.methodsCalled("getModels").length).toBeGreaterThan(before)
    );
    expect(transport.methodsCalled("getModels").at(-1)?.params).toEqual({ provider: "lm" });
  });

  it("opens the search palette on the workspace's chats on the Find in chats hotkey", async () => {
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    // Cmd+Shift+F: the palette, scoped to this workspace's chats, not a sidebar field.
    fireEvent.keyDown(document.body, {
      key: "f",
      metaKey: true,
      shiftKey: true,
      bubbles: true
    });
    const scopes = await screen.findByRole("radiogroup", { name: "Search scope" });
    expect(within(scopes).getByRole("radio", { name: "demo" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    await waitFor(() => expect(transport.methodsCalled("searchEverything")).not.toHaveLength(0));
    expect(transport.methodsCalled("searchEverything")[0]?.params).toMatchObject({
      scope: "workspace",
      fresh: true
    });
    expect(screen.queryByRole("textbox", { name: "Filter sessions" })).toBeNull();
  });

  it("keeps the inspector as a rail of the four slots in a narrow window", async () => {
    const transport = fakeTransport();
    Object.defineProperty(window, "innerWidth", { value: 700, configurable: true });
    try {
      render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
      await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
      openChat(transport);
      // Swift compact chrome: sidebar.leading + sidebar.trailing titlebar buttons.
      expect(await screen.findByRole("button", { name: "Show sidebar" })).toBeDefined();
      // The column has no room: the rail keeps the four slots, the toggle hides it fully.
      expect(screen.getByRole("button", { name: "Hide inspector" })).toBeDefined();
      expect(screen.getAllByRole("tab").map((slot) => slot.getAttribute("data-slot"))).toEqual([
        "folder",
        "changes",
        "agents",
        "runlog"
      ]);
      fireEvent.click(screen.getByRole("tab", { name: /^Folder/ }));
      expect(await screen.findByRole("dialog", { name: "Inspector" })).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
      await waitFor(() => expect(screen.queryAllByRole("tab")).toHaveLength(0));
      expect(screen.getByRole("button", { name: "Show inspector" })).toBeDefined();
    } finally {
      Object.defineProperty(window, "innerWidth", { value: 1024, configurable: true });
    }
  });

  it("opens Code on Folder; the context ring opens its popover and leaves the inspector alone", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    openChat(transport);
    const folder = await screen.findByRole("tab", { name: "Folder" });
    expect(folder.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Context/ }));
    expect(screen.getByRole("dialog", { name: "Context" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Folder" }).getAttribute("aria-selected")).toBe("true");
  });

  it("lists transcript artifacts and selects them", async () => {
    wideViewport();
    const transport = fakeTransport();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        messages: [
          {
            id: "t1",
            order: 1,
            createdAt: 1,
            role: "tool",
            text: "wrote it",
            toolName: "create_artifact",
            presentation: {
              kind: "tool",
              phase: "completed",
              title: "Create plan",
              summary: "Create plan",
              icon: "write",
              targetPath: "artifacts/plan.md"
            }
          }
        ]
      });
    });
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    // Chat surface: the Overview with the files section counted in its header.
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /^Overview/ }).getAttribute("aria-selected")).toBe(
        "true"
      )
    );
    expect(
      within(screen.getByRole("region", { name: "Files" })).getByRole("heading").textContent
    ).toContain("1");
    const list = await screen.findByRole("list", { name: "Files" });
    fireEvent.click(within(list).getByRole("button", { name: "plan.md, Text" }));
    // Markdown opens in the Canvas, which retires the chat inspector…
    expect(await screen.findByRole("complementary", { name: "Canvas" })).toBeDefined();
    await waitFor(() => expect(screen.queryByRole("list", { name: "Files" })).toBeNull());
    // …leaving the rail, whose Overview slot opens it as a popover, drilled into the detail.
    fireEvent.click(screen.getByRole("tab", { name: /^Overview/ }));
    expect(await screen.findByRole("region", { name: "plan.md details" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Overview/ }));
    expect(await screen.findByRole("list", { name: "Files" })).toBeDefined();
  });

  it("lists the chat session's files and project library, promotes and removes with confirmation", async () => {
    wideViewport();
    const transport = fakeTransport();
    let promoted = false;
    let library = true;
    transport.respondOk("listChatFiles", (params) => ({
      success: true,
      sessionRoot: `/proj/chats/${(params as { sessionId: string }).sessionId}`,
      libraryRoot: "/proj/library",
      entries: [
        {
          path: "artifacts/report.md",
          area: "session",
          category: "created",
          absolutePath: "/proj/chats/s1/artifacts/report.md",
          size: 2048,
          modifiedAt: 5,
          ...(promoted ? { promoted: true } : {})
        },
        ...(library
          ? [
              {
                path: "library/deck.md",
                area: "library",
                category: "library",
                absolutePath: "/proj/library/deck.md",
                size: 4096,
                modifiedAt: 4,
                sourceSessionId: "s0"
              }
            ]
          : [])
      ]
    }));
    transport.respondOk("promoteChatArtifact", () => {
      promoted = true;
      return {
        success: true,
        path: "library/report.md",
        absolutePath: "/proj/library/report.md",
        updated: false
      };
    });
    transport.respondOk("removeChatLibraryEntry", () => {
      library = false;
      return { success: true };
    });
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        messages: [{ id: "u1", order: 1, createdAt: 1, role: "user", text: "Make a report" }]
      });
    });
    await waitFor(() =>
      expect(transport.methodsCalled("listChatFiles")[0]?.params).toEqual({ sessionId: "s1" })
    );
    const libraryList = await screen.findByRole("list", { name: "Project library files" });
    expect(within(libraryList).getByRole("button", { name: "deck.md, Text" })).toBeDefined();
    // Drill into the session artifact and promote it.
    const files = await screen.findByRole("list", { name: "Files" });
    fireEvent.click(within(files).getByRole("button", { name: "report.md, Text" }));
    // The Canvas took the room; the rail's Overview slot opens the inspector beside it.
    await screen.findByRole("complementary", { name: "Canvas" });
    fireEvent.click(await screen.findByRole("tab", { name: /^Overview/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Copy into the project library/ }));
    await waitFor(() =>
      expect(transport.methodsCalled("promoteChatArtifact")[0]?.params).toEqual({
        sessionId: "s1",
        path: "artifacts/report.md"
      })
    );
    // The reload marks it promoted.
    expect(
      await screen.findByRole("button", { name: /^Replace the project-library copy/ })
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Overview/ }));
    // Library entries ask before removal.
    fireEvent.click(
      within(await screen.findByRole("list", { name: "Project library files" })).getByRole(
        "button",
        {
          name: "deck.md, Text"
        }
      )
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove from library deck.md" }));
    const alert = await screen.findByRole("alertdialog");
    expect(transport.methodsCalled("removeChatLibraryEntry")).toHaveLength(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(transport.methodsCalled("removeChatLibraryEntry")[0]?.params).toEqual({
        sessionId: "s1",
        path: "library/deck.md"
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Project library" })).toBeNull()
    );
  });

  it("keeps the Canvas per session across session switches", async () => {
    wideViewport();
    const transport = fakeTransport();
    transport.respondOk("listChatFiles", () => ({
      success: true,
      sessionRoot: "/proj/chats/s1",
      libraryRoot: "/proj/library",
      entries: []
    }));
    const htmlMessage = {
      id: "t1",
      order: 1,
      createdAt: 1,
      role: "tool",
      text: "wrote it",
      toolName: "create_artifact",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Board",
        summary: "Board",
        icon: "write",
        targetPath: "artifacts/board.html"
      }
    };
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1"), messages: [htmlMessage] });
    });
    const files = await screen.findByRole("list", { name: "Files" });
    fireEvent.click(within(files).getByRole("button", { name: "board.html, HTML" }));
    expect(await screen.findByRole("complementary", { name: "Canvas" })).toBeDefined();
    // Another chat has no canvas: the old pin never pairs with the new session.
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s2"), messages: [] });
    });
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Canvas" })).toBeNull());
    // Back to the first chat: its canvas returns.
    act(() => {
      transport.emit("state", { ...emptySessionSnapshot("s1"), messages: [htmlMessage] });
    });
    expect(await screen.findByRole("complementary", { name: "Canvas" })).toBeDefined();
  });

  it("regenerates an assistant turn and forks a user turn through the command plane", async () => {
    const transport = fakeTransport();
    transport.respondOk("regenerateResponse", () => ({ success: true }));
    transport.respondOk("forkSession", () => ({ success: true, sessionId: "fork-1" }));
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        messages: [
          {
            id: "u1",
            order: 1,
            createdAt: 1,
            role: "user",
            text: "Question",
            actions: ["edit", "fork"]
          },
          {
            id: "a1",
            order: 2,
            createdAt: 2,
            role: "assistant",
            text: "Answer",
            actions: ["regenerate"]
          }
        ]
      });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Regenerate response" }));
    await waitFor(() => expect(transport.methodsCalled("regenerateResponse")).toHaveLength(1));
    expect(transport.methodsCalled("regenerateResponse")[0]?.params).toEqual({
      userMessageId: "u1",
      assistantMessageId: "a1"
    });
    fireEvent.click(
      within(document.getElementById("message-u1")!).getByLabelText("Fork from here")
    );
    await waitFor(() => expect(transport.methodsCalled("forkSession")).toHaveLength(1));
    expect(transport.methodsCalled("forkSession")[0]?.params).toEqual({ messageId: "u1" });
  });
});
