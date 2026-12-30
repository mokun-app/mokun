import { deniedByUser } from "../../permissions/permission-resolution.js";
import { egressAskOf, withEgressApproval } from "../../tools/approval/egress-approval.js";
import { withExternalReadApproval } from "../../tools/approval/external-read-approval.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import {
  unsandboxedCodeNeedsApproval,
  withUnsandboxedCodeApproval
} from "../../tools/approval/unsandboxed-code-approval.js";
import {
  debugActionOf,
  debugLaunchLeavesSandbox,
  debugProgramLabel
} from "../../tools/debug-call.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { TOOL_EFFECTS } from "../../tools/tool-effects.js";
import { externalReadPaths } from "../policy/path-boundary-policy.js";
import { summarizeControlChanges } from "../../workspace/git-control-fingerprint.js";
import { withGitControlApproval } from "../../workspace/git-control-tripwire.js";
import {
  checkGitControl,
  gitRunsProjectCode,
  withHostGitApproval
} from "../../workspace/host-git.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { RiskTier } from "../../permissions/policy-engine.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { leavesSandbox, resolveGitCall } from "../../tools/tool-selectors.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { joinedPhrase, phrase } from "../../display-catalog/render-phrase.js";
import { resolveMcpRailTitle } from "../presentation/mcp-step-phrases.js";
import type { McpToolFacts } from "../../mcp/mcp-tool-ownership.js";
import { sessionMcpRule, sessionWebRule } from "../../permissions/session-shell-rules.js";
import { hostOf } from "../../permissions/redirect-admission.js";
import { declaredUrlTargets } from "../../tools/tool-arg-targets.js";
import type { PermissionRememberRule } from "./permission-ask-types.js";

/**
 * A question a call owes the user whatever the rules and the approval mode say,
 * because it reaches beyond what the sandbox holds: a URL that leaves this
 * machine (`tools/approval/egress-approval.ts`), or git running hooks, filters
 * and config commands the agent wrote (`workspace/git-control-tripwire.ts`). The
 * permission middleware asks it as a forced dialog and runs the call inside
 * `run`, which carries the answer to the handler — never a tool argument, so a
 * model cannot grant it to itself. An ask without a phrase forces no dialog:
 * the call's own risk tier asks; `run` only marks the call as one the
 * permission plane let through (git commit / push run on the host).
 */
export interface OwedAsk {
  phrase?: DisplayPhrase;
  /** What the model reads when the user says no, in place of the generic refusal. */
  declinedMessage?: string;
  /**
   * The chat-scoped answer the dialog may offer for this ask alone: a yes the
   * user gives for the rest of the chat. Absent → the ask is answered per call.
   */
  chatRule?: PermissionRememberRule;
  run: <T>(fn: () => Promise<T>) => Promise<T>;
}

/** What an MCP call's owed ask reads: the owning server's declarations and the chat's own answers. */
export interface McpOwedAskContext {
  facts?: McpToolFacts | undefined;
  /** The user already allowed this tool for the rest of the chat. */
  chatGranted: boolean;
}

const PUBLISH_DECLINED = deniedByUser(
  "The user declined: nothing was published. " +
    "Do not ask again or retry unless the user asks for it."
);

/**
 * An MCP tool its server does not declare read-only reaches past what the
 * sandbox holds, so the user answers it in every approval mode. `risk` is
 * "low" for a declared read-only tool and for one on the user's persistent
 * always-allow list. The question follows what the server declared:
 *
 * - `openWorldHint: false` without `destructiveHint`: it acts only inside its
 *   own system (a local session, a file the server owns), so nothing leaves
 *   this machine through it and the approval mode decides, with its
 *   persistent "always".
 * - otherwise: asked, worded by what it declared (deletes or overwrites, acts
 *   beyond this computer, or says nothing), and the user may answer it for the
 *   rest of the chat. Servers mark clicks and view changes destructive too,
 *   so a per-call answer for those would bring back a dialog on every call;
 *   a call that carries text the agent read still asks on its own.
 *
 * Only a declared hint counts: MCP's defaults for an unannotated tool are a
 * worst case, and the unknown case already asks.
 */
function mcpPublishOwedAsk(
  toolName: string,
  risk: RiskTier,
  mcp: McpOwedAskContext | undefined
): OwedAsk | undefined {
  if (risk === "low" || mcp?.chatGranted) return undefined;
  const facts = mcp?.facts;
  if (facts?.openWorld === false && !facts.destructive) return undefined;
  return {
    phrase: phrase(
      facts?.destructive
        ? "ask.permission.publish_mcp_destructive"
        : facts?.openWorld === true
          ? "ask.permission.publish_mcp_open_world"
          : "ask.permission.publish_mcp_write"
    ),
    declinedMessage: PUBLISH_DECLINED,
    // Named like the dialog's own tool line, so the button and the card say the same.
    chatRule: sessionMcpRule(toolName, resolveMcpRailTitle(toolName)),
    run: (fn) => fn()
  };
}

