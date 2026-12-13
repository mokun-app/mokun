import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readSkillMetadata } from "./skill-metadata.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function metaFor(frontmatter: string) {
  const dir = path.join(makeTempDirSync("mokun-skill-meta-"), "demo");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "SKILL.md");
  writeFileSync(file, `---\nname: demo\ndescription: d\n${frontmatter}---\nbody\n`);
  return readSkillMetadata(file);
}

describe("readSkillMetadata model invocation", () => {
  it("is model-invocable by default", () => {
    expect(metaFor("")?.modelInvocable).toBe(true);
  });

  it("honours Claude disable-model-invocation", () => {
    expect(metaFor("disable-model-invocation: true\n")?.modelInvocable).toBe(false);
  });

  it("honours Codex allow_implicit_invocation: false, flat or under policy", () => {
    expect(metaFor("allow_implicit_invocation: false\n")?.modelInvocable).toBe(false);
    expect(metaFor("policy:\n  allow_implicit_invocation: false\n")?.modelInvocable).toBe(false);
    expect(metaFor("allow_implicit_invocation: true\n")?.modelInvocable).toBe(true);
  });

  it("lets either flag veto", () => {
    expect(
      metaFor("disable-model-invocation: true\nallow_implicit_invocation: true\n")?.modelInvocable
    ).toBe(false);
  });
});

describe("readSkillMetadata disallowed-tools", () => {
  it("fails closed on an unterminated flow list", () => {
    expect(metaFor("disallowed-tools: [Bash, Write\n")?.disallowedTools).toEqual(["Bash", "Write"]);
  });
});

describe("readSkillMetadata output declarations", () => {
  it("is neutral without intermediate_files / denied_outputs", () => {
    const meta = metaFor("");
    expect(meta?.intermediateFiles).toBeUndefined();
    expect(meta?.deniedOutputs).toBeUndefined();
  });

  it("reads declared globs and denied kinds, flow list or scalar", () => {
    const meta = metaFor("intermediate_files: [build-*, '*.preview-*']\ndenied_outputs: HTML\n");
    expect(meta?.intermediateFiles).toEqual(["build-*", "*.preview-*"]);
    expect(meta?.deniedOutputs).toEqual(["html"]);
  });

  it("ignores invalid values", () => {
    const meta = metaFor("intermediate_files: ''\ndenied_outputs: [pdf, 3]\n");
    expect(meta?.intermediateFiles).toBeUndefined();
    expect(meta?.deniedOutputs).toBeUndefined();
  });
});

describe("readSkillMetadata project links", () => {
  const skillText = "---\nname: linked\ndescription: d\n---\nbody\n";
  const originalHome = process.env.HOME;
  afterEach(() => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    vi.restoreAllMocks();
  });

  function projectSkillLinkedTo(target: string, file = "SKILL.md") {
    const workspace = makeTempDirSync("mokun-skill-ws-");
    mkdirSync(path.join(workspace, ".claude", "skills"), { recursive: true });
    symlinkSync(target, path.join(workspace, ".claude", "skills", "linked"));
    return readSkillMetadata(path.join(workspace, ".claude", "skills", "linked", file), {
      source: "project",
      workspaceRoot: workspace
    });
  }

  it("loads a project skill linked into the user's skill install dir", () => {
    const home = makeTempDirSync("mokun-skill-home-");
    process.env.HOME = home;
    const target = path.join(home, ".agents", "skills", "linked");
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(target, "SKILL.md"), skillText);
    expect(projectSkillLinkedTo(target)?.name).toBe("linked");
  });

  it("refuses a link to any other folder and says so once", () => {
    process.env.HOME = makeTempDirSync("mokun-skill-home-");
    const outside = makeTempDirSync("mokun-skill-outside-");
    writeFileSync(path.join(outside, "SKILL.md"), skillText);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(projectSkillLinkedTo(outside)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not loaded"));
  });

  it("refuses a link to a credential file inside an install dir", () => {
    const home = makeTempDirSync("mokun-skill-home-");
    process.env.HOME = home;
    const target = path.join(home, ".agents", "skills", "linked");
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(target, ".env"), skillText);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(projectSkillLinkedTo(target, ".env")).toBeNull();
  });
});
