import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { toolLabelPhrase } from "../../agent/presentation/formatters/tool-labels.js";
import { buildToolPresentation } from "../../agent/presentation/build-tool-presentation.js";
import { isWriteCompletionCall } from "../../agent/turn/write/write-completion-policy.js";
import { isExecutableWriteToolCall } from "../../agent/turn/write/truncated-write-gate.js";
import {
  buildSkillWorkspacePolicy,
  resolveSkillToolRefusal
} from "../../skills/skill-workspace-policy.js";
import { skillDeclaredToolMatches } from "../../skills/skill-tool-vocabulary-declared.js";
import { executeBuiltinTool } from "../definitions/handlers/builtin-tool-executor.js";
import {
  ARTIFACT_ACTION_HANDLERS,
  resolveArtifactHandlerName,
  resolveEffectiveArtifactToolName
} from "./artifact-actions.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import { FRONTDOOR_DELEGATES } from "../frontdoor-delegation.js";
import { BUILTIN_TOOLS } from "../agent-tools.js";
import {
  resolveToolCallEffects,
  toolCallIsReadOnly,
  toolCallWritesFiles
} from "../tool-effects.js";
import { permissionPathArgumentKeys } from "../tool-effects-path-arguments.js";
import { extractCallTargetPaths, readIdentity } from "../tool-effects-read-targets.js";
import { delegatedToolName } from "../tool-selectors.js";

async function run(root: string, name: string, args: Record<string, unknown>) {
  const raw = await executeBuiltinTool(
    {
      workspaceRoot: root,
      webSearch: {
        search: async () => "",
        fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
      }
    },
    { id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }
  );
  return JSON.parse(raw) as Record<string, unknown>;
}

const PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Trip</title></head><body><main><h1>Trip plan</h1></main></body></html>';

