import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildCompactionRehydrationMessage } from "./compaction-rehydration.js";

async function workspace(files: string[]): Promise<string> {
  const root = await makeTempDir("mokun-rehydrate-");
  for (const file of files) {
    const abs = path.join(root, file);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, `// ${file}\n`, "utf8");
  }
  return root;
}

describe("compaction rehydration", () => {
  it("re-attaches the most recently touched files first, root files included", async () => {
    const root = await workspace(["server.js", "src/a.ts", "src/old.ts"]);
    const bridge = "## Relevant Files\n- src/old.ts: referenced in compacted region\n";
    const message = await buildCompactionRehydrationMessage(root, bridge, {
      maxFiles: 2,
      recentPaths: ["server.js", "src/a.ts"]
    });
    const text = String(message?.content);
    expect(text.indexOf("=== server.js")).toBeGreaterThan(-1);
    expect(text.indexOf("=== src/a.ts")).toBeGreaterThan(text.indexOf("=== server.js"));
    expect(text).not.toContain("=== src/old.ts");
  });

  it("falls back to the bridge's Relevant Files without a write ledger", async () => {
    const root = await workspace(["src/old.ts"]);
    const message = await buildCompactionRehydrationMessage(
      root,
      "## Relevant Files\n- src/old.ts: referenced in compacted region\n"
    );
    expect(String(message?.content)).toContain("=== src/old.ts");
  });

  it("skips system-block paths and deleted files, filling the slots with the next candidates", async () => {
    const root = await workspace(["AGENTS.md", "src/a.ts", "src/b.ts"]);
    const message = await buildCompactionRehydrationMessage(root, "", {
      maxFiles: 2,
      recentPaths: ["./AGENTS.md", "src/deleted.ts", "src/a.ts", "src/b.ts"],
      excludePaths: ["AGENTS.md"]
    });
    const text = String(message?.content);
    expect(text).not.toContain("AGENTS.md");
    expect(text).not.toContain("deleted.ts");
    expect(text).not.toContain("unavailable");
    expect(text).toContain("=== src/a.ts");
    expect(text).toContain("=== src/b.ts");
  });

  it("returns nothing when every candidate is excluded or gone", async () => {
    const root = await workspace(["AGENTS.md"]);
    const message = await buildCompactionRehydrationMessage(root, "", {
      recentPaths: ["AGENTS.md", "gone.ts"],
      excludePaths: ["AGENTS.md"]
    });
    expect(message).toBeNull();
  });

  it("takes no file from the bridge text once the run has a ledger", async () => {
    const root = await workspace(["src/a.ts", "src/untouched.ts"]);
    const message = await buildCompactionRehydrationMessage(
      root,
      "## Relevant Files\n- src/untouched.ts: seen in an earlier task\n",
      { recentPaths: ["src/a.ts"] }
    );
    const text = String(message?.content);
    expect(text).toContain("=== src/a.ts");
    expect(text).not.toContain("untouched.ts");
    // An empty ledger is a ledger: the run touched nothing, so nothing is re-loaded.
    expect(
      await buildCompactionRehydrationMessage(root, "## Relevant Files\n- src/untouched.ts: x\n", {
        recentPaths: []
      })
    ).toBeNull();
  });

  it("counts the sections against the token room and skips a file that does not fit", async () => {
    const root = await workspace(["src/small.ts"]);
    await writeFile(
      path.join(root, "src/big.json"),
      JSON.stringify(
        Array.from({ length: 150 }, (_, i) => ({ id: i, label: `entry ${i}` })),
        null,
        1
      ),
      "utf8"
    );
    const options = { recentPaths: ["src/big.json", "src/small.ts"] };
    const unbounded = String((await buildCompactionRehydrationMessage(root, "", options))?.content);
    expect(unbounded).toContain("=== src/big.json");
    const bounded = await buildCompactionRehydrationMessage(root, "", {
      ...options,
      maxTokens: 400
    });
    const text = String(bounded?.content);
    expect(text).not.toContain("=== src/big.json");
    expect(text).toContain("=== src/small.ts");
    expect(
      await buildCompactionRehydrationMessage(root, "", { ...options, maxTokens: 0 })
    ).toBeNull();
  });
});
