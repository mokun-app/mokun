/** A running step reads as ongoing: its title differs from the finished one in every language. */
import { describe, expect, it } from "vitest";

import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { TOOL_RAIL_TITLES, TOOL_SELECTOR_TITLES, type ToolRailTitle } from "./tool-rail-titles.js";

const ENTRIES: [string, ToolRailTitle][] = [
  ...Object.entries(TOOL_RAIL_TITLES),
  ...Object.entries(TOOL_SELECTOR_TITLES).flatMap(([tool, selector]) =>
    Object.entries(selector.titles).map(([value, title]): [string, ToolRailTitle] => [
      `${tool}.${value}`,
      title
    ])
  )
];

const render = (locale: (typeof DISPLAY_LOCALES)[number], key: StepTitleKey) =>
  renderStepPhrase(locale, { key })?.trim();

describe("running step titles", () => {
  it.each(ENTRIES)("%s has a running and a finished title in every language", (_name, title) => {
    for (const locale of DISPLAY_LOCALES) {
      const running = render(locale, title.running);
      const done = render(locale, title.done);
      expect(running, `${locale} ${title.running}`).toBeTruthy();
      expect(done, `${locale} ${title.done}`).toBeTruthy();
      expect(running, `${locale} ${title.running}`).not.toBe(done);
    }
  });

  it.each([
    ["shell_task", {}],
    ["edit_document", {}],
    ["workspace_read", {}],
    ["create_document", { mode: "append" }]
  ])("%s is titled differently while it runs", (toolName, args) => {
    const title = (phase: "running" | "completed") =>
      buildToolPresentation({ toolName, args, phase }).title;
    expect(title("running")).not.toBe(title("completed"));
  });
});
