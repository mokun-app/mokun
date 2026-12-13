/**
 * Place card for a `show_places` row (runtime `agent/presentation/places.ts`):
 * a live map on top when the runtime resolved coordinates (`PlacesMap`), a
 * header with a map glyph and title, then a numbered list — accent badge,
 * name, note, address — each with "Apple Maps" / "Google Maps" buttons that
 * hand the runtime's URL to the OS. A row click selects its pin. Without
 * coordinates (lookup off, nothing found, no WebGL) the card is the list. It
 * replaces the tool step like the e-mail card does (GUI-Design-Rules P5, S1,
 * C1, V1).
 */

import type { JSX } from "react";
import { useMemo, useState } from "react";
import type { PlaceView, PlacesResolveReply, PlacesView } from "../../domain/places.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PlacesMap, PLACES_MAP_HEIGHT, type MapPin } from "./PlacesMap.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { usePlaceCoordinates } from "./use-place-coordinates.js";

export interface PlacesActions {
  /** Hand an https map URL to the OS opener (a failed open is the opener's to handle). */
  open: (url: string) => void;
  /** `resolvePlaces`: the coordinates of this message's places. Absent: no map. */
  resolve?: (messageId: string) => Promise<PlacesResolveReply>;
  /** Opens Settings where the online lookup is switched. */
  openSettings?: () => void;
}

export interface PlacesCardProps {
  mode: ThemeMode;
  /** The tool message's id: the key of the coordinate lookup. */
  messageId?: string | undefined;
  places: PlacesView;
  actions?: PlacesActions | undefined;
}

function PlaceRow({
  mode,
  number,
  place,
  selected,
  onSelect,
  onOpen
}: {
  mode: ThemeMode;
  number: number;
  place: PlaceView;
  selected: boolean;
  /** Present only for a row whose pin is on the map. */
  onSelect: (() => void) | undefined;
  onOpen: ((url: string) => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const platform = useUiPlatform();
  // Apple Maps on the web needs an Apple sign-in flow; only Apple's own platform gets the entry.
  const apps = [
    ...(platform === "macos"
      ? [{ name: uiText("chat.places.appleMaps"), url: place.appleMapsUrl }]
      : []),
    { name: uiText("chat.places.googleMaps"), url: place.googleMapsUrl }
  ];
  const line = {
    ...sizeStyle("caption"),
    color: palette.inkMuted,
    overflowWrap: "anywhere"
  } as const;
  const text = (
    <>
      <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>{place.name}</div>
      {place.note ? <div style={line}>{place.note}</div> : null}
      {place.address ? <div style={line}>{place.address}</div> : null}
    </>
  );
  return (
    <li
      className="cx-hover-row"
      aria-current={selected ? "true" : undefined}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "10px 12px",
        background: selected ? withAlpha(palette.accent, 0.08) : undefined
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 24,
          height: 24,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "50%",
          background: palette.accentFill,
          color: palette.onAccent,
          ...sizeStyle("badge", "bold")
        }}
      >
        {number}
      </span>
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          style={{
            flex: 1,
            minWidth: 0,
            padding: 0,
            border: "none",
            background: "none",
            font: "inherit",
            textAlign: "left",
            cursor: "default"
          }}
        >
          {text}
        </button>
      ) : (
        <div style={{ flex: 1, minWidth: 0 }}>{text}</div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
        {apps.map((app) =>
          /^https:\/\//i.test(app.url) ? (
            <Button
              key={app.name}
              mode={mode}
              size="compact"
              variant="secondary"
              disabled={!onOpen}
              aria-label={uiText("chat.places.openPlaceIn", { place: place.name, app: app.name })}
              onClick={() => onOpen?.(app.url)}
            >
              {app.name}
            </Button>
          ) : null
        )}
      </div>
    </li>
  );
}

function LookupNotice({
  mode,
  onOpenSettings
}: {
  mode: ThemeMode;
  onOpenSettings: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 6,
        padding: "6px 12px",
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span>{uiText("chat.places.lookupNotice")}</span>
      {onOpenSettings ? (
        <button
          type="button"
          onClick={onOpenSettings}
          style={{
            padding: 0,
            border: "none",
            background: "none",
            font: "inherit",
            color: palette.accent,
            cursor: "default",
            textDecoration: "underline"
          }}
        >
          {uiText("chat.places.lookupSettings")}
        </button>
      ) : null}
    </div>
  );
}

export function PlacesCard({ mode, messageId, places, actions }: PlacesCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const open = actions?.open;
  const { mapLookupOnline } = useChatAppearancePrefs();
  const lookup = usePlaceCoordinates({
    messageId,
    count: places.places.length,
    resolve: actions?.resolve,
    enabled: mapLookupOnline
  });
  const [mapFailed, setMapFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const coordinates = lookup.status === "ready" ? lookup.coordinates : undefined;
  const pins = useMemo(
    () =>
      (coordinates ?? []).flatMap((coordinate, index): MapPin[] => {
        const place = places.places[index];
        return coordinate && place ? [{ ...coordinate, index, name: place.name }] : [];
      }),
    [coordinates, places.places]
  );
  const showMap = !mapFailed && (lookup.status === "loading" || pins.length > 0);
  const pinned = new Set(pins.map((pin) => pin.index));
  const notice =
    lookup.status !== "idle" && !(lookup.status === "none" && lookup.reason === "disabled");

  return (
    <div
      data-places=""
      style={{
        margin: "8px 0",
        borderRadius: radii.card,
        background: withAlpha(palette.panelBackground, 0.92),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        overflow: "hidden"
      }}
    >
      {showMap && pins.length > 0 ? (
        <PlacesMap
          mode={mode}
          pins={pins}
          selected={selected}
          onSelect={setSelected}
          onFailed={() => setMapFailed(true)}
          onOpenUrl={open}
        />
      ) : showMap ? (
        <div
          aria-hidden="true"
          className="cx-skeleton"
          style={{ height: PLACES_MAP_HEIGHT, background: palette.panelMuted }}
        />
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
        <IconTile mode={mode} glyph="map-trifold" size={tileSizes.md} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
            {places.title ?? uiText("chat.places.title")}
          </div>
          {places.region ? (
            <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{places.region}</div>
          ) : null}
        </div>
      </div>
      <Divider mode={mode} />
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {places.places.map((place, index) => (
          <PlaceRow
            key={`${index}-${place.name}`}
            mode={mode}
            number={index + 1}
            place={place}
            selected={showMap && selected === index}
            onSelect={showMap && pinned.has(index) ? () => setSelected(index) : undefined}
            onOpen={open}
          />
        ))}
      </ol>
      {notice ? <LookupNotice mode={mode} onOpenSettings={actions?.openSettings} /> : null}
    </div>
  );
}
