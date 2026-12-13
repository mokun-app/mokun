import { describe, expect, it } from "vitest";
import { readNativeChatDrop } from "./chat-drop-bridge.js";

describe("readNativeChatDrop", () => {
  it("decodes hover, leave and drop payloads", () => {
    expect(readNativeChatDrop({ phase: "hover", x: 1, y: 2 })).toEqual({
      phase: "hover",
      x: 1,
      y: 2
    });
    expect(readNativeChatDrop({ phase: "leave" })).toEqual({ phase: "leave" });
    expect(
      readNativeChatDrop({
        phase: "drop",
        x: 3,
        y: 4,
        grants: [{ grantId: "g1", name: "a.txt" }, { grantId: "", name: "bad" }, "junk"],
        rejected: [
          { name: "photos", reason: "folder" },
          { name: "x", reason: "unknown" }
        ]
      })
    ).toEqual({
      phase: "drop",
      x: 3,
      y: 4,
      grants: [{ grantId: "g1", name: "a.txt" }],
      rejected: [{ name: "photos", reason: "folder" }]
    });
  });

  it("rejects malformed payloads", () => {
    expect(readNativeChatDrop(null)).toBeNull();
    expect(readNativeChatDrop({ phase: "hover" })).toBeNull();
    expect(readNativeChatDrop({ phase: "other", x: 1, y: 1 })).toBeNull();
  });
});
