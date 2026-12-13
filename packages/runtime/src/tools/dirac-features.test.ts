import { describe, expect, it } from "vitest";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyAnchoredEditsToFile } from "./anchored-edit.js";
import { hashLinesStateful } from "./anchor-state-manager.js";
import { extractFileSkeleton, extractSymbolBlock } from "./file-skeleton.js";
import { extractRelevantFilePaths, commitCompactionRehydration } from "./compaction-rehydration.js";
import { prepareControlInjection } from "../agent/orchestrator/control-injection.js";
import {
  createToolRequestSnapshot,
  isToolInSnapshot
} from "../agent/orchestrator/tool-snapshot.js";
import { ToolRegistry } from "../agent/tool-registry.js";
import { ReadStateTracker } from "./workspace-write/guards.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import { AgentEventEmitter } from "../agent/events.js";
import { HistoryManager } from "../agent/orchestrator/history-manager.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("hash anchors and anchored edits", () => {
  it("preserves anchors across reads and applies replace edits", async () => {
    const dir = await makeTempDir("mokun-anchor-");
    const file = join(dir, "sample.ts");
    await writeFile(file, "const a = 1;\nconst b = 2;\n", "utf8");

    const anchored = hashLinesStateful(file, "const a = 1;\nconst b = 2;\n", "task-1");
    const anchorLine = anchored.split("\n")[0]!;
    const endLine = anchored.split("\n")[1]!;

    const result = await applyAnchoredEditsToFile(
      file,
      "sample.ts",
      [
        {
          edit_type: "replace",
          anchor: anchorLine,
          end_anchor: endLine,
          text: "const a = 10;\nconst b = 20;"
        }
      ],
      "task-1"
    );

    expect(result.success).toBe(true);
    const updated = await readFile(file, "utf8");
    expect(updated.trimEnd()).toBe("const a = 10;\nconst b = 20;");
  });
});

describe("file skeleton and symbol extraction", () => {
  it("extracts definitions without bodies", async () => {
    const src = [
      "import fs from 'node:fs';",
      "export function hello(name: string) {",
      "  return `hi ${name}`;",
      "}",
      "export class Widget {",
      "  run() {}",
      "}"
    ].join("\n");
    const skeleton = await extractFileSkeleton(src, "sample.ts");
    expect(skeleton).toContain("export function hello");
    expect(skeleton).toContain("export class Widget");
    expect(skeleton).not.toContain("return `hi");
  });

  it("extracts a named symbol block", () => {
    const src = "function one() {}\nfunction target() {\n  return 42;\n}\n";
    const block = extractSymbolBlock(src, "target");
    expect(block).toContain("function target()");
    expect(block).toContain("return 42");
  });
});

describe("compaction rehydration paths", () => {
  it("parses relevant file paths from bridge summary", () => {
    const summary = `## Relevant Files
- src/agent/orchestrator.ts: main loop
- packages/runtime/src/tools/file-skeleton.ts: new helper`;
    const paths = extractRelevantFilePaths(summary);
    expect(paths).toContain("src/agent/orchestrator.ts");
    expect(paths).toContain("packages/runtime/src/tools/file-skeleton.ts");
  });

  it("commits identical RE-HYDRATION content only once (Lauf E duplicate class)", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      { async *streamChatCompletion() {} } as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    const content =
      "## POST-COMPACTION FILE RE-HYDRATION\nThe following files were re-loaded…\n\n=== a.ts ===\n" +
      "x".repeat(200);
    const message: ProviderMessage = { role: "system", content };

    expect(commitCompactionRehydration(history, message)).toBe(true);
    expect(commitCompactionRehydration(history, message)).toBe(false);
    expect(commitCompactionRehydration(history, message)).toBe(false);
    expect(
      history.getHistory().filter((m) => m.content === prepareControlInjection(content))
    ).toHaveLength(1);

    const changed: ProviderMessage = {
      role: "system",
      content: content + "\n=== b.ts ===\ny"
    };
    expect(commitCompactionRehydration(history, changed)).toBe(true);
    expect(
      history.getHistory().filter((m) => String(m.content).includes("RE-HYDRATION"))
    ).toHaveLength(2);
  });
});

describe("tool request snapshot", () => {
  it("freezes executable tool names for a turn", () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "workspace_read",
      type: "function",
      function: { name: "workspace_read" },
      execute: async () => "ok"
    });
    const snapshot = createToolRequestSnapshot(registry, [
      { type: "function", function: { name: "workspace_read" } }
    ]);
    expect(isToolInSnapshot(snapshot, "workspace_read")).toBe(true);
    expect(isToolInSnapshot(snapshot, "workspace_create")).toBe(false);
  });
});

describe("ReadStateTracker external modifications", () => {
  it("tracks external file changes separately from mtime reads", async () => {
    const tracker = new ReadStateTracker();
    const abs = "/tmp/example.ts";
    tracker.record(abs, Date.now());
    tracker.markExternalModification(abs);
    expect(tracker.isExternallyModified(abs)).toBe(true);
    tracker.clearExternalModification(abs);
    expect(tracker.isExternallyModified(abs)).toBe(false);
  });
});
