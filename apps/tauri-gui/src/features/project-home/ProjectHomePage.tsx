/**
 * A chat project's home (Swift `ProjectHomePage` + `ProjectHomeScaffold`): the project's badge, name and
 * name on one line with "New chat" and the "…" menu on top, then four tabs —
 * Chats, Files, Knowledge and Settings — in one centered column. The tabs' content is the host's: this
 * is the frame, scrolling as a whole unless a tab lays a section list beside one section that scrolls
 * itself.
 */

import type { JSX, ReactNode } from "react";
import { PROJECT_HOME_TABS, type ProjectHomeTab } from "../../application/project-home.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import {
  iconSizes,
  paletteFor,
  roleStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";

/** One column for the header, the tabs and every tab's content: the Chats tab sets a list beside its overview. @provenance design (Swift `pageMaxWidth`) */
const HOME_MAX_WIDTH = 1040;

/** The page's side inset. @provenance design (Swift `ProjectHomeScaffold` horizontal padding) */
const HOME_INSET = 28;

export interface ProjectHomePageProps {
  mode: ThemeMode;
  project: Pick<ChatProjectSummary, "name" | "icon" | "color">;
  /** The tabs the control offers; a chat project's four by default. */
  tabs?: readonly ProjectHomeTab[];
  /** A quiet line under the name (a code workspace's path). */
  subtitle?: ReactNode;
  /** A state chip before the "…" button. */
  chip?: ReactNode;
  tab: ProjectHomeTab;
  /** The tab control's visible text of each tab (counts on Chats and Files). */
  tabLabel: (tab: ProjectHomeTab) => string;
  onTab: (tab: ProjectHomeTab) => void;
  /** Opens the "…" menu at the button. */
  onActions: (anchor: { x: number; y: number }) => void;
  /** Starts a chat in this project (the header's primary action); absent: the composer is the start. */
  onNewChat?: (() => void) | undefined;
  /** The tab holds its own scrolling regions (a section list beside one section). */
  fillsHeight: boolean;
  children: ReactNode;
}

export function ProjectHomePage(props: ProjectHomePageProps): JSX.Element {
  const { mode, project, tab, fillsHeight } = props;
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        overflowY: fillsHeight ? "hidden" : "auto",
        padding: `40px ${HOME_INSET}px ${fillsHeight ? 28 : 48}px`
      }}
    >
      <div
        style={{
          ...windowAxisColumnStyle(HOME_MAX_WIDTH),
          flex: fillsHeight ? 1 : undefined,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: 24
        }}
      >
        <header style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <ProjectBadge
            mode={mode}
            iconId={project.icon}
            colorId={project.color}
            size={tileSizes.xl}
            glyphSize={iconSizes.large}
            emphasized
          />
          <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
            <h1
              style={{
                margin: 0,
                ...roleStyle("displayTitle"),
                color: palette.ink,
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                overflowWrap: "anywhere"
              }}
            >
              {project.name}
            </h1>
            {props.subtitle}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {props.chip}
            {props.onNewChat ? (
              <Button mode={mode} variant="primary" onClick={props.onNewChat}>
                <PhosphorGlyph id="plus" size={iconSizes.inline} />{" "}
                {uiText("nav.sessionList.newChat")}
              </Button>
            ) : null}
            <ToolbarButton
              mode={mode}
              label={uiText("chatTree.projectActions")}
              glyph="dots-three"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                props.onActions({ x: box.left, y: box.bottom + 4 });
              }}
            />
          </div>
        </header>
        <div style={{ alignSelf: "flex-start" }}>
          <SegmentedControl<ProjectHomeTab>
            mode={mode}
            scale="settings"
            label={uiText("projectHome.tabs")}
            value={tab}
            onChange={props.onTab}
            segments={(props.tabs ?? PROJECT_HOME_TABS).map((entry) => ({
              value: entry,
              title: props.tabLabel(entry),
              label: uiText(`projectHome.tab.${entry}`)
            }))}
          />
        </div>
        {props.children}
      </div>
    </div>
  );
}
