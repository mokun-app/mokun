import { describe, expect, it } from "vitest";

import {
  buildFrozenWireToolSpecs,
  canonicalizeSchemaText,
  fingerprintWireToolSpecs,
  freezeToolSpecBytes,
  serializeToolSpecs
} from "./wire-tool-specs.js";
import { INTENT_DESCRIPTION } from "../agent/airlock/intent-field.js";
import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";

function tool(
  name: string,
  description: string,
  parameters: Record<string, unknown>
): ProviderToolDefinition {
  return { type: "function", function: { name, description, parameters } };
}

describe("wire-tool-specs", () => {
  it("canonicalizeSchemaText replaces ≥ and strips U+FFFD", () => {
    expect(canonicalizeSchemaText("matrix table ≥8 rows")).toBe("matrix table >=8 rows");
    expect(canonicalizeSchemaText("matrix table \uFFFD\uFFFD8 rows")).toBe("matrix table 8 rows");
    expect(canonicalizeSchemaText("a — b – c …")).toBe("a - b - c ...");
  });

  it("freezeToolSpecBytes deep-clones so registry mutations cannot flap the wire", () => {
    const sharedParams = {
      type: "object",
      properties: {
        spec: {
          type: "object",
          description: "matrix table ≥8 rows + tradeoffs"
        }
      }
    };
    const specs = [tool("create_whiteboard_artifact", "dash ≥8", sharedParams)];
    const frozen = freezeToolSpecBytes(specs);
    const frozenDesc = (
      frozen[0]!.function.parameters as { properties: { spec: { description: string } } }
    ).properties.spec.description;
    expect(frozenDesc).toBe("matrix table >=8 rows + tradeoffs");
    expect(frozen[0]!.function.description).toBe("dash >=8");

    // Mutate the registry object — frozen copy must stay put.
    sharedParams.properties.spec.description = "matrix table \uFFFD\uFFFD8 rows + tradeoffs";
    expect(
      (frozen[0]!.function.parameters as { properties: { spec: { description: string } } })
        .properties.spec.description
    ).toBe("matrix table >=8 rows + tradeoffs");
  });

  it("buildFrozenWireToolSpecs matches compact+intent for fragile models", () => {
    const specs = [
      tool("workspace_read", "Read files with pagination.", {
        type: "object",
        properties: { path: { type: "string", description: "path ≥1" } }
      }),
      tool("create_whiteboard_artifact", "Dashboard (≥8 rows)", {
        type: "object",
        properties: {
          spec: {
            type: "object",
            description: "matrix table ≥8 rows + tradeoffs — empty tables fail"
          }
        }
      }),
      tool("web_fetch", "Fetch a URL (≥1 retry)", {
        type: "object",
        properties: {
          url: { type: "string", description: "absolute URL ≥1 char" }
        }
      }),
      tool("workspace_perf_scan", "Scan perf (≥1 path)", {
        type: "object",
        properties: {
          path: { type: "string", description: "optional path ≥1 char" }
        }
      }),
      tool("workspace_append", "Append content (≥1 chunk)", {
        type: "object",
        properties: {
          content: { type: "string", description: "chunk ≥1 char" }
        }
      })
    ];
    const frozen = buildFrozenWireToolSpecs(specs, { intentTracing: true });
    const read = frozen.find((s) => s.function.name === "workspace_read");
    const dash = frozen.find((s) => s.function.name === "create_whiteboard_artifact");
    const fetch = frozen.find((s) => s.function.name === "web_fetch");
    const scan = frozen.find((s) => s.function.name === "workspace_perf_scan");
    const append = frozen.find((s) => s.function.name === "workspace_append");
    // compact keeps a Read routing card; nested prose is stripped
    expect(read?.function.description).toContain("Read");
    expect(read?.function.description).toContain("Hashline");
    // create_whiteboard keeps a short routing description; nested prose is stripped
    expect(dash?.function.description).toContain("Whiteboard the user edits live");
    expect(dash?.function.description?.includes("≥")).toBe(false);
    const dashProps = (dash?.function.parameters as { properties: Record<string, unknown> })
      .properties;
    expect(Object.keys(dashProps)[0]).toBe("i");
    // D6: parameter descriptions stay, shortened to their first sentence.
    expect((dashProps.spec as { description?: string }).description).toBe(
      "matrix table >=8 rows + tradeoffs - empty tables fail"
    );
    // web_fetch is compacted too — short routing, nested prose gone
    expect(fetch?.function.description).toContain("Fetch URL");
    expect(fetch?.function.description).toContain("fetch|collect|scrape");
    expect(
      (fetch?.function.parameters as { properties?: { url?: { description?: string } } }).properties
        ?.url?.description
    ).toBe("absolute URL >=1 char");
    // workspace_perf_scan is compacted (Mokun-only raster); nested prose is stripped
    expect(scan?.function.description).toContain("Static perf heuristics");
    expect(scan?.function.description).toContain("Not a benchmark");
    expect(
      (scan?.function.parameters as { properties?: { path?: { description?: string } } }).properties
        ?.path?.description
    ).toBe("optional path >=1 char");
    // Every code-mode schema drops nested parameter prose; routing cards remain
    // at the top level so tool selection still has a compact purpose/usage cue.
    const chunkProp = (
      append?.function.parameters as { properties: { content: { description?: string } } }
    ).properties.content;
    expect(chunkProp.description).toBe("chunk >=1 char");
    const intentDescriptions = frozen.flatMap((spec) => {
      const properties = (
        spec.function.parameters as { properties?: Record<string, unknown> } | undefined
      )?.properties;
      const intent = properties?.i;
      return intent && typeof intent === "object" && "description" in intent
        ? [String((intent as { description?: unknown }).description)]
        : [];
    });
    expect(intentDescriptions).toEqual([]);
    expect(JSON.stringify(frozen)).not.toContain(INTENT_DESCRIPTION);
    expect(JSON.stringify(frozen).includes("≥")).toBe(false);
    expect(JSON.stringify(frozen).includes("\uFFFD")).toBe(false);
  });

  it("repeated builds are byte-identical", () => {
    const raw = [
      tool("workspace_ls", "List directory.", {
        type: "object",
        properties: { path: { type: "string", description: "dir" } }
      }),
      tool("create_whiteboard_artifact", "dash", {
        type: "object",
        properties: {
          spec: { type: "object", description: "matrix table ≥8 rows" }
        }
      })
    ];
    const a = buildFrozenWireToolSpecs(raw, { intentTracing: true });
    const b = buildFrozenWireToolSpecs(raw, { intentTracing: true });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("wire identity against sloppy callers", () => {
  const tool = (name: string): ProviderToolDefinition => ({
    type: "function",
    function: {
      name,
      description: "does a thing",
      parameters: { type: "object", properties: { path: { type: "string" } } }
    }
  });

  it("de-duplicates by name so warmup and live agree", () => {
    // The warmup builds from a raw descriptor list, the live turn from the
    // registry (which de-duplicates). One duplicate upstream used to make the
    // two wire blocks differ, and the warmup then prefilled a foreign schema.
    const registryLike = [tool("workspace_read"), tool("create_document")];
    const rawLike = [tool("workspace_read"), tool("create_document"), tool("create_document")];
    const options = { intentTracing: false };
    expect(JSON.stringify(buildFrozenWireToolSpecs(rawLike, options))).toBe(
      JSON.stringify(buildFrozenWireToolSpecs(registryLike, options))
    );
  });

  it("keeps the first occurrence, so order stays the registry's order", () => {
    const specs = [tool("b"), tool("a"), tool("b")];
    expect(
      buildFrozenWireToolSpecs(specs, { intentTracing: false }).map((s) => s.function.name)
    ).toEqual(["b", "a"]);
  });

  it("fingerprints membership, order, and bytes without treating size as a shrink target", () => {
    const specs = [tool("workspace_read"), tool("shell_exec")];
    const first = fingerprintWireToolSpecs(specs);
    const second = fingerprintWireToolSpecs(specs);
    expect(first).toEqual(second);
    expect(first.names).toEqual(["workspace_read", "shell_exec"]);
    expect(first.count).toBe(2);
    expect(first.bytes).toBeGreaterThan(0);
    expect(first.hash).toHaveLength(64);

    const reordered = fingerprintWireToolSpecs([specs[1]!, specs[0]!]);
    expect(reordered.hash).not.toBe(first.hash);
  });

  it("serializeToolSpecs returns the same bytes as JSON.stringify and reuses them per array", () => {
    const specs = [tool("read"), tool("write")];
    const grown = [...specs, tool("shell_exec")];
    const first = serializeToolSpecs(specs);
    expect(first).toBe(JSON.stringify(specs));
    expect(serializeToolSpecs(specs)).toBe(first);
    // A longer block is a different surface: the memo must not serve the old bytes.
    specs.push(tool("shell_exec"));
    expect(serializeToolSpecs(specs)).toBe(JSON.stringify(grown));
    expect(serializeToolSpecs([])).toBe("[]");
  });
});
