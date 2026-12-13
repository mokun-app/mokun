import { describe, expect, it } from "vitest";

import { buildSurfaceContractSections, buildSurfaceRole } from "./mode-reminder.js";
import { buildSystemPrompt } from "./system-prompts.js";

const CHAT_SUMMARY = "[MOKUN_CHAT_MODE]\nProject: test";
const CODE_SUMMARY = "root: /tmp/project\nproject: code";

describe("surface contract (one mode per surface, in the prefix)", () => {
  it("puts the surface contract in the system prompt, not a history reminder", () => {
    const chat = buildSystemPrompt({
      workspaceSummary: CHAT_SUMMARY,
      cavemanLevel: "off"
    });
    const code = buildSystemPrompt({
      workspaceSummary: CODE_SUMMARY,
      cavemanLevel: "off"
    });
    for (const prompt of [chat, code]) {
      expect(prompt).toContain("HOW YOU WORK");
      expect(prompt).not.toContain("[AGENT MODE");
      expect(prompt).not.toContain("arrive as an [AGENT MODE] reminder");
    }
    expect(chat.startsWith(buildSurfaceRole(true))).toBe(true);
    expect(code.startsWith(buildSurfaceRole(false))).toBe(true);
  });

  it("gives chat a chat contract with no coding-agent doctrine or product recipes", () => {
    const [contract] = buildSurfaceContractSections({ isChatSurface: true });
    expect(contract).toContain("Choose the output");
    expect(contract).toContain("Research");
    expect(contract).toContain("empty recall means nothing was saved");
    for (const phrase of [
      "per-turn artifact pack",
      "[AUTO VERIFY]",
      "FILE EDITING",
      "workspace_",
      "git",
      "Phosphor",
      "pandas",
      "headerFill",
      "agent-mode picker",
      "TUI"
    ]) {
      expect(contract, phrase).not.toContain(phrase);
    }
  });

  it("gives code the execution contract, git safety and the profile edit strategy", () => {
    const sections = buildSurfaceContractSections({
      isChatSurface: false,
      preferredEditFormat: "replace"
    });
    const code = sections.join("\n");
    expect(code).toContain("relative to the WORKSPACE `root:`");
    expect(code).toContain("[AUTO VERIFY]");
    expect(code).toContain("Do not stop to ask about ordinary next steps");
    expect(code).toContain(
      "Commit, push, create branches, or open pull requests only when the user asks"
    );
    expect(code).toContain("Never special-case tests");
    expect(code).toContain("`workspace_navigate`");
    expect(code).toContain("FILE EDITING (search/replace strategy)");
    // Sub-agent guidance rides on the opt-in tool, never on the prefix.
    expect(code).not.toContain("spawn_subagent");
  });

  it("keeps the code prefix identical across projects, so a new project starts on a warm cache", () => {
    const prefixFor = (root: string) =>
      buildSystemPrompt({
        workspaceSummary: `root: ${root}\nproject: demo`,
        cavemanLevel: "off",
        omitWorkspaceSuffix: true
      });
    expect(prefixFor("/work/alpha")).toBe(prefixFor("/work/beta"));
    expect(prefixFor("/work/alpha")).not.toContain("/work/alpha");
  });

  it("does not embed vanilla-web product doctrine in the code contract", () => {
    const code = buildSurfaceContractSections({ isChatSurface: false }).join("\n");
    for (const phrase of [
      "HTML toys",
      "js/main.js",
      "runnable-core",
      "particle sims",
      "game-loop",
      "greenfield vanilla web",
      "games/canvas",
      "god files"
    ]) {
      expect(code, phrase).not.toContain(phrase);
    }
  });
});
