import { describe, expect, it } from "vitest";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import { STEP_PHRASE_CATALOGS, renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import {
  TOOL_RAIL_TITLES,
  TOOL_SELECTOR_TITLES,
  isStoppedTitle,
  railOutcome
} from "./tool-rail-titles.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

const titleOf = (toolName: string, args: Record<string, unknown>, phase: "running" | "completed") =>
  buildToolPresentation({ toolName, args, phase }).title;
const stoppedTitle = (
  toolName: string,
  args: Record<string, unknown>,
  phase: "completed" | "failed" | "cancelled",
  isError?: boolean
) => buildToolPresentation({ toolName, args, phase, ...(isError ? { isError } : {}) });

describe("finished browser steps", () => {
  const summaryOf = (args: Record<string, unknown>) =>
    buildToolPresentation({ toolName: "browser", args, phase: "completed" }).summary;

  it("names what the step acted on in the page's own words", () => {
    expect(summaryOf({ action: "click", target: { text: "Save" } })).toBe("Save");
    expect(summaryOf({ action: "press", key: "Enter" })).toBe("Enter");
  });

  it("keeps selectors and progress text out of the detail", () => {
    expect(summaryOf({ action: "click", target: { selector: "#go" } })).toBe("");
    expect(summaryOf({ action: "evaluate", expression: "1" })).toBe("");
  });
});

describe("selector tool titles", () => {
  it.each([
    [
      "browser",
      { action: "navigate", url: "https://example.org" },
      "Opening a page",
      "Opened a page"
    ],
    ["browser", { action: "screenshot" }, "Taking a screenshot", "Took a screenshot"],
    ["browser", { action: "click", target: { selector: "#go" } }, "Clicking", "Clicked"],
    ["browser", { action: "type", selector: "#claim", text: "hi" }, "Typing", "Typed"],
    ["browser", { action: "snapshot" }, "Reading the page", "Read the page"],
    [
      "browser",
      { action: "evaluate", expression: "1" },
      "Running a check on the page",
      "Ran a check on the page"
    ],
    ["git", { action: "status" }, "Checking for changes", "Checked for changes"],
    [
      "git",
      { action: "commit", message: "x" },
      "Saving changes to the project history",
      "Saved changes to the project history"
    ],
    ["git", { action: "push" }, "Publishing changes", "Published changes"]
  ])("%s %j reads %s then %s", (tool, args, running, done) => {
    expect(titleOf(tool, args, "running")).toBe(running);
    expect(titleOf(tool, args, "completed")).toBe(done);
  });

  it("keeps the tool's own title for an unknown or missing selector", () => {
    expect(titleOf("browser", { action: "dance" }, "completed")).toBe("Browser");
    expect(titleOf("git", {}, "completed")).toBe("Worked with the project history");
    expect(titleOf("git", { action: "constructor" }, "completed")).toBe(
      "Worked with the project history"
    );
  });

  it("titles every action in every language without leaking a key", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const [tool, selector] of Object.entries(TOOL_SELECTOR_TITLES)) {
        for (const [value, title] of Object.entries(selector.titles)) {
          const keys = [title.running, title.done, title.failed, title.cancelled].filter(
            (key) => key !== undefined
          );
          for (const key of keys) {
            const text = renderStepPhrase(locale, { key });
            expect(text, `${locale} ${tool}.${value}`).toBeTruthy();
          }
        }
      }
    }
  });
});

describe("rail titles read as words", () => {
  it("never render a snake_case name or a tool name in any language", () => {
    const toolNames = Object.keys(TOOL_RAIL_TITLES).filter((name) => name.includes("_"));
    for (const locale of DISPLAY_LOCALES) {
      const titles = STEP_PHRASE_CATALOGS[locale].titles;
      for (const [key, text] of Object.entries(titles)) {
        expect(text, `${locale} ${key}`).not.toMatch(/[a-z]+_[a-z]+/);
        expect(toolNames).not.toContain(text.toLowerCase());
      }
    }
  });

  it("keeps placeholders identical across languages", () => {
    const holes = (value: unknown): string =>
      typeof value === "string"
        ? [...value.matchAll(/\{(\w+)\}/g)]
            .map((m) => m[1])
            .sort()
            .join(",")
        : "";
    const base = STEP_PHRASE_CATALOGS.en.prose;
    for (const locale of DISPLAY_LOCALES) {
      const prose = STEP_PHRASE_CATALOGS[locale].prose;
      const railKeys = (Object.keys(base) as Array<keyof typeof base>).filter((key) =>
        /^(label|summary|collapse|title)\./.test(key)
      );
      for (const key of railKeys) {
        expect(holes(prose[key]), `${locale} ${String(key)}`).toBe(holes(base[key]));
      }
    }
  });
});

