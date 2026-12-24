import { existsSync } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EngineClient } from "./engine-client.js";
import { ModelInUseError } from "./engine-client.js";
import { EngineHome } from "./engine-home.js";
import { SavedStates } from "./saved-states.js";
import type { EngineState } from "./engine-types.js";
import { ggufBytes } from "./gguf-test-support.js";
import { HubAccount, type HubSignIn } from "./hub-account.js";
import { LocalEngine } from "./local-engine.js";
import { LocalLibrary, type LocalLibraryDeps } from "./local-library.js";
import type { MemoryLine } from "./memory-plan.js";
import { installedModels } from "./model-store.js";
import type { ModelDownload } from "./download-notes.js";
import type { DownloadState } from "./model-downloads.js";

const REPO = "acme/Finch-4B-GGUF";
const Q4 = `${REPO}:Q4_K_M`;
const GB = 1024 ** 3;
const HEADER = { "general.architecture": "llama", "llama.context_length": 131_072 };

/** An engine host that does what it is told and says so. */
class FakeClient {
  readonly home = new EngineHome(path.join(dir, "engine"));
  current: EngineState = { phase: "off" };
  list: DownloadState[] = [];
  started: ModelDownload[] = [];
  readonly unload = vi.fn(async () => undefined);
  readonly unloaded = vi.fn(async (_model: string) => undefined);
  readonly watchDownloads = vi.fn(async (_dir: string) => undefined);
  readonly join = vi.fn(async () => null);
  private tellState: (state: EngineState) => void = () => undefined;
  private tellDownloads: (downloads: DownloadState[]) => void = () => undefined;
  state = () => this.current;
  downloads = () => this.list;
  isConnected = () => false;
  onState(listener: (state: EngineState) => void) {
    this.tellState = listener;
  }
  onDownloads(listener: (downloads: DownloadState[]) => void) {
    this.tellDownloads = listener;
  }
  async startDownload(_dir: string, download: ModelDownload) {
    this.started.push(download);
  }
  setState(state: EngineState) {
    this.current = state;
    this.tellState(state);
  }
  setDownloads(downloads: DownloadState[]) {
    this.list = downloads;
    this.tellDownloads(downloads);
  }
}

let dir: string;
let client: FakeClient;
const offer = vi.fn(async (_id: string) => undefined);
const save = vi.fn<LocalLibraryDeps["save"]>(async () => undefined);
const withdraw = vi.fn(async (_id: string) => undefined);
const onChange = vi.fn();
const LINE: MemoryLine = {
  shortTokens: 4_096,
  short: { modelMiB: 3_000, contextMiB: 100, computeMiB: 200 },
  longTokens: 131_072,
  long: { modelMiB: 3_000, contextMiB: 3_200, computeMiB: 200 },
  tableMiB: 0,
  readMiB: 3_000
};

