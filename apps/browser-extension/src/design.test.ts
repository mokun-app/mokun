// The tables of design.md are normative: the names, lists and defaults in them must be those of
// the contract. The causes, checks, timings and flows are prose, which no test compares.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contract } from "./test/contract";

const design = readFileSync(new URL("../design.md", import.meta.url), "utf8");

function section(heading: string): string {
  const start = design.indexOf(`\n### ${heading}\n`);
  expect(start, heading).toBeGreaterThan(-1);
  const end = design.indexOf("\n##", start + 1);
  return design.slice(start, end < 0 ? undefined : end);
}

// The body rows of the table of a section, as cells.
function rows(heading: string): string[][] {
  return section(heading)
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim())
    );
}

const code = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);
const firstColumn = (heading: string): string[] => rows(heading).map(([cell]) => code(cell!)[0]!);
const sorted = (values: string[]): string[] => [...values].sort();

describe("design.md", () => {
  it("lists exactly the contract's commands, events and page messages", () => {
    expect(sorted(firstColumn("Commands"))).toEqual(sorted(contract.commands));
    expect(sorted(firstColumn("Events"))).toEqual(sorted(contract.events));
    const pageMessages = firstColumn("Runtime messages").map((name) => name.split(" ")[0]!);
    expect(sorted(pageMessages)).toEqual(sorted(contract.pageMessages));
  });

  it("lists exactly the contract's refused CDP methods", () => {
    const listed = rows("Refused CDP methods").flatMap(([methods]) => code(methods!));
    expect(sorted(listed)).toEqual(sorted(contract.refusedCdpMethods));
  });

  it("lists exactly the contract's connect page parameters and protocol version", () => {
    expect(sorted(firstColumn("Connect page URL"))).toEqual(
      sorted(Object.values(contract.connectPage.params))
    );
    expect(design).toContain(`protocol version ${contract.protocolVersion} of`);
  });

  it("names the contract's colours and defaults of the tab group", () => {
    const value = (name: string) =>
      rows("Connect page URL").find(([cell]) => cell === `\`${name}\``)![1]!;
    const { params } = contract.connectPage;
    const { defaultTitle, defaultColor, orphanColor, allowedColors } = contract.tabGroup;
    expect(value(params.tabGroupTitle!)).toContain(`The default is \`${defaultTitle}\``);
    const color = value(params.tabGroupColor!);
    expect(sorted(code(color.slice(0, color.indexOf("."))))).toEqual(sorted(allowedColors));
    expect(color).toContain(`The default is \`${defaultColor}\``);
    expect(color).toContain(`\`${orphanColor}\` is refused`);
  });

  it("shows the pairing message with the contract's name and place", () => {
    const { event, param, order } = contract.pairing;
    const [before, paired, after] = order;
    expect(paired).toBe(event);
    const pairing = section("Pairing");
    expect(pairing).toContain(`{ "method": "${event}", "params": { "${param}":`);
    expect(pairing).toContain(`after the \`${before}\` events`);
    expect(pairing).toContain(`before \`${after}\``);
  });
});
