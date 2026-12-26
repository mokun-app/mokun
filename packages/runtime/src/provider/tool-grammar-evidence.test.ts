import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  configureWireSupportEvidenceStore,
  recordArgumentOrderEvidence,
  recordFreeArgumentOrder,
  toolGrammarRung
} from "./tool-grammar-evidence.js";
import { resetWireSupportEvidence } from "./wire-support-evidence.js";
import { servingCapabilityIdentityKey } from "../models/request-context-identity.js";

afterEach(() => {
  resetWireSupportEvidence();
  vi.restoreAllMocks();
});

describe("order-enforced tool grammar", () => {
  const LOCAL = { provider: "lmstudio", endpointUrl: "http://127.0.0.1:1234/v1" };
  const mute = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

  it("drops strict first and takes the text rung on the next evidence", () => {
    mute();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
  });

  it("goes straight to the text rung where Mokun sends no strict", () => {
    mute();
    expect(recordArgumentOrderEvidence("model-a", LOCAL, false)).toBe("text");
  });

  it("never climbs again once an unforced call wrote keys out of order", () => {
    mute();
    recordFreeArgumentOrder("model-a", LOCAL);
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    recordFreeArgumentOrder("model-a", LOCAL);
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("free");
  });

  it("reads an unconfigured provider as the gateway's openai-compatible", () => {
    mute();
    const endpointUrl = LOCAL.endpointUrl;
    recordArgumentOrderEvidence("model-a", { provider: "openai-compatible", endpointUrl }, true);
    expect(toolGrammarRung("model-a", { endpointUrl })).toBe("unforced");
  });

  it("survives a restart for the same serving identity only", () => {
    mute();
    const dir = makeTempDirSync();
    configureWireSupportEvidenceStore(dir);
    recordArgumentOrderEvidence("model-a", LOCAL, true);

    resetWireSupportEvidence();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();

    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    expect(
      toolGrammarRung("model-b", { provider: "lmstudio", endpointUrl: "http://127.0.0.1:9/v1" })
    ).toBeUndefined();
  });

  it("reads a version-1 list of ordered identities as unforced and rewrites it", () => {
    mute();
    const dir = makeTempDirSync();
    const file = path.join(dir, "wire-support-evidence.json");
    const key = (modelId: string) => servingCapabilityIdentityKey(modelId, LOCAL);
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, data: [key("model-a")] }));
    configureWireSupportEvidenceStore(dir);

    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-a", LOCAL, true)).toBe("text");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      schemaVersion: 2,
      data: { [key("model-a")]: "text" }
    });
  });

  it("starts a model the endpoint has not seen from the stack's verdict", () => {
    mute();
    const dir = makeTempDirSync();
    configureWireSupportEvidenceStore(dir);
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    recordFreeArgumentOrder("model-a", { ...LOCAL, instanceFingerprint: "i1" });
    recordFreeArgumentOrder("model-a", LOCAL);

    const fresh = { ...LOCAL, templateFingerprint: "t2", instanceFingerprint: "i2" };
    expect(toolGrammarRung("model-b", LOCAL)).toBe("free");
    expect(toolGrammarRung("model-a", fresh)).toBe("free");
    // Another endpoint, another provider and an endpoint-less identity share nothing.
    expect(
      toolGrammarRung("model-b", { provider: "lmstudio", endpointUrl: "http://127.0.0.1:9/v1" })
    ).toBeUndefined();
    expect(
      toolGrammarRung("model-b", { provider: "ollama", endpointUrl: LOCAL.endpointUrl })
    ).toBeUndefined();
    expect(toolGrammarRung("model-b", { provider: "lmstudio" })).toBeUndefined();

    resetWireSupportEvidence();
    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-c", LOCAL)).toBe("free");
  });

  it("lets the text rung teach a stranger only to drop strict", () => {
    mute();
    recordArgumentOrderEvidence("model-a", LOCAL, false);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("text");
    expect(toolGrammarRung("model-b", LOCAL)).toBe("unforced");
    expect(recordArgumentOrderEvidence("model-b", LOCAL, true)).toBe("text");
  });

  it("derives the stack verdict from a store written before it existed", () => {
    mute();
    const dir = makeTempDirSync();
    const key = (modelId: string, instanceFingerprint: string) =>
      servingCapabilityIdentityKey(modelId, { ...LOCAL, instanceFingerprint });
    writeFileSync(
      path.join(dir, "wire-support-evidence.json"),
      JSON.stringify({
        schemaVersion: 2,
        data: { [key("model-a", "i1")]: "free", [key("model-b", "i2")]: "unforced" }
      })
    );
    configureWireSupportEvidenceStore(dir);
    expect(toolGrammarRung("model-c", LOCAL)).toBe("free");
  });

  it("stays process-local without a directory", () => {
    mute();
    recordArgumentOrderEvidence("model-a", LOCAL, true);
    expect(toolGrammarRung("model-a", LOCAL)).toBe("unforced");
    resetWireSupportEvidence();
    expect(toolGrammarRung("model-a", LOCAL)).toBeUndefined();
  });
});
