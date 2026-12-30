import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COMPOSER_COMMAND_GLYPHS,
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

  it("groups palette commands in the order they come, unknown categories under Other", () => {
    const groups = groupComposerCommands([
      { id: "review", category: "Code" },
      { id: "archify", category: "Skill" },
      { id: "compact", category: "Session" },
      { id: "other", category: "Misc" }
    ]);
    expect(groups.map((group) => group.title)).toEqual(["Code", "Skill", "Other"]);
    expect(groups[2]?.items).toHaveLength(2);
  });

  it("draws the runtime's icon key, the agent rows and the generic glyph otherwise", () => {
    expect(composerCommandGlyph({ category: "Code", iconKey: "debug" })).toBe("bug");
    expect(composerCommandGlyph({ category: "Skill", iconKey: "skill" })).toBe("book");
    expect(composerCommandGlyph({ category: "Agent" })).toBe("lightning");
    expect(composerCommandGlyph({ category: "Code", iconKey: "hologram" })).toBe("command");
    expect(composerCommandGlyph({ category: "Code", iconKey: "constructor" })).toBe("command");
    expect(composerCommandGlyph({ category: "Code" })).toBe("command");
  });

  it("has a glyph for every icon key of the contract", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/composer-command-icons.json", import.meta.url),
        "utf8"
      )
    ) as { fallback: string; icons: string[] };
    expect(Object.keys(COMPOSER_COMMAND_GLYPHS).sort()).toEqual([...contract.icons].sort());
    expect(composerCommandGlyph({ category: "Code", iconKey: contract.fallback })).toBe("command");
  });
});
