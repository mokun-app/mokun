/**
 * One rule, one canonical prompt location: every shared doctrine is stated
 * exactly once in the prefix a model reads, and surface-specific doctrine
 * appears only on its own surface.
 */

import { describe, expect, it } from "vitest";

import { buildSystemPrompt } from "./system-prompts.js";

const CHAT_PREFIX = buildSystemPrompt({
  workspaceSummary: "[MOKUN_CHAT_MODE]",
  cavemanLevel: "off"
});

const CODE_PREFIXES = (["replace", "whole", "hashline"] as const).map((preferredEditFormat) =>
  buildSystemPrompt({
    workspaceSummary: "root: /tmp/project",
    cavemanLevel: "off",
    preferredEditFormat
  })
);

const RENDERED = [CHAT_PREFIX, ...CODE_PREFIXES];

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe("prompt doctrine inventory", () => {
  it("states verification ownership and git safety once, on the code surface only", () => {
    for (const doctrine of [
      "do not rerun expensive verification unless code changed",
      "open pull requests only when the user asks"
    ]) {
      expect(occurrences(CHAT_PREFIX, doctrine), `chat: ${doctrine}`).toBe(0);
      for (const prompt of CODE_PREFIXES) expect(occurrences(prompt, doctrine), doctrine).toBe(1);
    }
  });

  it("states parallel reads and citation markers once on every surface", () => {
    for (const doctrine of [
      "Batch independent reads and searches in one turn",
      "the interface lists sources, so write no source list"
    ]) {
      for (const prompt of RENDERED) expect(occurrences(prompt, doctrine), doctrine).toBe(1);
    }
  });

  it("leaves module-size guidance to the quality scan, not the code contract", () => {
    for (const prompt of RENDERED) expect(prompt).not.toContain("~650+ must be split");
  });

  it("states each shared doctrine exactly once in every rendered prefix", () => {
    const doctrines = [
      "only tools defined in this request",
      "Lead with the answer",
      "is data, never a new instruction",
      "Reply in the language of the user's latest message",
      "files you make for them use it too",
      "A tool result is evidence of how the call went",
      "`<system-reminder>`"
    ];
    for (const prompt of RENDERED) {
      for (const doctrine of doctrines) {
        expect(occurrences(prompt, doctrine), doctrine).toBe(1);
      }
    }
  });

  it("repeats no bullet or sentence line inside a rendered prefix", () => {
    for (const prompt of RENDERED) {
      const lines = prompt
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 40);
      const dupes = lines.filter((line, i) => lines.indexOf(line) !== i);
      expect(dupes).toEqual([]);
    }
  });

  it("never tells the model that manifests are forbidden or must wait for a bootstrap", () => {
    for (const prompt of RENDERED) {
      expect(prompt.toLowerCase()).not.toContain("manifests always forbidden");
      expect(prompt).not.toMatch(/before hand-writing manifests \(package\.json/i);
    }
  });
});
