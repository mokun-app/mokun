/**
 * "In the cloud": the two featured providers, or — after "All N providers" —
 * the full catalog. Each row opens the key dialog or the ChatGPT sign-in.
 */

import type { JSX } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import { OnboardingList, OnboardingRow, StatusChip } from "./OnboardingRow.js";
import { FEATURED_PROVIDER_IDS } from "./use-onboarding-providers.js";
import { uiText } from "../../i18n/ui-text.js";

export function featuredProviders(cloud: readonly ProviderEntry[]): ProviderEntry[] {
  return FEATURED_PROVIDER_IDS.flatMap((id) => cloud.find((entry) => entry.id === id) ?? []);
}

export function CloudColumn({
  mode,
  cloud,
  keyPresent,
  chatgptSignedIn,
  showAll,
  onAddKey
}: {
  mode: ThemeMode;
  cloud: readonly ProviderEntry[];
  keyPresent: Record<string, boolean>;
  chatgptSignedIn: boolean;
  showAll: boolean;
  onAddKey: (entry: ProviderEntry) => void;
}): JSX.Element {
  const rows = showAll ? cloud : featuredProviders(cloud);
  return (
    <OnboardingList mode={mode} label={uiText("onboarding.model.cloud")}>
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
  );
}
