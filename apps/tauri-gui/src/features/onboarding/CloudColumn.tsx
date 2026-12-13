/**
 * "In the cloud": the two featured providers, or — after "Show all
 * providers" — the full catalog, which scrolls inside this column. Each row
 * opens the key dialog.
 */

import type { JSX } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode,
  iconSizes
} from "../../ui/theme/tokens.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import { OnboardingList, OnboardingRow, StatusChip } from "./OnboardingRow.js";
import { FEATURED_PROVIDER_IDS } from "./use-onboarding-providers.js";
import { uiText } from "../../i18n/ui-text.js";

export function featuredProviders(cloud: readonly ProviderEntry[]): ProviderEntry[] {
  return FEATURED_PROVIDER_IDS.flatMap((id) => cloud.find((entry) => entry.id === id) ?? []);
}

/**
 * Two and a half provider rows (12 + 36 + 12 px each): a short window keeps
 * a readable list whose cut row shows that it scrolls, and the step scrolls
 * instead of squeezing it away. @provenance design
 */
const MIN_LIST_HEIGHT = 150;

export function CloudColumn({
  mode,
  cloud,
  keyPresent,
  chatgptSignedIn,
  showAll,
  onToggleAll,
  onAddKey
}: {
  mode: ThemeMode;
  cloud: readonly ProviderEntry[];
  keyPresent: Record<string, boolean>;
  chatgptSignedIn: boolean;
  showAll: boolean;
  onToggleAll: () => void;
  onAddKey: (entry: ProviderEntry) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const rows = showAll ? cloud : featuredProviders(cloud);
  const toggle = (label: string): JSX.Element => (
    <Button
      mode={mode}
      variant="ghost"
      size="compact"
      style={{ color: palette.accent }}
      onClick={onToggleAll}
    >
      {label}
    </Button>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: "0 1 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h2
          style={{ margin: 0, ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}
        >
          {uiText(showAll ? "onboarding.model.allProviders" : "onboarding.model.cloud")}
        </h2>
        {showAll ? toggle(uiText("onboarding.model.showFewer")) : null}
      </div>
      <div
        style={{
          flex: "0 1 auto",
          minHeight: MIN_LIST_HEIGHT,
          overflowY: "auto",
          borderRadius: radii.card,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
        }}
      >
        <OnboardingList
          mode={mode}
          bare
          label={uiText(showAll ? "onboarding.model.allProviders" : "onboarding.model.cloud")}
        >
          {rows.map((entry) => {
            const signsIn = entry.signIn === "chatgpt-plan";
            const saved = signsIn
              ? chatgptSignedIn
              : keyPresent[secretFieldForProvider(entry.id) ?? ""] === true;
            const action = uiText(
              saved
                ? signsIn
                  ? "onboarding.ready.change"
                  : "onboarding.model.changeKey"
                : signsIn
                  ? "onboarding.model.signIn"
                  : "onboarding.model.addKey"
            );
            return (
              <OnboardingRow
                key={entry.id}
                mode={mode}
                leading={
                  <ProviderIcon
                    id={entry.id}
                    size={iconSizes.large}
                    isActive
                    accent="currentColor"
                    muted="currentColor"
                  />
                }
                title={entry.name}
                detail={entry.description}
                trailing={
                  <>
                    {saved ? (
                      <StatusChip
                        mode={mode}
                        label={uiText(
                          signsIn ? "providers.chatgpt.signedIn" : "onboarding.model.keySaved"
                        )}
                      />
                    ) : null}
                    <Button
                      mode={mode}
                      variant="secondary"
                      size="compact"
                      aria-label={`${action}: ${entry.name}`}
                      onClick={() => onAddKey(entry)}
                    >
                      {action}
                    </Button>
                  </>
                }
              />
            );
          })}
        </OnboardingList>
      </div>
      {!showAll && cloud.length > rows.length ? (
        <div style={{ alignSelf: "flex-start", display: "flex", alignItems: "center" }}>
          <Button
            mode={mode}
            variant="ghost"
            size="compact"
            style={{ color: palette.accent }}
            onClick={onToggleAll}
          >
            {uiText("onboarding.model.showAll")}
            <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
