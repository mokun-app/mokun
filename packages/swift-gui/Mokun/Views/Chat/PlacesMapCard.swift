import MokunGUIKit
import AppKit
import MapKit
import SwiftUI

/// Map card for a `show_places` row (`presentation.places`): a non-interactive
/// map with numbered pins on top, the places as a list below. The runtime
/// supplies both map URLs; the Mac only geocodes `searchQuery` for the pins.
struct PlacesMapCard: View {
    let messageId: String
    let places: PlacesPresentation

    @Environment(MokunAPIService.self) private var apiService: MokunAPIService?
    @State private var model: PlacesMapModel
    @State private var position: MapCameraPosition
    @State private var hoveredIndex: Int?

    private static let mapHeight: CGFloat = 200

    init(messageId: String, places: PlacesPresentation, model: PlacesMapModel? = nil) {
        self.messageId = messageId
        self.places = places
        let model = model ?? PlacesMapModel(places: places.places)
        _model = State(initialValue: model)
        _position = State(initialValue: model.cameraTarget.map { .region($0.mapKitRegion) } ?? .automatic)
    }

    /// `AppSettings.mapLookupOnline`; on until the settings have loaded.
    private var lookupOnline: Bool { apiService?.cachedSettings?.mapLookupOnline ?? true }

    private var heading: String? {
        let title = places.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return title.isEmpty ? nil : title
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            if lookupOnline, model.showsMap { mapArea }
            if let heading {
                header(heading)
            }
            VStack(spacing: 0) {
                ForEach(Array(model.places.enumerated()), id: \.offset) { index, place in
                    if index > 0 {
                        Rectangle().fill(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid)).frame(height: 1)
                    }
                    PlaceRow(
                        number: index + 1,
                        place: place,
                        isSelected: model.selectedIndex == index,
                        isHovered: hoveredIndex == index,
                        select: { select(index) }
                    )
                    .onHover { hoveredIndex = $0 ? index : (hoveredIndex == index ? nil : hoveredIndex) }
                }
            }
            .padding(.vertical, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(shape.fill(MokunTheme.panelBackground))
        .clipShape(shape)
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .padding(.vertical, 6)
        .animation(MokunMotion.standard, value: model.showsMap)
        .onAppear {
            model.setLookupEnabled(lookupOnline)
            model.resolve()
        }
        .onChange(of: lookupOnline) { model.setLookupEnabled(lookupOnline) }
        .onDisappear {
            model.cancelPendingWork()
            hoveredIndex = nil
        }
        .onChange(of: places.places) { model.adopt(places.places) }
        .onChange(of: model.cameraTarget) { previous, target in
            guard let target else { return }
            let region = MapCameraPosition.region(target.mapKitRegion)
            // The first fit snaps; later fits (more pins, a selection) glide.
            if previous == nil {
                position = region
            } else {
                withAnimation(MokunMotion.isEnabled ? .smooth : nil) { position = region }
            }
        }
    }

    @ViewBuilder
    private var mapArea: some View {
        ZStack {
            if model.pins.isEmpty {
                MokunSkeletonBar(height: Self.mapHeight, cornerRadius: .zero, opacity: 0.5)
            } else {
                Map(position: $position, interactionModes: []) {
                    ForEach(model.pins) { pin in
                        Annotation(
                            model.places[pin.index].name,
                            coordinate: CLLocationCoordinate2D(
                                latitude: pin.coordinate.latitude,
                                longitude: pin.coordinate.longitude
                            ),
                            anchor: .center
                        ) {
                            PlaceMarker(number: pin.index + 1, isSelected: model.selectedIndex == pin.index)
                        }
                        .annotationTitles(.hidden)
                    }
                }
                .mapStyle(.standard(pointsOfInterest: .excludingAll, showsTraffic: false))
                .mapControlVisibility(.hidden)
                .transition(.opacity)
            }
        }
        .frame(height: Self.mapHeight)
        .frame(maxWidth: .infinity)
        .animation(MokunMotion.standard, value: model.pins.isEmpty)
        .overlay(alignment: .bottom) {
            Rectangle().fill(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid)).frame(height: 1)
        }
        .accessibilityHidden(true)
    }

    private func header(_ title: String) -> some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: "mappin.and.ellipse", size: 28)
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .padding(.top, 12)
        .padding(.bottom, 4)
    }

    private func select(_ index: Int) {
        withAnimation(MokunMotion.quick) { model.toggleSelection(index) }
    }
}

/// Accent pin with the place's number. The ink on the apricot fill is
/// `onAccent` (white on apricot is ~2:1).
private struct PlaceMarker: View {
    let number: Int
    let isSelected: Bool

    var body: some View {
        Text("\(number)")
            .font(MokunType.chrome(MokunType.caption, weight: .bold))
            .foregroundStyle(MokunTheme.onAccent)
            .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
            .background(Circle().fill(MokunTheme.accentFill))
            .overlay(Circle().stroke(MokunTheme.panelBackground, lineWidth: 2))
            .shadow(color: MokunTheme.ink.opacity(MokunOpacity.tintStrong), radius: 2, y: 1)
            .scaleEffect(isSelected ? 1.25 : 1)
            .animation(MokunMotion.quick, value: isSelected)
    }
}

private struct PlaceRow: View {
    let number: Int
    let place: PlacePresentation
    let isSelected: Bool
    let isHovered: Bool
    let select: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        HStack(spacing: 10) {
            Text("\(number)")
                .font(MokunType.chrome(MokunType.caption, weight: .bold))
                .foregroundStyle(MokunTheme.onAccent)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .background(Circle().fill(MokunTheme.accentFill))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(place.name)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if let note = place.note, !note.isEmpty {
                    Text(note)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }
                if let address = place.address, !address.isEmpty {
                    Text(address)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 6) {
                mapButton("Apple Maps", url: place.appleMapsUrl)
                mapButton("Google Maps", url: place.googleMapsUrl)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
        .background(shape.fill(fill))
        .padding(.horizontal, 4)
        .mokunTapAction(perform: select)
        .animation(MokunMotion.quick, value: isHovered)
        .animation(MokunMotion.quick, value: isSelected)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityAction(named: "Show on map", select)
    }

    private var fill: Color {
        if isSelected { return MokunTheme.accent.opacity(MokunOpacity.tint) }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : .clear
    }

    private func mapButton(_ title: LocalizedStringKey, url: String) -> some View {
        Button(title) { open(url) }
            .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
    }

    private func open(_ value: String) {
        guard let url = URL(string: value), url.scheme == "https" else { return }
        NSWorkspace.shared.open(url)
    }
}
