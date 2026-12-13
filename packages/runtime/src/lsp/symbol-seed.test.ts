import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { getSymbolIndexStore } from "../symbols/symbol-index.js";
import { describeSymbolType } from "./navigation.js";
import { resolveLspSymbolSeed } from "./symbol-seed.js";

const fakeClient = vi.hoisted(() => ({
  openDocument: async () => ({ uri: "file:///demo", version: 1, changed: true }),
  getHover: async () => "hover"
}));

vi.mock("./server-session.js", () => ({
  getLspClientForFile: vi.fn(() => fakeClient)
}));

async function workspaceWithWidget(): Promise<{ root: string; file: string }> {
  const root = await makeTempDir("mokun-lsp-seed-");
  await mkdir(path.join(root, "src"), { recursive: true });
  const file = path.join(root, "src", "widget.ts");
  await writeFile(
    file,
    "export class Widget {\n  render(): string {\n    return 'w';\n  }\n}\n",
    "utf8"
  );
  return { root, file };
}

describe("resolveLspSymbolSeed", () => {
  it("waits for the running workspace scan instead of reporting an unknown symbol", async () => {
    const { root } = await workspaceWithWidget();
    await getSymbolIndexStore(root).initialize(root);

    const seed = await resolveLspSymbolSeed({
      workspaceRoot: root,
      symbol: "Widget",
      timeoutMs: 1
    });

    expect(seed?.relPath).toBe(path.join("src", "widget.ts"));
  });

  it("resolves a qualified name through its leaf", async () => {
    const { root } = await workspaceWithWidget();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await store.whenScanned();

    const seed = await resolveLspSymbolSeed({
      workspaceRoot: root,
      symbol: "Widget.render",
      timeoutMs: 1
    });

    expect(seed?.line).toBe(2);
  });

  it("returns no seed when the indexed file is gone", async () => {
    const { root, file } = await workspaceWithWidget();
    const store = getSymbolIndexStore(root);
    await store.initialize(root);
    await store.whenScanned();
    await rm(file);

    await expect(
      resolveLspSymbolSeed({ workspaceRoot: root, symbol: "Widget", timeoutMs: 1 })
    ).resolves.toBeNull();
  });
});

describe("describeSymbolType", () => {
  it("reports a missing file at path:line instead of throwing", async () => {
    const root = await makeTempDir("mokun-lsp-hover-missing-");

    await expect(
      describeSymbolType({ workspaceRoot: root, symbol: "total", relPath: "gone.ts", line: 1 })
    ).resolves.toEqual({ ok: false, reason: "file_not_found" });
  });
});
