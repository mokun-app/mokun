import { describe, expect, it } from "vitest";
import {
  composerModelDisplayName,
  composerSurfaceControls,
  groupComposerCommands,
  middleTruncate,
  MODEL_PILL_MAX_CHARS,
  modelPillMaxChars,
  thinkingPillLabel
} from "./composer-affordances.js";

describe("composer affordances", () => {
  it("mirrors Swift SurfaceModeCapabilities for the composer", () => {
    expect(composerSurfaceControls("chat")).toEqual({
      workingFolder: true,
      skillsAndMcp: true,
      thinking: true
    });
    expect(composerSurfaceControls("code")).toEqual({
      workingFolder: false,
      skillsAndMcp: true,
      thinking: true
    });
  });

  it("scales the model label cells with the label cap", () => {
    expect(modelPillMaxChars(160)).toBe(MODEL_PILL_MAX_CHARS);
    expect(modelPillMaxChars(96)).toBe(13);
    expect(modelPillMaxChars(56)).toBe(8);
  });

  it("names the chip's thinking half by the runtime's level name, else not at all", () => {
    const levels = [
      { id: "off", label: "Off" },
      { id: "xhigh", label: "Extra high" }
    ];
    expect(thinkingPillLabel("xhigh", levels)).toBe("Extra high");
    expect(thinkingPillLabel(null, levels)).toBeNull();
    expect(thinkingPillLabel("auto", [])).toBeNull();
  });

  it("drops a weights-file extension and truncates in the middle", () => {
    const name = composerModelDisplayName("/Volumes/Models/LLMs/Qwen3.6-35B-A3B-Q8_0.gguf");
    expect(name).toBe("Qwen3.6-35B-A3B-Q8_0");
    expect(composerModelDisplayName("vendor/Tiny.SafeTensors")).toBe("Tiny");
    expect(composerModelDisplayName(".gguf")).toBe(".gguf");
    expect(middleTruncate("Qwen3.6-35B-A3B-Q8_0.gguf", MODEL_PILL_MAX_CHARS)).toBe(
      "Qwen3.6-35B…B-Q8_0.gguf"
    );
    expect(middleTruncate("short", MODEL_PILL_MAX_CHARS)).toBe("short");
  });

  it("heads neighbours of one group once, and search results not at all", () => {
    const groups = groupComposerCommands([
      { id: "review", group: "recent" },
      { id: "fix", group: "mokun" },
      { id: "compact", group: "mokun" },
      { id: "archify", group: "skills" }
    ]);
    expect(groups.map((group) => group.title)).toEqual(["Recently used", "Mokun", "Your skills"]);
    expect(groups[1]?.items).toHaveLength(2);
    expect(groupComposerCommands([{ id: "a" }, { id: "b" }])).toEqual([
      { title: null, items: [{ id: "a" }, { id: "b" }] }
    ]);
  });
});
