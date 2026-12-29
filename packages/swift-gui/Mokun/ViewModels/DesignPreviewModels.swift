// DesignPreviewModels.swift
// Wire readers for the Design tab's preview:
// the preview list (`listChatArtifactPreviews`), the design actions the
// runtime words (`requestDesignAction`) and the export formats the runtime
// offers per unit (`/api/artifacts/…?export=`). Tolerant shape checks only —
// the runtime owns every rule. Mirrors Tauri `domain/design-catalog.ts`.

import Foundation

/// What an async design action was started on: the chat that wrote the page,
/// its ref and the version of it the preview shows. Captured when the action
/// starts; its answer applies only while the preview still shows the same
/// page (a chat belongs to one project, so a switch of project changes it
/// too) or shows another version of it. One value for every store — an answer
/// that arrives after the user moved on is dropped, never written onto the new page.
struct DesignActionTarget: Hashable {
    let sessionId: String
    let ref: String
    /// The earlier version History shows; nil = the current file.
    var version: String?

    init(sessionId: String, ref: String, version: String? = nil) {
        self.sessionId = sessionId
        self.ref = ref
        self.version = version
    }

    func samePage(as other: DesignActionTarget?) -> Bool {
        other.map { $0.sessionId == sessionId && $0.ref == ref && $0.version == version } ?? false
    }
}

/// Why an action on the shown page is unavailable: the reason a disabled row
/// or button gives. Actions act on the current file, so while History shows
/// an earlier version, or the preview shows the draft of a page still being
/// written, they wait; the ones that put Mokun to work also wait while it is
/// working.
enum DesignActionGate {
    static func reason(viewingEarlier: Bool, drafting: Bool = false, running: Bool = false) -> String? {
        if viewingEarlier {
            return String(localized: "Back to the current version first — this acts on the current file", comment: "Design: why an action is disabled")
        }
        if drafting {
            return String(localized: "Mokun is still writing this page — try again when it is saved", comment: "Design: why an action is disabled")
        }
        if running {
            return String(localized: "Mokun is working — try again when it has finished", comment: "Design: why an action is disabled")
        }
        return nil
    }
}

struct DesignPreviewPage: Equatable, Identifiable {
    /// The chat that wrote the page; refs are relative to its folder.
    let sessionId: String
    let ref: String
    let absolutePath: String
    let title: String?
    let modifiedAt: Double
    /// What changed in the design's source since the page was written; nil = up to date (report only).
    var drift: DesignPageDrift? = nil
    /// The design medium the runtime judges the page as (`medium` of the listing: the Design
    /// project's output type, else what the page declares); nil for a page that declares none.
    var medium: String? = nil
    /// The runtime says the page can go to Design (`canOpenInDesign`, the rule file cards share).
    var canOpenInDesign = false
    /// Where the page was copied from and at which version (`lineage` of the listing); nil when it is no copy.
    var lineage: ArtifactLineage? = nil
    /// Whether the copy's source changed or vanished, or its copies changed (`lineageFacts` of the listing); nil when nothing differs.
    var lineageFacts: ArtifactLineageFacts? = nil

    /// Refs repeat across chats of one project; the chat makes them unique.
    var id: String { "\(sessionId)/\(ref)" }
    var label: String { title ?? DesignPreviewPage.fileName(ref) }

    static func fileName(_ ref: String) -> String {
        ref.split(separator: "/").last.map(String.init) ?? ref
    }
}

/// What an artifact folder is, as the runtime names it.
enum DesignUnitKind: String, Equatable {
    case deck, film, page
}

/// One artifact folder of one chat; its pages are variants (runtime order).
struct DesignPreviewUnit: Equatable, Identifiable {
    /// The chat whose folder holds the pages (the project listing spans every chat).
    let sessionId: String
    let unit: String
    let modifiedAt: Double
    let pages: [DesignPreviewPage]
    /// The formats the runtime offers for this unit (C2: a deck exports to
    /// PowerPoint, a website does not); nil from older runtimes — every format.
    var exports: [DesignExportFormat]?
    /// What the folder is (runtime `kind`): where the design opens (`DesignOpenView`); a page from older runtimes.
    var kind: DesignUnitKind = .page

