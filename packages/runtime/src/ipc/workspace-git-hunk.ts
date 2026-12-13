/**
 * Boundary check of the hunk body `discardWorkspaceGitHunk` hands to `git apply`.
 * The runtime writes the one file header itself, so the body may hold hunks and
 * nothing else: any further header line (`diff --git`, `---`/`+++`, rename or
 * mode lines) would let a client retarget the patch at a path of its choosing.
 */

/**
 * Characters of one hunk body in a request.
 * @provenance cap
 */
export const HUNK_BODY_MAX_CHARS = 1_000_000;

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

/** An error message, or null when `body` is a well-formed sequence of hunks. */
export function validateHunkBody(body: string): string | null {
  if (body.length > HUNK_BODY_MAX_CHARS) return "Hunk patch is too large";
  if (body.includes("\0")) return "Hunk patch contains a NUL byte";
  const lines = body.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length === 0) return "Hunk patch is empty";
  let oldLeft = 0;
  let newLeft = 0;
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (oldLeft === 0 && newLeft === 0) {
      const header = HUNK_HEADER.exec(line);
      if (!header) return "Hunk patch must consist of hunks only";
      oldLeft = header[1] === undefined ? 1 : Number(header[1]);
      newLeft = header[2] === undefined ? 1 : Number(header[2]);
      continue;
    }
    const marker = line[0];
    if (marker === "\\") continue;
    if (marker === "-") oldLeft -= 1;
    else if (marker === "+") newLeft -= 1;
    else if (marker === " " || line === "") {
      oldLeft -= 1;
      newLeft -= 1;
    } else return "Hunk patch must consist of hunks only";
    if (oldLeft < 0 || newLeft < 0) return "Hunk patch has more lines than its header declares";
  }
  return oldLeft === 0 && newLeft === 0 ? null : "Hunk patch ends inside a hunk";
}
