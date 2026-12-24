import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";
import { workspaceQualityScan } from "./workspace-quality-scan.js";

interface Finding {
  rule: string;
  file: string;
  line?: number;
  message: string;
}

let root: string;

beforeEach(async () => {
  root = await makeTempDir("mokun-quality-lexical-");
});

async function scan(
  files: Record<string, string>
): Promise<{ success: boolean; findings: Finding[] }> {
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), content, "utf8");
  }
  return JSON.parse(await workspaceQualityScan({ workspaceRoot: root, paths: Object.keys(files) }));
}

describe("security smells read code, not text", () => {
  it("still finds a real eval call", async () => {
    const result = await scan({ "src/run.ts": "export const run = (x: string) => eval(x);\n" });
    expect(result.success).toBe(false);
    expect(result.findings.filter((f) => f.rule === "no-eval")).toHaveLength(1);
  });

  it("ignores 'unsafe-eval' in a header string and eval( in comments", async () => {
    const result = await scan({
      "server.config.js": [
        "// the old loader called eval(source) here",
        "/* eval(legacy) is gone",
        "   eval(more) */",
        "export const headers = {",
        "  'Content-Security-Policy': \"script-src 'self' 'unsafe-eval'\"",
        "};",
        ""
      ].join("\n")
    });
    expect(result.findings.some((f) => f.rule === "no-eval")).toBe(false);
    expect(result.success).toBe(true);
  });

  it("reports eval on the line it is on when comments precede it", async () => {
    const result = await scan({
      "src/late.js": "// note\n/* multi\n   line */\nconst v = eval(input);\n"
    });
    expect(result.findings.find((f) => f.rule === "no-eval")?.line).toBe(4);
  });

  it("still finds a hardcoded secret in a string but not in a comment", async () => {
    const found = await scan({ "src/a.ts": 'const api_key = "sk-test-0000-fixture-1111";\n' });
    expect(found.findings.some((f) => f.rule === "hardcoded-secret")).toBe(true);
    const commented = await scan({
      "src/b.ts": '// const api_key = "sk-test-0000-fixture-1111";\n'
    });
    expect(commented.findings.some((f) => f.rule === "hardcoded-secret")).toBe(false);
  });
});

describe("repeated-literal pairs each quote with its own closing quote", () => {
  const importLines = (n: number) =>
    [
      'import { alpha } from "./alpha-module-name.js";',
      'import { beta } from "./beta-module-name.js";',
      `export const v${n} = alpha + beta;`,
      ""
    ].join("\n");

  it("does not turn the text between two import specifiers into a literal", async () => {
    const result = await scan({
      "src/one.ts": importLines(1),
      "src/two.ts": importLines(2),
      "src/three.ts": importLines(3)
    });
    const literals = result.findings.filter((f) => f.rule === "repeated-literal");
    expect(literals.map((f) => f.message).join("\n")).not.toContain("import {");
    expect(literals).toHaveLength(0);
  });

  it("still reports a genuinely repeated literal", async () => {
    const message = "The payment gateway is temporarily unavailable";
    const result = await scan({
      "src/a.ts": `export const a = () => { throw new Error("${message}"); };\n`,
      "src/b.ts": `export const b = () => { throw new Error("${message}"); };\n`,
      "src/c.ts": `export const c = () => { throw new Error('${message}'); };\n`
    });
    const literals = result.findings.filter((f) => f.rule === "repeated-literal");
    expect(literals).toHaveLength(1);
    expect(literals[0]!.message).toContain("The payment gateway");
  });
});
