/** What an opened rail row (or run round) shows: the thoughts it carries, then each step's own detail body. */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { RowThoughts } from "./RowThoughts.js";
import { StepDetailBody } from "./StepDetailBody.js";
import type { RowBody } from "./step-body.js";
import { useStepDetailHost } from "./step-detail-host.js";
import { useStepImageHost } from "./step-image-host.js";

export function RowBodies({
  mode,
  uiSize,
  body,
  indent
}: {
  mode: ThemeMode;
  uiSize: number;
  body: RowBody;
  indent: number;
}): JSX.Element {
  const imageHost = useStepImageHost();
  const detailHost = useStepDetailHost();
  return (
    <div
      data-role="step-detail-body"
      style={{ marginInlineStart: indent, display: "flex", flexDirection: "column", gap: 6 }}
    >
      {body.thoughts ? <RowThoughts mode={mode} text={body.thoughts} uiSize={uiSize} /> : null}
      {body.bodies.map((part, index) => (
        <StepDetailBody
          key={part.messageId ?? index}
          mode={mode}
          uiSize={uiSize}
          body={part}
          imageHost={imageHost}
          fetchFull={detailHost?.fetchFull ?? null}
        />
      ))}
    </div>
  );
}
