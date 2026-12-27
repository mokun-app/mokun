/**
 * First run: no provider is set up, so the pane is the setup itself — what
 * the runtime found on this computer, a plan to sign in with, a custom
 * endpoint and a few API-key providers, with a way to all of them.
 */

import type { JSX, ReactNode } from "react";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useLocalServers } from "../onboarding/use-local-servers.js";
import type { SetupHandlers } from "./AddProviderSheet.js";
import { ProviderSetupSections, type SetupSectionsProps } from "./ProviderSetupSections.js";
import type { LocalServer } from "./local-servers.js";
import { keyListFooterText, type KeyStore } from "./key-store-text.js";

export interface ProviderEmptyStateProps extends SetupHandlers {
  mode: ThemeMode;
  discover: () => Promise<LocalServer[]>;
  keyProviders: SetupSectionsProps["keyProviders"];
  plan: SetupSectionsProps["plan"];
  keyStore: KeyStore;
  onShowAll: () => void;
  /** What Mokun's own engine offers, above everything that needs an account or another app. */
  localEngine: ReactNode;
}

export function ProviderEmptyState({
  mode,
  discover,
  keyProviders,
  plan,
  keyStore,
  onShowAll,
  localEngine,
  ...handlers
}: ProviderEmptyStateProps): JSX.Element {
  const palette = paletteFor(mode);
  const local = useLocalServers(discover);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 640 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h2 style={{ ...roleStyle("sectionTitle"), color: palette.ink, margin: 0 }}>
          {uiText("providerPane.empty.title")}
        </h2>
        <span style={tierStyle(mode, "detail")}>{uiText("providerPane.empty.subtitle")}</span>
      </header>
      {localEngine}
      <ProviderSetupSections
        mode={mode}
        servers={local.servers}
        connected={new Set()}
        keyProviders={keyProviders}
        plan={plan}
        compact
        onShowAll={onShowAll}
        {...handlers}
      />
      <span
        style={{
          ...sizeStyle("caption"),
          color: palette.inkSecondary,
          display: "inline-flex",
          alignItems: "center",
          gap: 6
        }}
      >
        <PhosphorGlyph id="lock" size={iconSizes.inline} />
        {keyListFooterText(keyStore)}
      </span>
    </div>
  );
}
