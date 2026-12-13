/**
 * Skills → Plugins (Swift `ClaudePluginsPanel`): install a Claude Code plugin
 * from a GitHub URL without Claude Code. Preview first (components +
 * warnings from the runtime), install only on confirm; Mokun-installed plugins
 * can be uninstalled here. Everything goes through the canonical IPC methods
 * (`previewClaudePlugin` / `installClaudePlugin` / `listMokunPlugins` /
 * `uninstallMokunPlugin`) — no paths cross the bridge.
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle,
  inkStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import {
  readActionError,
  readMokunPlugins,
  readPluginPreview,
  type MokunPluginEntry,
  type PluginPreview
} from "../../domain/setup-share.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";

/** `chatStore.executeRaw` reduced to the result value (throws on transport errors). */
export type PluginCall = (method: string, params?: unknown) => Promise<unknown>;

export function ClaudePluginsPanel({
  mode,
  call
}: {
  mode: ThemeMode;
  call: PluginCall;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<PluginPreview | null>(null);
  const [plugins, setPlugins] = useState<MokunPluginEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const reload = useCallback(
    () => run(async () => setPlugins(readMokunPlugins(await call("listMokunPlugins")))),
    [call, run]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const target = url.trim();
  const previewPlugin = (): Promise<void> =>
    run(async () => {
      setPreview(null);
      const raw = await call("previewClaudePlugin", { url: target });
      const failure = readActionError(raw, uiText("skills.plugins.previewFailed"));
      if (failure) throw new Error(failure);
      setPreview(readPluginPreview(raw));
    });

  const install = (): Promise<void> =>
    run(async () => {
      if (!preview) return;
      const raw = await call("installClaudePlugin", {
        url: target,
        expectedDigest: preview.digest
      });
      const failure = readActionError(raw, uiText("skills.plugins.installFailed"));
      if (failure) throw new Error(failure);
      setPreview(null);
      setUrl("");
      setPlugins(readMokunPlugins(await call("listMokunPlugins")));
    });

  const uninstall = (name: string): Promise<void> =>
    run(async () => {
      const raw = await call("uninstallMokunPlugin", { name });
      const failure = readActionError(raw, uiText("skills.plugins.uninstallFailed"));
      if (failure) throw new Error(failure);
      setPlugins(readMokunPlugins(await call("listMokunPlugins")));
    });

  const card = {
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
    padding: 14,
    borderRadius: radii.card,
    background: palette.panelBackground,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <TextField
          mode={mode}
          size="large"
          aria-label={uiText("skills.plugins.urlLabel")}
          placeholder="https://github.com/owner/repo/tree/main/plugins/name"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && target) void previewPlugin();
          }}
          style={{ flex: 1 }}
        />
        <Button
          mode={mode}
          variant="secondary"
          disabled={busy || !target}
          onClick={() => void previewPlugin()}
        >
          {uiText("skills.plugins.preview")}
        </Button>
      </div>

      {error ? <InlineError mode={mode}>{error}</InlineError> : null}

      {preview ? (
        <section
          aria-label={uiText("skills.plugins.pluginLabel", { name: preview.name })}
          style={card}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <strong style={inkStyle(palette.ink, "sectionTitle")}>{preview.name}</strong>
            {preview.version ? (
              <span style={inkStyle(palette.inkMuted, "bodySmall")}>{preview.version}</span>
            ) : null}
            <span style={{ flex: 1 }} />
            <span style={inkStyle(palette.inkMuted, "bodySmall")}>{preview.sourceLine}</span>
          </div>
          {preview.description ? (
            <span style={inkStyle(palette.inkSecondary, "body")}>{preview.description}</span>
          ) : null}
          <ul
            aria-label={uiText("skills.plugins.components")}
            style={{ margin: 0, paddingInlineStart: 20, color: palette.ink, ...sizeStyle("body") }}
          >
            {preview.components.map((component) => (
              <li key={`${component.kind}:${component.name}`}>
                {component.kind}: {component.name}
              </li>
            ))}
          </ul>
          {preview.warnings.map((warning) => (
            <span key={warning} style={inkStyle(palette.warning, "bodySmall")}>
              {warning}
            </span>
          ))}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button mode={mode} disabled={busy} onClick={() => setPreview(null)}>
              {uiText("skills.plugins.cancel")}
            </Button>
            <Button
              mode={mode}
              variant="primary"
              disabled={busy || preview.alreadyInstalled}
              onClick={() => void install()}
            >
              {uiText(
                preview.alreadyInstalled
                  ? "skills.plugins.alreadyInstalled"
                  : "skills.plugins.install"
              )}
            </Button>
          </div>
        </section>
      ) : null}

      {plugins.length === 0 ? (
        <EmptyState
          mode={mode}
          glyph="puzzle-piece"
          title={uiText("skills.plugins.emptyTitle")}
          text={uiText("skills.plugins.emptyText")}
        />
      ) : (
        <ul
          aria-label={uiText("skills.plugins.installedLabel")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8
          }}
        >
          {plugins.map((plugin) => (
            <li key={plugin.name} style={{ ...card, flexDirection: "row", alignItems: "center" }}>
              <div
                style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}
              >
                <strong style={inkStyle(palette.ink, "body")}>
                  {plugin.name}
                  {plugin.version ? ` ${plugin.version}` : ""}
                </strong>
                <span style={inkStyle(palette.inkMuted, "bodySmall")}>
                  {plugin.active ? plugin.sourceLine : uiText("skills.plugins.shadowed")}
                </span>
              </div>
              <Button
                mode={mode}
                variant="danger"
                disabled={busy}
                onClick={() => void uninstall(plugin.name)}
              >
                {uiText("skills.plugins.uninstall")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