describe("artifact frontdoor", () => {
  it("runs every action through the handler of its legacy tool", async () => {
    const root = await makeTempDir("mokun-artifact-front-");
    const created = await run(root, "artifact", {
      action: "create",
      path: "artifacts/trip/trip.html",
      content: PAGE
    });
    expect(created).toMatchObject({ success: true, mode: "created" });
    const rel = String(created.path);

    const listed = await run(root, "artifact", { action: "list" });
    expect(listed).toEqual(await run(root, "list_artifacts", {}));

    const read = await run(root, "artifact", { action: "read", path: rel, mode: "full" });
    expect(read).toEqual(await run(root, "read_artifact", { path: rel, mode: "full" }));
    expect(String(read.content)).toContain("Trip plan");

    const patched = await run(root, "artifact", {
      action: "patch",
      path: rel,
      replacements: [{ old_string: "Trip plan", new_string: "Trip plan 2027" }],
      change_summary: "year"
    });
    expect(patched).toMatchObject({ success: true, mode: "patched" });
    expect(await readFile(path.join(root, rel), "utf8")).toContain("Trip plan 2027");

    const updated = await run(root, "artifact", {
      action: "update",
      path: rel,
      content: PAGE.replace("Trip plan", "Rewritten")
    });
    expect(updated).toMatchObject({ success: true, mode: "updated" });

    const validated = await run(root, "artifact", { action: "validate", path: rel });
    expect(validated).toMatchObject({ success: true, path: rel });
    expect(Object.keys(validated)).toEqual(
      Object.keys(await run(root, "validate_artifact", { path: rel }))
    );
  });

  it("keeps the legacy names callable and rejects an unknown or missing action", async () => {
    const root = await makeTempDir("mokun-artifact-front-");
    await mkdir(path.join(root, "artifacts"), { recursive: true });
    await writeFile(path.join(root, "artifacts/a.html"), PAGE);
    expect(await run(root, "read_artifact", { path: "artifacts/a.html" })).toMatchObject({
      success: true
    });
    for (const action of ["explode", undefined]) {
      const out = await run(root, "artifact", action ? { action } : {});
      expect(out.success).toBe(false);
      expect(String(out.error)).toContain("artifact requires action create|read|list");
    }
  });

  it("names the frontdoor call shape in a delegated error, never a legacy tool", async () => {
    const root = await makeTempDir("mokun-artifact-front-");
    const failure = await run(root, "artifact", {
      action: "patch",
      path: "artifacts/missing.html",
      replacements: [{ old_string: "a", new_string: "b" }]
    }).then(
      () => "",
      (error: Error) => error.message
    );
    expect(failure).toContain("artifact action=patch: no artifact at artifacts/missing.html");
    expect(failure).not.toMatch(
      /\b(?:create|read|update|patch|validate)_artifact\b|list_artifacts/u
    );
  });

  it("lists every legacy handler as a frontdoor delegate", () => {
    for (const [action, handler] of Object.entries(ARTIFACT_ACTION_HANDLERS)) {
      expect(FRONTDOOR_DELEGATES[handler]).toBe(`artifact action=${action}`);
      expect(resolveArtifactHandlerName(` ${action.toUpperCase()} `)).toBe(handler);
    }
    expect(resolveArtifactHandlerName("nope")).toBeUndefined();
    expect(resolveEffectiveArtifactToolName("artifact", '{"action":"patch"}')).toBe(
      "patch_artifact"
    );
    expect(resolveEffectiveArtifactToolName("patch_artifact", {})).toBe("patch_artifact");
    expect(resolveEffectiveArtifactToolName("artifact", {})).toBe("artifact");
    expect(delegatedToolName("artifact", { action: "list" })).toBe("list_artifacts");
  });

  it("declares action first and keeps its schema smaller than the six tools it replaces", () => {
    const find = (name: string) => BUILTIN_TOOLS.find((tool) => tool.function.name === name)!;
    const params = find("artifact").function.parameters as {
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(Object.keys(params.properties)[0]).toBe("action");
    expect(params.required).toEqual(["action"]);
    const legacy = Object.values(ARTIFACT_ACTION_HANDLERS).map((name) =>
      JSON.stringify(find(name))
    );
    expect(JSON.stringify(find("artifact")).length).toBeLessThan(
      legacy.reduce((sum, text) => sum + text.length, 0) * 0.65
    );
  });

  it("resolves effects per action: create, update and patch write, the rest look", () => {
    for (const action of ["create", "update", "patch"]) {
      const args = { action, path: "artifacts/a.html" };
      expect(toolCallWritesFiles("artifact", args), action).toBe(true);
      expect(toolCallIsReadOnly("artifact", args), action).toBe(false);
      expect(resolveToolCallEffects("artifact", args)?.writeScopeArguments).toEqual(["path"]);
    }
    for (const action of ["read", "list", "validate"]) {
      expect(toolCallIsReadOnly("artifact", { action, path: "artifacts/a.html" }), action).toBe(
        true
      );
    }
    // An unresolvable call is judged as the writer it may be.
    expect(toolCallWritesFiles("artifact", { path: "artifacts/a.html" })).toBe(true);
    expect(toolCallWritesFiles("artifact", { action: "nope" })).toBe(true);
  });

  it("treats a frontdoor read as the read of its legacy tool", () => {
    const read = { action: "read", path: "artifacts/a.html" };
    expect(extractCallTargetPaths("artifact", read)).toEqual(["artifacts/a.html"]);
    expect(readIdentity("artifact", read)).toBe(
      readIdentity("read_artifact", { path: "artifacts/a.html" })
    );
    expect(readIdentity("artifact", { action: "patch", path: "artifacts/a.html" })).toBeUndefined();
    expect(permissionPathArgumentKeys("artifact", read).has("path")).toBe(true);
  });

  it("words labels and presentation by the action", () => {
    const patch = { action: "patch", path: "artifacts/a.html" };
    expect(toolLabelPhrase({ toolName: "artifact", args: patch })).toEqual(
      toolLabelPhrase({ toolName: "patch_artifact", args: { path: "artifacts/a.html" } })
    );
    expect(toolLabelPhrase({ toolName: "artifact", args: { action: "list" } })).toEqual(
      toolLabelPhrase({ toolName: "list_artifacts", args: {} })
    );
    const front = buildToolPresentation({ toolName: "artifact", args: patch, phase: "running" });
    const legacy = buildToolPresentation({
      toolName: "patch_artifact",
      args: { path: "artifacts/a.html" },
      phase: "running"
    });
    expect(front).toEqual(legacy);
  });

  it("suppresses writes while a skill owns the output, not reads", () => {
    const policy = buildSkillWorkspacePolicy(true, [], undefined);
    expect(resolveSkillToolRefusal("artifact", policy, { action: "create" })).not.toBeNull();
    expect(resolveSkillToolRefusal("artifact", policy, { action: "patch" })).not.toBeNull();
    expect(resolveSkillToolRefusal("artifact", policy, { action: "validate" })).not.toBeNull();
    expect(resolveSkillToolRefusal("artifact", policy, { action: "read" })).toBeNull();
    expect(resolveSkillToolRefusal("artifact", policy, { action: "list" })).toBeNull();
    expect(resolveSkillToolRefusal("create_artifact", policy, {})).not.toBeNull();
    expect(skillDeclaredToolMatches("patch_artifact", "artifact", { action: "patch" })).toBe(true);
    expect(skillDeclaredToolMatches("patch_artifact", "artifact", { action: "read" })).toBe(false);
  });

  it("recognizes a cut frontdoor write by its action", () => {
    const cut = '{"action":"create","path":"artifacts/a.html","content":"<html><body>';
    expect(isWriteCompletionCall({ function: { name: "artifact", arguments: cut } })).toBe(true);
    expect(isExecutableWriteToolCall("artifact", cut)).toBe(true);
    const patch = '{"action":"patch","path":"artifacts/a.html","replacements":[]}';
    expect(isWriteCompletionCall({ function: { name: "artifact", arguments: patch } })).toBe(false);
  });
});
