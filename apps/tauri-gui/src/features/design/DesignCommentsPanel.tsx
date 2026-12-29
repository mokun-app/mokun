/**
 * The comments of the previewed page: the page panel's Comments view (`embedded`: the panel owns
 * its heading and the width) or the Canvas's card. Open and done pins sit under one segmented
 * control; each pin is a card (`DesignCommentCard`); the footer hands every
 * unsent note to Mokun at once. A pin whose element left the page is listed
 * without a number. State lives in `use-design-comments.ts`; this only lays
 * it out.
 */

import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useState, type JSX } from "react";
import type { DesignPin } from "../../domain/design-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { SectionTitle } from "../../ui/primitives/SectionTitle.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  weights,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { DesignCommentCard } from "./DesignCommentCard.js";
import { groupPins, pinStatus, workingPinIds } from "./design-comment-status.js";

type Tab = "open" | "done";

export interface DesignCommentsPanelProps {
  mode: ThemeMode;
  pins: DesignPin[];
  canSend: boolean;
  /** A send is on its way: the footer waits instead of sending twice. */
  sending: boolean;
  /** A chat run is in flight: the newest send's pins read "Mokun is working". */
  working?: boolean;
  /** Pins whose message waits behind that run. */
  queued?: ReadonlySet<string> | undefined;
  onResolve: (id: string) => void;
  onReopen: (id: string) => void;
  /** Last refused or failed pin change. */
  error?: string | null;
  onRemove: (id: string) => void;
  onSend: () => void;
  /** Send one open pin on its own (runtime `pinIds`). */
  onSendPin?: (id: string) => void;
  /** Pins whose element is no longer on the page. */
  detached?: ReadonlySet<string>;
  onDismissError?: () => void;
  /** Ends comment mode (the Canvas card's header). */
  onClose?: (() => void) | undefined;
  /** Inside the page panel: no header, width or edge of its own. */
  embedded?: boolean | undefined;
}

const NO_DETACHED: ReadonlySet<string> = new Set();

function Tips(props: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(props.mode);
  const steps = [
    uiText("design.comments.tip1"),
    uiText("design.comments.tip2"),
    uiText("design.comments.tip3")
  ];
  return (
    <section
      style={{
        display: "grid",
        gap: 8,
        padding: 12,
        borderRadius: radii.card,
        border: `1px dashed ${withAlpha(palette.border, 0.8)}`
      }}
    >
      <SectionTitle mode={props.mode} as="h3" style={{ ...sizeStyle("label") }}>
        {uiText("design.comments.tipsTitle")}
      </SectionTitle>
      <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>
        {steps.map((step, index) => (
          <li
            key={step}
            style={{
              display: "flex",
              gap: 8,
              alignItems: "baseline",
              ...sizeStyle("caption"),
              color: palette.inkSecondary
            }}
          >
            <span
              aria-hidden="true"
              style={{ fontWeight: weights.bold, color: palette.accent, minWidth: 12 }}
            >
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function DesignCommentsPanel(props: DesignCommentsPanelProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [tab, setTab] = useState<Tab>("open");
  const groups = groupPins(props.pins, props.detached ?? NO_DETACHED);
  const workingIds = workingPinIds(props.pins, props.working ?? false, props.queued);
  const card = (pin: DesignPin, number: number | null): JSX.Element => (
    <DesignCommentCard
      key={pin.id}
      mode={mode}
      pin={pin}
      number={number}
      status={pinStatus(pin, workingIds, props.queued)}
      sending={props.sending}
      onResolve={() => props.onResolve(pin.id)}
      onReopen={() => props.onReopen(pin.id)}
      onRemove={() => props.onRemove(pin.id)}
      onSend={props.onSendPin ? () => props.onSendPin?.(pin.id) : undefined}
    />
  );
  return (
    <aside
      aria-label={uiAction("design.comment").label}
      style={{
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        ...(props.embedded
          ? { flex: 1 }
          : {
              width: 300,
              flexShrink: 0,
              borderInlineStart: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
              background: palette.panelBackground
            })
      }}
    >
      {props.embedded ? null : (
        <PaneHeader
          mode={mode}
          actions={
            <ToolbarButton
              mode={mode}
              label={uiText("design.comments.close")}
              glyph="x"
              onClick={props.onClose}
            />
          }
        >
          <SectionTitle mode={mode}>{uiAction("design.comment").label}</SectionTitle>
        </PaneHeader>
      )}
      <div style={{ display: "grid", gap: 10, padding: "0 12px 8px" }}>
        <SegmentedControl
          mode={mode}
          label={uiText("design.comments.tabsLabel")}
          segments={[
            {
              value: "open",
              label: uiText("design.comments.tabOpen", { count: groups.open.length }),
              title: uiText("design.comments.tabOpen", { count: groups.open.length })
            },
            {
              value: "done",
              label: uiText("design.comments.tabDone", { count: groups.done.length }),
              title: uiText("design.comments.tabDone", { count: groups.done.length })
            }
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "grid",
          gap: 8,
          padding: 12,
          alignContent: "start"
        }}
      >
        {tab === "open" ? (
          groups.open.length === 0 ? (
            <Tips mode={mode} />
          ) : (
            groups.open.map((entry) => card(entry.pin, entry.number))
          )
        ) : groups.done.length === 0 ? (
          <EmptyState compact mode={mode} text={uiText("design.comments.doneEmpty")} />
        ) : (
          groups.done.map((pin) => card(pin, null))
        )}
      </div>
      {props.error ? (
        <span
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "0 12px 8px",
            ...sizeStyle("caption"),
            color: palette.danger
          }}
        >
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{props.error}</span>
          {props.onDismissError ? (
            <ToolbarButton
              mode={mode}
              label={uiText("design.bar.dismiss")}
              glyph="x"
              size={tileSizes.xs}
              glyphSize={iconSizes.chevron}
              onClick={props.onDismissError}
            />
          ) : null}
        </span>
      ) : null}
      {tab === "open" && props.canSend && groups.unsent > 0 ? (
        <div>
          <Divider mode={mode} />
          <div style={{ padding: 12 }}>
            <Button
              mode={mode}
              variant="primary"
              disabled={props.sending}
              onClick={props.onSend}
              style={{ width: "100%" }}
            >
              {props.sending
                ? uiText("design.common.sending")
                : uiText("design.comments.giveNotes", { count: groups.unsent })}
            </Button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
