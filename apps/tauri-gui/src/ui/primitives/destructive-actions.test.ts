import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONFIRMED_ACTION_IDS } from "./destructive-actions.js";

interface ContractRow {
  id: string;
  confirm: boolean;
  clients?: string[];
}

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "../..");
const repo = path.resolve(here, "../../../../..");
const rows = (
  JSON.parse(readFileSync(path.join(repo, "contracts/destructive-actions.json"), "utf8")) as {
    actions: ContractRow[];
  }
).actions;
const tauriRows = rows.filter((row) => row.clients === undefined || row.clients.includes("tauri"));

function productSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return productSources(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const sources = productSources(srcRoot).map((file) => ({
  file: path.relative(srcRoot, file),
  text: readFileSync(file, "utf8")
}));

/** Every id a call site passes as `actionId: "…"` (a conditional names each branch). */
function wiredIds(): string[] {
  return sources.flatMap(({ file, text }) =>
    file === "ui/primitives/AlertDialog.tsx"
      ? []
      : [...text.matchAll(/(?:actionId[:=]\s*\{?|destructiveAction\(\s*)([^,\n}]+)/g)].flatMap(
          (match) => [...(match[1] ?? "").matchAll(/"([a-zA-Z.]+)"/g)].map((id) => id[1] ?? "")
        )
  );
}

describe("destructive action contract", () => {
  it("types exactly the confirm rows this client offers", () => {
    expect([...CONFIRMED_ACTION_IDS].sort()).toEqual(
      tauriRows
        .filter((row) => row.confirm)
        .map((row) => row.id)
        .sort()
    );
  });

  it("wires every confirm row through an alert button", () => {
    const wired = new Set(wiredIds());
    const missing = CONFIRMED_ACTION_IDS.filter((id) => !wired.has(id));
    expect(missing).toEqual([]);
  });

  it("passes no id outside the confirm rows (reversible and foreign rows never ask)", () => {
    const allowed = new Set<string>(CONFIRMED_ACTION_IDS);
    expect(wiredIds().filter((id) => !allowed.has(id))).toEqual([]);
  });

  it("names the action on every destructive button", () => {
    const unnamed = sources
      .filter(({ file }) => file !== "ui/primitives/AlertDialog.tsx")
      .filter(({ text }) => {
        const raw = text.match(/role:\s*"destructive"/g)?.length ?? 0;
        const named = text.match(/actionId[:=]|destructiveAction\(/g)?.length ?? 0;
        return raw > named;
      })
      .map(({ file }) => file);
    expect(unnamed).toEqual([]);
  });

  it("keeps no second confirmation mechanism", () => {
    const offenders = sources
      .filter(({ text }) => /use-confirm|useConfirm\b/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});
