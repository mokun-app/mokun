import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { HarnessPolicyEngine } from "./policy-engine.js";
import {
  applyCreateExistingGuard,
  applyPolicyGuard,
  resolveGuardPolicyAction,
  type PolicyGuardSink
} from "./pre-guard-policy.js";
import {
  buildExploreRecoveryMode,
  buildModifiedReadRecoveryMode,
  refusalFromMode,
  renderSteerNote
} from "../orchestrator/recovery-mode.js";
import { makeTempDir } from "@mokun/core/test-support";

function makeCreateCall(id: string, filePath: string) {
  return {
    id,
    type: "function" as const,
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path: filePath, content: "overwrite" })
    }
  };
}

function makeSink(): PolicyGuardSink & {
  toolMessages: string[];
  decisions: unknown[];
} {
  const toolMessages: string[] = [];
  const decisions: unknown[] = [];
  return {
    toolMessages,
    decisions,
    addToolMessage: (_id, content) => {
      toolMessages.push(content);
    },
    addSystemMessage: () => undefined,
    emitToolCall: () => undefined,
    emitToolResult: () => undefined,
    recordGuardDecision: (_tc, decision) => {
      decisions.push(decision);
    }
  };
}

describe("applyCreateExistingGuard", () => {
  it("blocks an empty create over a real file under enforce", async () => {
    const root = await makeTempDir("mokun-create-existing-en-");
    const rel = "readme.md";
    await writeFile(path.join(root, rel), `${"# heading\n".repeat(2000)}`, "utf8");
    const sink = makeSink();
    const blocked = await applyCreateExistingGuard({
      workspaceRoot: root,
      toolCall: makeCreateCall("c2", rel),
      relativePath: rel,
      sink,
      policyEngine: new HarnessPolicyEngine(),
      newContentChars: 0
    });
    expect(blocked).toBe(true);
    expect(sink.toolMessages.join("\n")).toContain("workspace_create_existing");
  });

  it("keeps a small user component protected from an empty create", async () => {
    const root = await makeTempDir("mokun-create-small-page-");
    const rel = "app/page.tsx";
    await mkdir(path.join(root, "app"), { recursive: true });
    await writeFile(
      path.join(root, rel),
      '"use client";\nexport default function Page() { return <main>Mine</main>; }\n',
      "utf8"
    );
    const sink = makeSink();
    const blocked = await applyCreateExistingGuard({
      workspaceRoot: root,
      toolCall: makeCreateCall("c5", rel),
      relativePath: rel,
      sink,
      policyEngine: new HarnessPolicyEngine(),
      newContentChars: 0
    });
    expect(blocked).toBe(true);
  });

  it("lets an empty create pass over an empty file and a bootstrap stub", async () => {
    const root = await makeTempDir("mokun-create-disposable-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(path.join(root, "empty.ts"), "", "utf8");
    await writeFile(
      path.join(root, "js/main.js"),
      'const root = document.getElementById("app");\nif (root) root.textContent = "App ready";\n',
      "utf8"
    );
    for (const rel of ["empty.ts", "js/main.js"]) {
      const blocked = await applyCreateExistingGuard({
        workspaceRoot: root,
        toolCall: makeCreateCall(`d-${rel}`, rel),
        relativePath: rel,
        sink: makeSink(),
        policyEngine: new HarnessPolicyEngine(),
        newContentChars: 0
      });
      expect(blocked).toBe(false);
    }
  });

  it("lets a create overwrite an existing file instead of blocking", async () => {
    const root = await makeTempDir("mokun-create-upgrade-");
    const rel = "schema.prisma";
    await writeFile(path.join(root, rel), "model User { id String @id }\n", "utf8");
    const sink = makeSink();
    const blocked = await applyCreateExistingGuard({
      workspaceRoot: root,
      toolCall: makeCreateCall("c3", rel),
      relativePath: rel,
      sink,
      policyEngine: new HarnessPolicyEngine()
    });
    expect(blocked).toBe(false);
    expect(sink.toolMessages).toHaveLength(0);
  });

  it("lets a large create overwrite a large existing file", async () => {
    const root = await makeTempDir("mokun-create-large-");
    const rel = "page.html";
    await writeFile(path.join(root, rel), `${"<p>row</p>\n".repeat(3000)}`, "utf8");
    const sink = makeSink();
    const blocked = await applyCreateExistingGuard({
      workspaceRoot: root,
      toolCall: makeCreateCall("c4", rel),
      relativePath: rel,
      sink,
      policyEngine: new HarnessPolicyEngine(),
      newContentChars: 90_000
    });
    expect(blocked).toBe(false);
    expect(sink.toolMessages).toHaveLength(0);
  });
});

describe("resolveGuardPolicyAction", () => {
  it("never treats await_authorization as allow", () => {
    expect(
      resolveGuardPolicyAction({
        verdict: { kind: "await_authorization", request: { reason: "need approval" } },
        guardId: "permission_gate"
      })
    ).toBe("await_authorization");
  });

  it("blocks universal deny, including a missing verdict", () => {
    expect(
      resolveGuardPolicyAction({
        verdict: { kind: "deny", reason: "path escape" },
        guardId: "path_boundary"
      })
    ).toBe("block");
    expect(resolveGuardPolicyAction({ verdict: null, guardId: "path_boundary" })).toBe("block");
  });

  it("fails closed for universal recoverable security guards", () => {
    expect(
      resolveGuardPolicyAction({
        verdict: { kind: "steer", note: "one sticky exit-lane attempt" },
        guardId: "untrusted_content_in_high_risk_action"
      })
    ).toBe("block");
    expect(
      resolveGuardPolicyAction({
        verdict: null,
        guardId: "untrusted_content_in_high_risk_action"
      })
    ).toBe("block");
  });

  it("steers a steer verdict of a soft guard", () => {
    expect(
      resolveGuardPolicyAction({
        verdict: { kind: "steer", note: "prefer writes" },
        guardId: "explore_budget"
      })
    ).toBe("steer");
  });

  it("missing engine does not hard-block soft guards", () => {
    expect(resolveGuardPolicyAction({ verdict: null, guardId: "explore_budget" })).toBe("allow");
    expect(resolveGuardPolicyAction({ verdict: null, guardId: "permission_gate" })).toBe(
      "await_authorization"
    );
  });
});

describe("applyPolicyGuard", () => {
  function toolCall() {
    return {
      id: "t1",
      type: "function" as const,
      function: { name: "workspace_create", arguments: "{}" }
    };
  }

  it("permission_gate defers", () => {
    const sink = makeSink();
    const blocked = applyPolicyGuard({
      sink,
      toolCall: toolCall(),
      refusal: { code: "permission_gate", body: "need approval" },
      policyEngine: new HarnessPolicyEngine(),
      meta: { guardId: "permission_gate", subject: "shell_exec" }
    });
    expect(blocked).toBe(true);
    expect(sink.toolMessages.join("\n")).toContain("need approval");
  });

  it("path_boundary stays denied without a policy engine", () => {
    const sink = makeSink();
    const blocked = applyPolicyGuard({
      sink,
      toolCall: toolCall(),
      refusal: { code: "path_boundary", body: "path escape" },
      meta: { guardId: "path_boundary", subject: "../etc/passwd" }
    });
    expect(blocked).toBe(true);
    expect(sink.toolMessages.join("\n")).toContain("path escape");
  });

  it("untrusted content stays blocked without a policy engine", () => {
    const sink = makeSink();
    const blocked = applyPolicyGuard({
      sink,
      toolCall: toolCall(),
      refusal: { code: "untrusted_external_instruction", body: "untrusted external instruction" },
      meta: { guardId: "untrusted_content_in_high_risk_action", subject: "shell-command" }
    });
    expect(blocked).toBe(true);
    expect(sink.toolMessages.join("\n")).toContain("untrusted external instruction");
  });

  it("steer never attaches the block-authored message (N2)", () => {
    const notes: string[] = [];
    const sink = makeSink();
    sink.addSteerNote = (_id, note) => {
      notes.push(note);
    };
    const blocked = applyPolicyGuard({
      sink,
      toolCall: toolCall(),
      refusal: {
        code: "edit_recovery",
        body: "Precision edit `workspace_replace` is disabled for `index.html` after repeated failures. Refusing to retry."
      },
      policyEngine: new HarnessPolicyEngine(),
      meta: {
        guardId: "modified_read_loop",
        subject: "index.html",
        remedy: {
          description: "rewrite via workspace_create (overwrite is allowed)",
          verifiable: () => true
        }
      }
    });
    expect(blocked).toBe(false);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("[STEER] This call ran.");
    expect(notes[0]).toContain("rewrite via workspace_create (overwrite is allowed)");
    expect(notes[0]).not.toContain("[BLOCKED:");
    expect(notes[0]?.toLowerCase()).not.toMatch(/\b(?:disabled|refusing|blocked)\b/);
  });

  it("steer-tier guard builders render truthful copy across the shared plane (H10)", () => {
    const modifiedRead = buildModifiedReadRecoveryMode(["src/app.ts"], "replace");
    const explore = buildExploreRecoveryMode(6);
    const fixtures = [
      {
        guardId: "modified_read_loop",
        toolName: "workspace_read",
        refusal: refusalFromMode(modifiedRead)
      },
      {
        guardId: "explore_budget",
        toolName: "workspace_search",
        refusal: refusalFromMode(explore)
      }
    ];

    for (const fixture of fixtures) {
      const note = renderSteerNote({
        toolName: fixture.toolName,
        ...(fixture.refusal.steer ? { steer: fixture.refusal.steer } : {}),
        remedyDescription: "call the prescribed next tool"
      });
      expect(note, fixture.guardId).toContain("[STEER] This call ran.");
      expect(note, fixture.guardId).not.toMatch(
        /\[BLOCKED\]|\b(?:blocked|refused|refusing|disabled|not run)\b/i
      );
    }
  });
});
