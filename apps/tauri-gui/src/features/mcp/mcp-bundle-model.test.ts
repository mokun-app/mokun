import { describe, expect, it } from "vitest";
import {
  missingRequired,
  readMcpBundlePreview,
  seedAnswers,
  userConfigOf,
  type McpBundleField
} from "./mcp-bundle-model.js";

const field = (patch: Partial<McpBundleField> & Pick<McpBundleField, "key" | "type">) => ({
  title: patch.key,
  required: false,
  sensitive: false,
  multiple: false,
  ...patch
});

describe("readMcpBundlePreview", () => {
  it("reads the preview and drops malformed questions and tools", () => {
    const preview = readMcpBundlePreview({
      digest: "abc",
      name: "notes-server",
      displayName: "Notes Server",
      version: "1.2.0",
      description: "Reads notes.",
      author: "Ada Example",
      userConfig: [
        { key: "token", type: "string", title: "Token", required: true, sensitive: true },
        { key: "bad", type: "color" },
        42
      ],
      tools: [{ name: "list_notes" }, { description: "nameless" }],
      installed: true
    });
    expect(preview?.displayName).toBe("Notes Server");
    expect(preview?.userConfig.map((entry) => entry.key)).toEqual(["token"]);
    expect(preview?.tools).toEqual(["list_notes"]);
    expect(preview?.installed).toBe(true);
    expect(preview?.incompatibility).toBeUndefined();
  });

  it("refuses an answer without a digest", () => {
    expect(readMcpBundlePreview({ name: "x" })).toBeNull();
    expect(readMcpBundlePreview(null)).toBeNull();
  });
});

describe("answers", () => {
  const fields = [
    field({ key: "verbose", type: "boolean", default: true }),
    field({ key: "mute", type: "boolean" }),
    field({ key: "retries", type: "number", default: 3 }),
    field({ key: "folders", type: "directory", multiple: true, default: ["/data/a"] }),
    field({ key: "secret", type: "string", required: true, sensitive: true }),
    field({ key: "home", type: "directory", required: true })
  ];

  it("seeds defaults and quiet empties", () => {
    expect(seedAnswers(fields)).toEqual({
      verbose: true,
      mute: false,
      retries: "3",
      folders: ["/data/a"],
      secret: "",
      home: ""
    });
  });

  it("holds Install back while a required answer is missing", () => {
    const answers = seedAnswers(fields);
    expect(missingRequired(fields, answers)).toBe(true);
    answers.secret = "  s3cret ";
    expect(missingRequired(fields, answers)).toBe(true);
    answers.home = "/home/ada";
    expect(missingRequired(fields, answers)).toBe(false);
  });

  it("treats a non-numeric required number as unanswered", () => {
    const numbers = [field({ key: "port", type: "number", required: true })];
    expect(missingRequired(numbers, { port: "abc" })).toBe(true);
    expect(missingRequired(numbers, { port: "8080" })).toBe(false);
  });

  it("builds a typed userConfig from answered questions only", () => {
    const answers = seedAnswers(fields);
    answers.secret = " s3cret ";
    answers.folders = ["/data/a", " ", "/data/b"];
    answers.home = "";
    expect(userConfigOf(fields, answers)).toEqual({
      verbose: true,
      mute: false,
      retries: 3,
      folders: ["/data/a", "/data/b"],
      secret: "s3cret"
    });
  });
});
