/**
 * Step 2: who does the thinking. A hero card for the local server that runs
 * with models, else for the model Mokun suggests for its own engine, then two
 * columns — the other local servers and the cloud providers — and "All N
 * providers" for the full catalog (the step scrolls then). Its one primary button is the hero's.
 */

import type { JSX } from "react";
import { useState } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { LOCAL_ENGINE_NAME, LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import { LocalModelOfferCard } from "../local-models/LocalModelOfferCard.js";
import type { LocalServer } from "../providers/local-servers.js";
import { configuredProviderOf } from "../providers/custom-server.js";
import { ChatgptSignInDialog } from "./ChatgptSignInDialog.js";
import { CloudColumn, featuredProviders } from "./CloudColumn.js";
import { foundServer, orderLocalServers } from "./local-server-rows.js";
import { LocalServersColumn } from "./LocalServersColumn.js";
import { ModelHero } from "./ModelHero.js";
import { engineLeads, ownEngineRows } from "./own-engine-rows.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ProviderKeyDialog } from "./ProviderKeyDialog.js";
import type { ChosenModel } from "./onboarding-steps.js";
import type { OnboardingEngine } from "./use-onboarding-engine.js";
import { StepHeading } from "./StepHeading.js";
import type { KeyFlowTarget } from "./use-provider-key-flow.js";
import { useLocalServers, type LocalServers } from "./use-local-servers.js";
import { useOnboardingProviders, type OnboardingProviders } from "./use-onboarding-providers.js";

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

/** The other local servers and the cloud providers side by side, and the way to the full catalog. */
function ModelColumns({
  mode,
  deps,
  engine,
  providers,
  local,
  found,
  onUseModel,
  onAddKey,
  onSignIn
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  engine: OnboardingEngine;
  providers: OnboardingProviders;
  local: LocalServers;
  /** The server on the hero card. */
  found: LocalServer | null;
  onUseModel: (id: string) => void;
  onAddKey: (target: KeyFlowTarget) => void;
  onSignIn: (name: string) => void;
}): JSX.Element {
  const [showAll, setShowAll] = useState(false);
  const { offer } = engine.local;
  const others = orderLocalServers(local.servers ?? []).filter((server) => server !== found);
  const moreProviders = providers.cloud.length > featuredProviders(providers.cloud).length;
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 16,
          alignItems: "start"
        }}
      >
        <section
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            // No good model runs here: the cloud comes first.
            order: !found && offer?.kind === "none" ? 1 : 0
          }}
        >
          <ColumnTitle
            mode={mode}
            text={uiText(found || offer ? "onboarding.model.alsoLocal" : "onboarding.model.local")}
          />
          <LocalServersColumn
            mode={mode}
            local={local}
            servers={others}
            providers={providers}
            deps={deps}
            onAddServer={() => onAddKey({ kind: "server", entry: providers.customServer })}
            leading={ownEngineRows({
              mode,
              engine,
              servers: local.servers ?? [],
              serverLeads: found !== null,
              onUse: onUseModel
            })}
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
                ? onSignIn(entry.name)
                : onAddKey({
                    kind: "provider",
                    entry,
                    keySaved: providers.keyPresent[secretFieldForProvider(entry.id) ?? ""] === true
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
            style={{ color: paletteFor(mode).accent }}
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
  );
}

export function ModelStep({
  mode,
  deps,
  engine,
  onChosen
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  engine: OnboardingEngine;
  onChosen: (model: ChosenModel) => void;
}): JSX.Element {
  const providers = useOnboardingProviders(deps, onChosen);
  const local = useLocalServers(deps.providers.discoverLocalServers);
  const [dialog, setDialog] = useState<KeyFlowTarget | null>(null);
  const [signIn, setSignIn] = useState<{ name: string } | null>(null);

  const found = local.servers && !engineLeads(engine) ? foundServer(local.servers) : null;
  const foundProvider = found ? configuredProviderOf(found) : null;
  const useLocalModel = async (id: string): Promise<void> => {
    if (!(await engine.local.use(id))) return;
    const modelName = engine.local.library?.models.find((model) => model.id === id)?.name;
    onChosen({
      provider: LOCAL_ENGINE_PROVIDER,
      model: id,
      providerName: LOCAL_ENGINE_NAME,
      ...(modelName ? { modelName } : {})
    });
    providers.refresh();
  };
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
          ) : (
            <LocalModelOfferCard
              mode={mode}
              local={engine.local}
              place="onboarding"
              onUse={(id) => void useLocalModel(id)}
            />
          )}
          <ModelColumns
            mode={mode}
            deps={deps}
            engine={engine}
            providers={providers}
            local={local}
            found={found}
            onUseModel={(id) => void useLocalModel(id)}
            onAddKey={setDialog}
            onSignIn={(name) => setSignIn({ name })}
          />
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
