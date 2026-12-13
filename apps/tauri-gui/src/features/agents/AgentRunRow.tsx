/**
 * One finished or running agent run as a list row: title, "how · when · how
 * long · why" and the status pill. A run with a chat opens it; a skipped or
 * blocked occurrence has none, so the caller opens the agent instead. An unread
 * result carries a dot. Shared by the Results
 * inbox and the editor's "Runs" panel.
 */

import type { JSX } from "react";
import { runDetailText, runStatusText, runStatusTone } from "../../domain/agent-inbox.js";
import type { AgentRunView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { AgentRowError, type RowError } from "./AgentRowError.js";
import { paletteFor, type ThemeMode, sizeStyle, weights } from "../../ui/theme/tokens.js";

export function AgentRunRow({
  mode,
  run,
  title,
  first,
  now,
  error,
  onOpen
}: {
  mode: ThemeMode;
  run: AgentRunView;
  /** The row's first line; the agent's handle when absent. */
  title?: string | undefined;
  first: boolean;
  now?: Date | undefined;
  /** The failure of opening this run. */
  error?: RowError | null | undefined;
  onOpen: (run: AgentRunView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const name = title ?? run.title ?? `@${run.agent}`;
  return (
    <li style={{ borderTop: first ? "none" : `1px solid ${palette.borderSoft}` }}>
      <button
        type="button"
        aria-label={uiText("agents.inbox.open", { title: name })}
        onClick={() => onOpen(run)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 14px",
          border: 0,
          background: "transparent",
          textAlign: "start",
          color: palette.ink,
          cursor: "default"
        }}
      >
        <span
          role={run.unread ? "img" : undefined}
          aria-label={run.unread ? uiText("agents.inbox.unreadDot") : undefined}
          aria-hidden={run.unread ? undefined : true}
          style={{
            width: 8,
            height: 8,
            flexShrink: 0,
            borderRadius: "50%",
            background: run.unread ? palette.accent : "transparent"
          }}
        />
        <span style={{ display: "grid", gap: 2, minWidth: 0, flex: 1 }}>
          <strong
            style={{
              ...sizeStyle("body"),
              fontWeight: run.unread ? weights.semibold : weights.medium,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {name}
          </strong>
          <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
            {runDetailText(run, now)}
          </span>
        </span>
        <Badge mode={mode} tone={runStatusTone(run)}>
          {runStatusText(run.status)}
        </Badge>
      </button>
      {error ? <AgentRowError mode={mode} error={error} /> : null}
    </li>
  );
}
