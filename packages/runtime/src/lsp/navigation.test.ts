import { existsSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { hoverContentsToText } from "./client.js";
import type { LspLocation } from "../contracts/lsp-types.js";
import { findServerForExtension } from "../diagnostics/lsp-detect.js";
import {
  describeSymbolType,
  findSymbolSites,
  identifierColumn,
  settleSiteAnswers
} from "./navigation.js";
import { shutdownWorkspaceLsp } from "./server-session.js";

describe("lsp navigation", () => {
  it("returns null when no language server resolves the symbol", async () => {
    // Distinguishing "no server" from "no references" is the whole point:
    // a null answer must never be renderable as an empty reference list.
    expect(await findSymbolSites({ workspaceRoot: "/tmp/nope", symbol: "someSymbol" })).toBeNull();
  });

  it("returns null for an unknown symbol in a real workspace", async () => {
    expect(
      await findSymbolSites({
        workspaceRoot: process.cwd(),
        symbol: "__mokun_symbol_that_does_not_exist__"
      })
    ).toBeNull();
  });
});

describe("settling a language server's answers", () => {
  const at = (file: string, line: number): LspLocation => ({
    filePath: `/demo/${file}`,
    line,
    column: 1
  });
  const noWait = async (): Promise<void> => {};

  it("is warm after two equal answers, however many files a text index would list", async () => {
    // One file answered, as a binding-aware server does for a common name.
    const answer = { definitions: [at("a.ts", 1)], references: [at("a.ts", 1), at("a.ts", 9)] };
    const ask = vi.fn(async () => answer);

    const settled = await settleSiteAnswers(ask, { isBusy: false, settled: false }, noWait);

    expect(settled.settled).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("keeps asking while the answer grows, then settles on the complete one", async () => {
    const partial = { definitions: [at("a.ts", 1)], references: [at("a.ts", 1)] };
    const complete = {
      definitions: [at("a.ts", 1)],
      references: [at("a.ts", 1), at("b.ts", 4), at("c.ts", 2)]
    };
    const answers = [partial, complete, complete];
    const ask = vi.fn(async () => answers.shift() ?? complete);

    const settled = await settleSiteAnswers(ask, { isBusy: false, settled: false }, noWait);

    expect(settled.settled).toBe(true);
    expect(settled.references).toHaveLength(3);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("trusts the first answer of a server that already proved stable, until new work begins", async () => {
    const answer = { definitions: [at("a.ts", 1)], references: [at("a.ts", 1)] };
    const server = { isBusy: false, settled: false };
    const ask = vi.fn(async () => answer);
    const wait = vi.fn(noWait);

    await settleSiteAnswers(ask, server, wait);
    expect(server.settled).toBe(true);
    ask.mockClear();
    wait.mockClear();

    const again = await settleSiteAnswers(ask, server, wait);
    expect(again.settled).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();

    server.settled = false; // what a progress `begin` does on the client
    ask.mockClear();
    await settleSiteAnswers(ask, server, wait);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("does not call a server warm while it reports work in progress", async () => {
    const answer = { definitions: [at("a.ts", 1)], references: [at("a.ts", 1)] };

    const settled = await settleSiteAnswers(
      async () => answer,
      { isBusy: true, settled: false },
      noWait
    );

    expect(settled.settled).toBe(false);
  });
});

describe("symbol type (hover, Harness-SOTA-Gap 9.3)", () => {
  it("flattens every hover contents shape to text", () => {
    expect(hoverContentsToText({ kind: "markdown", value: " `x: number` " })).toBe("`x: number`");
    expect(hoverContentsToText({ language: "ts", value: "const x: number" })).toBe(
      "```ts\nconst x: number\n```"
    );
    expect(hoverContentsToText(["sig", { language: "ts", value: "y" }, ""])).toBe(
      "sig\n\n```ts\ny\n```"
    );
    expect(hoverContentsToText(null)).toBe("");
  });

  it("finds an identifier column on a line, never inside a longer name", () => {
    expect(identifierColumn("  const total = subtotal + tax;", "total")).toBe(9);
    expect(identifierColumn("  return subtotal;", "total")).toBeUndefined();
    expect(identifierColumn("a.$el = 1", "$el")).toBe(3);
  });

  it("reports a missing server instead of an empty type", async () => {
    const root = await makeTempDir("mokun-hover-none-");
    await writeFile(path.join(root, "notes.zz"), "alpha\n", "utf8");
    await expect(
      describeSymbolType({ workspaceRoot: root, symbol: "alpha", relPath: "notes.zz", line: 1 })
    ).resolves.toEqual({ ok: false, reason: "no_server" });
  });

  describe("against a real TypeScript language server", async () => {
    const root = await makeTempDir("mokun-hover-ts-");
    await writeFile(
      path.join(root, "tsconfig.json"),
      '{"compilerOptions":{"strict":true}}',
      "utf8"
    );
    await writeFile(
      path.join(root, "math.ts"),
      [
        "/** Adds two numbers. */",
        "export function add(a: number, b: number): number {",
        "  const total = a + b;",
        "  return total;",
        "}",
        ""
      ].join("\n"),
      "utf8"
    );
    // The server loads TypeScript from the workspace: link the repo's install.
    const repoTypescript = path.resolve(import.meta.dirname, "../../../../node_modules/typescript");
    if (existsSync(repoTypescript)) {
      await mkdir(path.join(root, "node_modules"), { recursive: true });
      await symlink(repoTypescript, path.join(root, "node_modules", "typescript"), "dir");
    }
    const hasServer = existsSync(repoTypescript) && findServerForExtension(root, ".ts") !== null;
    afterAll(() => shutdownWorkspaceLsp(root));

    it.skipIf(!hasServer)(
      "returns the type of a local at path:line",
      async () => {
        const lookup = await describeSymbolType({
          workspaceRoot: root,
          symbol: "total",
          relPath: "math.ts",
          line: 3,
          timeoutMs: 15_000
        });
        expect(lookup.ok).toBe(true);
        if (!lookup.ok) return;
        expect(lookup.result.path).toBe("math.ts");
        expect(lookup.result.column).toBe(9);
        expect(lookup.result.hover).toContain("number");
      },
      30_000
    );

    it.skipIf(!hasServer)("refuses an identifier that is not on the named line", async () => {
      await expect(
        describeSymbolType({ workspaceRoot: root, symbol: "total", relPath: "math.ts", line: 1 })
      ).resolves.toEqual({ ok: false, reason: "symbol_not_on_line" });
    });
  });
});
