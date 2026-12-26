import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";
import { APPROVAL_MODES } from "../../permissions/approval-mode.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { handleProjectKnowledgeTool } from "../../tools/definitions/handlers/project-knowledge-tool-handlers.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";

const SESSION = "3f1c2b7e-5d0a-4c1e-9a55-0b7d2e8f4a10";
const saveCall = {
  id: "save-1",
  type: "function" as const,
  function: {
    name: "save_project_document",
    arguments: JSON.stringify({ path: "artifacts/trip.md", name: "Trip plan" })
  }
};

function projectWithArtifact() {
  const project = makeTempDirSync("project-doc-ask-");
  writeFileSync(
    path.join(project, ".mokun-chat-project.json"),
    JSON.stringify({ name: "Invented", documents: [] })
  );
  const sessionRoot = path.join(project, "chats", SESSION);
  mkdirSync(path.join(sessionRoot, "artifacts"), { recursive: true });
  writeFileSync(path.join(sessionRoot, "artifacts", "trip.md"), "# Day 1");
  return { project, sessionRoot };
}

function middlewareFor(
  mode: (typeof APPROVAL_MODES)[number],
  root: string,
  ask: PermissionController["ask"],
  engine = new PermissionPolicyEngine([])
) {
  return createPermissionMiddleware(
    engine,
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: [],
      approvalMode: mode
    })
  )!;
}

const handler = (root: string) => async (toolCall: typeof saveCall) =>
  (await handleProjectKnowledgeTool(
    "save_project_document",
    JSON.parse(toolCall.function.arguments),
    { workspaceRoot: root }
  )) ?? "";

describe("save_project_document is the user's call in every approval mode", () => {
  for (const mode of APPROVAL_MODES.filter((entry) => entry !== "plan")) {
    it(`${mode}: asks as a forced dialog that names the document and what follows, then saves on yes`, async () => {
      const { project, sessionRoot } = projectWithArtifact();
      const ask = vi.fn<PermissionController["ask"]>(async () => true);

      const out = JSON.parse(
        await middlewareFor(mode, sessionRoot, ask)(handler(sessionRoot))!(saveCall)
      );

      expect(out.success).toBe(true);
      expect(ask).toHaveBeenCalledTimes(1);
      const [, reason, , context] = ask.mock.calls[0]!;
      expect(reason).toContain("“Trip plan” (artifacts/trip.md)");
      expect(reason).toContain("In context");
      expect(reason).toContain("every chat of this project");
      expect(reason).toContain("only read it");
      expect(context?.forceDialog).toBe(true);
      expect(context?.prompt.rememberRule).toBeUndefined();
      expect(readFileSync(path.join(project, "library", "trip", "trip.md"), "utf8")).toBe(
        "# Day 1"
      );
    });
  }

  it("asks even where a settings rule allows the tool", async () => {
    const { sessionRoot } = projectWithArtifact();
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const engine = new PermissionPolicyEngine([{ id: "allow-all", decision: "allow" }]);

    await middlewareFor("full-auto", sessionRoot, ask, engine)(handler(sessionRoot))!(saveCall);

    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("copies and marks nothing when the user declines, and tells the model so", async () => {
    const { project, sessionRoot } = projectWithArtifact();
    const run = vi.fn(handler(sessionRoot));

    const result = await middlewareFor("full-auto", sessionRoot, async () => false)(run)!(saveCall);

    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("was not saved to the project");
    expect(result).toContain("unless the user asks");
    expect(existsSync(path.join(project, "library"))).toBe(false);
    expect(
      JSON.parse(readFileSync(path.join(project, ".mokun-chat-project.json"), "utf8"))
    ).toEqual({ name: "Invented", documents: [] });
  });

  it("is refused without a dialog in plan mode", async () => {
    const { sessionRoot } = projectWithArtifact();
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const run = vi.fn(handler(sessionRoot));

    const result = await middlewareFor("plan", sessionRoot, ask)(run)!(saveCall);

    expect(result).toContain("plan mode");
    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});
