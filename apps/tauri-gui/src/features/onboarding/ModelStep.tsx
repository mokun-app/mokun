/**
 * Step 2: who does the thinking. Left, the local servers with live status;
 * right, the cloud providers (the full catalog scrolls inside its column).
 * The page itself never scrolls.
 */

import type { JSX } from "react";
import { useState } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { CloudColumn } from "./CloudColumn.js";
import { LocalServersColumn } from "./LocalServersColumn.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ChatgptSignInDialog } from "./ChatgptSignInDialog.js";
import { ProviderKeyDialog } from "./ProviderKeyDialog.js";
import { StepHeading } from "./StepHeading.js";
import type { KeyFlowTarget } from "./use-provider-key-flow.js";
import { useOnboardingProviders } from "./use-onboarding-providers.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { credentialStoreName } from "../providers/provider-pane-rows.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function ColumnTitle({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <h2
      style={{
        margin: 0,
        ...sizeStyle("bodySmall", "semibold"),
        color: paletteFor(mode).inkSecondary
      }}
    >
      {text}
    </h2>
  );
}

export function ModelStep({
  mode,
  deps,
  onChosen
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  onChosen: (provider: string, model: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const platform = useUiPlatform();
  const providers = useOnboardingProviders(deps, onChosen);
  const [showAll, setShowAll] = useState(false);
  const [dialog, setDialog] = useState<KeyFlowTarget | null>(null);
  const [signIn, setSignIn] = useState<{ name: string } | null>(null);
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.model.title")}
        subtitle={uiText("onboarding.model.subtitle")}
      />
      {providers.failed ? (
        <InlineError mode={mode} size="body">
          {uiText("onboarding.model.loadFailed")}
        </InlineError>
      ) : (
        <div style={{ display: "flex", gap: 16, flex: 1, minHeight: 0, alignItems: "stretch" }}>
          <section
            style={{
              flex: "1 1 0",
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              gap: 12
            }}
          >
            <ColumnTitle mode={mode} text={uiText("onboarding.model.local")} />
            <LocalServersColumn
              mode={mode}
              providers={providers}
              deps={deps}
              onAddServer={() => setDialog({ kind: "server" })}
            />
          </section>
          <section
            style={{
              flex: "1 1 0",
              minWidth: 0,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              gap: 12
            }}
          >
            <CloudColumn
              mode={mode}
              cloud={providers.cloud}
              keyPresent={providers.keyPresent}
              chatgptSignedIn={providers.chatgptSignedIn}
              showAll={showAll}
              onToggleAll={() => setShowAll((value) => !value)}
              onAddKey={(entry) =>
                entry.signIn === "chatgpt-plan"
                  ? setSignIn({ name: entry.name })
                  : setDialog({
                      kind: "provider",
                      entry,
                      keySaved:
                        providers.keyPresent[secretFieldForProvider(entry.id) ?? ""] === true
                    })
              }
            />
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                ...sizeStyle("bodySmall"),
                color: palette.inkMuted
              }}
            >
              <PhosphorGlyph id="lock" size={iconSizes.control} />
              {uiText("onboarding.model.keyStore", { store: credentialStoreName(platform) })}
            </span>
          </section>
        </div>
      )}
      {signIn ? (
        <ChatgptSignInDialog
          mode={mode}
          name={signIn.name}
          deps={deps}
          onClose={() => {
            setSignIn(null);
            providers.refresh();
          }}
          onSaved={onChosen}
        />
      ) : null}
      {dialog ? (
        <ProviderKeyDialog
          mode={mode}
          target={dialog}
          deps={deps}
          onClose={() => {
            setDialog(null);
            providers.refresh();
          }}
          onSaved={onChosen}
        />
      ) : null}
    </>
  );
}
