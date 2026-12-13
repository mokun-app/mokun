/**
 * An unclosed code fence at the end of a streamed answer, painted as the same
 * code block the parsed fence becomes but without parsing: the growing text is
 * the only thing that changes per frame.
 */

import type { JSX } from "react";
import { InlineCode } from "./MarkdownBlocks.js";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock.js";
import { openFenceParts } from "./streaming-markdown-blocks.js";

export function MarkdownOpenFence({ tail }: { tail: string }): JSX.Element {
  const { language, code } = openFenceParts(tail);
  return (
    <MarkdownCodeBlock language={language || null} kind="code" source={code}>
      <InlineCode className={language ? `language-${language}` : undefined}>
        {code ? `${code}\n` : ""}
      </InlineCode>
    </MarkdownCodeBlock>
  );
}
