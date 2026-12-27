/**
 * The permission editor's Web and Commands groups and the rules no group
 * knows ("Additional rules"), each a view over the runtime's
 * `describeAgentGrants` sections. Same contract as `AgentPermissionSections`:
 * a click asks the runtime to apply one change; nothing here knows a rule's
 * spelling.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { fontStacks, iconSizes, paletteFor, sizeStyle } from "../../ui/theme/tokens.js";
import { AddChip } from "./AgentChips.js";
import { GrantChip, PermissionGroup } from "./AgentPermissionChip.js";
import { InlineAddChip } from "./AgentPermissionParts.js";
import {
  removedChips,
  suggestionChips,
  muted,
  removeRules,
  tagOf,
  usageOf,
  type SectionProps
} from "./AgentPermissionSections.js";

const noEdit = (): void => undefined;

/** A chip with no level of its own: its label, an optional note, remove. */
function PlainChip({
  props,
  tag,
  name,
  mono,
  lead,
  sub,
  label,
  title,
  removeLabel,
  onRemove
}: {
  props: SectionProps;
  tag: ReturnType<typeof tagOf>;
  name: string;
  mono?: boolean;
  /** Before the name: a mark such as the browser pointer. */
  lead?: JSX.Element | null;
  sub?: JSX.Element | null;
  label?: string;
  title?: string | undefined;
  removeLabel: string;
  onRemove: () => void;
}): JSX.Element {
  return (
    <GrantChip
      mode={props.mode}
      tag={tag}
      disabled={props.locked}
      label={label}
      title={title}
      removeLabel={removeLabel}
      onRemove={onRemove}
      undoLabel=""
      onUndo={noEdit}
      lead={
        <>
          {lead}
          {mono ? (
            <code
              style={{
                overflowWrap: "anywhere",
                fontFamily: fontStacks.mono,
                ...sizeStyle("caption")
              }}
            >
              {name}
            </code>
          ) : (
            <span style={{ overflowWrap: "anywhere" }}>{name}</span>
          )}
        </>
      }
      sub={sub ?? undefined}
    />
  );
}

/** The mark of a site the agent may operate in the browser; reading is the unmarked default. */
function OperateMark({ props }: { props: SectionProps }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      title={uiText("agents.permissions.operateSite")}
      style={{ display: "inline-flex", color: paletteFor(props.mode).inkMuted }}
    >
      <PhosphorGlyph id="cursor-click" size={iconSizes.inline} />
    </span>
  );
}

export function WebSection(props: SectionProps): JSX.Element {
  const { mode, locked, sections } = props;
  const { search, sites } = sections.web;
  const removed = props.diff.removed.web;
  const offerSearch = !search && !removed.search;
  // Reading any website is what the offer grants; a row of it, held or just removed, replaces it.
  const offerAll = ![...sites, ...removed.sites].some(
    (site) => !site.host && site.mode === "fetch"
  );
  const add = (text: string, choice: string | undefined): boolean => {
    const domain = text.trim();
    if (domain === "") return false;
    const kind = choice === "browser" ? "browser" : "fetch";
    props.apply({ kind: "domain", mode: kind, host: domain, add: true });
    return true;
  };
  return (
    <PermissionGroup
      mode={mode}
      title={uiText("agents.permissions.web")}
      note={uiText("agents.permissions.note.web")}
      glyph="globe"
      add={
        <InlineAddChip
          mode={mode}
          label={uiText("agents.permissions.addLabel.web")}
          ariaLabel={uiText("agents.permissions.addAria.web")}
          fieldLabel={uiText("agents.permissions.addSite")}
          placeholder={uiText("agents.permissions.sitePlaceholder")}
          disabled={locked}
          choices={[
            { value: "fetch", label: uiText("agents.permissions.site.read") },
            { value: "browser", label: uiText("agents.permissions.site.operate") }
          ]}
          choiceLabel={uiText("agents.permissions.siteChoice")}
          onAdd={add}
        />
      }
    >
      {search ? (
        <PlainChip
          props={props}
          tag={tagOf(props, search)}
          name={uiText("agents.permissions.search")}
          removeLabel={uiText("agents.permissions.removeSearch")}
          onRemove={() => props.apply({ kind: "webSearch", on: false })}
        />
      ) : null}
      {sites.map((site) => {
        const name = site.host ?? uiText("agents.permissions.allWebsites");
        const operates = site.mode === "browser";
        return (
          <PlainChip
            key={site.rowId}
            props={props}
            tag={tagOf(props, site)}
            name={name}
            lead={operates ? <OperateMark props={props} /> : null}
            label={uiText(
              operates
                ? "agents.permissions.siteAccess.operate"
                : "agents.permissions.siteAccess.read",
              { name }
            )}
            removeLabel={uiText("agents.permissions.removeSite", { domain: name })}
            onRemove={() => props.apply(removeRules(site.rules))}
          />
        );
      })}
      {removedChips(props, "web")}
      {suggestionChips(props, "domains")}
      {offerSearch ? (
        <AddChip
          mode={mode}
          disabled={locked}
          onClick={() => props.apply({ kind: "webSearch", on: true })}
        >
          {uiText("agents.permissions.search")}
        </AddChip>
      ) : null}
      {offerAll ? (
        <AddChip
          mode={mode}
          disabled={locked}
          onClick={() => props.apply({ kind: "domain", mode: "fetch", add: true })}
        >
          {uiText("agents.permissions.allWebsites")}
        </AddChip>
      ) : null}
    </PermissionGroup>
  );
}

