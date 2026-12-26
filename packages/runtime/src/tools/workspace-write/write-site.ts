/** Where the files of a call land: the facts a path is resolved and read against. */
export interface WriteSite {
  workspaceRoot: string;
  /** The folder the user attached to the chat for writing: relative paths resolve there first. */
  workingFolder?: string | null | undefined;
}
