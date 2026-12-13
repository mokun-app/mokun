/**
 * Sign-in block of the ChatGPT provider card: replaces the API-key and base-URL
 * fields. "Continue with ChatGPT" is OpenAI's required label and stays English
 * in every language.
 */

import type { JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  type ThemeMode,
  weights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ChatgptPlanActions, ChatgptPlanStatus } from "./chatgpt-plan.js";
import { useChatgptPlan, type ChatgptPlanControls } from "./use-chatgpt-plan.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface ChatgptPlanSectionProps {
  mode: ThemeMode;
  /** Absent in a runtime without the sign-in commands: only the notice shows. */
  actions: ChatgptPlanActions | undefined;
  /** The sign-in state of a host that reads it too (onboarding's model fetch); otherwise the section owns it. */
  controls?: ChatgptPlanControls;
}

export function ChatgptPlanSection({
  mode,
  actions,
  controls
}: ChatgptPlanSectionProps): JSX.Element {
  const palette = paletteFor(mode);
  const own = useChatgptPlan(controls ? undefined : actions);
  const plan = controls ?? own;
  const status = plan.status;
  const state = status?.state ?? "signed_out";
  const line = { ...sizeStyle("body"), color: palette.inkSecondary } as const;
  const continueButton = (
    <Button mode={mode} variant="primary" disabled={plan.busy} onClick={plan.signIn}>
      {uiText("providers.chatgpt.continueWith")}
    </Button>
  );
  const copyButton = (
    <Button mode={mode} variant="secondary" disabled={plan.busy} onClick={plan.copyLink}>
      {uiText("providers.chatgpt.copyLink")}
    </Button>
  );
  const error = status?.error ?? plan.error;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {actions && !plan.loading ? (
        <>
          {state === "needs_reauth" ? (
            <div style={line}>{uiText("providers.chatgpt.reauth")}</div>
          ) : null}
          {state === "signed_out" || state === "needs_reauth" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {continueButton}
              {copyButton}
            </div>
          ) : null}
          {state === "signing_in" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span role="status" style={line}>
                {uiText("providers.chatgpt.waiting")}
              </span>
              <Button mode={mode} variant="secondary" disabled={plan.busy} onClick={plan.cancel}>
                {uiText("providers.chatgpt.cancel")}
              </Button>
              {status?.signInUrl ? copyButton : null}
            </div>
          ) : null}
          {plan.copied && state !== "signed_in" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span role="status" style={{ ...line, fontWeight: weights.semibold }}>
                {uiText("providers.chatgpt.copied")}
              </span>
              <span style={line}>{uiText("providers.chatgpt.copyHint")}</span>
            </div>
          ) : null}
          {state === "signed_in" && status ? (
            <SignedIn mode={mode} status={status} plan={plan} actions={actions} />
          ) : null}
          {state === "signed_in" && status && !status.planUsageEnabled ? (
            <>
              <div style={{ ...line, color: palette.danger }}>
                {uiText("providers.chatgpt.usageDisabled")}
              </div>
              {continueButton}
            </>
          ) : null}
        </>
      ) : null}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      <div style={line}>{uiText("providers.chatgpt.notice")}</div>
    </div>
  );
}

function SignedIn({
  mode,
  status,
  plan,
  actions
}: {
  mode: ThemeMode;
  status: ChatgptPlanStatus;
  plan: ReturnType<typeof useChatgptPlan>;
  actions: ChatgptPlanActions;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
        {status.email
          ? uiText("providers.chatgpt.signedInAs", { email: status.email })
          : uiText("providers.chatgpt.signedIn")}
      </div>
      {status.planUsageEnabled ? (
        <div style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
          {uiText("providers.chatgpt.usingPlan")}
        </div>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Button mode={mode} variant="secondary" onClick={() => actions.openUrl(status.usageUrl)}>
          <PhosphorGlyph id="arrow-square-out" size={iconSizes.inline} />
          {uiText("providers.chatgpt.manageUsage")}
        </Button>
        <Button mode={mode} variant="secondary" disabled={plan.busy} onClick={plan.signOut}>
          <PhosphorGlyph id="sign-out" size={iconSizes.inline} />
          {uiText("providers.chatgpt.signOut")}
        </Button>
      </div>
    </div>
  );
}
