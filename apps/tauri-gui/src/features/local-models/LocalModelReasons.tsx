/** "Why this one?": what the suggested model takes of this computer's memory and what speaks for it. */

import { Fragment, type JSX, type RefObject } from "react";
import type { LocalLibraryView, LocalSuggestionRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { POPOVER_METRICS, PopoverPanel } from "../../ui/primitives/Popover.js";
import { paletteFor, roleStyle, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { memoryReason, suggestionReasons } from "./local-model-offer.js";
import { memoryOf, memoryShare } from "./local-model-text.js";
import { MemoryBar } from "./LocalModelParts.js";

/** @provenance design */
const WIDTH = 420;

export function LocalModelReasons({
  mode,
  suggestion,
  smaller,
  library,
  anchorRef,
  onClose
}: {
  mode: ThemeMode;
  suggestion: LocalSuggestionRow;
  /** It is the smaller of two suggestions. */
  smaller: boolean;
  library: LocalLibraryView | null;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const title = uiText(smaller ? "localModels.why.titleSmaller" : "localModels.why.title");
  return (
    <PopoverPanel
      mode={mode}
      label={title}
      width={WIDTH}
      arrowX={WIDTH - 48}
      anchorRef={anchorRef}
      onClose={onClose}
      style={{ top: `calc(100% + ${POPOVER_METRICS.arrowHeight + 4}px)`, right: -12 }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: 8 }}>
        <strong style={{ ...roleStyle("body", "semibold"), color: palette.ink }}>{title}</strong>
        {library ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span
              style={{
                display: "flex",
                justifyContent: "space-between",
                ...sizeStyle("bodySmall")
              }}
            >
              <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
                {uiText("localModels.memory")}
              </span>
              <span style={{ color: palette.inkMuted }}>
                {memoryShare(memoryOf(suggestion.memory), library.computer.totalMiB)}
              </span>
            </span>
            <MemoryBar
              mode={mode}
              memory={suggestion.memory}
              totalMiB={library.computer.totalMiB}
            />
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {memoryReason(suggestion)}
            </span>
          </div>
        ) : null}
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "max-content minmax(0, 1fr)",
            gap: "10px 12px",
            margin: 0,
            ...sizeStyle("bodySmall")
          }}
        >
          {suggestionReasons(suggestion).map((reason) => (
            <Fragment key={reason.title}>
              <dt style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
                {reason.title}
              </dt>
              <dd style={{ margin: 0, color: palette.inkSecondary }}>{reason.text}</dd>
            </Fragment>
          ))}
        </dl>
      </div>
    </PopoverPanel>
  );
}
