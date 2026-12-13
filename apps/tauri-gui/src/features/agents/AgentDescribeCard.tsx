/**
 * The describe card of the Agents page: a sentence about the job (prose font,
 * composer look), "When?" chips and the send button. A sentence alone is
 * drafted by the model (`draftAgent`) and confirmed on a card; a chip or
 * "More…" is an explicit pick and only pre-fills the editor — the text becomes
 * the instructions, a chip a first trigger, "More…" opens the trigger sheet.
 * When no draft can be had the plain pre-fill opens, silently.
 */

import { useState, type JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { AgentDraft, AgentPrefill } from "../../domain/agent-editor.js";
import {
  dailyScheduleTrigger,
  TRIGGER_CHIPS,
  type TriggerChipId
} from "../../domain/agent-triggers.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  radii,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { AgentDraftCard } from "./AgentDraftCard.js";
import { useDraftFlow } from "./use-draft-flow.js";
import { TextArea } from "../../ui/primitives/TextField.js";

export function prefillFor(prompt: string, chip: TriggerChipId | null): AgentPrefill {
  const text = prompt.trim();
  return {
    ...(text ? { prompt: text } : {}),
    ...(chip === "daily" ? { trigger: dailyScheduleTrigger() } : {}),
    ...(chip === "folder" ? { sheet: "folder" as const } : {})
  };
}

export function AgentDescribeCard({
  mode,
  showChips,
  services,
  existingNames,
  onContinue,
  onCreate
}: {
  mode: ThemeMode;
  /** The Code tab edits no triggers (agents there start with `@`). */
  showChips: boolean;
  services: AgentEditorServices;
  existingNames: readonly string[];
  onContinue: (prefill: AgentPrefill) => void;
  /** Saves a drafted agent as confirmed (and simulates it); resolves to an error message, null on success. */
  onCreate: (draft: AgentDraft, simulate: boolean) => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [text, setText] = useState("");
  const [chip, setChip] = useState<TriggerChipId | null>(null);
  const activeChip = showChips ? chip : null;
  const canSend = text.trim().length > 0 || activeChip !== null;
  const flow = useDraftFlow({
    services,
    existingNames,
    onEdit: onContinue,
    onFallback: (typed) => onContinue(prefillFor(typed, null)),
    onCreate: async (draft, simulate) => {
      const failure = await onCreate(draft, simulate);
      if (failure === null) setText("");
      return failure;
    }
  });
  const send = (): void => {
    // A sentence alone is drafted; a chip is the user's own pick of "when".
    if (activeChip === null && text.trim().length > 0) flow.submit(text.trim());
    else onContinue(prefillFor(text, activeChip));
  };
  if (flow.pending) {
    return (
      <AgentDraftCard
        mode={mode}
        view={flow.pending.view}
        showTriggers={showChips}
        creatable={flow.pending.creatable !== null}
        creating={flow.creating}
        error={flow.error}
        onEdit={flow.edit}
        onCreate={() => flow.create(false)}
        onCreateAndSimulate={() => flow.create(true)}
        onDismiss={flow.dismiss}
      />
    );
  }
  return (
    <section
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: radii.emptyCard,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <TextArea
        mode={mode}
        fluid
        aria-label={uiText("agents.describe.label")}
        value={text}
        rows={3}
        disabled={flow.drafting}
        placeholder={uiText("agents.describe.placeholder")}
        onChange={(event) => setText(event.target.value)}
        style={{
          border: "none",
          background: "transparent",
          fontFamily: fontStacks.prose,
          ...sizeStyle("body")
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {showChips ? (
          <>
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("agents.describe.when")}
            </span>
            <div
              role="radiogroup"
              aria-label={uiText("agents.describe.when")}
              style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
            >
              {TRIGGER_CHIPS.map((id) => (
                <Chip
                  key={id}
                  mode={mode}
                  radio
                  selected={chip === id}
                  onClick={() => setChip(chip === id ? null : id)}
                >
                  {uiText(`agents.describe.chip.${id}`)}
                </Chip>
              ))}
            </div>
            <Chip
              mode={mode}
              onClick={() => onContinue({ ...prefillFor(text, null), sheet: "schedule" })}
            >
              {uiText("agents.describe.more")}
            </Chip>
          </>
        ) : null}
        {flow.drafting ? (
          <span role="status" style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("agents.draft.drafting")}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={uiText("agents.describe.continue")}
          title={uiText("agents.describe.continue")}
          disabled={!canSend || flow.drafting}
          onClick={send}
          style={{
            marginInlineStart: "auto",
            width: 32,
            height: 32,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radii.emptyCard,
            border: "none",
            background: palette.accent,
            color: palette.onAccent,
            opacity: canSend && !flow.drafting ? 1 : 0.4
          }}
        >
          <PhosphorGlyph
            id={flow.drafting ? "circle-notch" : "arrow-up"}
            size={iconSizes.toolbar}
          />
        </button>
      </div>
    </section>
  );
}