    var id: String { "\(sessionId)/\(unit)" }

    /// What the Share menu offers, in the runtime's order.
    var offeredExports: [DesignExportFormat] { exports ?? DesignExportFormat.stillFormats }

    /// The unit's name as people read it: the folder's last segment.
    var label: String { DesignPreviewPage.fileName(unit) }

    /// Reads a `listChatArtifactPreviews` result; units without pages drop out.
    static func decodeList(_ value: Any?) -> [DesignPreviewUnit] {
        let units = (value as? [String: Any])?["units"] as? [[String: Any]] ?? []
        return units.compactMap { unit in
            guard let name = unit["unit"] as? String, !name.isEmpty,
                  let rawPages = unit["pages"] as? [[String: Any]] else { return nil }
            let sessionId = unit["sessionId"] as? String ?? ""
            let pages = rawPages.compactMap { page -> DesignPreviewPage? in
                guard let ref = page["ref"] as? String, !ref.isEmpty,
                      let path = page["absolutePath"] as? String, !path.isEmpty else { return nil }
                let title = page["title"] as? String
                return DesignPreviewPage(
                    sessionId: sessionId,
                    ref: ref,
                    absolutePath: path,
                    title: title?.isEmpty == false ? title : nil,
                    modifiedAt: (page["modifiedAt"] as? NSNumber)?.doubleValue ?? 0,
                    drift: DesignPageDrift.decode(page["drift"]),
                    medium: (page["medium"] as? String)?.nilIfEmpty,
                    canOpenInDesign: page["canOpenInDesign"] as? Bool == true,
                    lineage: ArtifactLineage(wire: page["lineage"]),
                    lineageFacts: ArtifactLineageFacts(wire: page["lineageFacts"])
                )
            }
            guard !pages.isEmpty else { return nil }
            return DesignPreviewUnit(
                sessionId: sessionId,
                unit: name,
                modifiedAt: (unit["modifiedAt"] as? NSNumber)?.doubleValue ?? 0,
                pages: pages,
                exports: (unit["exports"] as? [Any]).map { list in
                    list.compactMap { ($0 as? String).flatMap(DesignExportFormat.init(rawValue:)) }
                },
                kind: (unit["kind"] as? String).flatMap(DesignUnitKind.init(rawValue:)) ?? .page
            )
        }
    }
}

/// A preview request the runtime words and sends into the page's chat
/// (`requestDesignAction`). The chat message is a plain sentence the
/// runtime writes; the client only names the kind.
enum DesignActionKind: String, CaseIterable {
    /// Apply the fixes the critique rubric finds.
    case improve
    /// Combine this page with another (`otherRef`) into a new variant.
    case blend
    /// Rebuild this page and the design's other pages that use what changed in the design system (`changed`).
    case restyle
    /// A second version of this page that differs in what the user names (`DesignSecondVersion`).
    case variant

    var label: String {
        switch self {
        case .improve: return String(localized: "Improve", comment: "Design action")
        case .blend: return String(localized: "Combine", comment: "Design action")
        case .restyle: return String(localized: "Update pages", comment: "Design action")
        case .variant: return String(localized: "Second version")
        }
    }

    var systemImage: String {
        switch self {
        case .improve: return "wand.and.stars"
        case .blend: return "circle.lefthalf.filled"
        case .restyle: return "arrow.triangle.2.circlepath"
        case .variant: return "plus.square.on.square"
        }
    }

