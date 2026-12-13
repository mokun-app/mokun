import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  attachProjectReadOnlyPathFromGrant,
  pickDirectory,
  setWorkingFolderFromGrant
} from "../infrastructure/tauri/desktop-bridge.js";
import { pickChatWorkingFolder } from "./chat-working-folder.js";
import { projectGrantActions } from "./project-grant-actions.js";

vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  attachProjectDocumentFromGrant: vi.fn(),
  attachProjectReadOnlyPathFromGrant: vi.fn(),
  pickDirectory: vi.fn(),
  pickFile: vi.fn(),
  setWorkingFolderFromGrant: vi.fn()
}));

const picked = { grantId: "g1", name: "Kunden", displayPath: "/home/me/Kunden" };
const chatStore = { sessionScopeFor: () => "s1" } as never;

beforeEach(() => {
  vi.mocked(pickDirectory)
    .mockReset()
    .mockResolvedValue(picked as never);
  vi.mocked(setWorkingFolderFromGrant).mockReset().mockResolvedValue(true);
  vi.mocked(attachProjectReadOnlyPathFromGrant).mockReset().mockResolvedValue(true);
});

describe("working folder", () => {
  it("asks for the plan confirmation before the folder is set", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const shown = vi.fn();
    expect(await pickChatWorkingFolder(chatStore, "c1", shown, confirm)).toBe(true);
    expect(confirm).toHaveBeenCalledWith({
      grantId: "g1",
      purpose: "workingFolder",
      name: "Kunden"
    });
    expect(setWorkingFolderFromGrant).toHaveBeenCalledWith("c1", "g1", "s1");
    expect(shown).toHaveBeenCalledWith("/home/me/Kunden");
  });

  it("does not set the folder when the confirmation is cancelled", async () => {
    const confirm = vi.fn().mockResolvedValue(false);
    const shown = vi.fn();
    expect(await pickChatWorkingFolder(chatStore, "c1", shown, confirm)).toBe(false);
    expect(setWorkingFolderFromGrant).not.toHaveBeenCalled();
    expect(shown).not.toHaveBeenCalled();
  });
});

describe("project read-only folder", () => {
  it("attaches after the confirmation", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const onMutated = vi.fn();
    await projectGrantActions("c1", onMutated, confirm).attachPath("p1");
    expect(confirm).toHaveBeenCalledWith({
      grantId: "g1",
      purpose: "projectReadOnlyPath",
      name: "Kunden"
    });
    expect(attachProjectReadOnlyPathFromGrant).toHaveBeenCalledWith("c1", "p1", "g1", "Kunden");
    expect(onMutated).toHaveBeenCalledWith("p1");
  });

  it("leaves the project alone when the confirmation is cancelled", async () => {
    const onMutated = vi.fn();
    await projectGrantActions("c1", onMutated, vi.fn().mockResolvedValue(false)).attachPath("p1");
    expect(attachProjectReadOnlyPathFromGrant).not.toHaveBeenCalled();
    expect(onMutated).not.toHaveBeenCalled();
  });
});
