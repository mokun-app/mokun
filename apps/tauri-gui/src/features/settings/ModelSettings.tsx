/**
 * Model selection over snapshot identity, with provider health and a search
 * filter. The switch dispatches `setModel` and the snapshot confirms — the
 * list never invents models and never shows provider secrets (those stay in the
 * native credential store). Reference: `ModelsView.swift`.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import { useMemo, useState } from "react";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Badge, type BadgeTone } from "../../ui/primitives/Badge.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";

export type ProviderHealth = "healthy" | "degraded" | "down" | string;

export interface ModelSettingsProps {
  mode: ThemeMode;
  activeModel: string | null;
  availableModels: string[];
  pendingModel: string | null;
  error: string | null;
  onSelect: (model: string) => void;
  /** Latest provider health label from the snapshot (optional). */
  providerHealth?: ProviderHealth | null;
}

function healthTone(health: string): BadgeTone {
  if (health === "healthy") return "success";
  if (health === "down") return "danger";
  return "accent";
}

function ModelOption({
  mode,
  model,
  active,
  pending,
  onSelect
}: {
  mode: ThemeMode;
  model: string;
  active: boolean;
  pending: boolean;
  onSelect: (model: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li>
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        disabled={pending}
        onClick={() => onSelect(model)}
        className="cx-hover-row"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          width: "100%",
          textAlign: "start",
          padding: "8px 12px",
          borderRadius: radii.row,
          ...sizeStyle("body"),
          color: active ? palette.ink : palette.inkSecondary,
          background: active ? withAlpha(palette.panelMuted, 0.9) : "transparent",
          border: `1px solid ${active ? withAlpha(palette.border, 0.85) : withAlpha(palette.borderSoft, 0.6)}`
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 18,
            flexShrink: 0,
            display: "inline-flex",
            color: active ? palette.success : palette.inkMuted
          }}
        >
          <PhosphorGlyph id={active ? "check-circle" : "circle"} size={iconSizes.title} />
        </span>
        <span
          style={{
            flex: 1,
            fontFamily: fontStacks.mono,
            ...sizeStyle("body"),
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {model}
        </span>
        {active ? (
          <span
            style={{
              ...sizeStyle("caption", "medium"),
              color: palette.accent,
              flexShrink: 0
            }}
          >
            {uiText("settings.model.inChat")}
          </span>
        ) : null}
        {pending ? (
          <span
            style={{
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              flexShrink: 0
            }}
          >
            {uiText("settings.model.switching")}
          </span>
        ) : null}
      </button>
    </li>
  );
}

export function ModelSettings({
  mode,
  activeModel,
  availableModels,
  pendingModel,
  error,
  onSelect,
  providerHealth
}: ModelSettingsProps): JSX.Element {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return availableModels;
    return availableModels.filter((model) => model.toLowerCase().includes(needle));
  }, [availableModels, query]);

  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.model.title")}
      subtitle={uiText("settings.model.subtitle")}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {providerHealth ? (
          <Badge mode={mode} tone={healthTone(providerHealth)}>
            {providerHealth}
          </Badge>
        ) : null}
      </div>
      {error ? (
        <NoticeCard mode={mode} tone="danger" role="alert" margin="0">
          {error}
        </NoticeCard>
      ) : null}
      {availableModels.length === 0 ? (
        <EmptyState mode={mode} glyph="cpu" text={uiText("settings.model.none")} />
      ) : (
        <>
          <SearchField
            mode={mode}
            size="large"
            fluid
            aria-label={uiText("settings.model.filter")}
            placeholder={uiText("settings.model.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery("")}
          />
          {filtered.length === 0 ? (
            <EmptyState
              mode={mode}
              glyph="magnifying-glass"
              text={uiText("settings.model.noMatch")}
            />
          ) : (
            <ul
              style={{
                listStyle: "none",
                margin: 0,
                padding: 0,
                display: "flex",
                flexDirection: "column",
                gap: 4
              }}
            >
              {filtered.map((model) => (
                <ModelOption
                  key={model}
                  mode={mode}
                  model={model}
                  active={model === activeModel}
                  pending={model === pendingModel}
                  onSelect={onSelect}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </SettingsPaneCard>
  );
}
