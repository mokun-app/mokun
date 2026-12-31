/** "Add to chat" under the text selected in a terminal, and the same as a menu on a right click. */

import type { JSX, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import { focusComposer } from "../shell/document-commands.js";
import { elevation, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  placeInside,
  terminalSelectionFile,
  type TerminalSelection
} from "./terminal-selection.js";
import type { TerminalShell } from "./terminal-shell.js";

/** Space between the selection and its button. @provenance design */
const GAP = 4;

interface Props {
  mode: ThemeMode;
  shell: TerminalShell;
  /** The box the screen fills; the button stays inside it. */
  hostRef: RefObject<HTMLElement | null>;
  onAdd: (file: File) => void;
}

function useTerminalSelection(shell: TerminalShell): TerminalSelection | null {
  const [selection, setSelection] = useState<TerminalSelection | null>(null);
  useEffect(() => {
    setSelection(shell.selection());
    return shell.onSelection(() => setSelection(shell.selection()));
  }, [shell]);
  return selection;
}

export function TerminalSelectionButton({
  mode,
  shell,
  hostRef,
  onAdd
}: Props): JSX.Element | null {
  const selection = useTerminalSelection(shell);
  const buttonRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const host = hostRef.current;
    const button = buttonRef.current;
    if (!selection || !host || !button) return;
    setPlace({
      left: host.offsetLeft + placeInside(selection.left, button.offsetWidth, host.clientWidth),
      top: host.offsetTop + placeInside(selection.top + GAP, button.offsetHeight, host.clientHeight)
    });
  }, [selection, hostRef]);

  useEffect(
    () =>
      shell.onSelectionMenu((at) => {
        if (shell.selection()) setMenu(at);
      }),
    [shell]
  );

  if (!selection) return null;
  const add = (): void => {
    onAdd(terminalSelectionFile(selection.text));
    shell.clearSelection();
    focusComposer(document);
  };
  const label = uiText("inspector.terminal.addToChat");
  return (
    <>
      <div
        ref={buttonRef}
        style={{ position: "absolute", ...place, boxShadow: elevation("popover") }}
      >
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          // The press must not take the focus, and with it the selection, from the screen.
          onMouseDown={(event) => event.preventDefault()}
          onClick={add}
        >
          {label}
        </Button>
      </div>
      {menu ? (
        <ContextMenu
          mode={mode}
          label={label}
          {...menu}
          entries={[{ kind: "item", id: "add", label, onSelect: add }]}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </>
  );
}
