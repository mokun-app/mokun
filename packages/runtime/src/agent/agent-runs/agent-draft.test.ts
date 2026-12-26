import os from "node:os";

import { describe, expect, it, vi } from "vitest";

import type { ChatCompletionRequest } from "../../provider/openai-provider-types.js";
import { draftAgentFromDescription, parseAgentDraft } from "./agent-draft.js";
import {
  AGENT_DRAFT_RESPONSE_FORMAT,
  buildAgentDraftBrief,
  type AgentDraftCatalog
} from "./agent-draft-brief.js";

const catalog: AgentDraftCatalog = {
  tools: ["workspace_read", "workspace_ls", "web_fetch", "web_search", "workspace_delete"],
  mcpServers: [
    {
      id: "linear",
      tools: ["mcp_linear_list_issues", "mcp_linear_create_issue"]
    }
  ]
};

const valid = {
  title: "Rechnungen sortieren",
  name: "rechnungen",
  description: "Sortiert neue Rechnungen.",
  triggers: [{ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }],
  tools: ["workspace_read", "web_fetch"],
  grants: ["Read(~/Downloads/**)", "mcp__linear__list_issues"],
  notifyMode: "when_result",
  prompt: "Lies jede neue PDF und lege sie ab."
};

function gateway(content: string, finish = "stop") {
  const calls: ChatCompletionRequest[] = [];
  const createChatCompletion = vi.fn(async (request: ChatCompletionRequest) => {
    calls.push(request);
    return {
      id: "x",
      model: "m",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }]
    };
  });
  return { gateway: { createChatCompletion }, calls };
}

describe("parseAgentDraft", () => {
  it("keeps a valid draft whole", () => {
    const out = parseAgentDraft(JSON.stringify(valid), catalog)!;
    expect(out.warnings).toEqual([]);
    expect(out.draft).toMatchObject({
      name: "rechnungen",
      tools: ["workspace_read", "web_fetch"],
      grants: ["Read(~/Downloads/**)", "mcp__linear__list_issues"],
      notifyMode: "when_result",
      triggers: [{ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }]
    });
  });

  it("reads JSON wrapped in prose and treats null / empty keys as absent", () => {
    const reply = `Here you go:\n${JSON.stringify({
      ...valid,
      triggers: [{ kind: "schedule", every: "day", at: "08:00", cron: "", days: null }]
    })}`;
    const out = parseAgentDraft(reply, catalog)!;
    expect(out.warnings).toEqual([]);
    expect(out.draft.triggers).toEqual([{ kind: "schedule", every: "day", at: "08:00" }]);
  });

  it("returns null when there is no JSON object", () => {
    expect(parseAgentDraft("I cannot do that", catalog)).toBeNull();
    expect(parseAgentDraft('["a"]', catalog)).toBeNull();
  });

  it("drops unknown tools and grants for tools or servers the app does not have", () => {
    const out = parseAgentDraft(
      JSON.stringify({
        ...valid,
        tools: ["workspace_read", "teleport", "mcp_ghost_do"],
        grants: ["Read(~/x/**)", "mcp__ghost", "NoSuchTool(x)", "Bash(rm -rf:*)", "Delete(~/x/**)"]
      }),
      catalog
    )!;
    expect(out.draft.tools).toEqual(["workspace_read"]);
    expect(out.draft.grants).toEqual(["Read(~/x/**)"]);
    expect(out.warnings.map((w) => w.code).sort()).toEqual([
      "grant_needs_explicit",
      "grant_needs_explicit",
      "grant_unknown",
      "grant_unknown",
      "tool_unknown",
      "tool_unknown"
    ]);
  });

  it("keeps only scoped rules and warns about the dropped ones", () => {
    const home = os.homedir();
    const broad = [
      "WebFetch",
      "browser",
      "browser(domain:example.com)",
      "Edit(//**)",
      "Read(//**)",
      "Read(**)",
      "Read(~/**)",
      "Read(~/.ssh/**)",
      "Read(//Users/**)",
      `Read(/${home}/**)`,
      "mcp__linear",
      "workspace_read"
    ];
    const scoped = [
      "WebFetch(domain:example.com)",
      "Read(~/Documents/Invoices/**)",
      "Read(out/**)",
      "mcp__linear__list_issues",
      "mcp__linear__create_issue"
    ];
    const out = parseAgentDraft(
      JSON.stringify({ ...valid, grants: [...broad, ...scoped] }),
      catalog
    )!;
    expect(out.draft.grants).toEqual(scoped);
    expect(out.warnings.filter((w) => w.code.startsWith("grant_")).map((w) => w.subject)).toEqual(
      broad
    );
  });

  it("offers the brief a server's tools to name one by one, never a class or the whole server", () => {
    const brief = buildAgentDraftBrief("x", catalog);
    expect(brief).toContain("rule: mcp__linear__<tool>");
    expect(brief).not.toMatch(/read tools|read-only/);
  });

  it("keeps an MCP grant only as a named tool the app lists", () => {
    const out = parseAgentDraft(
      JSON.stringify({
        ...valid,
        grants: ["mcp__linear__create_issue", "mcp__linear__no_such_tool", "mcp__linear"]
      }),
      catalog
    )!;
    expect(out.draft.grants).toEqual(["mcp__linear__create_issue"]);
    expect(out.warnings.map((w) => w.code)).toEqual(["grant_unknown", "grant_needs_explicit"]);
  });

  it("drops a bad trigger and an invalid or reserved name with warnings", () => {
    const out = parseAgentDraft(
      JSON.stringify({
        ...valid,
        name: "explore",
        triggers: [
          { kind: "schedule", every: "fortnight" },
          { kind: "folder", path: "/in" }
        ]
      }),
      catalog
    )!;
    expect(out.draft.name).toBe("");
    expect(out.draft.triggers).toEqual([{ kind: "folder", path: "/in" }]);
    expect(out.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["name_invalid", "trigger_dropped"])
    );
  });

  it("defaults the notify mode from the triggers when the reply has none valid", () => {
    expect(
      parseAgentDraft(JSON.stringify({ ...valid, notifyMode: "loud" }), catalog)!.draft.notifyMode
    ).toBe("when_result");
    expect(
      parseAgentDraft(JSON.stringify({ ...valid, triggers: [], notifyMode: "loud" }), catalog)!
        .draft.notifyMode
    ).toBe("always");
  });
});

