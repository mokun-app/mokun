import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const script = fileURLToPath(new URL("./fake-runtime.ts", import.meta.url));
const loader = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;

export function spawnFakeRuntime(home: string, args: string[]): ChildProcess {
  return spawn(process.execPath, ["--import", loader, script, ...args], {
    env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home },
    stdio: ["ignore", "pipe", "inherit"]
  });
}

/** The first stdout line of a fake runtime, parsed. */
export function firstLine(child: ChildProcess): Promise<{ ready?: number; refused?: string }> {
  return new Promise((resolve, reject) => {
    let text = "";
    child.stdout!.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      if (text.includes("\n")) resolve(JSON.parse(text.split("\n")[0]!) as { ready?: number });
    });
    child.once("exit", (code) => reject(new Error(`fake runtime ended with ${code}`)));
  });
}
