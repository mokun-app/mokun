/**
 * "Needs your trust": a project or imported agent file asks for powers of its
 * own (grants, a script, triggers that start it unattended). Until the user
 * reviews them here and trusts the file, the runtime starts nothing from it
 * and applies none of its grants. This card shows what the file asks for —
 * the grants as the runtime words them (`describeAgentGrants`), the script and
 * the triggers — and "Trust this agent" records consent for exactly that
 * definition (`trustAgentDefinition` with the digest that was shown). Nothing
 * here trusts on its own: opening the editor, saving or running never does.
 */

import { useEffect, useState, type JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { AgentTrigger, AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { fontStacks, paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { Section } from "./agent-form.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export function needsTrust(agent: AgentView | null): agent is AgentView {
  return agent !== null && (agent.trust === "untrusted" || agent.trust === "changed");
}

export function AgentTrustCard({
  mode,
  agent,
  services,
  wording,
  onTrust
}: {
  mode: ThemeMode;
  agent: AgentView;
  services: Pick<AgentEditorServices, "describeGrants">;
  /** A trigger in one line. */
  wording: (trigger: AgentTrigger) => string;
  /** Resolves to an error message, null on success. */
  onTrust: (agent: AgentView) => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const grantsKey = agent.grants.join("\n");

  useEffect(() => {
    if (agent.grants.length === 0) return undefined;
    let current = true;
    void services.describeGrants(agent.grants).then((described) => {
      if (current && described) setSummary(described.summary);
    });
    return () => {
      current = false;
    };
    // `grantsKey` stands for the list: the lookup restarts only when the rules change.
  }, [grantsKey, services]);

  const trust = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await onTrust(agent));
    } finally {
      setBusy(false);
    }
  };
  const asks = {
    margin: 0,
    ...sizeStyle("bodySmall"),
    color: palette.inkSecondary,
    overflowWrap: "anywhere"
  } as const;
  return (
    <Section
      mode={mode}
      title={uiText("agents.trust.title")}
      note={
        agent.trust === "changed" ? uiText("agents.trust.changed") : uiText("agents.trust.note")
      }
      actions={
        <Badge mode={mode} tone="warning">
          {uiText("agents.trust.pill")}
        </Badge>
      }
    >
      <div style={{ display: "grid", gap: 8 }}>
        {agent.grants.length > 0 ? (
          <p style={asks}>
            <strong>{uiText("agents.trust.grants")}</strong> {summary ?? agent.grants.join(", ")}
          </p>
        ) : null}
        {agent.mode === "script" && agent.script ? (
          <div style={{ display: "grid", gap: 4 }}>
            <strong style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
              {uiText("agents.trust.script")}
            </strong>
            <pre
              style={{
                margin: 0,
                padding: 10,
                borderRadius: radii.textField,
                background: palette.panelMuted,
                color: palette.ink,
                fontFamily: fontStacks.mono,
                ...sizeStyle("caption"),
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere"
              }}
            >
              {agent.script}
            </pre>
          </div>
        ) : null}
        {agent.triggers.length > 0 ? (
          <p style={asks}>
            <strong>{uiText("agents.trust.triggers")}</strong>{" "}
            {agent.triggers.map(wording).join(" · ")}
          </p>
        ) : null}
        {agent.grants.length === 0 && !agent.script && agent.triggers.length === 0 ? (
          <p style={asks}>{uiText("agents.trust.nothing")}</p>
        ) : null}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          disabled={busy || !agent.trustDigest}
          onClick={() => void trust()}
        >
          {uiText("agents.trust.action")}
        </Button>
        {error !== null ? <InlineError mode={mode}>{error}</InlineError> : null}
      </div>
    </Section>
  );
}

/** The note under the cards of an agent that outside links may already start: it can be taken back. */
export function AgentLinkConsentNote({
  mode,
  onRevoke
}: {
  mode: ThemeMode;
  onRevoke: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: 12,
        borderRadius: radii.card,
        background: palette.panelMuted,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      <span>{uiText("agents.deepLink.allowedNote")}</span>
      <Button mode={mode} size="compact" onClick={onRevoke}>
        {uiText("agents.deepLink.revoke")}
      </Button>
    </div>
  );
}