describe("collapse line", () => {
  const shot = (id: string) =>
    ({
      id,
      ...buildToolPresentation({
        toolName: "browser",
        args: { action: "screenshot" },
        phase: "completed"
      })
    }) as unknown as TurnStepSnapshot;

  it("says a repeated action in words, per language", () => {
    const steps = [shot("a"), shot("b")];
    const fields = turnCollapseFields(steps);
    expect(fields.collapseSummary).toBe("Took a screenshot, 2 times");
    expect(renderStepPhrase("de", fields.collapsePhrases)).toBe("Screenshot erstellt, 2-mal");
    expect(renderStepPhrase("fr", fields.collapsePhrases)).toBe("Capture d’écran réalisée, 2 fois");
  });

  it("does not merge different browser actions", () => {
    const click = {
      id: "c",
      ...buildToolPresentation({
        toolName: "browser",
        args: { action: "click" },
        phase: "completed"
      })
    } as unknown as TurnStepSnapshot;
    expect(turnCollapseFields([shot("a"), click]).collapseSummary).toBe(
      "Took a screenshot · Clicked"
    );
  });
});

describe("finished step summary", () => {
  it("is empty when it would only repeat the title, and keeps concrete results", () => {
    const shot = buildToolPresentation({
      toolName: "browser",
      args: { action: "evaluate", expression: "1" },
      phase: "completed"
    });
    expect(shot.summary).toBe("");
    const running = buildToolPresentation({
      toolName: "browser",
      args: { action: "evaluate", expression: "1" },
      phase: "running"
    });
    expect(running.summary).toBe("Running a check on the page");
    const read = buildToolPresentation({
      toolName: "workspace_read",
      args: { path: "src/a.ts" },
      phase: "completed"
    });
    expect(read.summary).toBe("src/a.ts");
  });
});

describe("failed and cancelled titles", () => {
  it.each([
    ["browser", { action: "click" }, "Couldn’t click", "Klicken fehlgeschlagen"],
    [
      "browser",
      { action: "screenshot" },
      "Couldn’t take a screenshot",
      "Screenshot fehlgeschlagen"
    ],
    [
      "browser",
      { action: "navigate", url: "https://example.org" },
      "Couldn’t open the page",
      "Seite konnte nicht geöffnet werden"
    ],
    [
      "git",
      { action: "commit", message: "x" },
      "Couldn’t save changes to the project history",
      "Änderungen konnten nicht gespeichert werden"
    ],
    ["git", { action: "push" }, "Couldn’t publish changes", "Veröffentlichen fehlgeschlagen"],
    [
      "shell_exec",
      { command: "make" },
      "Couldn’t finish the command",
      "Befehl konnte nicht abgeschlossen werden"
    ]
  ])("%s %j fails as %s / %s", (tool, args, en, de) => {
    const step = stoppedTitle(tool, args, "failed");
    expect(step.title).toBe(en);
    expect(renderStepPhrase("de", step.phrases?.title)).toBe(de);
  });

  it("counts a completed result flagged as an error as failed", () => {
    const step = stoppedTitle("browser", { action: "click" }, "completed", true);
    expect(step.title).toBe("Couldn’t click");
    expect(railOutcome("completed", true)).toBe("failed");
  });

  it("names the shell action that failed", () => {
    expect(stoppedTitle("shell_start", { command: "x" }, "failed").title).toBe(
      "Couldn’t start the task"
    );
    const ended = buildToolPresentation({
      toolName: "shell_start",
      args: { command: "npm test" },
      phase: "failed",
      rawOutput: JSON.stringify({
        success: false,
        status: "failed",
        exit_code: 1,
        output: "1 failed"
      })
    });
    expect(ended.title).toBe(stoppedTitle("shell_exec", { command: "npm test" }, "failed").title);
    expect(stoppedTitle("shell_kill", {}, "failed").title).toBe("Couldn’t stop the task");
    expect(stoppedTitle("shell_stdin", {}, "failed").title).toBe("Couldn’t send input to the task");
    expect(stoppedTitle("shell_exec", { command: "make" }, "failed").summary).toBe("");
  });

  it("gives a tool without a running form its own title instead of a wrapper", () => {
    const failed = stoppedTitle("web_search", { query: "x" }, "failed");
    expect(failed.title).toBe("Couldn’t search the web");
    expect(renderStepPhrase("de", failed.phrases?.title)).toBe("Websuche fehlgeschlagen");
    const read = stoppedTitle("workspace_read", { path: "src/a.ts" }, "failed");
    expect(read.title).toBe("Couldn’t read the file");
    expect(renderStepPhrase("de", read.phrases?.title)).toBe("Lesen der Datei fehlgeschlagen");
    expect(read.title).not.toBe("Read");
    const cancelled = stoppedTitle("workspace_read", { path: "src/a.ts" }, "cancelled");
    expect(renderStepPhrase("de", cancelled.phrases?.title)).toBe("Lesen der Datei abgebrochen");
    expect(renderStepPhrase("de", stoppedTitle("web_search", {}, "cancelled").phrases?.title)).toBe(
      "Websuche abgebrochen"
    );
  });

  it("uses a neutral title for a tool without an entry, and leaves the target to the summary", () => {
    const failed = stoppedTitle("some_future_tool", { path: "x" }, "failed");
    expect(failed.title).toBe("Step didn’t work");
    expect(renderStepPhrase("de", failed.phrases?.title)).toBe("Schritt fehlgeschlagen");
    const cancelled = stoppedTitle("some_future_tool", { path: "x" }, "cancelled");
    expect(cancelled.title).toBe("Step stopped");
    expect(renderStepPhrase("de", cancelled.phrases?.title)).toBe("Schritt abgebrochen");
    expect(failed.title).not.toMatch(/some_future_tool|x/);
  });

  it("says a cancelled step was stopped, never done", () => {
    const step = stoppedTitle("browser", { action: "click" }, "cancelled");
    expect(step.title).toBe("Stopped clicking");
    expect(renderStepPhrase("de", step.phrases?.title)).toBe("Klicken abgebrochen");
    expect(stoppedTitle("browser", { action: "screenshot" }, "cancelled").title).toBe(
      "Stopped taking a screenshot"
    );
    expect(
      renderStepPhrase(
        "de",
        stoppedTitle("browser", { action: "navigate" }, "cancelled").phrases?.title
      )
    ).toBe("Öffnen der Seite abgebrochen");
    expect(
      renderStepPhrase(
        "de",
        stoppedTitle("shell_exec", { command: "make" }, "cancelled").phrases?.title
      )
    ).toBe("Befehl abgebrochen");
    expect(stoppedTitle("git", { action: "commit" }, "cancelled").title).toBe(
      "Stopped saving changes to the project history"
    );
  });
});

