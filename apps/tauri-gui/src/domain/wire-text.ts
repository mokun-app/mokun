/** A string a wire field carries, absent when it is blank. */
export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
