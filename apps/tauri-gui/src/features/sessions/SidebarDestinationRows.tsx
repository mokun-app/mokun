/**
 * Destinations below "New chat" and "Search" (Claude / ChatGPT): Library,
 * Automations, Skills and Connectors, in the sidebar's compact row (`SidebarNavRow`) — muted
 * glyph, no accent. The page on screen gets the selected-row fill and a semibold title
 * (`aria-current="page"`). State lives in `application/chat-destination.ts`;
 * this row only reports the pick.
 */

import type { JSX } from "react";
import type { ChatDestinationPage } from "../../application/chat-destination.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { SidebarNavRow } from "./SidebarNavRow.js";

/**
 * Sidebar destination wiring; omitted in the Design tab. A row shows when its
 * handler is given: the Chat tab has all four, the Code tab all but the Library. The
 * Archive page is reached from the list's last row, not from here, but a page
 * on screen unselects the chat row all the same.
 */
export interface SidebarDestinations {
  /** The page on screen; null while the chat shows. */
  current: ChatDestinationPage | null;
  onOpenLibrary?: (() => void) | undefined;
  onOpenAgents?: (() => void) | undefined;
  onOpenSkills?: (() => void) | undefined;
  onOpenConnectors?: (() => void) | undefined;
  /** Runs waiting on the user: a count badge on the Agents row. */
  agentsWaiting?: number | undefined;
}

type RowPage = Exclude<ChatDestinationPage, "archive" | "projectHome">;

const ROWS: ReadonlyArray<{ page: RowPage; title: string; glyph: string }> = [
  { page: "library", title: uiText("library.title"), glyph: "books" },
  { page: "agents", title: uiText("agents.page.title"), glyph: "lightning" },
  { page: "skills", title: uiText("skills.page.title"), glyph: "book-open" },
  { page: "connectors", title: uiText("mcp.page.title"), glyph: "plug" }
];

const HANDLER: Readonly<
  Record<RowPage, "onOpenLibrary" | "onOpenAgents" | "onOpenSkills" | "onOpenConnectors">
> = {
  library: "onOpenLibrary",
  agents: "onOpenAgents",
  skills: "onOpenSkills",
  connectors: "onOpenConnectors"
};

export function SidebarDestinationRows({
  mode,
  destinations
}: {
  mode: ThemeMode;
  destinations: SidebarDestinations;
}): JSX.Element {
  return (
    <>
      {ROWS.map((row) => {
        const onClick = destinations[HANDLER[row.page]];
        return onClick ? (
          <SidebarNavRow
            key={row.page}
            mode={mode}
            label={row.title}
            glyph={row.glyph}
            active={destinations.current === row.page}
            onClick={onClick}
            trailing={
              row.page === "agents" && destinations.agentsWaiting ? (
                <WaitingBadge mode={mode} count={destinations.agentsWaiting} />
              ) : undefined
            }
          />
        ) : null;
      })}
    </>
  );
}

function WaitingBadge({ mode, count }: { mode: ThemeMode; count: number }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      aria-label={uiText("agents.waiting.badge", { count })}
      style={{
        minWidth: 18,
        padding: "0 6px",
        borderRadius: radii.tile,
        textAlign: "center",
        ...sizeStyle("badge", "semibold"),
        background: palette.warningSoft,
        color: palette.warning
      }}
    >
      {count}
    </span>
  );
}
