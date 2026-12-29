/** Text for the clipboard of the machine the person sits at, over OSC 52. */

export function copyText(terminal: { write(data: string): void }, text: string): void {
  terminal.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
}
