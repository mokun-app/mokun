/**
 * The per-call guards both loops run before a tool call executes: one ordered
 * list, the array order being the precedence. The parent loop applies a finding
 * through the policy plane (`orchestrator/tool-call/tool-call-per-call-guards.ts`),
 * a sub-agent through `sub-agent/sub-agent-per-call-guards.ts`.
 *
 * A guard owns a `deny`; an `ask` is refused here only when no permission
 * dialog exists, because the permission middleware has it. Without a controller
 * there is no question, so the refusal stands.
 */

import { resolveSkillToolRefusal } from "../../../skills/skill-workspace-policy.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import { toWorkspaceRelativePath } from "../../../workspace/workspace-path-resolve.js";
import {
  boundaryRefusal,
  evaluateReadBoundary,
  evaluateWriteCallBoundary,
  externalReadPaths
} from "../../policy/path-boundary-policy.js";
import { renderBlockedRefusal } from "../../policy/steering-render.js";
import { rendererOwnedWriteRefusalForCall } from "../../presentation/renderer-owned-write-policy.js";
import { createOverExistingRefusal } from "../write/create-on-existing-guard.js";
import { skillWriteScopeRefusal } from "../write/skill-write-scope.js";
import type { PerCallGuard } from "./per-call-guard-types.js";
import { SHELL_AND_EGRESS_GUARDS, WRITE_REUSE_GUARD } from "./per-call-guards-provenance.js";
import { perCallTargetPath } from "./per-call-target-path.js";

const PARENT_GUARD_FACTS_UNAVAILABLE_REFUSAL = {
  code: "write_scope_unknown",
  body:
    "The parent's write scope (skill/deliverable/single-file " +
    "scope, provenance) could not be established for this sub-agent, so file writes are refused. " +
    "Report what you found and what should be written back to the parent instead."
};

export const PARENT_GUARD_FACTS_UNAVAILABLE_MESSAGE = renderBlockedRefusal(
  PARENT_GUARD_FACTS_UNAVAILABLE_REFUSAL
);

/** A tool the active skill does not allow. */
const skillTool: PerCallGuard = {
  id: "skill_tool",
  evaluate(call, facts) {
    const refused = resolveSkillToolRefusal(
      call.function.name,
      facts.skillWorkspacePolicy,
      call.function.arguments
    );
    if (!refused) return undefined;
    const { guardId, refusal } = refused;
    return { verdict: { guardId, refusal, subject: call.function.name } };
  }
};

/** File writes of a sub-agent whose parent could not say what may be written. */
const parentGuardFacts: PerCallGuard = {
  id: "parent_guard_facts",
  evaluate(call, facts) {
    if (!facts.guardFactsUnavailable) return undefined;
    if (!toolCallWritesFiles(call.function.name, call.function.arguments)) return undefined;
    return {
      verdict: {
        guardId: "path_boundary",
        refusal: PARENT_GUARD_FACTS_UNAVAILABLE_REFUSAL,
        subject: call.function.name,
        unconditional: true,
        unnamed: true
      }
    };
  }
};

/** A write outside the boundary that the dialog cannot, or may not, answer for. */
const writeBoundary: PerCallGuard = {
  id: "write_boundary",
  evaluate(call, facts) {
    // Per-call effects (TOOL_EFFECTS resolveCall): `web_fetch mode:"collect"`
    // writes, a plain fetch does not — the name alone cannot say which.
    if (!toolCallWritesFiles(call.function.name, call.function.arguments)) return undefined;
    const boundary = evaluateWriteCallBoundary({
      toolName: call.function.name,
      args: call.function.arguments,
      workspaceRoot: facts.workspaceRoot,
      ...(facts.writePrefixes?.length ? { allowedPathPrefixes: facts.writePrefixes } : {})
    });
    if (!boundary) return undefined;
    // The first allowed scratch write carries the lifetime caveat: the call
    // proceeds, the model learns what `.mokun/tmp/` is for.
    if (boundary.decision === "allow") return { guidance: boundary.guidance };
    if (boundary.decision === "ask" && facts.hasPermissionChannel) return undefined;
    return {
      verdict: {
        guardId: "path_boundary",
        refusal: boundaryRefusal(boundary),
        subject: boundary.subject,
        remedy:
          boundary.decision === "deny"
            ? "write inside the project instead, and exclude the harness directory in the tool that scans it"
            : "write inside the project, or ask the user to approve this path"
      }
    };
  }
};

