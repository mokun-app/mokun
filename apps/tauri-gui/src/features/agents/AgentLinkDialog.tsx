/**
 * The first `mokun://agent/run` link per agent asks before it starts anything:
 * which agent, and the text the link would send. A yes is remembered for that
 * agent (`application/agent-link-consent.ts`). A link to an agent whose powers
 * are not trusted yet offers "Review and trust" (the editor's trust card)
 * instead. A link that started nothing is explained in a second, plain alert.
 */

import type { JSX } from "react";
import type { AgentDeepLink } from "../../app/use-agent-deep-link.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export function AgentLinkDialog({
  mode,
  link
}: {
  mode: ThemeMode;
  link: AgentDeepLink;
}): JSX.Element | null {
  const { pending, notice } = link;
  if (pending?.needsTrust) {
    return (
      <AlertDialog
        mode={mode}
        title={uiText("agents.deepLink.trustTitle", { agent: pending.agent.title })}
        message={uiText("agents.deepLink.trustMessage")}
        onDismiss={link.cancel}
        actions={[
          { label: uiText("agents.cancel"), role: "cancel", onSelect: link.cancel },
          { label: uiText("agents.deepLink.review"), role: "default", onSelect: link.confirm }
        ]}
      />
    );
  }
  if (pending) {
    const message = pending.text
      ? `${uiText("agents.deepLink.message")}\n\n${uiText("agents.deepLink.withText", { text: pending.text })}`
      : uiText("agents.deepLink.message");
    return (
      <AlertDialog
        mode={mode}
        title={uiText("agents.deepLink.title", { agent: pending.agent.title })}
        message={message}
        onDismiss={link.cancel}
        actions={[
          { label: uiText("agents.cancel"), role: "cancel", onSelect: link.cancel },
          { label: uiText("agents.deepLink.start"), role: "default", onSelect: link.confirm }
        ]}
      />
    );
  }
  if (notice !== null) {
    return (
      <AlertDialog
        mode={mode}
        title={notice}
        onDismiss={link.dismissNotice}
        actions={[
          {
            label: uiText("interactions.dismiss"),
            role: "cancel",
            onSelect: link.dismissNotice
          }
        ]}
      />
    );
  }
  return null;
}
