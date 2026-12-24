/**
 * Resolve workspace_read seek semantics from tool args.
 *
 * Class of bug: models pass `anchor_line` + `limit` expecting
 * a window of N lines, but omitted mode auto-promoted to indentation — which
 * ignores `limit` and returns 1 line or an entire class. Mechanism:
 * - omitted mode + anchor_line without limit → indentation (semantic block)
 * - omitted mode + anchor_line with limit → slice at that line (honor limit)
 * - explicit mode always wins
 */

export type WorkspaceReadMode = "slice" | "indentation";

export interface ResolvedWorkspaceReadSeek {
  mode: WorkspaceReadMode | undefined;
  offset?: number;
  /** Pass indentation params only when mode is indentation. */
  useIndentation: boolean;
}

/**
 * `offset` and `limit` are 1-based counts: a model that sends 0 or a negative
 * number means "from the start" / "at least one line", not a shifted numbering.
 * Non-finite values fall back to the defaults.
 */
export function clampReadWindow(
  offset: number | undefined,
  limit: number | undefined,
  defaultLimit: number
): { offset: number; limit: number } {
  const whole = (value: number | undefined, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback;
  return { offset: whole(offset, 1), limit: whole(limit, defaultLimit) };
}

export function resolveWorkspaceReadSeek(args: {
  mode?: unknown;
  anchor_line?: unknown;
  offset?: unknown;
  limit?: unknown;
}): ResolvedWorkspaceReadSeek {
  const hasAnchorLine = typeof args.anchor_line === "number";
  const hasLimit = typeof args.limit === "number";
  const explicitMode: WorkspaceReadMode | undefined =
    args.mode === "slice" || args.mode === "indentation" ? args.mode : undefined;

  let mode: WorkspaceReadMode | undefined;
  if (explicitMode) {
    mode = explicitMode;
  } else if (hasAnchorLine) {
    mode = hasLimit ? "slice" : "indentation";
  }

  const requestedOffset =
    typeof args.offset === "number"
      ? args.offset
      : mode === "slice" && hasAnchorLine
        ? (args.anchor_line as number)
        : undefined;
  const offset =
    requestedOffset === undefined ? undefined : clampReadWindow(requestedOffset, 1, 1).offset;

  return {
    mode,
    ...(offset !== undefined ? { offset } : {}),
    useIndentation: mode === "indentation" && hasAnchorLine
  };
}
