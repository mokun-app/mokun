/**
 * The bundle card of the connectors add panel (Swift `McpBundleInstallPanel`):
 * what the `.mcpb` is, its questions, the scope switch and Install.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import { Divider } from "../../ui/primitives/Divider.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  isListField,
  missingRequired,
  type McpBundleAnswer,
  type McpBundleAnswers,
  type McpBundleField,
  type McpBundlePreview
} from "./mcp-bundle-model.js";

export interface McpBundlePanelProps {
  mode: ThemeMode;
  preview: McpBundlePreview;
  answers: McpBundleAnswers;
  global: boolean;
  installing: boolean;
  error: string | null;
  onAnswer: (key: string, answer: McpBundleAnswer) => void;
  onGlobalChange: (global: boolean) => void;
  onInstall: () => void;
  onClose: () => void;
}

function fieldLabel(field: McpBundleField): string {
  return field.required ? uiText("mcpBundle.required", { title: field.title }) : field.title;
}

function ListQuestion({
  mode,
  field,
  values,
  disabled,
  onChange
}: {
  mode: ThemeMode;
  field: McpBundleField;
  values: string[];
  disabled: boolean;
  onChange: (values: string[]) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {values.map((value, index) => (
        <div key={index} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <TextField
            mode={mode}
            fluid
            mono={field.type !== "string"}
            aria-label={field.title}
            value={value}
            disabled={disabled}
            onChange={(event) =>
              onChange(values.map((item, at) => (at === index ? event.target.value : item)))
            }
          />
          <button
            type="button"
            aria-label={uiText("mcpBundle.remove", { value: value || field.title })}
            disabled={disabled}
            onClick={() => onChange(values.filter((_, at) => at !== index))}
            style={{ color: palette.inkSecondary }}
          >
            <span aria-hidden="true">
              <PhosphorGlyph id="x" size={iconSizes.inline} />
            </span>
          </button>
        </div>
      ))}
      <div>
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={disabled}
          onClick={() => onChange([...values, ""])}
        >
          {uiText("mcpBundle.add")}
        </Button>
      </div>
    </div>
  );
}

function Question({
  mode,
  field,
  answer,
  disabled,
  onAnswer
}: {
  mode: ThemeMode;
  field: McpBundleField;
  answer: McpBundleAnswer | undefined;
  disabled: boolean;
  onAnswer: (answer: McpBundleAnswer) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const label = fieldLabel(field);
  const control =
    field.type === "boolean" ? (
      <Switch
        mode={mode}
        checked={answer === true}
        disabled={disabled}
        label={label}
        tone="accent"
        onToggle={() => onAnswer(answer !== true)}
      />
    ) : isListField(field) ? (
      <ListQuestion
        mode={mode}
        field={field}
        values={Array.isArray(answer) ? answer : []}
        disabled={disabled}
        onChange={onAnswer}
      />
    ) : (
      <TextField
        mode={mode}
        fluid
        mono={field.type === "directory" || field.type === "file"}
        type={field.sensitive ? "password" : "text"}
        aria-label={label}
        autoComplete="off"
        value={typeof answer === "string" ? answer : ""}
        disabled={disabled}
        onChange={(event) => onAnswer(event.target.value)}
      />
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink, flex: 1 }}>
          {label}
        </span>
        {field.type === "boolean" ? control : null}
      </div>
      {field.description ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {field.description}
        </span>
      ) : null}
      {field.type === "boolean" ? null : control}
    </div>
  );
}

export function McpBundlePanel({
  mode,
  preview,
  answers,
  global,
  installing,
  error,
  onAnswer,
  onGlobalChange,
  onInstall,
  onClose
}: McpBundlePanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const byline = preview.author
    ? uiText("mcpBundle.versionAuthor", { version: preview.version, author: preview.author })
    : uiText("mcpBundle.version", { version: preview.version });
  const blocked =
    installing ||
    preview.incompatibility !== undefined ||
    missingRequired(preview.userConfig, answers);
  return (
    <>
      <div style={{ margin: "10px 32px" }}>
        <div
          style={{
            padding: 14,
            borderRadius: radii.card,
            background: palette.panelBackground,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <IconTile mode={mode} glyph="package" size={tileSizes.lg} glyphSize={iconSizes.large} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
                {preview.displayName}
              </div>
              <div style={{ ...sizeStyle("caption"), color: palette.inkMuted, marginTop: 2 }}>
                {byline}
              </div>
            </div>
            <button
              type="button"
              aria-label={uiText("mcpBundle.close")}
              onClick={onClose}
              style={{ color: palette.inkSecondary }}
            >
              <span aria-hidden="true">
                <PhosphorGlyph id="x" size={iconSizes.inline} />
              </span>
            </button>
          </div>
          {preview.description ? (
            <div style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
              {preview.description}
            </div>
          ) : null}
          {preview.incompatibility ? (
            <InlineError mode={mode} size="body">
              {preview.incompatibility}
            </InlineError>
          ) : null}
          {preview.tools.length > 0 ? (
            <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {uiText("mcpBundle.tools", { names: preview.tools.join(", ") })}
            </div>
          ) : null}
          {preview.userConfig.map((field) => (
            <Question
              key={field.key}
              mode={mode}
              field={field}
              answer={answers[field.key]}
              disabled={installing}
              onAnswer={(answer) => onAnswer(field.key, answer)}
            />
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Switch
              mode={mode}
              checked={global}
              disabled={installing}
              label={uiText("mcp.add.globalToggle")}
              tone="accent"
              onToggle={() => onGlobalChange(!global)}
            />
            <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>
              {uiText(global ? "mcp.add.allWorkspaces" : "mcp.add.thisWorkspace")}
            </span>
            {preview.installed ? (
              <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                {uiText("mcpBundle.replaces")}
              </span>
            ) : null}
            <span style={{ flex: 1 }} />
            <Button mode={mode} variant="primary" disabled={blocked} onClick={onInstall}>
              {uiText(installing ? "mcpBundle.installing" : "mcpBundle.install")}
            </Button>
          </div>
          {error ? (
            <InlineError mode={mode} size="body">
              {error}
            </InlineError>
          ) : null}
        </div>
      </div>
      <Divider mode={mode} style={{ margin: "0 32px" }} />
    </>
  );
}
