/**
 * Step 2: who does the thinking. A hero card for the local server that runs
 * with models, then two columns — the other local servers and the cloud
 * providers — and "All N providers" for the full catalog (the step scrolls
 * then). Its one primary button is the hero's.
 */

import type { JSX } from "react";
import { useState } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { configuredProviderOf } from "../providers/custom-server.js";
import { ChatgptSignInDialog } from "./ChatgptSignInDialog.js";
import { CloudColumn, featuredProviders } from "./CloudColumn.js";
import { foundServer, orderLocalServers } from "./local-server-rows.js";
import { LocalServersColumn } from "./LocalServersColumn.js";
import { ModelHero } from "./ModelHero.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ProviderKeyDialog } from "./ProviderKeyDialog.js";
import { StepHeading } from "./StepHeading.js";
import type { KeyFlowTarget } from "./use-provider-key-flow.js";
import { useLocalServers } from "./use-local-servers.js";
import { useOnboardingProviders } from "./use-onboarding-providers.js";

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
  onChosen: (provider: string, model: string, providerName?: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const providers = useOnboardingProviders(deps, onChosen);
  const local = useLocalServers(deps.providers.discoverLocalServers);
  const [showAll, setShowAll] = useState(false);
  const [dialog, setDialog] = useState<KeyFlowTarget | null>(null);
  const [signIn, setSignIn] = useState<{ name: string } | null>(null);

  const found = local.servers ? foundServer(local.servers) : null;
  const others = orderLocalServers(local.servers ?? []).filter((server) => server !== found);
  const foundProvider = found ? configuredProviderOf(found) : null;
  const moreProviders = providers.cloud.length > featuredProviders(providers.cloud).length;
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
        <>
          {found ? (
            <ModelHero
              mode={mode}
              server={found}
              inUse={foundProvider !== null && providers.liveProvider === foundProvider}
              onUse={async () => {
                await providers.adoptServer(found);
                local.recheck();
              }}
            />
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 16,
              alignItems: "start"
            }}
          >
            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <ColumnTitle
                mode={mode}
                text={uiText(found ? "onboarding.model.alsoLocal" : "onboarding.model.local")}
              />
              <LocalServersColumn
                mode={mode}
                local={local}
                servers={others}
                providers={providers}
                deps={deps}
                onAddServer={() => setDialog({ kind: "server" })}
              />
            </section>
            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <ColumnTitle mode={mode} text={uiText("onboarding.model.cloud")} />
              <CloudColumn
                mode={mode}
                cloud={providers.cloud}
                keyPresent={providers.keyPresent}
                chatgptSignedIn={providers.chatgptSignedIn}
                showAll={showAll}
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
            </section>
          </div>
          {moreProviders ? (
            <div style={{ alignSelf: "flex-end", marginTop: -10 }}>
              <Button
                mode={mode}
                variant="ghost"
                size="compact"
                aria-expanded={showAll}
                style={{ color: palette.accent }}
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll
                  ? uiText("onboarding.model.showFewer")
                  : uiText("onboarding.model.allCount", { count: providers.cloud.length })}
                <PhosphorGlyph id={showAll ? "caret-up" : "caret-down"} size={iconSizes.chevron} />
              </Button>
            </div>
          ) : null}
        </>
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
          onSaved={providers.choose}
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
          onSaved={providers.choose}
        />
      ) : null}
    </>
  );
}
