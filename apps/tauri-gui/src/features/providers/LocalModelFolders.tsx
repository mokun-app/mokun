/** Settings › Providers › Mokun: the folders Mokun finds models in, and which of them new ones go to. */

import type { JSX } from "react";
import type { LocalLibraryView } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { usesOtherAppsModels } from "../local-models/local-model-actions.js";
import {
  alsoUseText,
  folderFacts,
  folderName,
  noSecondCopyText
} from "../local-models/local-model-text.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { SettingsNote, SettingsToggleRow } from "../settings/settings-controls.js";
import type { SettingsRecord } from "./provider-settings-model.js";

type Folder = LocalLibraryView["folders"][number];
type FolderAction = "downloads" | "open" | "none";

function actionsFor(folder: Folder): PopupMenuOption<FolderAction>[] {
  return [
    ...(folder.downloads
      ? []
      : [
          {
            value: "downloads" as const,
            label: uiText("localModels.folders.makeTarget"),
            glyph: "download-simple",
            disabled: !folder.connected
          }
        ]),
    {
      value: "open",
      label: uiText("localModels.folders.open"),
      glyph: "folder",
      disabled: !folder.connected
    },
    ...(folder.standard
      ? []
      : [
          {
            value: "none" as const,
            label: uiText("localModels.folders.remove"),
            glyph: "minus-circle"
          }
        ])
  ];
}

/** Where new models go stands in words before the facts: a mark beside the name would squeeze it. */
function rowFacts(folder: Folder): string {
  const facts = folderFacts(folder);
  return folder.downloads ? `${uiText("localModels.folders.target")} · ${facts}` : facts;
}

export function LocalModelFolders({
  mode,
  local,
  settings
}: {
  mode: ThemeMode;
  local: LocalModels;
  settings: SettingsRecord | null;
}): JSX.Element | null {
  const { library } = local;
  if (!library) return null;
  const busy = local.busyId !== null;
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("localModels.folders.title")}
      accessory={
        <Button
          mode={mode}
          size="compact"
          disabled={busy}
          onClick={() => void local.chooseFolder("search")}
        >
          {uiText("localModels.folders.add")}
        </Button>
      }
    >
      {library.folders.map((folder) => (
        <SettingsRow
          key={folder.path}
          mode={mode}
          title={folderName(folder)}
          detail={rowFacts(folder)}
          help={folder.path}
        >
          <PopupMenuButton
            mode={mode}
            variant="plain"
            align="end"
            ariaLabel={uiText("localModels.page.moreFor", { model: folderName(folder) })}
            value={null}
            disabled={busy}
            options={actionsFor(folder)}
            onSelect={(action) =>
              action === "open"
                ? local.openFolder(folder.path)
                : void local.useFolder(folder.path, action)
            }
            trigger={<PhosphorGlyph id="dots-three" size={iconSizes.toolbar} />}
          />
        </SettingsRow>
      ))}
      {library.otherApps.length > 0 ? (
        <SettingsToggleRow
          mode={mode}
          label={alsoUseText(library.otherApps)}
          detail={noSecondCopyText(library.otherApps)}
          checked={usesOtherAppsModels(settings)}
          disabled={busy}
          onChange={local.setUseOtherApps}
        />
      ) : null}
      <SettingsNote mode={mode}>{uiText("localModels.folders.hint")}</SettingsNote>
    </SettingsPaneCard>
  );
}
