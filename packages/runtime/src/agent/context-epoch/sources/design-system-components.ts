// The notice's lines about the component catalog: slides and code components.
import type { ProjectDesignSystem } from "../../../design/project-design-system.js";
import { readPath, linked, isCode } from "./design-system-refs.js";
import { componentListingLines } from "../../../design/design-system-component-listing.js";

/**
 * Sections named in the component line; the rest are counted. A deck rarely has
 * more than a dozen.
 * @provenance cap
 */
const MAX_LISTED_SECTIONS = 12;

function componentSummary(components: NonNullable<ProjectDesignSystem["components"]>): string {
  const sections = components.sections
    .slice(0, MAX_LISTED_SECTIONS)
    .map((section) => `${section.name} (${section.count})`);
  const more = components.sections.length - sections.length;
  return `${components.count} ${components.count === 1 ? "component" : "components"}${
    sections.length > 0
      ? `, grouped by section: ${sections.join(", ")}${more > 0 ? ` (+${more} more)` : ""}`
      : ""
  }`;
}

type NoticeComponents = NonNullable<ProjectDesignSystem["components"]>;

/**
 * The slides of a sample deck, kept as components, told the way the project's
 * medium uses them: a deck lists them and builds its slides from them, the
 * design-system design curates them into a building kit, and any other design
 * takes their look and not their slide positions. No tool is named.
 */
function slideComponentLines(value: ProjectDesignSystem, components: NoticeComponents): string[] {
  const dir = value.filesDir;
  if (!dir) return [];
  const catalog = readPath(dir, components.file);
  const summary = componentSummary(components);
  const kit = value.stylesheets?.includes("components.css")
    ? ` Its classes are in ${linked(value, "components.css")}.`
    : "";
  const where = `in ${catalog} (each entry: title, layout, what it holds, the picture and the HTML snippet, both under ${dir}/components/)`;
  const build =
    "build slides from them: choose the closest component for each slide, look at its picture, copy its snippet with its data-component attributes, keep its geometry and classes and fill only its content, slot by slot (each text, picture, icon, table and chart carries a unique data-slot id; an icon slot takes an icon file path from the icon list). Add no box, card, fill, shadow or icon treatment that no component shows.";
  const listing = (): string[] => componentListingLines(components, catalog);
  const look =
    "take their look — colors, type sizes, radii, icon treatment — not their slide positions.";
  switch (isCode(value) ? "code" : value.outputType) {
    case undefined:
      return [`This system also has ${summary} (slide compositions with exact geometry) ${where}.`];
    case "deck":
      return [
        `This system has ${summary} (slide compositions with exact geometry) ${where}; ${build}`,
        ...listing()
      ];
    case "auto":
      return [
        `This system has ${summary} (slide compositions with exact geometry) ${where}. If this design becomes a slide deck, ${build} Any other medium: ${look}${kit}`,
        ...listing()
      ];
    case "design_system":
      return [
        `This system has ${summary} ${where}. Curate them into the system's building kit: name each by what it is, say when to use it, and move the styles they share into classes that work in a slide and in a flowing page; keep ${components.file} and the snippets and pictures unchanged as references.${kit}`
      ];
    default:
      return [`This system has ${summary} ${where}. They are slide compositions: ${look}${kit}`];
  }
}

/** Platforms of native recreations as a model reads them; an unlisted one keeps its identifier. */
const PLATFORM_LABELS: Readonly<Record<string, string>> = { swiftui: "SwiftUI" };

/** How a page takes a code component's snippet or mounts the real one from the bundle. */
function codeUse(value: ProjectDesignSystem, components: NoticeComponents, dir: string): string {
  const kit = components.code!;
  const snippets = `${dir}/components/`;
  const mount = kit.bundle
    ? `, or mount the real component: link ${linked(value, "components/bundle.css")} in <head> and ${linked(value, "components/bundle.js")} before </body>, then call ${
        kit.bundle.namespace
          ? `window.${kit.bundle.namespace}.mount(element, "<Name>", props)`
          : "mount(element, name, props) on the window namespace components/bundle.d.ts names"
      } (the component's README says whether it mounts and gives the call with sample props)`
    : "";
  const native =
    kit.platforms.length > 0
      ? ` A ${kit.platforms.map((platform) => PLATFORM_LABELS[platform] ?? platform).join("/")} component's snippet is a web recreation written from the native source, not the view itself: copy it as it is; its picture, where there is one, shows the real view.`
      : "";
  return `Pages use these components, never look-alikes: where a component fits, copy its snippet (a file in ${snippets}) into the page with workspace_append \`from\`, keep its data-component attributes and classes and change only the content${mount}.${native}`;
}

/**
 * The code components of a system (a web bundle's, a native view's
 * recreation) told the way the medium uses them: every page medium copies
 * the snippet or mounts the bundle and never restates one; the design-system
 * design curates them; HTML email takes only their look; the code surface
 * rebuilds them in its own components. The stale set is part of the listing.
 */
function codeComponentLines(value: ProjectDesignSystem, components: NoticeComponents): string[] {
  const kit = components.code;
  const dir = value.filesDir;
  if (!kit || !dir) return [];
  const catalog = readPath(dir, components.file);
  const kinds = [
    ...(kit.web > 0 ? ["web"] : []),
    ...kit.platforms.map((platform) => `${PLATFORM_LABELS[platform] ?? platform} recreations`)
  ];
  const summary = `${kit.count} code ${kit.count === 1 ? "component" : "components"} (${kinds.join(", ")})`;
  const has = `${summary} built from the product's codebase, listed in ${catalog} (each entry: title, source file, props, the snippet, its README and a picture where one was taken).`;
  const classes = value.stylesheets?.includes("components.css")
    ? ` Its classes are in ${linked(value, "components.css")}.`
    : "";
  const medium = isCode(value) ? "code" : value.outputType;
  const what =
    medium === "code"
      ? `This system has ${has} Take the snippets as the reference for markup, props and states of the interface you build: the codebase's own components win over a copy.`
      : medium === "design_system"
        ? `This system has ${has} Curate them into the system's building kit: name each by what it is, say when to use it and list it in DESIGN.md under Components with its files; keep ${components.file}, the snippets, READMEs${kit.bundle ? ", the bundle" : ""} and data-component marks unchanged and never restate one as a look-alike.${classes}`
        : medium === "html_email"
          ? `This system has ${has} An email cannot load a bundle or a class file: take their look — markup, colors, type sizes, radii — and write it inline as the output type's skill describes.`
          : `This system has ${has} ${codeUse(value, components, dir)}${classes}`;
  const { picturePattern, htmlPattern } = kit;
  const listing = componentListingLines(
    {
      count: kit.count,
      items: components.items.filter((item) => item.code),
      ...(picturePattern ? { picturePattern } : {}),
      ...(htmlPattern ? { htmlPattern } : {})
    },
    catalog,
    undefined,
    kit
  );
  return [what, ...listing];
}

/** The slides and the code components of the catalog, each told by its own rule. */
export function componentLines(value: ProjectDesignSystem): string[] {
  const components = value.components;
  if (!components || !value.filesDir) return [];
  const codeCount = components.code?.count ?? 0;
  const slides: NoticeComponents = {
    ...components,
    count: components.count - codeCount,
    items: components.items.filter((item) => !item.code)
  };
  return [
    ...(slides.count > 0 ? slideComponentLines(value, slides) : []),
    ...codeComponentLines(value, components)
  ];
}
