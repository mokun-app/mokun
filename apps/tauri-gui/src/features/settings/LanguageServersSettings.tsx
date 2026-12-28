/**
 * Language Servers card — Swift `languageServersSection`: explainer box,
 * status-dot rows with "used in this project" / "diagnostics only" badges,
 * and Ready / Install / Copy command actions. Reads `listLspServers`, installs through `installLspServer`.
 * Reference: `Settings/SettingsView+LanguageServers.swift`.
 */

import { useEffect, useState, type JSX } from "react";
import type { LspServerView } from "../../domain/settings-extras.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  inkStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import {
  SettingsButton,
  SettingsInfoGlyph,
  SettingsNote,
  SettingsRow
} from "./settings-controls.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export interface LanguageServersActions {
  list: () => Promise<LspServerView[]>;
  install: (id: string) => Promise<{ success: boolean; message: string }>;
}

export interface LanguageServersSettingsProps {
  mode: ThemeMode;
  actions: LanguageServersActions;
}

function LspExplainer({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <SettingsRow
      mode={mode}
      title={uiText("settings.lsp.whatIsThis")}
      info={
        <SettingsInfoGlyph
          mode={mode}
          title={uiText("settings.lsp.title")}
          sections={[
            { title: uiText("settings.lsp.infoWhatTitle"), body: uiText("settings.lsp.infoWhat") },
            { title: uiText("settings.lsp.infoWhyTitle"), body: uiText("settings.lsp.infoWhy") },
            {
              title: uiText("settings.lsp.whereFrom"),
              body: uiText("settings.lsp.whereFromBody")
            },
            { title: uiText("settings.lsp.infoNoneTitle"), body: uiText("settings.lsp.infoNone") }
          ]}
        />
      }
      detail={uiText("settings.lsp.explainer")}
    />
  );
}

function LspBadge({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      style={{
        ...roleStyle("caption", "inherit"),
        color: palette.inkMuted,
        padding: "0 6px",
        borderRadius: radii.segment,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {text}
    </span>
  );
}

/** The servers in use here; the rest of the catalog is one click away. */
function LspServerList({
  mode,
  servers,
  action
}: {
  mode: ThemeMode;
  servers: LspServerView[];
  action: (server: LspServerView) => JSX.Element | null;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [showsAll, setShowsAll] = useState(false);
  const inUse = servers.filter((server) => server.installed || server.relevantForWorkspace);
  return (
    <>
      {(showsAll ? servers : inUse).map((server) => (
        <div
          key={server.id}
          style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 36 }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              flexShrink: 0,
              background: server.installed ? palette.success : withAlpha(palette.inkMuted, 0.35)
            }}
          />
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <span style={inkStyle(palette.ink, "body", "medium")}>{server.label}</span>
              {server.relevantForWorkspace ? (
                <LspBadge mode={mode} text={uiText("settings.lsp.usedHere")} />
              ) : null}
              {server.linterOnly ? (
                <LspBadge mode={mode} text={uiText("settings.lsp.diagnosticsOnly")} />
              ) : null}
            </span>
            <span style={inkStyle(palette.inkSecondary, "bodySmall")}>{lspDetail(server)}</span>
          </div>
          {action(server)}
        </div>
      ))}
      {inUse.length < servers.length ? (
        <div>
          <SettingsButton mode={mode} onClick={() => setShowsAll(!showsAll)}>
            {showsAll
              ? uiText("settings.lsp.showFewer")
              : uiText("settings.lsp.showAll", { count: servers.length })}
          </SettingsButton>
        </div>
      ) : null}
    </>
  );
}

export function LanguageServersSettings({
  mode,
  actions
}: LanguageServersSettingsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [servers, setServers] = useState<LspServerView[]>([]);
  const [loading, setLoading] = useState(true);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = actions.list;

  const load = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      setServers(await list());
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void list()
      .then((value) => {
        if (!cancelled) setServers(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [list]);

  const install = async (server: LspServerView): Promise<void> => {
    setInstallingId(server.id);
    setMessage(null);
    setError(null);
    try {
      const result = await actions.install(server.id);
      setMessage(
        result.message ||
          (result.success ? uiText("settings.lsp.installed") : uiText("settings.lsp.installFailed"))
      );
      await load();
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setInstallingId(null);
    }
  };

  const action = (server: LspServerView): JSX.Element | null => {
    if (server.installed) {
      return (
        <span style={inkStyle(palette.success, "body", "semibold")}>
          {uiText("settings.lsp.ready")}
        </span>
      );
    }
    if (server.installMethod === "npm") {
      return (
        <SettingsButton
          mode={mode}
          disabled={installingId !== null}
          onClick={() => void install(server)}
        >
          {installingId === server.id
            ? uiText("settings.lsp.installing")
            : uiText("settings.lsp.install")}
        </SettingsButton>
      );
    }
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        {server.manualCommand ? (
          <SettingsButton
            mode={mode}
            onClick={() => {
              void navigator.clipboard?.writeText(server.manualCommand ?? "");
              setMessage(uiText("settings.lsp.copied", { command: server.manualCommand ?? "" }));
            }}
          >
            {uiText("settings.lsp.copyCommand")}
          </SettingsButton>
        ) : null}
        {server.docsUrl ? (
          <a
            href={server.docsUrl}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={uiText("settings.lsp.docs", { server: server.label })}
            style={{ color: palette.inkSecondary, display: "inline-flex" }}
          >
            <PhosphorGlyph id="arrow-square-out" size={iconSizes.control} />
          </a>
        ) : null}
      </span>
    );
  };

  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.lsp.title")}>
      <LspExplainer mode={mode} />
      {loading && servers.length === 0 ? (
        <EmptyState mode={mode} glyph="circle-notch" text={uiText("settings.lsp.checking")} />
      ) : servers.length === 0 ? (
        <EmptyState mode={mode} glyph="code" text={uiText("settings.lsp.empty")} />
      ) : (
        <LspServerList mode={mode} servers={servers} action={action} />
      )}
      {message !== null ? (
        <SettingsNote mode={mode}>
          <span role="status">{message}</span>
        </SettingsNote>
      ) : null}
      {error !== null ? (
        <NoticeCard mode={mode} tone="danger" role="alert" margin="0">
          {error}
        </NoticeCard>
      ) : null}
    </SettingsPaneCard>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  project: uiText("settings.lsp.source.project"),
  managed: uiText("settings.lsp.source.managed"),
  path: uiText("settings.lsp.source.path")
};

/** Swift `languageServerDetail`. */
export function lspDetail(server: LspServerView): string {
  const types = server.fileTypes.slice(0, 5).join(" ");
  if (server.installed) {
    const origin = server.source ? SOURCE_LABELS[server.source] : undefined;
    return origin ? uiText("settings.lsp.detailOrigin", { types, origin }) : types;
  }
  if (server.installMethod === "npm") return uiText("settings.lsp.detailNotInstalled", { types });
  return uiText("settings.lsp.detailToolchain", {
    types,
    command: server.manualCommand ?? uiText("settings.lsp.seeDocs")
  });
}
