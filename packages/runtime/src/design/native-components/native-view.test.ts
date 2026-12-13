import { describe, expect, it } from "vitest";

import { readSwiftModule } from "./swift-read.js";
import { createTokenIndex } from "./tokens.js";
import type { ViewContext } from "./view-context.js";
import { recreateView } from "./view-html.js";

const THEME = `
enum Ink {
    static let text = dynamicColor(light: Color(white: 0), dark: Color(white: 1))
    static let gap: CGFloat = 8
    static let corner: CGFloat = 12
}`;

/** The recreation of the first view in `source`, with the arguments of its `#Preview`. */
async function recreate(source: string, name?: string) {
  const module = (await readSwiftModule("Views.swift", `${THEME}\n${source}`))!;
  const views = new Map(module.views.map((view) => [view.name, { ...view, file: "Views.swift" }]));
  const view = views.get(name ?? module.views[0]!.name)!;
  const ctx: ViewContext = {
    index: createTokenIndex(module.statics.map((member) => ({ ...member, file: "Theme.swift" }))),
    views,
    cssName: (token) => `--${token.name}`,
    used: new Map(),
    usage: new Map(),
    notes: new Set(),
    inlined: new Set()
  };
  const call = module.previews
    .flat()
    .find((expr) => expr.k === "call" && expr.fn.k === "path" && expr.fn.parts[0] === view.name);
  const html = recreateView(view, call?.k === "call" ? call.args : [], ctx);
  return { html, ctx };
}

describe("recreateView", () => {
  it("writes stacks, text and the token each modifier names, with the token's value as fallback", async () => {
    const { html, ctx } = await recreate(`
struct Greeting: View {
    let name: String
    var body: some View {
        VStack(alignment: .leading, spacing: Ink.gap) {
            Text("Hello \\(name)").foregroundStyle(Ink.text)
            Text(name).font(.system(size: 14, weight: .bold))
        }
        .padding(Ink.gap)
        .background(Ink.text)
        .cornerRadius(Ink.corner)
    }
}
#Preview { Greeting(name: "Ada") }`);
    expect(html).toContain("flex-direction: column");
    expect(html).toContain("align-items: flex-start");
    expect(html).toContain("gap: var(--gap, 8px)");
    expect(html).toContain("Hello Ada");
    expect(html).toContain("color: var(--text, #000000)");
    expect(html).toContain("font-size: 14px; font-weight: 700");
    expect(html).toContain("border-radius: var(--corner, 12px)");
    expect([...ctx.used.keys()].sort()).toEqual(["Ink.corner", "Ink.gap", "Ink.text"]);
    expect([...ctx.usage.get("Ink.corner")!.keys()]).toEqual(["corner radius"]);
  });

  it("shows a required prop nothing gave a value as its name in braces", async () => {
    const { html } = await recreate(`
struct Label2: View {
    let title: String
    var body: some View { Text(title) }
}`);
    expect(html).toBe("<span>{title}</span>");
  });

  it("puts padding written after a background outside it, as SwiftUI does", async () => {
    const { html } = await recreate(`
struct Boxed: View {
    var body: some View {
        Text("x").background(Ink.text).padding(10)
    }
}`);
    expect(html.indexOf("padding")).toBeLessThan(html.indexOf("background"));
    expect(html).toMatch(/^<div[^>]*padding[^>]*><span[^>]*background/);
  });

  it("shows the first branch of an if, one pass of a ForEach and the label of a Button", async () => {
    const { html } = await recreate(`
struct Menu: View {
    var body: some View {
        VStack {
            if open { Text("shown") } else { Text("hidden") }
            ForEach(items) { item in Text(item) }
            Button { go() } label: { Text("Go") }
            Button("Plain", action: go)
        }
    }
}`);
    expect(html).toContain("shown");
    expect(html).not.toContain("hidden");
    expect(html).toContain("{item}");
    expect(html).toContain('<button type="button"');
    expect(html).toContain(">Go<");
    expect(html).toContain(">Plain<");
  });

  it("inlines another view of the codebase with the arguments it was given, and the trailing closure as content", async () => {
    const { html, ctx } = await recreate(
      `
struct Frame: View {
    let content: Content
    var body: some View { VStack { content }.padding(4) }
}
struct Outer: View {
    var body: some View {
        Frame { Text("inside") }
    }
}`,
      "Outer"
    );
    expect(html).toContain("inside");
    expect(html).toContain("padding-block-start: 4px");
    expect([...ctx.inlined]).toEqual(["Frame"]);
  });

  it("tells what it did not carry: unknown modifiers, text styles, symbols and views from outside", async () => {
    const { ctx } = await recreate(`
struct Odd: View {
    var body: some View {
        VStack {
            Image(systemName: "star")
            Foreign()
        }
        .font(.title)
        .rotationEffect(.degrees(3))
        .onTapGesture { }
        .accessibilityLabel("x")
        .padding()
    }
}`);
    const notes = [...ctx.notes].join("\n");
    expect(notes).toContain("SF Symbols");
    expect(notes).toContain("Foreign is not a view this import recreates");
    expect(notes).toContain("text style");
    expect(notes).toContain(".rotationEffect");
    expect(notes).toContain("padding without a value");
    expect(notes).not.toContain("onTapGesture");
    expect(notes).not.toContain("accessibility");
  });
});
