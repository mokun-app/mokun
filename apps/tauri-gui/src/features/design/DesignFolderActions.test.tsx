// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import {
  folderMenuEntries,
  folderSystemEntries,
  moveEntries,
  useDesignFolderMenus,
  type DesignFolderMenuHandlers
} from "./DesignFolderActions.js";

const folder: DesignFolderView = {
  id: "f1",
  name: "Brand X",
  createdAt: 1,
  updatedAt: 1,
  readOnlyPathCount: 0,
  documentCount: 0
};
const design = { id: "d1", name: "Landing", design: { outputType: "website" } };
const systems: DesignSystemView[] = [
  { id: "editorial", title: "Editorial", category: "", summary: "", swatches: [] },
  { id: "lib-acme", title: "Acme Brand", category: "", summary: "", swatches: [], imported: true }
];

function handlers(over: Partial<DesignFolderMenuHandlers> = {}): DesignFolderMenuHandlers {
  return {
    systems,
    isExpanded: () => false,
    toggle: vi.fn(),
    newDesign: vi.fn(),
    create: vi.fn(async () => undefined),
    rename: vi.fn(async () => undefined),
    setPinned: vi.fn(async () => undefined),
    setDesignSystem: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    move: vi.fn(async () => undefined),
    moveTargets: () => [
      { folderId: "f1", name: "Brand X", current: true },
      { folderId: "f2", name: "Campaign", current: false },
      { folderId: null, name: null, current: false }
    ],
    ...over
  };
}

function open(h: DesignFolderMenuHandlers) {
  const hook = renderHook(() => useDesignFolderMenus("light", h));
  const ui = render(<>{hook.result.current.layer}</>);
  const show = (): void => ui.rerender(<>{hook.result.current.layer}</>);
  return { hook, show };
}

describe("folder menu entries", () => {
  it("lists new design, expand, rename, design system, pin and a destructive delete", () => {
    const entries = folderMenuEntries(folder, handlers(), {
      rename: vi.fn(),
      system: vi.fn(),
      remove: vi.fn()
    });
    expect(entries.flatMap((entry) => (entry.kind === "item" ? [entry.id] : []))).toEqual([
      "new",
      "toggle",
      "rename",
      "system",
      "pin",
      "delete"
    ]);
    const labels = entries.flatMap((entry) => (entry.kind === "item" ? [entry.label] : []));
    expect(labels).toContain("Expand");
    expect(labels).toContain("Pin");
    expect(
      folderMenuEntries({ ...folder, pinned: true }, handlers({ isExpanded: () => true }), {
        rename: vi.fn(),
        system: vi.fn(),
        remove: vi.fn()
      }).flatMap((entry) => (entry.kind === "item" ? [entry.label] : []))
    ).toEqual(expect.arrayContaining(["Collapse", "Unpin"]));
  });

  it("marks the folder's current system, pack or imported, and offers none", () => {
    const pick = vi.fn();
    const checked = (f: DesignFolderView): string[] =>
      folderSystemEntries(f, systems, pick).flatMap((entry) =>
        entry.kind === "item" && entry.icon === "check" ? [entry.id] : []
      );
    expect(checked(folder)).toEqual(["none"]);
    expect(checked({ ...folder, designSystem: "editorial" })).toEqual(["editorial"]);
    expect(checked({ ...folder, importedDesignSystem: "Acme Brand" })).toEqual(["lib-acme"]);
    const none = folderSystemEntries(folder, systems, pick).find(
      (entry) => entry.kind === "item" && entry.id === "none"
    );
    if (none?.kind === "item") none.onSelect();
    expect(pick).toHaveBeenCalledWith(null);
  });

  it("offers every folder and no project for Move to…, the current one disabled", () => {
    const move = vi.fn();
    const entries = moveEntries(design, handlers().moveTargets("d1"), move);
    const items = entries.flatMap((entry) => (entry.kind === "item" ? [entry] : []));
    expect(items.map((item) => item.label)).toEqual(["Brand X", "Campaign", "No project"]);
    expect(items[0]?.disabled).toBe(true);
    items[2]?.onSelect();
    expect(move).toHaveBeenCalledWith(null);
  });
});

describe("useDesignFolderMenus", () => {
  it("creates a project through the name dialog", async () => {
    const h = handlers();
    const { hook, show } = open(h);
    act(() => hook.result.current.startCreate());
    show();
    const create = screen.getByRole("button", { name: "Create" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: " Autumn " } });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith("Autumn"));
  });

  it("renames, and does nothing for an unchanged name", async () => {
    const h = handlers();
    const { hook, show } = open(h);
    act(() => hook.result.current.startRename(folder));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(h.rename).not.toHaveBeenCalled();
    act(() => hook.result.current.startRename(folder));
    show();
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Brand Y" } });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(h.rename).toHaveBeenCalledWith(folder, "Brand Y"));
  });

  it("deletes only after confirming, and says the designs stay", async () => {
    const h = handlers();
    const { hook, show } = open(h);
    act(() => hook.result.current.openFolderMenu(folder, 10, 10));
    show();
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete project/ }));
    show();
    expect(screen.getByText(/designs stay and become loose designs/)).toBeTruthy();
    expect(h.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith(folder));
  });

  it("picks the folder's design system from its own menu", () => {
    const h = handlers();
    const { hook, show } = open(h);
    act(() => hook.result.current.openFolderMenu(folder, 10, 10));
    show();
    fireEvent.click(screen.getByRole("menuitem", { name: "Design system…" }));
    show();
    fireEvent.click(screen.getByRole("menuitem", { name: "Editorial" }));
    expect(h.setDesignSystem).toHaveBeenCalledWith(folder, "editorial");
  });

  it("moves a design from Move to…", () => {
    const h = handlers();
    const { hook, show } = open(h);
    act(() => hook.result.current.openMoveMenu(design, 5, 5));
    show();
    fireEvent.click(screen.getByRole("menuitem", { name: "Campaign" }));
    expect(h.move).toHaveBeenCalledWith(design, "f2");
  });
});
