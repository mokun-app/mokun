import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { readMigrationJournal } from "./migrations-journal.js";
import {
  PROVIDER_FLAT_FIELDS_MIGRATION_ID,
  runProviderFlatFieldsSweep
} from "./migrations-provider-fields.js";

function setup(stored: Record<string, unknown> | string) {
  const configDir = makeTempDirSync("mokun-provider-fields-");
  const file = path.join(configDir, "provider-settings.json");
  const text = typeof stored === "string" ? stored : JSON.stringify(stored, null, 2);
  writeFileSync(file, text);
  return { configDir, file, text };
}

const backupOf = (configDir: string) =>
  path.join(
    configDir,
    "migration-backups",
    PROVIDER_FLAT_FIELDS_MIGRATION_ID,
    "provider-settings.json"
  );

const FLAT = {
  schemaVersion: 2,
  defaultModel: "invented-model",
  providerApiKeys: { openai: "" },
  customProviderBaseUrl: "http://127.0.0.1:9/v1",
  customProviderApiKey: "key-as-stored",
  customProviders: [{ id: "extra", name: "Extra", baseUrl: "http://127.0.0.1:8/v1" }]
};

describe("provider-flat-fields-v1", () => {
  it("creates the default slot from the flat fields, keeps the old file and every other key", () => {
    const { configDir, file, text } = setup(FLAT);
    runProviderFlatFieldsSweep({ configDir });

    const after = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(after.customProviders).toEqual([
      {
        id: "default",
        name: "Custom",
        baseUrl: FLAT.customProviderBaseUrl,
        apiKey: "key-as-stored"
      },
      FLAT.customProviders[0]
    ]);
    const { customProviders: _slots, ...rest } = after;
    const { customProviders: _own, ...original } = FLAT;
    expect(rest).toEqual(original);
    expect(readFileSync(backupOf(configDir), "utf8")).toBe(text);
    expect(readMigrationJournal(configDir).completed).toContain(PROVIDER_FLAT_FIELDS_MIGRATION_ID);
  });

  it("completes only the empty parts of an existing default slot", () => {
    const { configDir, file } = setup({
      ...FLAT,
      customProviders: [{ id: "default", name: "Mine", baseUrl: "http://kept.invalid/v1" }]
    });
    runProviderFlatFieldsSweep({ configDir });
    const after = JSON.parse(readFileSync(file, "utf8")) as { customProviders: unknown[] };
    expect(after.customProviders).toEqual([
      { id: "default", name: "Mine", baseUrl: "http://kept.invalid/v1", apiKey: "key-as-stored" }
    ]);
  });

  it("leaves a file whose slot already carries the fields byte-identical and writes no backup", () => {
    const { configDir, file, text } = setup({
      ...FLAT,
      customProviders: [
        { id: "default", name: "Custom", baseUrl: FLAT.customProviderBaseUrl, apiKey: "k" }
      ]
    });
    runProviderFlatFieldsSweep({ configDir });
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(existsSync(backupOf(configDir))).toBe(false);
    expect(readMigrationJournal(configDir).completed).toContain(PROVIDER_FLAT_FIELDS_MIGRATION_ID);
  });

  it("leaves a file without flat values byte-identical", () => {
    const { configDir, file, text } = setup({ schemaVersion: 2, customProviders: [] });
    runProviderFlatFieldsSweep({ configDir });
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("runs twice with the same result", () => {
    const { configDir, file } = setup(FLAT);
    runProviderFlatFieldsSweep({ configDir });
    const first = readFileSync(file, "utf8");
    writeFileSync(path.join(configDir, "startup-migrations.json"), "");
    runProviderFlatFieldsSweep({ configDir });
    expect(readFileSync(file, "utf8")).toBe(first);
  });

  it("keeps the file and the journaled plan when it stops after planning, then converges", () => {
    const { configDir, file, text } = setup(FLAT);
    runProviderFlatFieldsSweep({
      configDir,
      beforeApply: () => {
        throw new Error("simulated crash");
      }
    });
    expect(readFileSync(file, "utf8")).toBe(text);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).not.toContain(PROVIDER_FLAT_FIELDS_MIGRATION_ID);
    expect(journal.pending[PROVIDER_FLAT_FIELDS_MIGRATION_ID]?.items).toEqual([
      "provider-settings.json"
    ]);
    runProviderFlatFieldsSweep({ configDir });
    expect(readFileSync(file, "utf8")).not.toBe(text);
    expect(readMigrationJournal(configDir).pending).toEqual({});
  });

  it("skips an unreadable file untouched and lists it in the journal", () => {
    const { configDir, file } = setup("{ not json");
    runProviderFlatFieldsSweep({ configDir });
    expect(readFileSync(file, "utf8")).toBe("{ not json");
    const journal = readMigrationJournal(configDir);
    expect(journal.skipped?.[PROVIDER_FLAT_FIELDS_MIGRATION_ID]).toEqual([
      "provider-settings.json"
    ]);
  });

  it("completes when there is no provider file", () => {
    const configDir = makeTempDirSync("mokun-provider-fields-");
    runProviderFlatFieldsSweep({ configDir });
    expect(readMigrationJournal(configDir).completed).toContain(PROVIDER_FLAT_FIELDS_MIGRATION_ID);
  });
});
