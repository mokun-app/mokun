/** A title that opens and closes what belongs to it. Swift: `DisclosureGroup`, `InspectorDisclosure`. */

import type { JSX, ReactNode } from "react";
import { paletteFor, sizeStyle, type ThemeMode } from "../theme/tokens.js";

export function Disclosure({
  mode,
  title,
  startsOpen = false,
  children
}: {
  mode: ThemeMode;
  title: string;
  startsOpen?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <details open={startsOpen}>
      <summary
        style={{
          cursor: "default",
          ...sizeStyle("body", "semibold"),
          color: paletteFor(mode).inkSecondary
        }}
      >
        {title}
      </summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 32, paddingTop: 16 }}>
        {children}
      </div>
    </details>
  );
}
