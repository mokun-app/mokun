/**
 * The address of the end of a draft's raw source (the `mokun-design:` scheme
 * forwards `draft=1&source=1` for the staged page only): the draft's own frame
 * URL without its revision and load counters, so every revision asks the same
 * URL. Null when the frame does not show a draft.
 */

export function designDraftSourceUrl(frameSrc: string | null): string | null {
  if (!frameSrc) return null;
  const [base = "", query = ""] = (frameSrc.split("#", 1)[0] ?? "").split("?");
  return new URLSearchParams(query).get("draft") === "1" ? `${base}?draft=1&source=1` : null;
}
