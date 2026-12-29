// DesignPreviewDisplay.swift
// Device views and zoom of the native Design preview — client presentation
// (contracts/design-preview-devices.json, shared with Tauri and pinned by
// DesignPreviewDisplayTests). `fit` lays the page out at the preview slot's
// size; a device pins the page's CSS viewport to a phone, tablet or desktop
// (a mobile user agent for the touch devices — WebKit has no touch emulation
// on the Mac). The zoom scales what is drawn: without a device the page lays
// out at slot ÷ zoom (a narrower layout, like a browser's page zoom); with a
// device the layout stays the device's and is drawn at the zoom, or scaled to
// fit inside the slot under `fit`. The web view applies `scale` as its page
// zoom, so input and scrolling stay native.

import CoreGraphics
import Foundation

struct DesignPreviewDevice: Equatable, Identifiable {
    let id: String
    let title: String
    let systemImage: String
    /// The device's CSS viewport; nil for `fit` (the slot).
    let size: CGSize?
    /// Touch device: mobile user agent.
    let mobile: Bool

    static let fit = DesignPreviewDevice(id: "fit", title: String(localized: "Fit window"), systemImage: "rectangle.dashed", size: nil, mobile: false)
    static let phone = DesignPreviewDevice(
        id: "phone", title: String(localized: "Phone"), systemImage: "iphone", size: CGSize(width: 390, height: 844), mobile: true
    )
    static let tablet = DesignPreviewDevice(
        id: "tablet", title: String(localized: "Tablet"), systemImage: "ipad", size: CGSize(width: 820, height: 1180), mobile: true
    )
    static let desktop = DesignPreviewDevice(
        id: "desktop", title: String(localized: "Desktop"), systemImage: "desktopcomputer", size: CGSize(width: 1280, height: 800), mobile: false
    )

    /// The device menu's order.
    static let all: [DesignPreviewDevice] = [.fit, .phone, .tablet, .desktop]

    static func named(_ id: String) -> DesignPreviewDevice { all.first { $0.id == id } ?? .fit }

    /// The user agent a touch device's page sees.
    static let mobileUserAgent =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"

    /// "Fit · 64%" — the device and how large the page is drawn.
    static func title(device: String, zoom: Double?) -> String {
        let entry = named(device)
        let name = entry.id == "fit" ? DesignCanvasZoom.fit.label : entry.title
        guard let zoom, zoom > 0 else { return name }
        return "\(name) · \(DesignCanvasZoom.percent(zoom))"
    }
}

/// The device and zoom each design was left with, for this run of the app.
struct DesignViewChoices {
    private var choices: [String: (device: DesignPreviewDevice, zoom: DesignCanvasZoom)] = [:]

    @MainActor
    mutating func keep(_ host: DesignPreviewHost, for designId: String?) {
        guard let designId else { return }
        choices[designId] = (host.device, host.zoom)
    }

    /// For a preview just reset, before it loads a page: a design never viewed keeps the defaults.
    @MainActor
    func restore(_ host: DesignPreviewHost, for designId: String?) {
        guard let choice = designId.flatMap({ choices[$0] }) else { return }
        host.device = choice.device
        host.zoom = choice.zoom
    }
}

/// How the page is laid out and drawn in the preview slot.
struct DesignPreviewDisplay: Equatable {
    /// The page's CSS viewport.
    let viewport: CGSize
    /// Drawn points per page CSS px (the web view's page zoom).
    let scale: Double
    let mobile: Bool

    /// The web view's frame in the slot.
    var frameSize: CGSize { CGSize(width: viewport.width * scale, height: viewport.height * scale) }

    /// A deck page's design canvas (`design-pack/parts/deck-stage.html`); the page scales it to its window.
    static let deckStage = CGSize(width: 1920, height: 1080)

    /// How large the page's own content is drawn per design px: `scale`, times the
    /// deck stage's fit to the viewport when the page is a deck.
    func shownScale(deck: Bool) -> Double {
        guard deck else { return scale }
        return scale * Double(min(viewport.width / Self.deckStage.width, viewport.height / Self.deckStage.height))
    }

    /// The smallest CSS viewport a zoomed `fit` page gets.
    static let minimumViewport: CGFloat = 120

    static func resolve(slot: CGSize, device: DesignPreviewDevice, zoom: DesignCanvasZoom) -> DesignPreviewDisplay {
        let slot = CGSize(width: max(slot.width, 1), height: max(slot.height, 1))
        guard let size = device.size else {
            guard case .scale(let scale) = zoom, scale != 1 else {
                return DesignPreviewDisplay(viewport: slot, scale: 1, mobile: false)
            }
            let viewport = CGSize(
                width: max(minimumViewport, (slot.width / scale).rounded()),
                height: max(minimumViewport, (slot.height / scale).rounded())
            )
            return DesignPreviewDisplay(viewport: viewport, scale: scale, mobile: false)
        }
        let scale: Double
        switch zoom {
        case .fit: scale = (min(slot.width / size.width, slot.height / size.height) * 1000).rounded() / 1000
        case .scale(let fixed): scale = fixed
        }
        return DesignPreviewDisplay(viewport: size, scale: max(scale, 0.01), mobile: device.mobile)
    }
}

/// The canvas zoom: fit the page to the slot, or a fixed scale. ⌘+ / ⌘−
/// in the page step through `steps` (the page agent reports the keys).
enum DesignCanvasZoom: Hashable {
    case fit
    case scale(Double)

    /// The fixed choices of the "Fit ▾" menu.
    static let steps: [Double] = [0.5, 0.75, 1, 1.5, 2]
    static let range: ClosedRange<Double> = 0.25...3

    /// A fixed scale, clamped to `range`.
    static func clamped(_ scale: Double) -> DesignCanvasZoom {
        .scale(min(max(scale, range.lowerBound), range.upperBound))
    }

    /// A scale as people read it ("50%", "50 %" where the language spaces it): the one formatter of the bar's title and the menu.
    static func percent(_ scale: Double, locale: Locale = .current) -> String {
        scale.formatted(.percent.precision(.fractionLength(0)).locale(locale))
    }

    var label: String {
        switch self {
        case .fit: return String(localized: "Fit", comment: "Preview zoom: fit to window")
        case .scale(let scale): return Self.percent(scale)
        }
    }

    /// The next step up or down from the current zoom; fit starts from the
    /// scale the page is drawn at (`effective`), else from 100 %.
    func stepped(up: Bool, effective: Double?) -> DesignCanvasZoom {
        let current: Double
        switch self {
        case .fit: current = effective ?? 1
        case .scale(let scale): current = scale
        }
        let tolerance = 0.001
        let next = up
            ? Self.steps.first { $0 > current + tolerance } ?? Self.steps.last!
            : Self.steps.last { $0 < current - tolerance } ?? Self.steps.first!
        return .scale(next)
    }

    /// The page agent's zoom key (the page had focus): `in`, `out`, or —
    /// ⌘0 `reset` and ⌘9 `fit` — fit (Tauri `design-zoom.ts` does the same).
    func forAgentKey(_ key: String, effective: Double?) -> DesignCanvasZoom? {
        switch key {
        case "in": return stepped(up: true, effective: effective)
        case "out": return stepped(up: false, effective: effective)
        case "reset", "fit": return .fit
        default: return nil
        }
    }
}

/// The zoom chords of the page agent (`zoomKeyOf`), which the View menu's commands send too.
enum DesignZoomKey: String {
    case `in`, out, reset, fit
}
