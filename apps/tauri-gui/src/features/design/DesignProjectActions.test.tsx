// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { matchingDesignProjects } from "./design-project-search.js";
import {
  designProjectMenuEntries,
  useDesignProjectMenus,
  type DesignProjectActionHandlers
} from "./DesignProjectActions.js";

const project = { id: "p1", name: "Fitness", workspaceRoot: "/p/p1", summary: "calm onboarding" };

function handlers(
  overrides: Partial<DesignProjectActionHandlers> = {}
): DesignProjectActionHandlers {
  return {
    open: vi.fn(),
    rename: vi.fn(async () => undefined),
    duplicate: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    canDelete: () => true,
    ...overrides
  };
}

describe("design project actions", () => {
  it("offers open, rename, duplicate and — not for the last project — delete", () => {
    const ask = { rename: vi.fn(), remove: vi.fn() };
    const all = handlers();
    expect(
      designProjectMenuEntries(project, all, ask).map((entry) =>
        entry.kind === "item" ? entry.id : "-"
      )
    ).toEqual(["open", "rename", "duplicate", "-", "delete"]);
    expect(
      designProjectMenuEntries(project, handlers({ canDelete: () => false }), ask).map(
        (entry) => entry.kind
      )
    ).not.toContain("separator");
    const duplicate = designProjectMenuEntries(project, all, ask)[2];
    if (duplicate?.kind === "item") duplicate.onSelect();
    expect(all.duplicate).toHaveBeenCalledWith(project);
  });

  it("offers the two ways to keep working after Duplicate, as Share does", () => {
    const ask = { rename: vi.fn(), remove: vi.fn() };
    const toChat = vi.fn();
    const toCode = vi.fn();
    const entries = designProjectMenuEntries(project, handlers({ toChat, toCode }), ask);
    expect(entries.map((entry) => (entry.kind === "item" ? entry.id : "-"))).toEqual([
      "open",
      "rename",
      "duplicate",
      "to-chat",
      "to-code",
      "-",
      "delete"
    ]);
    expect(entries.flatMap((entry) => (entry.kind === "item" ? [entry.label] : []))).toContain(
      "Have it built as an app…"
    );
    const chat = entries[3];
    if (chat?.kind === "item") chat.onSelect();
    expect(toChat).toHaveBeenCalledWith(project);
    const code = entries[4];
    if (code?.kind === "item") code.onSelect();
    expect(toCode).toHaveBeenCalledWith(project);
  });

  it("renames through a dialog and deletes only after confirming", async () => {
    const all = handlers();
    const { result } = renderHook(() => useDesignProjectMenus("light", all));
    act(() => result.current.openMenu(project, 10, 10));
    const { rerender } = render(<>{result.current.layer}</>);
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    rerender(<>{result.current.layer}</>);
    fireEvent.change(screen.getByLabelText("Design name"), { target: { value: "Fitness v2" } });
    rerender(<>{result.current.layer}</>);
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(all.rename).toHaveBeenCalledWith(project, "Fitness v2"));

    act(() => result.current.openMenu(project, 10, 10));
    rerender(<>{result.current.layer}</>);
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
    rerender(<>{result.current.layer}</>);
    expect(all.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(all.remove).toHaveBeenCalledWith(project));
  });

  it("offers Move to… and Use project system only where folders apply", () => {
    const moveTo = vi.fn();
    const useFolderSystem = vi.fn(async () => undefined);
    const ids = (entries: ReturnType<typeof designProjectMenuEntries>): string[] =>
      entries.flatMap((entry) => (entry.kind === "item" ? [entry.id] : []));
    const plain = { rename: vi.fn(), remove: vi.fn() };
    expect(ids(designProjectMenuEntries(project, handlers(), plain))).not.toContain("move");
    const all = handlers({ moveTo, useFolderSystem, canUseFolderSystem: () => true });
    const entries = designProjectMenuEntries(project, all, { ...plain, move: moveTo });
    expect(ids(entries)).toEqual([
      "open",
      "rename",
      "duplicate",
      "move",
      "use-folder-system",
      "delete"
    ]);
    const own = entries.find((entry) => entry.kind === "item" && entry.id === "use-folder-system");
    if (own?.kind === "item") own.onSelect();
    expect(useFolderSystem).toHaveBeenCalledWith(project);
    expect(
      ids(designProjectMenuEntries(project, handlers({ canUseFolderSystem: () => false }), plain))
    ).not.toContain("use-folder-system");
  });

  it("opens Move to… at the menu's place", () => {
    const moveTo = vi.fn();
    const { result } = renderHook(() => useDesignProjectMenus("light", handlers({ moveTo })));
    act(() => result.current.openMenu(project, 44, 55));
    render(<>{result.current.layer}</>);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to…" }));
    expect(moveTo).toHaveBeenCalledWith(project, 44, 55);
  });

  it("renames on request, without the menu (F2 on a row)", () => {
    const { result } = renderHook(() => useDesignProjectMenus("light", handlers()));
    act(() => result.current.startRename(project));
    render(<>{result.current.layer}</>);
    expect((screen.getByLabelText("Design name") as HTMLInputElement).value).toBe("Fitness");
  });

  it("searches names and briefs by every word, folding case and accents", () => {
    const projects = [
      project,
      { id: "p2", name: "Café landing", summary: "warm" },
      { id: "p3", name: "Pitch", summary: "investor deck" }
    ];
    expect(matchingDesignProjects(projects, "").map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(matchingDesignProjects(projects, "CALM fitness").map((p) => p.id)).toEqual(["p1"]);
    expect(matchingDesignProjects(projects, "cafe").map((p) => p.id)).toEqual(["p2"]);
    expect(matchingDesignProjects(projects, "nothing")).toEqual([]);
  });
});
