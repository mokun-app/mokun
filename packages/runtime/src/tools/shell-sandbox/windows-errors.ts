/** A srt-win library error (`WindowsSandboxError`) by its `code`, e.g. a command line past CreateProcess's limit. */
export function hasErrorCode(error: unknown, code: string): boolean {
  return (error as { code?: unknown } | null)?.code === code;
}
