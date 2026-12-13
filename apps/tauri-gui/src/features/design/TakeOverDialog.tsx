/**
 * "Take over the newer version" / "Which version do you want to keep?": the
 * sheet a copied page's "Newer version in …" chip opens. The words, buttons and
 * rows come from `takeOverSheetModel`; this draws them. Escape is "Not now"
 * (the dialog names its question for a screen reader), and "Details per
 * element" folds the list where a single conflict can be decided the other way.
 * Reference: `Design/TakeOverSheet.swift`.
 */

import { useState, type JSX } from "react";
import type { TakeOverPhase } from "../../app/use-take-over.js";
import {
  takeOverSheetModel,
  type TakeOverButtonId,
  type TakeOverDetailRow,
  type TakeOverPick
} from "../../domain/design-take-over-sheet.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export interface TakeOverDialogProps {
  mode: ThemeMode;
  phase: TakeOverPhase;
  /** The source in the chip's words: the button that keeps its version. */
  from: string;
  onPick: (id: string, pick: TakeOverPick) => void;
  onAnswer: (button: TakeOverButtonId) => void;
  /** "Not now", Escape and the close button. */
  onClose: () => void;
}

function DetailRow(props: {
  mode: ThemeMode;
  row: TakeOverDetailRow;
  onPick: (pick: TakeOverPick) => void;
}): JSX.Element {
  const { mode, row } = props;
  const palette = paletteFor(mode);
  const who = uiText(row.side === "ours" ? "designTakeOver.yours" : "designTakeOver.newerVersion");
  return (
    <li
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 0",
        ...sizeStyle("body", "medium"),
        color: palette.ink
      }}
    >
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {row.label}
        <span style={{ color: palette.inkMuted }}> · {row.action}</span>
      </span>
      {row.conflict ? (
        <SegmentedControl<TakeOverPick>
          mode={mode}
          label={`${uiText("designTakeOver.decide")}: ${row.label}`}
          value={row.pick}
          onChange={props.onPick}
          segments={[
            {
              value: "theirs",
              label: uiText("designTakeOver.newerVersion"),
              title: uiText("designTakeOver.newerVersion")
            },
            {
              value: "ours",
              label: uiText("designTakeOver.yours"),
              title: uiText("designTakeOver.yours")
            }
          ]}
        />
      ) : (
        <span style={{ color: palette.inkMuted }}>{who}</span>
      )}
    </li>
  );
}

function Body(props: TakeOverDialogProps): JSX.Element | null {
  const { mode, phase } = props;
  const palette = paletteFor(mode);
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (phase.kind === "loading") {
    return (
      <div
        role="status"
        style={{ display: "flex", alignItems: "center", ...sizeStyle("body"), color: palette.ink }}
      >
        <Spinner size="small" gap={8} />
        {uiText("designTakeOver.loading")}
      </div>
    );
  }
  if (phase.kind === "failed") return <InlineError mode={mode}>{phase.message}</InlineError>;
  const model = takeOverSheetModel(phase.preview, props.from, phase.picks);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ ...sizeStyle("body"), color: palette.ink }}>
        {model.summary.map((line) => (
          <p key={line} style={{ margin: "0 0 4px" }}>
            {line}
          </p>
        ))}
      </div>
      {model.details.length > 0 ? (
        <div>
          <button
            type="button"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: 0,
              ...sizeStyle("body", "medium"),
              color: palette.inkSecondary
            }}
          >
            <PhosphorGlyph
              id={detailsOpen ? "caret-down" : "caret-right"}
              size={iconSizes.chevron}
            />
            {uiText("designTakeOver.details")}
          </button>
          {detailsOpen ? (
            <>
              <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
                {model.details.map((row) => (
                  <DetailRow
                    key={row.id}
                    mode={mode}
                    row={row}
                    onPick={(pick) => props.onPick(row.id, pick)}
                  />
                ))}
              </ul>
              {model.truncated ? (
                <p style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                  {uiText("designTakeOver.more")}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      <p style={{ margin: 0, ...sizeStyle("caption"), color: palette.inkMuted }}>{model.note}</p>
      {phase.error ? <InlineError mode={mode}>{phase.error}</InlineError> : null}
    </div>
  );
}

export function TakeOverDialog(props: TakeOverDialogProps): JSX.Element {
  const { mode, phase } = props;
  const model =
    phase.kind === "ready" ? takeOverSheetModel(phase.preview, props.from, phase.picks) : null;
  const working = phase.kind === "ready" && phase.working;
  return (
    <Dialog
      mode={mode}
      title={model?.title ?? uiText("designTakeOver.title")}
      glyph="arrow-square-out"
      onClose={props.onClose}
      dismissible={!working}
      width={480}
      footer={
        model ? (
          model.buttons.map((button) => (
            <Button
              key={button.id}
              mode={mode}
              variant={button.primary ? "primary" : "secondary"}
              disabled={working}
              onClick={() => props.onAnswer(button.id)}
            >
              {button.label}
            </Button>
          ))
        ) : (
          <Button mode={mode} variant="secondary" onClick={props.onClose}>
            {uiText("designTakeOver.notNow")}
          </Button>
        )
      }
    >
      <Body {...props} />
    </Dialog>
  );
}
