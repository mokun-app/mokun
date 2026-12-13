/**
 * Placeholders of a slide as XML, against the layout it sits on: a declared
 * placeholder takes the layout's index where it names none, the layout's
 * slide-number placeholder is added as a field when the slide holds none (a
 * placeholder shows on a slide only when the slide has one), and the field
 * itself. A picture the slide declared a picture placeholder (`<p:ph type="pic">`)
 * fills the layout's placeholder at its index when that one can hold a picture,
 * else the layout's picture placeholder; with neither it is a plain picture,
 * and an empty one is dropped.
 */

const FIELD_ID = "{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}";

/** A `slidenum` field: PowerPoint recomputes the number; `text` is what a viewer that does not shows. */
export const slideNumberField = (runProperties: string, text: string): string =>
  `<a:fld id="${FIELD_ID}" type="slidenum">${runProperties}<a:t>${text}</a:t></a:fld>`;

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

/** The `<p:ph>` start tag of a slide or layout that has the given type, if any. */
export function placeholderTag(xml: string, type: string): string | undefined {
  return phTags(xml).find((tag) => attribute(tag, "type") === type);
}

const phTags = (xml: string): string[] => [...xml.matchAll(/<p:ph\b[^>]*>/g)].map((m) => m[0]);

/** A placeholder's type; PowerPoint's default is `obj`, which a layout may also declare as `body`. */
const typeOf = (tag: string): string => attribute(tag, "type") ?? "obj";

/** Declared placeholders without an index take the index of the layout's placeholder of their type. */
function withLayoutIndexes(slideXml: string, layoutXml: string): string {
  const layoutTags = phTags(layoutXml);
  return slideXml.replace(/<p:ph\b[^>]*\/>/g, (tag) => {
    if (attribute(tag, "idx") !== undefined) return tag;
    const type = typeOf(tag);
    const same = layoutTags.find((own) => typeOf(own) === type);
    const body = type === "body" ? layoutTags.find((own) => typeOf(own) === "obj") : undefined;
    const index = attribute(same ?? body ?? "", "idx");
    return index === undefined ? tag : tag.replace(/\/>$/, ` idx="${index}"/>`);
  });
}

/** The placeholder types that hold a picture. */
const PICTURE_HOLDERS = new Set(["pic", "obj", "body"]);

/** The layout placeholder a declared picture placeholder fills: an unused one at its index that holds pictures, else the layout's first unused picture placeholder. */
function pictureTarget(
  tag: string,
  layoutTags: readonly string[],
  used: ReadonlySet<string>
): string | undefined {
  const index = attribute(tag, "idx");
  const free = layoutTags.filter((own) => !used.has(own));
  const named =
    index === undefined
      ? undefined
      : free.find(
          (own) => (attribute(own, "idx") ?? "0") === index && PICTURE_HOLDERS.has(typeOf(own))
        );
  return named ?? free.find((own) => typeOf(own) === "pic");
}

/** The slide's picture placeholders written against the layout's: re-pointed at the one they fill, or, with none left, a plain picture (an empty frame goes). */
function withLayoutPictures(slideXml: string, layoutXml: string): string {
  const layoutTags = phTags(layoutXml);
  const used = new Set<string>();
  return slideXml.replace(/<p:(sp|pic)>[\s\S]*?<\/p:\1>/g, (shape, kind: string) => {
    const tag = /<p:ph type="pic"[^>]*\/>/.exec(shape)?.[0];
    if (!tag) return shape;
    const target = pictureTarget(tag, layoutTags, used);
    if (!target) return kind === "sp" ? "" : shape.replace(tag, "");
    used.add(target);
    const type = typeOf(target);
    const index = attribute(target, "idx");
    const ph = `<p:ph${type === "obj" ? "" : ` type="${type}"`}${index === undefined ? "" : ` idx="${index}"`}/>`;
    return shape.replace(tag, ph).replace("<a:picLocks ", '<a:picLocks noGrp="1" ');
  });
}

/**
 * The slide filling its layout's placeholders: those it declares take the
 * layout's indexes, and the layout's slide-number placeholder becomes a field
 * on the slide unless the slide holds one. The added shape has no position of
 * its own, so it sits where the layout puts it.
 */
export function withLayoutPlaceholders(
  slideXml: string,
  layoutXml: string,
  number: number
): string {
  const aligned = withLayoutIndexes(withLayoutPictures(slideXml, layoutXml), layoutXml);
  const layoutTag = placeholderTag(layoutXml, "sldNum");
  const end = aligned.lastIndexOf("</p:spTree>");
  if (!layoutTag || end < 0 || placeholderTag(aligned, "sldNum")) return aligned;
  const id =
    Math.max(1, ...[...aligned.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const size = attribute(layoutTag, "sz");
  const index = attribute(layoutTag, "idx");
  const ph = `<p:ph type="sldNum"${size ? ` sz="${size}"` : ""}${index ? ` idx="${index}"` : ""}/>`;
  const shape =
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Slide Number Placeholder ${id - 1}"/>` +
    `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/>` +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${slideNumberField('<a:rPr lang="en-US"/>', String(number))}` +
    `<a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
  return aligned.slice(0, end) + shape + aligned.slice(end);
}
