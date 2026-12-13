/**
 * The Overview as a table of contents: which sections show (an empty one is left out), the count in
 * each header and the per-chat open/closed state. Pure — the panel reads these values.
 */

export type OverviewSectionId = "plan" | "files" | "library" | "sources";

/** Sources start closed; plan, files and library start open. */
const DEFAULT_OPEN: Record<OverviewSectionId, boolean> = {
  plan: true,
  files: true,
  library: true,
  sources: false
};

export type OverviewOpenState = Readonly<
  Record<string, Readonly<Partial<Record<OverviewSectionId, boolean>>>>
>;

/** Key for a chat without a session id (the empty start screen). */
const NO_CHAT = "";

export function overviewSectionOpen(
  state: OverviewOpenState,
  chatId: string | null,
  id: OverviewSectionId
): boolean {
  return state[chatId ?? NO_CHAT]?.[id] ?? DEFAULT_OPEN[id];
}

/** The state with one section opened or closed; the same reference when nothing changes. */
export function overviewSectionSet(
  state: OverviewOpenState,
  chatId: string | null,
  id: OverviewSectionId,
  open: boolean
): OverviewOpenState {
  if (overviewSectionOpen(state, chatId, id) === open) return state;
  const key = chatId ?? NO_CHAT;
  return { ...state, [key]: { ...state[key], [id]: open } };
}

export interface OverviewCounts {
  /** Plan steps listed (cancelled ones too). The composer dock keeps the live progress count. */
  planSteps: number;
  /** This chat's files, and the project library's. */
  files: number;
  library: number;
  sources: number;
}

export interface OverviewSectionHeading {
  id: OverviewSectionId;
  /** The header's count: a number for files, library and sources; the plan has none. */
  count?: string;
}

/** The sections that have something to show, in order, each with its header count. */
export function overviewSectionHeadings(counts: OverviewCounts): OverviewSectionHeading[] {
  const headings: OverviewSectionHeading[] = [];
  if (counts.planSteps > 0) {
    headings.push({ id: "plan" });
  }
  if (counts.files > 0) headings.push({ id: "files", count: String(counts.files) });
  if (counts.library > 0) headings.push({ id: "library", count: String(counts.library) });
  if (counts.sources > 0) headings.push({ id: "sources", count: String(counts.sources) });
  return headings;
}
