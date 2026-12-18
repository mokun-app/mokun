/**
 * "Add a custom connector": a server outside the catalog is added here from
 * its pasted config (Customize's add panel, saved for all chats), so the
 * onboarding never has to end for it.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { McpAddPanel } from "../mcp/McpAddPanel.js";
import type { McpActions } from "../mcp/mcp-model.js";
import { useMcpProbe } from "../mcp/use-mcp-probe.js";
import { uiText } from "../../i18n/ui-text.js";

export function CustomConnectorLink({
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
    <Button
      mode={mode}
      variant="ghost"
      size="compact"
      style={{ alignSelf: "flex-start", color: palette.accent }}
      onClick={() => setOpen(true)}
    >
      <PhosphorGlyph id="plus" size={iconSizes.chevron} />
      {uiText("onboarding.connect.addCustom")}
    </Button>
  );
}
