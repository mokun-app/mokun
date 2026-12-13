/**
 * Structured inline widget card: tables, cards, checklists, metric strips,
 * timelines, image galleries and charts rendered from safe data (never
 * model-written markup; the chart is the runtime's own drawing in host ink).
 * Mirrors `ToolInlineWidgetView.swift`; image/link URLs pass the shared
 * safe-external gate, so non-http(s) values render as plain text.
 *
 * Answerable widgets: follow-up `replies` render as buttons and an item with a
 * `reply` is clickable; a click asks the runtime to send that stored text as
 * the user's message (`chooseInlineWidgetReply`). A widget answers once — the
 * chosen target shows a check, the rest go inert.
 */

import { useState, type JSX } from "react";
import {
  type InlineWidgetChoiceView,
  type InlineWidgetItem,
  type InlineWidgetTone,
  type InlineWidgetView
} from "../../domain/presentation.js";
import { Icon } from "../../ui/icons/Icon.js";
import { safeExternalHref } from "../../ui/markdown/safe-link-policy.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { ItemFrame, Replies, type ReplyPort } from "./InlineWidgetReplies.js";
import { uiText } from "../../i18n/ui-text.js";

const KIND_ICON: Record<InlineWidgetView["kind"], string> = {
  table: "read",
  cards: "web",
  checklist: "terminal",
  "metric-strip": "memory",
  timeline: "git",
  "image-gallery": "image",
  chart: "document"
};

function toneColor(tone: InlineWidgetTone | undefined, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  switch (tone) {
    case "success":
      return palette.success;
    case "warning":
      return palette.accent;
    case "danger":
      return palette.danger;
    default:
      return palette.inkSecondary;
  }
}

function ItemBody({ mode, item }: { mode: ThemeMode; item: InlineWidgetItem }): JSX.Element {
  const palette = paletteFor(mode);
  const link = safeExternalHref(item.linkUrl);
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ ...sizeStyle("bodySmall"), color: palette.ink }}>{item.title}</div>
      {item.subtitle ? (
        <div style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>{item.subtitle}</div>
      ) : null}
      {item.detail ? (
        <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{item.detail}</div>
      ) : null}
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noreferrer noopener"
          style={{ ...sizeStyle("caption"), color: palette.accent }}
        >
          {uiText("chat.common.open")}
        </a>
      ) : null}
    </div>
  );
}