/**
 * Folders a call declares it reads outside the workspace. With a dialog the
 * middleware asks; without one the call is refused (a sub-agent's parent can
 * ask and run it itself).
 */
const readBoundary: PerCallGuard = {
  id: "read_boundary",
  evaluate(call, facts) {
    const paths = externalReadPaths(call.function.name, call.function.arguments);
    if (paths.length === 0 || facts.hasPermissionChannel) return undefined;
    const boundary = evaluateReadBoundary({
      paths,
      toolName: call.function.name,
      workspaceRoot: facts.workspaceRoot,
      allowedPathPrefixes: facts.readPrefixes()
    });
    if (boundary.decision === "allow") return undefined;
    return {
      verdict: {
        guardId: "path_boundary",
        refusal: boundaryRefusal(boundary),
        subject: boundary.subject,
        remedy: "read inside the project, or ask the user to attach the folder to this chat"
      }
    };
  }
};

/** A generic file write onto a spec-owned file. */
const rendererOwnedWrite: PerCallGuard = {
  id: "renderer_owned_write",
  evaluate(call, facts) {
    if (!facts.rules.checksRendererOwnedWrites) return undefined;
    if (!toolCallWritesFiles(call.function.name, call.function.arguments)) return undefined;
    const owned = rendererOwnedWriteRefusalForCall(call, new Set());
    if (!owned) return undefined;
    const { refusal, filePath } = owned;
    return { verdict: { guardId: "renderer_owned_write", refusal, subject: filePath } };
  }
};

/** An empty `workspace_create` over an existing file. */
const createOverExisting: PerCallGuard = {
  id: "create_over_existing",
  async evaluate(call, facts) {
    if (!facts.checksCreateOverExisting || call.function.name !== "workspace_create") {
      return undefined;
    }
    const target = perCallTargetPath(call, facts.rules);
    if (!target) return undefined;
    const relativePath = toWorkspaceRelativePath(target, facts.workspaceRoot);
    const refusal = await createOverExistingRefusal({
      workspaceRoot: facts.workspaceRoot,
      toolCall: call,
      relativePath
    });
    if (!refusal) return undefined;
    return {
      verdict: {
        guardId: "workspace_create_existing",
        refusal,
        subject: relativePath,
        arms: "create_on_existing"
      }
    };
  }
};

/**
 * Skill scopes are write boundaries: a plain `read_skill_file` or a workspace
 * read of the package is never refused by them.
 */
const skillWriteScope: PerCallGuard = {
  id: "skill_write_scope",
  evaluate(call, facts) {
    if (!toolCallWritesFiles(call.function.name, call.function.arguments)) return undefined;
    const refused = skillWriteScopeRefusal(
      call.function.name,
      call.function.arguments,
      facts.skillWorkspacePolicy
    );
    if (!refused) return undefined;
    const { guardId, refusal, subject } = refused;
    return { verdict: { guardId, refusal, subject } };
  }
};

export const PER_CALL_GUARDS: readonly PerCallGuard[] = [
  skillTool,
  ...SHELL_AND_EGRESS_GUARDS,
  parentGuardFacts,
  WRITE_REUSE_GUARD,
  writeBoundary,
  readBoundary,
  rendererOwnedWrite,
  createOverExisting,
  skillWriteScope
  // Slice scope is steer-only (no write firewall), so it is not a per-call guard.
];
