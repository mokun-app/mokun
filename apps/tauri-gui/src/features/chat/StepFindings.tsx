import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import type { StepDetailListView } from "../../domain/presentation.js";
import { StepRecordList } from "./StepDetailParts.js";

/** The listed records, then what a research run found. */
export function StepListing({
  mode,
  uiSize,
  list,
  findings
}: {
  mode: ThemeMode;
  uiSize: number;
  list: StepDetailListView | undefined;
  findings: string[] | undefined;
}): JSX.Element {
  return (
    <>
      {list ? <StepRecordList mode={mode} uiSize={uiSize} list={list} /> : null}
      {findings ? <StepFindings mode={mode} uiSize={uiSize} findings={findings} /> : null}
    </>
  );
}

/** What a research run found, one line each under a quiet heading (Swift `StepFindingsList`). */
function StepFindings({
  mode,
  uiSize,
  findings
}: {
  mode: ThemeMode;
  uiSize: number;
  findings: string[];
}): JSX.Element {
  return (
    <div
      data-role="step-findings"
      data-selectable=""
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        fontFamily: fontStacks.chrome,
        fontSize: Math.max(11, uiSize - 1),
        lineHeight: 1.25,
        color: paletteFor(mode).inkMuted,
        overflowWrap: "anywhere"
      }}
    >
      <strong>{uiText("chat.stepDetail.keyFindings")}</strong>
      {findings.map((finding, index) => (
        <span key={index}>{finding}</span>
      ))}
    </div>
  );
}
