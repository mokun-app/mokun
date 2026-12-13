/**
 * Tools whose successful result is the file's own text, unwrapped. Its body
 * says nothing about the call, so `classifyToolResultOutcome` trusts only what
 * the handler emits on purpose (`Failed:` chrome, the failure envelope, a
 * policy block) and never an `error` / `success` key or lead line that the
 * content happens to carry. A leaf module: the classifier sits below the tool
 * effects registry in the import graph.
 */
const CONTENT_RETURNING_TOOLS: ReadonlySet<string> = new Set([
  "workspace_read",
  "workspace_read_skeleton",
  "workspace_read_symbol"
]);

export function returnsToolContent(toolName: string): boolean {
  return CONTENT_RETURNING_TOOLS.has(toolName);
}
