import { describe, expect, it } from "vitest";

import {
  deriveSkillIdentity,
  normalizeSkillDirName,
  normalizeSkillIdSegment
} from "./skill-identity.js";

describe("deriveSkillIdentity", () => {
  it("uses the normalized directory name as id and keeps the display name", () => {
    const identity = deriveSkillIdentity({
      frontmatterId: undefined,
      frontmatterName: "Hook Development",
      skillDir: "/x/.claude/skills/hook-development"
    });
    expect(identity).toEqual({
      id: "hook-development",
      name: "Hook Development",
      legacyIds: ["hook development"]
    });
  });

  it("prefers an explicit frontmatter id", () => {
    const identity = deriveSkillIdentity({
      frontmatterId: "Deck",
      frontmatterName: "Deck Builder",
      skillDir: "/s/whatever"
    });
    expect(identity.id).toBe("deck");
    expect(identity.legacyIds).toBeUndefined();
  });

  it("normalizes directory names the way the installer does", () => {
    expect(
      deriveSkillIdentity({
        frontmatterId: undefined,
        frontmatterName: undefined,
        skillDir: "/s/My Skill!"
      }).id
    ).toBe("my-skill");
  });

  it("namespaces plugin skills as <plugin>:<skill>", () => {
    const identity = deriveSkillIdentity({
      frontmatterId: undefined,
      frontmatterName: "writing rules",
      skillDir: "/cache/mp/hookify/1.0/skills/writing-rules",
      pluginName: "hookify"
    });
    expect(identity.id).toBe("hookify:writing-rules");
    expect(identity.legacyIds).toEqual(["writing rules"]);
  });
});

describe("explicit frontmatter ids", () => {
  const derive = (frontmatterId: unknown, pluginName?: string) =>
    deriveSkillIdentity({
      frontmatterId,
      frontmatterName: "Tool",
      skillDir: "/s/tool-dir",
      ...(pluginName ? { pluginName } : {})
    });

  it.each([
    ["..", "tool-dir"],
    [".", "tool-dir"],
    ["../../etc", "etc"],
    ["My Tool", "my-tool"],
    ["  Spaced  Id ", "spaced-id"],
    ["!!!", "tool-dir"]
  ])("%j normalizes to %j", (raw, expected) => {
    expect(derive(raw).id).toBe(expected);
  });

  it("keeps the lowercased raw id as a legacy alias", () => {
    expect(derive("My Tool").legacyIds).toEqual(["my tool"]);
    expect(derive("..").legacyIds).toEqual([".."]);
  });

  it("namespaces normalized explicit ids under the plugin", () => {
    expect(derive("My Tool", "Hook Kit").id).toBe("hook-kit:my-tool");
  });

  it("never derives a dots-only id from a directory name", () => {
    expect(normalizeSkillIdSegment("..")).toMatch(/^skill-[0-9a-f]{8}$/);
    expect(normalizeSkillIdSegment("日本語")).toMatch(/^skill-[0-9a-f]{8}$/);
  });

  it("strips a dash left by the 64-char slice", () => {
    expect(normalizeSkillDirName(`${"a".repeat(63)}-b`)).toBe("a".repeat(63));
  });
});

describe("non-ASCII and separator-only names", () => {
  const dirId = (dir: string, pluginName?: string) =>
    deriveSkillIdentity({
      frontmatterId: undefined,
      frontmatterName: undefined,
      skillDir: `/s/${dir}`,
      ...(pluginName ? { pluginName } : {})
    });

  it("keeps ASCII ids byte-identical (backward compat)", () => {
    expect(normalizeSkillIdSegment("My Skill!")).toBe("my-skill");
    expect(normalizeSkillIdSegment("last30days")).toBe("last30days");
  });

  it("never collapses distinct non-ASCII names onto one id", () => {
    const ids = ["日本", "中文", "ü__ö", "ü", "ö"].map((d) => dirId(d).id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it("is deterministic and NFC-stable (macOS NFD file names)", () => {
    expect(normalizeSkillIdSegment("über")).toBe(normalizeSkillIdSegment("über".normalize("NFD")));
    expect(normalizeSkillIdSegment("café")).toMatch(/^cafe-[0-9a-f]{8}$/);
  });

  it("a directory containing ':' never yields a plugin-looking id", () => {
    const id = dirId("技:能").id;
    expect(id).not.toContain(":");
    expect(dirId("a:b").id).toBe("a-b");
  });

  it("standalone `ü__ö` and plugin `ü:ö` get distinct ids", () => {
    expect(dirId("ü__ö").id).not.toBe(dirId("ö", "ü").id);
    expect(dirId("ö", "ü").id.split(":")).toHaveLength(2);
  });

  it("keeps the pre-hash spelling as a legacy alias for persisted settings", () => {
    expect(dirId("日本").legacyIds).toContain("日本");
    expect(dirId("café").legacyIds).toContain("caf");
  });

  it("hashes a non-ASCII explicit id instead of dropping it", () => {
    const identity = deriveSkillIdentity({
      frontmatterId: "日本",
      frontmatterName: "Nihon",
      skillDir: "/s/dir"
    });
    expect(identity.id).toMatch(/^skill-[0-9a-f]{8}$/);
  });

  it("qualifies a plugin by marketplace and keeps the short id as legacy alias", () => {
    const identity = deriveSkillIdentity({
      frontmatterId: undefined,
      frontmatterName: undefined,
      skillDir: "/c/review",
      pluginName: "p",
      pluginMarketplace: "Acme Market"
    });
    expect(identity.id).toBe("p@acme-market:review");
    expect(identity.legacyIds).toContain("p:review");
  });
});

describe("normalizeSkillDirName for names without Latin letters", () => {
  it("returns a stable hash-suffixed directory instead of throwing", () => {
    for (const name of ["日本語の手順", "Мой навык", "مهارة", "!!!"]) {
      const dir = normalizeSkillDirName(name);
      expect(dir).toMatch(/^[a-z0-9-]+$/);
      expect(dir).toMatch(/-[0-9a-f]{8}$/);
      expect(normalizeSkillDirName(name)).toBe(dir);
    }
    expect(normalizeSkillDirName("日本語")).not.toBe(normalizeSkillDirName("中文名"));
    expect(normalizeSkillDirName("My Skill!")).toBe("my-skill");
  });
});
