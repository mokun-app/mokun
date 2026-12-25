import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  unlink,
  writeFile,
  appendFile
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { normalizeToolArgumentsJson } from "../agent/dialect/tool-arg-json.js";
import { AIRLOCK_CONVERTED_TOOLS } from "../agent/airlock/converted-tools.js";
import { adaptLegacyToolOutcome, presentToolOutcome } from "../agent/airlock/compatibility-shim.js";
import { normalizeSemanticToolArguments } from "../agent/airlock/semantic-normalizer.js";
import type { ToolOutcomePresentation } from "../agent/airlock/types.js";
import { validateIncidentFixture, safeFixturePath } from "./fixture-validator.js";
import { hashReplayValue } from "../agent/trace/trace-recorder.js";
import type {
  ReplayCallResult,
  ReplayExpectedOutcomeV1,
  ReplayReport,
  ReplayToolCallEventV1,
  ReplayToolResultEventV1
} from "../agent/trace/types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";

export async function runToolArgsReplay(
  fixtureValue: unknown,
  options: { keepWorkspace?: boolean; tempRoot?: string } = {}
): Promise<ReplayReport> {
  validateIncidentFixture(fixtureValue);
  const fixture = fixtureValue;
  const workspaceRoot = await mkdtemp(path.join(options.tempRoot ?? os.tmpdir(), "mokun-replay-"));
  await mkdir(path.join(workspaceRoot, "home"), { recursive: true, mode: 0o700 });
  try {
    for (const file of fixture.setupFiles)
      await writeFixtureFile(workspaceRoot, file.path, file.content);
    const results = new Map(
      fixture.events
        .filter((event): event is ReplayToolResultEventV1 => event.type === "tool_result")
        .map((event) => [event.callId, event])
    );
    const calls: ReplayCallResult[] = [];
    for (const call of fixture.events.filter(
      (event): event is ReplayToolCallEventV1 => event.type === "tool_call"
    )) {
      const expected = results.get(call.callId);
      calls.push(await replayOne(workspaceRoot, call, expected));
      if (expected?.workspaceDelta)
        await applyWorkspaceDelta(workspaceRoot, expected.workspaceDelta);
    }
    return {
      fixtureId: fixture.id,
      workspaceRoot,
      calls,
      matched: calls.every((call) => call.status === "matched" || call.status === "captured")
    };
  } finally {
    if (!options.keepWorkspace) await rm(workspaceRoot, { recursive: true, force: true });
  }
}

async function replayOne(
  workspaceRoot: string,
  call: ReplayToolCallEventV1,
  expected?: ReplayToolResultEventV1
): Promise<ReplayCallResult> {
  const normalized = normalizeToolArgumentsJson(call.normalizedArguments ?? call.rawArguments);
  if (call.mode === "captured" || call.mode === "forbidden_live") {
    if (!expected) {
      return {
        callId: call.callId,
        toolName: call.toolName,
        mode: call.mode,
        status: "invalid",
        error: "Captured result missing"
      };
    }
    // Even captured (non-live) tools push their recorded arguments and output
    // through the current airlock so the corpus asserts the 2.0 fidelity
    // outcome — this is what makes hollow-docx/slice/role regressions fail.
    const audit = auditAirlockOutcome(call, expected, normalized);
    return {
      callId: call.callId,
      toolName: call.toolName,
      mode: call.mode,
      status: audit.mismatch ? "mismatched" : "captured",
      expected: expected.output,
      ...(audit.presentation ? { airlockOutcome: audit.presentation } : {}),
      ...(audit.mismatch ? { outcomeMismatch: audit.mismatch } : {})
    };
  }
  let args: Record<string, unknown>;
  try {
    if (!normalized) throw new Error("Tool arguments are not a JSON object");
    args = JSON.parse(normalized) as Record<string, unknown>;
  } catch (error) {
    return {
      callId: call.callId,
      toolName: call.toolName,
      mode: call.mode,
      status: "invalid",
      error: String(error)
    };
  }
  try {
    const actual = await executeFixtureTool(workspaceRoot, call.toolName, args);
    const hashMatches = Boolean(expected) && hashReplayValue(actual) === expected?.outputHash;
    const audit = auditAirlockOutcome(
      call,
      { ...expected, output: actual } as ReplayToolResultEventV1 | undefined,
      normalized
    );
    return {
      callId: call.callId,
      toolName: call.toolName,
      mode: call.mode,
      status: hashMatches && !audit.mismatch ? "matched" : "mismatched",
      ...(expected ? { expected: expected.output } : {}),
      actual,
      ...(audit.presentation ? { airlockOutcome: audit.presentation } : {}),
      ...(audit.mismatch ? { outcomeMismatch: audit.mismatch } : {})
    };
  } catch (error) {
    return {
      callId: call.callId,
      toolName: call.toolName,
      mode: call.mode,
      status: "invalid",
      error: String(error)
    };
  }
}

