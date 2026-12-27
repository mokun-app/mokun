/**
 * The permission editor's Connections and Files & folders groups (Web and
 * Commands are `AgentPermissionWebCommands`), each a view over the runtime's
 * `describeAgentGrants` sections (`domain/agent-grant-sections.ts`). A click asks
 * the runtime to apply one change (`editAgentGrants`); nothing here knows a
 * rule's spelling, and nothing is saved from here — the editor's Save does that.
 */

import { useState, type JSX } from "react";
import {
  grantUse,
  FOLDER_LEVELS,
  type FolderLevel,
  type GrantChange,
  type GrantDiff,
  type GrantRowFacts,
  type GrantSectionsView
} from "../../domain/agent-grant-sections.js";
import type { GrantSuggestionView } from "../../domain/agent-dry-run.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { AddChip } from "./AgentChips.js";
import { GrantChip, PermissionGroup, type ChipTag } from "./AgentPermissionChip.js";
import { lastUsedLine } from "./AgentPermissionParts.js";

export interface SectionProps {
  mode: ThemeMode;
  sections: GrantSectionsView;
  /** The rules the saved agent has (anything else is new until saved); null for an agent not saved yet. */
  saved: readonly string[] | null;
  lastUsedAt: Readonly<Record<string, number>> | undefined;
  /** Rules to draw as new (a dry run asked for them). */
  highlight: ReadonlySet<string>;
  /** The draft's rows against the saved ones: what to mark as new, edited or removed. */
  diff: GrantDiff;
  /** Broader read rules the runtime learned, not granted yet. */
  suggestions: readonly GrantSuggestionView[];
  labelOf: (rule: string) => string;
  locked: boolean;
  now: number;
  /** Asks the runtime to apply these changes in order (`editAgentGrants`); the editor shows the result. */
  apply: (changes: GrantChange | readonly GrantChange[]) => void;
}

const FOLDER_KEY = {
  read: "read",
  readWrite: "write",
  delete: "delete"
} as const satisfies Record<FolderLevel, string>;

export const removeRules = (rules: readonly string[]): GrantChange[] =>
  rules.map((rule) => ({ kind: "removeRule", rule }));

/**
 * What a row's chip says about its use: the line as the chip's tooltip, and in
 * the chip itself only when the runtime offers to remove the unused rule.
 */
export function usageOf(
  props: SectionProps,
  facts: { rules: readonly string[]; unused: boolean }
): { title: string | undefined; sub: JSX.Element | null } {
  const line =
    props.saved === null || facts.rules.length === 0
      ? null
      : lastUsedLine(grantUse(facts, props.saved, props.lastUsedAt), props.now);
  return {
    title: line?.text,
    sub: line?.stale ? <span style={muted(props.mode)}>{line.text}</span> : null
  };
}

/** How a row differs from the saved agent: the diff first, then a dry run's ask for it. */
export function tagOf(props: SectionProps, row: GrantRowFacts): ChipTag {
  if (props.diff.changed.has(row.rowId)) return "edited";
  if (props.diff.added.has(row.rowId) || row.rules.some((rule) => props.highlight.has(rule))) {
    return "new";
  }
  return null;
}

export function muted(mode: ThemeMode) {
  return { ...sizeStyle("caption"), color: paletteFor(mode).inkMuted } as const;
}

export type GrantGroupId = "connections" | "files" | "web" | "commands" | "other";

/** The saved rows of one group the draft dropped, each with the words its chip shows. */
function removedRows(
  removed: GrantSectionsView,
  group: GrantGroupId
): ReadonlyArray<{ row: GrantRowFacts; name: string }> {
  switch (group) {
    case "connections":
      return removed.connections.map((row) => ({ row, name: row.label }));
    case "files":
      return removed.folders.map((row) => ({ row, name: row.label }));
    case "web":
      return [
        ...(removed.web.search
          ? [{ row: removed.web.search, name: uiText("agents.permissions.search") }]
          : []),
        ...removed.web.sites.map((row) => ({
          row,
          name: row.host ?? uiText("agents.permissions.allWebsites")
        }))
      ];
    case "commands":
      return removed.commands.map((row) => ({ row, name: row.command }));
    case "other":
      return removed.other.map((row) => ({ row, name: row.label }));
  }
}

