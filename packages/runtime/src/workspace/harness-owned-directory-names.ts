/** Directories Mokun owns inside a project; what that means for a path is `harness-owned-paths.ts`. */
export const HARNESS_OWNED_DIRECTORY_NAMES = [".codegraph", ".mokun"] as const;

/** What a team keeps in its repository from such a directory; the rest is local state. */
export const SHARED_HARNESS_ENTRIES: Readonly<
  Record<(typeof HARNESS_OWNED_DIRECTORY_NAMES)[number], readonly string[]>
> = {
  ".codegraph": [],
  ".mokun": [
    "agents/",
    "commands/",
    "hooks/",
    "hooks.json",
    "skills/",
    "skills-chat/",
    "skills-code/"
  ]
};
