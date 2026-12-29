/** The fetched models as a filterable checklist; checked ones get enabled. */

import type { JSX } from "react";
import { useState } from "react";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { modelLabel } from "./model-label.js";
import { uiText } from "../../i18n/ui-text.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { TextField } from "../../ui/primitives/TextField.js";

export function ModelChecklist({
  mode,
  models,
  checked,
  onChange
}: {
  mode: ThemeMode;
  models: readonly string[];
  checked: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLocaleLowerCase();
  const shown = needle
    ? models.filter((model) => model.toLocaleLowerCase().includes(needle))
    : models;
  const toggle = (model: string): void => {
    const next = new Set(checked);
    if (next.has(model)) next.delete(model);
    else next.add(model);
    onChange(next);
  };
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
        {uiText("onboarding.model.modal.modelsTitle")}
      </span>
      {models.length > 8 ? (
        <TextField
          size="large"
          mode={mode}
          aria-label={uiText("onboarding.model.modal.filter")}
          placeholder={uiText("onboarding.model.modal.filter")}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      ) : null}
      <div
        role="group"
        aria-label={uiText("onboarding.model.modal.modelsTitle")}
        style={{
          borderRadius: radii.control,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
        }}
      >
        <ScrollArea style={{ maxHeight: 240 }}>
          {shown.map((model) => (
            <label
              key={model}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 12px",
                ...sizeStyle("bodySmall"),
                color: palette.ink,
                cursor: "default"
              }}
            >
              <input
                type="checkbox"
                className="cx-checkbox"
                checked={checked.has(model)}
                onChange={() => toggle(model)}
              />
              <span
                style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={model}
              >
                {modelLabel(model)}
              </span>
            </label>
          ))}
        </ScrollArea>
      </div>
    </section>
  );
}
