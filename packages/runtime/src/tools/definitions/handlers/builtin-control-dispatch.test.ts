import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { createBuiltinCallScope, dispatchWorkspaceReadTools } from "./builtin-control-dispatch.js";
import { buildWorkspaceGrants } from "../../sandbox-roots.js";

const SOURCE = "export function port(): number {\n  return 1;\n}\n";

async function chatWithLibrary() {
  const workspaceRoot = await makeTempDir("mokun-grant-workspace-");
  const library = await makeTempDir("mokun-grant-library-");
  const file = path.join(library, "port.ts");
  await writeFile(file, SOURCE, "utf8");
  const deps = {
    workspaceRoot,
    grants: buildWorkspaceGrants({ projectLibrary: library })
  } as unknown as BuiltinToolExecutorDeps;
  const scope = createBuiltinCallScope(deps, { beforeWrite: () => {} } as never);
  return {
    file,
    call: (name: string, args: Record<string, unknown>) =>
      dispatchWorkspaceReadTools(name, args, deps, scope)
  };
}

describe("read and symbol tools in a write grant", () => {
  it("read and search a file of the project library", async () => {
    const chat = await chatWithLibrary();
    await expect(chat.call("workspace_read", { path: chat.file })).resolves.toContain("return 1");
    await expect(
      chat.call("workspace_search", { query: "return 1", path: path.dirname(chat.file) })
    ).resolves.toContain("port.ts");
  });

  it("replace a symbol in it", async () => {
    const chat = await chatWithLibrary();
    const raw = await chat.call("workspace_replace_symbol", {
      path: chat.file,
      symbol: "port",
      text: "export function port(): number {\n  return 2;\n}"
    });
    expect(JSON.parse(raw!)).toMatchObject({ success: true });
    await expect(readFile(chat.file, "utf8")).resolves.toContain("return 2");
  });
});
