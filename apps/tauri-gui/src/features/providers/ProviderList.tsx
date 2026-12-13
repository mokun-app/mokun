/**
 * The master column of Settings › Providers: "All models", then the connected
 * providers in the order they were added, then "Add provider". One listbox
 * and one Tab stop; arrows, Home / End and type-ahead move inside it and the
 * detail follows at once. Return or → goes into the detail, Delete asks to
 * remove the selected provider.
 */

import type { JSX, KeyboardEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  isTypeAheadKey,
  nextListIndex,
  TYPE_AHEAD_RESET_MS,
  typeAheadIndex
} from "./provider-list-nav.js";
import { ProviderListRow } from "./ProviderListRow.js";
import type { ProviderLine } from "./provider-pane-rows.js";

export type PaneSelection = { kind: "allModels" } | { kind: "provider"; providerId: string };

export interface ProviderListItem {
  id: string;
  name: string;
  line: ProviderLine;
  inUse: boolean;
}

export interface ProviderListProps {
  mode: ThemeMode;
  items: ReadonlyArray<ProviderListItem>;
  allModelsCount: number;
  selection: PaneSelection;
  onSelect: (selection: PaneSelection) => void;
  /** Return or → on a row: focus moves into the detail. */
  onEnter: () => void;
  onAdd: () => void;
  /** Delete on the selected provider. */
  onRemove: (providerId: string) => void;
  /** Focus request from the detail (Esc / ←): the selected row takes it. */
  focusRequest: number;
}

function selectionKey(selection: PaneSelection): string {
  return selection.kind === "allModels" ? "all" : selection.providerId;
}

function itemSelection(id: string): PaneSelection {
  return id === "all" ? { kind: "allModels" } : { kind: "provider", providerId: id };
}

export function ProviderList({
  mode,
  items,
  allModelsCount,
  selection,
  onSelect,
  onEnter,
  onAdd,
  onRemove,
  focusRequest
}: ProviderListProps): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [listFocused, setListFocused] = useState(false);
  const ids = ["all", ...items.map((item) => item.id)];
  const names = [uiText("providerPane.list.allModels"), ...items.map((item) => item.name)];
  const selectedKey = selectionKey(selection);
  const current = Math.max(ids.indexOf(selectedKey), 0);

  const focusRow = (id: string): void => {
    const options = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
    for (const option of options ?? []) if (option.dataset.rowId === id) option.focus();
  };
  useEffect(() => {
    if (focusRequest > 0) focusRow(selectedKey);
    // The request counter alone moves focus; selection changes do not.
  }, [focusRequest]);

  const moveTo = (index: number): void => {
    const id = ids[index];
    if (id === undefined) return;
    onSelect(itemSelection(id));
    focusRow(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = nextListIndex(event.key, current, ids.length);
    if (target !== null) {
      event.preventDefault();
      moveTo(target);
      return;
    }
    if (event.key === "Enter" || event.key === "ArrowRight") {
      event.preventDefault();
      onEnter();
    } else if (
      (event.key === "Delete" || event.key === "Backspace") &&
      selection.kind === "provider"
    ) {
      event.preventDefault();
      onRemove(selection.providerId);
    } else if (isTypeAheadKey(event)) {
      const now = Date.now();
      const text =
        now - typed.current.at > TYPE_AHEAD_RESET_MS ? event.key : typed.current.text + event.key;
      typed.current = { text, at: now };
      const hit = typeAheadIndex(names, text, current);
      if (hit !== null) moveTo(hit);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, minWidth: 0 }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 8px 0" }}>
        <div
          ref={listRef}
          role="listbox"
          aria-label={uiText("providerPane.list.label")}
          onKeyDown={onKeyDown}
          onFocus={() => setListFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setListFocused(false);
          }}
          style={{ display: "flex", flexDirection: "column", gap: 2 }}
        >
          <ProviderListRow
            mode={mode}
            id="all"
            name={uiText("providerPane.list.allModels")}
            line={null}
            inUse={false}
            index={0}
            total={ids.length}
            selected={selectedKey === "all"}
            listFocused={listFocused}
            count={allModelsCount}
            onSelect={() => onSelect(itemSelection("all"))}
          />
          {items.length > 0 ? (
            <div
              role="group"
              aria-label={uiText("providerPane.list.connected")}
              style={{ display: "flex", flexDirection: "column", gap: 2 }}
            >
              <div
                aria-hidden="true"
                style={{ ...tierStyle(mode, "group"), padding: "12px 10px 2px" }}
              >
                {uiText("providerPane.list.connected")}
              </div>
              {items.map((item, index) => (
                <ProviderListRow
                  key={item.id}
                  mode={mode}
                  id={item.id}
                  name={item.name}
                  line={item.line}
                  inUse={item.inUse}
                  index={index + 1}
                  total={ids.length}
                  selected={selectedKey === item.id}
                  listFocused={listFocused}
                  count={allModelsCount}
                  onSelect={() => onSelect(itemSelection(item.id))}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div style={{ padding: 10 }}>
        <Button mode={mode} size="compact" onClick={onAdd}>
          <PhosphorGlyph id="plus" size={iconSizes.inline} />
          {uiText("providerPane.list.add")}
        </Button>
      </div>
    </div>
  );
}
