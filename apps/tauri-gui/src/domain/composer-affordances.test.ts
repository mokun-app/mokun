import { describe, expect, it } from "vitest";
import {
  composerCommandGlyph,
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

  it("groups palette commands in Swift category order with Other last", () => {
    const groups = groupComposerCommands([
      { id: "review", category: "Code" },
      { id: "compact", category: "Session" },
      { id: "dashboard", category: "Create" },
      { id: "archify", category: "Skill" }
    ]);
    expect(groups.map((group) => group.title)).toEqual(["Skill", "Create", "Code", "Other"]);
  });

  it("maps palette icons like ComposerSlashCommand.defaultIcon", () => {
    expect(composerCommandGlyph({ id: "x", category: "Skill", source: "skill" })).toBe("book");
    expect(
      composerCommandGlyph({ id: "dash", category: "Create", artifactType: "dashboard" })
    ).toBe("chart-bar");
    expect(composerCommandGlyph({ id: "debug", category: "Code" })).toBe("bug");
    expect(composerCommandGlyph({ id: "mystery", category: "Code" })).toBe("code");
    expect(composerCommandGlyph({ id: "mystery", category: "Analyze" })).toBe("command");
  });
});
