/**
 * Text parts of an expanded rail step, in the rail's quiet styling: a
 * label/value list, a monospace output block and the failure text. Values are
 * selectable; a value that is a web address opens in the OS browser.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import type {
  StepDetailCheckView,
  StepDetailFactView,
  StepDetailListView,
  StepDetailOutputView,
  StepDetailRecordView
} from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { citationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import {
  chatSize,
  fontStacks,
  opacity,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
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

/** The records of a listed result: a name per row, its excerpt and a few quiet values below it. */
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
          {record.snippet ? (
            <div
              style={{
                color: palette.inkMuted,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 3,
                overflow: "hidden"
              }}
            >
              {record.snippet}
            </div>
          ) : null}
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

/**
 * Row height of the code in an opened step, as a multiple of its size.
 * @provenance design
 */
const CODE_LINE_HEIGHT = 1.35;
/**
 * Rows of the command before it scrolls (Swift `StepOutputBlock.commandRows`).
 * @provenance design
 */
const COMMAND_ROWS = 6;
/**
 * Rows of the output before it scrolls (Swift `StepOutputBlock.outputRows`).
 * @provenance design
 */
const OUTPUT_ROWS = 10;

/** A part of the block scrolls past `rows` rows; half of the next one shows that it goes on. */
function cappedRows(rows: number): CSSProperties {
  return {
    padding: "6px 8px",
    maxHeight: `calc(${(rows + 0.5) * CODE_LINE_HEIGHT}em + 6px)`,
    boxSizing: "border-box",
    overflowY: "auto"
  };
}

/**
 * The command heads the block. Its prompt stands in its own column: wrapped lines
 * align under the command, and copying the command leaves the prompt behind.
 */
function CommandLine({ mode, command }: { mode: ThemeMode; command: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      data-role="step-command"
      style={{
        ...cappedRows(COMMAND_ROWS),
        display: "flex",
        background: withAlpha(palette.panelMuted, opacity.dimmed),
        color: palette.inkSecondary
      }}
    >
      <span aria-hidden style={{ flexShrink: 0, userSelect: "none", color: palette.inkMuted }}>
        {"$ "}
      </span>
      <span data-selectable="" style={{ minWidth: 0 }}>
        {command}
      </span>
    </div>
  );
}

/**
 * Verbatim output under its command, in the diff card's frame and code size. Head and
 * output each scroll past their own cap, so a long script never pushes its result out
 * of sight. `more` is the "Show all" control while the preview is cut.
 */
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
          borderRadius: radii.toolbarButton,
          border: `1px solid ${withAlpha(palette.borderSoft, opacity.dimmed)}`,
          overflow: "hidden",
          fontFamily: fontStacks.mono,
          // `uiSize` sits 2 under the chat text size, the diff card's code 4 under it.
          fontSize: chatSize(uiSize, -2, typeScale.sectionLabel, typeScale.caption),
          lineHeight: CODE_LINE_HEIGHT,
          color: palette.inkMuted,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere"
        }}
      >
        {output.command ? <CommandLine mode={mode} command={output.command} /> : null}
        {text ? (
          <div data-selectable="" style={cappedRows(OUTPUT_ROWS)}>
            {text}
          </div>
        ) : null}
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
