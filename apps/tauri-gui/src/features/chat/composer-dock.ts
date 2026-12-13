/**
 * The composer dock's one ordering rule: what waits above the card, most
 * urgent first. Only the top item (or the one the user switched to) is open;
 * the rest are tabs in its header. Pure — the dock component only renders it.
 */

export type DockKind = "permission" | "input" | "offline" | "provider" | "error" | "plan";

/** An answer the agent waits for outranks a notice; the plan only informs. */
export const DOCK_PRIORITY: ReadonlyArray<DockKind> = [
  "permission",
  "input",
  "offline",
  "provider",
  "error",
  "plan"
];

export interface DockResolution {
  /** Every present kind, most urgent first. */
  order: DockKind[];
  /** The open item; null when nothing waits. */
  active: DockKind | null;
  /** The remaining kinds, shown as header tabs. */
  tabs: DockKind[];
}

/** `picked` is the user's tab choice; it holds only while that kind is still present. */
export function resolveDock(
  present: ReadonlySet<DockKind>,
  picked: DockKind | null = null
): DockResolution {
  const order = DOCK_PRIORITY.filter((kind) => present.has(kind));
  const active = picked !== null && present.has(picked) ? picked : (order[0] ?? null);
  return { order, active, tabs: order.filter((kind) => kind !== active) };
}
