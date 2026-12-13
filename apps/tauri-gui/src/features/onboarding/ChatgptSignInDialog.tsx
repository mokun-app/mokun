/**
 * "Sign in" on the ChatGPT row: the provider card's own sign-in block
 * (`ChatgptPlanSection`, one implementation for Settings and here), then —
 * once the plan is signed in with plan usage granted — the models it offers
 * as a checklist. Save enables the checked ones and makes the first live.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ChatgptPlanSection } from "../providers/ChatgptPlanSection.js";
import { useChatgptPlan } from "../providers/use-chatgpt-plan.js";
import { enableCheckedModels, fetchProviderModels } from "../providers/provider-key-setup.js";
import { enabledModelsFrom } from "../providers/provider-settings-model.js";
import { ModelChecklist } from "./ModelChecklist.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

const PROVIDER_ID = "chatgpt";

export function ChatgptSignInDialog({
  mode,
  name,
  deps,
  onClose,
  onSaved
}: {
  mode: ThemeMode;
  name: string;
  deps: OnboardingDeps;
  onClose: () => void;
  /** The models were saved; `model` is now the live one. */
  onSaved: (provider: string, model: string) => void;
}): JSX.Element {
  const plan = useChatgptPlan(deps.providers.chatgptPlan);
  const [models, setModels] = useState<string[] | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"fetch" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetched = useRef(false);
  const ready = plan.status?.state === "signed_in" && plan.status.planUsageEnabled;

  useEffect(() => {
    if (!ready || fetched.current) return;
    fetched.current = true;
    setBusy("fetch");
    void (async () => {
      try {
        const result = await fetchProviderModels(deps.setup, PROVIDER_ID);
        if (result.models.length === 0) {
          setError(result.error ?? uiText("onboarding.model.modal.noModels"));
          return;
        }
        const enabled = new Set(
          enabledModelsFrom(await deps.settings.load())
            .filter((item) => item.provider === PROVIDER_ID)
            .map((item) => item.model)
        );
        const already = result.models.filter((model) => enabled.has(model));
        setModels(result.models);
        setChecked(new Set(already.length > 0 ? already : result.models.slice(0, 1)));
      } catch (err) {
        setError(unknownErrorMessage(err));
      } finally {
        setBusy(null);
      }
    })();
  }, [ready, deps.setup, deps.settings]);

  const save = async (): Promise<void> => {
    if (!models) return;
    const first = models.find((model) => checked.has(model)) ?? null;
    setBusy("save");
    try {
      await enableCheckedModels(deps.setup, PROVIDER_ID, models, checked, first);
      if (first) onSaved(PROVIDER_ID, first);
      onClose();
    } catch (err) {
      setError(unknownErrorMessage(err));
      setBusy(null);
    }
  };

  return (
    <Dialog
      mode={mode}
      title={uiText("onboarding.model.modal.title", { name })}
      glyph="key"
      width={520}
      dismissible={busy !== "save"}
      onClose={onClose}
      footer={
        <>
          <Button mode={mode} variant="secondary" disabled={busy === "save"} onClick={onClose}>
            {uiText("onboarding.model.modal.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy !== null || !models || checked.size === 0}
            onClick={() => void save()}
          >
            {uiText(
              busy === "save" ? "onboarding.model.modal.saving" : "onboarding.model.modal.save"
            )}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <ChatgptPlanSection mode={mode} actions={deps.providers.chatgptPlan} controls={plan} />
        {error ? (
          <InlineError mode={mode} size="body">
            {error}
          </InlineError>
        ) : null}
        {models ? (
          <ModelChecklist mode={mode} models={models} checked={checked} onChange={setChecked} />
        ) : null}
      </div>
    </Dialog>
  );
}