    var help: String {
        switch self {
        case .improve: return String(localized: "Let Mokun fix what a critique would find")
        case .blend: return String(localized: "Combine this page with another variant into a new one")
        case .restyle: return String(localized: "Rebuild this page and the others that use the changed styles")
        case .variant: return String(localized: "What should be different?")
        }
    }
}

enum DesignExportFormat: String, CaseIterable, Identifiable {
    case pdf, png, html, zip
    /// A deck stage page exports to editable slides; any page to one picture per slide (`pptxImage`).
    case pptx
    case pptxImage = "pptx_image"
    /// Recordings of a page that moves: the runtime offers them only for
    /// animations, 3D objects and pages with running animations.
    case mp4, gif, webm
    /// The soundtrack of a moving page that declares sound.
    case wav

    var id: String { rawValue }

    /// What the export route makes of a page outside the chat folders (a code mockup, `@fs/` ref): stills, no zip or deck formats.
    static let fsPageFormats: [DesignExportFormat] = [.pdf, .png, .html]

    /// What an older runtime that sends no `exports` list can make.
    static let stillFormats: [DesignExportFormat] = [.pdf, .png, .html, .zip, .pptx]

    var label: String {
        switch self {
        case .pdf: return "PDF"
        case .png: return String(localized: "Image (PNG)")
        case .html: return String(localized: "Single HTML file")
        case .zip: return String(localized: "Folder as ZIP")
        case .pptx: return String(localized: "PowerPoint (editable)")
        case .pptxImage: return String(localized: "PowerPoint (pictures)")
        case .mp4: return String(localized: "Video (MP4)")
        case .gif: return "GIF"
        case .webm: return String(localized: "Video (WebM)")
        case .wav: return String(localized: "Sound (WAV)")
        }
    }

    /// Distinct from "Have it built as an app" (`chevron.left.forwardslash.chevron.right`).
    var systemImage: String {
        switch self {
        case .pdf: return "doc.richtext"
        case .png: return "photo"
        case .html: return "doc.text"
        case .zip: return "doc.zipper"
        case .pptx: return "rectangle.stack"
        case .pptxImage: return "photo.on.rectangle"
        case .mp4, .webm: return "film"
        case .gif: return "photo.stack"
        case .wav: return "speaker.wave.2"
        }
    }

    /// A recording takes a duration; stills do not.
    var isRecording: Bool { self == .mp4 || self == .gif || self == .webm }

    /// Both PowerPoint formats are `.pptx` files.
    var fileExtension: String { self == .pptxImage ? "pptx" : rawValue }

    /// Default save name: the page's stem plus the format.
    func fileName(for ref: String) -> String {
        let name = DesignPreviewPage.fileName(ref)
        let stem = (name as NSString).deletingPathExtension
        return "\(stem.isEmpty ? name : stem).\(fileExtension)"
    }
}

/// How long a recording runs: the page's own length (`data-duration` or the
/// detected animation, decided by the runtime) or a fixed number of seconds.
enum DesignRecordingDuration: Hashable, CaseIterable, Identifiable {
    case auto, seconds5, seconds10, seconds15, seconds30, seconds60

    var id: Self { self }

    /// The export's `duration` query value; nil lets the runtime decide.
    var seconds: Int? {
        switch self {
        case .auto: return nil
        case .seconds5: return 5
        case .seconds10: return 10
        case .seconds15: return 15
        case .seconds30: return 30
        case .seconds60: return 60
        }
    }

    var label: String {
        seconds.map { String(localized: "\($0) s", comment: "Recording length in seconds") }
            ?? String(localized: "Auto", comment: "Recording length: page decides")
    }
}

/// A runtime-rendered preview of a catalog entry (`getDesignCatalogPreview`, C4).
enum DesignCatalogPreviewKind: String {
    case template, system

    func key(_ id: String) -> String { "\(rawValue):\(id)" }
}

struct DesignPreviewShownPage: Equatable {
    let ref: String
    /// An earlier version's id; nil = the current file.
    let version: String?
}
