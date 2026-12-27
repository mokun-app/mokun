/**
 * The Canvas panel of "Compare with the running app": the address field with
 * the addresses used before, then — as the runtime answered — a progress line,
 * the question about a host that is not this computer, the failure, or the
 * mockup and the running app side by side with the differences in plain words.
 * State lives in `use-canvas-compare.tsx`; this only draws it.
 */

import type { CSSProperties, JSX } from "react";
import { differenceLine, type CompareOutcome } from "../../domain/compare-app.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextField } from "../../ui/primitives/TextField.js";
import {
  layers,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export type CompareStatus =
  | { phase: "idle" }
  | { phase: "running" }
  | { phase: "confirm"; host: string }
  | { phase: "failed"; message: string }
  | { phase: "done"; outcome: Extract<CompareOutcome, { kind: "compared" }> };

export interface CanvasCompareViewProps {
  mode: ThemeMode;
  address: string;
  /** Addresses compared before in this workspace, newest first. */
  remembered: readonly string[];
  status: CompareStatus;
  onAddress: (address: string) => void;
  onCompare: () => void;
  onConfirm: (host: string) => void;
  onCancelConfirm: () => void;
  onClose: () => void;
}

const ROW: CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };

export function CanvasCompareView(props: CanvasCompareViewProps): JSX.Element {
  const { mode, status } = props;
  const palette = paletteFor(mode);
  const running = status.phase === "running";
  return (
    <section
      aria-label={uiAction("design.compareWithApp").label}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        overflowY: "auto",
        boxSizing: "border-box",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        background: palette.windowBackground,
        color: palette.ink,
        fontSize: typeScale.bodySmall
      }}
    >
      <div style={{ ...ROW, justifyContent: "space-between" }}>
        <strong style={{ fontSize: typeScale.sectionTitle }}>
          {uiAction("design.compareWithApp").label}
        </strong>
        <Button mode={mode} variant="ghost" size="compact" onClick={props.onClose}>
          {uiText("canvasCompare.back")}
        </Button>
      </div>
      <form
        style={ROW}
        onSubmit={(event) => {
          event.preventDefault();
          if (!running) props.onCompare();
        }}
      >
        <TextField
          mode={mode}
          mono
          type="url"
          autoFocus
          value={props.address}
          placeholder={uiText("canvasCompare.placeholder")}
          aria-label={uiText("canvasCompare.address")}
          onChange={(event) => props.onAddress(event.target.value)}
          style={{ flex: "1 1 220px" }}
        />
        <Button
          mode={mode}
          variant="primary"
          type="submit"
          disabled={running || props.address.trim() === ""}
        >
          {uiText("canvasCompare.compare")}
        </Button>
      </form>
      {props.remembered.length > 0 ? (
        <div style={ROW} role="group" aria-label={uiText("canvasCompare.recent")}>
          {props.remembered.map((entry) => (
            <Button
              key={entry}
              mode={mode}
              variant="secondary"
              size="mini"
              onClick={() => props.onAddress(entry)}
            >
              {entry}
            </Button>
          ))}
        </div>
      ) : null}
      {status.phase === "running" ? (
        <div style={ROW} role="status">
          <Spinner size="small" />
          <span>{uiText("canvasCompare.comparing")}</span>
        </div>
      ) : null}
      {status.phase === "failed" ? <InlineError mode={mode}>{status.message}</InlineError> : null}
      {status.phase === "confirm" ? (
        <div
          role="alertdialog"
          aria-label={uiText("canvasCompare.confirmTitle", { host: status.host })}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: 12,
            borderRadius: radii.panel,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`
          }}
        >
          <strong>{uiText("canvasCompare.confirmTitle", { host: status.host })}</strong>
          <span style={{ color: palette.inkSecondary }}>
            {uiText("canvasCompare.confirmBody", { host: status.host })}
          </span>
          <div style={ROW}>
            <Button mode={mode} variant="primary" onClick={() => props.onConfirm(status.host)}>
              {uiText("canvasCompare.confirm")}
            </Button>
            <Button mode={mode} variant="secondary" onClick={props.onCancelConfirm}>
              {uiText("app.cancel")}
            </Button>
          </div>
        </div>
      ) : null}
      {status.phase === "done" ? <CompareResult mode={mode} outcome={status.outcome} /> : null}
    </section>
  );
}

function Picture(props: { mode: ThemeMode; caption: string; png: string }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <figure style={{ flex: "1 1 240px", minWidth: 0, margin: 0 }}>
      <figcaption style={{ marginBottom: 6, color: palette.inkSecondary }}>
        {props.caption}
      </figcaption>
      <img
        alt={props.caption}
        src={`data:image/png;base64,${props.png}`}
        style={{
          width: "100%",
          display: "block",
          borderRadius: radii.row,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`
        }}
      />
    </figure>
  );
}

/** The two pictures and the differences between them; `side` "before" names them Before / Now. */
export function CompareResult(props: {
  mode: ThemeMode;
  outcome: Extract<CompareOutcome, { kind: "compared" }>;
  side?: "mockup" | "before";
}): JSX.Element {
  const { mode, outcome, side = "mockup" } = props;
  const before = side === "before";
  const palette = paletteFor(mode);
  return (
    <>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Picture
          mode={mode}
          caption={uiText(before ? "canvasCompare.before" : "canvasCompare.mockup")}
          png={outcome.mockupPng}
        />
        <Picture
          mode={mode}
          caption={uiText(before ? "canvasCompare.now" : "canvasCompare.app")}
          png={outcome.appPng}
        />
      </div>
      <strong>{uiText("canvasCompare.differences")}</strong>
      {outcome.differences.length === 0 ? (
        <span style={{ color: palette.inkSecondary }}>{uiText("canvasCompare.none")}</span>
      ) : (
        <ul style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 4 }}>
          {outcome.differences.map((difference) => (
            <li
              key={`${difference.subject}:${difference.property}:${difference.mockup}:${difference.app}`}
            >
              {differenceLine(difference, side)}
            </li>
          ))}
        </ul>
      )}
      {outcome.omitted > 0 ? (
        <span style={{ color: palette.inkSecondary }}>
          {uiText("canvasCompare.more", { count: outcome.omitted })}
        </span>
      ) : null}
    </>
  );
}
