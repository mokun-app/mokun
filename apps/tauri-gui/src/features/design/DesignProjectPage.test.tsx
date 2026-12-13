// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DesignChatHeader, designChatMenuEntries } from "./DesignChatHeader.js";
import { DesignContextStart } from "./DesignContextStart.js";

const sessions = [
  { id: "s1", title: "Pitch deck" },
  { id: "s2", title: null },
  { id: "s3", title: "Old", archivedAt: 1 }
];

describe("design project page", () => {
  it("lists the project's chats and a new chat in the header menu; the way back is the header's button", () => {
    const onSelectSession = vi.fn();
    const onAllDesigns = vi.fn();
    const entries = designChatMenuEntries({
      sessions,
      selectedSessionId: "s1",
      onSelectSession,
      onNewChat: () => {}
    });
    expect(entries.map((entry) => (entry.kind === "item" ? entry.label : entry.kind))).toEqual([
      "header",
      "Pitch deck",
      "Untitled chat",
      "New chat"
    ]);
    expect(entries[1]).toMatchObject({ icon: "check" });

    render(
      <DesignChatHeader
        mode="light"
        projectName="Launch deck"
        typeTitle="Slides"
        icon="presentation-chart"
        sessions={sessions}
        selectedSessionId="s1"
        onSelectSession={onSelectSession}
        onNewChat={() => {}}
        onAllDesigns={onAllDesigns}
      />
    );
    const back = screen.getByRole("button", { name: "Back to all designs" });
    expect(back.textContent).toContain("Designs");
    fireEvent.click(back);
    expect(onAllDesigns).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Launch deck: chats" }));
    expect(screen.queryByRole("menuitem", { name: /All designs/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Untitled chat" }));
    expect(onSelectSession).toHaveBeenCalledWith("s2");
  });

  it("offers only the context actions that have an owner", () => {
    const onPick = vi.fn();
    const onScreenshot = vi.fn();
    const { rerender } = render(
      <DesignContextStart
        mode="light"
        actions={{
          systems: {
            list: [{ id: "minimal", title: "Minimal", category: "", summary: "", swatches: [] }],
            design: { outputType: "deck" },
            onPick
          },
          onScreenshot
        }}
      />
    );
    expect(screen.getByText("Start with context")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Codebase/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Screenshot/ }));
    expect(onScreenshot).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Design system/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Minimal/ }));
    expect(onPick).toHaveBeenCalledWith("minimal");

    const onCodebase = vi.fn();
    rerender(<DesignContextStart mode="light" actions={{ onCodebase }} />);
    expect(screen.queryByRole("button", { name: /Design system/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Codebase/ }));
    expect(onCodebase).toHaveBeenCalled();
  });

  it("imports a Figma file and links a repository or website, showing why a link failed", async () => {
    const onFigma = vi.fn();
    const onGitHub = vi.fn(async (url: string) => (url.includes("private") ? "Not found" : null));
    render(<DesignContextStart mode="light" actions={{ onFigma, onGitHub }} />);
    fireEvent.click(screen.getByRole("button", { name: /Figma file/ }));
    expect(onFigma).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Link a repository or website/ }));
    const field = screen.getByRole("textbox", { name: "Repository link" });
    fireEvent.change(field, { target: { value: "acme/private" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not found");
    fireEvent.change(field, { target: { value: "acme/ui" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Repository link" })).toBeNull()
    );
    expect(onGitHub).toHaveBeenLastCalledWith("acme/ui");
  });
});
