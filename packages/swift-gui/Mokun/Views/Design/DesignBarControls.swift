import SwiftUI

/// Whether there is a design of one's own yet. An untouched starter is a hidden draft, so it is no page.
/// The one condition the Design bar's edit, export, present, share and device controls read.
enum DesignBarGate {
    /// Why those controls wait; nil when there is a design to act on.
    static func reason(hasPage: Bool) -> String? {
        hasPage ? nil : String(localized: "Available once the first page is written")
    }
}

extension DesignTabStore {
    var barLock: String? { DesignBarGate.reason(hasPage: selectedPage != nil) }
}

/// Where choosing a phone, tablet or desktop changes what is seen
/// (`contracts/design-preview-devices.json`, `fixedCanvasMedia`; Tauri `deviceChoiceApplies`).
enum DesignDeviceChoice {
    static let fixedCanvasMedia: Set<String> = ["deck", "document", "resume", "animation"]

    /// A chosen device keeps its control whatever the page is, so it can be taken back.
    static func applies(medium: String?, unitKind: DesignUnitKind?, device: String) -> Bool {
        if device != DesignPreviewDevice.fit.id { return true }
        return unitKind != .deck && !fixedCanvasMedia.contains(medium ?? "")
    }
}

extension DesignExportFormat {
    /// What the file is for, under its name in the Export list.
    var purpose: String {
        switch self {
        case .pdf: return String(localized: "to print or send")
        case .png: return String(localized: "as a picture")
        case .html: return String(localized: "opens in any browser")
        case .zip: return String(localized: "all files, for your web host")
        case .pptx: return String(localized: "edit in PowerPoint")
        case .pptxImage: return String(localized: "looks as here, not editable")
        case .mp4: return String(localized: "a video that plays anywhere")
        case .gif: return String(localized: "a short loop for chats and websites")
        case .webm: return String(localized: "a small video for websites")
        case .wav: return String(localized: "only the sound")
        }
    }
}

/// The device the page renders at, in sight on the bar.
struct DesignDeviceControl: View {
    let device: String
    /// Why there is no page to look at yet (`DesignBarGate`).
    var lock: String?
    let onDevice: (String) -> Void

    var body: some View {
        MokunSegmentedControl(
            segments: DesignPreviewDevice.all.map { .init(value: $0.id, systemImage: $0.systemImage, help: .verbatim(lock ?? $0.title)) },
            selection: DesignPreviewDevice.named(device).id,
            accessibilityLabel: "Device",
            onSelect: onDevice
        )
        .disabled(lock != nil)
        .help(lock ?? "")
    }
}

/// The zoom's own menu, titled with how large the page is drawn. Where the device control has no room
/// on the bar, its choices head this menu.
struct DesignZoomMenu: View {
    /// The device choices to list above the zoom; nil while the bar shows them itself or none apply.
    let foldedDevice: (id: String, onDevice: (String) -> Void)?
    let zoom: DesignCanvasZoom
    let shownZoom: Double?
    let onZoom: (DesignCanvasZoom) -> Void

    /// "Fit · 64%" while fitting, else the percentage.
    static func title(zoom: DesignCanvasZoom, shownZoom: Double?) -> String {
        if zoom == .fit { return DesignPreviewDevice.title(device: DesignPreviewDevice.fit.id, zoom: shownZoom) }
        guard let shownZoom, shownZoom > 0 else { return zoom.label }
        return DesignCanvasZoom.percent(shownZoom)
    }

    var body: some View {
        MokunToolbarLabelMenu(
            title: .verbatim(Self.title(zoom: zoom, shownZoom: shownZoom)),
            help: "Zoom · ⌘+ ⌘− ⌘0 in the page"
        ) {
            if let foldedDevice {
                DesignDeviceRows(device: foldedDevice.id, zoom: zoom, onDevice: foldedDevice.onDevice, onZoom: onZoom)
            } else {
                DesignZoomRows(zoom: zoom, onZoom: onZoom)
            }
        }
    }
}
