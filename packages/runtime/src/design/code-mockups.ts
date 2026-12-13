/**
 * Where the code surface keeps design mockups (`.mokun/mockups/<name>/…`): the
 * one hidden subtree a preview serves (`ipc/document-preview.ts`) and the only
 * place a code session's page write is drafted live (`design-page-draft.ts`).
 */

/** The subtree below a workspace root, as exact, case-sensitive path segments. */
export const CODE_MOCKUPS_SEGMENTS: readonly string[] = [".mokun", "mockups"];

/** Whether root-relative `segments` lie strictly below the mockups subtree with no dot segment of their own. */
export function isCodeMockupSegments(segments: readonly string[]): boolean {
  const prefix = CODE_MOCKUPS_SEGMENTS;
  return (
    segments.length > prefix.length &&
    prefix.every((name, index) => segments[index] === name) &&
    !segments.slice(prefix.length).some((segment) => segment.startsWith("."))
  );
}
