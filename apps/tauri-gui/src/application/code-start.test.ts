import { afterEach, describe, expect, it, vi } from "vitest";
import {
  codeStartFolders,
  deliverCodeStartMessage,
  folderFromPick,
  holdCodeStartMessage,
  initialCodeStartFolder,
  takeCodeStartMessage
} from "./code-start.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";

const folder = (id: string, name: string): WelcomeRecentSpace => ({
  id,
  name,
  path: `/work/${name}`,
  lastOpened: 1
});

afterEach(() => holdCodeStartMessage(null));

describe("the Code start view's folders", () => {
  it("lists code folders only", () => {
    const rows: WelcomeRecentSpace[] = [
      folder("a", "alpha"),
      { ...folder("p", "Garden"), kind: "chat", projectId: "p" }
    ];
    expect(codeStartFolders(rows).map((row) => row.id)).toEqual(["a"]);
  });

  it("opens the chip on the folder Code last ran in, else the newest", () => {
    const rows = [folder("a", "alpha"), folder("b", "beta")];
    expect(
      initialCodeStartFolder(rows, { root: "/work/beta", name: "beta", recentId: "b" })?.id
    ).toBe("b");
    expect(initialCodeStartFolder(rows, { root: "/gone", name: "gone", recentId: "x" })?.id).toBe(
      "a"
    );
    expect(initialCodeStartFolder([], null)).toBeNull();
  });

  it("turns a native pick into a chip folder, and refuses one without a lease", () => {
    expect(
      folderFromPick({ grantId: "g", name: "n", recentId: "r", displayPath: "/n" }, 5)
    ).toEqual({
      id: "r",
      name: "n",
      path: "/n",
      lastOpened: 5,
      kind: "folder"
    });
    expect(folderFromPick({ grantId: "g", name: "n" }, 5)).toBeNull();
  });
});

describe("the first message waiting for its folder", () => {
  const request = { text: "fix the build", staged: [] };
  const target = (over: Partial<Parameters<typeof deliverCodeStartMessage>[0]> = {}) => ({
    surface: "code",
    workspaceLeaseId: "r1",
    start: vi.fn(async () => {}),
    report: vi.fn(),
    ...over
  });

  it("starts the chat once the folder's runtime is up", async () => {
    holdCodeStartMessage({ recentId: "r1", request });
    const port = target();
    await deliverCodeStartMessage(port);
    // The screen it was typed on is gone by now.
    expect(port.start).toHaveBeenCalledWith({ ...request, returnToDraft: true });
    await deliverCodeStartMessage(target());
    expect(takeCodeStartMessage("r1")).toBeNull();
  });

  it("waits through a chat connect and drops for another folder", async () => {
    holdCodeStartMessage({ recentId: "r1", request });
    const chat = target({ surface: "chat" });
    await deliverCodeStartMessage(chat);
    expect(chat.start).not.toHaveBeenCalled();
    const other = target({ workspaceLeaseId: "r2" });
    await deliverCodeStartMessage(other);
    expect(other.start).not.toHaveBeenCalled();
    expect(takeCodeStartMessage("r1")).toBeNull();
  });

  it("reports a start that fails", async () => {
    holdCodeStartMessage({ recentId: "r1", request });
    const port = target({
      start: vi.fn(async () => {
        throw new Error("No model");
      })
    });
    await deliverCodeStartMessage(port);
    expect(port.report).toHaveBeenCalledWith("No model");
  });
});
