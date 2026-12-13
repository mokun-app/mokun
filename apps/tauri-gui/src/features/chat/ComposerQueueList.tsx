/**
 * Queued follow-ups in the composer dock. While a run generates, every send
 * is appended to the runtime's FIFO `composerQueue`; the dock section is one
 * "Queued · N" line with the next item's text (a row inside the composer
 * card above the input, closed by a hairline), expandable to one 40 px row
 * per item with Steer (inject into the current run at the agent's next turn
 * boundary), edit-in-place and remove. The runtime owns the queue — every
 * action is an IPC call and the list reconciles from the next snapshot.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useState, type CSSProperties, type JSX } from "react";
import {
  composerQueueSteerBlock,
  composerQueueSteerFailure,
  composerQueueSteerHint,
  type ComposerQueueActions,
  type ComposerQueueItemView
} from "../../application/composer-queue.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { DockHeader } from "./ComposerDock.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  type ThemeMode,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useArrivals } from "../../ui/primitives/use-arrivals.js";

export type { ComposerQueueActions } from "../../application/composer-queue.js";

/** Swift `ComposerQueueMetrics`. */
const QUEUE_METRICS = {
  /** One row: message text plus 32 px actions with 4 px air above and below. */
  rowHeight: 40,
  /** Steer pill, edit field and icon buttons (`TOOLBAR_BUTTON_SIZE`). */
  control: controlSizes.regularIcon,
  header: controlSizes.compactIcon
} as const;

function QueueEditField({
  mode,
  value,
  busy,
  onChange,
  onSave,
  onCancel
}: {
  mode: ThemeMode;
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <input
      type="text"
      autoFocus
      aria-label={uiText("chat.queue.itemText")}
      title={uiText("chat.queue.editHint")}
      value={value}
      disabled={busy}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          onSave();
        } else if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
      style={{
        flex: 1,
        minWidth: 0,
        height: QUEUE_METRICS.control,
        boxSizing: "border-box",
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.textField,
        background: palette.panelBackground,
        color: palette.ink,
        padding: "0 8px",
        ...sizeStyle("body"),
        fontFamily: fontStacks.chrome
      }}
    />
  );
}

