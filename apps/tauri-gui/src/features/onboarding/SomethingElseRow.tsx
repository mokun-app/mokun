/**
 * Step 3's "Something else?": a server outside the catalog is added here from
 * its pasted config (Customize's add panel, saved for all chats), so the
 * onboarding never has to end for it.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { McpAddPanel } from "../mcp/McpAddPanel.js";
import type { McpActions } from "../mcp/mcp-model.js";
import { useMcpProbe } from "../mcp/use-mcp-probe.js";
import { connectorsPath } from "../personalization/paths.js";
import { uiText } from "../../i18n/ui-text.js";

export function SomethingElseRow({
  mode,
  actions,
  addCustom
}: {
  mode: ThemeMode;
  actions: McpActions;
  addCustom: (json: string) => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const probe = useMcpProbe(actions);
  const clearProbe = probe.clear;
  useEffect(() => {
    if (!open) clearProbe();
  }, [open, clearProbe]);

  const close = (): void => {
    setOpen(false);
    setJson("");
    setError(null);
  };
  const add = (): void => {
    setBusy(true);
    setError(null);
    void addCustom(json)
      .then((problem) => {
        if (problem) setError(problem);
        else close();
      })
      .finally(() => setBusy(false));
  };

  if (open) {
    return (
      <div style={{ flexShrink: 0 }}>
        <McpAddPanel
          mode={mode}
          json={json}
          global
          busy={busy}
          error={error ?? probe.error}
          onJsonChange={setJson}
          onAdd={add}
          onClose={close}
          onTest={probe.test ? () => probe.test?.(json) : undefined}
          testing={probe.testing}
          probe={probe.summary}
        />
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        flexShrink: 0,
        padding: "12px 16px",
        borderRadius: radii.card,
        background: withAlpha(palette.panelMuted, 0.7)
      }}
    >
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
        <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
          {uiText("onboarding.connectors.elseTitle")}
        </strong>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("onboarding.connectors.elseText", { where: connectorsPath() })}
        </span>
      </div>
      <Button mode={mode} variant="secondary" onClick={() => setOpen(true)}>
        {uiText("mcp.add.title")}
      </Button>
    </div>
  );
}
