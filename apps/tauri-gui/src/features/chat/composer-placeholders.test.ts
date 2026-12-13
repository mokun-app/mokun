import { describe, expect, it } from "vitest";
import {
  composerFallbackPlaceholder,
  pickWhimsicalPlaceholder,
  whimsicalPlaceholderPool
} from "./composer-placeholders.js";

describe("composer-placeholders", () => {
  it("matches Swift base pools per surface", () => {
    expect(whimsicalPlaceholderPool("code")).toContain("Ask for the small sharp fix");
    expect(whimsicalPlaceholderPool("code")).toContain("What should feel more polished?");
    expect(whimsicalPlaceholderPool("chat")).toContain("What are we untangling?");
    expect(composerFallbackPlaceholder("code")).toBe(
      "Ask Mokun to inspect, edit, or explain this project"
    );
  });

  it("themes the pool by the runtime's submit topic, never by the words", () => {
    expect(whimsicalPlaceholderPool("code", "bug")[0]).toBe("Where does it misbehave?");
    expect(whimsicalPlaceholderPool("chat", "research")[0]).toBe(
      whimsicalPlaceholderPool("code", "research")[0]
    );
    expect(whimsicalPlaceholderPool("chat", "plan")).toEqual(whimsicalPlaceholderPool("chat"));
  });

  it("picks a deterministic element when random is fixed", () => {
    expect(pickWhimsicalPlaceholder("chat", null, () => 0)).toBe("Ask anything");
  });
});
