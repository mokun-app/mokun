/**
 * Skills → Plugins (Swift `ClaudePluginsPanel`): what is installed, what the marketplaces offer, and one
 * field that searches them or takes a GitHub address. Everything opens in a dialog first; nothing is
 * installed from a row.
 */

import { useState, type JSX } from "react";
import {
  dotted,
  type InstalledPlugin,
  type OfferRow,
  type PluginRequest
} from "../../domain/claude-plugins.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { SectionTitle } from "../../ui/primitives/SectionTitle.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { inkStyle, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { ClaudePluginDialog } from "./ClaudePluginDialog.js";
import { AddMarketplaceDialog, MarketplaceMenu } from "./ClaudeMarketplaces.js";
import { PluginRow, PluginRows } from "./ClaudePluginRows.js";
import { useClaudePlugins, type ClaudePlugins, type PluginCall } from "./use-claude-plugins.js";

function InstalledActions({
  mode,
  plugin,
  model
}: {
  mode: ThemeMode;
  plugin: InstalledPlugin;
  model: ClaudePlugins;
}): JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const label = uiText("skills.plugins.actions", { name: plugin.name });
  const { name } = plugin;
  const entries: MenuEntry[] = [
    ...(plugin.hasHooks && plugin.hooksAllowed
      ? ([
          {
            kind: "item",
            id: "hooks",
            label: uiText("skills.plugins.stopHooks"),
            onSelect: () => model.setHooks(name, false)
          },
          { kind: "separator", id: "line" }
        ] satisfies MenuEntry[])
      : []),
    {
      kind: "item",
      id: "uninstall",
      label: uiText("skills.plugins.uninstall"),
      destructive: true,
      onSelect: () => model.uninstall(name)
    }
  ];
  return (
    <>
      <ToolbarButton
        mode={mode}
        label={label}
        glyph="dots-three"
        disabled={model.busy}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 4 });
        }}
      />
      {at ? (
        <ContextMenu
          mode={mode}
          label={label}
          x={at.x}
          y={at.y}
          entries={entries}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  );
}

/** A plugin whose hooks wait for the user does less than it promises, so its row says so. */
function AllowHooksButton({
  mode,
  plugin,
  model
}: {
  mode: ThemeMode;
  plugin: InstalledPlugin;
  model: ClaudePlugins;
}): JSX.Element | null {
  if (!plugin.active || !plugin.hasHooks || plugin.hooksAllowed) return null;
  return (
    <Button
      mode={mode}
      variant="secondary"
      size="compact"
      title={uiText("skills.plugins.allowItsHooks")}
      disabled={model.busy}
      onClick={() => model.setHooks(plugin.name, true)}
    >
      {uiText("skills.plugins.allowHooks")}
    </Button>
  );
}

function InstalledSection({
  mode,
  model
}: {
  mode: ThemeMode;
  model: ClaudePlugins;
}): JSX.Element | null {
  const { plugins = [], claudeCode = [] } = model.lists ?? {};
  if (model.query.trim() || plugins.length + claudeCode.length === 0) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <SectionTitle mode={mode}>{uiText("skills.panel.installed")}</SectionTitle>
      <PluginRows mode={mode} label={uiText("skills.plugins.installedLabel")}>
        {plugins.map((plugin) => {
          const update = model.updates.get(plugin.name);
          return (
            <PluginRow
              key={plugin.name}
              mode={mode}
              title={plugin.name}
              detail={
                plugin.active
                  ? dotted(plugin.version, plugin.source.place)
                  : uiText("skills.plugins.shadowed")
              }
            >
              {update === undefined ? (
                <AllowHooksButton mode={mode} plugin={plugin} model={model} />
              ) : (
                <Button
                  mode={mode}
                  variant="primary"
                  size="compact"
                  disabled={model.opening !== null}
                  onClick={() => model.open(plugin.source.request)}
                >
                  {update
                    ? uiText("skills.plugins.updateTo", { version: update })
                    : uiText("skills.plugins.update")}
                </Button>
              )}
              <InstalledActions mode={mode} plugin={plugin} model={model} />
            </PluginRow>
          );
        })}
        {claudeCode.map((plugin) => (
          <PluginRow
            key={`${plugin.marketplace}/${plugin.name}`}
            mode={mode}
            title={plugin.name}
            detail={dotted(plugin.version, uiText("skills.plugins.inClaudeCode"))}
          />
        ))}
      </PluginRows>
    </section>
  );
}

function ViewButton({
  mode,
  request,
  model
}: {
  mode: ThemeMode;
  request: PluginRequest;
  model: ClaudePlugins;
}): JSX.Element {
  const { opening } = model;
  const isOpening = opening?.url === request.url && opening.plugin === request.plugin;
  return (
    <Button
      mode={mode}
      size="compact"
      disabled={opening !== null}
      onClick={() => model.open(request)}
    >
      {isOpening ? <Spinner /> : null}
      {uiText("skills.plugins.view")}
    </Button>
  );
}

