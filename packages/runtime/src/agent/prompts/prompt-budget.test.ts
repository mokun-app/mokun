import { describe, expect, it } from "vitest";

import { countTokens } from "../../utils/tokenizer.js";
import { communicationSection } from "./sections/communication.js";
import { judgmentSection } from "./sections/judgment.js";
import { getSharedToolUseSection } from "./sections/tool-use.js";
import { buildSystemPrompt } from "./system-prompts.js";

const CHAT = { workspaceSummary: "[MOKUN_CHAT_MODE]", cwd: "/tmp", cavemanLevel: "off" as const };
const CODE = {
  workspaceSummary: "root: /tmp/project",
  cwd: "/tmp/project",
  cavemanLevel: "off" as const
};

describe("prompt budgets", () => {
  // o200k, 2026-10-02: judgment 409, communication 288, tool use 236.
  it("keeps the shared constitution compact", () => {
    const shared = countTokens(
      [judgmentSection(), communicationSection(), getSharedToolUseSection()].join("\n")
    );
    expect(shared).toBeGreaterThanOrEqual(700);
    expect(shared).toBeLessThanOrEqual(1_150);
  });

  // o200k, 2026-10-02: chat 1,357 (was 1,220 prefix + 85 history reminder).
  it("keeps the chat prefix compact without artifact recipes", () => {
    const chat = buildSystemPrompt({ ...CHAT, omitWorkspaceSuffix: true });
    expect(countTokens(chat)).toBeLessThan(1_600);
    expect(chat).not.toContain("HTML artifact defaults");
    expect(chat).not.toContain("Building a visual or HTML artifact?");
  });

  // o200k, 2026-10-02: code 2,166 replace / 1,895 whole / 1,965 hashline
  // (was 1,983 prefix + 453 history reminder). 2026-10-09: 2,406 / 2,083 /
  // 2,218 — the reply-language rule now also covers files the model writes.
  // 2026-10-23: 2,488 / 2,168 / 2,300 — diagram-width guidance (+48).
  it("keeps the code prefix lean for every edit profile", () => {
    for (const preferredEditFormat of ["replace", "whole", "hashline"] as const) {
      const prompt = buildSystemPrompt({ ...CODE, preferredEditFormat, omitWorkspaceSuffix: true });
      expect(countTokens(prompt), preferredEditFormat).toBeLessThan(2_500);
      expect(prompt).toContain("pwd && echo shell-ok");
      expect(prompt).toContain("never use `~` or `$HOME`");
      expect(prompt).not.toContain("script src");
      expect(prompt).not.toContain("Agentic coding QA loop");
      expect(prompt).not.toContain("Interactive web performance");
    }
  });

  it("is byte-stable for the same session inputs", () => {
    expect(buildSystemPrompt({ ...CODE })).toBe(buildSystemPrompt({ ...CODE }));
    expect(buildSystemPrompt({ ...CHAT })).toBe(buildSystemPrompt({ ...CHAT }));
  });
});