export function CommandsSection(props: SectionProps): JSX.Element {
  const { mode, locked, sections } = props;
  const add = (text: string, _choice: string | undefined, placeholder: boolean): boolean => {
    const command = text.trim();
    if (command === "") return false;
    props.apply({ kind: placeholder ? "commandPattern" : "command", text: command, add: true });
    return true;
  };
  return (
    <PermissionGroup
      mode={mode}
      title={uiText("agents.permissions.commands")}
      note={uiText("agents.permissions.note.commands")}
      glyph="terminal"
      add={
        <InlineAddChip
          mode={mode}
          label={uiText("agents.permissions.addLabel.commands")}
          ariaLabel={uiText("agents.permissions.addAria.commands")}
          fieldLabel={uiText("agents.permissions.addCommand")}
          placeholder={uiText("agents.permissions.commandPlaceholder")}
          hint={uiText("agents.permissions.commandsNote")}
          toggle={{
            label: uiText("agents.permissions.commandPattern"),
            help: uiText("agents.permissions.commandPatternHelp")
          }}
          disabled={locked}
          monospace
          onAdd={add}
        />
      }
    >
      {sections.commands.map((entry) => {
        const use = usageOf(props, entry);
        const marker = entry.pattern ? (
          <span style={muted(mode)} title={uiText("agents.permissions.commandPatternHelp")}>
            {uiText("agents.permissions.commandPatternTag")}
          </span>
        ) : null;
        return (
          <PlainChip
            key={entry.command}
            props={props}
            tag={tagOf(props, entry)}
            name={entry.command}
            mono
            title={use.title}
            sub={
              <>
                {marker}
                {use.sub}
              </>
            }
            removeLabel={uiText("agents.permissions.removeCommand", { command: entry.command })}
            onRemove={() => props.apply({ kind: "command", text: entry.command, add: false })}
          />
        );
      })}
      {removedChips(props, "commands")}
    </PermissionGroup>
  );
}

/** Rules no group knows: shown with their runtime label, the raw rule next to it. */
export function OtherRulesSection({ props }: { props: SectionProps }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <PermissionGroup
      mode={props.mode}
      title={uiText("agents.permissions.other")}
      note={uiText("agents.permissions.note.other")}
      glyph="list-bullets"
    >
      {props.sections.other.map((entry) => {
        const { rule, label } = entry;
        const use = usageOf(props, entry);
        return (
          <PlainChip
            key={rule}
            props={props}
            tag={tagOf(props, entry)}
            name={label}
            title={use.title ?? (label !== rule ? rule : undefined)}
            removeLabel={uiText("agents.editor.removeGrant", { rule: label })}
            onRemove={() => props.apply(removeRules(entry.rules))}
            sub={
              <>
                {label !== rule ? (
                  <code
                    style={{
                      overflowWrap: "anywhere",
                      fontFamily: fontStacks.mono,
                      ...sizeStyle("caption"),
                      color: palette.inkMuted
                    }}
                  >
                    {rule}
                  </code>
                ) : null}
                {use.sub}
              </>
            }
          />
        );
      })}
      {removedChips(props, "other")}
    </PermissionGroup>
  );
}
