import {
  hasExecutableTool,
  isDemandDrivenRefresh,
  type ControllerTool
} from "./prepare-tools-shared.js";
import type { TurnPins } from "./prepare-tools-pins.js";

/**
 * Chat: fixed chat builtins plus loaded MCP. Code: the full capability pool
 * minus the deferred long tail, no topN truncation. Canonical
 * `routerVisibleTools` order, so the serialized schema does not reshuffle when
 * membership is unchanged.
 */
function selectCanonicalSurface(
  routerVisibleTools: ControllerTool[],
  turnAlwaysOnNames: Set<string>,
  isChatSurface: boolean,
  deferredToolNames: ReadonlySet<string> | undefined
): ControllerTool[] {
  const selectedRouterTools = isChatSurface
    ? routerVisibleTools.filter(
        (tool) => turnAlwaysOnNames.has(tool.name) && hasExecutableTool(tool)
      )
    : routerVisibleTools.filter(
        (tool) => hasExecutableTool(tool) && !deferredToolNames?.has(tool.name)
      );
  const canonicalToolIndex = new Map(routerVisibleTools.map((tool, i) => [tool.name, i]));
  selectedRouterTools.sort(
    (a, b) => (canonicalToolIndex.get(a.name) ?? 0) - (canonicalToolIndex.get(b.name) ?? 0)
  );
  return selectedRouterTools;
}

/**
 * Within a session the surface is monotonic: never drop, only add, and add at
 * the END so previously sent bytes keep their offsets. The block sits at the
 * FRONT of the prefix, so every addition re-prefills the conversation: once the
 * session has a surface, only a correctness pin or a demand-driven refresh may
 * add. A tool that vanished from `routerVisibleTools` (disconnected MCP server)
 * is not resurrected — it could not be executed.
 */
function applyMonotonicGrowth(args: {
  routerVisibleTools: ControllerTool[];
  selectedRouterTools: ControllerTool[];
  turnAlwaysOnNames: Set<string>;
  coldOrderPins: Set<string>;
  rerankReason: string;
  sessionExposedToolNames: readonly string[] | undefined;
}): ControllerTool[] {
  const { selectedRouterTools, turnAlwaysOnNames, coldOrderPins } = args;
  const availableByName = new Map(
    args.routerVisibleTools.filter(hasExecutableTool).map((tool) => [tool.name, tool])
  );
  const keptFromSession = (args.sessionExposedToolNames ?? [])
    .map((name) => availableByName.get(name))
    .filter((tool): tool is ControllerTool => tool !== undefined);
  const alreadyExposed = new Set(keptFromSession.map((tool) => tool.name));
  const hasWarmSurface = alreadyExposed.size > 0;
  const demandDrivenRefresh = isDemandDrivenRefresh(args.rerankReason);
  const monotonicCandidates = [
    ...keptFromSession,
    ...selectedRouterTools.filter(
      (tool) =>
        !alreadyExposed.has(tool.name) &&
        (!hasWarmSurface || demandDrivenRefresh || turnAlwaysOnNames.has(tool.name))
    )
  ];
  // Pins first only while the surface is cold: on a warm follow-up the session
  // order IS the cached tool-block prefix, and demand-driven admissions still
  // append at the END.
  return hasWarmSurface
    ? monotonicCandidates
    : [
        ...monotonicCandidates.filter((tool) => coldOrderPins.has(tool.name)),
        ...monotonicCandidates.filter((tool) => !coldOrderPins.has(tool.name))
      ];
}

/** The tool block of this prepare, in wire order. */
export function selectMonotonicTools(
  args: TurnPins & {
    routerVisibleTools: ControllerTool[];
    isChatSurface: boolean;
    rerankReason: string;
    sessionExposedToolNames: readonly string[] | undefined;
    deferredToolNames: ReadonlySet<string> | undefined;
  }
): ControllerTool[] {
  const selectedRouterTools = selectCanonicalSurface(
    args.routerVisibleTools,
    args.turnAlwaysOnNames,
    args.isChatSurface,
    args.deferredToolNames
  );
  return applyMonotonicGrowth({ ...args, selectedRouterTools });
}
