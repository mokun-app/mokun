/** Which marketplace the plugin page shows, and adding one (Swift `ClaudeMarketplaceMenu`, `…AddSheet`). */

import { useRef, useState, type JSX } from "react";
import { dotted } from "../../domain/claude-plugins.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { bezelTriggerStyle } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { iconSizes, inkStyle, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import type { ClaudePlugins } from "./use-claude-plugins.js";

function marketplaceEntries(model: ClaudePlugins): MenuEntry[] {
  const { marketplace: shown } = model;
  const marketplaces = model.lists?.marketplaces ?? [];
  const own = marketplaces.find(({ name, own: isOwn }) => isOwn && name === shown);
  const choices: MenuEntry[] = [
    {
      kind: "item",
      id: "all",
      label: uiText("skills.plugins.all"),
      icon: "storefront",
      tile: { checked: shown === null },
      onSelect: () => model.showMarketplace(null)
    },
    ...marketplaces.map(({ name, own: isOwn, repo, plugins }): MenuEntry => ({
      kind: "item",
      id: `show:${name}`,
      label: name,
      icon: "storefront",
      tile: {
        subtitle: dotted(
          uiText("skills.plugins.count", { count: plugins.length }),
          isOwn ? repo : uiText("skills.plugins.fromClaudeCode")
        ),
        checked: shown === name
      },
      onSelect: () => model.showMarketplace(name)
    })),
    { kind: "separator", id: "line" }
  ];
  return [
    ...(marketplaces.length > 0 ? choices : []),
    {
      kind: "item",
      id: "add",
      label: uiText("skills.plugins.add"),
      icon: "plus",
      onSelect: () => model.setAdding(true)
    },
    {
      kind: "item",
      id: "refresh",
      label: uiText("skills.plugins.refresh"),
      icon: "arrow-clockwise",
      disabled: model.busy,
      onSelect: model.refresh
    },
    ...(own
      ? [
          {
            kind: "item",
            id: "remove",
            label: uiText("skills.plugins.remove", { name: own.name }),
            icon: "trash",
            destructive: true,
            onSelect: () => model.removeMarketplace(own.name)
          } satisfies MenuEntry
        ]
      : [])
  ];
}

export function MarketplaceMenu({
  mode,
  model
}: {
  mode: ThemeMode;
  model: ClaudePlugins;
}): JSX.Element {
  const trigger = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const title = model.marketplace ?? uiText("skills.plugins.all");
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={`${uiText("skills.plugins.marketplace")}: ${title}`}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.left, y: box.bottom + 4 });
        }}
        style={{ ...bezelTriggerStyle(mode), flexShrink: 0 }}
      >
        <span style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
        <PhosphorGlyph id="caret-up-down" size={iconSizes.chevron} />
      </button>
      {at ? (
        <ContextMenu
          mode={mode}
          label={uiText("skills.plugins.marketplace")}
          x={at.x}
          y={at.y}
          entries={marketplaceEntries(model)}
          anchorRef={trigger}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  );
}

export function AddMarketplaceDialog({
  mode,
  model
}: {
  mode: ThemeMode;
  model: ClaudePlugins;
}): JSX.Element {
  const [address, setAddress] = useState("");
  const url = address.trim();
  const suggested = model.lists?.suggested ?? [];
  const add = (): void => {
    if (url && !model.busy) model.addMarketplace(url);
  };
  const close = (): void => model.setAdding(false);
  return (
    <Dialog
      mode={mode}
      title={uiText("skills.plugins.addTitle")}
      width={520}
      onClose={close}
      initialFocus={(panel) => panel.querySelector("input")}
      footer={
        <>
          <Button mode={mode} onClick={close}>
            {uiText("skills.plugins.cancel")}
          </Button>
          <Button mode={mode} variant="primary" disabled={!url || model.busy} onClick={add}>
            {uiText("skills.plugins.addButton")}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <span style={inkStyle(paletteFor(mode).inkSecondary, "body")}>
          {uiText("skills.plugins.addText")}
        </span>
        <TextField
          mode={mode}
          aria-label={uiText("skills.plugins.address")}
          placeholder={uiText("skills.plugins.addressExample")}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        {suggested.length > 0 ? (
          <SettingsCard mode={mode}>
            {suggested.map((offer) => (
              <SettingsRow
                key={offer.name}
                mode={mode}
                title={offer.name}
                detail={uiText("skills.plugins.by", { owner: offer.owner })}
              >
                <Button
                  mode={mode}
                  size="compact"
                  disabled={model.busy}
                  onClick={() => model.addMarketplace(offer.url)}
                >
                  {uiText("skills.plugins.addButton")}
                </Button>
              </SettingsRow>
            ))}
          </SettingsCard>
        ) : null}
        {model.error ? <InlineError mode={mode}>{model.error}</InlineError> : null}
      </div>
    </Dialog>
  );
}
