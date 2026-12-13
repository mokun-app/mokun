import { describe, expect, it } from "vitest";
import { readWorkingFolderOrigin } from "./use-working-folder-origin.js";

describe("whose working folder", () => {
  it("reads the runtime's origin of an attached folder", () => {
    expect(readWorkingFolderOrigin({ success: true, root: "/w", origin: "project" })).toBe(
      "project"
    );
    expect(readWorkingFolderOrigin({ success: true, root: "/w", origin: "chat" })).toBe("chat");
  });

  it("knows nothing without a folder, a failure or an origin it does not know", () => {
    expect(readWorkingFolderOrigin({ success: true })).toBeNull();
    expect(readWorkingFolderOrigin({ success: false, root: "/w", origin: "chat" })).toBeNull();
    expect(readWorkingFolderOrigin({ success: true, root: "/w", origin: "team" })).toBeNull();
    expect(readWorkingFolderOrigin(undefined)).toBeNull();
  });
});
