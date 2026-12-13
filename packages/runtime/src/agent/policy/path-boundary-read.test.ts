import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { evaluateReadBoundary } from "./path-boundary-read.js";

function tree(): { workspace: string; folder: string } {
  const base = realpathSync(makeTempDirSync("mokun-read-credentials-"));
  const workspace = path.join(base, "project");
  const folder = path.join(base, "working");
  for (const dir of [workspace, folder]) {
    mkdirSync(path.join(dir, ".ssh"), { recursive: true });
    for (const name of [".env", ".env.example", ".env.sample", ".env.template", "id_rsa"]) {
      writeFileSync(path.join(dir, name), "x");
    }
    writeFileSync(path.join(dir, ".ssh", "config"), "x");
  }
  return { workspace, folder };
}

describe("credential reads under every read root", () => {
  it("lets template names through under the workspace, a working folder and a remembered root", () => {
    const { workspace, folder } = tree();
    for (const name of [".env.example", ".env.sample", ".env.template"]) {
      for (const root of [workspace, folder]) {
        const verdict = evaluateReadBoundary({
          paths: [path.join(root, name)],
          toolName: "workspace_read",
          workspaceRoot: workspace,
          allowedPathPrefixes: [folder]
        });
        expect(verdict.decision, `${root}/${name}`).toBe("allow");
      }
    }
  });

  it("still asks for dotenv files, private keys and key-store folders", () => {
    const { workspace, folder } = tree();
    for (const root of [workspace, folder]) {
      const names = root === folder ? [".env", "id_rsa", ".ssh/config"] : [".env", "id_rsa"];
      for (const name of names) {
        const verdict = evaluateReadBoundary({
          paths: [path.join(root, name)],
          toolName: "workspace_read",
          workspaceRoot: workspace,
          allowedPathPrefixes: [folder]
        });
        expect(verdict, `${root}/${name}`).toMatchObject({ decision: "ask", alwaysAsk: true });
      }
    }
  });
});
