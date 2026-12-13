import type { ChatClientProfile } from "../tools/chat-tool-profiles.js";
import { resolveChatToolSurface } from "../tools/chat-tool-profiles.js";
import {
  extractMentionedPolicyTools,
  resolveCodeMicroCorePins,
  resolveFullCodeSurfacePins
} from "./code-surface-policy.js";
import { resolveDiscoveryCorePins } from "./discovery-surface-policy.js";
import {
  isDemandDrivenRefresh,
  type ControllerTool,
  type PrepareControllerToolsContext
} from "./prepare-tools-shared.js";

/** The query-independent always-on name lists of one prepare. */
export interface AlwaysOnPins {
  /** Chat only: the fixed builtin surface plus loaded MCP. */
  chatAlwaysOn: string[] | undefined;
  codeCoreAlwaysOn: string[];
  codeIntentExtraAlwaysOn: string[];
}

const isCodegraphTool = (name: string): boolean =>
  name.startsWith("codegraph_") || name.includes("_codegraph_");

/**
 * `enable_mcp_server` is on the wire whenever MCP is configured; deferred
 * builtins are not pinned (they load through capability-call admission).
 */
function resolveChatAlwaysOn(args: {
  profile: ChatClientProfile;
  mcpTools: PrepareControllerToolsContext["mcpTools"];
  routerVisibleTools: ControllerTool[];
  mcpAlwaysOnNames: Set<string>;
  chatDeferredToolNames: ReadonlySet<string> | undefined;
}): string[] {
  const { mcpTools, routerVisibleTools, mcpAlwaysOnNames, chatDeferredToolNames } = args;
  return [
    ...resolveChatToolSurface(args.profile).filter((name) => !chatDeferredToolNames?.has(name)),
    ...((mcpTools?.length ?? 0) > 0 ? ["enable_mcp_server"] : []),
    ...routerVisibleTools.filter((t) => mcpAlwaysOnNames.has(t.name)).map((t) => t.name)
  ];
}

/** Code pins order and annotate the full capability pool; they never subset it. */
function resolveCodeAlwaysOn(args: {
  mcpTools: PrepareControllerToolsContext["mcpTools"];
  routerVisibleTools: ControllerTool[];
  availableCodeNames: Set<string>;
}): { core: string[]; intentExtra: string[] } {
  const { mcpTools, routerVisibleTools, availableCodeNames } = args;
  const codePins = resolveFullCodeSurfacePins();
  const availableCodePins = (names: readonly string[]) =>
    names.filter((name) => availableCodeNames.has(name));
  const codegraphAlwaysOn = routerVisibleTools
    .filter((t) => isCodegraphTool(t.name))
    .map((t) => t.name);
  const discoveryCorePins = resolveDiscoveryCorePins(routerVisibleTools.map((t) => t.name));
  const codeMicroCorePins = resolveCodeMicroCorePins(routerVisibleTools.map((t) => t.name));
  const core = [
    "web_search",
    // shell_exec is in CODE_MICRO_CORE; background-task control is the
    // `shell_task` frontdoor (legacy shell_read/wait/… are excluded).
    ...codeMicroCorePins,
    ...availableCodePins(["shell_task"]),
    ...availableCodePins(codePins.runtimePins),
    ...availableCodePins(codegraphAlwaysOn),
    // High-rung locate must survive MCP floods (Playwright pins, etc.).
    ...discoveryCorePins
  ];
  const intentExtra = [
    // With servers configured, `enable_mcp_server` is the model's only route to
    // a deferred integration: unpinned it could be reranked off a warm surface
    // and never come back.
    ...((mcpTools?.length ?? 0) > 0 ? ["enable_mcp_server"] : []),
    // Escape hatch when bootstrap run-goal detection misclassified the
    // request — must stay on the wire or the model cannot correct posture.
    "request_run_goal",
    ...availableCodePins(codePins.verifyPins),
    ...availableCodePins(codePins.planningPins),
    ...availableCodePins(codePins.demandPins)
  ];
  return { core, intentExtra };
}

/** No query-derived pins: the wording of a request never adds or removes a tool. */
export function resolveAlwaysOnPins(args: {
  isChatSurface: boolean;
  profile: ChatClientProfile;
  mcpTools: PrepareControllerToolsContext["mcpTools"];
  routerVisibleTools: ControllerTool[];
  mcpAlwaysOnNames: Set<string>;
  availableCodeNames: Set<string>;
  chatDeferredToolNames: ReadonlySet<string> | undefined;
}): AlwaysOnPins {
  const chatAlwaysOn = args.isChatSurface ? resolveChatAlwaysOn(args) : undefined;
  const code = args.isChatSurface
    ? { core: [] as string[], intentExtra: [] as string[] }
    : resolveCodeAlwaysOn(args);
  return {
    chatAlwaysOn,
    codeCoreAlwaysOn: code.core,
    codeIntentExtraAlwaysOn: code.intentExtra
  };
}

/** Names the diagnostics report as always-on, restricted to the offered surface, deduplicated. */
export function resolveAlwaysOnToolNames(
  alwaysOn: AlwaysOnPins,
  mcpAlwaysOnNames: Set<string>,
  availableCodeNames: Set<string>
): string[] {
  return (
    alwaysOn.chatAlwaysOn ?? [
      ...alwaysOn.codeCoreAlwaysOn,
      ...alwaysOn.codeIntentExtraAlwaysOn,
      ...mcpAlwaysOnNames
    ]
  )
    .filter((name) => availableCodeNames.has(name))
    .filter((name, index, names) => names.indexOf(name) === index);
}

export interface TurnPins {
  /** Correctness pins: they always enter the offered surface this turn. */
  turnAlwaysOnNames: Set<string>;
  /** Cold-start order pins; the code surface orders only by query-independent pins. */
  coldOrderPins: Set<string>;
}

/**
 * A user switch (sub-agents on mid-session) appends both schemas once at the
 * end. A demand-driven refresh also pins every capability-pool tool the
 * recovery query names; chat never widens from a mention.
 */
export function resolveTurnPins(args: {
  isChatSurface: boolean;
  rerankReason: string;
  query: string;
  alwaysOn: AlwaysOnPins;
  mcpAlwaysOnNames: Set<string>;
  offeredSubAgentToolNames: string[];
  routerVisibleTools: ControllerTool[];
}): TurnPins {
  const { alwaysOn, mcpAlwaysOnNames } = args;
  const turnAlwaysOnNames = new Set<string>([
    ...(alwaysOn.chatAlwaysOn ?? []),
    ...alwaysOn.codeCoreAlwaysOn,
    ...alwaysOn.codeIntentExtraAlwaysOn,
    ...mcpAlwaysOnNames,
    ...args.offeredSubAgentToolNames
  ]);
  const coldOrderPins = args.isChatSurface
    ? turnAlwaysOnNames
    : new Set<string>([
        ...alwaysOn.codeCoreAlwaysOn,
        ...alwaysOn.codeIntentExtraAlwaysOn,
        ...mcpAlwaysOnNames
      ]);
  if (!args.isChatSurface && isDemandDrivenRefresh(args.rerankReason)) {
    const capabilityNames = new Set(args.routerVisibleTools.map((tool) => tool.name));
    for (const name of extractMentionedPolicyTools(args.query, capabilityNames)) {
      turnAlwaysOnNames.add(name);
    }
  }
  return { turnAlwaysOnNames, coldOrderPins };
}
