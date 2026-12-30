/**
 * The body under an expanded rail step (Swift `TurnToolStepDetailPublic`):
 * facts, verbatim output, the failure, a diff and pictures. The light wire
 * cuts a long output or failure; the whole text is fetched on "Show all" (or
 * at once for a failure, which is short) from the tool message.
 */

import { useCallback, useEffect, useState, type JSX, type ReactNode } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import { decideStepDetail } from "../../domain/presentation-detail.js";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, typeScale, type ThemeMode } from "../../ui/theme/tokens.js";
import { StepChecks } from "./StepChecks.js";
import { StepFacts, StepFailureText, StepOutputBlock } from "./StepDetailParts.js";
import { StepListing } from "./StepFindings.js";
import { StepImageStrip } from "./StepImageStrip.js";
import type { StepBody } from "./step-body.js";
import type { StepImageHost } from "./step-image-host.js";
import type { FetchStepFullText } from "./step-detail-host.js";
import { ToolResultPreview } from "./ToolResultPreview.js";

type FullTextState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; text: string };

/** Fetches `kind` of the tool message once `enabled`; `load` starts it on demand. */
function useFullText(
  messageId: string | null,
  kind: "output" | "failure" | "diff",
  fetchFull: FetchStepFullText | null,
  enabled: boolean
): { state: FullTextState; load: () => void } {
  const [state, setState] = useState<FullTextState>({ status: "idle" });
  const load = useCallback((): void => {
    if (!messageId || !fetchFull) return;
    setState({ status: "loading" });
    void fetchFull(messageId)
      .then((full) => {
        const text = full?.[kind];
        setState(typeof text === "string" ? { status: "ready", text } : { status: "failed" });
      })
      .catch(() => setState({ status: "failed" }));
  }, [messageId, fetchFull, kind]);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  return { state, load };
}

function ShowAll({
  mode,
  uiSize,
  state,
  onClick
}: {
  mode: ThemeMode;
  uiSize: number;
  state: FullTextState;
  onClick: () => void;
}): ReactNode {
  const palette = paletteFor(mode);
  const style = {
    fontFamily: fontStacks.chrome,
    fontSize: Math.max(typeScale.caption, uiSize - 2),
    color: palette.railInk
  } as const;
  if (state.status === "ready") return null;
  if (state.status === "loading") {
    return (
      <span role="status" style={style}>
        {uiText("chat.common.loading")}
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "baseline" }}>
      {state.status === "failed" ? (
        <span style={style}>{uiText("chat.stepDetail.loadFailed")}</span>
      ) : null}
      <button
        type="button"
        onClick={onClick}
        style={{ ...style, padding: 0, border: 0, background: "transparent", cursor: "default" }}
      >
        {state.status === "failed"
          ? uiText("chat.common.retry")
          : uiText("chat.stepDetail.showAll")}
      </button>
    </span>
  );
}

function DiffBody({
  mode,
  uiSize,
  message,
  state,
  onRetry
}: {
  mode: ThemeMode;
  uiSize: number;
  message: ChatMessage;
  state: FullTextState;
  onRetry: () => void;
}): ReactNode {
  if (state.status === "ready") {
    const { presentation } = message;
    const shown = presentation
      ? { ...message, text: "", presentation: { ...presentation, diff: state.text } }
      : message;
    // The preview indents itself like a tool row; the rail body already has its inset.
    return (
      <div style={{ marginInlineStart: -20 }}>
        <ToolResultPreview mode={mode} message={shown} />
      </div>
    );
  }
  if (state.status === "idle") return null;
  return <ShowAll mode={mode} uiSize={uiSize} state={state} onClick={onRetry} />;
}

export function StepDetailBody({
  mode,
  uiSize,
  body,
  imageHost,
  fetchFull
}: {
  mode: ThemeMode;
  uiSize: number;
  body: StepBody;
  imageHost: StepImageHost | null;
  fetchFull: FetchStepFullText | null;
}): JSX.Element {
  const { detail } = body;
  const output = detail?.output;
  const outputFull = useFullText(body.messageId, "output", fetchFull, false);
  const failureFull = useFullText(
    body.messageId,
    "failure",
    fetchFull,
    detail?.failureTruncated === true
  );
  const inlineDiff = body.diffMessage?.presentation?.diff;
  const diffFull = useFullText(
    body.messageId,
    "diff",
    fetchFull,
    body.diffMessage !== null && !inlineDiff
  );
  const canFetch = body.messageId !== null && fetchFull !== null;
  const [showRaw, setShowRaw] = useState(false);
  const list = detail?.list;
  const decision = detail ? decideStepDetail(detail) : null;
  const outputText = outputFull.state.status === "ready" ? outputFull.state.text : output?.preview;
  const failureText =
    failureFull.state.status === "ready" ? failureFull.state.text : detail?.failure;
  return (
    <div
      data-role="step-body"
      style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}
    >
      {failureText ? (
        <StepFailureText
          mode={mode}
          uiSize={uiSize}
          text={failureText}
          more={
            failureFull.state.status === "failed" ? (
              <ShowAll
                mode={mode}
                uiSize={uiSize}
                state={failureFull.state}
                onClick={failureFull.load}
              />
            ) : null
          }
        />
      ) : null}
      {detail?.facts ? <StepFacts mode={mode} uiSize={uiSize} facts={detail.facts} /> : null}
      {detail?.checks ? <StepChecks mode={mode} uiSize={uiSize} checks={detail.checks} /> : null}
      <StepListing mode={mode} uiSize={uiSize} list={list} findings={detail?.findings} />
      {output && decision?.rawControlLabel ? (
        <button
          type="button"
          aria-expanded={showRaw}
          onClick={() => setShowRaw((open) => !open)}
          style={{
            alignSelf: "flex-start",
            padding: 0,
            border: 0,
            background: "transparent",
            cursor: "default",
            textDecoration: "underline",
            fontFamily: fontStacks.chrome,
            fontSize: Math.max(typeScale.caption, uiSize - 2),
            color: paletteFor(mode).railInk
          }}
        >
          {decision.rawControlLabel}
        </button>
      ) : null}
      {output && (decision?.showsOutputDirectly || showRaw) ? (
        <StepOutputBlock
          mode={mode}
          uiSize={uiSize}
          output={output}
          text={outputText ?? ""}
          more={
            output.truncated && canFetch ? (
              <ShowAll
                mode={mode}
                uiSize={uiSize}
                state={outputFull.state}
                onClick={outputFull.load}
              />
            ) : null
          }
        />
      ) : null}
      {body.diffMessage ? (
        <DiffBody
          mode={mode}
          uiSize={uiSize}
          message={body.diffMessage}
          state={inlineDiff ? { status: "ready", text: inlineDiff } : diffFull.state}
          onRetry={diffFull.load}
        />
      ) : null}
      {body.images.length > 0 ? (
        <StepImageStrip mode={mode} host={imageHost} paths={body.images} />
      ) : null}
    </div>
  );
}
