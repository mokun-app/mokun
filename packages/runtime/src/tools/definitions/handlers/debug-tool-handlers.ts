/** `debug_program`: a program under a real debugger, one per chat (`debugger/`). */

import type { DebugSessionHost } from "../../../debugger/debug-session-host.js";
import type { DebugReport } from "../../../debugger/debug-session.js";
import { resolveDebugTarget } from "../../../debugger/debug-target.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { codeOutsideSandboxApproved } from "../../approval/unsandboxed-code-approval.js";
import {
  DEBUG_ACTIONS,
  debugActionOf,
  debugBreakpointsOf,
  debugLaunchOf,
  debugStartNeedsApproval,
  debugStepOf,
  type DebugAction
} from "../../debug-call.js";

/**
 * How long a call waits for the program to stop unless it says otherwise.
 * @provenance design
 */
const DEFAULT_WAIT_SECONDS = 10;
/** @provenance cap */
const MAX_WAIT_SECONDS = 120;

export interface DebugToolDeps {
  /** The chat's debugger; absent where a run has no chat to keep it in. */
  debugSessions?: DebugSessionHost | undefined;
}

type DebugAnswer = Record<string, unknown>;

function waitMsOf(args: Record<string, unknown>): number {
  const seconds = typeof args.wait_seconds === "number" ? args.wait_seconds : DEFAULT_WAIT_SECONDS;
  return Math.min(Math.max(seconds, 0), MAX_WAIT_SECONDS) * 1000;
}

function frameOf(args: Record<string, unknown>): number {
  return typeof args.frame === "number" ? args.frame : 0;
}

async function launch(
  args: Record<string, unknown>,
  workspaceRoot: string,
  host: DebugSessionHost
): Promise<DebugAnswer> {
  const request = debugLaunchOf(args, workspaceRoot);
  const target = resolveDebugTarget(request);
  if ("error" in target) throw new Error(target.error);
  const approved = codeOutsideSandboxApproved();
  if (debugStartNeedsApproval(request) && !approved) {
    throw new Error(
      "this program can only be debugged outside the sandbox, which the user has to approve; this run has no way to ask. Tell the user instead of retrying."
    );
  }
  const breakpoints = debugBreakpointsOf(args.breakpoints, workspaceRoot);
  let started: Awaited<ReturnType<DebugSessionHost["start"]>>;
  try {
    started = await host.start({
      target,
      workspaceRoot: request.workspaceRoot,
      breakpoints,
      // Only an adapter that cannot work inside the sandbox leaves it.
      approvedOutsideSandbox: approved && debugStartNeedsApproval(request)
    });
  } catch (error) {
    throw new Error(
      `${unknownErrorMessage(error)}. If the debugger is not installed: ${target.installHint}`,
      { cause: error }
    );
  }
  const report = await started.session.report(waitMsOf(args), currentToolCallSignal());
  return {
    ...(started.breakpoints.length > 0 ? { breakpoints: started.breakpoints } : {}),
    ...(await host.settle(report))
  };
}

async function run(
  action: DebugAction,
  args: Record<string, unknown>,
  workspaceRoot: string,
  host: DebugSessionHost
): Promise<DebugAnswer> {
  const settled = async (report: Promise<DebugReport>): Promise<DebugAnswer> =>
    host.settle(await report);
  const signal = currentToolCallSignal();
  switch (action) {
    case "launch":
      return launch(args, workspaceRoot, host);
    case "breakpoints": {
      const breakpoints = debugBreakpointsOf(args.breakpoints, workspaceRoot);
      return { breakpoints: await host.current().setBreakpoints(breakpoints) };
    }
    case "continue":
      return settled(host.current().move("continue", waitMsOf(args), signal));
    case "step": {
      const step = debugStepOf(args);
      if (!step) throw new Error("step is over, into or out");
      return settled(host.current().move(step, waitMsOf(args), signal));
    }
    case "pause":
      return settled(host.current().pause(waitMsOf(args), signal));
    case "variables":
      return { locals: await host.current().variables(frameOf(args)) };
    case "evaluate": {
      const expression = typeof args.expression === "string" ? args.expression : "";
      if (!expression.trim()) throw new Error("evaluate needs an expression");
      return { value: await host.current().evaluate(expression, frameOf(args)) };
    }
    case "stop":
      return { state: (await host.stop()) ? "ended" : "nothing was being debugged" };
  }
}

/** Dispatch the `debug_program` tool. Returns null when `name` is not handled here. */
export async function handleDebugTool(
  name: string,
  args: Record<string, unknown>,
  workspaceRoot: string,
  deps: DebugToolDeps
): Promise<string | null> {
  if (name !== "debug_program") return null;
  const failure = (error: string): string => JSON.stringify({ success: false, error });
  const action = debugActionOf(args);
  if (!action) return failure(`debug_program requires action ${DEBUG_ACTIONS.join("|")}`);
  if (!deps.debugSessions) return failure("the debugger is not available in this run");
  try {
    const answer = await run(action, args, workspaceRoot, deps.debugSessions);
    return JSON.stringify({ success: true, ...answer });
  } catch (error) {
    return failure(unknownErrorMessage(error));
  }
}