function QueueItemText({
  mode,
  item,
  onEdit
}: {
  mode: ThemeMode;
  item: ComposerQueueItemView;
  onEdit: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const steering = item.steer;
  return (
    <span
      title={item.text}
      onDoubleClick={onEdit}
      style={{
        flex: 1,
        minWidth: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: 8
      }}
    >
      <span
        style={{
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: steering ? palette.inkSecondary : palette.ink
        }}
      >
        {item.text.length > 0 ? item.text : uiText("chat.queue.attachmentOnly")}
      </span>
      {item.attachmentCount > 0 ? (
        <span
          title={uiText("chat.queue.attachments", { count: item.attachmentCount })}
          style={{
            flexShrink: 0,
            color: palette.inkSecondary,
            ...sizeStyle("caption", "medium"),
            display: "inline-flex",
            alignItems: "center",
            gap: 4
          }}
        >
          <PhosphorGlyph id="paperclip" size={iconSizes.inline} />
          {item.attachmentCount}
        </span>
      ) : null}
    </span>
  );
}

function QueueNotes({
  mode,
  blockedReason,
  error
}: {
  mode: ThemeMode;
  blockedReason: string | null | undefined;
  error: string | null;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      {blockedReason ? (
        <span
          data-testid="queue-steer-blocked"
          style={{
            flexBasis: "100%",
            color: palette.warning,
            ...sizeStyle("caption"),
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            minWidth: 0
          }}
        >
          <PhosphorGlyph id="warning" size={iconSizes.tiny} />
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{blockedReason}</span>
        </span>
      ) : null}
      {error ? (
        <span
          role="alert"
          style={{ flexBasis: "100%", color: palette.danger, ...sizeStyle("caption") }}
        >
          {error}
        </span>
      ) : null}
    </>
  );
}

/** The Steer button while the steer is in flight: the full-strength quiet well, not the dimmed disabled look. */
function steeringStyle(palette: ReturnType<typeof paletteFor>): CSSProperties {
  return {
    opacity: 1,
    color: palette.ink,
    background: palette.panelMuted,
    border: "1px solid transparent"
  };
}

function QueueRow({
  mode,
  item,
  actions,
  labelled = false,
  arriving = false
}: {
  mode: ThemeMode;
  item: ComposerQueueItemView;
  actions: ComposerQueueActions;
  /** The only queued message: the row carries the "Queued" label a header would. */
  labelled?: boolean;
  /** The message was queued while the list was on screen: it enters once. */
  arriving?: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const block = composerQueueSteerBlock(item);
  const steering = item.steer;

  const run = async (task: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  };

  const steer = (): void => {
    if (item.id === null || block !== null) return;
    const id = item.id;
    void run(async () => {
      const result = await actions.steer(id);
      if (!result.success) setError(composerQueueSteerFailure(result.reason));
    });
  };

  const saveEdit = (): void => {
    const text = draft;
    void run(async () => {
      const ok = await actions.edit(item.id, text);
      if (ok) setEditing(false);
      else setError(uiText("chat.queue.updateFailed"));
    });
  };

  const startEdit = (): void => {
    if (steering || busy) return;
    setDraft(item.text);
    setError(null);
    setEditing(true);
  };

  return (
    <li
      aria-label={steering ? uiText("chat.queue.steeringItem") : uiText("chat.queue.item")}
      data-queue-id={item.id ?? undefined}
      className={arriving ? "cx-row-in cx-hover-row" : "cx-hover-row"}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 8,
        rowGap: 2,
        minHeight: QUEUE_METRICS.rowHeight,
        padding: "4px 8px",
        borderRadius: radii.row,
        listStyle: "none",
        fontFamily: fontStacks.chrome,
        ...sizeStyle("body")
      }}
    >
      {labelled ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            color: palette.inkSecondary
          }}
        >
          <span aria-hidden="true" style={{ display: "inline-flex" }}>
            <PhosphorGlyph id="clock" size={iconSizes.title} />
          </span>
          <b style={{ color: palette.ink, fontWeight: weights.bold }}>
            {uiText("chat.queue.header")}
          </b>
        </span>
      ) : null}
      {editing ? (
        <QueueEditField
          mode={mode}
          value={draft}
          busy={busy}
          onChange={setDraft}
          onSave={saveEdit}
          onCancel={() => {
            setDraft(item.text);
            setEditing(false);
          }}
        />
      ) : (
        <QueueItemText mode={mode} item={item} onEdit={startEdit} />
      )}
      {editing ? (
        <ToolbarButton
          mode={mode}
          label={uiText("chat.queue.save")}
          glyph="check"
          size={QUEUE_METRICS.control}
          glyphSize={iconSizes.control}
          disabled={busy}
          onClick={saveEdit}
        />
      ) : (
        <>
          <Button
            mode={mode}
            variant="secondary"
            size="medium"
            aria-label={uiText("chat.queue.steerItem")}
            title={composerQueueSteerHint(block)}
            disabled={busy || block !== null}
            onClick={steer}
            style={steering ? steeringStyle(palette) : undefined}
          >
            {steering ? (
              <Spinner size="mini" tone="inherit" />
            ) : (
              <PhosphorGlyph id="lightning" size={iconSizes.inline} />
            )}
            {steering ? uiText("chat.queue.steering") : uiText("chat.queue.steer")}
          </Button>
          {steering ? null : (
            <ToolbarButton
              mode={mode}
              label={uiText("chat.queue.edit")}
              glyph="pencil"
              size={QUEUE_METRICS.control}
              glyphSize={iconSizes.control}
              disabled={busy}
              onClick={startEdit}
            />
          )}
        </>
      )}
      <ToolbarButton
        mode={mode}
        label={uiText("chat.queue.remove")}
        glyph="x"
        size={QUEUE_METRICS.control}
        glyphSize={iconSizes.control}
        disabled={busy}
        onClick={() => void run(() => actions.remove(item.id))}
      />
      <QueueNotes mode={mode} blockedReason={item.steerBlockedReason} error={error} />
    </li>
  );
}

export function ComposerQueueDock({
  mode,
  queue,
  actions
}: {
  mode: ThemeMode;
  queue: ReadonlyArray<ComposerQueueItemView>;
  actions: ComposerQueueActions;
}): JSX.Element | null {
  const [expanded, setExpanded] = useState(false);
  const arrived = useArrivals(
    queue.map((item, index) => item.id ?? `legacy-${index}`),
    { fromEmpty: true }
  );
  const first = queue[0];
  if (!first) return null;
  const nextText = first.text.length > 0 ? first.text : uiText("chat.queue.attachmentOnly");
  return (
    <div data-composer-queue="">
      <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "4px 12px" }}>
        {queue.length === 1 ? (
          <ol aria-label={uiText("chat.queue.list")} style={{ margin: 0, padding: 0 }}>
            <QueueRow
              mode={mode}
              item={first}
              actions={actions}
              labelled
              arriving={arrived.has(first.id ?? "legacy-0")}
            />
          </ol>
        ) : (
          <>
            <DockHeader
              mode={mode}
              glyph="clock"
              title={
                queue.length === 1
                  ? uiText("chat.queue.header")
                  : uiText("chat.queue.headerCount", { n: queue.length })
              }
              meta={expanded ? uiText("composer.queueHint") : nextText}
              trailing={
                <ToolbarButton
                  mode={mode}
                  label={uiText(expanded ? "composer.hideQueue" : "composer.showQueue")}
                  glyph={expanded ? "caret-up" : "caret-down"}
                  size={QUEUE_METRICS.header}
                  glyphSize={iconSizes.control}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((open) => !open)}
                />
              }
            />
            {expanded ? (
              <ol
                aria-label={uiText("chat.queue.list")}
                style={{ margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}
              >
                {queue.map((item, index) => (
                  <QueueRow
                    key={item.id ?? `legacy-${index}`}
                    mode={mode}
                    item={item}
                    actions={actions}
                    arriving={arrived.has(item.id ?? `legacy-${index}`)}
                  />
                ))}
              </ol>
            ) : null}
          </>
        )}
      </div>
      <Divider mode={mode} />
    </div>
  );
}
