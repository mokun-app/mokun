/** A block of the expanded row a result fills (`StepDetail`). */
export type DisplayBlock = "facts" | "checks" | "list" | "output" | "images";

/**
 * One invented result of a builtin tool and the blocks its display card draws from it. Declared in
 * the `.display-examples.ts` file beside the tool's `.display.ts`; the display inventory test runs
 * every example through the real detail builder.
 */
export interface ToolDisplayExample {
  /** The tool's result as it returns it on success (JSON or text), with made-up content. */
  success: string;
  args?: Record<string, unknown>;
  /** The blocks the success result fills; empty for a tool whose row says it all. */
  shows: readonly DisplayBlock[];
  /** The collapsed row's result phrase of the success example, in the base language; absent for a tool with none. */
  outcome?: string;
  /** A failed result in the tool's own failure shape; a generic JSON failure is used when absent. */
  failure?: string;
}

export type ToolDisplayExamples = Readonly<Record<string, ToolDisplayExample>>;
