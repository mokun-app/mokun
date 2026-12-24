/**
 * The master column of Settings › Providers: "All models", then the connected
 * providers as "Self-hosted" and "Cloud" (the order they were added inside
 * each); "Add provider" follows the last row. One listbox
 * and one Tab stop; arrows, Home / End and type-ahead move inside it and the
 * detail follows at once. Return or → goes into the detail, Delete asks to
 * remove the selected provider.
 */

import type { JSX, KeyboardEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  isTypeAheadKey,
  nextListIndex,
  TYPE_AHEAD_RESET_MS,
  typeAheadIndex
} from "./provider-list-nav.js";
import { ProviderListRow } from "./ProviderListRow.js";
import type { ProviderLine } from "./provider-pane-rows.js";
import { QuietActionRow } from "../sessions/ChatTreeParts.js";

export type PaneSelection = { kind: "allModels" } | { kind: "provider"; providerId: string };

export interface ProviderListItem {
  id: string;
  name: string;
  line: ProviderLine | null;
  offline: boolean;
  selfHosted: boolean;
  count: number;
}

/** The groups as shown: self-hosted first, then cloud; an empty group has no header. */
export function listGroups(
  items: ReadonlyArray<ProviderListItem>
): Array<{ key: "selfHosted" | "cloud"; items: ProviderListItem[] }> {
  return [
    { key: "selfHosted" as const, items: items.filter((item) => item.selfHosted) },
    { key: "cloud" as const, items: items.filter((item) => !item.selfHosted) }
  ].filter((group) => group.items.length > 0);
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

/** The list's own row geometry (`ProviderListRow`), so the add row sits on the same edges. @provenance design */
const ADD_ROW = { height: 28, insetX: 10, glyphWidth: 18 } as const;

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
  const groups = listGroups(items);
  const shown = groups.flatMap((group) => group.items);
  const ids = ["all", ...shown.map((item) => item.id)];
  const names = [uiText("providerPane.list.allModels"), ...shown.map((item) => item.name)];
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
      <div style={{ flex: "0 1 auto", minHeight: 0, overflowY: "auto", padding: "4px 8px 0" }}>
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
            index={0}
            total={ids.length}
            selected={selectedKey === "all"}
            listFocused={listFocused}
            count={allModelsCount}
            onSelect={() => onSelect(itemSelection("all"))}
          />
          {groups.map((group) => {
            const label = uiText(`providerPane.list.${group.key}`);
            return (
              <div
                key={group.key}
                role="group"
                aria-label={label}
                style={{ display: "flex", flexDirection: "column", gap: 2 }}
              >
                <div
                  aria-hidden="true"
                  style={{ ...tierStyle(mode, "group"), padding: "12px 10px 2px" }}
                >
                  {label}
                </div>
                {group.items.map((item) => (
                  <ProviderListRow
                    key={item.id}
                    mode={mode}
                    id={item.id}
                    name={item.name}
                    line={item.line}
                    offline={item.offline}
                    index={ids.indexOf(item.id)}
                    total={ids.length}
                    selected={selectedKey === item.id}
                    listFocused={listFocused}
                    count={item.count}
                    onSelect={() => onSelect(itemSelection(item.id))}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ padding: "10px 8px" }}>
        <QuietActionRow
          mode={mode}
          glyph="plus"
          label={uiText("providerPane.list.add")}
          metrics={ADD_ROW}
          onClick={onAdd}
        />
      </div>
    </div>
  );
}
