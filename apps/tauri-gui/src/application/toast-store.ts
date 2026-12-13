/**
 * The toast's single slot — Swift `MokunToastMessage` / `showToast`: message,
 * error flag, optional action; a new toast replaces the old one and leaves
 * after `transientMs.toast` (`toastWithAction` when it offers an action).
 */

import { transientMs } from "../ui/theme/tokens.js";

export interface ToastMessage {
  id: number;
  text: string;
  isError: boolean;
  action?: { title: string; run: () => void };
}

type Listener = () => void;

let current: ToastMessage | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function dismissToast(): void {
  clearTimeout(timer);
  current = null;
  emit();
}

/** `isError` is explicit so a benign confirmation never wears the warning glyph. */
export function showToast(
  text: string,
  options: { isError: boolean; action?: { title: string; run: () => void } }
): void {
  clearTimeout(timer);
  const message: ToastMessage = { id: nextId++, text, isError: options.isError };
  if (options.action) message.action = options.action;
  current = message;
  const id = message.id;
  timer = setTimeout(
    () => {
      if (current?.id === id) dismissToast();
    },
    message.action ? transientMs.toastWithAction : transientMs.toast
  );
  emit();
}

export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentToast(): ToastMessage | null {
  return current;
}
