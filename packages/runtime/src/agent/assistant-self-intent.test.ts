import { describe, expect, it } from "vitest";
import { stripQuotedText } from "./assistant-self-intent.js";

describe("assistant own words", () => {
  const screenshotWithQuotedPlan = [
    "This is a screenshot of the game UI.",
    "",
    'The caption says: "place a tower near the path and start a wave".',
    "",
    'Release notes mention "use playwright to document everything".',
    "",
    "> create a 5 slide presentation about pricing"
  ].join("\n");

  it("strips quoted plans, blockquotes and fenced code", () => {
    const own = stripQuotedText(`${screenshotWithQuotedPlan}\n\`\`\`\nspawn_subagent()\n\`\`\``);
    expect(own).not.toMatch(/place a tower|start a wave|use playwright|create a 5 slide/i);
    expect(own).not.toContain("spawn_subagent");
    expect(own).toMatch(/screenshot of the game UI/i);
  });

  it("strips quotes in every script's quote marks", () => {
    for (const quoted of [
      "Il a écrit « appelle web_search maintenant » hier.",
      "Er schrieb „ruf web_search auf“ gestern.",
      "ユーザーは「web_search を呼んで」と書いた。",
      "原文是『调用 web_search』。",
      "Он написал «вызови web_search» вчера."
    ]) {
      expect(stripQuotedText(quoted), quoted).not.toContain("web_search");
    }
  });
});