/**
 * Recompute the airlock outcome for a recorded call against the current
 * fidelity pipeline and, when the fixture declares an `expectedOutcome`, assert
 * it. Only converted tools carry a meaningful outcome; other tools are skipped.
 */
function auditAirlockOutcome(
  call: ReplayToolCallEventV1,
  expected: ReplayToolResultEventV1 | undefined,
  normalizedArguments: string | null
): { presentation?: ToolOutcomePresentation; mismatch?: string } {
  if (!AIRLOCK_CONVERTED_TOOLS.has(call.toolName) || !expected) return {};
  let args: Record<string, unknown>;
  try {
    args = normalizedArguments ? (JSON.parse(normalizedArguments) as Record<string, unknown>) : {};
  } catch {
    args = {};
  }
  const semantic = normalizeSemanticToolArguments(call.toolName, args);
  const outcome = adaptLegacyToolOutcome(
    call.toolName,
    args,
    expected.output,
    semantic.normalizations
  );
  const presentation = presentToolOutcome(outcome);
  const mismatch = call.expectedOutcome
    ? checkExpectedOutcome(call.expectedOutcome, presentation, semantic.normalizations)
    : undefined;
  return { presentation, ...(mismatch ? { mismatch } : {}) };
}

function checkExpectedOutcome(
  expected: ReplayExpectedOutcomeV1,
  actual: ToolOutcomePresentation,
  normalizations: string[]
): string | undefined {
  if (actual.status !== expected.status) {
    return `expected outcome status "${expected.status}" but got "${actual.status}"`;
  }
  const droppedText = (actual.fidelity?.dropped ?? [])
    .map((entry) => `${entry.what} ${entry.why}`)
    .join(" | ");
  for (const needle of expected.droppedIncludes ?? []) {
    if (!droppedText.includes(needle)) {
      return `expected a dropped unit containing "${needle}" but got: ${droppedText || "<none>"}`;
    }
  }
  for (const rule of expected.normalizationsInclude ?? []) {
    if (!normalizations.includes(rule)) {
      return `expected normalization "${rule}" to fire but got: ${normalizations.join(", ") || "<none>"}`;
    }
  }
  return undefined;
}

async function executeFixtureTool(
  root: string,
  tool: string,
  args: Record<string, unknown>
): Promise<string> {
  if (tool === "workspace_pwd") return root;
  const relative = asScalarString(args.path, ".");
  const target = resolveInside(root, relative);
  if (tool === "workspace_read") return readFile(target, "utf8");
  if (tool === "workspace_ls") return JSON.stringify((await readdir(target)).sort());
  if (tool === "workspace_create") {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, asScalarString(args.content), "utf8");
    return JSON.stringify({ success: true, path: relative });
  }
  if (tool === "workspace_append") {
    await mkdir(path.dirname(target), { recursive: true });
    await appendFile(target, asScalarString(args.content), "utf8");
    return JSON.stringify({ success: true, path: relative });
  }
  throw new Error(`Tool ${tool} is not enabled for live replay`);
}

async function applyWorkspaceDelta(
  root: string,
  delta: NonNullable<ReplayToolResultEventV1["workspaceDelta"]>
): Promise<void> {
  for (const change of delta) {
    const target = resolveInside(root, change.path);
    if (change.operation === "delete")
      await unlink(target).catch((error: unknown) => {
        noteSuppressedError("replay-runner.applyWorkspaceDelta", error, "best-effort");
        return undefined;
      });
    else await writeFixtureFile(root, change.path, change.content);
  }
}

async function writeFixtureFile(root: string, relative: string, content: string): Promise<void> {
  const target = resolveInside(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, { encoding: "utf8", mode: 0o600 });
}

function resolveInside(root: string, relative: string): string {
  if (!safeFixturePath(relative) && relative !== ".")
    throw new Error(`Unsafe replay path: ${relative}`);
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`))
    throw new Error(`Replay path escapes workspace: ${relative}`);
  return resolved;
}
