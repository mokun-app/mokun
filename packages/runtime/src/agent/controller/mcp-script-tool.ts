/**
 * Controller half of `run_mcp_script` — the MCP task-tool family beside
 * `search_mcp_tools` / `call_mcp_tool` (`mcp-capability-tools.ts`). The program
 * runs in the sandbox (`tools/mcp-script-engine.ts`); each `mcp.call` it makes
 * is resolved exactly as a `call_mcp_tool` call (live tool, server's own input
 * schema, schema digest) and then runs as its bridged `mcp_<server>_<tool>`
 * call through the batch's nested-call channel, so the permission plane,
 * hooks and plan mode judge it as a native call and its result enters the
 * provenance ledger. Only the program's return value and logs reach the model.
 */

import { randomUUID } from "node:crypto";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { resolveMcpCapabilityCall } from "../mcp-capability-call.js";
import {
  runMcpScript,
  type McpScriptCall,
  type McpScriptCallAnswer,
  type McpScriptRun
} from "../../tools/mcp-script-engine.js";
import {
  currentNestedToolCalls,
  currentToolCallSignal,
  type NestedToolCalls
} from "../../utils/tool-call-context.js";
import { reportToolProgress } from "../../display-catalog/tool-progress.js";
import { asRecord } from "../../utils/unknown-record.js";
import {
  buildMcpCapabilityState,
  type McpCapabilityStateHost
} from "../composer/mcp-capability-tools.js";
import { isToolResultFailure } from "../../tools/tool-result/tool-result-outcome.js";

function parsedOutput(output: string): unknown {
  try {
    return JSON.parse(output) as unknown;
  } catch {
    return output;
  }
}

/** What a failed inner call tells the program: the envelope's error and code, else its text. */
function failureAnswer(output: string): McpScriptCallAnswer {
  const envelope = asRecord(parsedOutput(output));
  const schemaErrors = Array.isArray(envelope?.errors) ? envelope.errors.join("; ") : undefined;
  const message = [envelope?.error, schemaErrors, envelope?.hint].filter(
    (part): part is string => typeof part === "string" && part.trim() !== ""
  );
  return {
    ok: false,
    error: message.length > 0 ? message.join(" ") : output,
    ...(typeof envelope?.code === "string" ? { code: envelope.code } : {})
  };
}

function rejectionAnswer(result: Record<string, unknown>): McpScriptCallAnswer {
  return failureAnswer(JSON.stringify(result));
}

function answerScriptCall(
  host: McpCapabilityStateHost,
  nested: NestedToolCalls,
  nextCallId: () => string
): (call: McpScriptCall) => Promise<McpScriptCallAnswer> {
  return async (call) => {
    // Read per call: a server that went down mid-script is refused, not called.
    const verdict = resolveMcpCapabilityCall(
      buildMcpCapabilityState(host),
      { name: call.name, arguments: call.arguments },
      { inScript: true }
    );
    if (verdict.kind === "reject") return rejectionAnswer(verdict.result);
    if (verdict.kind === "connect") {
      return {
        ok: false,
        code: "needs_connection",
        error: `${verdict.connector.title} is not connected. Outside the script, call call_mcp_tool with name "${verdict.connector.name}" so the user can connect it.`
      };
    }
    const { resolved, argumentsJson } = verdict;
    reportToolProgress({ activity: resolved.qualifiedName });
    const inner: ProviderToolCall = {
      id: nextCallId(),
      type: "function",
      function: { name: resolved.tool.name, arguments: argumentsJson }
    };
    const output = await nested.run(inner, (args) => resolved.tool.execute(args));
    return isToolResultFailure(output, resolved.tool.name)
      ? failureAnswer(output)
      : { ok: true, value: parsedOutput(output) };
  };
}

function scriptResult(run: McpScriptRun): string {
  const failedCalls = run.calls
    .filter((call) => !call.ok)
    .map((call) => ({ name: call.name, ...(call.error ? { error: call.error } : {}) }));
  const common = {
    calls: run.calls.length,
    ...(failedCalls.length > 0 ? { failedCalls } : {}),
    ...(run.logs.length > 0 ? { logs: run.logs } : {})
  };
  if (run.ok) return JSON.stringify({ success: true, result: run.result ?? null, ...common });
  return JSON.stringify({
    success: false,
    code: "script_error",
    error: run.error ?? "unknown error",
    ...common,
    hint: "Fix the program and run it again. Tool names and input schemas come from search_mcp_tools."
  });
}

export async function runMcpScriptForTask(
  host: McpCapabilityStateHost,
  args: Record<string, unknown>
): Promise<string> {
  const code = typeof args.code === "string" ? args.code : "";
  if (!code.trim()) {
    return JSON.stringify({
      success: false,
      code: "invalid_arguments",
      error: "run_mcp_script requires code"
    });
  }
  const nested = currentNestedToolCalls();
  if (!nested) {
    return JSON.stringify({
      success: false,
      code: "unavailable",
      hint: "Integration scripts are not available in this context. Use call_mcp_tool."
    });
  }
  const scriptId = randomUUID();
  let sequence = 0;
  const run = await runMcpScript({
    code,
    signal: currentToolCallSignal(),
    onCall: answerScriptCall(host, nested, () => `${scriptId}:${++sequence}`)
  });
  return scriptResult(run);
}
