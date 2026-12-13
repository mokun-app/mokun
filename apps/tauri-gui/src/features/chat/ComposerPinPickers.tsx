/**
 * Composer picker contents (Swift `ComposerSkillsPopover`, `ComposerMcpPopover`).
 * Skills and MCP open from their context-strip chips, or from the "+" menu.
 * The skills picker lists every installed skill and invokes the pick for the
 * next message; the MCP picker checks what this chat pinned.
 * Anchoring, title, footer and dismissal belong to `ComposerPopoverAnchor`;
 * these modules render only the rows (plus the one-line summaries both
 * entry points show).
 */

import type { JSX } from "react";
import {
  buildComposerMcpCatalog,
  composerMcpStatusLabel,
  displayMcpServerName,
  EMPTY_TOOL_DIAGNOSTICS,
  type ToolDiagnosticsView
} from "../../domain/composer-tool-surface.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  ComposerPickerEmpty,
  ComposerPickerRow,
  ComposerPickerScroll
} from "./ComposerPickerRow.js";
import type { SkillCatalogEntry } from "./composer-types.js";
import { uiText } from "../../i18n/ui-text.js";

/**
 * Open composer popover. `skills` / `mcp` anchor on their strip chips;
 * `add` is the "+" menu and `add-skills` / `add-mcp` its sub-pickers shown in
 * the same card.
 */
export type PickerMenu = "add" | "add-skills" | "add-mcp" | "skills" | "mcp";

/** Swift `ComposerPickerHelp.skills`, short form. */
export function skillsPickerSummary(skills: ReadonlyArray<SkillCatalogEntry> | null): string {
  if (skills === null) return uiText("chat.pickers.loadingSkills");
  if (skills.length === 0) return uiText("chat.pickers.noneInstalled");
  return uiText("chat.pickers.skillsPick");
}

/** Swift `mcpPickerHelp`, short form: the servers on in this chat. */
export function mcpPickerSummary(pinned: ReadonlySet<string>): string {
  if (pinned.size === 0) return uiText("chat.pickers.offInChat");
  return [...pinned].sort().map(displayMcpServerName).join(", ");
}

export const PICKER_TITLES = {
  skills: uiText("chat.pickers.skillsTitle"),
  mcp: uiText("chat.pickers.mcpTitle")
} as const;

/** The picker's footer offers "Manage…"; an empty list says only what is missing. */
export function SkillsPickerContent({
  mode,
  skills,
  onInvoke
}: {
  mode: ThemeMode;
  skills: SkillCatalogEntry[] | null;
  onInvoke: (skill: SkillCatalogEntry) => void;
}): JSX.Element {
  if (skills === null)
    return <ComposerPickerEmpty mode={mode} message={uiText("chat.pickers.loadingSkills")} />;
  if (skills.length === 0) {
    return <ComposerPickerEmpty mode={mode} message={uiText("chat.pickers.noSkills")} />;
  }
  return (
    <ComposerPickerScroll>
      {skills.map((skill) => (
        <ComposerPickerRow
          key={skill.id}
          mode={mode}
          selected={false}
          role="menuitem"
          glyph="book"
          title={skill.name}
          subtitle={skill.description || uiText("chat.pickers.noDescription")}
          subtitleLines={2}
          onSelect={() => onInvoke(skill)}
        />
      ))}
    </ComposerPickerScroll>
  );
}

export function McpPickerContent({
  mode,
  servers,
  pinned,
  diagnostics,
  onToggle
}: {
  mode: ThemeMode;
  servers: Array<{ name: string; enabled: boolean }> | null;
  pinned: ReadonlySet<string>;
  diagnostics?: ToolDiagnosticsView | undefined;
  onToggle: (name: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  if (servers === null)
    return <ComposerPickerEmpty mode={mode} message={uiText("chat.pickers.loadingServers")} />;
  const entries = buildComposerMcpCatalog({
    configured: servers,
    diagnostics: diagnostics ?? EMPTY_TOOL_DIAGNOSTICS,
    pinnedServerIds: pinned
  });
  if (entries.length === 0) {
    return <ComposerPickerEmpty mode={mode} message={uiText("chat.pickers.noMcp")} />;
  }
  return (
    <ComposerPickerScroll>
      {entries.map((entry) => {
        const on = pinned.has(entry.serverId);
        return (
          <ComposerPickerRow
            key={entry.serverId}
            mode={mode}
            selected={on}
            glyph="circle"
            title={displayMcpServerName(entry.serverId)}
            subtitle={composerMcpStatusLabel(entry)}
            leading={
              <span
                aria-hidden="true"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  flexShrink: 0,
                  background: entry.isConnected
                    ? palette.success
                    : entry.isConfigEnabled
                      ? palette.accent
                      : palette.inkMuted
                }}
              />
            }
            onSelect={() => onToggle(entry.serverId)}
          />
        );
      })}
    </ComposerPickerScroll>
  );
}
