import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { droppedFiles, takeDropped } from "./attach.js";
import { testHost } from "./test-support/host.js";

const pasted = (text: string) => `\u001b[200~${text}\u001b[201~`;

function harbour() {
  const folder = realpathSync(makeTempDirSync("mokun-drop-"));
  const file = (name: string) => {
    const full = path.join(folder, name);
    writeFileSync(full, "x");
    return full;
  };
  return { folder, file };
}

describe.skipIf(process.platform === "win32")("dropped files", () => {
  it("reads the ways terminals spell a dropped path", () => {
    const { file } = harbour();
    const plan = file("tide plan.pdf");
    for (const text of [
      plan,
      `'${plan}'`,
      plan.replace(" ", "\\ "),
      `file://${plan.replace(" ", "%20")}`
    ]) {
      expect(droppedFiles(pasted(`${text} `)), text).toEqual([plan]);
    }
  });

  it("takes several at once, or none when one of the words is no file", () => {
    const { file } = harbour();
    const [quay, pier] = [file("quay.csv"), file("pier 2.csv")];
    expect(droppedFiles(pasted(`${quay} ${pier.replace(" ", "\\ ")}`))).toEqual([quay, pier]);
    expect(droppedFiles(pasted(`${quay} is late`))).toEqual([]);
  });

  it("leaves text alone: relative paths, folders, several lines and typing", () => {
    const { folder, file } = harbour();
    const quay = file("quay.csv");
    mkdirSync(path.join(folder, "boats"));
    for (const text of ["package.json", path.join(folder, "boats"), `${quay}\n${quay}`]) {
      expect(droppedFiles(pasted(text)), text).toEqual([]);
    }
    expect(droppedFiles(quay)).toEqual([]);
  });

  it("names a file of the project in the text and sends any other along", async () => {
    const { file } = harbour();
    const host = testHost({ attach: { id: "f1", filename: "quay.csv" } });
    const typed: string[] = [];
    host.app.prompt = { insertTextAtCursor: (text: string) => typed.push(text) } as never;
    const outside = file("quay.csv");
    await takeDropped(host.app, [path.join(host.app.folder, "package.json"), outside]);
    expect(typed).toEqual(["@package.json "]);
    expect(host.calls).toEqual([["attach", { path: outside }]]);
  });
});
