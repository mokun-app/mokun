// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import type { GrantsDescriptionView } from "../../application/agents-api.js";
import {
  EMPTY_GRANT_SECTIONS,
  type GrantChange,
  type GrantDiff,
  type GrantRowFacts,
  type GrantSectionsView
} from "../../domain/agent-grant-sections.js";
import type { AgentView } from "../../domain/agents.js";
import { PermissionEditor } from "./AgentPermissionEditor.js";

afterEach(cleanup);

const DAY = 86_400_000;

/** A row as the runtime sends it: an identity, its rules and the change that gives it back. */
const row = (rowId: string, rules: string[] = [], unused = false): GrantRowFacts => ({
  rowId,
  rules,
  unused,
  restore: { kind: "addRules", rules }
});
const site = (host: string | undefined, mode: "fetch" | "browser" = "fetch") => ({
  ...row(`${mode}:${host ?? "*"}`, [`${mode}:${host ?? "*"}`]),
  mode,
  ...(host ? { host } : {})
});
const command = (text: string, pattern = false) => ({
  ...row(`command:${text}`, [`Bash(${text})`]),
  command: text,
  pattern
});

const mail: GrantSectionsView["connections"][number] = {
  ...row("connection:mail"),
  server: "mail",
  label: "Mail",
  connected: true,
  allTools: false,
  tools: [
    { name: "mcp_mail_list", label: "List mail", allowed: false, hint: "reads" },
    { name: "mcp_mail_draft", label: "Draft a mail", allowed: false },
    { name: "mcp_mail_erase", label: "Erase mail", allowed: false, hint: "destructive" }
  ]
};
const notes = {
  ...mail,
  rowId: "connection:notes",
  server: "notes",
  label: "Notes",
  connected: false,
  tools: []
};
/** Mail with the listed tools allowed, one tool rule each. */
const mailWith = (...allowed: string[]): GrantSectionsView["connections"][number] => ({
  ...mail,
  rules: allowed.map((name) => `mcp__mail__${name.replace("mcp_mail_", "")}`),
  tools: mail.tools.map((tool) => ({ ...tool, allowed: allowed.includes(tool.name) }))
});
const folder = (path: string, level: "read" | "readWrite" | "delete" = "read") => ({
  ...row(`folder:${path}`, [`Read(/${path}/**)`]),
  path,
  label: path,
  level
});

function agent(patch: Partial<AgentView> = {}): AgentView {
  return {
    name: "a",
    title: "A",
    description: "",
    prompt: "p",
    source: "project",
    readOnly: false,
    tools: [],
    triggers: [],
    grants: [],
    grantLabels: [],
    notifyMode: "always",
    paused: false,
    waiting: false,
    status: "idle",
    statusLabel: "Not run yet",
    ...patch
  };
}

/**
 * The runtime is a script here: `sections` is what `describeAgentGrants` answers and
 * `edited` what `editAgentGrants` returns; the editor only has to ask and show.
 */
function Harness(props: {
  grants?: string[];
  sections?: Partial<GrantSectionsView>;
  original?: AgentView | null;
  edited?: string[] | null;
  onConnect?: () => void;
  onPickFolder?: () => Promise<string | null>;
  highlight?: ReadonlySet<string>;
  /** The runtime's reading of any grant list. */
  describe?: (grants: readonly string[]) => Partial<GrantSectionsView>;
  /** The runtime's comparison of the draft with the saved agent. */
  diff?: (grants: readonly string[], saved: readonly string[]) => GrantDiff;
  editGrants?: (
    grants: readonly string[],
    change: GrantChange
  ) => Promise<string[] | { error: string } | null>;
}) {
  const [grants, setGrants] = useState(props.grants ?? []);
  const describeFor = (
    list: readonly string[],
    saved?: readonly string[]
  ): GrantsDescriptionView => ({
    summary: "",
    items: [],
    ...(saved && props.diff ? { diff: props.diff(list, saved) } : {}),
    sections: {
      ...EMPTY_GRANT_SECTIONS,
      connections: [mail, notes],
      ...props.sections,
      ...props.describe?.(list)
    }
  });
  return (
    <>
      <PermissionEditor
        mode="light"
        grants={grants}
        locked={false}
        original={props.original ?? null}
        services={{
          describeGrants: async (list, saved) => describeFor(list, saved),
          editGrants:
            props.editGrants ??
            (async (current) =>
              "edited" in props ? (props.edited ?? null) : [...current, "edited"])
        }}
        highlight={props.highlight ?? new Set()}
        onChange={setGrants}
        onPickFolder={props.onPickFolder ?? (async () => null)}
        onConnect={props.onConnect ?? (() => undefined)}
      />
      <output data-testid="grants">{JSON.stringify(grants)}</output>
    </>
  );
}

