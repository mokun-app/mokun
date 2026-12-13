import { describe, expect, it } from "vitest";

import { shouldInjectResearchModeTail } from "./phases/assemble-request-context-budget.js";
import { buildSystemPrompt } from "../prompts/system-prompts.js";

describe("assemble request coherence", () => {
  it("suppresses [RESEARCH MODE] when latest submit is implementation class", () => {
    expect(
      shouldInjectResearchModeTail({
        researchOnlyTurn: true,
        actClass: "greenfield_build"
      })
    ).toBe(false);
    expect(
      shouldInjectResearchModeTail({
        researchOnlyTurn: true,
        actClass: "until_done"
      })
    ).toBe(false);
    expect(
      shouldInjectResearchModeTail({
        researchOnlyTurn: true,
        actClass: "bounded_act"
      })
    ).toBe(false);
  });

  it("keeps research chrome for pure research submits", () => {
    expect(
      shouldInjectResearchModeTail({
        researchOnlyTurn: true,
        actClass: "ask"
      })
    ).toBe(true);
  });

  it("does not inject research chrome when latch is off", () => {
    expect(
      shouldInjectResearchModeTail({
        researchOnlyTurn: false,
        actClass: "ask"
      })
    ).toBe(false);
  });

  it("keeps verify ownership explicit while allowing distinct targeted checks", () => {
    const prefix = buildSystemPrompt({ workspaceSummary: "", cavemanLevel: "off" });
    expect(prefix).toContain("[AUTO VERIFY]");
    expect(prefix).toContain("do not rerun expensive verification unless code changed");
    expect(prefix).not.toContain("do not call verify tools yourself");
  });
});

describe("research tail vocabulary", () => {
  it("names only the web tools offered on this request", async () => {
    const { formatResearchModeTail } = await import("./phases/assemble-request-context-budget.js");
    const code = formatResearchModeTail(new Set(["web_search", "web_fetch", "workspace_read"]));
    expect(code).toContain("web_search / web_fetch");
    expect(code).toContain('web_fetch mode "collect"');
    expect(code).not.toContain("web_collect");
    const chat = formatResearchModeTail(new Set(["web_search", "web_fetch", "web_collect"]));
    expect(chat).toContain("web_search / web_fetch / web_collect");
    expect(formatResearchModeTail(new Set())).not.toMatch(/web_/);
  });
});
