/**
 * Settings › Chats & Attachments › Default design system — the one system
 * designs (and, with "Design quality in every chat", plain chats) start from
 * when they have none of their own. The picker is the Design tab's; the
 * choice is the catalog id as the runtime lists it, kept in `settings`
 * (an empty string clears it — the runtime reads that as no default).
 */

import { useEffect, useState, type JSX } from "react";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { DesignSystemPicker } from "../design/DesignSystemPicker.js";
import type { SettingsRecordContext } from "./GenericSettingsSection.js";
import { SettingsRow } from "./settings-controls.js";

/** The saved default, or null when none is set. */
export function defaultDesignSystemId(settings: Record<string, unknown>): string | null {
  const id = typeof settings.defaultDesignSystem === "string" ? settings.defaultDesignSystem : "";
  return id.trim() === "" ? null : id;
}

export function DefaultDesignSystemRow({
  mode,
  settings,
  update,
  onLoad
}: SettingsRecordContext & {
  mode: ThemeMode;
  onLoad: () => Promise<DesignSystemView[]>;
}): JSX.Element {
  const [systems, setSystems] = useState<DesignSystemView[]>([]);
  useEffect(() => {
    let cancelled = false;
    void onLoad()
      .then((loaded) => {
        if (!cancelled) setSystems(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [onLoad]);
  const id = defaultDesignSystemId(settings);
  return (
    <SettingsRow
      mode={mode}
      title={uiText("settings.defaultDesignSystem.title")}
      detail={uiText("settings.defaultDesignSystem.detail")}
    >
      <DesignSystemPicker
        mode={mode}
        systems={systems}
        selected={systems.some((system) => system.id === id) ? id : null}
        onSelect={(next) => update({ defaultDesignSystem: next ?? "" })}
        importing={false}
        labelled={false}
      />
    </SettingsRow>
  );
}
