/**
 * No client catalog repeats a sentence of the runtime's display catalog
 * (`l10n-runtime-copies.mjs`); the runtime sends its own text in the client's
 * language. A new copy fails: show the runtime's text instead. A copy that is
 * gone fails until its allowlist row is removed.
 */

import { describe, expect, it } from "vitest";
import * as segmentation from "../../packages/runtime/src/utils/text-segmentation.ts";
import {
  compareWithAllowlist,
  findCopies,
  readAllowlist,
  repositoryEntries
} from "./l10n-runtime-copies.mjs";

const describeRow = (c) => `${c.surface} ${c.language}: ${JSON.stringify(c.text)}`;

describe("runtime sentences in client catalogs", () => {
  const entries = repositoryEntries();
  const copies = findCopies(entries, segmentation);
  const result = compareWithAllowlist(copies, readAllowlist());

  it("reads the runtime catalog and every client surface", () => {
    expect([...new Set(entries.map((e) => e.surface))].sort()).toEqual([
      "android",
      "companion",
      "extension",
      "kit",
      "mac",
      "runtime",
      "share",
      "tauri"
    ]);
  });

  it("are not written a second time", () => {
    expect(result.added.map((c) => `${describeRow(c)} (${c.where})`)).toEqual([]);
  });

  it("leave no stale allowlist row", () => {
    expect(result.stale.map(describeRow)).toEqual([]);
  });

  it("give every allowlist row a reason", () => {
    for (const row of readAllowlist()) expect(row.reason, row.text).toBeTruthy();
  });
});

describe("the copy comparison", () => {
  const sentence = "The provider could not finish this request.";
  const entry = (surface, text, language = "en") => ({
    language,
    surface,
    where: "fixture",
    text
  });
  const compare = (client, allowlist = [], runtime = [entry("runtime", sentence)]) =>
    compareWithAllowlist(findCopies([...runtime, ...client], segmentation), allowlist);
  const row = { language: "en", text: sentence, surfaces: ["mac"], reason: "fixture" };

  it("fails a new copy, also with other whitespace or composition", () => {
    expect(compare([entry("mac", sentence)]).added).toHaveLength(1);
    expect(compare([entry("tauri", `  ${sentence.replace(" ", "\n ")} `)]).added).toHaveLength(1);
    const composed = "La requête a été refusée par le service.";
    expect(
      compare(
        [entry("mac", composed.normalize("NFD"), "fr")],
        [],
        [entry("runtime", composed, "fr")]
      ).added
    ).toHaveLength(1);
  });

  it("counts a sentence of a script without spaces", () => {
    const text = "随附模型条款";
    expect(
      compare([entry("android", text, "zh-Hans")], [], [entry("runtime", text, "zh-Hans")]).added
    ).toHaveLength(1);
  });

  it("leaves common words and short labels alone", () => {
    for (const text of ["Cancel", "Search failed", "デザインシステム"]) {
      expect(compare([entry("mac", text)], [], [entry("runtime", text)]).added, text).toEqual([]);
    }
  });

  it("compares within one language only", () => {
    expect(compare([entry("mac", sentence, "de")]).added).toEqual([]);
  });

  it("passes an allowlisted copy, on the listed surface only", () => {
    expect(compare([entry("mac", sentence)], [row])).toEqual({ added: [], stale: [] });
    expect(compare([entry("mac", sentence), entry("kit", sentence)], [row]).added).toMatchObject([
      { surface: "kit" }
    ]);
  });

  it("fails a stale allowlist row", () => {
    expect(compare([], [row]).stale).toEqual([{ surface: "mac", language: "en", text: sentence }]);
    expect(compare([entry("mac", sentence)], [row], []).stale).toHaveLength(1);
  });
});
