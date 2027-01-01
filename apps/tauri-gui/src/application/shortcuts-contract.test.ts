import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { UI_CATALOGS } from "../i18n/catalogs/index.js";
import { KEYBOARD_SHORTCUT_DEFAULTS } from "../features/settings/KeyboardSettings.js";
import {
  APP_SHORTCUTS,
  buildAppMenu,
  type AppCommand,
  type AppMenuState,
  type ShortcutSpec
} from "./app-menu-model.js";

interface ContractShortcut {
  id: keyof typeof APP_SHORTCUTS;
  title: string;
  menuTitle: string;
  menuTitleOn?: string;
  key: string;
  offMac?: string;
  menu: "app" | "file" | "view" | "chat";
  order: number;
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const contract = JSON.parse(readFileSync(path.join(repo, "contracts/shortcuts.json"), "utf8")) as {
  shortcuts: ContractShortcut[];
  help: Array<{ id: string; menuTitle: string }>;
};

const COMMAND_OF: Record<ContractShortcut["id"], AppCommand | undefined> = {
  settings: "settings",
  newChat: "new-chat",
  newIncognitoChat: "new-incognito-chat",
  openFolder: "open-folder",
  quickOpen: "quick-open",
  increaseTextSize: "increase-text-size",
  decreaseTextSize: "decrease-text-size",
  resetTextSize: "default-text-size",
  designFit: "fit",
  toggleTerminal: "toggle-terminal",
  toggleChanges: "toggle-changes",
  toggleSidebar: "toggle-sidebar",
  toggleInspector: "toggle-inspector",
  goToChat: "go-to-chat",
  showCode: "show-code",
  showChat: "show-chat",
  showDesign: "show-design",
  searchEverything: "search-everything",
  focusComposer: "focus-composer",
  chooseModel: "choose-model",
  findInThread: "find-in-thread",
  findInChats: "find-in-chats",
  stopGeneration: "stop-generation",
  // Not contract shortcuts: present only so the record stays total over APP_SHORTCUTS.
  closeWindow: undefined,
  undo: undefined,
  redo: undefined,
  cut: undefined,
  copy: undefined,
  paste: undefined,
  selectAll: undefined,
  designModeEdit: undefined,
  designModeComment: undefined,
  designModeOperate: undefined
};

/** "mod+shift+f" — modifiers in the contract's order, then the key. */
function neutral(spec: Pick<ShortcutSpec, "key" | "mods">): string {
  const order = ["mod", "ctrl", "alt", "shift"] as const;
  return [...order.filter((mod) => spec.mods.includes(mod)), spec.key.toLowerCase()].join("+");
}

const state: AppMenuState = {
  platform: "linux",
  connected: true,
  incognitoAvailable: true,
  hasExportableMessages: true,
  generating: true,
  terminalVisible: false,
  inspectorAvailable: true,
  canvasOpen: true,
  canvasExpanded: false,
  activeFileRevealable: true,
  updatesAvailable: false,
  updateReadyVersion: null
};

describe("shortcut catalog (contracts/shortcuts.json)", () => {
  it("lists the contract's shortcuts in the settings pane", () => {
    expect(KEYBOARD_SHORTCUT_DEFAULTS.map((row) => row.id).sort()).toEqual(
      contract.shortcuts.map((entry) => entry.id).sort()
    );
  });

  it.each(contract.shortcuts)("$id has the contract's key and title", (entry) => {
    const spec = APP_SHORTCUTS[entry.id] as ShortcutSpec;
    expect(neutral(spec)).toBe(entry.key);
    expect(spec.offMac ? neutral(spec.offMac) : undefined).toBe(entry.offMac);
    const row = KEYBOARD_SHORTCUT_DEFAULTS.find((candidate) => candidate.id === entry.id);
    expect(row?.title).toBe(entry.title);
  });

  it("puts every shortcut in the contract's menu and order", () => {
    const menu = buildAppMenu(state);
    for (const section of ["file", "view", "chat"] as const) {
      // The in-window menu folds the Mac application menu (Settings…) into File.
      const expected = contract.shortcuts
        .filter((entry) => (entry.menu === "app" ? "file" : entry.menu) === section)
        .sort((a, b) => (a.menu === b.menu ? a.order - b.order : a.menu === "app" ? 1 : -1));
      const items = menu
        .find((candidate) => candidate.id === section)!
        .entries.flatMap((entry) => (entry.kind === "item" ? [entry] : []));
      const listed = items.filter((item) =>
        expected.some((entry) => COMMAND_OF[entry.id] === item.command)
      );
      expect(listed.map((item) => item.command)).toEqual(
        expected
          .filter((entry) => entry.menu !== "app")
          .map((entry) => COMMAND_OF[entry.id])
          .concat(expected.filter((entry) => entry.menu === "app").map((e) => COMMAND_OF[e.id]))
          .filter((command) => items.some((item) => item.command === command))
      );
      for (const entry of expected) {
        const item = items.find((candidate) => candidate.command === COMMAND_OF[entry.id]);
        expect(item, entry.id).toBeDefined();
        expect(item?.label, entry.id).toBe(entry.menuTitle);
      }
    }
  });

  it("names the terminal item by its state", () => {
    const entry = contract.shortcuts.find((candidate) => candidate.id === "toggleTerminal")!;
    const view = buildAppMenu({ ...state, terminalVisible: true }).find((s) => s.id === "view")!;
    const item = view.entries.find((e) => e.kind === "item" && e.command === "toggle-terminal");
    expect(item?.kind === "item" ? item.label : undefined).toBe(entry.menuTitleOn);
  });

  it("orders the Help menu as the contract does", () => {
    const help = buildAppMenu(state).find((section) => section.id === "help")!;
    const items = help.entries.flatMap((entry) => (entry.kind === "item" ? [entry] : []));
    expect(items.slice(0, contract.help.length).map((item) => item.label)).toEqual(
      contract.help.map((entry) => entry.menuTitle)
    );
  });

  it("translates every shortcut title and menu title in every locale", () => {
    for (const [locale, catalog] of Object.entries(UI_CATALOGS)) {
      const nav = (catalog as { nav: { shortcuts: { actions: Record<string, string> } } }).nav;
      for (const entry of contract.shortcuts) {
        expect(nav.shortcuts.actions[entry.id], `${locale} ${entry.id}`).toBeTruthy();
      }
    }
  });
});
