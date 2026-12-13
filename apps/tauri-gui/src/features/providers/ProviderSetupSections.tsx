/**
 * The ways to connect a model, in the order people reach for them: a server
 * found on this computer, a plan they already pay for, any OpenAI-compatible
 * endpoint, an API key. The first-run pane shows a few of the keys; "Add
 * provider" shows all of them.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon, hasProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { localRowView, orderLocalServers } from "../onboarding/local-server-rows.js";
import { OnboardingList, OnboardingRow, StatusChip } from "../onboarding/OnboardingRow.js";
import type { LocalServer } from "./local-servers.js";
import { configuredProviderOf } from "./custom-server.js";
import type { ProviderEntry } from "./provider-catalog.js";

/** The keys the first-run pane offers before "All providers". @provenance design */
export const FEATURED_KEY_PROVIDERS = ["openrouter", "anthropic", "openai", "gemini"] as const;

export interface SetupSectionsProps {
  mode: ThemeMode;
  /** Null while the first discovery answer is pending. */
  servers: ReadonlyArray<LocalServer> | null;
  /** Provider ids already connected. */
  connected: ReadonlySet<string>;
  /** Catalog providers that take an API key. */
  keyProviders: ReadonlyArray<ProviderEntry>;
  /** The plan sign-in provider, when the runtime offers it. */
  plan: ProviderEntry | null;
  /** Only the featured keys, with a way to the rest. */
  compact: boolean;
  /** Narrows every list to the names that contain it. */
  query?: string;
  onConnectServer: (server: LocalServer) => void;
  onPickPlan: (entry: ProviderEntry) => void;
  onAddCustom: () => void;
  onPickKeyProvider: (entry: ProviderEntry) => void;
  onShowAll: () => void;
}

function Mark({ id }: { id: string }): JSX.Element {
  return hasProviderIcon(id) ? (
    <ProviderIcon
      id={id}
      size={iconSizes.large}
      isActive
      accent="currentColor"
      muted="currentColor"
    />
  ) : (
    <PhosphorGlyph id="hard-drives" size={iconSizes.toolbar} />
  );
}

function port(server: LocalServer): string {
  try {
    const url = new URL(server.baseUrl);
    return url.port || (url.protocol === "https:" ? "443" : "80");
  } catch {
    return "";
  }
}

function serverDetail(server: LocalServer): string {
  const view = localRowView(server);
  if (view.state !== "ready") return view.detail;
  return `${uiText("providerPane.setup.answers", { port: port(server) })} · ${uiText("providers.badge.models", { count: server.models.length })}`;
}

function Heading({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return <h3 style={{ ...tierStyle(mode, "group"), margin: "0 0 6px" }}>{text}</h3>;
}

function ConnectedChip({ mode }: { mode: ThemeMode }): JSX.Element {
  return <StatusChip mode={mode} label={uiText("providers.badge.connected")} />;
}

function nameMatches(name: string, query: string): boolean {
  return name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}

export function ProviderSetupSections(props: SetupSectionsProps): JSX.Element {
  const { mode, connected, compact, query = "" } = props;
  const servers =
    props.servers?.filter((server) => nameMatches(server.name, query)) ?? props.servers;
  const plan = props.plan && nameMatches(props.plan.name, query) ? props.plan : null;
  const keyRows = (
    compact
      ? FEATURED_KEY_PROVIDERS.flatMap(
          (id) => props.keyProviders.find((entry) => entry.id === id) ?? []
        )
      : props.keyProviders
  ).filter((entry) => nameMatches(entry.name, query));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {servers === null || (servers?.length ?? 0) > 0 ? (
        <section>
          <Heading mode={mode} text={uiText("providerPane.setup.found")} />
          <OnboardingList mode={mode} label={uiText("providerPane.setup.found")}>
            {servers === null ? (
              <OnboardingRow
                mode={mode}
                leading={<Spinner size="small" tone="inherit" />}
                title={uiText("onboarding.model.status.checking")}
              />
            ) : (
              orderLocalServers(servers).map((server) => {
                const providerId = configuredProviderOf(server);
                const done = providerId !== null && connected.has(providerId);
                return (
                  <OnboardingRow
                    key={`${server.kind}@${server.baseUrl}`}
                    mode={mode}
                    leading={<Mark id={server.kind} />}
                    title={server.name}
                    detail={serverDetail(server)}
                    trailing={
                      done ? (
                        <ConnectedChip mode={mode} />
                      ) : localRowView(server).state === "ready" ? (
                        <Button
                          mode={mode}
                          size="compact"
                          aria-label={`${uiText("providerPane.setup.connect")}: ${server.name}`}
                          onClick={() => props.onConnectServer(server)}
                        >
                          {uiText("providerPane.setup.connect")}
                        </Button>
                      ) : null
                    }
                  />
                );
              })
            )}
          </OnboardingList>
        </section>
      ) : null}
      {plan ? (
        <section>
          <Heading mode={mode} text={uiText("providerPane.setup.plan")} />
          <OnboardingList mode={mode} label={uiText("providerPane.setup.plan")}>
            <OnboardingRow
              mode={mode}
              leading={<Mark id={plan.id} />}
              title={plan.name}
              trailing={
                connected.has(plan.id) ? (
                  <ConnectedChip mode={mode} />
                ) : (
                  <Button
                    mode={mode}
                    size="compact"
                    aria-label={`${uiText("providerPane.setup.signIn")}: ${plan.name}`}
                    onClick={() => props.onPickPlan(plan)}
                  >
                    {uiText("providerPane.setup.signIn")}
                  </Button>
                )
              }
            />
          </OnboardingList>
        </section>
      ) : null}
      {nameMatches(uiText("providerPane.kind.custom"), query) ? (
        <section>
          <Heading mode={mode} text={uiText("providerPane.setup.compatible")} />
          <OnboardingList mode={mode} label={uiText("providerPane.setup.compatible")}>
            <OnboardingRow
              mode={mode}
              leading={<PhosphorGlyph id="plus" size={iconSizes.toolbar} />}
              title={uiText("providerPane.kind.custom")}
              trailing={
                <Button mode={mode} size="compact" onClick={props.onAddCustom}>
                  {uiText("providerPane.setup.add")}
                </Button>
              }
            />
          </OnboardingList>
        </section>
      ) : null}
      {keyRows.length > 0 ? (
        <section>
          <Heading mode={mode} text={uiText("providerPane.setup.keys")} />
          <OnboardingList mode={mode} label={uiText("providerPane.setup.keys")}>
            {keyRows.map((entry) => (
              <OnboardingRow
                key={entry.id}
                mode={mode}
                leading={<Mark id={entry.id} />}
                title={entry.name}
                trailing={
                  connected.has(entry.id) ? (
                    <ConnectedChip mode={mode} />
                  ) : (
                    <Button
                      mode={mode}
                      size="compact"
                      aria-label={`${uiText("providerPane.setup.addKey")}: ${entry.name}`}
                      onClick={() => props.onPickKeyProvider(entry)}
                    >
                      {uiText("providerPane.setup.addKey")}
                    </Button>
                  )
                }
              />
            ))}
          </OnboardingList>
          {compact && props.keyProviders.length > keyRows.length ? (
            <Button
              mode={mode}
              variant="ghost"
              size="compact"
              style={{ marginTop: 6 }}
              onClick={props.onShowAll}
            >
              {uiText("providerPane.setup.showAll", { count: props.keyProviders.length })}
            </Button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
