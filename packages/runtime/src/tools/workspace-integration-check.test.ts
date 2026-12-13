import { describe, expect, it, beforeEach } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { inlineModuleScriptBodies } from "./workspace-integration-source.js";
import { workspaceIntegrationCheck } from "./workspace-integration-check.js";
import { makeTempDirSync, makeTempDir } from "@mokun/core/test-support";

describe("workspaceIntegrationCheck", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-integ-");
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
  });

  it("flags export/call-site mismatch and missing init wiring", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body>
<script src="js/particles.js"></script>
<script src="js/ui.js"></script>
<script src="js/main.js"></script>
</body></html>`,
      "utf8"
    );

    await writeFile(
      path.join(tmpDir, "js/particles.js"),
      `const Particles = (() => {
  function draw() {}
  return { draw };
})();`,
      "utf8"
    );

    await writeFile(
      path.join(tmpDir, "js/ui.js"),
      `const UI = (() => {
  function init() {}
  function registerCallbacks() {}
  return { init, registerCallbacks };
})();`,
      "utf8"
    );

    await writeFile(
      path.join(tmpDir, "js/main.js"),
      `UI.registerCallbacks();
Particles.render(ctx);`,
      "utf8"
    );

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/particles.js", "js/ui.js", "js/main.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("Particles.render"))).toBe(true);
    expect(result.findings.some((f) => f.message.includes("UI.init"))).toBe(true);
  });

  it("detects classic var FooModule = (function() modules", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<script src="js/game.js"></script><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/game.js"),
      `var GameModule = (function() {
  function init() {}
  return { init: init };
})();`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/main.js"), `GameModule.init();`, "utf8");

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/game.js", "js/main.js"]
    });
    const result = JSON.parse(raw) as { success: boolean };
    expect(result.success).toBe(true);
  });

  it("passes when boot and API names match", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<script src="js/ui.js"></script><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/ui.js"),
      `const UI = (() => {
  function init() {}
  return { init };
})();`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/main.js"), `UI.init();`, "utf8");

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/ui.js", "js/main.js"]
    });
    const result = JSON.parse(raw) as { success: boolean };
    expect(result.success).toBe(true);
  });

  it("fails when HTML references local files that do not exist", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="css/game.css">
</head><body>
<script src="js/missing.js"></script>
</body></html>`,
      "utf8"
    );

    const raw = await workspaceIntegrationCheck(tmpDir, { paths: ["index.html"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("css/game.css"))).toBe(true);
    expect(result.findings.some((f) => f.message.includes("js/missing.js"))).toBe(true);
  });

  it("fails when JSON data is loaded through a script tag", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<script src="/js/data.json"></script><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/data.json"), `{"enemies":[]}`, "utf8");
    await writeFile(path.join(tmpDir, "js/main.js"), `console.log("ok");`, "utf8");

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/data.json", "js/main.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("JSON data file"))).toBe(true);
  });

  it("checks common HTML entries even when only a changed script is passed", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<link href="css/missing.css" rel="stylesheet"><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/main.js"), `console.log("ok");`, "utf8");

    const raw = await workspaceIntegrationCheck(tmpDir, { paths: ["js/main.js"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("css/missing.css"))).toBe(true);
  });

  it("fails when the same top-level binding is declared in a module and the entry (inline+modular class)", async () => {
    await mkdir(path.join(tmpDir, "js/engine"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<script src="js/engine/input.js"></script><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/engine/input.js"),
      `const Input = {\n  keys: {},\n  init() {}\n};\n`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/main.js"),
      `const Input = {\n  keys: {},\n  init() { this.setupTouch(); }\n};\nInput.init();\n`,
      "utf8"
    );

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/engine/input.js", "js/main.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string; detail?: string }>;
    };

    expect(result.success).toBe(false);
    const dup = result.findings.find((f) =>
      f.message.includes("Duplicate top-level binding `Input`")
    );
    expect(dup).toBeTruthy();
    expect(dup!.message).toContain("js/engine/input.js");
    expect(dup!.message).toContain("js/main.js");
    expect(dup!.detail).toMatch(/redeclare|Remove the duplicate/i);
  });

  it("passes when a module owns the binding and the entry only uses it", async () => {
    await mkdir(path.join(tmpDir, "js/engine"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<script src="js/engine/input.js"></script><script src="js/main.js"></script>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/engine/input.js"),
      `const Input = {\n  init() {}\n};\n`,
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js/main.js"), `Input.init();\n`, "utf8");

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/engine/input.js", "js/main.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings.some((f) => f.message.includes("Duplicate top-level binding"))).toBe(
      false
    );
  });

  it("fails when a JS module imports a missing relative file", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><script type="module" src="js/main.js"></script></body></html>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/main.js"),
      `import { PLANETS } from "./data.js";\n`,
      "utf8"
    );

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/main.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => /data\.js|Relative import/i.test(f.message))).toBe(true);
  });

  it("does not flag an existing deep-clone import from /js/app.js", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><script type="module" src="/js/app.js"></script></body></html>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/app.js"),
      `import { clone } from "./deep-clone.js";\nclone({});\n`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/deep-clone.js"),
      `export function clone(v) { return v; }\n`,
      "utf8"
    );

    const raw = await workspaceIntegrationCheck(tmpDir, {
      paths: ["index.html", "js/app.js", "js/deep-clone.js"]
    });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings.some((f) => /deep-clone|missing local/i.test(f.message))).toBe(false);
  });
});

describe("inline module scripts", () => {
  it("flags a missing module imported from an inline <script type=module>", async () => {
    const root = makeTempDirSync("mokun-integ-inline-");
    await writeFile(
      path.join(root, "index.html"),
      `<!DOCTYPE html><html><body><script type="module">import { start } from "./missing.js"; start();</script></body></html>`,
      "utf8"
    );
    const result = JSON.parse(await workspaceIntegrationCheck(root, { paths: ["index.html"] })) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };
    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("./missing.js"))).toBe(true);
  });

  it("accepts an inline module whose import exists, and ignores classic inline scripts", async () => {
    const root = makeTempDirSync("mokun-integ-inline-");
    await writeFile(path.join(root, "app.js"), "export const start = () => {};\n", "utf8");
    await writeFile(
      path.join(root, "index.html"),
      `<!DOCTYPE html><html><body>
<script type="module">import { start } from "./app.js"; start();</script>
<script>const note = "import './nope.js' is only text here";</script>
</body></html>`,
      "utf8"
    );
    const result = JSON.parse(await workspaceIntegrationCheck(root, { paths: ["index.html"] })) as {
      success: boolean;
    };
    expect(result.success).toBe(true);
  });
});

describe("inlineModuleScriptBodies", () => {
  it("returns only inline module bodies", () => {
    expect(
      inlineModuleScriptBodies(
        `<script type="module">import "./a.js";</script><script type="module" src="b.js"></script><script>x()</script>`
      )
    ).toEqual(['import "./a.js";']);
  });
});
