// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { useCodeTreeConfig } from "./use-code-tree-config.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  desktopBridgeAvailable: () => true,
  onKeepAliveResync: async () => () => undefined,
  revealWorkspace: async () => undefined
}));
vi.mock("../infrastructure/tauri/workspace-runtimes-bridge.js", () => ({
  probeWorkspaceRuntimes: async () => [{ workspace: "/work/beta", pooled: true, busy: false }],
  sleepWorkspaceRuntime: async () => undefined
}));

const spaces: WelcomeRecentSpace[] = ["alpha", "beta", "gamma"].map((name, index) => ({
  id: `r-${name}`,
  name,
  path: `/work/${name}`,
  lastOpened: 10 - index
}));

function setup(view: Record<string, unknown> = {}) {
  const chatDestination = { openCodeHome: vi.fn(), leave: vi.fn(), destination: null };
  const onOpenRecent = vi.fn();
  const input = {
    commands: {
      sessions: { sessions: [] },
      selectSession: vi.fn(),
      createSession: vi.fn(),
      startChat: vi.fn(),
      retryConnection: vi.fn()
    },
    view: {
      connection: "ready",
      sessionListRevision: 0,
      sessionActivity: {},
      stream: { connectionId: "c1", scalars: {} },
      ...view
    },
    workspaceRoot: "/work/alpha",
    workspaceName: "alpha",
    inspectorCommands: {},
    recentSpaces: spaces,
    chatDestination,
    onDismissModal: vi.fn(),
    onOpenRecent
  } as unknown as ShellNodesInput;
  const hook = renderHook(() => useCodeTreeConfig(input, true, { onCreateSession: vi.fn() }));
  return { hook, chatDestination, onOpenRecent, input };
}

const folder = (name: string) => ({ root: `/work/${name}`, name, recentId: `r-${name}` });

describe("a code folder's row opens its home", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the home of the folder in front without switching anything", () => {
    const { hook, chatDestination, onOpenRecent } = setup();
    act(() => hook.result.current.config?.onOpenProject(folder("alpha")));
    expect(chatDestination.openCodeHome).toHaveBeenCalledWith("/work/alpha", undefined);
    expect(onOpenRecent).not.toHaveBeenCalled();
  });

  it("shows a sleeping folder's home asleep: looking does not start its runtime", async () => {
    const { hook, chatDestination, onOpenRecent } = setup();
    await waitFor(() => expect(hook.result.current.home.runtimes.pooled.size).toBe(1));
    act(() => hook.result.current.config?.onOpenProject(folder("gamma")));
    expect(chatDestination.openCodeHome).toHaveBeenCalledWith("/work/gamma", undefined);
    expect(onOpenRecent).not.toHaveBeenCalled();
    // "Start" does.
    act(() => hook.result.current.home.onStart(folder("gamma")));
    expect(onOpenRecent).toHaveBeenCalledWith(spaces[2]);
  });

  it("attaches a parked runtime when its home opens", async () => {
    const { hook, chatDestination, onOpenRecent } = setup();
    await waitFor(() => expect(hook.result.current.home.runtimes.pooled.size).toBe(1));
    act(() => hook.result.current.config?.onOpenProject(folder("beta")));
    expect(chatDestination.openCodeHome).toHaveBeenCalledWith("/work/beta", undefined);
    expect(onOpenRecent).toHaveBeenCalledWith(spaces[1]);
  });

  it("opens the home's Settings tab for the folder's Project settings", () => {
    const { hook, chatDestination } = setup();
    act(() => hook.result.current.config?.onOpenSettings?.("/work/gamma"));
    expect(chatDestination.openCodeHome).toHaveBeenCalledWith("/work/gamma", { tab: "settings" });
  });

  it("marks a start that waits for its folder, since the home it came from is gone", async () => {
    const { hook, input } = setup();
    vi.mocked(input.commands.startChat).mockResolvedValue();
    const request = { text: "fix the build", staged: [] };
    await act(async () => {
      await hook.result.current.home.onStartChat(folder("gamma"), request);
    });
    expect(input.commands.startChat).not.toHaveBeenCalled();
    Object.assign(input.view.stream, { connectionId: "c2" });
    hook.rerender();
    await waitFor(() =>
      expect(input.commands.startChat).toHaveBeenCalledWith({ ...request, returnToDraft: true })
    );
  });
});

describe("the folder in front put to sleep", () => {
  beforeEach(() => vi.clearAllMocks());

  const asleep = { connection: "stopped", asleep: true };

  it("reads as asleep, and Start wakes it", () => {
    const { hook, input, onOpenRecent } = setup(asleep);
    expect(hook.result.current.config?.frontState).toBe("asleep");
    act(() => hook.result.current.home.onStart(folder("alpha")));
    expect(input.commands.retryConnection).toHaveBeenCalledTimes(1);
    expect(onOpenRecent).not.toHaveBeenCalled();
  });

  it("is woken before a new chat starts there", () => {
    const { hook, input } = setup(asleep);
    act(() => hook.result.current.config?.onNewChatIn(folder("alpha")));
    expect(input.commands.retryConnection).toHaveBeenCalledTimes(1);
    expect(input.commands.createSession).not.toHaveBeenCalled();
  });

  it("says nothing of sleep while it is connected", () => {
    const { hook } = setup();
    expect(hook.result.current.config?.frontState).toBeNull();
  });
});
