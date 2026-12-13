/**
 * "On this computer": the model servers the runtime found (LM Studio and
 * Ollama are always listed, the others only while they answer) with their live
 * status, and — always last — the OpenAI-compatible server that opens the
 * same dialog as a cloud key.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import type { JSX } from "react";
import { useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon, hasProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { configuredProviderOf } from "../providers/custom-server.js";
import type { LocalServer } from "../providers/local-servers.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { localRowView, orderLocalServers } from "./local-server-rows.js";
import { OnboardingList, OnboardingRow, StatusChip, StatusDot } from "./OnboardingRow.js";
import { useLocalServers } from "./use-local-servers.js";
import type { OnboardingProviders } from "./use-onboarding-providers.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function ServerMark({ kind }: { kind: string }): JSX.Element {
  return hasProviderIcon(kind) ? (
    <ProviderIcon
      id={kind}
      size={iconSizes.large}
      isActive
      accent="currentColor"
      muted="currentColor"
    />
  ) : (
    <PhosphorGlyph id="hard-drives" size={iconSizes.toolbar} />
  );
}

function LocalRow({
  mode,
  server,
  inUse,
  rechecking,
  docsUrl,
  onUse,
  onRecheck,
  onOpenDocs
}: {
  mode: ThemeMode;
  server: LocalServer;
  inUse: boolean;
  rechecking: boolean;
  docsUrl: string | undefined;
  onUse: () => Promise<void>;
  onRecheck: () => void;
  onOpenDocs: (url: string) => void;
}): JSX.Element {
  const view = localRowView(server);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const use = (): void => {
    setBusy(true);
    setFailed(false);
    void onUse()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <OnboardingRow
      mode={mode}
      leading={<ServerMark kind={server.kind} />}
      title={server.name}
      trailingBelow={view.state === "down"}
      detail={
        view.dot ? (
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <StatusDot mode={mode} tone={view.dot} />
            {view.detail}
          </span>
        ) : (
          view.detail
        )
      }
      trailing={
        view.state === "ready" ? (
          inUse ? (
            <StatusChip mode={mode} label={uiText("onboarding.model.inUse")} />
          ) : (
            <Button mode={mode} variant="primary" size="compact" disabled={busy} onClick={use}>
              {uiText("onboarding.model.use")}
            </Button>
          )
        ) : view.state === "down" ? (
          <>
            {docsUrl ? (
              <Button
                mode={mode}
                variant="ghost"
                size="compact"
                onClick={() => onOpenDocs(docsUrl)}
              >
                {uiText("onboarding.model.howToInstall")}
              </Button>
            ) : null}
            {rechecking ? (
              <Spinner size="small" tone="inherit" />
            ) : (
              <Button mode={mode} variant="secondary" size="compact" onClick={onRecheck}>
                {uiText("onboarding.model.checkAgain")}
              </Button>
            )}
          </>
        ) : null
      }
      below={
        failed ? (
          <InlineError mode={mode} size="body">
            {uiText("onboarding.model.useFailed")}
          </InlineError>
        ) : null
      }
    />
  );
}

export function LocalServersColumn({
  mode,
  providers,
  deps,
  onAddServer
}: {
  mode: ThemeMode;
  providers: OnboardingProviders;
  deps: OnboardingDeps;
  onAddServer: () => void;
}): JSX.Element {
  const local = useLocalServers(deps.providers.discoverLocalServers);
  return (
    <OnboardingList mode={mode} label={uiText("onboarding.model.local")}>
      {local.servers === null ? (
        <OnboardingRow
          mode={mode}
          leading={<Spinner size="small" tone="inherit" />}
          title={uiText("onboarding.model.status.checking")}
        />
      ) : (
        orderLocalServers(local.servers).map((server) => {
          const providerId = configuredProviderOf(server);
          return (
            <LocalRow
              key={`${server.kind}@${server.baseUrl}`}
              mode={mode}
              server={server}
              inUse={providerId !== null && providers.liveProvider === providerId}
              rechecking={local.rechecking}
              docsUrl={providers.docsUrlFor(server.kind)}
              onUse={async () => {
                await providers.adoptServer(server);
                local.recheck();
              }}
              onRecheck={local.recheck}
              onOpenDocs={deps.openUrl}
            />
          );
        })
      )}
      <OnboardingRow
        mode={mode}
        leading={<PhosphorGlyph id="plus" size={iconSizes.toolbar} />}
        title={uiText("onboarding.model.custom.name")}
        detail={uiText("onboarding.model.custom.detail")}
        trailing={
          <Button mode={mode} variant="secondary" size="compact" onClick={onAddServer}>
            {uiText("onboarding.model.custom.add")}
          </Button>
        }
      />
    </OnboardingList>
  );
}
