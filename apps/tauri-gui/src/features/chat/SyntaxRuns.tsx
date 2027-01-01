/** Code drawn in its syntax colors; the plain text while there are none. */

import type { JSX } from "react";
import { weights } from "../../ui/theme/tokens.js";
import type { SyntaxRun } from "../editor/editor-highlight.js";

export function SyntaxRuns({
  runs,
  text
}: {
  runs: readonly SyntaxRun[] | null | undefined;
  text: string;
}): JSX.Element {
  if (!runs) return <>{text}</>;
  return (
    <>
      {runs.map((run, index) => (
        <span
          key={index}
          style={{
            color: run.color,
            fontStyle: run.italic ? "italic" : undefined,
            fontWeight: run.bold ? weights.bold : undefined
          }}
        >
          {run.text}
        </span>
      ))}
    </>
  );
}
