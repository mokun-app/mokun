/** The words that turn an agent's grants into one sentence (`agent-runs/grant-summary.ts`). */
export interface AgentGrantWords {
  /** No grants: every action asks first. */
  none: string;
  /** The sentence around the clauses: `{clauses}` is the joined list. */
  frame: string;
  /** Between clauses, and before the last one. */
  separator: string;
  lastSeparator: string;
  /** A clause for every file / page / command, or for the named places (`{names}`). */
  readAny: string;
  readIn: string;
  editAny: string;
  editIn: string;
  deleteAny: string;
  deleteIn: string;
  searchWeb: string;
  fetchAny: string;
  fetchFrom: string;
  browserAny: string;
  browserOn: string;
  shellAny: string;
  shellRun: string;
  /** Connected services (`{names}`). */
  useServers: string;
  /** Rules the catalog has no class for: still allowed, so the sentence names them. */
  useOther: string;
  /** A grant as a short label without its folders, sites or commands (`{names}`: the service). */
  kindRead: string;
  kindEdit: string;
  kindDelete: string;
  kindSearch: string;
  kindFetch: string;
  kindBrowser: string;
  kindShell: string;
  kindServer: string;
  kindOther: string;
}