function OfferLine({
  mode,
  row,
  model
}: {
  mode: ThemeMode;
  row: OfferRow;
  model: ClaudePlugins;
}): JSX.Element {
  const { offer, request } = row;
  const { plugins = [], claudeCode = [] } = model.lists ?? {};
  const isInstalled = [...plugins, ...claudeCode].some(({ name }) => name === offer.name);
  const state = uiText(isInstalled ? "skills.panel.installed" : "skills.plugins.onlyClaudeCode");
  return (
    <PluginRow
      mode={mode}
      title={offer.displayName ?? offer.name}
      tag={dotted(offer.category, row.marketplace)}
      detail={offer.description}
    >
      {request && !isInstalled ? (
        <ViewButton mode={mode} request={request} model={model} />
      ) : (
        <span style={{ ...inkStyle(paletteFor(mode).inkMuted, "bodySmall"), flexShrink: 0 }}>
          {state}
        </span>
      )}
    </PluginRow>
  );
}

function NoOffers({ mode, model }: { mode: ThemeMode; model: ClaudePlugins }): JSX.Element {
  if (model.query.trim()) {
    return (
      <span style={inkStyle(paletteFor(mode).inkMuted, "body")}>
        {uiText("skills.plugins.noMatch")}
      </span>
    );
  }
  if (model.looking) return <Spinner />;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
      <EmptyState
        mode={mode}
        glyph="puzzle-piece"
        title={uiText("skills.plugins.noMarketplace")}
        text={uiText("skills.plugins.noMarketplaceText")}
      />
      <Button mode={mode} size="medium" onClick={() => model.setAdding(true)}>
        {uiText("skills.plugins.add")}
      </Button>
    </div>
  );
}

function Offers({ mode, model }: { mode: ThemeMode; model: ClaudePlugins }): JSX.Element {
  const { choice, address, rows } = model;
  const isKept = model.lists?.marketplaces.some(
    ({ repo }) => repo?.toLowerCase() === choice?.repo.toLowerCase()
  );
  const heading = choice
    ? uiText("skills.plugins.countAt", { count: choice.plugins.length, place: choice.repo })
    : uiText(model.query.trim() ? "skills.plugins.results" : "skills.plugins.discover");
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <SectionTitle mode={mode} style={{ flex: 1 }}>
          {heading}
        </SectionTitle>
        {choice?.marketplace && !isKept ? (
          <Button
            mode={mode}
            size="compact"
            disabled={model.busy}
            onClick={() => model.addMarketplace(choice.url)}
          >
            {uiText("skills.plugins.keep")}
          </Button>
        ) : null}
      </div>
      {address ? (
        <PluginRows mode={mode} label={heading}>
          <PluginRow mode={mode} title={address.url}>
            <ViewButton mode={mode} request={address} model={model} />
          </PluginRow>
        </PluginRows>
      ) : rows.length === 0 ? (
        <NoOffers mode={mode} model={model} />
      ) : (
        <>
          <span style={inkStyle(paletteFor(mode).inkMuted, "bodySmall")}>
            {uiText("skills.plugins.thirdParty")}
          </span>
          <PluginRows key={`${model.marketplace}/${model.query}`} mode={mode} label={heading}>
            {rows.map((row) => (
              <OfferLine
                key={`${row.marketplace}/${row.offer.name}`}
                mode={mode}
                row={row}
                model={model}
              />
            ))}
          </PluginRows>
        </>
      )}
    </section>
  );
}

export function ClaudePluginsPanel({
  mode,
  call
}: {
  mode: ThemeMode;
  call: PluginCall;
}): JSX.Element {
  const model = useClaudePlugins(call);
  const { opened, adding, address } = model;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <SearchField
          mode={mode}
          aria-label={uiText("skills.plugins.search")}
          placeholder={uiText("skills.plugins.search")}
          value={model.query}
          onChange={(event) => model.setQuery(event.target.value)}
          onClear={() => model.setQuery("")}
          onKeyDown={(event) => {
            if (event.key === "Enter" && address) model.open(address);
          }}
          trailing={model.busy ? <Spinner /> : null}
          style={{ flex: 1 }}
        />
        <MarketplaceMenu mode={mode} model={model} />
      </div>
      {model.error && !opened && !adding ? (
        <InlineError mode={mode}>{model.error}</InlineError>
      ) : null}
      <InstalledSection mode={mode} model={model} />
      {model.lists ? <Offers mode={mode} model={model} /> : null}
      {opened ? (
        <ClaudePluginDialog key={opened.preview.digest} mode={mode} opened={opened} model={model} />
      ) : null}
      {adding ? <AddMarketplaceDialog mode={mode} model={model} /> : null}
    </div>
  );
}
