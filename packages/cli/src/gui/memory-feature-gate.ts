/**
 * One owner for "does persistent memory run in this runtime": injection,
 * extraction, consolidation, the memory tools and the GUI's memory endpoints
 * all read the result per project (`memoryEnabledFor` in `project-context.ts`). Projects and code
 * workspaces always have memory; the general Mokun Chat space only after the
 * user opted in (Settings › Memory & search); a design project never has any.
 */
export function resolveMemoryFeatureEnabled(input: {
  isChatMode: boolean;
  genericChatSpace: boolean;
  /** The project is a Design tab design (`design` fact): no memory there. */
  designProject: boolean;
  settings: { chatSpaceMemoryEnabled?: boolean | undefined };
}): boolean {
  if (input.isChatMode && input.designProject) return false;
  if (!input.isChatMode || !input.genericChatSpace) return true;
  return input.settings.chatSpaceMemoryEnabled === true;
}