const put = async (file: string, bytes: Uint8Array | string = ggufBytes(HEADER)) => {
  const full = path.join(dir, REPO, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return full;
};

const file = (name: string, size: number) => ({ path: name, size, sha256: "ab".repeat(32) });
const repository = vi.fn(async () => ({
  repo: REPO,
  commit: "c0ffee",
  gated: false,
  files: [
    file("Finch-4B-Q4_K_M.gguf", 3 * GB),
    file("Finch-4B-Q8_0.gguf", 6 * GB),
    file("mmproj-F16.gguf", GB)
  ]
}));

const opens = vi.fn(async () => true);
const measure = vi.fn(async () => null);
let signedIn: HubSignIn | undefined;
const account = () =>
  new HubAccount({
    store: {
      canKeep: () => true,
      read: async () => signedIn,
      write: async (next) => void (signedIn = next),
      remove: async () => void (signedIn = undefined)
    },
    fetch: async () => new Response()
  });

function library(over: Partial<LocalLibraryDeps> = {}): LocalLibrary {
  const memory = async () => ({ totalMiB: 16_384, budgetMiB: 12_000, devices: [] });
  const engine = new LocalEngine({
    client: client as unknown as EngineClient,
    program: () => "/engine/llama-server",
    memory: memory as never,
    models: (_settings, repo) => installedModels([{ kind: "own", dir }], repo),
    line: async () => LINE
  });
  return new LocalLibrary({
    settings: () => ({ modelsDir: dir }),
    offer,
    withdraw,
    save,
    onChange,
    account: account(),
    engine,
    machine: memory as never,
    surroundings: async (devices) => ({ platform: "linux", arch: "x64", devices }),
    hub: {
      search: vi.fn(async () => []),
      picks: vi.fn(async () => []),
      repository: repository as never,
      opens,
      measure
    },
    ...over
  });
}

const running = (id: string): DownloadState => ({ id, phase: "running", bytes: 1, totalBytes: 9 });

beforeEach(async () => {
  dir = await makeTempDir("local-library-");
  client = new FakeClient();
  signedIn = undefined;
  vi.clearAllMocks();
});

describe("LocalLibrary", () => {
  it("names a quicker engine until the user puts it away", async () => {
    const nvidia = { name: "NVIDIA GeForce RTX 3080", computeCapability: 8.6 };
    const surroundings: LocalLibraryDeps["surroundings"] = async (devices) => ({
      platform: "linux",
      arch: "x64",
      devices,
      nvidia
    });
    const shown = await library({ surroundings }).view();
    expect(shown.faster).toMatchObject({ card: nvidia.name, engines: [{ id: "ninfer" }] });
    const settings = () => ({ modelsDir: dir, hiddenEngines: ["ninfer"] });
    expect((await library({ surroundings, settings }).view()).faster).toBeUndefined();
  });

  it("lists the installed models with what they need here", async () => {
    await put("Finch-4B-Q4_K_M.gguf");
    await put("mmproj-F16.gguf");
    const view = await library().view();
    expect(view).toMatchObject({
      available: true,
      computer: { totalMiB: 16_384, budgetMiB: 12_000 },
      folders: [
        { standard: true, downloads: false, models: 0 },
        { path: dir, standard: false, downloads: true, connected: true, models: 1 }
      ],
      models: [{ id: Q4, quant: "Q4_K_M", images: true, source: "own" }]
    });
    expect(view.folders[1]!.freeBytes).toBeGreaterThan(0);
    expect(view.models[0]!.memory.modelMiB).toBeGreaterThan(0);
  });

  it("says so when the chosen folder's drive is not connected", async () => {
    const gone = path.join(dir, "gone");
    const { folders } = await library({ settings: () => ({ modelsDir: gone }) }).view();
    expect(folders[1]).toMatchObject({ path: gone, connected: false, freeBytes: 0 });
  });

  it("takes a folder of the user's, but not one with everything in it", async () => {
    await library().useFolder(`${dir}/`, "search");
    expect(save.mock.calls[0]![0](undefined)).toEqual({ moreModelDirs: [dir] });
    await expect(library().useFolder(os.homedir(), "search")).rejects.toMatchObject({
      code: "too-wide"
    });
    await expect(library().useFolder("models", "downloads")).rejects.toThrow("whole path");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("works out a model with choices without saving them", async () => {
    await put("Finch-4B-Q4_K_M.gguf");
    await put("mmproj-F16.gguf");
    const setup = await library().setup(Q4, { contextTokens: 32_768, idleMinutes: 0 });
    expect(setup).toMatchObject({
      choices: { contextTokens: 32_768, idleMinutes: 0 },
      contextTokens: 32_768,
      trainedTokens: 131_072,
      automatic: { contextTokens: 131_072, idleMinutes: 30, tableOnDisk: false },
      images: true,
      need: { fit: "fits", budgetMiB: 12_000, longestTokens: 131_072 }
    });
    expect(setup.wordTable).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });

  it("works out another version of the model from its size", async () => {
    await put("Finch-4B-Q4_K_M.gguf");
    const { size } = await stat(path.join(dir, REPO, "Finch-4B-Q4_K_M.gguf"));
    const own = await library().setup(Q4, {});
    const twice = await library().setup(Q4, {}, 2 * size);
    expect(twice.need!.modelMiB).toBe(2 * own.need!.modelMiB);
    expect(twice.need!.conversationMiB).toBe(own.need!.conversationMiB);
  });

  it("starts customizing from what is saved, and knows only installed models", async () => {
    await put("Finch-4B-Q4_K_M.gguf");
    const models = { [Q4]: { contextTokens: 16_384 } };
    const saved = library({ settings: () => ({ modelsDir: dir, models }) });
    expect((await saved.setup(Q4)).choices).toEqual({ contextTokens: 16_384 });
    expect((await saved.setup(Q4, {})).contextTokens).toBe(131_072);
    await expect(saved.setup(`${REPO}:Q8_0`)).rejects.toMatchObject({ code: "not-found" });
  });

  it("saves choices, but no start option that is not allowed", async () => {
    await library().customize(Q4, { cacheBits: 8, startOptions: "--threads 8" });
    expect(save.mock.calls[0]![0]({ modelsDir: dir })).toEqual({
      modelsDir: dir,
      models: { [Q4]: { cacheBits: 8, startOptions: "--threads 8" } }
    });
    await expect(library().customize(Q4, { startOptions: "--tools all" })).rejects.toMatchObject({
      code: "refused"
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("says whether the user's own engine is there", async () => {
    const engineFile = path.join(dir, "llama-server");
    const own = library({ settings: () => ({ modelsDir: dir, engineFile }) });
    expect((await own.view()).engine).toEqual({ path: engineFile, found: false });
    await writeFile(engineFile, "");
    expect((await own.view()).engine).toEqual({ path: engineFile, found: true });
    expect((await library().view()).engine).toBeUndefined();
  });

  it("downloads a version with the file that lets it see, that one first", async () => {
    expect(await library().download(REPO, "Q8_0")).toBe(`${REPO}:Q8_0`);
    expect(client.started).toMatchObject([{ id: `${REPO}:Q8_0`, repo: REPO, commit: "c0ffee" }]);
    expect(client.started[0]!.files.map((entry) => entry.path)).toEqual([
      "mmproj-F16.gguf",
      "Finch-4B-Q8_0.gguf"
    ]);
  });

  it("marks the versions that differ noticeably", async () => {
    const { versions } = await library().repository(REPO, { measure: false });
    expect(versions.map(({ version, main }) => [version, main])).toEqual([
      ["Q4_K_M", true],
      ["Q8_0", true]
    ]);
  });

  it("leads the picks with the model that was also judged by its speed", async () => {
    const pick = (name: string) => ({
      repo: `packer/${name}-GGUF`,
      baseModel: `acme/${name}`,
      downloads: 1,
      likes: 0,
      gated: false,
      images: false
    });
    const picks = vi.fn(async () => [pick("Heron-28B"), pick("Finch-35B-A3B"), pick("Wren-9B")]);
    const engine = new LocalEngine({ client: client as unknown as EngineClient });
    vi.spyOn(engine.suggestions, "look").mockReturnValue();
    const known = vi.spyOn(engine.suggestions, "known").mockReturnValue({ phase: "looking" });
    const shown = library({ engine, hub: { picks } as never });
    const names = async () => (await shown.search("")).map(({ repo }) => repo.split("/")[1]);
    expect(await names()).toEqual(["Heron-28B-GGUF", "Finch-35B-A3B-GGUF", "Wren-9B-GGUF"]);
    const best = { model: { repo: "acme/Finch-35B-A3B" } } as never;
    known.mockReturnValue({ phase: "ready", complete: true, best });
    expect(await names()).toEqual(["Finch-35B-A3B-GGUF", "Heron-28B-GGUF", "Wren-9B-GGUF"]);
  });

  it("refuses a version the repository does not have", async () => {
    await expect(library().download(REPO, "Q2_K")).rejects.toMatchObject({ code: "not-found" });
    expect(client.started).toEqual([]);
  });

  describe("a model whose publisher wants to be asked", () => {
    const files = [file("Finch-4B-Q8_0.gguf", 6 * GB)];
    const asks = () =>
      repository.mockResolvedValueOnce({ repo: REPO, commit: "c0ffee", gated: true, files });

    it("stays closed until the user has access", async () => {
      opens.mockResolvedValue(false);
      asks();
      expect(await library().repository(REPO, { measure: true })).toMatchObject({ gated: true });
      expect(measure).not.toHaveBeenCalled();
      asks();
      await expect(library().download(REPO, "Q8_0")).rejects.toMatchObject({ code: "gated" });
      expect(client.started).toEqual([]);
    });

    it("then is like any other, fetched with the sign-in", async () => {
      opens.mockResolvedValue(true);
      asks();
      expect(await library().repository(REPO, { measure: true })).toMatchObject({ gated: false });
      expect(measure).toHaveBeenCalledWith(REPO, "c0ffee", expect.anything(), {
        fetch: expect.any(Function)
      });
      asks();
      await library().download(REPO, "Q8_0");
      expect(client.started).toMatchObject([{ id: `${REPO}:Q8_0`, gated: true }]);
    });
  });

  it("shows who is signed in at the hub, and tells when that changes", async () => {
    signedIn = { name: "alice", accessToken: "token-0" };
    const shown = library();
    await shown.account.load();
    expect(onChange).toHaveBeenCalled();
    expect(shown.status()!.account).toEqual({ state: "signed-in", name: "alice" });
    await shown.account.signOut();
    expect(shown.status()!.account).toEqual({ state: "signed-out" });
  });

  it("offers a model that arrived, not one whose download was cancelled", async () => {
    library();
    const cancelled = `${REPO}:Q8_0`;
    client.setDownloads([running(Q4), running(cancelled)]);
    client.setDownloads([running(Q4)]);
    await put("Finch-4B-Q4_K_M.gguf");
    client.setDownloads([]);
    await vi.waitFor(() => expect(offer).toHaveBeenCalled());
    expect(offer.mock.calls).toEqual([[Q4]]);
  });

  it("tells about downloads, the loaded model and its memory", async () => {
    await put("Finch-4B-Q4_K_M.gguf");
    const shown = library();
    expect(shown.status()).toEqual({
      phase: "off",
      downloads: [],
      account: { state: "signed-out" }
    });
    client.setDownloads([running(`${REPO}:Q8_0`)]);
    expect(shown.status()!.downloads).toMatchObject([{ quant: "Q8_0", phase: "running" }]);
    client.setState({ phase: "ready", model: Q4 });
    await vi.waitFor(() => expect(shown.status()!.usedMiB).toBeGreaterThan(0));
    expect(shown.status()).toMatchObject({ phase: "ready", model: Q4 });
    expect(shown.status()).toBe(shown.status());
    client.setState({ phase: "failed", model: Q4, failure: { code: "damaged-file", detail: "" } });
    expect(shown.status()!.failureText).toContain("damaged");
    expect(shown.status()).not.toHaveProperty("hasLog");
    const detail = "error loading model: /models/finch.gguf";
    client.setState({ phase: "failed", model: Q4, failure: { code: "unknown", detail } });
    expect(shown.status()!.hasLog).toBe(true);
    expect(JSON.stringify(shown.status())).not.toContain("finch.gguf");
    expect(shown.log()).toBe(detail);
    client.setState({ phase: "loading", model: Q4 });
    expect(shown.status()).not.toHaveProperty("loadingText");
    client.setState({ phase: "loading", model: Q4, littleMemory: true });
    expect(shown.status()!.loadingText).toContain("little memory");
  });

  it("offers nothing where the engine does not start", async () => {
    const engine = new LocalEngine({
      client: client as unknown as EngineClient,
      program: () => "/engine/llama-server",
      runs: async () => false
    });
    expect(await engine.checked("darwin")).toBe(true);
    expect(await engine.checked("linux")).toBe(false);
    expect(library({ engine }).status()).toBeUndefined();
  });

  it("deletes a model but keeps the side file another version needs", async () => {
    const q4 = await put("Finch-4B-Q4_K_M.gguf");
    const q8 = await put("Finch-4B-Q8_0.gguf");
    const eyes = await put("mmproj-F16.gguf");
    const states = new SavedStates(client.home.statesDir);
    const saved = [q4, q8].map((modelFile) => states.chat("s1", { modelFile, made: "engine 1" }));
    for (const name of saved) await writeFile(path.join(states.prepare(), name), "state");
    const shown = library();
    client.unloaded.mockRejectedValueOnce(new ModelInUseError(Q4));
    await expect(shown.remove(Q4)).rejects.toMatchObject({ code: "in-use" });
    expect(existsSync(q4)).toBe(true);
    await shown.remove(Q4);
    expect([q4, q8, eyes].map((entry) => existsSync(entry))).toEqual([false, true, true]);
    expect(withdraw).toHaveBeenCalledWith(Q4);
    expect(saved.map((name) => states.has(name))).toEqual([false, true]);
    expect((await shown.view()).savedBytes).toBe("state".length);
    shown.clearSaved();
    expect(states.bytes()).toBe(0);
    await shown.remove(`${REPO}:Q8_0`);
    expect(existsSync(path.join(dir, "acme"))).toBe(false);
    expect(existsSync(dir)).toBe(true);
  });
});
