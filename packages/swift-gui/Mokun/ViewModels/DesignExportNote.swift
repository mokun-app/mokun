// DesignExportNote.swift
// The note the runtime attaches to a finished design export, read into the
// line shown after "Saved …". The runtime owns what each key means.

import Foundation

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
/// being centred in a frame of another shape. A video adds
/// `sound-skipped=opus|encoder|failed` when it is silent although the page has
/// sound. Unknown keys say nothing.
struct DesignExportNote: Equatable {
    struct SlideFallback: Equatable {
        var slide: Int
        var reason: String
    }

    /// Why a video is silent: no Opus audio for WebM, no engine could put the
    /// sound into the MP4, or the page's soundtrack could not be made.
    enum SoundSkipped: String, Equatable {
        case opus, encoder, failed

        var message: String {
            switch self {
            case .opus: String(localized: "The video has no sound: this computer could not encode WebM audio.")
            case .encoder: String(localized: "The video has no sound: the sound could not be added to the MP4.")
            case .failed: String(localized: "The video has no sound: the page's sound could not be created.")
            }
        }
    }

    var imageOnlySlides: [Int] = []
    var missingFonts: [String] = []
    var chartFallbacks: [SlideFallback] = []
    var tableFallbacks: [SlideFallback] = []
    var template: String? = nil
    var templateLayoutFallbacks: [Int] = []
    var templateLetterboxed: String? = nil
    var soundSkipped: SoundSkipped? = nil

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
            case "sound-skipped":
                note.soundSkipped = values.compactMap { SoundSkipped(rawValue: $0) }.first
            default:
                continue
            }
        }
        return note == DesignExportNote() ? nil : note
    }

    /// The line after "Saved …".
    var text: String {
        var lines: [String] = []
        if let soundSkipped {
            lines.append(soundSkipped.message)
        }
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
