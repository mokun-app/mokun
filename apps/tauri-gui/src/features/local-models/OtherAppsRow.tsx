/**
 * Models that are on this computer already, in another app's folder or one the
 * user names. Mokun's own engine runs them from where they are, without a
 * second copy.
 */

import { useRef, useState, type JSX } from "react";
import type { LocalLibraryView, LocalModelRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { POPOVER_METRICS, PopoverPanel } from "../../ui/primitives/Popover.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { iconSizes, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { OnboardingRow, StatusChip } from "../onboarding/OnboardingRow.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";
import { modelFacts, noSecondCopyText, whereFoundText } from "./local-model-text.js";
import { FitLabel } from "./LocalModelParts.js";
import type { LocalModels } from "./use-local-models.js";

/** @provenance design */
const LIST = { width: 380, maxHeight: 280 } as const;

/** What the row says: the model in use, what was found, or what to do. */
function rowDetail(
  apps: LocalLibraryView["otherApps"],
  found: readonly LocalModelRow[],
  used: LocalModelRow | undefined
): string {
  if (used) return used.name;
  const added = found.filter((model) => model.source === "folder").length;
  if (added > 0) return noSecondCopyText(apps, added);
  return apps.length > 0 ? whereFoundText(apps) : uiText("localModels.folders.nameIt");
}

function FoundModel({
  mode,
  model,
  onUse
}: {
  mode: ThemeMode;
  model: LocalModelRow;
  onUse: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      className="cx-hover-row"
      onClick={onUse}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: "8px 10px",
        borderRadius: radii.row,
        textAlign: "start"
      }}
    >
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{model.name}</span>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {modelFacts(model)}
        </span>
      </span>
      {model.fit === "tooLarge" ? <FitLabel mode={mode} fit="tooLarge" /> : null}
    </button>
  );
}

export function OtherAppsRow({
  mode,
  local,
  apps,
  inUse,
  sharesFolder,
  onUse
}: {
  mode: ThemeMode;
  local: LocalModels;
  apps: LocalLibraryView["otherApps"];
  /** The local model chats run on. */
  inUse: string | null;
  /** Mokun already offers what those apps downloaded. */
  sharesFolder: boolean;
  onUse: (id: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const anchor = useRef<HTMLSpanElement>(null);
  const [choosing, setChoosing] = useState(false);
  const found = local.library?.models.filter((model) => model.source !== "own") ?? [];
  const used = found.find((model) => model.id === inUse);
  const reading = local.loading || local.busyId !== null;
  const title = uiText("localModels.offer.alreadyHave");
  // Nothing to choose from yet: the row asks for a folder.
  const isEmpty = apps.length === 0 && !local.library?.folders.some((folder) => !folder.standard);
  const addFolder = async (): Promise<void> => {
    setChoosing(false);
    if (await local.chooseFolder("search")) setChoosing(true);
  };
  return (
    <OnboardingRow
      mode={mode}
      leading={<PhosphorGlyph id="hard-drives" size={iconSizes.toolbar} />}
      title={title}
      detail={rowDetail(apps, found, used)}
      trailing={
        <>
          {used ? <StatusChip mode={mode} label={uiText("onboarding.model.inUse")} /> : null}
          <span ref={anchor} style={{ position: "relative", display: "inline-flex" }}>
            <Button
              mode={mode}
              size="compact"
              aria-expanded={isEmpty ? undefined : choosing}
              onClick={() => {
                if (isEmpty) return void addFolder();
                setChoosing((open) => !open);
                if (!sharesFolder && apps.length > 0) local.setUseOtherApps(true);
              }}
            >
              {uiText(isEmpty ? "localModels.folders.add" : "localModels.offer.choose")}
            </Button>
            {choosing ? (
              <PopoverPanel
                mode={mode}
                label={title}
                width={LIST.width}
                arrowX={LIST.width - 44}
                anchorRef={anchor}
                onClose={() => setChoosing(false)}
                style={{ top: `calc(100% + ${POPOVER_METRICS.arrowHeight + 4}px)`, right: 0 }}
              >
                <div style={{ maxHeight: LIST.maxHeight, overflowY: "auto" }}>
                  {found.length === 0 ? (
                    <span
                      role="status"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: 8,
                        ...sizeStyle("bodySmall"),
                        color: palette.inkMuted
                      }}
                    >
                      {reading ? <Spinner /> : null}
                      {uiText(
                        reading ? "localModels.offer.readingModels" : "localModels.find.nothing"
                      )}
                    </span>
                  ) : null}
                  {found.map((model) => (
                    <FoundModel
                      key={model.id}
                      mode={mode}
                      model={model}
                      onUse={() => {
                        setChoosing(false);
                        onUse(model.id);
                      }}
                    />
                  ))}
                </div>
                <Divider mode={mode} style={{ margin: "6px 0" }} />
                <div style={{ padding: "4px 10px" }}>
                  <SettingsAccentLink
                    mode={mode}
                    label={uiText("localModels.folders.add")}
                    onClick={() => void addFolder()}
                  />
                </div>
              </PopoverPanel>
            ) : null}
          </span>
        </>
      }
    />
  );
}
