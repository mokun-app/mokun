// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Composer, type ComposerProps } from "./Composer.js";
import type { AgentView } from "../../domain/agents.js";

const morning: AgentView = {
  name: "morning",
  title: "Morning overview",
  description: "Summarize tickets",
  prompt: "Do the job.",
  source: "project",
  readOnly: false,
  tools: [],
  triggers: [],
  grants: [],
  notifyMode: "always",
  grantLabels: [],
  paused: false,
  waiting: false,
  status: "idle",
  statusLabel: "Not run yet"
};

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    mode: "light",
    ready: true,
    generating: false,
    onSend: async () => ({ ok: true, queued: false }),
    onCancel: async () => {},
    ...overrides
  };
}

describe("Composer #file references", () => {
  it("searches the runtime, navigates and inserts `#path `", async () => {
    const onSearchFiles = vi.fn(async () => [
      { path: "src/app/App.tsx", positions: [8] },
      { path: "src/app/AppRoot.tsx", positions: [8] }
    ]);
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(<Composer {...props({ onSearchFiles, onSend })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "open #" } });
    expect(screen.getByText("Type to search files")).toBeTruthy();
    fireEvent.change(box, { target: { value: "open #app" } });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    expect(onSearchFiles).toHaveBeenLastCalledWith("app");

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("open #src/app/AppRoot.tsx ");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox", { name: "File references" })).toBeNull();
  });

  it("closes on Escape and never opens without a search port", async () => {
    const onSearchFiles = vi.fn(async () => [{ path: "a.ts", positions: [0] }]);
    const { unmount } = render(<Composer {...props({ onSearchFiles })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "#a" } });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByText("File reference")).toBeNull();
    unmount();

    render(<Composer {...props()} />);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "#a" } });
    expect(screen.queryByText("File reference")).toBeNull();
  });

  it("accepts @name as a second trigger and writes the canonical #path", async () => {
    const onSearchFiles = vi.fn(async () => [{ path: "src/app/App.tsx", positions: [8] }]);
    render(<Composer {...props({ onSearchFiles })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "open @app" } });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(onSearchFiles).toHaveBeenLastCalledWith("app");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("open #src/app/App.tsx ");
  });

  it("keeps a leading @ for the agents, and gives files every other @", async () => {
    const onSearchFiles = vi.fn(async () => [{ path: "mo.ts", positions: [0] }]);
    render(<Composer {...props({ onSearchFiles, agents: [morning] })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    // The draft's first @ completes an agent handle: the agent row shows, no file menu.
    fireEvent.change(box, { target: { value: "@mo" } });
    expect(screen.getByText("Morning overview · Summarize tickets")).toBeTruthy();
    expect(screen.queryByRole("listbox", { name: "File references" })).toBeNull();
    // No agent matches the handle: the same @ is a file reference.
    fireEvent.change(box, { target: { value: "@zz" } });
    await waitFor(() => expect(onSearchFiles).toHaveBeenLastCalledWith("zz"));
    // A later @ is a file even while the draft starts with an agent.
    fireEvent.change(box, { target: { value: "@morning read @mo" } });
    await waitFor(() => expect(onSearchFiles).toHaveBeenLastCalledWith("mo"));
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  });
});
