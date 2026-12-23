/**
 * Head of a provider's detail: its mark, name and one-line description, the
 * state in words with "Check again" and "Remove…", and "Serves this chat" while chats run on it.
 */

import type { JSX } from "react";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  iconSizes,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ProviderLine } from "./provider-pane-rows.js";

export interface ProviderDetailHeaderProps {
  mode: ThemeMode;
  providerId: string;
  name: string;
  description: string;
  status: ProviderLine;
  serves: boolean;
  checking: boolean;
  /** Absent: nothing to check (a plan that is not signed in). */
  onCheck: (() => void) | undefined;
  /** Absent: this provider cannot be removed. */
  onRemove: (() => void) | undefined;
}

/** Mark, name and one-line description, with "Serves this chat" while chats run on the provider. */
export function ProviderTitle({
  mode,
  providerId,
  name,
  description,
  serves
}: Pick<
  ProviderDetailHeaderProps,
  "mode" | "providerId" | "name" | "description" | "serves"
>): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <span
        aria-hidden="true"
        style={{
          width: 44,
          height: 44,
          flexShrink: 0,
          borderRadius: radii.card,
          background: palette.panelMuted,
          color: palette.ink,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center"
        }}
      >
        <ProviderIcon
          id={providerId}
          size={iconSizes.large}
          isActive
          accent={palette.ink}
          muted={palette.inkMuted}
        />
      </span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <h2 style={{ ...roleStyle("sectionTitle"), color: palette.ink, margin: 0 }}>{name}</h2>
        <span style={{ ...tierStyle(mode, "detail") }}>{description}</span>
      </div>
      {serves ? (
        <Chip mode={mode} size="compact" tone="accent">
          {uiText("providerPane.header.serves")}
        </Chip>
      ) : null}
    </div>
  );
}

export function ProviderDetailHeader({
  mode,
  providerId,
  name,
  description,
  status,
  serves,
  checking,
  onCheck,
  onRemove
}: ProviderDetailHeaderProps): JSX.Element {
  const palette = paletteFor(mode);
  const tone =
    status.tone === "danger"
      ? palette.danger
      : status.tone === "warning"
        ? palette.warning
        : status.tone === "accent"
          ? palette.accent
          : palette.inkSecondary;
  return (
    <header style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <ProviderTitle
        mode={mode}
        providerId={providerId}
        name={name}
        description={description}
        serves={serves}
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap"
        }}
      >
        <span
          role="status"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            ...sizeStyle("body", "medium"),
            color: tone
          }}
        >
          {status.dot ? (
            <span
              aria-hidden="true"
              style={{ width: 7, height: 7, borderRadius: "50%", background: tone }}
            />
          ) : null}
          {status.text}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {onCheck ? (
            <Button mode={mode} size="compact" disabled={checking} onClick={onCheck}>
              {uiText(checking ? "providers.banner.checking" : "providers.banner.checkAgain")}
            </Button>
          ) : null}
          {onRemove ? (
            <Button
              mode={mode}
              size="compact"
              style={{ color: palette.danger }}
              aria-label={uiText("providerPane.header.removeLabel", { name })}
              onClick={onRemove}
            >
              {uiText("providerPane.header.remove")}
            </Button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
