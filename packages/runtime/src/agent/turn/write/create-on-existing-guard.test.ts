import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { HarnessPolicyEngine } from "../../policy/policy-engine.js";
import type { PolicyGuardSink } from "../../policy/pre-guard-policy.js";
import { applyCreateExistingGuard } from "../../orchestrator/apply-create-existing-guard.js";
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
