/**
 * The settings menu. Labels, choices and conditions are the desktop's own definitions; what only
 * makes sense in a window is left out, and what only a terminal has comes first.
 */

import { answerLanguageOptions } from "../../../tauri-gui/src/features/personalization/answer-languages.js";
import { ANSWER_LENGTHS, ANSWER_TONES } from "../../../tauri-gui/src/domain/personalization.js";
import {
  anyConditionHolds,
  coerceFieldValue,
  conditionsHold,
  formatStepperValue,
  isSettingsField,
  SETTINGS_SCHEMA,
  type SettingsControl,
  type SettingsDerivedChoice,
  type SettingsField,
  type SettingsItem,
  type SettingsOption
} from "../../../tauri-gui/src/features/settings/settings-schema.js";
import {
  ON_DEVICE_MODELS_SCHEMA,
  TERSE_ANSWERS_FIELD
} from "../../../tauri-gui/src/features/settings/settings-shared-fields.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import type { App } from "../app.js";
import { original } from "../runtime/sanitize.js";
import type { ListItem } from "../ui/panel.js";
import { changeSettings } from "./settings-write.js";
import { terminalRows } from "./settings-terminal.js";
import { isRecord, str } from "./values.js";

type Stored = Record<string, unknown>;

/** Heading of what the folder decides for itself. */
const PROJECT = "Project";

/** Cards about the desktop's own panes. */
const WINDOW_CARDS: ReadonlySet<string> = new Set(["browser-pane"]);
/** Settings of the desktop's own panes. */
const WINDOW_FIELDS: ReadonlySet<string> = new Set(["designEverywhere"]);

const HOST_FACTS = {
  platform:
    process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
  sharedChatSpace: false
};

const choices = (group: "length" | "tone", values: readonly string[]): SettingsOption[] =>
  values.map((value) => ({ value, label: uiText(`personalization.${group}.${value}` as never) }));

/** The desktop draws these as cards of their own rather than from the schema. */
function answerStyle(stored: Stored): SettingsField[] {
  const language = str(stored.answerLanguage, "auto");
  return [
    {
      key: "answerLength",
      label: uiText("personalization.length.label"),
      control: { kind: "segmented", options: choices("length", ANSWER_LENGTHS) }
    },
    {
      key: "answerTone",
      label: uiText("personalization.tone.label"),
      control: { kind: "segmented", options: choices("tone", ANSWER_TONES) }
    },
    {
      key: "answerStructure",
      label: uiText("personalization.structure.label"),
      control: { kind: "toggleCard", detail: uiText("personalization.structure.detail") }
    },
    {
      key: "answerEmoji",
      label: uiText("personalization.emoji.label"),
      control: { kind: "toggle" }
    },
    {
      key: "answerLanguage",
      label: uiText("personalization.language.label"),
      control: { kind: "menu", options: answerLanguageOptions(language) }
    },
    TERSE_ANSWERS_FIELD,
    ...(["preferredName", "aboutUser"] as const).map((key) => ({
      key,
      label: uiText(`personalization.${key}.label`),
      control: { kind: "text", placeholder: "" } as const
    })),
    {
      key: "responseInstructions",
      label: uiText("personalization.instructions.label"),
      control: { kind: "text", placeholder: "" }
    }
  ];
}

interface Row {
  section: string;
  field: SettingsField | SettingsDerivedChoice;
}

function rowsOf(section: string, items: readonly SettingsItem[]): Row[] {
  return items.flatMap((item): Row[] => {
    if (item.type === "cardGrid") return rowsOf(section, item.items);
    if (item.type === "derived") return [{ section, field: item }];
    return isSettingsField(item) && !WINDOW_FIELDS.has(item.key) ? [{ section, field: item }] : [];
  });
}

/** Every setting this client offers, in the desktop's order, for what is stored now. */
export function settingRows(stored: Stored): Row[] {
  const schema = [...SETTINGS_SCHEMA, ON_DEVICE_MODELS_SCHEMA].flatMap((category) =>
    category.cards.flatMap((card): Row[] => {
      if ("slot" in card) return [];
      if ("bare" in card) return rowsOf(PROJECT, card.items);
      return WINDOW_CARDS.has(card.id) ? [] : rowsOf(card.title, card.items);
    })
  );
  const style = rowsOf(uiText("personalization.styleCard"), answerStyle(stored));
  const shown = [...style, ...schema].filter(
    ({ field }) => field.type === "derived" || conditionsHold(field.visibleWhen, stored, HOST_FACTS)
  );
  const ofProject = (row: Row) => row.section === PROJECT;
  return [...shown.filter((row) => !ofProject(row)), ...shown.filter(ofProject)];
}

function optionsOf(control: SettingsControl): SettingsOption[] {
  if ("options" in control) return [...control.options];
  if (control.kind !== "stepper") return [];
  const { min, max, step = 1, unit } = control;
  return Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, at) => {
    const value = min + at * step;
    return { value: String(value), label: formatStepperValue(value, unit) };
  });
}

const on = (value: boolean): string => uiText(value ? "settings.common.on" : "settings.common.off");