describe("draftAgentFromDescription", () => {
  const base = {
    modelId: "m",
    description: "Jeden Morgen meine Rechnungen sortieren",
    catalog
  };

  it("sends one isolated request, with a grammar on a self-hosted stack", async () => {
    const { gateway: gw, calls } = gateway(JSON.stringify(valid));
    const out = await draftAgentFromDescription({
      ...base,
      gateway: gw,
      servingClass: "local_fragile"
    });
    expect(out).toMatchObject({ ok: true, warnings: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.response_format).toBe(AGENT_DRAFT_RESPONSE_FORMAT);
    expect(calls[0]!.messages).toHaveLength(1);
    expect(String(calls[0]!.messages[0]!.content)).toContain("Jeden Morgen meine Rechnungen");
    expect(String(calls[0]!.messages[0]!.content)).toContain("mcp_linear_list_issues");
  });

  it("asks a hosted endpoint in the brief only", async () => {
    const { gateway: gw, calls } = gateway(JSON.stringify(valid));
    await draftAgentFromDescription({ ...base, gateway: gw, servingClass: "hosted" });
    expect(calls[0]!.response_format).toBeUndefined();
  });

  it("reports broken JSON, an in-band tool call, a cut reply, an empty input and a thrown error", async () => {
    const run = (content: string, finish?: string) =>
      draftAgentFromDescription({
        ...base,
        gateway: gateway(content, finish).gateway,
        servingClass: "local_capable"
      });
    expect(await run("{ not json at all")).toMatchObject({ ok: false, reason: "unusable" });
    expect(await run('<tool_call>{"name":"x"}</tool_call>')).toMatchObject({
      ok: false,
      reason: "unusable"
    });
    expect(await run(JSON.stringify(valid), "length")).toMatchObject({ ok: false, reason: "cut" });
    expect(
      await draftAgentFromDescription({
        ...base,
        description: "  ",
        gateway: gateway("").gateway,
        servingClass: "hosted"
      })
    ).toEqual({ ok: false, reason: "empty" });
    const failing = {
      createChatCompletion: vi.fn(async () => {
        throw new Error("connection refused");
      })
    };
    expect(
      await draftAgentFromDescription({ ...base, gateway: failing, servingClass: "hosted" })
    ).toMatchObject({ ok: false, reason: "error", detail: "connection refused" });
  });
});

describe("draft grants and times", () => {
  const grantsOf = (grants: string[]) =>
    parseAgentDraft(JSON.stringify({ ...valid, grants }), catalog)!;

  it("refuses a WebFetch of a bare TLD or a shared suffix, keeps a registrable domain", () => {
    const out = grantsOf([
      "WebFetch(domain:com)",
      "WebFetch(domain:co.uk)",
      "WebFetch(domain:github.io)",
      "WebFetch(domain:docs.example.com)"
    ]);
    expect(out.draft.grants).toEqual(["WebFetch(domain:docs.example.com)"]);
    expect(out.warnings.filter((w) => w.code === "grant_needs_explicit")).toHaveLength(3);
  });

  it("never treats a Windows drive or share as a concrete folder", () => {
    const out = grantsOf([
      "Read(C:/**)",
      "Read(//C:/**)",
      "Read(//C:/Users/**)",
      "Read(//C:/Users/me/Reports/**)"
    ]);
    expect(out.draft.grants).toEqual(["Read(//C:/Users/me/Reports/**)"]);
  });

  it("shows the model the user's clock and drops a once trigger already in the past", () => {
    const now = new Date(2026, 10, 7, 15, 52);
    const brief = buildAgentDraftBrief("Remind me tomorrow", catalog, "de", now);
    expect(brief).toContain("2026-11-07T15:52 (Saturday), time zone ");
    expect(brief).toMatch(/UTC[+-]\d\d:\d\d/);
    const once = (at: string) =>
      parseAgentDraft(
        JSON.stringify({ ...valid, triggers: [{ kind: "schedule", every: "once", at }] }),
        catalog,
        now
      )!;
    expect(once("2026-11-06T09:00").draft.triggers).toEqual([]);
    expect(once("2026-11-06T09:00").warnings).toContainEqual({
      code: "trigger_dropped",
      subject: "once trigger is in the past"
    });
    expect(once("2026-11-08T09:00").draft.triggers).toHaveLength(1);
  });
});
