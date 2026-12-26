import { describe, expect, it } from "vitest";
import {
  establishBuildPhaseScaffold,
  isBuildPhaseScaffoldReadBatch,
  noteModelOwnedScaffold
} from "./build-phase-scaffold-policy.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { extractWrittenPathsFromResult } from "../../tools/write-result-contract.js";
import { formatBootstrapToolResult } from "../../tools/stack-bootstrap/bootstrap.js";

function readCall(
  id: string,
  filePath: string,
  extra: Record<string, unknown> = {}
): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_read",
      arguments: JSON.stringify({ path: filePath, ...extra })
    }
  };
}

describe("bootstrap observed write paths", () => {
  it("emits structured writtenPaths including the marker", () => {
    const body = formatBootstrapToolResult({
      ok: true,
      stack: "next-app",
      family: "node",
      action: "bootstrap",
      message: "Next.js bootstrapped.",
      filesWritten: ["package.json", "src/app/layout.tsx"]
    });
    expect(extractWrittenPathsFromResult(body)).toEqual([
      ".mokun/stack-bootstrap.json",
      "package.json",
      "src/app/layout.tsx"
    ]);
  });
});

describe("establishBuildPhaseScaffold", () => {
  it("records paths, resets the explore budget, and marks stack bootstrapped", () => {
    const ctx = new LoopTurnContext();
    ctx.explore.setTurns(6);
    establishBuildPhaseScaffold(ctx, ["package.json", "src/app/page.tsx"]);
    expect(ctx.scaffold.stackBootstrapped).toBe(true);
    expect(ctx.scaffold.scaffoldEstablished).toBe(true);
    expect(ctx.explore.turns).toBe(0);
    expect(ctx.scaffold.establishedPaths.has("package.json")).toBe(true);
    expect(ctx.scaffold.establishedPaths.has("src/app/page.tsx")).toBe(true);
    expect(ctx.scaffold.establishedPaths.has(".mokun/stack-bootstrap.json")).toBe(true);
    expect(ctx.files.filesModifiedThisSession.get("package.json")).toBe(
      "workspace_bootstrap_stack"
    );
  });
});

describe("noteModelOwnedScaffold", () => {
  it("opens the read window without establishing the scaffold or inventing a marker", () => {
    const ctx = new LoopTurnContext();
    ctx.explore.setTurns(4);
    noteModelOwnedScaffold(ctx, ["build.gradle"]);
    expect(ctx.explore.turns).toBe(0);
    expect(ctx.scaffold.establishedPaths.has("build.gradle")).toBe(true);
    expect(ctx.scaffold.establishedPaths.has(".mokun/stack-bootstrap.json")).toBe(false);
    expect(ctx.files.filesModifiedThisSession.has(".mokun/stack-bootstrap.json")).toBe(false);
    expect(ctx.scaffold.scaffoldEstablished).toBe(false);
    expect(ctx.scaffold.stackBootstrapped).toBe(false);
  });
});

describe("isBuildPhaseScaffoldReadBatch", () => {
  it("treats pure scaffold reads as build-phase", () => {
    const established = new Set(["package.json", "src/app/layout.tsx"]);
    expect(
      isBuildPhaseScaffoldReadBatch(
        [readCall("a", "package.json"), readCall("b", "src/app/layout.tsx")],
        0,
        established
      )
    ).toBe(true);
  });

  it("counts a multi-file read neutral only when every file is scaffold", () => {
    const established = new Set(["package.json", "tsconfig.json"]);
    const multi = (paths: string[]): ProviderToolCall => ({
      id: "m",
      type: "function",
      function: { name: "workspace_read", arguments: JSON.stringify({ paths }) }
    });
    expect(
      isBuildPhaseScaffoldReadBatch([multi(["package.json", "tsconfig.json"])], 0, established)
    ).toBe(true);
    expect(
      isBuildPhaseScaffoldReadBatch([multi(["package.json", "src/index.ts"])], 0, established)
    ).toBe(false);
  });

  it("rejects batches that include non-scaffold explore", () => {
    const established = new Set(["package.json"]);
    expect(
      isBuildPhaseScaffoldReadBatch(
        [readCall("a", "package.json"), readCall("b", "design_document.md")],
        0,
        established
      )
    ).toBe(false);
  });
});
