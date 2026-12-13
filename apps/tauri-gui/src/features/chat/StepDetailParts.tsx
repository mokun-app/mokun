/**
 * Text parts of an expanded rail step, in the rail's quiet styling: a
 * label/value list, a monospace output block and the failure text. Values are
 * selectable; a value that is a web address opens in the OS browser.
 */

import type { JSX, ReactNode } from "react";
import type {
  StepDetailCheckView,
  StepDetailFactView,
  StepDetailListView,
  StepDetailOutputView,
  StepDetailRecordView
} from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { citationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import { fontStacks, paletteFor, radii, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { openCitationSource } from "./Citations.js";

export function StepFacts({
  mode,
  uiSize,
  facts
}: {
  mode: ThemeMode;
  uiSize: number;
  facts: StepDetailFactView[];
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <dl
      data-role="step-facts"
      style={{
        margin: 0,
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: 12,
        rowGap: 4,
        fontFamily: fontStacks.chrome,
        fontSize: Math.max(11, uiSize - 1),
        lineHeight: 1.25
      }}
    >
      {facts.map((fact, index) => {
        const target = citationOpenTarget(fact.value.trim());
        return (
          <div key={`${fact.label}-${index}`} style={{ display: "contents" }}>
            <dt style={{ color: palette.inkMuted }}>{fact.label}</dt>
            <dd style={{ margin: 0, color: palette.inkSecondary, overflowWrap: "anywhere" }}>
              {target?.kind === "external" ? (
                <a
                  href={target.href}
                  data-selectable=""
                  onClick={(event) => openCitationSource(event, target)}
                  style={{ color: palette.accent }}
                >
                  {fact.value}
                </a>
              ) : (
                <span data-selectable="">{fact.value}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Verify checks, one line each: a pass/fail glyph, the label (code in monospace), a failed check's note below. */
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
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A record's title: a link to its page (with the site quietly after it) when it has one. */
function RecordTitle({
  mode,
  record
}: {
  mode: ThemeMode;
  record: StepDetailRecordView;
}): JSX.Element {
  const palette = paletteFor(mode);
  const target = record.url ? citationOpenTarget(record.url) : null;
  if (target?.kind !== "external")
    return <div style={{ color: palette.inkSecondary }}>{record.title}</div>;
  return (
    <div style={{ color: palette.inkSecondary }}>
      <a
        href={target.href}
        aria-label={record.title}
        onClick={(event) => openCitationSource(event, target)}
        style={{ color: palette.accent }}
      >
        {record.title}
      </a>
      {record.site ? <span style={{ color: palette.inkMuted }}>{` · ${record.site}`}</span> : null}
    </div>
  );
}

/** The records of a listed result: a name per row, a few quiet values beside it. */
export function StepRecordList({
  mode,
  uiSize,
  list
}: {
  mode: ThemeMode;
  uiSize: number;
  list: StepDetailListView;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul
      data-role="step-records"
      style={{
        margin: 0,
        padding: 0,
        listStyle: "none",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        fontFamily: fontStacks.chrome,
        fontSize: Math.max(11, uiSize - 1),
        lineHeight: 1.25
      }}
    >
      {list.records.map((record, index) => (
        <li
          key={`${record.title}-${index}`}
          data-selectable=""
          style={{ overflowWrap: "anywhere" }}
        >
          <RecordTitle mode={mode} record={record} />
          {record.fields.length > 0 ? (
            <div style={{ color: palette.inkMuted }}>
              {record.fields.map((field) => `${field.label}: ${field.value}`).join(" · ")}
            </div>
          ) : null}
        </li>
      ))}
      {list.moreLabel ? <li style={{ color: palette.inkMuted }}>{list.moreLabel}</li> : null}
    </ul>
  );
}

function CommandLine({ mode, command }: { mode: ThemeMode; command: string }): JSX.Element {
  return (
    <div
      data-role="step-command"
      data-selectable=""
      style={{ color: paletteFor(mode).inkSecondary, overflowWrap: "anywhere" }}
    >
      {`$ ${command}`}
    </div>
  );
}

/** Verbatim output; `more` is the "Show all" control while the preview is cut. */
export function StepOutputBlock({
  mode,
  uiSize,
  output,
  text,
  more
}: {
  mode: ThemeMode;
  uiSize: number;
  output: StepDetailOutputView;
  text: string;
  more: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failedExit = output.exitCode !== undefined && output.exitCode !== 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <pre
        data-role="step-output"
        style={{
          margin: 0,
          padding: 8,
          borderRadius: radii.control,
          background: withAlpha(palette.panelMuted, 0.9),
          fontFamily: fontStacks.mono,
          // `chatMono(fontSize, offset: -1, min: 11, max: fontSize)`.
          fontSize: Math.min(uiSize + 2, Math.max(11, uiSize + 1)),
          lineHeight: 1.3,
          color: palette.inkMuted,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          maxHeight: 260,
          overflowY: "auto"
        }}
      >
        {output.command ? <CommandLine mode={mode} command={output.command} /> : null}
        {text}
      </pre>
      {failedExit ? (
        <span
          style={{
            fontFamily: fontStacks.chrome,
            fontSize: Math.max(11, uiSize - 1),
            color: palette.inkMuted
          }}
        >
          {uiText("chat.stepDetail.exitCode", { code: output.exitCode ?? 0 })}
        </span>
      ) : null}
      {more}
    </div>
  );
}

export function StepFailureText({
  mode,
  uiSize,
  text,
  more
}: {
  mode: ThemeMode;
  uiSize: number;
  text: string;
  more: ReactNode;
}): JSX.Element {
  return (
    <div
      data-role="step-failure"
      data-selectable=""
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        fontFamily: fontStacks.chrome,
        fontSize: uiSize,
        lineHeight: 1.3,
        color: paletteFor(mode).danger,
        overflowWrap: "anywhere",
        whiteSpace: "pre-wrap"
      }}
    >
      <span>{text}</span>
      {more}
    </div>
  );
}
