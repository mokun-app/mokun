/** The refusal of a client that has not asked the user yet; one that never will shows `reason`. */
export function changedRefusal(changedFiles: string[]) {
  return {
    success: false as const,
    reason: `Changed since this chat last wrote them: ${changedFiles.join(", ")}. Restore in Mokun on your computer to overwrite or keep them.`,
    changedFiles
  };
}
