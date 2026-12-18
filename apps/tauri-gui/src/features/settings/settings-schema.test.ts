import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  applySettingsField,
  coerceFieldValue,
  conditionsHold,
  findSettingsSchema,
  formatStepperValue,
  schemaFields,
  SEARCH_ENGINE_CHOICE,
  SETTINGS_SCHEMA,
  type SettingsField
} from "./settings-schema.js";
import { CUSTOMIZE_PANES } from "../../application/shell-modal.js";
import {
  availableSettingsCategories,
  SETTINGS_NAV,
  settingsCategoryMatches
} from "./settings-categories.js";
import { API_KEY_FIELDS } from "../../domain/provider-credentials.js";
import { resolveClientCapabilities } from "../../domain/capabilities.js";

const toggle: SettingsField = { key: "x", label: "X", control: { kind: "toggle" } };
const stepper: SettingsField = {
  key: "n",
  label: "N",
  control: { kind: "stepper", min: 1, max: 5 }
};

describe("settings-schema", () => {
  it("coerces control values", () => {
    expect(coerceFieldValue(toggle, true)).toBe(true);
    expect(coerceFieldValue(toggle, "yes")).toBe(false);
    expect(coerceFieldValue(stepper, 3)).toBe(3);
    expect(coerceFieldValue(stepper, 99)).toBe(5);
    expect(coerceFieldValue(stepper, -4)).toBe(1);
    expect(coerceFieldValue(stepper, "nope")).toBe(1);
  });

  it("applies a field change without mutating the input", () => {
    const before = { x: false, keep: 1 };
    const after = applySettingsField(before, toggle, true);
    expect(after).toEqual({ x: true, keep: 1 });
    expect(before.x).toBe(false);
  });

  it("formats Swift stepper units", () => {
    expect(formatStepperValue(131_072, "k")).toBe("128k");
    expect(formatStepperValue(120_000, "seconds")).toBe("120s");
    expect(formatStepperValue(15, "percent")).toBe("15%");
    expect(formatStepperValue(5, "mb")).toBe("5 MB");
  });

  it("evaluates visibility conditions", () => {
    expect(conditionsHold([{ key: "a", truthy: true }], { a: 1 })).toBe(true);
    expect(conditionsHold([{ key: "a", truthy: false }], { a: 1 })).toBe(false);
    expect(
      conditionsHold(
        [
          { key: "b", equals: "brave" },
          { key: "e", truthy: false }
        ],
        { b: "brave", e: false }
      )
    ).toBe(true);
    expect(conditionsHold(undefined, {})).toBe(true);
    // Host facts are not settings keys: a same-named settings value is ignored.
    const shared = [{ key: "sharedChatSpace", source: "host" as const, truthy: true }];
    expect(conditionsHold(shared, { sharedChatSpace: true }, { sharedChatSpace: false })).toBe(
      false
    );
    expect(conditionsHold(shared, {}, { sharedChatSpace: true })).toBe(true);
  });

  it("only schedules registered panes and routes secrets through the secret kind", () => {
    const ids = new Set<string>([
      ...SETTINGS_NAV.map((entry) => entry.id),
      ...Object.keys(CUSTOMIZE_PANES)
    ]);
    for (const category of SETTINGS_SCHEMA) {
      expect(ids.has(category.id)).toBe(true);
      for (const item of schemaFields(category)) {
        const secret = (API_KEY_FIELDS as readonly string[]).includes(item.key);
        expect(secret ? item.control.kind === "secret" : item.control.kind !== "secret").toBe(true);
      }
    }
    expect(findSettingsSchema("advanced")?.cards[0]).toMatchObject({ title: "Context" });
    expect(findSettingsSchema("context")).toBeNull();
    expect(findSettingsSchema("privacy")).toBeNull();
    expect(findSettingsSchema("missing")).toBeNull();
  });

  it("maps the one search-engine choice onto its three stored keys", () => {
    expect(SEARCH_ENGINE_CHOICE.read({ donsetchSearch: true, exaEnabled: true })).toBe("builtin");
    expect(SEARCH_ENGINE_CHOICE.read({ exaEnabled: true, searchBackend: "brave" })).toBe("exa");
    expect(SEARCH_ENGINE_CHOICE.read({ searchBackend: "brave" })).toBe("brave");
    expect(SEARCH_ENGINE_CHOICE.write({}, "searxng")).toEqual({
      donsetchSearch: false,
      exaEnabled: false,
      searchBackend: "searxng"
    });
    expect(SEARCH_ENGINE_CHOICE.write({}, "exa")).toEqual({
      donsetchSearch: false,
      exaEnabled: true
    });
  });
});

