// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type JSX } from "react";
import { describe, expect, it, vi } from "vitest";

import type { DesignFolderView } from "../../domain/design-folder.js";
import {
  OpenInDesignDialog,
  type CreateFolderOutcome,
  type OpenInDesignOutcome
} from "./OpenInDesignPanel.js";

const folders = [
  { id: "f1", name: "Brand X", createdAt: 1, updatedAt: 1, readOnlyPathCount: 0, documentCount: 0 },
  { id: "f2", name: "Autumn", createdAt: 2, updatedAt: 2, readOnlyPathCount: 0, documentCount: 0 }
];

const created = (name: string): DesignFolderView => ({
  id: "f3",
  name,
  createdAt: 3,
  updatedAt: 3,
  readOnlyPathCount: 0,
  documentCount: 0
});

/** The folder list the way the app holds it: a create re-reads it, so the new folder shows up in the list. */
function Harness(props: {
  onOpen: (folderId: string | null, duplicate: boolean) => Promise<OpenInDesignOutcome>;
  createFolder: (name: string) => Promise<CreateFolderOutcome>;
  onFolders: (folders: DesignFolderView[]) => void;
}): JSX.Element {
  const [list, setList] = useState(folders);
  const [shown, setShown] = useState(true);
  return shown ? (
    <OpenInDesignDialog
      mode="light"
      pageName="index.html"
      folders={list}
      onClose={() => setShown(false)}
      onOpen={props.onOpen}
      onOpenExisting={() => undefined}
      onCreateFolder={async (name) => {
        const outcome = await props.createFolder(name);
        if ("folderId" in outcome) {
          const next = [...list, created(name)];
          setList(next);
          props.onFolders(next);
        }
        return outcome;
      }}
    />
  ) : (
    <></>
  );
}

function dialog(
  onOpen = vi.fn(
    async (_folderId: string | null, _duplicate: boolean): Promise<OpenInDesignOutcome> => ({
      kind: "opened"
    })
  ),
  createFolder = vi.fn(async (): Promise<CreateFolderOutcome> => ({ folderId: "f3" }))
) {
  render(<Harness onOpen={onOpen} createFolder={createFolder} onFolders={() => undefined} />);
  return Object.assign(onOpen, { createFolder });
}

describe("Open in Design dialog (folder choice)", () => {
  it("offers the projects and a loose design, loose preselected, and opens where the user chose", async () => {
    const onOpen = dialog();
    expect(screen.getByRole("dialog", { name: "Open “index.html” in Design" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /No project/ }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("radio", { name: /Brand X/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("f1", false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens loose by default and keeps a refusal in the dialog", async () => {
    const onOpen = vi.fn(
      async (): Promise<OpenInDesignOutcome> => ({
        kind: "refused",
        message: "The page is not an HTML page"
      })
    );
    dialog(onOpen);
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The page is not an HTML page"
    );
    expect(onOpen).toHaveBeenCalledWith(null, false);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("moves the choice with the arrow keys, since the radios are one Tab stop", async () => {
    const onOpen = dialog();
    const loose = screen.getByRole("radio", { name: /No project/ });
    loose.focus();
    fireEvent.keyDown(loose, { key: "ArrowDown" });
    const brand = screen.getByRole("radio", { name: /Brand X/ });
    expect(document.activeElement).toBe(brand);
    expect(brand.getAttribute("aria-checked")).toBe("true");
    expect(loose.getAttribute("tabindex")).toBe("-1");
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("f1", false));
  });

  it("creates a project from the dialog, selects it and opens the design there", async () => {
    const onOpen = dialog();
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    // The new-project row is not a radio, so the radios keep one Tab stop.
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
      target: { value: "  Spring  " }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    const spring = await screen.findByRole("radio", { name: /Spring/ });
    expect(onOpen.createFolder).toHaveBeenCalledWith("Spring");
    await waitFor(() => expect(spring.getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByRole("radio", { name: /No project/ }).getAttribute("aria-checked")).toBe(
      "false"
    );
    expect(screen.queryByRole("textbox", { name: "Project name" })).toBeNull();
    expect(screen.getByRole("button", { name: "New project…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("f3", false));
  });

  it("creates on Enter, ignores an empty name and keeps the dialog on Escape", async () => {
    const onOpen = dialog();
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    const name = screen.getByRole("textbox", { name: "Project name" });
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(
      true
    );
    fireEvent.submit(name.closest("form")!);
    expect(onOpen.createFolder).not.toHaveBeenCalled();
    fireEvent.keyDown(name, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Project name" })).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
      target: { value: "Autumn 2" }
    });
    fireEvent.submit(screen.getByRole("textbox", { name: "Project name" }).closest("form")!);
    await waitFor(() => expect(onOpen.createFolder).toHaveBeenCalledWith("Autumn 2"));
  });

  it("keeps a refused create in the dialog, with the name still to fix, and opens nothing", async () => {
    const createFolder = vi.fn(
      async (): Promise<CreateFolderOutcome> => ({
        error: "The project could not be created: That name is taken"
      })
    );
    const onOpen = dialog(undefined, createFolder);
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
      target: { value: "Brand X" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The project could not be created: That name is taken"
    );
    expect((screen.getByRole("textbox", { name: "Project name" }) as HTMLInputElement).value).toBe(
      "Brand X"
    );
    expect(screen.getByRole("radio", { name: /No project/ }).getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("locks the panel while the project is being created", async () => {
    let finish: (outcome: CreateFolderOutcome) => void = () => undefined;
    const createFolder = vi.fn(
      () => new Promise<CreateFolderOutcome>((resolve) => (finish = resolve))
    );
    dialog(undefined, createFolder);
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
      target: { value: "Spring" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Open in Design" }) as HTMLButtonElement).disabled
      ).toBe(true)
    );
    expect(screen.getByRole("textbox", { name: "Project name" }).matches(":disabled")).toBe(true);
    expect(screen.getByRole("radio", { name: /Brand X/ }).matches(":disabled")).toBe(true);
    finish({ folderId: "f3" });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Open in Design" }) as HTMLButtonElement).disabled
      ).toBe(false)
    );
  });
});
