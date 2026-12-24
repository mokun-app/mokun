import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseToolResultEnvelope } from "../tool-result/tool-result-envelope.js";
import { workspaceReduce } from "./workspace-reduce.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("workspaceReduce", () => {
  it("returns skeleton-style reduction for a TypeScript file", async () => {
    const root = await makeTempDir("mokun-reduce-");
    const file = join(root, "sample.ts");
    await writeFile(
      file,
      `export function alpha() {\n  return 1;\n}\n\nexport class Beta {\n  run() {}\n}\n`
    );

    const raw = await workspaceReduce(root, "sample.ts", [], { mode: "skeleton", maxChars: 4000 });
    const envelope = parseToolResultEnvelope(raw);
    expect(envelope?.ok).toBe(true);
    expect(envelope?.kind).toBe("file");
    const result = envelope?.result as Record<string, unknown>;
    expect(String(result.content)).toContain("alpha");
    expect(String(result.content).length).toBeLessThan(200);
  });

  it("excerpts very large files", async () => {
    const root = await makeTempDir("mokun-reduce-");
    const lines = Array.from({ length: 400 }, (_, i) => `const line${i} = ${i};`).join("\n");
    await writeFile(join(root, "big.js"), lines);

    const raw = await workspaceReduce(root, "big.js", [], { mode: "excerpt", maxChars: 2500 });
    const envelope = parseToolResultEnvelope(raw)!;
    const result = envelope.result as Record<string, unknown>;
    expect(String(result.content)).toContain("lines omitted");
    expect(String(result.content).length).toBeLessThanOrEqual(2500);
  });
});
