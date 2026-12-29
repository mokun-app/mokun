/**
 * The scope of the picked element's style changes: it alone, or every element of its kind, with the
 * number that are left as they are.
 */

import type { JSX } from "react";
import type { DesignAlike } from "../../app/use-design-alike.js";
import { uiText } from "../../i18n/ui-text.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export function DesignAlikeScope(props: { mode: ThemeMode; alike: DesignAlike }): JSX.Element {
  const { mode, alike } = props;
  const note = { ...sizeStyle("caption"), color: paletteFor(mode).inkSecondary };
  if (alike.refusal !== null) return <span style={note}>{alike.refusal}</span>;
  const only = uiText("design.alike.onlyThis");
  const all = uiText("design.alike.all", { n: alike.count });
  return (
    <div
      style={{ display: "grid", gap: 6 }}
      onPointerEnter={() => alike.setPeeking(true)}
      onPointerLeave={() => alike.setPeeking(false)}
      onFocus={() => alike.setPeeking(true)}
      onBlur={() => alike.setPeeking(false)}
    >
      <SegmentedControl
        mode={mode}
        fill
        label={uiText("design.alike.scope")}
        segments={[
          { value: "one", label: only, title: only },
          { value: "all", label: all, title: all }
        ]}
        value={alike.all ? "all" : "one"}
        onChange={(value) => alike.setAll(value === "all")}
      />
      {alike.all && alike.kept > 0 ? (
        <span role="status" style={note}>
          {uiText("design.alike.kept", { n: alike.kept })}
        </span>
      ) : null}
    </div>
  );
}
