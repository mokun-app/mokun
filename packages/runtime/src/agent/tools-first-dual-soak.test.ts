/**
 * Tools-First Phase 6 — dual soak pins (test-side; live OpenRouter/Qwen is
 * operator-run). One class: empty-folder HTML sim without product-noun
 * gating, leftover localhost must not demote hosted, tools stay honest.
 *
 * Do not encode NASA / Three.js / a model name as logic — only owners.
 */

import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LoopTurnContext } from "./orchestrator/loop-turn/loop-turn-context.js";
import { prepareControllerTools } from "./prepare-tools.js";
import { CODE_PLANNING_TOOLS, resolveFullCodeSurfacePins } from "./code-surface-policy.js";
import { freeCapitalizedNames } from "../tools/missing-imports.js";
import { assessWriteHighRiskAction } from "./provenance/high-risk-action-guard.js";
import { buildToolResultProvenance } from "./provenance/tool-result-provenance.js";
import { UntrustedContentLedger } from "./provenance/untrusted-content-ledger.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const SIM = "build a 3d simulation of the solar system";
const FACTS =
  "Mercury orbits at 0.39 AU with a 88-day year. Venus is 0.72 AU. Earth 1.00 AU. " +
  "Mars 1.52 AU. Jupiter 5.20 AU with a 12-year orbit. Saturn 9.58 AU. Uranus 19.2 AU. " +
  "Neptune 30.1 AU. Distances are semi-major axes from published ephemerides.";

const tmpDirs: string[] = [];
afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

const prepareBase = () => ({
  mode: "code",
  query: SIM,
  workspaceSummary: "",
  executeBuiltinTool: async () => "",
  taskEnabledMcpServers: new Set<string>(),
  pendingChatToolPlan: null,
  artifactFamily: null,
  resolveMcpUnavailableServers: () => [] as string[]
});

describe("Tools-First dual soak (Phase 6)", () => {
  it("fragile empty sim cold-pins the same code surface and does not grow on a follow-up query", async () => {
    const pins = resolveFullCodeSurfacePins();
    expect(pins.planningPins).toEqual([...CODE_PLANNING_TOOLS]);

    const first = await prepareControllerTools(prepareBase());
    const second = await prepareControllerTools({
      ...prepareBase(),
      query: "now add the orbits toggle",
      sessionExposedToolNames: first.exposedToolNames
    });
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
    expect(first.exposedToolNames).toContain("workplan");
    expect(first.exposedToolNames).toContain("workspace_verify_project");
  });

  it("research facts may land in a new HTML file; dotted members are not consistency lies", async () => {
    const ledger = new UntrustedContentLedger();
    ledger.noteToolResult(buildToolResultProvenance("web_fetch", FACTS), FACTS);
    const [row] = assessWriteHighRiskAction({
      toolCall: {
        id: "c1",
        type: "function",
        function: {
          name: "workspace_create",
          arguments: JSON.stringify({ path: "index.html", content: FACTS })
        }
      },
      trustedMessages: [{ role: "user", content: SIM } as ProviderMessage],
      ledger
    });
    expect(row?.assessment.shouldBlock).toBe(false);

    const namespaced = `
import * as THREE from 'three';
export function boot() {
  return new THREE.Scene();
}
`;
    expect(await freeCapitalizedNames(namespaced, "js/main.js")).toEqual([]);
  });

  it("existing-tree polish still does not invent slices", async () => {
    const workspaceRoot = await makeTempDir("mokun-dual-soak-polish-");
    tmpDirs.push(workspaceRoot);
    await writeFile(path.join(workspaceRoot, "package.json"), '{"name":"app"}\n', "utf8");
    await writeFile(path.join(workspaceRoot, "index.html"), "<!doctype html>\n", "utf8");
    await writeFile(path.join(workspaceRoot, "js-a.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "js-b.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "js-c.js"), "export {}\n", "utf8");
    const ctx = await LoopTurnContext.bootstrap({
      workspaceRoot,
      responseMode: "code",
      getHistory: () => [
        {
          role: "user",
          content: "please use the impeccable skill to refine and fix and enhance the design"
        }
      ],
      addSystemMessage: () => undefined,
      providerUrl: "https://openrouter.ai/api/v1",
      provider: "openrouter"
    });
    expect(ctx.taskHarness.occupancy).toBe("existing");
    expect(ctx.taskHarness.actClass).toBe("bounded_act");
    expect(ctx.plan.slicePlanState).toBeNull();
  });
});
