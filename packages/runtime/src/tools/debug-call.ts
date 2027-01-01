/**
 * What a `debug_program` call asks for, read once for the permission plane and the
 * handler: whether a start leaves the sandbox must have one answer.
 */

import path from "node:path";

import {
  debugAdapterFor,
  leavesSandbox,
  resolveDebugTarget,
  type DebugLaunchRequest
} from "../debugger/debug-target.js";
import type { DebugBreakpoint, DebugMove } from "../debugger/debug-session.js";
import { getShellSandboxRuntimeConfig } from "../sandbox/sandbox-runtime-config.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { canonicalExistingPath, validateSandbox } from "../workspace/guards.js";
import { unsandboxedCodeNeedsApproval } from "./approval/unsandboxed-code-approval.js";
import { normalizeSelector } from "./tool-selectors.js";

export const DEBUG_ACTIONS = [
  "launch",
  "breakpoints",
  "continue",
  "step",
  "pause",
  "variables",
  "evaluate",
  "stop"
] as const;

export type DebugAction = (typeof DEBUG_ACTIONS)[number];

const STEPS: Readonly<Record<string, DebugMove>> = {
  over: "next",
  into: "stepIn",
  out: "stepOut"
};

export function debugActionOf(args: Record<string, unknown>): DebugAction | undefined {
  const action = normalizeSelector(args.action);
  return DEBUG_ACTIONS.find((known) => known === action);
}

/** `step` without a direction goes over a call; undefined for a direction that does not exist. */
export function debugStepOf(args: Record<string, unknown>): DebugMove | undefined {
  return STEPS[normalizeSelector(args.step) || "over"];
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The real path of a file in the workspace: a debugger compares paths letter by letter. */
function workspaceFile(workspaceRoot: string, named: string): string {
  return canonicalExistingPath(validateSandbox(workspaceRoot, named));
}

export function debugLaunchOf(
  args: Record<string, unknown>,
  workspaceRoot: string
): DebugLaunchRequest {
  const program = textOf(args.program);
  const module = textOf(args.module);
  const cwd = textOf(args.working_directory);
  return {
    ...(program ? { program: workspaceFile(workspaceRoot, program) } : {}),
    ...(module ? { module } : {}),
    test: args.test === true,
    args: Array.isArray(args.args) ? args.args.map(String) : [],
    cwd: workspaceFile(workspaceRoot, cwd || "."),
    workspaceRoot: canonicalExistingPath(workspaceRoot)
  };
}

/** Whether this start runs the program without the OS sandbox around it, which only the user can allow. */
export function debugStartNeedsApproval(request: DebugLaunchRequest): boolean {
  const adapter = debugAdapterFor(request);
  if (adapter && leavesSandbox(adapter)) return getShellSandboxRuntimeConfig().mode !== "off";
  return unsandboxedCodeNeedsApproval();
}

/** {@link debugStartNeedsApproval} for raw arguments; a call the handler refuses asks nothing. */
export function debugLaunchLeavesSandbox(
  args: Record<string, unknown>,
  workspaceRoot: string
): boolean {
  try {
    const request = debugLaunchOf(args, workspaceRoot);
    return !("error" in resolveDebugTarget(request)) && debugStartNeedsApproval(request);
  } catch (error) {
    noteSuppressedError("debug-call.launch", error, "probe");
    return false;
  }
}

export function debugBreakpointsOf(value: unknown, workspaceRoot: string): DebugBreakpoint[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("breakpoints is a list of {file, line, condition?}");
  return value.map((entry: unknown, index) => {
    const fields = (entry !== null && typeof entry === "object" ? entry : {}) as Record<
      string,
      unknown
    >;
    const file = textOf(fields.file);
    const line = Number(fields.line);
    if (!file || !Number.isInteger(line) || line < 1) {
      throw new Error(`breakpoint ${index + 1} needs a file and a line number`);
    }
    const condition = textOf(fields.condition);
    return {
      file: workspaceFile(workspaceRoot, file),
      line,
      ...(condition ? { condition } : {})
    };
  });
}

/** How a dialog or a step names what is started. */
export function debugProgramLabel(args: Record<string, unknown>): string {
  return textOf(args.program) ? path.normalize(textOf(args.program)) : textOf(args.module);
}
