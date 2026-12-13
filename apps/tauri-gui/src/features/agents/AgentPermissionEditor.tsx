/**
 * The permission editor ("Allowed when unattended"): one card holding the
 * groups — Connections · Files & folders · Web, and behind "Commands and
 * rules…" Commands and the rules no group knows — each group one row of chips,
 * each rule edited in place and marked against the saved agent (new · edited ·
 * struck through until Save); a muted line says that everything else pauses
 * and asks. It writes the existing rule grammar into the draft's `grants`;
 * Save stores them, Revert resets them.
 */

import { useMemo, useRef, useState, type JSX, type Ref } from "react";
import type { GrantsDescriptionView } from "../../application/agents-api.js";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import { grantLabelOf } from "../../domain/agent-inbox.js";
import { EMPTY_GRANT_SECTIONS, type GrantChange } from "../../domain/agent-grant-sections.js";
import { diffCounts, diffGrantSections, rowSnapshots } from "../../domain/agent-grant-diff.js";
import type { AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { SettingsCard, SettingsSectionHeader } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { UnsavedBar } from "./AgentPermissionBar.js";
import { ConnectionsSection } from "./AgentPermissionConnections.js";
import { FilesSection, type SectionProps } from "./AgentPermissionSections.js";
import { CommandsSection, OtherRulesSection, WebSection } from "./AgentPermissionWebCommands.js";
import { useDebouncedAsync } from "./use-debounced-async.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface PermissionEditorProps {
  mode: ThemeMode;
  grants: string[];
  locked: boolean;
  /** The saved agent: its labels, its "last used" times, its suggestions; null for a new one. */
  original: AgentView | null;
  services: Pick<AgentEditorServices, "describeGrants" | "editGrants">;
  /** Rules to draw as new (a dry run asked for them). */
  highlight: ReadonlySet<string>;
  onChange: (grants: string[]) => void;
  onPickFolder: () => Promise<string | null>;
  /** The Customize pane of MCP connectors. */
  onConnect: () => void;
  /** The element "Review" scrolls to. */
  anchorRef?: Ref<HTMLDivElement>;
}

/**
 * The runtime's reading of the grants (sections), held across the next lookup
 * so the lists do not blink away while a change is on its way; null grants ask nothing.
 */
function useGrantsDescription(
  grants: readonly string[] | null,
  describe: PermissionEditorProps["services"]["describeGrants"]
): GrantsDescriptionView | null {
  const answer = useDebouncedAsync(
    grants === null ? null : JSON.stringify(grants),
    () => describe(grants ?? []),
    0
  );
  const last = useRef<GrantsDescriptionView | null>(null);
  if (answer.value) last.current = answer.value;
  return answer.value ?? last.current;
}

/** Applies changes through the runtime one after the other; `busy` while they are on their way. */
function useGrantEdits(props: PermissionEditorProps): {
  apply: SectionProps["apply"];
  busy: boolean;
  error: string | null;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lags a render behind: a second click in the same tick must still find the edit running.
  const running = useRef(false);
  const apply: SectionProps["apply"] = (changes) => {
    if (running.current) return;
    running.current = true;
    const list: readonly GrantChange[] = Array.isArray(changes)
      ? changes
      : [changes as GrantChange];
    setBusy(true);
    setError(null);
    void (async () => {
      let grants: readonly string[] = props.grants;
      for (const change of list) {
        const next = await props.services.editGrants(grants, change);
        if (next === null || !Array.isArray(next)) {
          setError(next === null ? uiText("agents.permissions.editFailed") : next.error);
          break;
        }
        grants = next;
      }
      if (grants !== props.grants) props.onChange([...grants]);
    })()
      .catch(() => setError(uiText("agents.permissions.editFailed")))
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  };
  return { apply, busy, error };
}

/** The quiet opener of Commands and Additional rules, which stay folded away until one holds a rule. */
function MoreOpener({ mode, onOpen }: { mode: ThemeMode; onOpen: () => void }): JSX.Element {
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{
        padding: 0,
        ...sizeStyle("bodySmall"),
        color: paletteFor(mode).inkMuted
      }}
    >
      {uiText("agents.permissions.more")}
    </button>
  );
}

/** Offers on top of the grants: the runtime's learned read rules the draft does not hold yet. */
function openSuggestions(props: PermissionEditorProps): SectionProps["suggestions"] {
  if (props.locked) return [];
  return (props.original?.grantSuggestions ?? []).filter(
    (suggestion) => !props.grants.includes(suggestion.rule)
  );
}

export function PermissionEditor(props: PermissionEditorProps): JSX.Element {
  const { mode, grants, original } = props;
  const palette = paletteFor(mode);
  const described = useGrantsDescription(grants, props.services.describeGrants);
  const savedGrants = original ? original.grants : null;
  const savedDescribed = useGrantsDescription(savedGrants, props.services.describeGrants);
  const [now] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const edits = useGrantEdits(props);
  const sections = described?.sections ?? EMPTY_GRANT_SECTIONS;
  const diff = useMemo(
    () => diffGrantSections(savedDescribed?.sections ?? null, sections),
    [savedDescribed, sections]
  );
  const section: SectionProps = {
    mode,
    sections,
    saved: savedGrants,
    lastUsedAt: original?.grantLastUsedAt,
    highlight: props.highlight,
    diff,
    suggestions: openSuggestions(props),
    labelOf: (rule) => grantLabelOf(original, rule),
    locked: props.locked || edits.busy,
    now,
    apply: edits.apply
  };
  // Commands and Additional rules stay folded away until one holds a rule (or lost one, still to undo).
  const holds = (group: "commands" | "other"): boolean =>
    sections[group].length > 0 || diff.removed.some((row) => row.group === group);
  const showMore = holds("commands") || holds("other") || expanded;
  const allowed = rowSnapshots(sections).length;
  const muted = { ...sizeStyle("bodySmall"), color: palette.inkMuted } as const;
  return (
    <div ref={props.anchorRef}>
      <section
        aria-label={uiText("agents.editor.mayDo")}
        style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}
      >
        <SettingsSectionHeader
          mode={mode}
          title={uiText("agents.editor.mayDo")}
          subtitle={uiText("agents.editor.mayDoNote")}
          accessory={
            allowed === 0 ? null : (
              <span style={muted}>
                {uiText("agents.permissions.countLine", { count: allowed })}
              </span>
            )
          }
        />
        {edits.error ? <InlineError mode={mode}>{edits.error}</InlineError> : null}
        <SettingsCard mode={mode} dense>
          <ConnectionsSection {...section} onConnect={props.onConnect} />
          <FilesSection {...section} onPickFolder={props.onPickFolder} />
          <WebSection {...section} />
          {showMore ? <CommandsSection {...section} /> : null}
          {showMore && holds("other") ? (
            <OtherRulesSection props={section} labelOf={section.labelOf} />
          ) : null}
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              flexWrap: "wrap",
              columnGap: 12
            }}
          >
            <p style={{ ...muted, display: "flex", alignItems: "center", gap: 6, margin: 0 }}>
              <PhosphorGlyph id="pause" size={iconSizes.caption} />
              {uiText("agents.permissions.everythingElse")}
            </p>
            {showMore ? null : <MoreOpener mode={mode} onOpen={() => setExpanded(true)} />}
          </div>
        </SettingsCard>
        {original ? (
          <UnsavedBar
            mode={mode}
            counts={diffCounts(diff)}
            disabled={props.locked || edits.busy}
            onRevert={() => props.onChange([...original.grants])}
          />
        ) : null}
      </section>
    </div>
  );
}