/** The group's rows the saved agent had and the draft dropped: struck through until Save, Undo gives them back. */
export function removedChips(props: SectionProps, group: GrantGroupId): JSX.Element[] {
  return removedRows(props.diff.removed, group).map(({ row, name }) => (
    <GrantChip
      key={`removed:${row.rowId}`}
      mode={props.mode}
      tag="removed"
      lead={<strong style={{ fontWeight: "inherit" }}>{name}</strong>}
      removeLabel=""
      onRemove={() => undefined}
      undoLabel={uiText("agents.permissions.undoRemove", { name })}
      onUndo={() => props.apply(row.restore)}
      disabled={props.locked}
    />
  ));
}

/** Broader read rules the runtime learned from repeated allowed reads, offered inside the group they widen. */
export function suggestionChips(props: SectionProps, basis: "domains" | "folder"): JSX.Element[] {
  return props.suggestions
    .filter((suggestion) => (suggestion.basis === "domains") === (basis === "domains"))
    .map((suggestion) => (
      <AddChip
        key={suggestion.rule}
        mode={props.mode}
        title={suggestion.examples.join("\n")}
        disabled={props.locked}
        onClick={() => props.apply({ kind: "addRules", rules: [suggestion.rule] })}
      >
        {uiText(`agents.permissions.suggest.${basis}`, {
          count: suggestion.count,
          label: props.labelOf(suggestion.rule)
        })}
      </AddChip>
    ));
}

function folderOptions(): PopupMenuOption<FolderLevel>[] {
  return FOLDER_LEVELS.map((level) => ({
    value: level,
    label: uiText(`agents.permissions.folder.${FOLDER_KEY[level]}`)
  }));
}

/** The folder's level as a small trailing menu; delete stays in the danger tone. */
function LevelMenu({
  props,
  folder
}: {
  props: SectionProps;
  folder: GrantSectionsView["folders"][number];
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const options = folderOptions();
  const current = options.find((option) => option.value === folder.level);
  return (
    <PopupMenuButton
      mode={props.mode}
      variant="plain"
      ariaLabel={uiText("agents.permissions.levelFor", { name: folder.label })}
      options={options}
      value={folder.level}
      disabled={props.locked}
      onSelect={(level) => props.apply({ kind: "folder", path: folder.path, level })}
      trigger={
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            color: folder.level === "delete" ? palette.danger : palette.inkMuted
          }}
        >
          {current?.label}
          <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
        </span>
      }
    />
  );
}

export function FilesSection(
  props: SectionProps & { onPickFolder: () => Promise<string | null> }
): JSX.Element {
  const { mode, locked } = props;
  const palette = paletteFor(mode);
  const [error, setError] = useState<string | null>(null);
  const pick = (): void => {
    setError(null);
    props.onPickFolder().then(
      (path) => {
        if (path) props.apply({ kind: "folder", path, level: "read" });
      },
      () => setError(uiText("agents.trigger.pickFailed"))
    );
  };
  return (
    <PermissionGroup
      mode={mode}
      title={uiText("agents.permissions.files")}
      note={uiText("agents.permissions.note.files")}
      glyph="folder-open"
      add={
        <AddChip
          mode={mode}
          label={uiText("agents.permissions.addAria.files")}
          disabled={locked}
          onClick={pick}
        >
          {uiText("agents.permissions.addLabel.files")}
        </AddChip>
      }
      below={
        error ? (
          <span role="alert" style={{ ...sizeStyle("caption"), color: palette.danger }}>
            {error}
          </span>
        ) : null
      }
    >
      {props.sections.folders.map((folder) => {
        const remove: GrantChange = { kind: "folder", path: folder.path, level: null };
        const use = usageOf(props, folder);
        return (
          <GrantChip
            key={folder.path}
            mode={mode}
            tag={tagOf(props, folder)}
            title={use.title}
            removeLabel={uiText("agents.permissions.removeFolder", { path: folder.label })}
            disabled={locked}
            onRemove={() => props.apply(remove)}
            undoLabel=""
            onUndo={() => undefined}
            lead={
              // The chip names the folder; where it lies is one hover away.
              <span title={folder.path} style={{ overflowWrap: "anywhere" }}>
                {folder.label}
              </span>
            }
            sub={use.sub}
            control={<LevelMenu props={props} folder={folder} />}
          />
        );
      })}
      {removedChips(props, "files")}
      {suggestionChips(props, "folder")}
    </PermissionGroup>
  );
}
