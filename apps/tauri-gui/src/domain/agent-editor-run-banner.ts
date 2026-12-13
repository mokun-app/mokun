/**
 * Whether the displayed chat is a run started from the Agents editor, and so
 * gets a fixed "back to editor" banner. The run origin says it: trigger
 * "test", `dryRun` for a preview whose writes were only listed.
 */

export interface EditorRunBanner {
  kind: "dry" | "test";
  /** The agent's handle: what "Back to editor" opens. */
  agent: string;
  title: string;
}

export function editorRunBanner(input: {
  origin: { agent: string; trigger: string; dryRun?: true } | undefined;
  /** The agent's display title, when it is known. */
  agentTitle: string | undefined;
}): EditorRunBanner | null {
  const { origin } = input;
  if (origin?.trigger !== "test") return null;
  return {
    kind: origin.dryRun ? "dry" : "test",
    agent: origin.agent,
    title: input.agentTitle || origin.agent
  };
}
