/**
 * The pane page's side of the system clipboard. The page itself runs in the
 * runtime's headless browser, which has none, so this webview carries the text
 * both ways: a `paste` event's text goes to the page, the page's selection
 * comes back to be written here.
 */

type ClipboardRead = Pick<DataTransfer, "getData"> | null;

/** The plain text of a `paste` event ("" for files or other formats alone). */
export function pastedText(data: ClipboardRead): string {
  return data?.getData("text/plain") ?? "";
}

/**
 * Write what `text` resolves to once it does. The write starts inside the key
 * press as a promise-backed item, so the webview counts it as that gesture
 * (WebKit refuses a write that only starts after the answer); an empty
 * answer leaves the clipboard as it was.
 */
export function writeClipboardWhenReady(text: Promise<string>): void {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  const clipboard = navigator.clipboard;
  const filled = text.then((value) => {
    if (!value) throw new Error("nothing selected");
    return value;
  });
  const typed = (): Promise<void> => filled.then((value) => clipboard.writeText(value));
  if (typeof ClipboardItem === "undefined" || !clipboard.write) {
    void typed().catch(() => undefined);
    return;
  }
  const item = new ClipboardItem({
    "text/plain": filled.then((value) => new Blob([value], { type: "text/plain" }))
  });
  void clipboard
    .write([item])
    .catch(typed)
    .catch(() => undefined);
}
