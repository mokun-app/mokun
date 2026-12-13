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

    var label: String {
        switch self {
        case .improve: return String(localized: "Improve", comment: "Design action")
        case .blend: return String(localized: "Blend", comment: "Design action")
        case .restyle: return String(localized: "Update pages", comment: "Design action")
        }
    }

    var systemImage: String {
        switch self {
        case .improve: return "wand.and.stars"
        case .blend: return "circle.lefthalf.filled"
        case .restyle: return "arrow.triangle.2.circlepath"
        }
    }

    var help: String {
        switch self {
        case .improve: return String(localized: "Let Mokun fix what a critique would find")
        case .blend: return String(localized: "Combine this page with another variant into a new one")
        case .restyle: return String(localized: "Rebuild this page and the others that use the changed styles")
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

/// What the runtime reports about a finished export (`X-Mokun-Export-Note`,
/// report-only), `key=value` pairs joined by `;`: `image-only-slides=2,5` =
/// those one-based slides of an editable PowerPoint stayed pictures;
/// `missing-fonts=Nunito,Brand%20Sans` = those typefaces (URI-encoded) could not be
/// embedded in it; `chart-fallbacks=3:data,5:kind` = the declared charts (one-based
/// slide : the runtime's reason) that stayed pictures; `table-fallbacks=2:content` =
/// the tables that stayed text boxes and pictures. A deck built on the project's
/// PowerPoint template adds `template=<file>` (URI-encoded),
/// `template-layout-fallbacks=2,5` = those slides sat on the template's blank
/// layout and `template-letterboxed=4:3` = the template's slide ratio, its slides
/// being centred in a frame of another shape. Unknown keys say nothing.
struct DesignExportNote: Equatable {
    struct SlideFallback: Equatable {
        var slide: Int
        var reason: String
    }

    var imageOnlySlides: [Int] = []
    var missingFonts: [String] = []
    var chartFallbacks: [SlideFallback] = []
    var tableFallbacks: [SlideFallback] = []
    var template: String? = nil
    var templateLayoutFallbacks: [Int] = []
    var templateLetterboxed: String? = nil

    /// `3:data` entries as slide / reason pairs; malformed ones are dropped.
    private static func fallbacks(_ values: [String]) -> [SlideFallback] {
        values.compactMap { entry in
            let pair = entry.split(separator: ":", maxSplits: 1).map(String.init)
            guard pair.count == 2, let slide = Int(pair[0]), slide > 0,
                  !pair[1].isEmpty, pair[1].allSatisfy({ $0.isLowercase || $0 == "_" }) else { return nil }
            return SlideFallback(slide: slide, reason: pair[1])
        }
    }

    private static func slideList(_ fallbacks: [SlideFallback]) -> String {
        slideList(fallbacks.map(\.slide))
    }

    private static func slideList(_ slides: [Int]) -> String {
        Set(slides).sorted()
            .map { String(localized: "slide \($0)", comment: "Design export note: one slide number") }
            .joined(separator: ", ")
    }

    /// `4:3` as the runtime writes a slide ratio; anything else is not one.
    private static func ratio(_ value: String) -> String? {
        let sides = value.split(separator: ":", omittingEmptySubsequences: false)
        return sides.count == 2 && sides.allSatisfy({ !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }) ? value : nil
    }

    static func parse(_ header: String?) -> DesignExportNote? {
        guard let header else { return nil }
        var note = DesignExportNote()
        for pair in header.split(separator: ";") {
            let parts = pair.split(separator: "=", maxSplits: 1).map(String.init)
            guard parts.count == 2 else { continue }
            let values = parts[1].split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            switch parts[0].trimmingCharacters(in: .whitespaces) {
            case "image-only-slides":
                note.imageOnlySlides = values.compactMap { Int($0) }.filter { $0 > 0 }
            case "missing-fonts":
                note.missingFonts = values.compactMap { $0.removingPercentEncoding }.filter { !$0.isEmpty }
            case "chart-fallbacks":
                note.chartFallbacks = fallbacks(values)
            case "table-fallbacks":
                note.tableFallbacks = fallbacks(values)
            case "template":
                note.template = parts[1].removingPercentEncoding.flatMap { $0.isEmpty ? nil : $0 }
            case "template-layout-fallbacks":
                note.templateLayoutFallbacks = values.compactMap { Int($0) }.filter { $0 > 0 }
            case "template-letterboxed":
                note.templateLetterboxed = ratio(parts[1].trimmingCharacters(in: .whitespaces))
            default:
                continue
            }
        }
        return note == DesignExportNote() ? nil : note
    }

    /// The line after "Saved …".
    var text: String {
        var lines: [String] = []
        if let template {
            lines.append(String(localized: "Built on template “\(template)”"))
        }
        if !templateLayoutFallbacks.isEmpty {
            let list = Self.slideList(templateLayoutFallbacks)
            lines.append(String(localized: "On the template's blank layout, no matching layout declared: \(list)"))
        }
        if let ratio = templateLetterboxed {
            lines.append(String(localized: "Template is \(ratio): slides are letterboxed"))
        }
        if !imageOnlySlides.isEmpty {
            let list = imageOnlySlides.map { String(localized: "slide \($0)", comment: "Design export note: one slide number") }
                .joined(separator: ", ")
            lines.append(String(localized: "Kept as pictures, not editable: \(list)"))
        }
        if !chartFallbacks.isEmpty {
            let list = Self.slideList(chartFallbacks)
            lines.append(String(localized: "Charts kept as pictures, not editable: \(list)"))
        }
        if !tableFallbacks.isEmpty {
            let list = Self.slideList(tableFallbacks)
            lines.append(String(localized: "Tables kept as text boxes and pictures, not editable as tables: \(list)"))
        }
        if !missingFonts.isEmpty {
            let list = missingFonts.joined(separator: ", ")
            lines.append(String(localized: "Fonts not embedded, PowerPoint may substitute them: \(list)"))
        }
        return lines.joined(separator: " · ")
    }
}

/// How long a recording runs: the page's own length (`data-duration` or the
/// detected animation, decided by the runtime) or a fixed number of seconds.
enum DesignRecordingDuration: Hashable, CaseIterable, Identifiable {
    case auto, seconds5, seconds10, seconds15

    var id: Self { self }

    /// The export's `duration` query value; nil lets the runtime decide.
    var seconds: Int? {
        switch self {
        case .auto: return nil
        case .seconds5: return 5
        case .seconds10: return 10
        case .seconds15: return 15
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
