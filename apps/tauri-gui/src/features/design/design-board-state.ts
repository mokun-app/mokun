/**
 * What `getDesignBoard` answered, as the board shows it: the whiteboard file
 * to open, how many of its pages no longer exist (kept as markers, never
 * dropped), how many the runtime left off a very large design and how many
 * pages are kept off the board on purpose (`hidden`), and its `flows` — the
 * arrows a presentation follows (`domain/design-flow-order.ts`).
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { NO_FLOWS, type BoardFlows } from "../../domain/design-flow-order.js";
import { isRecord } from "../../domain/is-record.js";

export type DesignBoardState =
  | { status: "loading" }
  | { status: "failed" }
  | {
      status: "ready";
      path: string;
      missing: number;
      omitted: number;
      hidden: number;
      flows: BoardFlows;
    };

function readFlows(value: unknown): BoardFlows {
  if (!isRecord(value)) return NO_FLOWS;
  const tiles = (Array.isArray(value.tiles) ? value.tiles : []).filter(
    (tile: unknown): tile is string => typeof tile === "string"
  );
  const arrows = (Array.isArray(value.arrows) ? value.arrows : []).flatMap((arrow: unknown) =>
    isRecord(arrow) && typeof arrow.from === "string" && typeof arrow.to === "string"
      ? [{ from: arrow.from, to: arrow.to }]
      : []
  );
  return { tiles, arrows };
}

export function readDesignBoard(outcome: ExecuteOutcome): DesignBoardState {
  if (outcome.kind !== "ok") return { status: "failed" };
  const result = isRecord(outcome.result) ? outcome.result : {};
  if (result.success !== true || typeof result.path !== "string" || !result.path) {
    return { status: "failed" };
  }
  return {
    status: "ready",
    path: result.path,
    missing: Array.isArray(result.missing) ? result.missing.length : 0,
    omitted: typeof result.omitted === "number" ? result.omitted : 0,
    hidden: Array.isArray(result.hidden) ? result.hidden.length : 0,
    flows: readFlows(result.flows)
  };
}
