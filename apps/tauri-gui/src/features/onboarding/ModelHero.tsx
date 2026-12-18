/** "Found on this computer": the first local server that runs with models, with its one primary button. */

import type { JSX } from "react";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  elevation,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { LocalServer } from "../providers/local-servers.js";
import { localRowView } from "./local-server-rows.js";
import { ServerMark } from "./LocalServersColumn.js";
import { StatusChip, StatusDot } from "./OnboardingRow.js";
import { useAdoptServer } from "./use-adopt-server.js";

export function ModelHero({
  mode,
  server,
  inUse,
  onUse
}: {
  mode: ThemeMode;
  server: LocalServer;
  inUse: boolean;
  onUse: () => Promise<void>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const view = localRowView(server);
  const adopt = useAdoptServer(onUse);
  return (
    <section
      aria-label={uiText("onboarding.model.found")}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 16,
        padding: "16px 24px",
        borderRadius: radii.emptyCard,
        background: palette.panelBackground,
        boxShadow: `0 0 0 1.5px ${withAlpha(palette.accent, 0.45)}, ${elevation("raised")}`
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 52,
          height: 52,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.cluster,
          background: withAlpha(palette.accent, 0.12),
          color: palette.accent
        }}
      >
        <ServerMark kind={server.kind} size={28} />
      </span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent }}>
          {uiText("onboarding.model.found")}
        </span>
        <span style={{ ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
          {server.name}
        </span>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary
          }}
        >
          <StatusDot mode={mode} tone="success" />
          {view.detail}
        </span>
      </div>
      {inUse ? (
        <StatusChip mode={mode} label={uiText("onboarding.model.inUse")} />
      ) : (
        <Button
          mode={mode}
          variant="primary"
          size="large"
          disabled={adopt.busy}
          onClick={adopt.use}
        >
          {uiText("onboarding.model.useServer", { name: server.name })}
        </Button>
      )}
      {adopt.failed ? (
        <div style={{ flexBasis: "100%" }}>
          <InlineError mode={mode} size="body">
            {uiText("onboarding.model.useFailed")}
          </InlineError>
        </div>
      ) : null}
    </section>
  );
}