function egressOwedAsk(toolName: string, argumentsJson: string): OwedAsk | undefined {
  const ask = egressAskOf(toolName, argumentsJson);
  if (!ask) return undefined;
  const key =
    ask.kind === "signed_in_state"
      ? "ask.permission.egress_signed_in"
      : "ask.permission.egress_probe";
  return {
    phrase: phrase(key, { tool: toolName, url: ask.url }),
    run: (fn) => withEgressApproval(ask, fn)
  };
}

function gitControlOwedAsk(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined
): OwedAsk | undefined {
  const root = currentToolWorkspace()?.root ?? workspaceRoot;
  const call = resolveGitCall(toolName, parseNormalizedToolArguments(argumentsJson, { toolName }));
  if (!root || !call) return undefined;
  const change = checkGitControl(root);
  const hostRun = leavesSandbox(call);
  if (!change && !hostRun) return undefined;
  return {
    ...(change
      ? {
          phrase: phrase("ask.permission.git_control_changed", {
            tool: toolName,
            changes: summarizeControlChanges(change.changes)
          })
        }
      : {}),
    run: (fn) => {
      const approved = change ? () => withGitControlApproval(change, fn) : fn;
      return hostRun ? withHostGitApproval(approved) : approved();
    }
  };
}

/**
 * A commit that changes only local refs (the reflog keeps the old ones) in a
 * repository whose git starts nothing it names — no hook, no filter — and
 * whose control files are as accepted. Its risk tier does not ask; a push, a
 * PR or a commit that would run a hook on the host still does.
 */
export function gitCallIsInertLocalCommit(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined
): boolean {
  const root = currentToolWorkspace()?.root ?? workspaceRoot;
  const call = resolveGitCall(toolName, parseNormalizedToolArguments(argumentsJson, { toolName }));
  if (!root || call?.domain !== "commit") return false;
  return checkGitControl(root) === null && !gitRunsProjectCode(root);
}

/**
 * A tool that names a path to read outside the workspace (a read tool, or a row's
 * `externalReadArguments`): the path-boundary plane
 * asked for it (or a remembered folder answered), so the call carries that
 * approval to the handler. No phrase — the boundary owns the dialog.
 */
function externalReadOwedAsk(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined
): OwedAsk | undefined {
  const root = currentToolWorkspace()?.root ?? workspaceRoot;
  if (!root) return undefined;
  const outside = externalReadPaths(toolName, argumentsJson).flatMap((raw) => {
    const resolved = resolveWorkspaceToolPath(raw, root);
    return resolved.kind === "outside" ? [resolved.absolute] : [];
  });
  return outside.length > 0 ? { run: (fn) => withExternalReadApproval(outside, fn) } : undefined;
}

/**
 * Model-written code (`executesCode`) with no OS sandbox to contain it. A
 * call that supplies none (`code` / `script`) only reads, so it owes nothing.
 */
function unsandboxedCodeOwedAsk(toolName: string, argumentsJson: string): OwedAsk | undefined {
  if (TOOL_EFFECTS[toolName]?.executesCode !== true || !unsandboxedCodeNeedsApproval())
    return undefined;
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const supplied = ["code", "script"].some(
    (key) => typeof args[key] === "string" && args[key].trim().length > 0
  );
  if (!supplied) return undefined;
  return {
    phrase: phrase("ask.permission.unsandboxed_code", { tool: toolName }),
    run: withUnsandboxedCodeApproval
  };
}

/** A program the debugger can only start outside the sandbox; the yes holds for that start alone. */
function debugOwedAsk(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined
): OwedAsk | undefined {
  const root = currentToolWorkspace()?.root ?? workspaceRoot;
  if (toolName !== "debug_program" || !root) return undefined;
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  if (debugActionOf(args) !== "launch" || !debugLaunchLeavesSandbox(args, root)) return undefined;
  return {
    phrase: phrase("ask.permission.debug_outside_sandbox", { program: debugProgramLabel(args) }),
    run: withUnsandboxedCodeApproval
  };
}

/**
 * A document kept In context reaches every chat of the project and is
 * read-only for tools afterwards, so saving one is the user's call in every
 * approval mode.
 */
function projectDocumentOwedAsk(toolName: string, argumentsJson: string): OwedAsk | undefined {
  if (toolName !== "save_project_document") return undefined;
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const file = typeof args.path === "string" ? args.path.trim() : "";
  if (!file) return undefined;
  const given = typeof args.name === "string" ? args.name.trim() : "";
  return {
    phrase: phrase("ask.permission.save_project_document", {
      tool: toolName,
      name: given || path.basename(file),
      file
    }),
    declinedMessage: deniedByUser(
      "The user declined: the document was not saved to the project. " +
        "Do not ask again or retry unless the user asks for it."
    ),
    run: (fn) => fn()
  };
}

