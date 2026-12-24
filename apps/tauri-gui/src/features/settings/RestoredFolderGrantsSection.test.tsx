// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readRestoredGrants, restoredGrantGroups } from "../../domain/restored-grants.js";
import { BackupSettings } from "./BackupSettings.js";
import type { RestoredGrantsPort } from "./RestoredFolderGrantsSection.js";
import { readRestoredGrantsReply } from "../../domain/restored-grants.js";

const WIRE = [
  {
    id: "g1",
    kind: "working-folder",
    ownerType: "project",
    ownerId: "p1",
    ownerName: "Garden plan",
    path: "/home/demo/beds",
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
      restored={{ port: restored, homeDir: "/home/demo" }}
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

  it("names the other kinds and leaves a rule as written, in its own group", async () => {
    const rule = "Edit(//srv/shared/reports/very/long/**)";
    const other = readRestoredGrants([
      {
        id: "w1",
        kind: "worktree",
        ownerType: "chat",
        ownerId: "c2",
        path: "/srv/trees/a",
        access: "write"
      },
      {
        id: "d1",
        kind: "document",
        ownerType: "project",
        ownerId: "p2",
        ownerName: "Ledger",
        path: "/srv/docs/plan.pdf",
        access: "read"
      },
      {
        id: "r1",
        kind: "permission-rule",
        ownerType: "app",
        ownerId: "app",
        path: rule,
        access: "write"
      }
    ]);
    open(port({ list: vi.fn(async () => ({ grants: other, failed: [] })) }));
    const view = within(await screen.findByRole("region", { name: "Folders from the backup" }));
    expect(view.getByText("Worktree · Read & write")).toBeTruthy();
    expect(view.getByText("Document · Read-only")).toBeTruthy();
    expect(view.getAllByText("Permission rules")).toHaveLength(1);
    expect(view.getByText(rule)).toBeTruthy();
    expect(view.queryByText("Read & write")).toBeNull();
  });

  it.each([
    [
      "path_missing",
      "Not found on this computer. Connect the drive or put it back, then try again."
    ],
    ["owner_gone", "What this belonged to has been deleted. Choose “Don't allow” to remove it."],
    [
      "folder_changed",
      "Another folder has been set here since. Choose this one again if you still want it."
    ],
    ["not_allowed", "Mokun cannot give access to this place. Choose another folder."],
    ["unavailable", "Not possible here. Try again from the Chat tab."],
    ["failed", "That did not work. Try again."],
    ["something_new", "runtime sentence"]
  ])("words a refusal with code %s", async (code, sentence) => {
    const answer = readRestoredGrantsReply({
      grants: WIRE,
      failed: [{ id: "g1", error: "runtime sentence", code }]
    })!;
    open(port({ confirm: vi.fn(async () => answer) }));
    const buttons = await screen.findAllByRole("button", { name: "Allow" });
    fireEvent.click(buttons[0]!);
    expect(await screen.findByText(sentence)).toBeTruthy();
  });
});
