// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";

import type { HandOffOutcome } from "../application/design-hand-off.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { useDesignHandOffChoice, type DesignHandoffChat } from "./use-design-hand-off-choice.js";

const design: ChatProjectSummary = {
  id: "d1",
  name: "Pitch Deck",
  workspaceRoot: "/data/d1",
  design: { outputType: "auto", origin: { projectId: "p-origin", sessionId: "s1" } }
};
const projects: ChatProjectSummary[] = [
  { id: "p-new", name: "Newest", workspaceRoot: "/data/p-new", updatedAt: 90 },
  { id: "p-origin", name: "Campaign", workspaceRoot: "/data/p-origin", updatedAt: 5 },
  design,
  { id: "d2", name: "Another design", design: { outputType: "auto" } }
];

function chatPort(handOff: DesignHandoffChat["handOff"], extra: Partial<DesignHandoffChat> = {}) {
  return {
    projects,
    activeProjectRoot: "/data/p-new",
    handOff,
    open: vi.fn(),
    ...extra
  } satisfies DesignHandoffChat;
}

function mount(chat: DesignHandoffChat | undefined) {
  let open: ((designId: string) => void) | null = null;
  function Host(): JSX.Element {
    const choice = useDesignHandOffChoice({ theme: "light", chat });
    open = choice.open;
    return <>{choice.dialog}</>;
  }
  render(<Host />);
  return {
    hasEntry: () => open !== null,
    open: (id: string) => act(() => open?.(id))
  };
}

describe("useDesignHandOffChoice", () => {
  it("lists chat projects only, the origin first, preselected and marked", () => {
    const ok = vi.fn(async (): Promise<HandOffOutcome> => ({ success: true, path: "library/x" }));
    const h = mount(chatPort(ok));
    h.open("d1");
    // Two project rows (designs are never targets).
    const names = screen.getAllByRole("radio").map((row) => row.textContent);
    expect(names).toEqual([expect.stringContaining("Campaign"), expect.stringContaining("Newest")]);
    const campaign = screen.getByRole("radio", { name: /Campaign/ });
    expect(campaign.getAttribute("aria-checked")).toBe("true");
    expect(campaign.textContent).toContain("Came from here");
    expect(screen.getByRole("radio", { name: /Newest/ }).getAttribute("aria-checked")).toBe(
      "false"
    );
    expect(
      screen.getByText("Lands as a copy in library/. Adding it again replaces it.")
    ).toBeTruthy();
    expect(ok).not.toHaveBeenCalled();
  });

  it("adds the design to the chosen project and offers to open it", async () => {
    const handOff = vi.fn(async (): Promise<HandOffOutcome> => ({
      success: true,
      path: "library/Pitch Deck"
    }));
    const chat = chatPort(handOff);
    const h = mount(chat);
    h.open("d1");
    fireEvent.click(screen.getByRole("radio", { name: /Newest/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add to project" }));
    await screen.findByText("Added to Newest");
    expect(handOff).toHaveBeenCalledWith("d1", "p-new");
    expect(screen.getByText("library/Pitch Deck")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open project" }));
    expect(chat.open).toHaveBeenCalledWith(expect.objectContaining({ id: "p-new" }), undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the runtime's refusal in the dialog and lets the user try again", async () => {
    const handOff = vi
      .fn<DesignHandoffChat["handOff"]>()
      .mockResolvedValueOnce({ success: false, error: "The design has no pages yet" })
      .mockResolvedValueOnce({ success: true, path: "library/Pitch Deck" });
    const h = mount(chatPort(handOff));
    h.open("d1");
    fireEvent.click(screen.getByRole("button", { name: "Add to project" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The design has no pages yet");
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to project" }));
    await screen.findByText("Added to Campaign");
  });

  it("has no entry without a chat half", () => {
    const h = mount(undefined);
    expect(h.hasEntry()).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when no chat project exists", async () => {
    const handOff = vi.fn(async (): Promise<HandOffOutcome> => ({ success: true, path: "x" }));
    const h = mount(chatPort(handOff, { projects: [design] }));
    h.open("d1");
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    expect(screen.getByText(/no chat project yet/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add to project" }).hasAttribute("disabled")).toBe(
      true
    );
  });
});
