/**
 * The content area of a project home's Knowledge or Settings tab: the Settings window's section list
 * on the left, one section on the right that takes the rest of the width and scrolls on its own. Where
 * the area is too narrow for both, the list becomes the menu the Settings window shows
 * (Swift `ProjectHomeSectionPage`).
 */

import type { JSX, ReactNode } from "react";
import { shellModalShowsSidebar } from "../../application/derived/shell-modal-metrics.js";
import type { ProjectHomeSection } from "../../application/project-home.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { SettingsPaneTitleContext } from "../../ui/primitives/SettingsPaneCard.js";
import { radii, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  ShellModalCompactPicker,
  ShellModalSidebar,
  ShellModalSidebarGroup
} from "../shell/ShellModal.js";
import { ShellModalSidebarRow } from "../shell/ShellModalSidebarRow.js";

export interface SectionEntry {
  id: ProjectHomeSection;
  title: string;
  glyph: string;
  /** The project decides something in here itself. */
  marked?: boolean;
}

export function ProjectHomeSectionPage(props: {
  mode: ThemeMode;
  /** The tab's title: the list's accessible name. */
  label: string;
  sections: readonly SectionEntry[];
  selection: ProjectHomeSection;
  onSelect: (section: ProjectHomeSection) => void;
  children: ReactNode;
}): JSX.Element {
  const { mode, sections, selection } = props;
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const wide = width === null || shellModalShowsSidebar(width);
  const section = (
    <div
      key={selection}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        overflowY: "auto"
      }}
    >
      <SettingsPaneTitleContext.Provider
        value={sections.find((entry) => entry.id === selection)?.title ?? null}
      >
        {props.children}
      </SettingsPaneTitleContext.Provider>
    </div>
  );
  return (
    <div
      ref={frameRef}
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: wide ? "row" : "column",
        gap: wide ? 20 : 12,
        alignItems: "stretch"
      }}
    >
      {wide ? (
        <div style={{ borderRadius: radii.card, overflow: "hidden", display: "flex" }}>
          <ShellModalSidebar mode={mode} label={props.label}>
            <ShellModalSidebarGroup>
              {sections.map((entry) => (
                <ShellModalSidebarRow
                  key={entry.id}
                  mode={mode}
                  title={entry.title}
                  glyph={entry.glyph}
                  selected={entry.id === selection}
                  marked={entry.marked === true}
                  onSelect={() => props.onSelect(entry.id)}
                />
              ))}
            </ShellModalSidebarGroup>
          </ShellModalSidebar>
        </div>
      ) : (
        <div style={{ flexShrink: 0 }}>
          <ShellModalCompactPicker
            mode={mode}
            label={props.label}
            value={selection}
            options={sections.map((entry) => ({
              value: entry.id,
              label: entry.title,
              glyph: entry.glyph
            }))}
            onSelect={props.onSelect}
          />
        </div>
      )}
      {section}
    </div>
  );
}
