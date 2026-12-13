import {
  chapterFromArgs,
  sideTaskFromArgs
} from "../../../agent/presentation/conversation-outline.js";

/**
 * `mark_chapter` / `suggest_side_task`. The step's presentation carries the
 * chapter or chip (built from the same args); the result only confirms.
 * Null when `name` is not handled here.
 */
export function handleConversationOutlineTool(
  name: string,
  args: Record<string, unknown>
): string | null {
  if (name === "mark_chapter") {
    const chapter = chapterFromArgs(args);
    if (!chapter)
      return JSON.stringify({ success: false, error: "mark_chapter requires a title." });
    return JSON.stringify({ success: true, chapter: chapter.title });
  }
  if (name === "suggest_side_task") {
    const task = sideTaskFromArgs(args);
    if (!task)
      return JSON.stringify({
        success: false,
        error: "suggest_side_task requires title and a self-contained prompt."
      });
    return JSON.stringify({
      success: true,
      suggested: task.title,
      note: "Shown to the user as a card they can start as a new session. Continue your current work."
    });
  }
  return null;
}
