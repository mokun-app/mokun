/** "Customize" of one local model: what it takes of the memory, and the choices that change it. */

import type { CSSProperties, JSX } from "react";
import type { LocalModelSetup } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ChangeBar } from "../../ui/primitives/ChangeBar.js";
import { Disclosure } from "../../ui/primitives/Disclosure.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  iconSizes,
  paletteFor,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_NAME } from "./local-model-actions.js";
import { neededText, overMiB, setupVerdict } from "./local-model-setup-text.js";
import { memorySize } from "./local-model-text.js";
import { MemoryBar, memoryColors } from "./LocalModelParts.js";
import { LocalModelExpertChoices, LocalModelSetupChoices } from "./LocalModelSetupChoices.js";
import type { LocalModels } from "./use-local-models.js";
import { useLocalModelSetup, type LocalModelSetupState } from "./use-local-model-setup.js";

function Legend({ name, mib, color }: { name: string; mib: number; color: string }): JSX.Element {
  const dot: CSSProperties = { width: 8, height: 8, borderRadius: "50%", background: color };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
      <span aria-hidden="true" style={dot} />
      {name} {memorySize(mib)}
    </span>
  );
}

function SetupMemory({
  mode,
  need,
  totalMiB
}: {
  mode: ThemeMode;
  need: NonNullable<LocalModelSetup["need"]>;
  totalMiB: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const tooMuch = overMiB(need) > 0;
  const colors = memoryColors(mode, tooMuch);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("localModels.memory")}
        </span>
        <span
          role="status"
          style={{
            ...sizeStyle("body", tooMuch ? "semibold" : "regular"),
            color: tooMuch ? palette.danger : palette.inkSecondary
          }}
        >
          {neededText(need, totalMiB)}
        </span>
      </div>
      <MemoryBar
        mode={mode}
        memory={{ ...need, loadedTableMiB: need.tableMiB }}
        totalMiB={totalMiB}
        budgetMiB={need.budgetMiB}
      />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "4px 14px",
          ...sizeStyle("caption"),
          fontVariantNumeric: "tabular-nums",
          color: palette.inkMuted
        }}
      >
        <Legend
          name={uiText("localModels.customize.model")}
          mib={need.modelMiB}
          color={colors.model}
        />
        {need.tableMiB > 0 ? (
          <Legend
            name={uiText("localModels.customize.table")}
            mib={need.tableMiB}
            color={colors.table}
          />
        ) : null}
        <Legend
          name={uiText("localModels.customize.conversation")}
          mib={need.conversationMiB}
          color={colors.conversation}
        />
        <span style={{ marginInlineStart: "auto" }}>
          {uiText("localModels.customize.systemKeeps", {
            size: memorySize(Math.max(0, totalMiB - need.budgetMiB))
          })}
        </span>
      </div>
    </section>
  );
}

function SetupBar({
  mode,
  local,
  state,
  onApply
}: {
  mode: ThemeMode;
  local: LocalModels;
  state: LocalModelSetupState;
  onApply: () => void;
}): JSX.Element {
  const verdict = setupVerdict(state.other, overMiB(state.setup?.need) > 0);
  const busy = local.busyId !== null;
  return (
    <ChangeBar mode={mode} text={local.error ?? verdict.text}>
      <Button mode={mode} size="compact" disabled={busy} onClick={state.discard}>
        {uiText("localModels.customize.discard")}
      </Button>
      <Button
        mode={mode}
        size="compact"
        variant={verdict.doubtful ? "secondary" : "primary"}
        disabled={busy || state.setup?.refusedOption !== undefined}
        onClick={onApply}
      >
        {verdict.action}
      </Button>
    </ChangeBar>
  );
}

export function LocalModelSetupPage({
  mode,
  local,
  id,
  onShow
}: {
  mode: ThemeMode;
  local: LocalModels;
  id: string;
  /** Another model's page, or null for the list. */
  onShow: (id: string | null) => void;
}): JSX.Element {
  const state = useLocalModelSetup(local.actions, id);
  const { setup, other } = state;
  const computer = local.library?.computer;
  const apply = async (): Promise<void> => {
    if (!setup) return;
    const fetch = other ? { repo: setup.repo, version: other.version } : null;
    const target = fetch ? `${fetch.repo}:${fetch.version}` : id;
    if (!(await local.customize(target, state.choices, fetch))) return;
    state.noteSaved();
    // The list shows the download.
    if (fetch) onShow(null);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28, paddingTop: 8 }}>
      <header style={{ display: "flex", flexDirection: "column", alignItems: "start", gap: 12 }}>
        <Button
          mode={mode}
          size="compact"
          title={uiText("localModels.customize.back")}
          onClick={() => onShow(null)}
        >
          <PhosphorGlyph id="caret-left" size={iconSizes.caption} />
          {LOCAL_ENGINE_NAME}
        </Button>
        {setup ? (
          <h2 style={{ margin: 0, ...roleStyle("heading"), color: paletteFor(mode).ink }}>
            {setup.name}
          </h2>
        ) : null}
      </header>
      {setup ? (
        <>
          {setup.need && computer ? (
            <SetupMemory mode={mode} need={setup.need} totalMiB={computer.totalMiB} />
          ) : null}
          <LocalModelSetupChoices mode={mode} state={state} setup={setup} onShow={onShow} />
          <Disclosure mode={mode} title={uiText("localModels.customize.expert")}>
            <LocalModelExpertChoices mode={mode} state={state} setup={setup} />
          </Disclosure>
          {state.changed ? (
            <SetupBar mode={mode} local={local} state={state} onApply={() => void apply()} />
          ) : null}
        </>
      ) : state.error ? (
        <InlineError mode={mode} size="body">
          {state.error}
        </InlineError>
      ) : (
        <Spinner size="small" gap={10} label={uiText("localModels.offer.readingModels")} />
      )}
    </div>
  );
}
