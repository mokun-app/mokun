// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { closePage, createPageWorld, openPage } from "../test/renderPage";
import { getOrCreateAuthToken, isPaired, markPaired } from "./pairing";

async function open(sessions: { id: number; clientName: string; tabIds: number[] }[]) {
  let current = sessions;
  const world = createPageWorld((message) => {
    const { type, sessionId } = message as { type: string; sessionId?: number };
    if (type === "disconnect") current = current.filter((session) => session.id !== sessionId);
    return { success: true, sessions: current };
  });
  world.addTab(5);
  await openPage(() => import("./manage"));
  return world;
}

afterEach(closePage);

describe("manage page", () => {
  it("says that nothing is connected", async () => {
    await open([]);
    await screen.findByText("nothingConnected");
    expect(screen.queryByRole("button", { name: "disconnect" })).toBeNull();
  });

  it("lists a client with its open tabs and jumps to one", async () => {
    const world = await open([{ id: 1, clientName: "Research tool", tabIds: [5, 404] }]);
    await screen.findByText("Research tool");
    expect(screen.queryByText("nothingConnected")).toBeNull();
    fireEvent.click(await screen.findByText("Page 5"));
    await waitFor(() =>
      expect(world.stub.windows.update).toHaveBeenCalledWith(1, { focused: true })
    );
    expect(world.stub.tabs.update).toHaveBeenCalledWith(5, { active: true });
    expect(document.querySelectorAll(".tab-item")).toHaveLength(1);
  });

  it("disconnects a client and shows the empty state", async () => {
    const world = await open([{ id: 1, clientName: "Research tool", tabIds: [] }]);
    fireEvent.click(await screen.findByRole("button", { name: "disconnect" }));
    await screen.findByText("nothingConnected");
    expect(world.sendMessage).toHaveBeenCalledWith({ type: "disconnect", sessionId: 1 });
  });

  it("revokes the pairing with a new token", async () => {
    const token = getOrCreateAuthToken();
    markPaired();
    await open([]);
    screen.getByText("pairingOn");
    fireEvent.click(screen.getByRole("button", { name: "revokePairing" }));
    screen.getByText("pairingOff");
    expect(isPaired()).toBe(false);
    expect(getOrCreateAuthToken()).not.toBe(token);
  });
});