const grantsOut = (): string[] =>
  JSON.parse(screen.getByTestId("grants").textContent ?? "[]") as string[];

function recorder(next: string[] = ["edited"]) {
  const calls: GrantChange[] = [];
  const editGrants = vi.fn(async (_grants: readonly string[], change: GrantChange) => {
    calls.push(change);
    return next;
  });
  return { calls, editGrants };
}

const chipOf = (name: string): HTMLElement =>
  screen.getByText(name).closest("[data-grant-tag], div") as HTMLElement;

describe("connections", () => {
  it("shows a granted connection as its tool count and opens its tools behind the caret", async () => {
    render(<Harness sections={{ connections: [mailWith("mcp_mail_list", "mcp_mail_draft")] }} />);
    expect(await screen.findByText(/2 tools/)).toBeDefined();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the tools of Mail" }));
    const ticked = screen
      .getAllByRole("checkbox")
      .filter((box) => (box as HTMLInputElement).checked);
    expect(ticked.map((box) => box.getAttribute("aria-label"))).toEqual([
      "List mail",
      "Draft a mail"
    ]);
    // No access icons for tools of a connection: the checkbox is the one mark.
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("says All tools for the server-wide rule and sends serverWide from the switch", async () => {
    const { calls, editGrants } = recorder(["mcp__mail"]);
    render(
      <Harness
        editGrants={editGrants}
        sections={{ connections: [{ ...mail, allTools: true, rules: ["mcp__mail"] }] }}
      />
    );
    expect(await screen.findByText(/· all tools/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Show the tools of Mail" }));
    const wide = screen.getByRole("switch", {
      name: "All tools of Mail, also ones added later"
    });
    expect(wide.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(wide);
    await waitFor(() => expect(calls).toEqual([{ kind: "serverWide", server: "mail", on: false }]));
  });

  it("sends a tool change from a checkbox and the runtime's grants come back", async () => {
    const { calls, editGrants } = recorder(["mcp__mail__list"]);
    render(
      <Harness
        editGrants={editGrants}
        sections={{ connections: [mailWith("mcp_mail_draft"), notes] }}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show the tools of Mail" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "List mail" }));
    await waitFor(() => expect(grantsOut()).toEqual(["mcp__mail__list"]));
    expect(calls).toEqual([{ kind: "tool", server: "mail", tool: "mcp_mail_list", allowed: true }]);
  });

  it("removes the whole connection with removeServer", async () => {
    const { calls, editGrants } = recorder([]);
    render(
      <Harness editGrants={editGrants} sections={{ connections: [mailWith("mcp_mail_list")] }} />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove all access to Mail" }));
    await waitFor(() => expect(calls).toEqual([{ kind: "removeServer", server: "mail" }]));
  });

  it("captions a tool with the server's claim only when it made one", async () => {
    render(<Harness sections={{ connections: [mailWith("mcp_mail_list")] }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show the tools of Mail" }));
    expect(screen.getAllByText("The connector says it only reads.")).toHaveLength(1);
    expect(screen.getAllByText("The connector says it deletes or overwrites.")).toHaveLength(1);
    const draft = screen.getByText("Draft a mail").parentElement!;
    expect(draft.children).toHaveLength(1);
  });

  it("keeps a granted tool the server no longer lists, as allowed and without a caption", async () => {
    const gone = {
      ...mail,
      rules: ["mcp__mail__gone"],
      tools: [{ name: "mcp_mail_gone", label: "mcp_mail_gone", allowed: true }]
    };
    render(<Harness sections={{ connections: [gone] }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show the tools of Mail" }));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/The server says/)).toBeNull();
  });

  it("offers a connected server that is not granted: one click opens its tools and grants nothing", async () => {
    const { calls, editGrants } = recorder(["mcp__mail__draft"]);
    const onConnect = vi.fn();
    render(<Harness editGrants={editGrants} onConnect={onConnect} />);
    fireEvent.click(await screen.findByRole("button", { name: /Notes/ }));
    expect(onConnect).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mail" }));
    expect(calls).toEqual([]);
    expect(
      screen.getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).checked)
    ).toHaveLength(0);
    expect(
      screen
        .getByRole("switch", { name: "All tools of Mail, also ones added later" })
        .getAttribute("aria-checked")
    ).toBe("false");
    fireEvent.click(screen.getByRole("checkbox", { name: "Draft a mail" }));
    await waitFor(() =>
      expect(calls).toEqual([
        { kind: "tool", server: "mail", tool: "mcp_mail_draft", allowed: true }
      ])
    );
  });

  it("shows the runtime's sentence when it refuses an edit", async () => {
    render(
      <Harness
        editGrants={async () => ({ error: "Mail does not list that tool." })}
        sections={{ connections: [mail] }}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mail" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "List mail" }));
    expect(await screen.findByText("Mail does not list that tool.")).toBeDefined();
  });

  it("lists the tools of a connection that is away with disabled checkboxes", async () => {
    const away = { ...mailWith("mcp_mail_list", "mcp_mail_draft"), connected: false };
    render(<Harness sections={{ connections: [away] }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show the tools of Mail" }));
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.every((box) => box.disabled)).toBe(true);
    expect(boxes.filter((box) => box.checked)).toHaveLength(2);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("shows a message and keeps the grants when the runtime refuses the change", async () => {
    render(
      <Harness
        grants={["keep"]}
        edited={null}
        sections={{ connections: [mailWith("mcp_mail_list")] }}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show the tools of Mail" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Draft a mail" }));
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(grantsOut()).toEqual(["keep"]);
  });

  it("marks a connection whose allowed tools changed against the saved agent as Edited", async () => {
    render(
      <Harness
        grants={["mcp__mail__list", "mcp__mail__draft"]}
        original={agent({ grants: ["mcp__mail__list"] })}
        describe={(list) => ({
          connections: [
            mailWith(...list.map((rule) => `mcp_mail_${rule.replace("mcp__mail__", "")}`))
          ]
        })}
        diff={() => ({
          added: new Set(),
          changed: new Set(["connection:mail"]),
          removed: EMPTY_GRANT_SECTIONS
        })}
      />
    );
    await screen.findByText("1 changed — not saved yet");
    expect(chipOf("Mail").getAttribute("data-grant-tag")).toBe("edited");
  });
});

describe("files and folders", () => {
  it("adds a picked folder as Read and passes a level pick on", async () => {
    const { calls, editGrants } = recorder(["f"]);
    render(
      <Harness
        editGrants={editGrants}
        sections={{ folders: [folder("/Users/me/Reports")] }}
        onPickFolder={async () => "/Users/me/More"}
      />
    );
    // The add chip stands before the runtime's first answer; the folder row comes with it.
    await screen.findByRole("button", { name: "Access for /Users/me/Reports" });
    fireEvent.click(screen.getByRole("button", { name: "Add a folder" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ kind: "folder", path: "/Users/me/More", level: "read" });
    fireEvent.click(screen.getByRole("button", { name: "Access for /Users/me/Reports" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "+ Delete" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ kind: "folder", path: "/Users/me/Reports", level: "delete" });
  });

  it("shows a folder as one line with its level and removes it", async () => {
    const { calls, editGrants } = recorder([]);
    render(<Harness editGrants={editGrants} sections={{ folders: [folder("/d", "delete")] }} />);
    expect(await screen.findByRole("button", { name: "Access for /d" })).toBeDefined();
    expect(screen.queryByText("Can delete files in this folder.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove folder /d" }));
    await waitFor(() => expect(calls).toEqual([{ kind: "folder", path: "/d", level: null }]));
  });
});

describe("web and commands", () => {
  it("offers search and all websites, adds a site as Read or Operate, and a command", async () => {
    const { calls, editGrants } = recorder();
    render(
      <Harness editGrants={editGrants} sections={{ web: { sites: [site("docs.example.org")] } }} />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Web search" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "All websites" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Add a site" }));
    // The inline field starts on Read; Enter adds what was typed.
    expect(screen.getByRole("radio", { name: "Read" }).getAttribute("aria-checked")).toBe("true");
    const field = screen.getByLabelText("Add a site");
    fireEvent.change(field, { target: { value: "https://Docs.Example.org/start" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(calls).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Add a site" }));
    fireEvent.click(screen.getByRole("radio", { name: "Operate in browser" }));
    fireEvent.change(screen.getByLabelText("Add a site"), {
      target: { value: "shop.example.org" }
    });
    fireEvent.keyDown(screen.getByLabelText("Add a site"), { key: "Enter" });
    await waitFor(() => expect(calls).toHaveLength(4));
    fireEvent.click(screen.getByRole("button", { name: "Commands and rules…" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a command" }));
    fireEvent.change(screen.getByLabelText("Add a command"), { target: { value: "git status" } });
    fireEvent.keyDown(screen.getByLabelText("Add a command"), { key: "Enter" });
    await waitFor(() => expect(calls).toHaveLength(5));
    expect(calls).toEqual([
      { kind: "webSearch", on: true },
      { kind: "domain", mode: "fetch", add: true },
      // The runtime normalizes the address; the editor sends what was typed.
      { kind: "domain", mode: "fetch", host: "https://Docs.Example.org/start", add: true },
      { kind: "domain", mode: "browser", host: "shop.example.org", add: true },
      { kind: "command", text: "git status", add: true }
    ]);
  });

  it("marks a site the automation may operate and says what a chip grants in its name", async () => {
    render(
      <Harness
        sections={{
          web: { sites: [site("a.example"), site("b.example", "browser")] }
        }}
      />
    );
    expect(
      await screen.findByRole("group", { name: "a.example, the automation may read pages" })
    ).toBeDefined();
    const operated = screen.getByRole("group", {
      name: "b.example, the automation may operate the site in the browser"
    });
    expect(within(operated).getByTitle("May operate this site in the browser")).toBeDefined();
    expect(screen.queryByText("Read pages")).toBeNull();
  });

  it("cancels the inline site field with Escape", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a site" }));
    fireEvent.keyDown(screen.getByLabelText("Add a site"), { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a site" })).toBeDefined();
  });

  it("ends every group's flow with its own add chip, in one box with the chip before it", async () => {
    render(<Harness />);
    // Until the runtime answers, every flow holds only its add chip.
    await screen.findByText("Mail");
    for (const [group, add, boxed] of [
      ["Connections", "New connection", 2],
      ["Files & folders", "Add a folder", 1],
      ["Web", "Add a site", 2]
    ] as const) {
      const flow = (await screen.findByRole("region", { name: group })).lastElementChild!;
      const addChip = within(flow as HTMLElement)
        .getAllByRole("button")
        .at(-1)!;
      expect(addChip.getAttribute("aria-label")).toBe(add);
      // The box is what wraps, so the add chip takes its neighbour along instead of standing alone.
      const box = addChip.parentElement!;
      expect(box.parentElement).toBe(flow);
      expect(box).toBe(flow.lastElementChild);
      expect(box.lastElementChild).toBe(addChip);
      expect(box.childElementCount).toBe(boxed);
    }
  });

  it("shows the rule for every website as one site chip and removes its rules", async () => {
    const { calls, editGrants } = recorder();
    render(
      <Harness
        editGrants={editGrants}
        grants={["WebFetch"]}
        sections={{ web: { sites: [site(undefined)] } }}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove site All websites" }));
    expect(screen.queryByText("*")).toBeNull();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ kind: "removeRule", rule: "fetch:*" });
  });

  it("keeps Commands behind Commands and rules… until one holds a rule", async () => {
    const first = render(<Harness />);
    await screen.findByRole("region", { name: "Web" });
    expect(screen.queryByRole("region", { name: "Commands" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Commands and rules…" }));
    expect(screen.getByRole("region", { name: "Commands" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Commands and rules…" })).toBeNull();
    first.unmount();
    render(
      <Harness
        grants={["Bash(git status)"]}
        sections={{
          commands: [command("git status")]
        }}
      />
    );
    expect(await screen.findByRole("region", { name: "Commands" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Commands and rules…" })).toBeNull();
  });

  it("sends nothing for an empty entry", async () => {
    const { editGrants } = recorder();
    render(<Harness editGrants={editGrants} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commands and rules…" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a command" }));
    fireEvent.change(screen.getByLabelText("Add a command"), { target: { value: "  " } });
    fireEvent.keyDown(screen.getByLabelText("Add a command"), { key: "Enter" });
    expect(editGrants).not.toHaveBeenCalled();
  });
});

describe("command rules", () => {
  const openField = async (): Promise<HTMLElement> => {
    fireEvent.click(await screen.findByRole("button", { name: "Commands and rules…" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a command" }));
    return screen.getByLabelText("Add a command");
  };
  const enter = (field: HTMLElement, value: string): void => {
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: "Enter" });
  };

  it("sends a placeholder rule only while the switch is on, and starts off again", async () => {
    const { calls, editGrants } = recorder();
    render(<Harness editGrants={editGrants} />);
    const field = await openField();
    const toggle = screen.getByRole("switch", { name: "Use * as a placeholder" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(/Allows every command that matches/)).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("Allows every command that matches, not only this one.")).toBeDefined();
    enter(field, "rm *.tmp");
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Add a command" }));
    enter(screen.getByLabelText("Add a command"), "rm *.tmp");
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls).toEqual([
      { kind: "commandPattern", text: "rm *.tmp", add: true },
      { kind: "command", text: "rm *.tmp", add: true }
    ]);
  });

  it("marks a placeholder row and removes a row with one change", async () => {
    const { calls, editGrants } = recorder([]);
    render(
      <Harness
        editGrants={editGrants}
        grants={["Bash(rm *.tmp)"]}
        sections={{
          commands: [command("rm *.tmp", true), command("df -h")]
        }}
      />
    );
    expect(await screen.findAllByText("Placeholder")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove command rm *.tmp" }));
    await waitFor(() => expect(grantsOut()).toEqual([]));
    expect(calls).toEqual([{ kind: "command", text: "rm *.tmp", add: false }]);
  });

  it("says why the runtime refused a command", async () => {
    render(<Harness editGrants={async () => ({ error: "Allow each command on its own." })} />);
    enter(await openField(), "make build && make test");
    expect(await screen.findByText("Allow each command on its own.")).toBeDefined();
  });
});

describe("count line, other rules and use", () => {
  it("counts the allowed rules and says nothing at zero", async () => {
    const first = render(
      <Harness
        grants={["WebSearch"]}
        sections={{ web: { search: row("search", ["WebSearch"]), sites: [] } }}
      />
    );
    expect(await screen.findByText("1 allowed")).toBeDefined();
    first.unmount();
    render(<Harness />);
    await screen.findByRole("region", { name: "Web" });
    expect(screen.queryByText(/allowed/)).toBeNull();
    expect(screen.getByText("Everything else pauses the run and asks you.")).toBeDefined();
  });

  it("keeps a rule no section knows under Additional rules and lets it go", async () => {
    const { calls, editGrants } = recorder(["WebSearch"]);
    render(
      <Harness
        grants={["Mystery(1)", "WebSearch"]}
        editGrants={editGrants}
        sections={{
          other: [
            { ...row("other:Mystery(1)", ["Mystery(1)"]), rule: "Mystery(1)", label: "Mystery(1)" }
          ]
        }}
      />
    );
    const other = await screen.findByRole("region", { name: "Additional rules" });
    expect(within(other).getByText("Mystery(1)")).toBeDefined();
    fireEvent.click(within(other).getByRole("button", { name: /Remove permission/ }));
    await waitFor(() => expect(grantsOut()).toEqual(["WebSearch"]));
    expect(calls).toEqual([{ kind: "removeRule", rule: "Mystery(1)" }]);
  });

  it("shows an unused rule in its chip, and a recent use as the tooltip", async () => {
    const now = Date.now();
    const original = agent({
      grants: ["Read(//old/**)", "Read(//fresh/**)"],
      grantLastUsedAt: { "Read(//old/**)": now - 45 * DAY, "Read(//fresh/**)": now - DAY }
    });
    const { calls, editGrants } = recorder(["Read(//fresh/**)"]);
    render(
      <Harness
        grants={original.grants}
        original={original}
        editGrants={editGrants}
        sections={{
          folders: [{ ...folder("/old"), unused: true }, folder("/fresh")]
        }}
      />
    );
    expect(await screen.findByText("Not used for 45 days")).toBeDefined();
    expect(screen.getByTitle(/Last used/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Remove folder /old" }));
    await waitFor(() => expect(grantsOut()).toEqual(["Read(//fresh/**)"]));
    expect(calls).toEqual([{ kind: "folder", path: "/old", level: null }]);
  });

  it("tags the rules a dry run asked for as New", async () => {
    render(
      <Harness
        grants={["Read(//new/**)"]}
        original={agent({ grants: [] })}
        highlight={new Set(["Read(//new/**)"])}
        sections={{
          folders: [folder("/new")]
        }}
      />
    );
    await screen.findByText("/new");
    expect(screen.getByText("New")).toBeDefined();
    expect(document.querySelector('[data-grant-tag="new"]')).not.toBeNull();
  });

  it("offers a suggested broader read rule inside its group, and adds it only when asked", async () => {
    const original = agent({
      grantSuggestions: [
        { rule: "Read(//docs/**)", basis: "folder", count: 3, examples: ["/docs/a.md"] }
      ]
    });
    const { calls, editGrants } = recorder(["Read(//docs/**)"]);
    render(<Harness original={original} editGrants={editGrants} />);
    const files = await screen.findByRole("region", { name: "Files & folders" });
    fireEvent.click(within(files).getByRole("button", { name: /3 files approved/ }));
    await waitFor(() => expect(grantsOut()).toEqual(["Read(//docs/**)"]));
    expect(calls).toEqual([{ kind: "addRules", rules: ["Read(//docs/**)"] }]);
  });

  it("takes a double click on a suggestion as one edit", async () => {
    const original = agent({
      grantSuggestions: [
        { rule: "Read(//docs/**)", basis: "folder", count: 3, examples: ["/docs/a.md"] }
      ]
    });
    const { calls, editGrants } = recorder(["Read(//docs/**)"]);
    render(<Harness original={original} editGrants={editGrants} />);
    const chip = await screen.findByRole("button", { name: /3 files approved/ });
    fireEvent.click(chip);
    fireEvent.click(chip);
    await waitFor(() => expect(grantsOut()).toEqual(["Read(//docs/**)"]));
    expect(calls).toHaveLength(1);
  });
});

describe("changes against the saved agent", () => {
  const original = () => agent({ grants: ["R:/one", "R:/two"] });
  const folderOf = (grant: string) => ({
    ...folder(grant.slice(2), grant.startsWith("W") ? "readWrite" : "read"),
    ...row(`folder:${grant.slice(2)}`, [grant])
  });
  const describeFolders = (grants: readonly string[]) => ({ folders: grants.map(folderOf) });
  /** What the runtime would answer for these folder lists. */
  const folderDiff = (grants: readonly string[], saved: readonly string[]): GrantDiff => {
    const before = saved.map(folderOf);
    const now = grants.map(folderOf);
    const had = (id: string) => before.find((entry) => entry.rowId === id);
    return {
      added: new Set(now.filter((entry) => !had(entry.rowId)).map((entry) => entry.rowId)),
      changed: new Set(
        now
          .filter((entry) => had(entry.rowId) && had(entry.rowId)?.level !== entry.level)
          .map((entry) => entry.rowId)
      ),
      removed: {
        ...EMPTY_GRANT_SECTIONS,
        folders: before.filter((entry) => !now.some((held) => held.rowId === entry.rowId))
      }
    };
  };

  it("marks new rows, strikes removed ones through and counts both in the bar", async () => {
    render(
      <Harness
        grants={["R:/one", "R:/three"]}
        original={original()}
        describe={describeFolders}
        diff={folderDiff}
      />
    );
    const bar = await screen.findByText("1 added · 1 removed — not saved yet");
    expect(bar.closest("[role=status]")).not.toBeNull();
    expect(chipOf("/three").getAttribute("data-grant-tag")).toBe("new");
    expect(chipOf("/two").getAttribute("data-grant-tag")).toBe("removed");
    expect(chipOf("/one").getAttribute("data-grant-tag")).toBeNull();
  });

  it("marks a level change as Edited", async () => {
    render(
      <Harness
        grants={["W:/one", "R:/two"]}
        original={original()}
        describe={describeFolders}
        diff={folderDiff}
      />
    );
    await screen.findByText("1 changed — not saved yet");
    expect(chipOf("/one").getAttribute("data-grant-tag")).toBe("edited");
  });

  it("puts a removed row back through the runtime's addRules, and Revert resets the draft", async () => {
    const { calls, editGrants } = recorder(["R:/one", "R:/two"]);
    render(
      <Harness
        grants={["R:/one"]}
        original={original()}
        editGrants={editGrants}
        describe={describeFolders}
        diff={folderDiff}
      />
    );
    await screen.findByText("1 removed — not saved yet");
    fireEvent.click(screen.getByRole("button", { name: "Undo removal of /two" }));
    await waitFor(() => expect(grantsOut()).toEqual(["R:/one", "R:/two"]));
    expect(calls).toEqual([{ kind: "addRules", rules: ["R:/two"] }]);
    await waitFor(() => expect(screen.queryByText(/not saved yet/)).toBeNull());
  });

  it("resets the draft to the saved rules with Revert", async () => {
    render(
      <Harness
        grants={["R:/three"]}
        original={original()}
        describe={describeFolders}
        diff={folderDiff}
      />
    );
    await screen.findByText("1 added · 2 removed — not saved yet");
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(grantsOut()).toEqual(["R:/one", "R:/two"]);
  });

  it("keeps Commands open while one of its rules is struck through", async () => {
    render(
      <Harness
        grants={[]}
        original={agent({ grants: ["Bash(ls)"] })}
        describe={(grants) => ({ commands: grants.map(() => command("ls")) })}
        diff={() => ({
          added: new Set(),
          changed: new Set(),
          removed: { ...EMPTY_GRANT_SECTIONS, commands: [command("ls")] }
        })}
      />
    );
    const commands = await screen.findByRole("region", { name: "Commands" });
    expect(
      within(commands).getByText("ls").closest("[data-grant-tag]")?.getAttribute("data-grant-tag")
    ).toBe("removed");
  });
});
