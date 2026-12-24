// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readRestoredGrants, restoredGrantGroups } from "../../domain/restored-grants.js";
import { BackupSettings } from "./BackupSettings.js";
import type { RestoredGrantsPort } from "./RestoredFolderGrantsSection.js";

const WIRE = [
  {
    id: "g1",
    kind: "working-folder",
    ownerType: "project",
    ownerId: "p1",
    ownerName: "Garden plan",
    path: "/home/example/beds",
    access: "write"
  },
  {
    id: "g2",
    kind: "read-only",
    ownerType: "project",
    ownerId: "p1",
    ownerName: "Garden plan",
    path: "/srv/seed-catalog",
    access: "read"
  },
  {
    id: "g3",
    kind: "memory-link",
    ownerType: "chat",
    ownerId: "c1",
    path: "/srv/notes",
    linkName: "Allotment",
    access: "read"
  },
  {
    id: "g4",
    kind: "allowed-path",
    ownerType: "app",
    ownerId: "app",
    path: "/srv/shared",
    access: "write"
  }
];

const grants = readRestoredGrants(WIRE);

function port(overrides: Partial<RestoredGrantsPort> = {}): RestoredGrantsPort {
  return {
    list: vi.fn(async () => ({ grants, failed: [] })),
    confirm: vi.fn(async () => ({ grants: [], failed: [] })),
    drop: vi.fn(async () => ({ grants: grants.slice(1), failed: [] })),
    afterAllow: vi.fn(async () => undefined),
    ...overrides
  };
}

function open(restored: RestoredGrantsPort, importBackup = vi.fn()) {
  render(
    <BackupSettings
      mode="light"
      device="this computer"
      actions={{ exportBackup: vi.fn(), importBackup }}
      restored={{ port: restored, homeDir: "/home/example" }}
    />
  );
}

describe("folders from the backup", () => {
  it("groups the grants by owner, in the runtime's order", () => {
    expect(restoredGrantGroups(grants).map((group) => [group.key, group.grants.length])).toEqual([
      ["project/p1", 2],
      ["chat/c1", 1],
      ["app/app", 1]
    ]);
  });

  it("is absent while nothing waits", async () => {
    const restored = port({ list: vi.fn(async () => ({ grants: [], failed: [] })) });
    open(restored);
    await waitFor(() => expect(restored.list).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Folders from the backup" })).toBeNull();
  });

  it("lists what waits on open, with owner, folder and access", async () => {
    open(port());
    const section = await screen.findByRole("region", { name: "Folders from the backup" });
    const view = within(section);
    expect(view.getByText("Off until you allow them on this computer.")).toBeTruthy();
    expect(view.getByText("Garden plan")).toBeTruthy();
    expect(view.getByText("~/beds")).toBeTruthy();
    expect(view.getByText("Untitled chat")).toBeTruthy();
    expect(view.getByText("Allotment")).toBeTruthy();
    expect(view.getByText("Memory · Read-only")).toBeTruthy();
    expect(view.getByText("Remembered folders")).toBeTruthy();
    // The header's and the two-entry group's; a one-entry group has none of its own.
    expect(view.getAllByRole("button", { name: "Allow all" })).toHaveLength(2);
  });

  it("allows one group by its shown ids, keeps refused entries and reloads", async () => {
    const restored = port({
      confirm: vi.fn(async () => ({
        grants: grants.slice(1),
        failed: [{ id: "g2", error: "That folder does not exist." }]
      }))
    });
    open(restored);
    const all = await screen.findAllByRole("button", { name: "Allow all" });
    fireEvent.click(all[1]!);
    await screen.findByText("That folder does not exist.");
    expect(restored.confirm).toHaveBeenCalledWith(["g1", "g2"]);
    expect(restored.afterAllow).toHaveBeenCalled();
  });

  it("drops one entry without asking and reloads nothing", async () => {
    const restored = port();
    open(restored);
    const buttons = await screen.findAllByRole("button", { name: "Don't allow" });
    fireEvent.click(buttons[0]!);
    await waitFor(() => expect(screen.queryByText("~/beds")).toBeNull());
    expect(restored.drop).toHaveBeenCalledWith(["g1"]);
    expect(restored.afterAllow).not.toHaveBeenCalled();
  });

  it("shows the grants a restore answered with", async () => {
    const restored = port({ list: vi.fn(async () => ({ grants: [], failed: [] })) });
    open(
      restored,
      vi.fn(async () => ({ success: true, pendingFolderGrants: grants }))
    );
    fireEvent.click(screen.getByRole("button", { name: /merge/i }));
    await screen.findByRole("region", { name: "Folders from the backup" });
  });
});
