/**
 * Sidebar workspace/project switcher card — Swift `ContentViewSidebar`
 * `projectSwitcher` / `chatSwitcher`: 46 pt card (chromeRaised 0.72 +
 * borderSoft 0.88 overlay stroke), 28 pt badge, 13 pt semibold name with a
 * chevron, 10 pt subtitle, connection dot. Clicking presents the Swift popover
 * (300 wide, arrow centred on the card) with the chat-project content from
 * `WorkspaceSwitcherPopovers.tsx`.
 */

import { useRef, useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import {
  connectionLabel,
  isPendingConnection
} from "../../application/derived/connection-notice.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopoverPanel, POPOVER_METRICS } from "../../ui/primitives/Popover.js";
import {
  paletteFor,
  sidebarDerivedColors,
  sidebarMetrics,
  type ThemeMode,
  motion,
  layers,
  lineHeights,
  iconSizes,
  tileSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { ChatSwitcherContent } from "./WorkspaceSwitcherPopovers.js";
import { uiText } from "../../i18n/ui-text.js";

export interface WorkspaceSwitcherProps {
  mode: ThemeMode;
  workspaceName: string;
  workspacePath?: string | undefined;
  projects?: ChatProjectSummary[] | undefined;
  activeProjectIcon?: string | undefined;
  activeProjectColor?: string | undefined;
  activeProjectSubtitle?: string | undefined;
  connection?: StoreConnectionStatus | undefined;
  onOpenProjects?: (() => void) | undefined;
  onNewProject?: (() => void) | undefined;
  /** Opens Settings on the project group's first pane ("Project Settings…"). */
  onOpenProjectSettings?: (() => void) | undefined;
  onSelectProject?: ((id: string) => void) | undefined;
  onCopyPath?: (() => void) | undefined;
  onReveal?: (() => void) | undefined;
}

/** Popover geometry relative to the switcher container (Swift 09 capture). */
const POPOVER_WIDTH = 300;
const CARD_INSET = 12;
/** Keeps the popover off the sidebar edges, which clip it. @provenance design */
const POPOVER_EDGE_MARGIN = 8;

/**
 * Popover frame inside its container: at most `POPOVER_WIDTH`, never wider than the container less
 * the edge margins, centred under the card but clamped inside, with the arrow still at the card.
 */
export function popoverPlacement(
  containerWidth: number,
  cardCenter: number
): { width: number; left: number; arrowX: number } {
  const width = Math.min(POPOVER_WIDTH, Math.max(0, containerWidth - POPOVER_EDGE_MARGIN * 2));
  const left = Math.max(
    POPOVER_EDGE_MARGIN,
    Math.min(cardCenter - width / 2, containerWidth - width - POPOVER_EDGE_MARGIN)
  );
  const arrowX = Math.min(
    width - POPOVER_METRICS.radius,
    Math.max(POPOVER_METRICS.radius, cardCenter - left)
  );
  return { width, left, arrowX };
}

/** The card's name + chevron row over the subtitle line. */
function SwitcherLabel({
  mode,
  open,
  name,
  subtitle
}: {
  mode: ThemeMode;
  open: boolean;
  name: string;
  subtitle: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        <span
          style={{
            ...roleStyle("body", "semibold"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {name}
        </span>
        <span
          aria-hidden="true"
          style={{
            color: palette.inkMuted,
            flexShrink: 0,
            display: "inline-flex",
            transition: `transform ${motion.standard}`,
            transform: open ? "rotate(180deg)" : undefined
          }}
        >
          <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
        </span>
      </span>
      <span
        style={{
          ...sizeStyle("badge", "regular"),
          lineHeight: lineHeights.micro,
          color: palette.inkMuted,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {subtitle}
      </span>
    </span>
  );
}

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps): JSX.Element {
  const { mode, workspaceName, workspacePath, connection } = props;
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const connected = connection === "ready";
  const connecting = isPendingConnection(connection);
  const dotColor = connected ? palette.success : connecting ? palette.accent : palette.danger;
  const dotHelp = connectionLabel(connection);

  const run = (action: (() => void) | undefined) => (): void => {
    setOpen(false);
    action?.();
  };
  // The sidebar is resizable: point the arrow at the measured card, not a
  // fixed column width.
  const cardWidth =
    cardRef.current?.offsetWidth || SHELL_METRICS.sidebarDefaultWidth - CARD_INSET * 2;
  const cardCenter = CARD_INSET + cardWidth / 2;
  const containerWidth = containerRef.current?.offsetWidth || SHELL_METRICS.sidebarDefaultWidth;
  const placement = popoverPlacement(containerWidth, cardCenter);

  return (
    <div
      ref={containerRef}
      style={{
        padding: `0 ${CARD_INSET}px 12px`,
        position: "relative",
        zIndex: open ? layers.raised : layers.content
      }}
    >
      <button
        ref={cardRef}
        type="button"
        aria-label={uiText("shell.switcher.switchChatProject")}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
        title={workspacePath || undefined}
        className="cx-spring"
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          gap: 10,
          height: sidebarMetrics.projectHeight,
          padding: "0 10px",
          borderRadius: sidebarMetrics.rowCornerRadius,
          textAlign: "start",
          background: derived.switcherFill,
          boxShadow: `inset 0 0 0 1px ${derived.switcherStroke}`
        }}
      >
        <ProjectBadge
          mode={mode}
          iconId={props.activeProjectIcon ?? "chat-circle"}
          colorId={props.activeProjectColor ?? "amber"}
          size={tileSizes.md}
          glyphSize={iconSizes.inline}
          emphasized
        />
        <SwitcherLabel
          mode={mode}
          open={open}
          name={workspaceName}
          subtitle={props.activeProjectSubtitle ?? uiText("shell.switcher.projectMemoryOn")}
        />
        <span
          role="img"
          aria-label={dotHelp}
          title={dotHelp}
          style={{ width: 8, height: 8, borderRadius: "50%", background: dotColor, flexShrink: 0 }}
        />
      </button>

      {open ? (
        <PopoverPanel
          mode={mode}
          label={uiText("shell.switcher.chatPopover")}
          width={placement.width}
          arrowX={placement.arrowX}
          anchorRef={cardRef}
          onClose={() => setOpen(false)}
          style={{
            top: sidebarMetrics.projectHeight + POPOVER_METRICS.arrowHeight + 2,
            left: placement.left
          }}
        >
          <ChatSwitcherContent
            mode={mode}
            projects={props.projects ?? []}
            workspacePath={workspacePath}
            onManage={run(props.onOpenProjects)}
            onNew={run(props.onNewProject)}
            onOpenProjectSettings={run(props.onOpenProjectSettings)}
            onSelect={(id) => {
              setOpen(false);
              props.onSelectProject?.(id);
            }}
            onReveal={run(props.onReveal)}
            onCopy={run(props.onCopyPath)}
          />
        </PopoverPanel>
      ) : null}
    </div>
  );
}
