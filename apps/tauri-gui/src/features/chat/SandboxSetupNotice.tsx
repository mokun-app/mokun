/**
 * The Windows sandbox setup, offered where it is needed: over the Code
 * surface as soon as its runtime is connected and the machine is not set up,
 * before a first command is refused. One administrator prompt; it then covers
 * every project (the same action as Settings › Shell & security). A machine
 * that is set up, a sandbox that is off and a platform without a setup show
 * nothing.
 */

import { useEffect, useState, type JSX } from "react";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";
import type { OsSandboxStatusActions } from "../settings/shell-security-port.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { Button } from "../../ui/primitives/Button.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SandboxSetupNoticeProps {
  mode: ThemeMode;
  /** The runtime this surface talks to; the status is read again for each new connection. */
  connectionId: string | null;
  load: OsSandboxStatusActions["load"];
  setUp: OsSandboxStatusActions["setUp"];
}

export function needsSandboxSetup(status: OsSandboxStatusView | null): boolean {
  return status !== null && status.mode !== "off" && !status.ready && status.canSetUp;
}

export function SandboxSetupNotice({
  mode,
  connectionId,
  load,
  setUp
}: SandboxSetupNoticeProps): JSX.Element | null {
  const [status, setStatus] = useState<OsSandboxStatusView | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!connectionId) return;
    let live = true;
    void load()
      .catch(() => null)
      .then((next) => {
        if (live) setStatus(next);
      });
    return () => {
      live = false;
    };
  }, [connectionId, load]);

  if (!needsSandboxSetup(status)) return null;

  const runSetUp = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    const outcome = await setUp().catch((error: unknown) => ({
      status: null,
      cancelled: false,
      error: String(error)
    }));
    if (outcome.status) setStatus(outcome.status);
    setNote(
      outcome.error
        ? uiText("chat.sandboxSetup.failed", { error: outcome.error })
        : outcome.cancelled
          ? uiText("chat.sandboxSetup.cancelled")
          : null
    );
    setBusy(false);
  };

  return (
    <NoticeCard
      mode={mode}
      tone="warning"
      role="status"
      glyph="shield-check"
      title={uiText("chat.sandboxSetup.title")}
      actions={
        <Button mode={mode} variant="primary" disabled={busy} onClick={() => void runSetUp()}>
          {busy ? uiText("chat.sandboxSetup.busy") : uiText("chat.sandboxSetup.action")}
        </Button>
      }
    >
      {note ?? uiText("chat.sandboxSetup.text")}
    </NoticeCard>
  );
}
