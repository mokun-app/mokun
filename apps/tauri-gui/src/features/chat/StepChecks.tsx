import type { JSX } from "react";
import type { StepDetailCheckView } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { fontStacks, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { FileLink, useFileLinkOpener } from "./markdown-file-link.js";

/** Where a failed test failed; a link into the editor when the runtime found the file. */
function CheckPlace({
  mode,
  place,
  url
}: {
  mode: ThemeMode;
  place: string;
  url: string | undefined;
}): JSX.Element {
  const onOpen = useFileLinkOpener();
  const linked = url !== undefined && onOpen !== null;
  return (
    <span
      style={{
        display: "block",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        color: paletteFor(mode).inkMuted,
        fontFamily: fontStacks.mono
      }}
    >
      {linked ? (
        <FileLink mode={mode} href={url} onOpen={onOpen}>
          {place}
        </FileLink>
      ) : (
        place
      )}
    </span>
  );
}

/** Checks, one line each: a pass/fail glyph, the label (code in monospace), a failed check's note and place below. */
export function StepChecks({
  mode,
  uiSize,
  checks
}: {
  mode: ThemeMode;
  uiSize: number;
  checks: StepDetailCheckView[];
}): JSX.Element {
  const palette = paletteFor(mode);
  const size = Math.max(11, uiSize - 1);
  return (
    <ul
      data-role="step-checks"
      style={{
        margin: 0,
        padding: 0,
        listStyle: "none",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        fontFamily: fontStacks.chrome,
        fontSize: size,
        lineHeight: 1.25
      }}
    >
      {checks.map((check, index) => (
        <li
          key={`${check.label}-${index}`}
          style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", columnGap: 6 }}
        >
          <span
            role="img"
            aria-label={uiText(
              check.passed ? "chat.stepDetail.checkPassed" : "chat.stepDetail.checkFailed"
            )}
            style={{
              display: "inline-flex",
              color: check.passed ? palette.success : palette.danger
            }}
          >
            <PhosphorGlyph id={check.passed ? "check-circle" : "x-circle"} size={size + 1} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span
              data-selectable=""
              title={check.label}
              style={{
                display: "block",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: palette.inkSecondary,
                ...(check.code ? { fontFamily: fontStacks.mono, fontSize: size - 1 } : {})
              }}
            >
              {check.label}
            </span>
            {check.note ? (
              <span
                data-selectable=""
                style={{ display: "block", color: palette.inkMuted, overflowWrap: "anywhere" }}
              >
                {check.note}
              </span>
            ) : null}
            {check.place ? <CheckPlace mode={mode} place={check.place} url={check.url} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