describe("shell sandbox toggles per platform", () => {
  const security = findSettingsSchema("security");
  const shown = (key: string, platform: string) =>
    schemaFields(security!)
      .filter((field) => field.key === key && conditionsHold(field.visibleWhen, {}, { platform }))
      .map((field) => (field.control.kind === "toggleCard" ? field.control.detail : ""));

  it("states only what the OS sandbox does about the network", () => {
    const [mac, ...extraMac] = shown("shellSandboxFullNetwork", "macos");
    const [linux, ...extraLinux] = shown("shellSandboxFullNetwork", "linux");
    const [windows, ...extraWindows] = shown("shellSandboxFullNetwork", "windows");
    expect([extraMac, extraLinux, extraWindows]).toEqual([[], [], []]);
    expect(mac).toContain("npm, pip and cargo installs already work");
    expect(mac).toContain("(localhost) stay reachable");
    expect(linux).toContain("npm, pip and cargo installs already work");
    expect(linux).toContain("not reachable from the sandbox");
    // Windows is the WFP fence with no proxy: installs are not allowlisted there.
    expect(windows).not.toContain("already work");
    expect(windows).toContain("no registry allowlist");
  });

  it("offers the Docker opt-in where it does something, with its own scope", () => {
    expect(shown("shellSandboxDockerAccess", "macos")).toEqual([
      expect.stringContaining("Docker daemon")
    ]);
    expect(shown("shellSandboxDockerAccess", "linux")).toEqual([
      expect.stringContaining("rootless Docker daemon")
    ]);
    expect(shown("shellSandboxDockerAccess", "windows")).toEqual([]);
  });
});

describe("where the moved settings live", () => {
  const keys = (id: string): string[] =>
    schemaFields(findSettingsSchema(id)!).map((field) => field.key);

  it("keeps notifications, login and welcome on General", () => {
    expect(keys("general")).toEqual(["notificationLevel"]);
    expect(keys("chats")).not.toContain("notificationLevel");
    const slots = findSettingsSchema("general")!.cards.flatMap((entry) =>
      "slot" in entry
        ? [entry.slot]
        : "items" in entry
          ? entry.items.flatMap((item) => (item.type === "slot" ? [item.id] : []))
          : []
    );
    expect(slots).toEqual(["language", "autostart", "welcome"]);
  });

  it("opens Advanced with Context and keeps only compact tool data under Save tokens", () => {
    const cards = findSettingsSchema("advanced")!.cards.map((entry) =>
      "id" in entry ? entry.id : "slot" in entry ? `slot:${entry.slot}` : entry.bare
    );
    expect(cards).toEqual([
      "context",
      "connection",
      "save-tokens",
      "slot:projectIndex",
      "slot:developers",
      "slot:about",
      "slot:reset"
    ]);
    expect(keys("advanced")).toEqual(
      expect.arrayContaining(["maxContextTokens", "toonOutput", "toonDelimiter"])
    );
    expect(keys("advanced")).not.toContain("cavemanLevel");
    expect(keys("advanced")).not.toContain("semanticMemoryEnabled");
  });

  it("puts the maps lookup and bundled browser on Web & browser", () => {
    const ids = findSettingsSchema("webSearch")!.cards.map((entry) =>
      "id" in entry ? entry.id : ""
    );
    expect(ids).toEqual(["web-search", "reading-pages", "browser-pane", "maps"]);
  });
});

describe("settings-categories", () => {
  it("matches the Swift category order", () => {
    expect(SETTINGS_NAV.map((entry) => entry.label)).toEqual([
      "General",
      "Providers",
      "Personalization",
      "Appearance",
      "Chats & attachments",
      "Skills",
      "Connectors",
      "Active tools",
      "Memory & search",
      "Web & browser",
      "Shell & security",
      "Voice",
      "Language servers",
      "Import data",
      "Backup",
      "iOS Companion",
      "Keyboard",
      "Advanced"
    ]);
  });

  it("lists the same ids in the same order as the Swift SettingsCategory enum", () => {
    const swift = readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../packages/swift-gui/Mokun/Views/SettingsCategories.swift",
          import.meta.url
        )
      ),
      "utf8"
    );
    const body = /enum SettingsCategory[^{]*\{([\s\S]*?)var id:/.exec(swift)?.[1] ?? "";
    const swiftIds = [...body.matchAll(/^\s*case (\w+)\s*$/gm)].map((match) => match[1]);
    expect(swiftIds.length).toBeGreaterThan(5);
    expect(SETTINGS_NAV.map((entry) => entry.id)).toEqual(swiftIds);
  });

  it("shows Voice where dictation or read-aloud exists and hides it where neither does", () => {
    const linux = availableSettingsCategories(resolveClientCapabilities("linux"));
    const mac = availableSettingsCategories(resolveClientCapabilities("macos"));
    expect(linux.some((entry) => entry.id === "voice")).toBe(true);
    expect(linux.some((entry) => entry.id === "companion")).toBe(true);
    expect(mac.some((entry) => entry.id === "voice")).toBe(true);
    const none = availableSettingsCategories({
      dictation: { available: false },
      readAloud: { available: false }
    });
    expect(none.some((entry) => entry.id === "voice")).toBe(false);
  });

  it("searches titles and Swift search terms", () => {
    const advanced = SETTINGS_NAV.find((entry) => entry.id === "advanced")!;
    expect(settingsCategoryMatches(advanced, "toon")).toBe(true);
    expect(settingsCategoryMatches(advanced, "ADV")).toBe(true);
    expect(settingsCategoryMatches(advanced, "context window")).toBe(true);
    expect(settingsCategoryMatches(advanced, "zip")).toBe(false);
    expect(settingsCategoryMatches(advanced, "caveman")).toBe(false);
    const backup = SETTINGS_NAV.find((entry) => entry.id === "backup")!;
    expect(settingsCategoryMatches(backup, "restore")).toBe(true);
    expect(settingsCategoryMatches(backup, "settings file")).toBe(true);
    const general = SETTINGS_NAV.find((entry) => entry.id === "general")!;
    expect(settingsCategoryMatches(general, "login")).toBe(true);
  });
});
