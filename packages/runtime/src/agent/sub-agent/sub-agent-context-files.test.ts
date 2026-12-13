import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { buildSubAgentInitialMessage } from "./sub-agent-prompt-builder.js";
import { readSubAgentContextFiles } from "./sub-agent-context-files.js";
import type { SubAgentConfig } from "./types.js";

describe("sub-agent ctx_files", () => {
  it("embeds within the window budget and lists — never drops — the rest", async () => {
    const root = await makeTempDir("mokun-subagent-ctx-");
    await mkdir(path.join(root, "src"), { recursive: true });
    for (let i = 0; i < 6; i += 1) {
      await writeFile(path.join(root, `src/f${i}.ts`), `export const v${i} = ${i};\n`);
    }
    await writeFile(path.join(root, "clip.mp4"), Buffer.from([0, 1, 2, 3, 0, 0, 7]));
    const big = Array.from(
      { length: 4_000 },
      (_, i) => `const line${i} = "${"x".repeat(40)}";`
    ).join("\n");
    await writeFile(path.join(root, "src/big.ts"), big);

    const { embedded, listed } = await readSubAgentContextFiles({
      workspaceRoot: root,
      ctxFiles: [
        ...Array.from({ length: 6 }, (_, i) => `src/f${i}.ts`),
        "src/f0.ts",
        "clip.mp4",
        "src/big.ts",
        "../outside.ts",
        "src/missing.ts"
      ],
      maxPromptTokens: 32_000,
      readStateSessionKey: "test"
    });

    // Six small files embedded whole (a duplicate path counts once).
    expect(embedded.filter((f) => f.embeddedLines === undefined).map((f) => f.path)).toEqual(
      Array.from({ length: 6 }, (_, i) => `src/f${i}.ts`)
    );
    // The big file does not fit: embedded as a head with the line to continue from.
    const head = embedded.find((f) => f.path === "src/big.ts");
    expect(head?.embeddedLines).toBeGreaterThan(0);
    expect(head?.embeddedLines).toBeLessThan(4_000);
    expect(head?.totalLines).toBe(4_000);
    expect(listed).toEqual([
      { path: "clip.mp4", reason: "binary" },
      { path: "../outside.ts", reason: "unreadable", detail: "outside the workspace" },
      expect.objectContaining({ path: "src/missing.ts", reason: "unreadable" })
    ]);

    const brief = buildSubAgentInitialMessage({
      goal: "Trace the loop",
      contextFiles: embedded,
      listedContextFiles: listed,
      agentType: "explore"
    } as SubAgentConfig);
    expect(brief).toContain(
      `### File: \`src/big.ts\` — lines 1-${head!.embeddedLines} of 4000; read the rest with workspace_read offset=${head!.embeddedLines! + 1}`
    );
    expect(brief).toContain("## FILES TO OPEN YOURSELF");
    expect(brief).toContain("`clip.mp4` — binary");
    expect(brief).not.toContain("\u0000");
  });

  it("lists a file once the budget is spent", async () => {
    const root = await makeTempDir("mokun-subagent-ctx-budget-");
    const filler = "word ".repeat(4_000);
    await writeFile(path.join(root, "a.md"), filler);
    await writeFile(path.join(root, "b.md"), filler);
    const { embedded, listed } = await readSubAgentContextFiles({
      workspaceRoot: root,
      ctxFiles: ["a.md", "b.md"],
      maxPromptTokens: 16_000,
      readStateSessionKey: "test"
    });
    expect(embedded.map((f) => f.path)).toEqual(["a.md"]);
    expect(listed).toEqual([{ path: "b.md", reason: "budget" }]);
  });
});
