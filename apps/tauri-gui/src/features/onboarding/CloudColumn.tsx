/**
 * "In the cloud": the two featured providers and, as the card's last row, the
 * way to the full catalog. Opened, the card grows down to the end of the step
 * and scrolls its rows between a title and a last row that stay. Each provider
 * opens the key dialog or the ChatGPT sign-in.
 */

import { useState, type JSX } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import {
  OnboardingList,
  OnboardingListButton,
  OnboardingRow,
  StatusChip
} from "./OnboardingRow.js";
import { FEATURED_PROVIDER_IDS } from "./use-onboarding-providers.js";
import { uiText } from "../../i18n/ui-text.js";

export function featuredProviders(cloud: readonly ProviderEntry[]): ProviderEntry[] {
  return FEATURED_PROVIDER_IDS.flatMap((id) => cloud.find((entry) => entry.id === id) ?? []);
}

function CloudRow({
  mode,
  entry,
  saved,
  onAddKey
}: {
  mode: ThemeMode;
  entry: ProviderEntry;
  /** A key is stored, or the ChatGPT plan is signed in. */
  saved: boolean;
  onAddKey: (entry: ProviderEntry) => void;
}): JSX.Element {
  const signsIn = entry.signIn === "chatgpt-plan";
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
              label={uiText(signsIn ? "providers.chatgpt.signedIn" : "onboarding.model.keySaved")}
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
}

export function CloudColumn({
  mode,
  cloud,
  keyPresent,
  chatgptSignedIn,
  onAddKey
}: {
  mode: ThemeMode;
  cloud: readonly ProviderEntry[];
  keyPresent: Record<string, boolean>;
  chatgptSignedIn: boolean;
  onAddKey: (entry: ProviderEntry) => void;
}): JSX.Element {
  const [showAll, setShowAll] = useState(false);
  const featured = featuredProviders(cloud);
  const others = cloud.filter((entry) => !featured.includes(entry));
  const rows = showAll ? [...featured, ...others] : featured;
  return (
    <OnboardingList
      mode={mode}
      label={uiText("onboarding.model.cloud")}
      fills={showAll}
      footer={
        others.length > 0 ? (
          <OnboardingListButton
            mode={mode}
            label={
              showAll
                ? uiText("onboarding.model.showFewer")
                : uiText("onboarding.model.allCount", { count: cloud.length })
            }
            expanded={showAll}
            onClick={() => setShowAll((open) => !open)}
          />
        ) : null
      }
    >
      {rows.map((entry) => (
        <CloudRow
          key={entry.id}
          mode={mode}
          entry={entry}
          saved={
            entry.signIn === "chatgpt-plan"
              ? chatgptSignedIn
              : keyPresent[secretFieldForProvider(entry.id) ?? ""] === true
          }
          onAddKey={onAddKey}
        />
      ))}
    </OnboardingList>
  );
}