/** What the row shows at its right edge. */
function shownValue({ control, key }: SettingsField, stored: Stored): string {
  const value = stored[key];
  if (control.kind === "toggle" || control.kind === "toggleCard") return on(value === true);
  if (control.kind === "secret") return value ? "set" : "not set";
  if (control.kind === "text") return str(value).split("\n")[0] || "not set";
  if (control.kind === "stepper")
    return formatStepperValue(Number(value ?? control.min), control.unit);
  return control.options.find((option) => option.value === value)?.label ?? str(value, "not set");
}

function detailOf(field: SettingsField): string {
  const { control, help, info } = field;
  if (control.kind === "toggleCard") return control.detail;
  return help ?? info?.sections.map((part) => `${part.title}: ${part.body}`).join("\n") ?? "";
}

type Page = readonly [label: string, command: string];
const MODEL_PAGES: readonly Page[] = [
  ["Model", "model"],
  ["Thinking", "effort"],
  ["Providers and keys", "connect"]
];
const PROJECT_PAGES: readonly Page[] = [
  ["Permission rules", "permissions"],
  ["Memory", "memory"],
  ["Skills", "skills"],
  ["MCP servers", "mcp"],
  ["Hooks", "hooks"]
];
/** Texts with paragraphs, which a one-line box would flatten. */
const LONG_TEXTS: ReadonlySet<string> = new Set(["aboutUser", "responseInstructions"]);

class SettingsMenu {
  private stored: Stored = {};
  private menu: { options: { items: ListItem[] } } | null = null;

  constructor(
    private readonly app: App,
    private readonly runCommand: (name: string) => void
  ) {}

  async open(): Promise<void> {
    await this.load();
    const { panel } = this.app.list({
      title: "Settings",
      items: this.items(),
      columns: true,
      enter: "change"
    });
    this.menu = panel;
  }

  private async load(): Promise<void> {
    const settings = await this.app.call("getSettings");
    this.stored = isRecord(settings) ? settings : {};
    if (this.menu) this.menu.options.items = this.items();
  }

  private items(): ListItem[] {
    const redraw = () => void (this.menu && (this.menu.options.items = this.items()));
    return [
      ...terminalRows(this.app, redraw),
      ...this.links("Models", MODEL_PAGES),
      ...settingRows(this.stored).map(({ section, field }) =>
        field.type === "derived" ? this.derived(section, field) : this.field(section, field)
      ),
      ...this.links(PROJECT, PROJECT_PAGES)
    ];
  }

  /** Pages of their own, reachable from here so that nobody has to know their command. */
  private links(section: string, pages: readonly Page[]): ListItem[] {
    return pages.map(([label, name]) => ({
      section,
      label,
      hint: `/${name}`,
      run: () => {
        this.app.closeAll();
        this.runCommand(name);
      }
    }));
  }

  private save(change: (current: Stored) => Stored): void {
    this.app.attempt(async () => {
      await changeSettings(this.app, change);
      await this.load();
    });
  }

  private pick(
    label: string,
    options: SettingsOption[],
    now: string,
    choose: (value: string) => void
  ) {
    const { close, panel } = this.app.list({
      title: label,
      enter: "choose",
      items: options.map((option) => ({
        label: option.label,
        hint: option.value === now ? "in use" : "",
        run: () => {
          close();
          choose(option.value);
        }
      }))
    });
    panel.select(options.findIndex((option) => option.value === now));
  }

  private derived(section: string, field: SettingsDerivedChoice): ListItem {
    const now = field.read(this.stored);
    const { options } = field.control;
    const detail = field.detailFor?.(now);
    return {
      section,
      label: field.label,
      hint: options.find((option) => option.value === now)?.label ?? now,
      ...(detail ? { detail } : {}),
      run: () =>
        this.pick(field.label, [...options], now, (value) =>
          this.save((current) => ({ ...current, ...field.write(current, value) }))
        )
    };
  }

  private field(section: string, field: SettingsField): ListItem {
    const locked =
      (field.disabledWhen !== undefined &&
        conditionsHold(field.disabledWhen, this.stored, HOST_FACTS)) ||
      anyConditionHolds(field.disabledWhenAny, this.stored, HOST_FACTS);
    return {
      section,
      label: field.label,
      hint: shownValue(field, this.stored),
      detail: detailOf(field),
      run: () =>
        locked ? this.app.say(`“${field.label}” follows another setting now`) : this.change(field)
    };
  }

  private change(field: SettingsField): void {
    const { control, key, label } = field;
    const store = (value: unknown) =>
      this.save((current) => ({ ...current, [key]: coerceFieldValue(field, value) }));
    if (control.kind === "toggle" || control.kind === "toggleCard") {
      return store(this.stored[key] !== true);
    }
    if (control.kind === "text" || control.kind === "secret") {
      const secret = control.kind === "secret";
      if (LONG_TEXTS.has(key)) {
        const text = str(original(this.stored)[key]);
        return this.app.compose(label, text, (next) =>
          changeSettings(this.app, (current) => ({ ...current, [key]: next }))
        );
      }
      const initial = secret ? "" : str(original(this.stored)[key]);
      return this.app.ask(label, [control.placeholder ?? ""].filter(Boolean), store, {
        secret,
        initial
      });
    }
    this.pick(label, optionsOf(control), String(this.stored[key]), (value) =>
      store(control.kind === "stepper" ? Number(value) : value)
    );
  }
}

export function openSettings(app: App, runCommand: (name: string) => void): Promise<void> {
  return new SettingsMenu(app, runCommand).open();
}
