import { describe, expect, it } from "vitest";

import {
  defaultSetupSelection,
  readActionError,
  readMokunPlugins,
  readPluginPreview,
  readSecretFindings,
  readSetupCandidates,
  readSetupPreview,
  setupImportSummary,
  undecidedFindings
} from "./setup-share.js";

describe("setup-share wire readers", () => {
  it("reads candidates and ticks everything but hooks", () => {
    const candidates = readSetupCandidates({
      success: true,
      skills: [{ id: "pdf", name: "PDF", description: "Reads PDFs" }, { name: "no-id" }],
      commands: [{ name: "review" }],
      agents: [{ name: "triage" }],
      mcpServers: [{ name: "docs", transport: "streamable-http", url: "https://mcp.example.com" }],
      hooks: { commandCount: 2 }
    });
    expect(candidates.skills).toEqual([{ id: "pdf", name: "PDF", description: "Reads PDFs" }]);
    expect(candidates.mcpServers).toEqual([{ name: "docs", detail: "https://mcp.example.com" }]);
    expect(candidates.hookCommandCount).toBe(2);
    expect(defaultSetupSelection(candidates)).toEqual({
      skills: ["pdf"],
      commands: ["review"],
      agents: ["triage"],
      mcpServers: ["docs"],
      hooks: false
    });
  });

  it("asks only about findings that are not blocked and not decided", () => {
    const findings = readSecretFindings({
      status: "needs_decisions",
      findings: [
        {
          id: "skill:a#run.sh",
          itemName: "a",
          kind: "skill",
          location: "run.sh",
          blocked: false,
          message: "m"
        },
        {
          id: "mcp:gh#env.TOKEN",
          itemName: "gh",
          kind: "mcp",
          location: "env.TOKEN",
          blocked: true,
          message: "m"
        }
      ]
    });
    expect(undecidedFindings(findings, {}).map((f) => f.id)).toEqual(["skill:a#run.sh"]);
    expect(undecidedFindings(findings, { "skill:a#run.sh": "exclude" })).toEqual([]);
  });

  it("reads the import preview and summarizes the import", () => {
    const preview = readSetupPreview({
      success: true,
      preview: {
        digest: "d1",
        name: "Team",
        items: [
          {
            id: "command:review",
            kind: "command",
            name: "review",
            status: "conflict",
            warnings: ["w"]
          }
        ]
      },
      importGrantId: "g"
    });
    expect(preview?.items[0]).toMatchObject({ status: "conflict", warnings: ["w"] });
    expect(readSetupPreview({ success: false, error: "bad" })).toBeNull();
    expect(setupImportSummary({ installed: [{}, {}], unchanged: ["x"], errors: [] })).toEqual({
      ok: true,
      message: "Imported 2 item(s), 1 already present"
    });
    expect(setupImportSummary({ installed: [], errors: [{ id: "a", error: "boom" }] }).ok).toBe(
      false
    );
  });

  it("reads plugin previews and installs with their source line", () => {
    const source = {
      owner: "acme",
      repo: "kit",
      ref: "main",
      dir: "plugins/kit",
      commit: "abcdef1234"
    };
    const preview = readPluginPreview({
      success: true,
      preview: {
        name: "kit",
        digest: "d",
        source,
        components: [{ kind: "skill", name: "lint" }],
        warnings: [{ code: "hooks_need_approval", message: "Approve hooks" }],
        existing: { unchanged: true, sameSource: true }
      }
    });
    expect(preview).toMatchObject({
      sourceLine: "acme/kit/plugins/kit @ abcdef1",
      warnings: ["Approve hooks"],
      alreadyInstalled: true
    });
    expect(readMokunPlugins({ plugins: [{ name: "kit", source, active: false }] })).toEqual([
      { name: "kit", sourceLine: "acme/kit/plugins/kit @ abcdef1", active: false }
    ]);
    expect(readActionError({ success: false, error: "nope" }, "x")).toBe("nope");
    expect(readActionError({ plugins: [] }, "x")).toBeNull();
  });
});
