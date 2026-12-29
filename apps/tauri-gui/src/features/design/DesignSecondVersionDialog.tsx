/** "Second version…": what should be different, and an optional line in the person's own words. */

import { useState, type JSX } from "react";
import type { DesignVariantAxis } from "../../app/use-design-preview-actions.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

const axes = (): ReadonlyArray<{ value: DesignVariantAxis; label: string }> => [
  { value: "layout", label: uiText("design.secondVersion.layout") },
  { value: "colors", label: uiText("design.secondVersion.colors") },
  { value: "type", label: uiText("design.secondVersion.type") },
  { value: "free", label: uiText("design.secondVersion.free") }
];

export function DesignSecondVersionDialog(props: {
  mode: ThemeMode;
  onCreate: (differ: DesignVariantAxis, message: string) => void;
  onClose: () => void;
}): JSX.Element {
  const { mode } = props;
  const [differ, setDiffer] = useState<DesignVariantAxis>("layout");
  const [message, setMessage] = useState("");
  const create = (): void => props.onCreate(differ, message.trim());
  const question = uiText("design.secondVersion.question");
  return (
    <Dialog
      mode={mode}
      title={uiText("design.secondVersion.title")}
      width={440}
      onClose={props.onClose}
      footer={
        <>
          <Button mode={mode} variant="secondary" onClick={props.onClose}>
            {uiText("design.bar.cancel")}
          </Button>
          <Button mode={mode} variant="primary" onClick={create}>
            {uiText("design.secondVersion.create")}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}
      >
        <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkSecondary }}>
          {question}
        </span>
        <SegmentedControl
          mode={mode}
          label={question}
          segments={axes().map((axis) => ({ ...axis, title: axis.label }))}
          value={differ}
          onChange={setDiffer}
        />
        <TextField
          mode={mode}
          fluid
          aria-label={uiText("design.secondVersion.own")}
          placeholder={uiText("design.secondVersion.own")}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
