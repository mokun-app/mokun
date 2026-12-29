/**
 * The page panel's element fields (Swift `DesignEditPanel.swift`): the picked element's name, then
 * its controls by section — Image or Text, Color, Spacing, Corners and More options (`editGroups`), which
 * stays as the user left it. The selection
 * bar holds the few most used ones; changes apply on their own (`use-design-edit.ts`), so there is
 * no review. The text itself is typed in the page.
 */

import { useState, type CSSProperties, type JSX, type ReactNode } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignImageControls } from "../../app/use-design-image-controls.js";
import { designElementKind, editGroups, type EditControl } from "../../domain/design-edit-view.js";
import { plainElementName } from "../../domain/design-element-name.js";
import { uiText } from "../../i18n/ui-text.js";
import { PanelSection, PanelSectionHeader, PanelStack } from "../../ui/primitives/PanelList.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { DesignAlikeScope } from "./DesignAlikeScope.js";
import { DesignBoldToggle } from "./DesignBoldToggle.js";
import { DesignBoxFields, designFieldStyle } from "./DesignBoxFields.js";
import { DesignEditColor } from "./DesignEditColor.js";
import { DesignImageGrips } from "./DesignImageGrips.js";
import { DesignQuickEditField, type QuickEditRun } from "./DesignQuickEdit.js";
import { DesignSizeStepper } from "./DesignSizeStepper.js";

/** The alignments the segmented control offers. */
const ALIGNMENTS = ["left", "center", "right"] as const;

/** One font field: the size as − N +, the weight as a Bold toggle, or the alignment. */
function FontField(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  id: "weight" | "size" | "alignment";
}): JSX.Element {
  const { mode, edit } = props;
  const label = { ...sizeStyle("caption"), color: paletteFor(mode).inkSecondary };
  if (props.id === "alignment") {
    const align = edit.styleValue("text-align");
    return (
      <SegmentedControl
        mode={mode}
        label={uiText("design.edit.alignment")}
        segments={[
          { value: "left", label: uiText("design.edit.alignLeft"), glyph: "text-align-left" },
          { value: "center", label: uiText("design.edit.centerTitle"), glyph: "text-align-center" },
          { value: "right", label: uiText("design.edit.alignRight"), glyph: "text-align-right" }
        ]}
        value={ALIGNMENTS.find((entry) => entry === align) ?? null}
        onChange={(value) => edit.setStyle("text-align", value)}
      />
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span style={label}>
        {props.id === "size" ? uiText("design.edit.size") : uiText("design.edit.fontWeight")}
      </span>
      <span style={{ marginInlineStart: "auto" }}>
        {props.id === "size" ? (
          <DesignSizeStepper mode={mode} edit={edit} />
        ) : (
          <DesignBoldToggle mode={mode} edit={edit} />
        )}
      </span>
    </div>
  );
}

function Section(props: { mode: ThemeMode; title: string; children: ReactNode }): JSX.Element {
  return (
    <PanelSection label={props.title}>
      <PanelSectionHeader mode={props.mode} title={props.title} />
      {props.children}
    </PanelSection>
  );
}

const MORE_OPEN_KEY = "mokun.designInspector.moreOptions";

function readMoreOpen(): boolean {
  try {
    return globalThis.localStorage?.getItem(MORE_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The fields kept behind "More options". */
function MoreSection(props: { mode: ThemeMode; children: ReactNode }): JSX.Element {
  const [open, setOpen] = useState(readMoreOpen);
  const toggle = (): void => {
    setOpen(!open);
    try {
      globalThis.localStorage?.setItem(MORE_OPEN_KEY, open ? "0" : "1");
    } catch {
      // No storage: the choice lasts while the panel does.
    }
  };
  const title = uiText("design.pagePanel.more");
  return (
    <PanelSection label={title}>
      <PanelSectionHeader mode={props.mode} title={title} open={open} onToggle={toggle} />
      {open ? props.children : null}
    </PanelSection>
  );
}

/** The element's name on the title tier, and for text its words in quotes on the detail tier. */
function ElementHeader(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element | null {
  const { target } = props.edit;
  if (!target) return null;
  const words = target.text ?? target.runs?.join("") ?? "";
  return (
    <header style={{ display: "grid", gap: 2 }}>
      <h2 style={{ margin: 0, ...tierStyle(props.mode, "title") }}>
        {plainElementName(target.anchor.label)}
      </h2>
      {words.trim() !== "" ? (
        <span
          style={{
            ...tierStyle(props.mode, "detail"),
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden"
          }}
        >
          {uiText("design.pagePanel.excerpt", { text: words.trim() })}
        </span>
      ) : null}
    </header>
  );
}

/** A selected element's fields, in the sections its kind has. */
export function DesignEditView(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  /** What an image can be changed by besides its style (replace, alt text); absent: only its fit. */
  image?: DesignImageControls | undefined;
  /** Set when the element cannot be changed by hand: its fields are off and this asks Mokun. */
  ask?: QuickEditRun | undefined;
}): JSX.Element | null {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  const target = edit.target;
  if (!target) return null;
  const field: CSSProperties = designFieldStyle(mode);
  const kind = designElementKind(target);
  const text = kind === "text";
  const groups = editGroups(kind);
  const boxFields = (controls: readonly EditControl[]): JSX.Element => (
    <DesignBoxFields mode={mode} edit={edit} field={field} controls={controls} />
  );
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <ElementHeader mode={mode} edit={edit} />
      {edit.alike && !props.ask ? <DesignAlikeScope mode={mode} alike={edit.alike} /> : null}
      {props.ask ? (
        <div style={{ display: "grid", gap: 8 }}>
          <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
            {uiText("design.select.builtByScript")}
          </span>
          <DesignQuickEditField mode={mode} run={props.ask} accent />
        </div>
      ) : null}
      <fieldset disabled={props.ask !== undefined} style={{ display: "contents" }}>
        <PanelStack mode={mode}>
          {groups.image.length > 0 ? (
            <Section mode={mode} title={uiText("design.select.kindImage")}>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <DesignImageGrips mode={mode} edit={edit} image={props.image} side="bottom" />
              </div>
            </Section>
          ) : null}
          {text ? (
            <Section mode={mode} title={uiText("design.edit.text")}>
              <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
                {uiText("design.edit.typeInPage")}
              </span>
              {groups.text.map((id) => (
                <FontField
                  key={id}
                  mode={mode}
                  edit={edit}
                  id={id as "weight" | "size" | "alignment"}
                />
              ))}
            </Section>
          ) : null}
          {groups.color.length > 0 ? (
            <DesignEditColor mode={mode} edit={edit} withText={text} />
          ) : null}
          <Section mode={mode} title={uiText("design.pagePanel.spacing")}>
            {boxFields(groups.spacing)}
          </Section>
          <Section mode={mode} title={uiText("design.pagePanel.corners")}>
            {boxFields(groups.corners)}
          </Section>
          <MoreSection mode={mode}>{boxFields(groups.more)}</MoreSection>
        </PanelStack>
      </fieldset>
    </div>
  );
}
