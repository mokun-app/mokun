/**
 * The commits one `git action=commit` call asks for. The permission dialog, the
 * command rules, the step label and the handler all read the call through here,
 * so none of them can show fewer commits than the handler makes.
 */

export interface CommitRequest {
  message: string;
  paths: string[];
}

export function commitPaths(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
}

/**
 * The entries of `commits`, in the order they are made; undefined when the call
 * names a single commit. An entry that is not usable stays in the list, empty,
 * so the handler refuses it by its position.
 */
export function plannedCommits(args: Record<string, unknown>): CommitRequest[] | undefined {
  if (!Array.isArray(args.commits) || args.commits.length === 0) return undefined;
  return args.commits.map((entry: unknown) => {
    const fields = (entry !== null && typeof entry === "object" ? entry : {}) as Record<
      string,
      unknown
    >;
    return {
      message: typeof fields.message === "string" ? fields.message.trim() : "",
      paths: commitPaths(fields.paths)
    };
  });
}
