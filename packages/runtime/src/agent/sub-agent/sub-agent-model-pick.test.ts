import { describe, expect, it } from "vitest";
import { resolveSubAgentModelPick, type SubAgentModelChoice } from "./sub-agent-model-pick.js";

const choice = (
  provider: string,
  model: string,
  facts: Partial<SubAgentModelChoice> = {}
): SubAgentModelChoice => ({ provider, providerLabel: provider, model, ...facts });

const catalog: SubAgentModelChoice[] = [
  choice("cloudco", "nimbus-large", { hosting: "hosted", contextTokens: 200_000 }),
  choice("cloudco", "nimbus-mini", { hosting: "hosted", displayName: "Nimbus Mini" }),
  choice("otherco", "vega-pro", { hosting: "hosted" }),
  choice("lab", "acme/quark-8b", { hosting: "local", loaded: true, contextTokens: 32_768 }),
  choice("lab", "acme/boson-30b", { hosting: "local", loaded: false }),
  choice("lab", "unknown-state", { hosting: "local" })
];

const base = { catalog, userTexts: [] as string[] };
const hostedMain = { provider: "cloudco", model: "nimbus-large" };
const localMain = { provider: "lab", model: "acme/quark-8b" };

describe("resolveSubAgentModelPick", () => {
  it("runs on the chat's model when nothing is asked", () => {
    expect(resolveSubAgentModelPick({ ...base, main: hostedMain })).toEqual({ pick: hostedMain });
    expect(
      resolveSubAgentModelPick({
        ...base,
        main: hostedMain,
        requested: "nimbus-large",
        catalog: []
      })
    ).toEqual({ pick: hostedMain });
  });

  describe("hosted main model", () => {
    it("allows a hosted model of the same provider unasked", () => {
      expect(
        resolveSubAgentModelPick({ ...base, main: hostedMain, requested: "nimbus-mini" })
      ).toEqual({ pick: { provider: "cloudco", providerLabel: "cloudco", model: "nimbus-mini" } });
    });

    it("refuses another provider unless the user named it", () => {
      const refused = resolveSubAgentModelPick({
        ...base,
        main: hostedMain,
        requested: "vega-pro"
      });
      expect(refused).toEqual({ error: expect.stringContaining("did not ask for it") });
      expect(JSON.stringify(refused)).not.toMatch(/blocked/i);
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          requested: "vega-pro",
          userTexts: ["Please let VEGA-PRO review this."]
        })
      ).toEqual({ pick: { provider: "otherco", providerLabel: "otherco", model: "vega-pro" } });
    });

    it("refuses a local model that is not known to be loaded, unless named", () => {
      for (const requested of ["acme/boson-30b", "unknown-state"]) {
        expect(resolveSubAgentModelPick({ ...base, main: hostedMain, requested })).toHaveProperty(
          "error"
        );
      }
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          requested: "acme/boson-30b",
          userTexts: ["use boson-30b for the grunt work"]
        })
      ).toEqual({ pick: { provider: "lab", providerLabel: "lab", model: "acme/boson-30b" } });
    });
  });

  describe("local main model", () => {
    it("allows a model of the same server that is already loaded", () => {
      const withLoaded = [
        ...catalog,
        choice("lab", "acme/gluon-3b", { hosting: "local", loaded: true })
      ];
      expect(
        resolveSubAgentModelPick({
          main: localMain,
          catalog: withLoaded,
          userTexts: [],
          requested: "acme/gluon-3b"
        })
      ).toEqual({ pick: { provider: "lab", providerLabel: "lab", model: "acme/gluon-3b" } });
    });

    it("refuses an unloaded sibling (it would swap the chat's model out) and any hosted provider", () => {
      expect(
        resolveSubAgentModelPick({ ...base, main: localMain, requested: "acme/boson-30b" })
      ).toHaveProperty("error");
      expect(
        resolveSubAgentModelPick({ ...base, main: localMain, requested: "nimbus-mini" })
      ).toHaveProperty("error");
    });
  });

  describe("the user naming a model", () => {
    const ask = (text: string) =>
      resolveSubAgentModelPick({
        ...base,
        main: hostedMain,
        requested: "acme/boson-30b",
        userTexts: [text]
      });

    it("accepts the id, the last path segment and the display name, in any case", () => {
      expect(ask("run acme/boson-30b on it")).toHaveProperty("pick");
      expect(ask("(Boson-30B), please")).toHaveProperty("pick");
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: localMain,
          requested: "nimbus-mini",
          userTexts: ["try nimbus MINI"]
        })
      ).toHaveProperty("pick");
    });

    it("does not count a name inside a longer word", () => {
      expect(ask("the reboson-30bx report")).toHaveProperty("error");
      expect(ask("boson-30b2")).toHaveProperty("error");
      expect(ask("ärboson-30b")).toHaveProperty("error");
    });

    it("ignores names too short to be an identifier", () => {
      const tiny = [choice("otherco", "ab", { hosting: "hosted" })];
      expect(
        resolveSubAgentModelPick({
          main: hostedMain,
          catalog: tiny,
          requested: "ab",
          userTexts: ["ab"]
        })
      ).toHaveProperty("error");
    });
  });

  it("prefers the chat's provider when several list the same id", () => {
    const twin = [
      choice("otherco", "shared-1", { hosting: "hosted" }),
      choice("cloudco", "shared-1", { hosting: "hosted" })
    ];
    expect(
      resolveSubAgentModelPick({
        main: hostedMain,
        catalog: twin,
        userTexts: [],
        requested: "shared-1"
      })
    ).toEqual({ pick: { provider: "cloudco", providerLabel: "cloudco", model: "shared-1" } });
  });

  describe("an id listed under several providers", () => {
    const twin = [
      choice("cloudco", "shared-1", { hosting: "hosted" }),
      { ...choice("otherco", "shared-1", { hosting: "hosted" }), providerLabel: "Other Co" }
    ];
    const ask = (requestedProvider: string | undefined, userTexts: string[]) =>
      resolveSubAgentModelPick({
        main: hostedMain,
        catalog: twin,
        userTexts,
        requested: "shared-1",
        requestedProvider
      });

    it("takes the other provider's listing only when the user named model and provider", () => {
      expect(ask("Other Co", ["use shared-1 please"])).toHaveProperty("error");
      expect(ask("otherco", ["use shared-1 via Other Co"])).toEqual({
        pick: { provider: "otherco", providerLabel: "Other Co", model: "shared-1" }
      });
    });

    it("stays on the chat's provider when no provider is passed, whatever the user wrote", () => {
      expect(ask(undefined, ["use shared-1 via Other Co"])).toEqual({
        pick: { provider: "cloudco", providerLabel: "cloudco", model: "shared-1" }
      });
    });

    it("lets the chat's own provider listing through without naming", () => {
      expect(ask("CLOUDCO", [])).toEqual({
        pick: { provider: "cloudco", providerLabel: "cloudco", model: "shared-1" }
      });
    });

    it("names the providers that list the id when the asked one does not", () => {
      expect(ask("thirdco", [])).toEqual({
        error: expect.stringContaining("listed under: cloudco, Other Co")
      });
    });
  });

  it("does not take the chat's model from another provider's listing without naming", () => {
    const twinMain = [
      choice("cloudco", "nimbus-large", { hosting: "hosted" }),
      choice("otherco", "nimbus-large", { hosting: "hosted" })
    ];
    const asked = resolveSubAgentModelPick({
      main: hostedMain,
      catalog: twinMain,
      userTexts: ["try nimbus-large"],
      requested: "nimbus-large",
      requestedProvider: "otherco"
    });
    expect(asked).toHaveProperty("error");
  });

  it("lists the catalog when the id is unknown", () => {
    const result = resolveSubAgentModelPick({ ...base, main: hostedMain, requested: "nope" });
    expect(result).toEqual({ error: expect.stringContaining("nimbus-mini") });
  });

  describe("project agent model", () => {
    it("is the user's own choice: used without naming, when its provider is in the catalog", () => {
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          definitionModel: { provider: "otherco", id: "vega-pro" }
        })
      ).toEqual({ pick: { provider: "otherco", providerLabel: "otherco", model: "vega-pro" } });
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          definitionModel: { provider: "lab", id: "acme/quark-8b" }
        })
      ).toEqual({
        pick: {
          provider: "lab",
          providerLabel: "lab",
          model: "acme/quark-8b",
          contextTokens: 32_768
        }
      });
    });

    it("errors when its provider is not in the catalog", () => {
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          definitionModel: { provider: "gone", id: "x-1" }
        })
      ).toHaveProperty("error");
    });

    it("yields to an explicit request, which follows the rules", () => {
      expect(
        resolveSubAgentModelPick({
          ...base,
          main: hostedMain,
          definitionModel: { provider: "otherco", id: "vega-pro" },
          requested: "nimbus-mini"
        })
      ).toEqual({ pick: { provider: "cloudco", providerLabel: "cloudco", model: "nimbus-mini" } });
    });
  });
});
