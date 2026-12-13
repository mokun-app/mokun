/**
 * The "Connection" group of a provider: a label column and a control per
 * declared field (address, endpoint, deployments, provider order), the
 * custom provider's name and the API-key row. Every field saves itself when
 * its value is valid; a note belongs under the field it explains.
 */

import type { JSX, ReactNode } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, radii, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { ChatgptPlanSection } from "./ChatgptPlanSection.js";
import { CommitField } from "./CommitField.js";
import { ProviderKeyRow, type ProviderKeyRowProps } from "./ProviderKeyRow.js";
import type { ChatgptPlanActions } from "./chatgpt-plan.js";
import {
  keyPageUrl,
  secretLabelFor,
  urlFieldsFor,
  type ProviderEntry
} from "./provider-catalog.js";

/** Label column width of the form on a wide pane. @provenance design */
const LABEL_WIDTH = 150;

export interface ProviderConnectionProps {
  mode: ThemeMode;
  provider: ProviderEntry;
  /** Narrow pane: labels sit above their fields. */
  stacked: boolean;
  /** Value of a settings field (stored, or the slot name under `slotName`). */
  fieldValue: (key: string) => string;
  /** The text under a field whose last value could not be saved. */
  fieldError: (key: string) => string | null;
  onCommit: (key: string, value: string) => void;
  keyRow: Pick<
    ProviderKeyRowProps,
    | "available"
    | "saved"
    | "storeName"
    | "rejected"
    | "rejectedDetail"
    | "busy"
    | "error"
    | "onSave"
  >;
  /** Nothing to enter yet: the key row explains what happens on Return. */
  firstTime: boolean;
  chatgptPlan: ChatgptPlanActions | undefined;
}

function FormRow({
  mode,
  label,
  stacked,
  last,
  children
}: {
  mode: ThemeMode;
  label: string;
  stacked: boolean;
  last: boolean;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: stacked ? "column" : "row",
        alignItems: stacked ? "stretch" : "flex-start",
        gap: stacked ? 6 : 16,
        padding: "12px 14px",
        borderBottom: last ? "none" : `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
      }}
    >
      <span
        style={{
          ...tierStyle(mode, "row"),
          width: stacked ? undefined : LABEL_WIDTH,
          flexShrink: 0,
          paddingTop: stacked ? 0 : 6
        }}
      >
        {label}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}

function placeholderFor(provider: ProviderEntry, fieldPlaceholder: string): string {
  return fieldPlaceholder || provider.defaultBaseUrl;
}

function noteFor(fieldKey: string): string | undefined {
  if (fieldKey === "openRouterProviderOrder") return uiText("providerPane.note.providerOrder");
  if (fieldKey === "azureDeployments") return uiText("providers.settings.azureHint");
  return undefined;
}

export function ProviderConnection(props: ProviderConnectionProps): JSX.Element {
  const { mode, provider, stacked, fieldValue, fieldError, onCommit, keyRow: keyProps } = props;
  const palette = paletteFor(mode);
  const slot = provider.id.startsWith("custom:");
  const fields = urlFieldsFor(provider.id, provider);
  const secret = secretLabelFor(provider.id, provider);
  const rows: Array<{ id: string; label: string; body: JSX.Element }> = [];
  const keyRows: typeof rows = [];

  if (provider.signIn === "chatgpt-plan") {
    rows.push({
      id: "plan",
      label: uiText("providerPane.connection.account"),
      body: <ChatgptPlanSection mode={mode} actions={props.chatgptPlan} />
    });
  }
  if (slot) {
    rows.push({
      id: "name",
      label: uiText("providers.settings.name"),
      body: (
        <CommitField
          mode={mode}
          mono={false}
          label={uiText("providers.settings.customName")}
          value={fieldValue("slotName")}
          error={fieldError("slotName")}
          onCommit={(value) => onCommit("slotName", value)}
        />
      )
    });
  }
  for (const field of fields) {
    rows.push({
      id: field.key,
      label: field.label,
      body: (
        <CommitField
          mode={mode}
          label={field.label}
          value={fieldValue(field.key)}
          placeholder={placeholderFor(provider, field.placeholder)}
          error={fieldError(field.key)}
          note={noteFor(field.key)}
          onCommit={(value) => onCommit(field.key, value)}
        >
          {provider.keyedCredentials && provider.baseUrlChoices?.length ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {provider.baseUrlChoices.map((choice) => (
                <Button
                  key={choice.baseUrl}
                  mode={mode}
                  size="compact"
                  aria-pressed={
                    (fieldValue(field.key) || provider.defaultBaseUrl) === choice.baseUrl
                  }
                  title={choice.baseUrl}
                  onClick={() => onCommit(field.key, choice.baseUrl)}
                >
                  {choice.label}
                </Button>
              ))}
            </div>
          ) : null}
        </CommitField>
      )
    });
  }
  if (secret) {
    keyRows.push({
      id: "key",
      label: secret,
      body: (
        <ProviderKeyRow
          mode={mode}
          label={secret}
          keyPageUrl={keyPageUrl(provider)}
          showHint={props.firstTime}
          {...keyProps}
        />
      )
    });
  }
  // A custom endpoint asks for its address first; a declared provider leads with its key.
  if (slot || provider.id === "custom") rows.push(...keyRows);
  else rows.unshift(...keyRows);
  if (rows.length === 0) return <></>;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={{ ...tierStyle(mode, "group"), margin: 0 }}>
        {uiText("providerPane.connection.title")}
      </h3>
      <div
        style={{
          borderRadius: radii.card,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
        }}
      >
        {rows.map((row, index) => (
          <FormRow
            key={row.id}
            mode={mode}
            label={row.label}
            stacked={stacked}
            last={index === rows.length - 1}
          >
            {row.body}
          </FormRow>
        ))}
      </div>
    </section>
  );
}
