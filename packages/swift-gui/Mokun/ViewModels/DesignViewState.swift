// DesignViewState.swift
// What a design viewer shows when the user sends something from it — the
// version of the page, the deck slide, the film's moment, the device preset
// (`view` of `admitDesignElementReference` and `requestDesignAction`, runtime
// `design/design-view-state.ts`, which validates and words it onto the page
// line of the reference). The Design preview and the chat Canvas read it from
// the same host, so "this", "slide 4" and "on mobile" resolve in both.
// Mirrors Tauri `domain/design-view-state.ts`.

import Foundation

struct DesignViewState: Equatable {
    /// The deck slide on screen, zero-based, with the deck's length.
    struct Slide: Equatable {
        var index: Int
        var total: Int?
        var title: String?
    }

    /// A motion page's film: seconds into it and the scene that moment falls in.
    struct Film: Equatable {
        var time: Double
        var scene: String?
    }

    /// The device preset the preview is framed as, in CSS px.
    struct Device: Equatable {
        var name: String
        var width: Int?
        var height: Int?
    }

    /// The `runId` of the earlier version on screen; nil while the current file shows.
    var version: String?
    var slide: Slide?
    var motion: Film?
    var device: Device?

    var isEmpty: Bool { version == nil && slide == nil && motion == nil && device == nil }

    /// The `view` object of the request; empty when the viewer shows nothing worth naming
    /// (a request always sends it, so an older client and a bare page read alike).
    var wireValue: [String: Any] {
        var value: [String: Any] = [:]
        if let version { value["version"] = version }
        if let slide {
            var entry: [String: Any] = ["index": slide.index]
            if let total = slide.total { entry["total"] = total }
            if let title = slide.title, !title.isEmpty { entry["title"] = title }
            value["slide"] = entry
        }
        if let motion {
            var entry: [String: Any] = ["time": (motion.time * 100).rounded() / 100]
            if let scene = motion.scene, !scene.isEmpty { entry["scene"] = scene }
            value["motion"] = entry
        }
        if let device {
            var entry: [String: Any] = ["name": device.name]
            if let width = device.width, let height = device.height {
                entry["width"] = width
                entry["height"] = height
            }
            value["device"] = entry
        }
        return value
    }

    /// What `host` shows now. `version` is the earlier version the viewer shows, if any.
    @MainActor
    static func current(of host: DesignPreviewHost?, version: String?) -> DesignViewState {
        guard let host else { return DesignViewState(version: version) }
        return DesignViewState(
            version: version,
            slide: host.deckPosition.map { Slide(index: $0.index, total: $0.total, title: nil) },
            motion: host.motionMoment.map { Film(time: $0.at, scene: $0.scene) },
            device: Device(of: host.device)
        )
    }
}

extension DesignViewState.Device {
    /// A preset as the model reads it; `fit` (the window's own size) names no device.
    init?(of device: DesignPreviewDevice) {
        guard device.id != DesignPreviewDevice.fit.id else { return nil }
        // English, like the rest of the reference: the model reads it, the user does not.
        let name: String
        switch device.id {
        case DesignPreviewDevice.phone.id: name = "Phone"
        case DesignPreviewDevice.tablet.id: name = "Tablet"
        default: name = "Desktop"
        }
        self.name = name
        width = device.size.map { Int($0.width) }
        height = device.size.map { Int($0.height) }
    }
}
