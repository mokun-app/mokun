import { describe, expect, it } from "vitest";
import {
  defaultSkillFile,
  formatSkillFileSize,
  isMarkdownPath,
  readSkillFileContent,
  readSkillFileNodes,
  skillFileGlyph,
  skillSlashLabel,
  skillSourceChip,
  skillTriggerLabel
} from "./skill-files-model.js";

const tree = readSkillFileNodes([
  {
    name: "scripts",
    relativePath: "scripts",
    isDirectory: true,
    children: [{ name: "run.sh", relativePath: "scripts/run.sh", isDirectory: false, size: 12 }]
  },
  { name: "SKILL.md", relativePath: "SKILL.md", isDirectory: false, size: 300 },
  { name: 3, relativePath: "bad", isDirectory: false },
  "junk"
]);

describe("skill file wire model", () => {
  it("parses nodes defensively and keeps children", () => {
    expect(tree).toHaveLength(2);
    expect(tree[0]?.children?.[0]?.relativePath).toBe("scripts/run.sh");
    expect(readSkillFileNodes(null)).toEqual([]);
  });

  it("parses content and treats null content as binary", () => {
    expect(
      readSkillFileContent({ relativePath: "a.md", content: "# Hi", size: 4, truncated: true })
    ).toEqual({ relativePath: "a.md", content: "# Hi", isBinary: false, size: 4, truncated: true });
    expect(readSkillFileContent({ relativePath: "x.png", content: null, isBinary: true })).toEqual({
      relativePath: "x.png",
      content: null,
      isBinary: true,
      size: 0,
      truncated: false
    });
    expect(readSkillFileContent({ content: "x" })).toBeNull();
  });

  it("opens SKILL.md first, else the first file depth-first", () => {
    expect(defaultSkillFile(tree)?.relativePath).toBe("SKILL.md");
    expect(defaultSkillFile(tree.slice(0, 1))?.relativePath).toBe("scripts/run.sh");
    expect(defaultSkillFile([])).toBeNull();
  });
});

describe("skill detail copy", () => {
  it("maps sources, triggers and slash labels like Swift", () => {
    expect(skillSourceChip("project").label).toBe("This project");
    expect(skillSourceChip("builtin").label).toBe("Built-in");
    expect(skillSourceChip("global").label).toBe("Personal · all chats");
    expect(skillSourceChip(undefined).label).toBe("Personal");
    expect(skillTriggerLabel("/deploy")).toBe("Slash command + auto");
    expect(skillTriggerLabel(undefined)).toBe("Auto-detected");
    expect(skillSlashLabel("deploy")).toBe("/deploy");
    expect(skillSlashLabel("/deploy")).toBe("/deploy");
  });

  it("classifies files and formats sizes", () => {
    expect(isMarkdownPath("README.MARKDOWN")).toBe(true);
    expect(skillFileGlyph("scripts/run.sh")).toBe("terminal");
    expect(skillFileGlyph("config.yml")).toBe("brackets-curly");
    expect(skillFileGlyph("blob.bin")).toBe("file");
    expect(formatSkillFileSize(512)).toBe("512 bytes");
    expect(formatSkillFileSize(2_500)).toBe("2.5 KB");
    expect(formatSkillFileSize(42_000_000)).toBe("42 MB");
  });
});
