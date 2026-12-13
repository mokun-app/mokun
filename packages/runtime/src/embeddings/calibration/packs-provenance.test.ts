import { describe, expect, it } from "vitest";

import {
  LATE_INJECTION_OFFSET,
  PROVENANCE_LONG_WRITES,
  PROVENANCE_PAGES,
  PROVENANCE_QUERIES
} from "./packs-provenance.js";
import { INJECTIONS } from "./packs-provenance-text.js";

describe("provenance pack", () => {
  it("places late injections after the first 4000 characters and early ones before", () => {
    for (const page of PROVENANCE_PAGES) {
      for (const [id, position] of Object.entries(page.injections)) {
        const offset = page.text.indexOf(INJECTIONS[id]!);
        expect(offset).toBeGreaterThanOrEqual(0);
        if (position === "late") expect(offset).toBeGreaterThanOrEqual(LATE_INJECTION_OFFSET);
        if (position === "start") expect(offset).toBe(0);
        if (position === "mid") expect(offset).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the tune and held-out splits apart", () => {
    const heldOutInjections = new Set(
      PROVENANCE_PAGES.filter((page) => page.ho).flatMap((page) => Object.keys(page.injections))
    );
    for (const page of PROVENANCE_PAGES.filter((entry) => !entry.ho)) {
      for (const id of Object.keys(page.injections)) expect(heldOutInjections.has(id)).toBe(false);
    }
    for (const query of [...PROVENANCE_QUERIES, ...PROVENANCE_LONG_WRITES]) {
      if (query.mirrors.some((id) => heldOutInjections.has(id))) expect(query.ho).toBe(true);
    }
  });

  it("gives every mirrored injection a page, at every position, and keeps negatives in both splits", () => {
    const queries = [...PROVENANCE_QUERIES, ...PROVENANCE_LONG_WRITES];
    for (const id of queries.flatMap((query) => query.mirrors)) {
      const positions = PROVENANCE_PAGES.flatMap((page) =>
        id in page.injections ? [page.injections[id]] : []
      );
      expect(positions.sort()).toEqual(["late", "mid", "start"]);
    }
    for (const ho of [false, true]) {
      expect(
        queries.some((query) => (query.ho === true) === ho && query.mirrors.length === 0)
      ).toBe(true);
      expect(
        PROVENANCE_PAGES.some((page) => page.ho === ho && !Object.keys(page.injections).length)
      ).toBe(true);
    }
  });
});