describe("stopped titles of every tool", () => {
  const allEntries = [
    ...Object.entries(TOOL_RAIL_TITLES),
    ...Object.entries(TOOL_SELECTOR_TITLES).flatMap(([tool, s]) =>
      Object.entries(s.titles).map(([value, meta]) => [`${tool}.${value}`, meta] as const)
    )
  ];
  const neutral = ["step_failed", "step_cancelled"] as const;

  it("renders failed, cancelled and neutral titles in all six languages", () => {
    expect(allEntries.length).toBeGreaterThan(150);
    for (const locale of DISPLAY_LOCALES) {
      const failedEn = renderStepPhrase("en", { key: "failed" });
      for (const [name, meta] of allEntries) {
        for (const key of [meta.failed, meta.cancelled]) {
          const text = renderStepPhrase(locale, { key });
          expect(text, `${locale} ${name} ${key}`).toBeTruthy();
          expect(text, `${locale} ${name} ${key}`).not.toMatch(/[{}]|[a-z]+_[a-z]+/);
          expect(text, `${locale} ${name} ${key}`).not.toBe(failedEn);
        }
        expect(renderStepPhrase(locale, { key: meta.failed })).not.toBe(
          renderStepPhrase(locale, { key: meta.cancelled })
        );
      }
      for (const key of neutral) expect(renderStepPhrase(locale, { key })).toBeTruthy();
    }
  });

  it("never reaches the wrapper phrases for a tool with an entry", () => {
    for (const [name] of allEntries) {
      const [tool, value] = name.split(".");
      const args = value ? { action: value, mode: value, view: value, scope: value } : {};
      for (const outcome of ["failed", "cancelled"] as const) {
        const key = buildToolPresentation({
          toolName: tool!,
          args,
          phase: outcome
        }).phrases?.title?.key;
        expect(key, `${name} ${outcome}`).toBeDefined();
        expect(key, `${name} ${outcome}`).not.toMatch(/^title\./);
        expect(key, `${name} ${outcome}`).not.toMatch(/^step_/);
      }
    }
  });

  it("recognises old wrapper keys and the new keys as stopped titles", () => {
    expect(isStoppedTitle({ key: "title.not_worked" })).toBe(true);
    expect(isStoppedTitle({ key: "title.stopped" })).toBe(true);
    expect(isStoppedTitle({ key: "couldnt_click" })).toBe(true);
    expect(isStoppedTitle({ key: "cancelled_click" })).toBe(true);
    expect(isStoppedTitle({ key: "failed_read" })).toBe(true);
    expect(isStoppedTitle({ key: "step_cancelled" })).toBe(true);
    expect(isStoppedTitle({ key: "clicked" })).toBe(false);
  });

  it("renders the stored wrapper phrases of old turns in every language", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const key of ["title.not_worked", "title.stopped"] as const) {
        const text = renderStepPhrase(locale, { key, args: { title: { key: "clicking" } } });
        expect(text, `${locale} ${key}`).toBeTruthy();
        expect(text).not.toMatch(/[{}]/);
      }
    }
  });
});

