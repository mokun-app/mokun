import type { DirectEdit, SlideEdit } from "../../design/design-direct-edit.js";

/** The `edit` of `editDesignPage`; the design edits (`design/design-edits.ts`) with the image replacement still naming its attachment. */
export type DesignPageEditWire =
  | {
      kind: "style";
      selector: string;
      props: Record<string, string>;
      /** Every element of the same kind (`design/design-alike-elements.ts`), as one change. */
      alike?: true;
      /** `alike`: `own` of the `listAlikeDesignElements` answer made when the element was picked. */
      previous?: Record<string, string>;
    }
  | { kind: "text"; from: string; to: string; selector?: string }
  | { kind: "text"; selector: string; runs: Array<{ from: string; to: string }> }
  | { kind: "tokens"; vars: Record<string, string> }
  | { kind: "tweak"; id: string; value: string | number | boolean }
  | { kind: "notes"; slide: number; notes: string }
  | { kind: "image"; selector: string; attachmentId: string }
  | { kind: "attribute"; selector: string; name: "alt"; value: string }
  | SlideEdit
  | DirectEdit;
