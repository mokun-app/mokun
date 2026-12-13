import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { DISPLAY_LOCALES } from "../presentation/display-locale.js";
import { AGENT_TEMPLATE_TEXT_EN } from "../presentation/display-catalog/agent-templates-en.js";
import { loadAgentCatalog, isValidAgentName } from "../sub-agent/agent-definitions.js";
import { saveAgentDefinition } from "../sub-agent/agent-definition-writer.js";
import { parsePermissionRule } from "../../permissions/permission-rules.js";
import { listAgentTemplates, templateConnectorIds } from "./agent-templates.js";

/** The summaries are display words; a saved definition holds only the trigger's own fields. */
const plainTriggers = (triggers: readonly { summary: string }[]) =>
  triggers.map(({ summary: _summary, ...trigger }) => trigger) as never;

describe("agent templates", () => {
  const english = listAgentTemplates("en");

  it("ships every starter, in all six categories, with unique valid handles", () => {
    expect(english.map((t) => t.id).sort()).toEqual(Object.keys(AGENT_TEMPLATE_TEXT_EN).sort());
    expect(english.length).toBeGreaterThanOrEqual(16);
    expect(new Set(english.map((t) => t.category))).toEqual(
      new Set(["work", "documents", "learning", "home", "watchers", "on_call"])
    );
    const handles = english.map((t) => t.handle);
    expect(new Set(handles).size).toBe(handles.length);
    for (const handle of handles) expect(isValidAgentName(handle), handle).toBe(true);
  });

  it.each([...DISPLAY_LOCALES])(
    "%s has title, description and instruction for every template",
    (locale) => {
      for (const template of listAgentTemplates(locale)) {
        expect(template.title.trim(), `${template.id} title`).not.toBe("");
        expect(template.description.trim(), `${template.id} description`).not.toBe("");
        expect(template.instruction.trim(), `${template.id} instruction`).not.toBe("");
        if (locale !== "en") {
          const en = english.find((t) => t.id === template.id)!;
          expect(template.instruction, `${template.id} is translated`).not.toBe(en.instruction);
        }
      }
    }
  );

  it("falls back to English for an unknown language and reads regional tags", () => {
    expect(listAgentTemplates("xx")[0]!.title).toBe(english[0]!.title);
    expect(listAgentTemplates(undefined)[0]!.title).toBe(english[0]!.title);
    expect(listAgentTemplates("de-DE")[0]!.title).not.toBe(english[0]!.title);
  });

  it("saves every template through the definition writer and reads it back unchanged", () => {
    const dir = makeTempDirSync("mokun-templates-");
    const paths = { workspaceRoot: `${dir}/project`, configDir: `${dir}/config` };
    for (const t of english) {
      saveAgentDefinition(paths, "user", {
        name: t.handle,
        description: t.description,
        prompt: t.instruction,
        title: t.title,
        tools: t.tools,
        triggers: plainTriggers(t.triggers),
        grants: t.grants,
        notify: { mode: t.notifyMode },
        session: t.session,
        deliver: t.deliver
      });
    }
    const loaded = loadAgentCatalog(paths);
    expect(loaded.diagnostics).toEqual([]);
    for (const t of english) {
      const entry = loaded.agents.find((a) => a.name === t.handle)!;
      expect(entry.triggers ?? [], t.id).toEqual(plainTriggers(t.triggers));
      expect(entry.grants ?? [], t.id).toEqual(t.grants);
      expect(entry.notify?.mode ?? t.notifyMode, t.id).toBe(t.notifyMode);
      expect(entry.session ?? "new", t.id).toBe(t.session);
    }
  });

  it("hints only at connectors of the MCP catalog and only offers triggers that exist", () => {
    const known = templateConnectorIds();
    for (const t of english) {
      for (const id of t.connectors) expect(known.has(id), `${t.id}: ${id}`).toBe(true);
      for (const trigger of t.triggers) expect(["schedule", "folder"]).toContain(trigger.kind);
      if (t.triggers.some((x) => x.kind === "folder")) expect(t.setup).toContain("folder");
    }
  });
});

describe("template trigger summaries", () => {
  it("words every template trigger in the asked language", () => {
    for (const locale of ["en", "de", "ja"]) {
      for (const t of listAgentTemplates(locale)) {
        for (const trigger of t.triggers) expect(trigger.summary, `${locale} ${t.id}`).not.toBe("");
      }
    }
    const weekly = listAgentTemplates("de").find((t) => t.id === "weekly-review")!;
    expect(weekly.triggers[0]!.summary).toBe("Jeden Freitag um 16:00");
  });
});

describe("template grants", () => {
  const english = listAgentTemplates("en");
  const FILE_RULES = new Set(["Read", "Edit", "Write", "Delete", "Bash"]);

  it("never grants a bare file, edit or command rule to an unattended template", () => {
    for (const t of english) {
      for (const grant of t.grants) {
        const name = grant.split("(")[0]!;
        if (FILE_RULES.has(name)) expect(grant, `${t.id}: ${grant}`).toContain("(");
        expect(parsePermissionRule(grant, "allow", "session"), `${t.id}: ${grant}`).toBeDefined();
      }
    }
  });

  it("reads only the watched folder or the workspace, and writes only to the library", () => {
    for (const t of english) {
      const folder = t.triggers.find((trigger) => trigger.kind === "folder");
      for (const grant of t.grants.filter((g) => g.startsWith("Read("))) {
        expect([`Read(${t.grantFolder}/**)`, "Read(./**)"], `${t.id}: ${grant}`).toContain(grant);
      }
      for (const grant of t.grants.filter((g) => g.startsWith("Edit("))) {
        expect(grant, t.id).toBe("Edit(library/**)");
      }
      if (folder) {
        expect(t.grantFolder, t.id).toBe((folder as { path: string }).path);
        expect(t.grants, t.id).toContain(`Read(${t.grantFolder}/**)`);
        // A watched folder is read-only: nothing grants an edit inside it.
        expect(t.grants.filter((g) => g.startsWith("Edit(") && g.includes(t.grantFolder!))).toEqual(
          []
        );
      } else {
        expect(t.grantFolder, t.id).toBeUndefined();
      }
    }
  });

  it("lists a Write tool only where an edit grant exists to back it", () => {
    for (const t of english) {
      if (t.tools.includes("Write")) {
        expect(
          t.grants.some((g) => g.startsWith("Edit(")),
          t.id
        ).toBe(true);
      }
      if (t.grants.some((g) => g.startsWith("Edit("))) expect(t.tools, t.id).toContain("Write");
    }
  });

  it("names only tools that exist where an instruction points at one", () => {
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    for (const locale of DISPLAY_LOCALES) {
      for (const t of listAgentTemplates(locale)) {
        for (const tool of t.instruction.match(/\bworkspace_[a-z_]+\b/gu) ?? []) {
          expect(names.has(tool), `${locale} ${t.id}: ${tool}`).toBe(true);
        }
      }
    }
    expect(english.find((t) => t.id === "scan-to-archive")!.instruction).toContain(
      "workspace_read"
    );
  });
});