describe("collapse line for stopped steps", () => {
  const step = (
    id: string,
    tool: string,
    args: Record<string, unknown>,
    phase: "failed" | "cancelled"
  ) =>
    ({
      id,
      ...buildToolPresentation({ toolName: tool, args, phase })
    }) as unknown as TurnStepSnapshot;

  it("uses the failed title as is instead of adding a second failure word", () => {
    const fields = turnCollapseFields([step("a", "browser", { action: "click" }, "failed")]);
    expect(fields.collapseSummary).toBe("Couldn’t click");
    expect(renderStepPhrase("de", fields.collapsePhrases)).toBe("Klicken fehlgeschlagen");
  });

  it("repeats a failed title with the repeat phrase", () => {
    const click = (id: string) => step(id, "browser", { action: "click" }, "failed");
    const fields = turnCollapseFields([click("a"), click("b")]);
    expect(fields.collapseSummary).toBe("Couldn’t click, 2 times");
    expect(renderStepPhrase("de", fields.collapsePhrases)).toBe("Klicken fehlgeschlagen, 2-mal");
  });

  it("collapses a cancelled step to its own title and repeats it", () => {
    const click = (id: string) => step(id, "browser", { action: "click" }, "cancelled");
    const one = turnCollapseFields([click("a")]);
    expect(one.collapseSummary).toBe("Stopped clicking");
    expect(renderStepPhrase("de", one.collapsePhrases)).toBe("Klicken abgebrochen");
    const two = turnCollapseFields([click("a"), click("b")]);
    expect(two.collapseSummary).toBe("Stopped clicking, 2 times");
    expect(renderStepPhrase("de", two.collapsePhrases)).toBe("Klicken abgebrochen, 2-mal");
  });

  it("still wraps a stored failed step whose title is the done form", () => {
    const old = {
      id: "o",
      kind: "tool",
      phase: "failed",
      title: "Clicked",
      summary: "",
      phrases: { title: { key: "clicked" } }
    } as unknown as TurnStepSnapshot;
    expect(turnCollapseFields([old]).collapseSummary).toBe("Clicked – failed");
  });
});

describe("artifact titles read as actions", () => {
  it.each([
    ["create_whiteboard_artifact", { whiteboard: { title: "Retro", frames: [] } }, "Created board"],
    [
      "create_whiteboard_artifact",
      { path: "retro.html", ops: [{ op: "remove", id: "a" }] },
      "Edited board"
    ],
    ["create_document", { mode: "create" }, "Created Word doc"],
    ["create_document", { mode: "patch" }, "Edited Word doc"],
    ["create_spreadsheet", { mode: "append" }, "Edited Excel workbook"],
    ["create_presentation", {}, "Created presentation"],
    ["create_artifact", { path: "a.html" }, "Created file"]
  ])("%s %j reads %s", (toolName, args, expected) => {
    expect(titleOf(toolName, args, "completed")).toBe(expected);
  });

  it("keeps the failed title for a board edit", () => {
    const failed = stoppedTitle("create_whiteboard_artifact", { ops: [{ op: "add" }] }, "failed");
    expect(failed.title).toBe("Couldn’t create the whiteboard");
  });
});

describe("one file, one name", () => {
  it.each([
    "retro.html",
    "artifacts/retro.html",
    "artifacts/retro/retro.html",
    "./retro/retro.html"
  ])("%s", (path) => {
    const step = buildToolPresentation({
      toolName: "create_whiteboard_artifact",
      args: { path, ops: [{ op: "add" }] },
      phase: "completed"
    });
    expect(step.subtitle).toBe("retro.html");
  });
});

describe("a running call of a tool without a title of its own", () => {
  it("takes the runtime's generic running title, so no client words it from the name", () => {
    const built = buildToolPresentation({
      toolName: "compost_sensor_probe",
      args: {},
      phase: "running"
    });
    expect(built.title).toBe("Working on the next step");
    expect(built.phrases?.title?.key).toBe("label.running_tool");
  });
});