function WidgetContent({
  mode,
  widget,
  port
}: {
  mode: ThemeMode;
  widget: InlineWidgetView;
  port: ReplyPort;
}): JSX.Element {
  const palette = paletteFor(mode);
  switch (widget.kind) {
    case "table":
      return (
        <table style={{ width: "100%", borderCollapse: "collapse", ...sizeStyle("caption") }}>
          {widget.columns && widget.columns.length > 0 ? (
            <thead>
              <tr>
                {widget.columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    style={{
                      textAlign: column.numeric ? "right" : "left",
                      padding: "4px 6px",
                      color: palette.inkSecondary,
                      borderBottom: `1px solid ${palette.borderSoft}`
                    }}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {(widget.rows ?? []).map((row, rowIndex) => (
              <tr key={rowIndex}>
                {(widget.columns ?? []).map((column) => (
                  <td
                    key={column.key}
                    style={{
                      textAlign: column.numeric ? "right" : "left",
                      padding: "4px 6px",
                      color: palette.ink
                    }}
                  >
                    {row[column.key] === null || row[column.key] === undefined
                      ? ""
                      : String(row[column.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "cards":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {(widget.items ?? []).map((item, index) => (
            <ItemFrame
              key={index}
              mode={mode}
              item={item}
              index={index}
              port={port}
              style={{
                padding: 8,
                borderRadius: radii.row,
                border: `1px solid ${palette.borderSoft}`,
                borderInlineStart: `3px solid ${toneColor(item.tone, mode)}`
              }}
            >
              <ItemBody mode={mode} item={item} />
            </ItemFrame>
          ))}
        </div>
      );
    case "checklist":
      return (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {(widget.items ?? []).map((item, index) => (
            <li key={index}>
              <ItemFrame
                mode={mode}
                item={item}
                index={index}
                port={port}
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "flex-start",
                  padding: "2px 0",
                  border: 0
                }}
              >
                <Dot mode={mode} tone={item.tone} />
                <ItemBody mode={mode} item={item} />
              </ItemFrame>
            </li>
          ))}
        </ul>
      );
    case "metric-strip":
      return (
        <div style={{ display: "flex", gap: 8 }}>
          {(widget.metrics ?? []).map((metric, index) => (
            <div
              key={index}
              style={{
                flex: 1,
                padding: 8,
                borderRadius: radii.row,
                background: palette.panelMuted
              }}
            >
              <div style={{ ...sizeStyle("label"), color: palette.inkMuted }}>{metric.label}</div>
              <div
                style={{ ...sizeStyle("body", "semibold"), color: toneColor(metric.tone, mode) }}
              >
                {metric.value}
              </div>
              {metric.detail ? (
                <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                  {metric.detail}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      );
    case "timeline":
      return (
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {(widget.items ?? []).map((item, index) => (
            <li key={index}>
              <ItemFrame
                mode={mode}
                item={item}
                index={index}
                port={port}
                style={{ display: "flex", gap: 8, padding: "4px 0", border: 0 }}
              >
                <Dot mode={mode} tone={item.tone} />
                <ItemBody mode={mode} item={item} />
              </ItemFrame>
            </li>
          ))}
        </ol>
      );
    case "image-gallery":
      return (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
            gap: 8
          }}
        >
          {(widget.items ?? []).map((item, index) => {
            const src = safeExternalHref(item.imageUrl);
            return (
              <ItemFrame
                key={index}
                mode={mode}
                item={item}
                index={index}
                port={port}
                style={{ display: "block", margin: 0, padding: 0, border: 0 }}
              >
                <figure style={{ margin: 0, width: "100%" }}>
                  {src ? (
                    <img
                      src={src}
                      alt={item.title}
                      style={{
                        width: "100%",
                        borderRadius: radii.row,
                        border: `1px solid ${palette.borderSoft}`
                      }}
                    />
                  ) : null}
                  <figcaption
                    style={{ ...sizeStyle("caption"), color: palette.inkMuted, marginTop: 4 }}
                  >
                    {item.title}
                  </figcaption>
                </figure>
              </ItemFrame>
            );
          })}
        </div>
      );
    case "chart":
      return widget.chartSvg ? (
        <div
          role="img"
          aria-label={widget.title}
          style={{ color: palette.ink, lineHeight: 0 }}
          dangerouslySetInnerHTML={{ __html: chartForHost(widget.chartSvg) }}
        />
      ) : (
        <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>—</div>
      );
  }
}

/** The runtime drawing (viewBox only) at the card's width; the decoder admitted it. */
function chartForHost(svg: string): string {
  return svg.replace(/^<svg\b/, '<svg width="100%" height="auto" aria-hidden="true"');
}

function Dot({ mode, tone }: { mode: ThemeMode; tone: InlineWidgetTone | undefined }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 7,
        height: 7,
        marginTop: 6,
        borderRadius: radii.pill,
        background: toneColor(tone, mode),
        flexShrink: 0
      }}
    />
  );
}

export interface InlineWidgetCardProps {
  mode: ThemeMode;
  widget: InlineWidgetView;
  /**
   * Answers the widget (`chooseInlineWidgetReply`); resolves to an error text,
   * or null once the runtime took it. Absent → the widget is read-only.
   */
  onReply?: (target: InlineWidgetChoiceView) => Promise<string | null>;
}

export function InlineWidgetCard({ mode, widget, onReply }: InlineWidgetCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const [pending, setPending] = useState<InlineWidgetChoiceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answered = widget.chosen ?? pending;
  const port: ReplyPort = {
    answered,
    choose:
      onReply && answered === null
        ? (target) => {
            setPending(target);
            setError(null);
            void onReply(target).then((failure) => {
              if (failure === null) return;
              setPending(null);
              setError(failure);
            });
          }
        : null
  };
  return (
    <section
      aria-label={widget.title}
      style={{
        margin: "8px 0",
        padding: 12,
        borderRadius: radii.control,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <header style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 8 }}>
        <span style={{ color: palette.accent, flexShrink: 0 }}>
          <Icon id={KIND_ICON[widget.kind]} size={iconSizes.toolbar} />
        </span>
        <span style={{ minWidth: 0 }}>
          <span
            style={{ display: "block", ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}
          >
            {widget.title}
          </span>
          {widget.subtitle ? (
            <span style={{ display: "block", ...sizeStyle("caption"), color: palette.inkMuted }}>
              {widget.subtitle}
            </span>
          ) : null}
        </span>
      </header>
      <WidgetContent mode={mode} widget={widget} port={port} />
      {widget.replies && widget.replies.length > 0 ? (
        <Replies mode={mode} replies={widget.replies} port={port} />
      ) : null}
      {error ? (
        <div role="alert" style={{ marginTop: 6, ...sizeStyle("caption"), color: palette.danger }}>
          {error}
        </div>
      ) : null}
    </section>
  );
}
