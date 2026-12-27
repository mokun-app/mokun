// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { useEffect, useMemo, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import type { LeaveGuard } from "../../application/leave-guard.js";
import type { AgentsCommands } from "../../app/use-agents-commands.js";
import type { AgentView } from "../../domain/agents.js";
import { liveAgent, useAgentsScreen } from "./use-agents-screen.js";
import { useAgentsWorkspace } from "./use-agents-workspace.js";

function agent(name: string): AgentView {
  return {
    name,
    title: name,
    description: "",
    prompt: "p",
    source: "project",
    readOnly: false,
    tools: [],
    triggers: [],
    grants: [],
    grantLabels: [],
    notifyMode: "always",
    paused: false,
    waiting: false,
    status: "idle",
    statusLabel: "Not run yet"
  };
}

describe("useAgentsScreen dirty flag", () => {
  it("starts every editor clean, so the leave guard does not inherit the last one's edits", () => {
    let blocks: () => boolean = () => false;
    const guard = {
      register: (predicate: () => boolean) => {
        blocks = predicate;
        return () => undefined;
      }
    } as unknown as LeaveGuard;
    const commands = { listing: { agents: [agent("a"), agent("b")] } } as unknown as AgentsCommands;
    const { result } = renderHook(() =>
      useAgentsScreen(commands, undefined, useAgentsWorkspace(), guard)
    );

    act(() => result.current.open(agent("a")));
    act(() => result.current.onDirtyChange(true));
    expect(blocks()).toBe(true);

    // Another editor opens over the dirty one (its own cleanup may not have run yet).
    act(() => result.current.open(agent("b")));
    expect(blocks()).toBe(false);

    act(() => result.current.onDirtyChange(true));
    act(() => result.current.backToOverview());
    act(() => result.current.open(agent("a")));
    expect(blocks()).toBe(false);
  });
});

describe("liveAgent", () => {
  it("follows the listing for an opened agent and for a draft once it was saved", () => {
    const trusted = { ...agent("a"), trust: "trusted" as const };
    expect(liveAgent([trusted], agent("a"), null)).toBe(trusted);
    expect(liveAgent([trusted], null, "a")).toBe(trusted);
  });

  it("keeps the snapshot while the listing lacks the agent, and a new draft without a handle", () => {
    const opened = agent("a");
    expect(liveAgent([], opened, null)).toBe(opened);
    expect(liveAgent([agent("b")], null, null)).toBeNull();
    expect(liveAgent([], null, "a")).toBeNull();
  });
});

describe("a save that left powers untrusted", () => {
  const listing = { agents: [agent("a"), agent("b")] };
  /** The page's commands with the trust review the save left, cleared once the screen took it. */
  function useScreen(review: string | null) {
    const [pending, setPending] = useState<string | null>(null);
    useEffect(() => setPending(review), [review]);
    const commands = useMemo(
      () =>
        ({
          listing,
          trustReview: pending,
          clearTrustReview: () => setPending(null)
        }) as unknown as AgentsCommands,
      [pending]
    );
    return useAgentsScreen(commands, undefined, useAgentsWorkspace());
  }

  it("keeps the editor that saved it: that editor shows the trust card itself", () => {
    const { result, rerender } = renderHook(
      ({ review }: { review: string | null }) => useScreen(review),
      { initialProps: { review: null as string | null } }
    );
    act(() => result.current.startNew());
    const key = result.current.screen.kind === "edit" ? result.current.screen.key : -1;
    act(() => result.current.onSavedHandle("a"));
    rerender({ review: "a" });
    expect(result.current.screen).toMatchObject({ kind: "edit", key });
    expect(result.current.current?.name).toBe("a");
  });

  it("asks before it replaces another editor that holds unsaved edits", () => {
    const { result, rerender } = renderHook(
      ({ review }: { review: string | null }) => useScreen(review),
      { initialProps: { review: null as string | null } }
    );
    act(() => result.current.open(agent("b")));
    act(() => result.current.onDirtyChange(true));
    rerender({ review: "a" });
    expect(result.current.held).toMatchObject({ kind: "edit", name: "a" });
    expect(result.current.screen).toMatchObject({ kind: "edit", original: { name: "b" } });
    act(() => result.current.discardAndApply());
    expect(result.current.screen).toMatchObject({ kind: "edit", original: { name: "a" } });
  });
});
