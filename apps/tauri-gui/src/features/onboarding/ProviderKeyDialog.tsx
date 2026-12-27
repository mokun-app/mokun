/**
 * "Add key" for one cloud provider — or the address of an OpenAI-compatible
 * server — over a blurred, darkened page: the key is stored through the
 * Providers owner (`provider-key-setup.ts`), the models are fetched with it,
 * the user checks the ones to enable (the first pre-checked) and Save enables
 * them and makes the first the live model. Cancel leaves nothing behind that
 * this dialog stored.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { addressFields, keyPageUrl, type ProviderEntry } from "../providers/provider-catalog.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ModelChecklist } from "./ModelChecklist.js";
import { useProviderKeyFlow, type KeyFlowTarget } from "./use-provider-key-flow.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface ProviderKeyDialogProps {
  mode: ThemeMode;
  target: KeyFlowTarget;
  deps: OnboardingDeps;
  onClose: () => void;
  /** The key and models were saved; `model` is now the live one. */
  onSaved: (provider: string, model: string) => void;
}

type Flow = ReturnType<typeof useProviderKeyFlow>;

function KeyField({
  mode,
  flow,
  label,
  autoFocus = false
}: {
  mode: ThemeMode;
  flow: Flow;
  label: string;
  autoFocus?: boolean;
}): JSX.Element {
  return (
    <TextField
      size="large"
      mode={mode}
      type="password"
      autoComplete="off"
      spellCheck={false}
      autoFocus={autoFocus}
      aria-label={label}
      placeholder={flow.keyStored ? uiText("onboarding.model.keySaved") : label}
      value={flow.key}
      onChange={(event) => flow.setKey(event.target.value)}
      style={{ flex: 1, fontFamily: fontStacks.mono, ...sizeStyle("bodySmall") }}
    />
  );
}

function FetchButton({ mode, flow }: { mode: ThemeMode; flow: Flow }): JSX.Element {
  return (
    <Button
      mode={mode}
      variant="secondary"
      disabled={!flow.canFetch || flow.busy !== null}
      onClick={() => void flow.fetchModels()}
    >
      {uiText(
        flow.busy === "fetch" ? "onboarding.model.modal.fetching" : "onboarding.model.modal.fetch"
      )}
    </Button>
  );
}

/** Address, optional key and optional display name of an OpenAI-compatible server. */
function ServerFields({
  mode,
  flow,
  entry
}: {
  mode: ThemeMode;
  flow: Flow;
  entry: ProviderEntry | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const invalid = flow.url.trim().length > 0 && flow.address === null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <TextField
        size="large"
        mode={mode}
        type="url"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        aria-label={uiText("providers.fields.baseUrl")}
        aria-invalid={invalid}
        placeholder={addressFields(entry)[0]?.placeholder ?? ""}
        value={flow.url}
        onChange={(event) => flow.setUrl(event.target.value)}
        style={{ fontFamily: fontStacks.mono, ...sizeStyle("bodySmall") }}
      />
      {invalid ? (
        <span style={{ ...sizeStyle("caption"), color: palette.danger }}>
          {uiText("onboarding.model.custom.urlInvalid")}
        </span>
      ) : null}
      <div style={{ display: "flex", gap: 8 }}>
        <KeyField mode={mode} flow={flow} label={uiText("providers.fields.apiKeyOptional")} />
        <TextField
          size="large"
          mode={mode}
          autoComplete="off"
          aria-label={uiText("onboarding.model.custom.nameLabel")}
          placeholder={uiText("onboarding.model.custom.nameLabel")}
          value={flow.name}
          onChange={(event) => flow.setName(event.target.value)}
          style={{ flex: 1, ...sizeStyle("bodySmall") }}
        />
      </div>
      <FetchButton mode={mode} flow={flow} />
    </div>
  );
}

export function ProviderKeyDialog({
  mode,
  target,
  deps,
  onClose,
  onSaved
}: ProviderKeyDialogProps): JSX.Element {
  const flow = useProviderKeyFlow(target, deps, onClose, onSaved);
  const { busy, error, models, checked } = flow;
  const cancel = (): void => void flow.cancel();
  const docsUrl = target.kind === "provider" ? keyPageUrl(target.entry) : undefined;
  return (
    <Dialog
      mode={mode}
      title={
        target.kind === "server"
          ? uiText("onboarding.model.custom.title")
          : uiText("onboarding.model.modal.title", { name: target.entry.name })
      }
      glyph={target.kind === "server" ? "hard-drives" : "key"}
      width={520}
      dismissible={busy === null}
      onClose={cancel}
      footer={
        <>
          <Button mode={mode} variant="secondary" disabled={busy !== null} onClick={cancel}>
            {uiText("onboarding.model.modal.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy !== null || !models || checked.size === 0}
            onClick={() => void flow.save()}
          >
            {uiText(
              busy === "save" ? "onboarding.model.modal.saving" : "onboarding.model.modal.save"
            )}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {target.kind === "server" ? (
          <ServerFields mode={mode} flow={flow} entry={target.entry} />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {docsUrl ? (
              <Button
                mode={mode}
                variant="secondary"
                size="compact"
                style={{ alignSelf: "flex-end" }}
                onClick={() => deps.openUrl(docsUrl)}
              >
                {uiText("onboarding.model.modal.getKey")}
                <PhosphorGlyph id="arrow-square-out" size={iconSizes.control} />
              </Button>
            ) : null}
            <div style={{ display: "flex", gap: 8 }}>
              <KeyField
                mode={mode}
                flow={flow}
                label={uiText("providers.fields.apiKey")}
                autoFocus
              />
              <FetchButton mode={mode} flow={flow} />
            </div>
          </div>
        )}
        {error ? (
          <InlineError mode={mode} size="body">
            {error}
          </InlineError>
        ) : null}
        {models ? (
          <ModelChecklist
            mode={mode}
            models={models}
            checked={checked}
            onChange={flow.setChecked}
          />
        ) : null}
      </div>
    </Dialog>
  );
}
