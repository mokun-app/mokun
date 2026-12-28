/**
 * One journey world: a scripted provider, a real `mokun gui run` runtime on a
 * throw-away HOME (so the user's Mokun data is never touched), and a browser
 * page that runs the SPA through the HTTP+WS transport against it.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { startStubProvider, type StubProvider, type StubScript } from "./stub-provider.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../../..");
const CLI_BIN = path.join(REPO_ROOT, "packages/host/dist/bin.js");

export interface WorldOptions {
  script: StubScript;
  models?: string[];
  /** Vite dev server origin serving the SPA (from the global setup). */
  spaOrigin: string;
  /** Extra app settings merged over the defaults. */
  settings?: Record<string, unknown>;
  guiMode?: "chat" | "code";
  /** Chat window that remembers a Code folder (the user opened one before). */
  rememberedCodeFolder?: boolean;
}

export interface World {
  page: Page;
  /** Console errors and uncaught page errors, for diagnosing a failed journey. */
  pageErrors: string[];
  stub: StubProvider;
  home: string;
  workspace: string;
  port: number;
  token: string;
  /** Call a runtime IPC action over the wire (for read-back assertions). */
  action(method: string, params?: Record<string, unknown>): Promise<unknown>;
  stop(): Promise<void>;
}

async function startRuntime(
  home: string,
  workspace: string,
  guiMode: string
): Promise<{ child: ChildProcess; port: number; token: string; stderr: () => string }> {
  const logDir = path.join(home, "logs");
  mkdirSync(logDir, { recursive: true });
  const child = spawn(
    process.execPath,
    [CLI_BIN, "gui", "run", "--workspace", workspace, "--port", "0"],
    {
      cwd: REPO_ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: home,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        USER: process.env.USER ?? "",
        MOKUN_INERT: "1",
        MOKUN_WS_QUERY_TOKEN: "1",
        MOKUN_GUI_MODE: guiMode,
        MOKUN_EMBEDDING_DEVICE: "cpu",
        // An empty model folder: no journey searches by meaning, and a download would outlive the world.
        MOKUN_EMBEDDING_MODEL_DIR: path.join(home, "no-model"),
        MOKUN_PARENT_PID: String(process.pid),
        MOKUN_LOG_DIR: logDir
      },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true
    }
  );
  let err = "";
  child.stderr?.on("data", (d: Buffer) => (err += d.toString("utf8")));
  const ready = await new Promise<{ port: number; token: string }>((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(
      () => reject(new Error(`runtime printed no ready line\n${err}`)),
      60_000
    );
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const nl = buffer.indexOf("\n");
      if (nl < 0) return;
      try {
        const line = JSON.parse(buffer.slice(0, nl)) as { port: number; token: string };
        clearTimeout(timer);
        resolve(line);
      } catch {
        // keep reading until the ready line is complete JSON
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`runtime exited early (code ${code})\n${err}`));
    });
  });
  return { child, ...ready, stderr: () => err };
}

export async function startWorld(options: WorldOptions): Promise<World> {
  const stub = await startStubProvider(options.script, options.models);
  const home = mkdtempSync(path.join(os.tmpdir(), "mokun-journey-"));
  const guiMode = options.guiMode ?? "chat";
  const configDir = path.join(home, "Library", "Application Support", "mokun");
  mkdirSync(configDir, { recursive: true });
  // Chat runs in the app-owned Chat Workspace; Code runs in a user folder.
  const workspace =
    guiMode === "chat" ? path.join(configDir, "Chat Workspace") : path.join(home, "project");
  mkdirSync(workspace, { recursive: true });
  const codeFolder = path.join(home, "my-code-project");
  if (options.rememberedCodeFolder) {
    mkdirSync(codeFolder, { recursive: true });
    writeFileSync(path.join(codeFolder, "README.md"), "# my code project\n");
  }
  const models = options.models ?? ["stub-model"];
  writeFileSync(
    path.join(configDir, "provider-settings.json"),
    JSON.stringify({
      provider: "custom",
      providerUrl: stub.baseUrl,
      customProviders: [{ id: "default", name: "Custom", baseUrl: stub.baseUrl }],
      defaultModel: models[0],
      enabledModels: models.map((model) => ({ provider: "custom", model })),
      ...options.settings
    })
  );
  const runtime = await startRuntime(home, workspace, guiMode);
  const action: World["action"] = async (method, params = {}) => {
    const res = await fetch(`http://127.0.0.1:${runtime.port}/api/action`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mokun-token": runtime.token },
      body: JSON.stringify({ id: `journey-${method}-${Math.random()}`, method, params })
    });
    const body = (await res.json()) as { result?: unknown; error?: { message: string } };
    if (body.error) throw new Error(`${method}: ${body.error.message}`);
    return body.result;
  };
  // This runtime reports no system keyring; unanswered, the question about it covers the shell.
  await action("setLocalKeySecretConsent", { localKey: false });
  const browser: Browser = await chromium.launch({ args: ["--disable-web-security"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  const seed = {
    surface: guiMode,
    workspace: {
      root: workspace,
      name: guiMode === "chat" ? "Mokun Chat" : "project",
      chat: guiMode === "chat"
    },
    codeFolder: options.rememberedCodeFolder ? codeFolder : null
  };
  await context.addInitScript((value) => {
    try {
      if (!window.localStorage.getItem("mokun.workspace")) {
        window.localStorage.setItem("mokun.workspace", JSON.stringify(value.workspace));
        window.localStorage.setItem("mokun.surface", JSON.stringify(value.surface));
        if (value.codeFolder) {
          window.localStorage.setItem(
            "mokun.codeWorkspace",
            JSON.stringify({ root: value.codeFolder, name: "my-code-project" })
          );
        }
        if (!value.workspace.chat) {
          window.localStorage.setItem("mokun.codeWorkspace", JSON.stringify(value.workspace));
        }
      }
    } catch {
      // storage unavailable: the SPA starts on its welcome screen
    }
  }, seed);
  const url = `${options.spaOrigin}/journeys/spa/index.html?port=${runtime.port}&token=${runtime.token}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return {
    page,
    pageErrors,
    stub,
    home,
    workspace,
    port: runtime.port,
    token: runtime.token,
    action,
    async stop() {
      await browser.close().catch(() => undefined);
      try {
        if (runtime.child.pid) process.kill(-runtime.child.pid, "SIGTERM");
      } catch {
        // already gone
      }
      await stub.close();
      // The runtime flushes into `home` while it shuts down; remove it only once the process is gone.
      const exited = new Promise<void>((resolve) => {
        if (runtime.child.exitCode !== null || runtime.child.signalCode !== null) resolve();
        else runtime.child.once("exit", () => resolve());
      });
      const killer = setTimeout(() => {
        try {
          if (runtime.child.pid) process.kill(-runtime.child.pid, "SIGKILL");
        } catch {
          // already gone
        }
      }, 3000);
      await exited;
      clearTimeout(killer);
      rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  };
}
