/**
 * The e-mail draft's body: the chat's markdown rendering while it is read,
 * the raw textarea while it is edited (focus in, blur out). An empty body is
 * always the textarea so its placeholder invites writing.
 */

import { useLayoutEffect, useRef, useState, type JSX } from "react";
import { typeScale, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";

const textareaReset = {
  flex: "none",
  width: "100%",
  padding: 0,
  border: "none",
  background: "transparent",
  fontFamily: "inherit",
  ...sizeStyle("body"),
  resize: "none",
  overflow: "hidden",
  lineHeight: 1.5
} as const;

export function EmailDraftBody({
  mode,
  value,
  label,
  placeholder,
  color,
  onChange
}: {
  mode: ThemeMode;
  value: string;
  label: string;
  placeholder: string;
  color: string;
  onChange: (value: string) => void;
}): JSX.Element {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const focusOnEdit = useRef(false);
  const showEditor = editing || value.trim().length === 0;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
    if (focusOnEdit.current) {
      focusOnEdit.current = false;
      element.focus();
    }
  }, [value, showEditor]);

  if (!showEditor) {
    const edit = (): void => {
      focusOnEdit.current = true;
      setEditing(true);
    };
    return (
      <div
        role="textbox"
        aria-readonly="true"
        aria-label={label}
        data-email-body="rendered"
        tabIndex={0}
        style={{ cursor: "text", color }}
        onFocus={edit}
        onClick={(event) => {
          if (!(event.target as Element).closest("a")) edit();
        }}
      >
        <MarkdownRenderer mode={mode} text={value} fontSize={typeScale.body} />
      </div>
    );
  }
  return (
    <textarea
      ref={ref}
      aria-label={label}
      rows={6}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => setEditing(false)}
      style={{ ...textareaReset, color }}
    />
  );
}