/**
 * A web tool runs on Mokun's side of the sandbox and asks nothing. For a host
 * the user would not open to a command that would undo the answer, so the same
 * host is asked there too, with a yes for the rest of the chat on offer.
 */
function refusedHostOwedAsk(
  toolName: string,
  argumentsJson: string,
  refusedHosts: readonly string[]
): OwedAsk | undefined {
  if (refusedHosts.length === 0) return undefined;
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const named = new Set(declaredUrlTargets(toolName, args).map((url) => hostOf(url)));
  const hosts = refusedHosts.filter((host) => named.has(host));
  if (hosts.length === 0) return undefined;
  return {
    phrase: phrase("ask.permission.refused_host", { tool: toolName, hosts: hosts.join(", ") }),
    chatRule: sessionWebRule(hosts),
    run: (fn) => fn()
  };
}

/** The branch a push without `branch` sends: the one `.git/HEAD` names, else `HEAD`. */
function currentBranchLabel(root: string | undefined): string {
  if (!root) return "HEAD";
  try {
    const head = readFileSync(path.join(root, ".git", "HEAD"), "utf8").trim();
    return head.startsWith("ref: refs/heads/") ? head.slice("ref: refs/heads/".length) : "HEAD";
  } catch (error) {
    noteSuppressedError("permission-owed-asks.current-branch", error, "probe");
    return "HEAD";
  }
}

/**
 * A call that publishes beyond this machine on the user's behalf: a git push
 * or PR create, or an MCP tool (`mcpPublishOwedAsk`). Every approval mode asks
 * it; none remembers it.
 */
function publishOwedAsk(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined,
  risk: RiskTier,
  mcp: McpOwedAskContext | undefined
): OwedAsk | undefined {
  if (toolName.startsWith("mcp_")) return mcpPublishOwedAsk(toolName, risk, mcp);
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  const call = resolveGitCall(toolName, args);
  const text = (key: string) => (typeof args[key] === "string" ? args[key].trim() : "");
  if (call?.domain === "push") {
    return {
      phrase: phrase("ask.permission.publish_git_push", {
        tool: toolName,
        branch: text("branch") || currentBranchLabel(currentToolWorkspace()?.root ?? workspaceRoot),
        remote: text("remote") || "origin"
      }),
      declinedMessage: PUBLISH_DECLINED,
      run: (fn) => fn()
    };
  }
  if (call?.domain === "pr_review" && call.operation === "create") {
    return {
      phrase: phrase("ask.permission.publish_git_pr", { tool: toolName, title: text("title") }),
      declinedMessage: PUBLISH_DECLINED,
      run: (fn) => fn()
    };
  }
  return undefined;
}

/**
 * The ask a call owes, or undefined when it stays inside what the sandbox
 * holds. A call owing several (code plus an outside read, no OS sandbox) gets
 * one dialog that names every reason and a `run` that nests every approval, so
 * a yes carries all of them to the handler.
 */
export function owedAskOf(
  toolName: string,
  argumentsJson: string,
  workspaceRoot: string | undefined,
  risk: RiskTier = "medium",
  mcp?: McpOwedAskContext,
  refusedHosts: readonly string[] = []
): OwedAsk | undefined {
  const asks = [
    egressOwedAsk(toolName, argumentsJson),
    gitControlOwedAsk(toolName, argumentsJson, workspaceRoot),
    externalReadOwedAsk(toolName, argumentsJson, workspaceRoot),
    unsandboxedCodeOwedAsk(toolName, argumentsJson),
    debugOwedAsk(toolName, argumentsJson, workspaceRoot),
    projectDocumentOwedAsk(toolName, argumentsJson),
    publishOwedAsk(toolName, argumentsJson, workspaceRoot, risk, mcp),
    refusedHostOwedAsk(toolName, argumentsJson, refusedHosts)
  ].filter((ask): ask is OwedAsk => ask !== undefined);
  const [first, ...rest] = asks;
  if (!first || rest.length === 0) return first;
  const joined = askPhrases(...asks.map((ask) => ask.phrase));
  const declinedMessage = asks.find((ask) => ask.declinedMessage)?.declinedMessage;
  return {
    ...(joined ? { phrase: joined } : {}),
    ...(declinedMessage ? { declinedMessage } : {}),
    run: <T>(fn: () => Promise<T>): Promise<T> =>
      asks.reduceRight<() => Promise<T>>((inner, ask) => () => ask.run(inner), fn)()
  };
}

/** One dialog text for every reason a forced ask is owed (data flow first). */
export function askPhrases(...phrases: (DisplayPhrase | undefined)[]): DisplayPhrase | undefined {
  const present = phrases.filter((entry): entry is DisplayPhrase => entry !== undefined);
  const [first, ...rest] = present;
  return first ? joinedPhrase("ask.layout.paragraphs", [first, ...rest]) : undefined;
}
