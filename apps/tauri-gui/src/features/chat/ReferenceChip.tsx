/**
 * A picked reference (browser element) as a chip — Swift
 * `ReferenceChip`: accent target glyph, the element's `<tag>` in mono, what
 * it says, page + selector on hover. Removable in the composer, static above
 * a sent message.
 */

import type { JSX } from "react";
import {
  attachmentReferenceDetail,
  type AttachmentReferenceView
} from "../../domain/attachment-reference.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { fontStacks, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function ReferenceChip({
  mode,
  reference,
  onRemove
}: {
  mode: ThemeMode;
  reference: AttachmentReferenceView;
  onRemove?: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span data-reference-chip="" style={{ display: "inline-flex", maxWidth: "100%" }}>
      <Chip
        mode={mode}
        tone="accent"
        glyph="target"
        title={attachmentReferenceDetail(reference)}
        removeLabel={uiText("chat.reference.remove", {
          reference: reference.name ? `${reference.tag} ${reference.name}` : reference.tag
        })}
        {...(onRemove ? { onRemove } : {})}
      >
        <span style={{ fontFamily: fontStacks.mono }}>{`<${reference.tag}>`}</span>
        {reference.name ? (
          <span
            style={{
              color: palette.ink,
              maxWidth: 180,
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {reference.name}
          </span>
        ) : null}
      </Chip>
    </span>
  );
}
