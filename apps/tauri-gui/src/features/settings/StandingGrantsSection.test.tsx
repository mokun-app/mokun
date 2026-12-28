// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { StandingGrant, StandingGrants } from "../../domain/standing-grants.js";
import { ToastHost } from "../../ui/primitives/ToastHost.js";
import { StandingGrantsSection } from "./StandingGrantsSection.js";

const GRANTS: StandingGrant[] = [
  { kind: "command", value: "npm run build" },
  { kind: "command", value: "git status --short", cleanup: "covered", coveredBy: "git status" },
  { kind: "folder", value: "/home/dev/shared", access: "read" }
];

function section(list: StandingGrants, level: "app" | "chat" = "chat") {
  const actions = {
    load: vi.fn().mockResolvedValue(list),
    revoke: vi.fn(async (gone: readonly StandingGrant[]) => ({
      ...list,
      grants: list.grants.filter((grant) => !gone.some((entry) => entry.value === grant.value))
    })),
    allowCommands: vi.fn().mockResolvedValue(undefined)
  };
  const onOpenAppSettings = vi.fn();
  render(
    <>
      <StandingGrantsSection
        mode="light"
        level={level}
        actions={actions}
        version={0}
        homeDir="/home/dev"
        sandboxIsActive={false}
        onOpenAppSettings={onOpenAppSettings}
      />
      <ToastHost mode="light" />
    </>
  );
  return { actions, onOpenAppSettings };
}

describe("StandingGrantsSection", () => {
  it("lists a project's own entries and leads to the app's", async () => {
    const { onOpenAppSettings } = section({ grants: GRANTS, everywhere: 12 });
    const list = await screen.findByRole("list", { name: "Always allowed" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("~/shared")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /12/ }));
    expect(onOpenAppSettings).toHaveBeenCalledTimes(1);
  });

  it("takes an entry back at once and offers to undo it", async () => {
    const { actions } = section({ grants: GRANTS, everywhere: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Remove npm run build" }));
    await waitFor(() => expect(actions.revoke).toHaveBeenCalledWith([GRANTS[0]]));
    await waitFor(() => expect(screen.queryByText("npm run build")).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(actions.allowCommands).toHaveBeenCalledWith(["npm run build"]));
  });

  it("adds a command prefix and names a refusal", async () => {
    const { actions } = section({ grants: [], everywhere: 0 });
    actions.allowCommands.mockRejectedValueOnce(new Error("blocked"));
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: " pnpm test " } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(actions.allowCommands).toHaveBeenCalledWith(["pnpm test"]));
    expect((await screen.findByRole("alert")).textContent).toContain("blocked");
  });

  it("cleans up only what is still checked", async () => {
    const unusable: StandingGrant = { kind: "command", value: "cd build", cleanup: "unusable" };
    const { actions } = section({ grants: [...GRANTS, unusable], everywhere: 0 });
    fireEvent.click(await screen.findByRole("button", { name: /Clean up/ }));
    const dialog = await screen.findByRole("dialog");
    const boxes = within(dialog).getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    fireEvent.click(boxes[0]!);
    fireEvent.click(within(dialog).getByRole("button", { name: /Remove 1/ }));
    await waitFor(() => expect(actions.revoke).toHaveBeenCalledWith([unusable]));
  });

  it("names what Mokun ships allowed on the app's page only", async () => {
    section({ grants: [{ kind: "command", value: "ls", shipped: true }], everywhere: 0 }, "app");
    const shipped = await screen.findByRole("button", { name: /Reading commands/ });
    expect(screen.queryByText("ls")).toBeNull();
    fireEvent.click(shipped);
    expect(screen.getByText("ls")).toBeTruthy();
  });
});
